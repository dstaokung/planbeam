/* ผังคาน-พื้น-เสา: ตัวคำนวณ (ไม่พึ่ง DOM ใช้ได้ทั้งเบราว์เซอร์และ Node)
 * หน่วย: เมตร, กก. (kg), กก.·ม. ; x ไปทางขวา, y ลงล่าง (ตามแปลน)
 * วิธีการ: พื้น -> ถ่ายลงคาน (WSD ไม่คูณ load factor) -> คานต่อเนื่องทีละแนว (direct stiffness)
 *          คานที่วางบนคาน (ไม่มีเสา) ถูกคำนวณก่อน แล้วส่งปฏิกิริยาเป็นแรงกระทำจุดลงคานที่รองรับ
 */
(function (root) {
  'use strict';
  const EPS = 1e-3;                 // ความคลาดเคลื่อนเรขาคณิต 1 มม.
  const STL = typeof module !== 'undefined' && module.exports ? require('./steel.js') : root.BeamSteel;
  const EI_CONST = 1;               // คานต่อเนื่องถือว่า EI คงที่ทุกช่วง (เหมือนการคิดมือ) ขนาดคานมีผลแค่น้ำหนักตัวคาน
  const near = (a, b, t = EPS) => Math.abs(a - b) <= t;

  /* รุ่นของโครงสร้างข้อมูลในไฟล์ .json (ไม่ใช่เวอร์ชันโปรแกรม)
   * schema 1: ชั้นเดียว { meta, level, grid, loads, beams, columns, slabs } ; loads.DL = DL พื้น (กก./ตร.ม.)
   * schema 2: DL พื้นคิดจากความหนา: loads.slabT (ม.) × concrete + loads.finish (วัสดุปูผิว/ฝ้า กก./ตร.ม.)
   * schema 3: หลายชั้น { meta, grid, design, levels:[{ name, height, loads, beams, columns, slabs }] } levels[0] = ชั้นล่างสุด
   *           พื้นแต่ละแผ่นกำหนด t, finish เองได้ (DL ของแผ่นยังกำหนดตรง ๆ ได้ สำหรับพื้นพิเศษ)
   * (อนาคต: หลายชั้น จะแปลงไฟล์รุ่นก่อนให้อัตโนมัติใน normalizeModel) */
  const SCHEMA = 3;
  const DEFAULT_LOADS = { slabT: 0.10, finish: 0, LL: 200, wallWeight: 110, wallHeight: 3, concrete: 2400 };
  /* เกณฑ์การออกแบบ (ใช้แสดงในรายการคำนวณ ไม่กระทบการคำนวณแรง) */
  const STEEL_FY = { SR24: 2400, SD30: 3000, SD40: 4000, SD50: 5000 };
  const DEFAULT_CODES = [
    'กฎกระทรวง กำหนดการรับน้ำหนัก ความต้านทาน ความคงทนของอาคารและพื้นดินที่รองรับอาคารในการต้านทานแรงสั่นสะเทือนของแผ่นดินไหว พ.ศ. 2564',
    'กฎกระทรวง กำหนดสาขาวิชาชีพวิศวกรรมและวิชาชีพวิศวกรรมควบคุม พ.ศ. 2565',
    'กฎกระทรวง กำหนดฐานรากของอาคารและพื้นดินที่รองรับอาคาร พ.ศ. 2566',
    'กฎกระทรวง กำหนดการออกแบบโครงสร้างอาคารและลักษณะและคุณสมบัติของวัสดุที่ใช้ในงานโครงสร้างอาคาร พ.ศ. 2566',
    'มาตรฐานกำหนดคุณลักษณะเฉพาะของวัสดุใช้ในงานโครงสร้างอาคาร มยผ. 1101-64 ถึง มยผ. 1106-64',
    'มยผ. 1301/1302-61 มาตรฐานการออกแบบอาคารต้านทานการสั่นสะเทือนของแผ่นดินไหว',
    'มยผ. 1304-61 กรมโยธาธิการและผังเมือง กระทรวงมหาดไทย มาตรฐานการออกแบบอาคารเหล็กโครงสร้างรูปพรรณ เพื่อต้านทานการสั่นสะเทือนของแผ่นดินไหว พ.ศ. 2561',
    'มยผ. 1311-50 มาตรฐานการคำนวณแรงลม และการตอบสนองของอาคาร กรมโยธาธิการและผังเมือง กระทรวงมหาดไทย พ.ศ. 2550',
    'ประกาศกระทรวงมหาดไทย เรื่อง การออกแบบและคำนวณโครงสร้างอาคารเพื่อต้านทานแรงสั่นสะเทือนของแผ่นดินไหว พ.ศ. 2564',
    'พระราชบัญญัติควบคุมอาคาร พ.ศ. 2522',
    'วิศวกรรมสถานแห่งประเทศไทย (วสท.) สำหรับอาคารคอนกรีตเสริมเหล็ก (โดยวิธีหน่วยแรงใช้งาน)',
    'วิศวกรรมสถานแห่งประเทศไทย (วสท.) สำหรับอาคารคอนกรีตเสริมเหล็ก (โดยวิธีกำลัง)',
    'วิศวกรรมสถานแห่งประเทศไทย (วสท.) สำหรับอาคารเหล็กรูปพรรณ'
  ];
  /* รายการตั้งต้นรุ่นก่อน (v1.13.0) : ไฟล์ที่ยังใช้รายการนี้อยู่จะเปลี่ยนเป็นรายการใหม่ */
  const OLD_DEFAULT_CODES = [
    'วิศวกรรมสถานแห่งประเทศไทย (ว.ส.ท.) สำหรับอาคารคอนกรีตเสริมเหล็ก (วิธีกำลังวัสดุ)',
    'วิศวกรรมสถานแห่งประเทศไทย (ว.ส.ท.) สำหรับอาคารเหล็กรูปพรรณ',
    'American Concrete Institute (ACI 318-99)',
    'ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544',
    'กฎกระทรวงกำหนดการออกแบบโครงสร้างอาคารและลักษณะและคุณสมบัติของวัสดุที่ใช้ในงานโครงสร้างอาคาร พ.ศ. 2566'
  ].join('\n');
  /* คลังน้ำหนักบรรทุกสำหรับหน้า Loading Condition (จากไฟล์ RC_Design_Database) : k = รหัสอ้างอิงที่บันทึกในไฟล์ */
  const DL_LIB = [
    { k: 'rc', name: 'คอนกรีตเสริมเหล็ก', v: 2400, u: 'kg./m.³' }, { k: 'steel', name: 'เหล็ก', v: 7850, u: 'kg./m.³' },
    { k: 'wood', name: 'ไม้', v: 480, u: 'kg./m.³' }, { k: 'brick', name: 'อิฐ', v: 1900, u: 'kg./m.³' }, { k: 'water', name: 'น้ำ', v: 1000, u: 'kg./m.³' },
    { k: 'clay_half', name: 'อิฐมอญครึ่งแผ่น', v: 180, u: 'kg./m.²' }, { k: 'clay_full', name: 'อิฐมอญเต็มแผ่น', v: 360, u: 'kg./m.²' },
    { k: 'aac_half', name: 'อิฐมวลเบาครึ่งแผ่น', v: 90, u: 'kg./m.²' }, { k: 'aac_full', name: 'อิฐมวลเบาเต็มแผ่น', v: 180, u: 'kg./m.²' },
    { k: 'block_half', name: 'อิฐบล็อกครึ่งแผ่น', v: 100, u: 'kg./m.²' }, { k: 'block_full', name: 'อิฐบล็อกเต็มแผ่น', v: 200, u: 'kg./m.²' },
    { k: 'light', name: 'ผนังเบา', v: 40, u: 'kg./m.²' }, { k: 'zinc', name: 'สังกะสี', v: 5, u: 'kg./m.²' },
    { k: 'corr_s', name: 'กระเบื้องลูกฟูกลอนเล็ก', v: 12, u: 'kg./m.²' }, { k: 'corr_l', name: 'กระเบื้องลูกฟูกลอนใหญ่', v: 17, u: 'kg./m.²' },
    { k: 'tile_dbl', name: 'กระเบื้องลอนคู่', v: 14, u: 'kg./m.²' }, { k: 'cpac', name: 'กระเบื้องซีแพคโมเนีย', v: 50, u: 'kg./m.²' },
    { k: 'metal', name: 'Metal Sheet', v: 10, u: 'kg./m.²' }, { k: 'shingle', name: 'Shingle Roof', v: 20, u: 'kg./m.²' }
  ];
  const LL_LIB = [
    ['หลังคา', 50], ['กันสาด หรือ หลังคาคอนกรีต', 100], ['ที่พักอาศัย รวม', 200], ['โรงเรียนอนุบาล', 150], ['ห้องน้ำ ห้องส้วม', 150],
    ['ห้องนอน ห้องนั่งเล่น ห้องน้ำ ห้องแต่งตัว อาคารพักอาศัยรวม', 200], ['โรงแรม', 200], ['สำนักงาน', 250], ['ธนาคาร', 250],
    ['อาคารพาณิชย์', 300], ['มหาวิทยาลัย หรือ โรงเรียน', 300], ['ห้องโถง บันได ทางเดินของอาคารชุด', 300],
    ['ห้องโถง บันได ทางเดินหอพัก อาคารอยู่อาศัยรวม', 400], ['ห้องโถง บันได ทางเดินโรงแรม', 300], ['ทางเดินของโรงพยาบาล', 300],
    ['ห้องโถง บันได ทางเดินสำนักงาน', 300], ['ห้องโถง บันได ทางเดินธนาคาร', 300], ['ห้างสรรพสินค้า', 400], ['โรงมหรสพ', 400],
    ['หอประชุม', 400], ['ภัตตาคาร', 400], ['ที่จอดรถหรือเก็บรถยนต์นั่ง', 400], ['ห้องโถง บันได ทางเดินของอาคารพาณิชย์', 400],
    ['ห้องโถง บันได ทางเดินมหาวิทยาลัย หรือ โรงเรียน', 400], ['คลังสินค้า', 500], ['พิพิธภัณฑ์', 500], ['อัฒจันทร์', 500],
    ['โรงงานอุตสาหกรรม', 500], ['โรงพิมพ์', 500], ['ห้องเก็บเอกสารและพัสดุ', 500], ['ห้องโถง บันได ทางเดินห้างสรรพสินค้า', 500],
    ['ห้องโถง บันได ทางเดินโรงมหรสพ', 500], ['ห้องโถง บันได ทางเดินหอประชุม', 500], ['ห้องโถง บันได ทางเดินภัตตาคาร', 500],
    ['ห้องโถง บันได ทางเดินหอสมุด', 500], ['ห้องเก็บหนังสือของหอสมุด', 600], ['ที่จอดหรือเก็บรถยนต์บรรทุกเปล่าและรถอื่น', 800],
    ['ที่พักอาศัยรวม (ห้องนอน)', 200], ['บันได ทางเดิน อาคารพักอาศัยรวม', 400]
  ].map(([name, v], i) => ({ k: 'L' + String(i + 1).padStart(2, '0'), name, v, u: 'kg./m.²' }));
  /* รายการเพิ่มเอง: บรรทัดละรายการ "ชื่อ = ค่า หน่วย" (หน่วยไม่ใส่ = kg./m.²) */
  function parseLoadLines(text) {
    return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^(.*?)\s*=\s*([\d.,]+)\s*(.*)$/); if (!m) return null;
      const v = +m[2].replace(/,/g, ''); return Number.isFinite(v) ? { name: m[1].trim(), v, u: m[3].trim() || 'kg./m.²' } : null;
    }).filter(Boolean);
  }
  const DEFAULT_DESIGN = { fc: 173, bars: ['SR24', 'SD30'], Es: 2040000, codes: DEFAULT_CODES.join('\n'),
    dl: ['rc', 'steel', 'wood', 'brick', 'water', 'aac_half', 'aac_full', 'cpac', 'tile_dbl', 'light', 'metal'], ll: ['L01', 'L02', 'L06', 'L13'], dlExtra: '', llExtra: '', showUsed: true };
  /* ค่าหน่วยแรงใช้งาน (WSD) จาก fc' (ksc) และเกรดเหล็ก: fc = 0.375fc', vc = 0.29√fc', Ec = 15,120√fc', fs = 0.5fy */
  function designParams(d) {
    d = Object.assign({}, DEFAULT_DESIGN, d || {});
    const fcp = d.fc, fc = 0.375 * fcp, vc = 0.29 * Math.sqrt(fcp), Ec = 15120 * Math.sqrt(fcp), n = d.Es / Ec;
    const steel = d.bars.map(g => { const fy = STEEL_FY[g], fs = 0.5 * fy, k = 1 / (1 + fs / (n * fc)), j = 1 - k / 3; return { grade: g, fy, fs, k, j, R: 0.5 * fc * k * j }; });
    return { fcp, fc, vc, Ec, Es: d.Es, n, steel };
  }
  /* DL ของพื้นแผ่นหนึ่ง: DL กำหนดเอง > ความหนา × คอนกรีต + วัสดุปูผิว */
  function slabDL(s, loads) {
    const has = v => v != null && v !== '';
    const t = has(s.t) ? +s.t : loads.slabT, fin = has(s.finish) ? +s.finish : loads.finish;
    if (has(s.DL)) return { DL: +s.DL, t, finish: fin, custom: true };
    if (!has(t) && has(loads.DL)) return { DL: +loads.DL, t: NaN, finish: 0, custom: false };   // ข้อมูลรุ่นเก่าที่ยังไม่แปลง
    return { DL: t * loads.concrete + (+fin || 0), t, finish: +fin || 0, custom: false };
  }


  /* ===== แรงที่ผู้ใช้ใส่เอง =====
   * คาน: b.loads = [{ type:'P', v: กก., a, note } | { type:'w', v: กก./ม., a, b, note }]
   *      a, b = ระยะจากปลายซ้าย (คานนอน) / ปลายบน (คานตั้ง) ไม่ขึ้นกับทิศที่วาด ; ค่าบวก = กดลง
   * เสา: c.P = แรงแนวดิ่งลงหัวเสา (กก.), c.Pnote */
  const beamLen = b => Math.max(Math.abs(b.x2 - b.x1), Math.abs(b.y2 - b.y1));
  // แรงส่วนที่อยู่ในช่วง u..v ของคานเดิม (ใช้ตอนแบ่งคาน) ; แรงจุดตรงรอยแบ่งอยู่กับชิ้นถัดไปชิ้นเดียว
  function sliceLoads(loads, u, v, L) {
    const r = x => Math.round(x * 1e6) / 1e6;
    return (loads || []).flatMap(q => {
      if (q.type === 'P') return (q.a >= u - EPS && q.a < v - EPS) || (near(v, L) && q.a >= v - EPS) ? [Object.assign({}, q, { a: r(Math.max(0, q.a - u)) })] : [];
      const a = Math.max(q.a, u), b = Math.min(q.b, v);
      return b - a > EPS ? [Object.assign({}, q, { a: r(a - u), b: r(b - u) })] : [];
    });
  }

  // น้ำหนักที่หายมาจากพื้น หลังคา หรือทั้งสอง (ใช้ในข้อความเตือน)
  const lostWhat = r => { const f = a => (a || []).some(q => q.missing.some(e => e.lost > 0.5)); return [f(r.slabs) && 'พื้น', f(r.roofs) && 'หลังคา'].filter(Boolean).join('/') || 'พื้น'; };

  /* ===== หลายชั้น ===== */
  const DEF_COL = 0.2;
  const ROOF_DEF = { slope: 30, oh: 0.6, cover: 50, frame: 20, LL: 50, ps: 0.33, rs: 1, pp: 4, ceil: 15, fy: 2400 };   // ค่าตั้งต้นหลังคา: กระเบื้องซีแพคโมเนีย + โครงหลังคา ; ps = ระยะแปสูงสุด (ตามลาด), rs = ระยะจันทันสูงสุด (ม.), pp = ระยะเสาดั้งสูงสุดตามแนวอกไก่ (ม.) ; ceil = ฝ้า (ใช้เมื่อคิดน้ำหนักโครงจากขนาดเหล็ก)
  const ROOF_SEC = { purlin: 'C75x45x2.3', ridge: '2C150x50x2.3', rafter: 'C150x50x2.3', hip: '2C150x50x2.3', post: 'T100x100x2.3' };   // ขนาดเหล็กตั้งต้นของโครงหลังคา
  const roofSec = (rf, k) => STL.SEC[rf.secs && rf.secs[k]] || STL.SEC[ROOF_SEC[k]];
  // อ่านไฟล์ทั้งอาคาร: schema 3 (levels) หรือไฟล์ชั้นเดียวรุ่นก่อน -> { building, notes }
  function normalizeBuilding(src) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('ไม่ใช่ข้อมูลโครงการ PlanBeam');
    let lvSrc;
    if (Array.isArray(src.levels)) {
      lvSrc = src.levels.filter(l => l && typeof l === 'object');
      if (!lvSrc.length) throw new Error('ไม่พบชั้นในไฟล์');
    } else {
      if (!Array.isArray(src.beams) && !Array.isArray(src.columns) && !Array.isArray(src.slabs)) throw new Error('ไม่พบรายการคาน/เสา/พื้นในไฟล์');
      lvSrc = [{ name: src.level && src.level.name, loads: src.loads, beams: src.beams, columns: src.columns, slabs: src.slabs, roofs: src.roofs }];
    }
    const notes = []; let top = null;
    const levels = lvSrc.map((l, i) => {
      const nm = (l.name == null || String(l.name).trim() === '') ? 'ชั้น ' + (i + 1) : String(l.name);
      const r = normalizeModel({ meta: src.meta, grid: src.grid, design: src.design, level: { name: nm }, loads: l.loads,
        beams: Array.isArray(l.beams) ? l.beams : [], columns: Array.isArray(l.columns) ? l.columns : [], slabs: Array.isArray(l.slabs) ? l.slabs : [], roofs: l.roofs });
      if (!top) { top = r.model; r.notes.forEach(n => notes.push(lvSrc.length > 1 ? `[${nm}] ${n}` : n)); }
      else r.notes.forEach(n => { if (!/^(ตัดแนวกริด|fc')/.test(n)) notes.push(`[${nm}] ${n}`); });
      let height = null;
      if (l.height != null && l.height !== '') { if (Number.isFinite(+l.height) && +l.height > 0) height = +l.height; else notes.push(`[${nm}] ความสูงชั้น "${l.height}" ไม่ถูกต้อง (ไม่คิดน้ำหนักเสา)`); }
      return { name: nm, height, loads: r.model.loads, beams: r.model.beams, columns: r.model.columns, slabs: r.model.slabs, roofs: r.model.roofs };
    });
    return { building: { meta: top.meta, grid: top.grid, design: top.design, levels }, notes };
  }
  function defaultBuilding() {
    const m = defaultModel();
    return { meta: m.meta, grid: m.grid, design: m.design, levels: [{ name: 'ชั้น 1', height: null, loads: m.loads, beams: [], columns: [], slabs: [], roofs: [] }] };
  }
  // โมเดลชั้นเดียวสำหรับ analyze()
  function levelModel(b, i) {
    const L = b.levels[i];
    return { meta: b.meta, grid: b.grid, design: b.design, level: { name: L.name, z: 0 }, loads: L.loads, beams: L.beams, columns: L.columns, slabs: L.slabs, roofs: L.roofs || [] };
  }
  // คำนวณทั้งอาคารจากชั้นบนลงล่าง: เสาต่อกันด้วยตำแหน่ง (x,y)
  // N = แรงจากคานชั้นนี้ + แรงจากเสาชั้นบน + น้ำหนักตัวเสา (ขนาดเสาชั้นนี้ × ความสูงชั้นนี้)
  // เสาชั้นบนที่ไม่มีเสาชั้นนี้รองรับ -> แรงจุดลงคานชั้นนี้
  function analyzeBuilding(b) {
    const n = b.levels.length, out = new Array(n); let above = [];
    for (let i = n - 1; i >= 0; i--) {
      const L = b.levels[i], fromAbove = new Map(), ext = [];
      above.forEach(a => {
        const c = (L.columns || []).find(c => near(c.x, a.x) && near(c.y, a.y));
        if (c) { const f = fromAbove.get(c) || { P: 0, src: [] }; f.P += a.N; f.src.push(a); fromAbove.set(c, f); }
        else ext.push({ x: a.x, y: a.y, P: a.N, from: `เสา ${a.col.id} (${b.levels[a.lv].name})`, src: a });
      });
      const r = analyze(levelModel(b, i), { ext });
      const H = +L.height > 0 ? +L.height : 0, gc = L.loads && L.loads.concrete != null ? +L.loads.concrete : DEFAULT_LOADS.concrete;
      r.stack = r.columns.map(c => {
        const f = fromAbove.get(c.col), ab = f ? f.P : 0;
        const sw = H > 0 ? (c.col.cx ?? DEF_COL) * (c.col.cy ?? DEF_COL) * H * gc : 0;
        const P = +c.col.P || 0;   // แรงที่ใส่เองที่หัวเสา
        return { col: c.col, R: c.R, above: ab, aboveFrom: f ? f.src : [], sw, P, N: c.R + ab + sw + P };
      });
      r.ext = ext; r.height = H; r.name = L.name;
      out[i] = r;
      above = r.stack.map(s => ({ x: s.col.x, y: s.col.y, N: s.N, col: s.col, lv: i }));
    }
    // ตารางรวมเสาทุกชั้น: แถวละตำแหน่ง
    const rows = [];
    out.forEach((r, i) => r.stack.forEach(st => {
      let row = rows.find(w => near(w.x, st.col.x) && near(w.y, st.col.y));
      if (!row) { row = { x: st.col.x, y: st.col.y, at: new Array(n).fill(null) }; rows.push(row); }
      if (!row.at[i]) row.at[i] = st;
    }));
    rows.forEach(w => { const lo = w.at.findIndex(Boolean); w.low = lo; w.id = w.at[lo].col.id; w.base = lo === 0 ? w.at[0].N : null; });
    rows.sort((p, q) => p.low - q.low || String(p.id).localeCompare(String(q.id), 'th', { numeric: true }));
    const footing = out[0] ? out[0].stack.reduce((s, x) => s + x.N, 0) : 0;
    const own = out.reduce((s, r) => s + r.totalExternal - r.ext.reduce((t, e) => t + e.P, 0) + r.stack.reduce((t, x) => t + x.sw + x.P, 0), 0);
    const warnings = [], refs = [];
    if (out.every(r => !r.lines.some(l => l.error)) && Math.abs(footing - own) > 0.5)
      warnings.push(`สมดุลทั้งอาคารคลาดเคลื่อน: น้ำหนักทุกชั้น ${own.toFixed(0)} กก. แต่แรงลงฐานราก ${footing.toFixed(0)} กก.`);
    out.forEach((r, i) => { if (r.lost > 0.5) refs[warnings.push(`${r.name}: น้ำหนัก${lostWhat(r)} ${r.lost.toFixed(0)} กก. หายไปจากการคำนวณ เพราะ${r.roofs.some(q => q.missing.some(e => e.post)) ? 'เสาดั้งหรือ' : ''}ขอบ${lostWhat(r)}ไม่มีคานรับ แรงลงฐานรากจึงน้อยกว่าจริง`) - 1] = { lv: i, items: r.slabs.concat(r.roofs).filter(q => q.missing.some(e => e.lost > 0.5)).map(q => q.slab || q.roof) }; });
    const lost = out.reduce((s, r) => s + r.lost, 0);
    return { levels: out, rows, footing, total: own, lost, warnings, refs };
  }

  function defaultModel() {
    return {
      meta: { name: 'โครงการใหม่', schema: SCHEMA },
      level: { name: 'ชั้น 1', z: 0 },
      grid: { x: [], y: [] },
      loads: Object.assign({}, DEFAULT_LOADS),
      design: Object.assign({}, DEFAULT_DESIGN, { bars: DEFAULT_DESIGN.bars.slice(), dl: DEFAULT_DESIGN.dl.slice(), ll: DEFAULT_DESIGN.ll.slice() }),
      beams: [], columns: [], slabs: []
    };
  }

  /* ตรวจ/แปลงข้อมูลที่อ่านจากไฟล์หรือ localStorage ให้อยู่ในรูปที่โปรแกรมใช้ได้
   * คืน { model, notes } ; notes = รายการที่แก้/ตัดทิ้ง ; โยน Error ถ้าไม่ใช่ไฟล์ของโปรแกรมนี้ */
  function normalizeModel(src) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('ไม่ใช่ข้อมูลโครงการ PlanBeam');
    if (!Array.isArray(src.beams) && !Array.isArray(src.columns) && !Array.isArray(src.slabs)) throw new Error('ไม่พบรายการคาน/เสา/พื้นในไฟล์');
    const notes = [];
    const num = v => (v === '' || v == null || typeof v === 'boolean') ? NaN : +v;
    const fin = v => Number.isFinite(num(v));
    const pos = v => fin(v) && num(v) > 0;
    const str = (v, d) => (v == null || v === '') ? d : String(v);
    const meta = Object.assign({}, src.meta && typeof src.meta === 'object' ? src.meta : {});
    const schema = fin(meta.schema) ? num(meta.schema) : 1;   // ไฟล์รุ่นแรกไม่มี schema = 1
    if (schema > SCHEMA) notes.push(`ไฟล์นี้บันทึกจากโปรแกรมรุ่นใหม่กว่า (schema ${schema}) ข้อมูลบางส่วนอาจไม่ถูกอ่าน`);
    meta.name = str(meta.name, 'โครงการ'); meta.schema = SCHEMA;
    ['owner', 'location', 'engineer', 'license'].forEach(k => { meta[k] = str(meta[k], '').trim(); });
    meta.date = /^\d{4}-\d{2}-\d{2}$/.test(String(meta.date || '')) && !isNaN(Date.parse(meta.date)) ? meta.date : '';   // วันที่ในรายการคำนวณ (ว่าง = วันที่เปิดเอกสาร)   // ข้อมูลโครงการสำหรับรายการคำนวณ (ไม่บังคับ)
    const lv = src.level && typeof src.level === 'object' ? src.level : {};
    const level = { name: str(lv.name, 'ชั้น 1'), z: fin(lv.z) ? num(lv.z) : 0 };
    const g = src.grid && typeof src.grid === 'object' ? src.grid : {};
    const gridAxis = (arr, ax) => (Array.isArray(arr) ? arr : []).filter(a => {
      if (a && fin(a.v)) return true; notes.push(`ตัดแนวกริด ${ax} ที่ไม่มีระยะ`); return false;
    }).map(a => ({ n: str(a.n, '?'), v: num(a.v) }));
    const grid = { x: gridAxis(g.x, 'x'), y: gridAxis(g.y, 'y') };
    const loads = Object.assign({}, DEFAULT_LOADS);
    const sl = Object.assign({}, src.loads && typeof src.loads === 'object' ? src.loads : {});
    // schema 1 -> 2: DL พื้นเดิม -> ความหนา + วัสดุปูผิว (ให้ได้ DL เท่าเดิม)
    if (sl.slabT == null && sl.DL != null && fin(sl.DL) && num(sl.DL) >= 0) {
      const gc = fin(sl.concrete) && num(sl.concrete) > 0 ? num(sl.concrete) : DEFAULT_LOADS.concrete, dl = num(sl.DL), t0 = DEFAULT_LOADS.slabT;
      if (dl >= t0 * gc) { sl.slabT = t0; sl.finish = Math.round((dl - t0 * gc) * 100) / 100; }
      else { sl.slabT = dl / gc; sl.finish = 0; }
      if (Math.abs(dl - t0 * gc) > 1e-9)
        notes.push(`DL พื้นเดิม ${dl} กก./ตร.ม. แปลงเป็น ความหนา ${+(sl.slabT * 100).toFixed(1)} ซม. + วัสดุปูผิว ${sl.finish} กก./ตร.ม. (DL เท่าเดิม) ควรตรวจความหนาพื้นจริง`);
    }
    delete sl.DL;
    Object.keys(DEFAULT_LOADS).forEach(k => {
      if (sl[k] == null) return;
      if (fin(sl[k]) && (k === 'slabT' ? num(sl[k]) > 0 : num(sl[k]) >= 0)) loads[k] = num(sl[k]);
      else notes.push(`น้ำหนักบรรทุก ${k} = "${sl[k]}" ไม่ถูกต้อง ใช้ค่าตั้งต้น ${DEFAULT_LOADS[k]}`);
    });
    const beams = [], columns = [], slabs = [];
    (Array.isArray(src.beams) ? src.beams : []).forEach((b, i) => {
      if (!b || !['x1', 'y1', 'x2', 'y2'].every(k => fin(b[k]))) { notes.push(`ตัดคานลำดับที่ ${i + 1} (${b && b.id || 'ไม่มีรหัส'}): พิกัดไม่ครบ`); return; }
      const o = Object.assign({}, b, { id: str(b.id, 'B' + (i + 1)), group: str(b.group, '-'), x1: num(b.x1), y1: num(b.y1), x2: num(b.x2), y2: num(b.y2) });
      ['b', 'h'].forEach(k => { if (o[k] == null) return; if (pos(o[k])) o[k] = num(o[k]); else { notes.push(`คาน ${o.id}: ${k} = "${o[k]}" ไม่ถูกต้อง ใช้ค่าตั้งต้น`); delete o[k]; } });
      if (o.mat === 'steel') {
        if (!STL.SEC[o.sec]) { if (o.sec != null) notes.push(`คาน ${o.id}: ไม่รู้จักหน้าตัดเหล็ก "${o.sec}" ใช้ ${STL.SEC[STL.DEF_SEC].name}`); o.sec = STL.DEF_SEC; }
        ['fy', 'Lb'].forEach(k => { if (o[k] == null || o[k] === '') { delete o[k]; return; } if (pos(o[k])) o[k] = num(o[k]); else { notes.push(`คาน ${o.id}: ${k} ไม่ถูกต้อง ใช้ค่าตั้งต้น`); delete o[k]; } });
        o.cont = o.cont === true;
      } else delete o.mat;
      if (o.extraUDL != null) { if (fin(o.extraUDL)) o.extraUDL = num(o.extraUDL); else { notes.push(`คาน ${o.id}: น้ำหนักเพิ่มไม่ถูกต้อง ใช้ 0`); delete o.extraUDL; } }
      if (o.loads != null) {
        const ls = (Array.isArray(o.loads) ? o.loads : []).flatMap(q => {
          const w = q && q.type === 'w';
          if (!q || (q.type !== 'P' && !w) || !fin(q.v) || !fin(q.a) || num(q.a) < 0 || (w && !(fin(q.b) && num(q.b) > num(q.a)))) { notes.push(`คาน ${o.id}: ตัดแรงที่ใส่เองที่ข้อมูลไม่ถูกต้อง`); return []; }
          return [Object.assign({ type: q.type, v: num(q.v), a: num(q.a) }, w ? { b: num(q.b) } : {}, q.note ? { note: String(q.note) } : {})];
        });
        if (ls.length) o.loads = ls; else delete o.loads;
      }
      beams.push(o);
    });
    (Array.isArray(src.columns) ? src.columns : []).forEach((c, i) => {
      if (!c || !fin(c.x) || !fin(c.y)) { notes.push(`ตัดเสาลำดับที่ ${i + 1} (${c && c.id || 'ไม่มีรหัส'}): พิกัดไม่ครบ`); return; }
      const o = Object.assign({}, c, { id: str(c.id, 'C' + (i + 1)), x: num(c.x), y: num(c.y) });
      ['cx', 'cy'].forEach(k => { if (o[k] == null) return; if (pos(o[k])) o[k] = num(o[k]); else { notes.push(`เสา ${o.id}: ขนาด ${k} = "${o[k]}" ไม่ถูกต้อง ใช้ค่าตั้งต้น`); delete o[k]; } });
      if (o.P != null) { if (fin(o.P)) o.P = num(o.P); else { notes.push(`เสา ${o.id}: แรงที่หัวเสาไม่ถูกต้อง ใช้ 0`); delete o.P; } }
      columns.push(o);
    });
    (Array.isArray(src.slabs) ? src.slabs : []).forEach((s, i) => {
      const nm = s && (s.name || s.id) || 'พื้นลำดับที่ ' + (i + 1);
      if (!s || !['x1', 'y1', 'x2', 'y2'].every(k => fin(s[k]))) { notes.push(`ตัดพื้น ${nm}: พิกัดไม่ครบ`); return; }
      const o = Object.assign({}, s, { name: str(s.name, str(s.id, 'G' + (i + 1))), x1: num(s.x1), y1: num(s.y1), x2: num(s.x2), y2: num(s.y2) });
      o.type = o.type === 'precast' ? 'precast' : 'cast';
      if (o.type === 'precast') o.dir = o.dir === 'Y' ? 'Y' : 'X';
      if (o.span === '' || o.span == null) delete o.span; else { if (pos(o.span)) o.span = num(o.span); else { notes.push(`พื้น ${o.name}: ช่วงพาดไม่ถูกต้อง ใช้อัตโนมัติ`); delete o.span; } }
      if (o.t === '' || o.t == null) delete o.t; else if (pos(o.t)) o.t = num(o.t); else { notes.push(`พื้น ${o.name}: ความหนาไม่ถูกต้อง ใช้ค่าทั่วไป`); delete o.t; }
      ['DL', 'LL', 'finish'].forEach(k => { if (o[k] == null || o[k] === '') { delete o[k]; return; } if (fin(o[k]) && num(o[k]) >= 0) o[k] = num(o[k]); else { notes.push(`พื้น ${o.name}: ${k} ไม่ถูกต้อง ใช้ค่าทั่วไป`); delete o[k]; } });
      slabs.push(o);
    });
    const roofs = [];
    (Array.isArray(src.roofs) ? src.roofs : []).forEach((q, i) => {
      const nm = q && q.name || 'หลังคาลำดับที่ ' + (i + 1);
      if (!q || !['x1', 'y1', 'x2', 'y2'].every(k => fin(q[k])) || near(num(q.x1), num(q.x2)) || near(num(q.y1), num(q.y2))) { notes.push(`ตัดหลังคา ${nm}: พิกัดไม่ครบหรือขนาดเป็นศูนย์`); return; }
      const o = Object.assign({}, q, { name: str(q.name, 'RF' + (i + 1)), x1: num(q.x1), y1: num(q.y1), x2: num(q.x2), y2: num(q.y2) });
      o.type = ['gable', 'hip', 'shed'].includes(o.type) ? o.type : 'gable';
      o.ridge = o.ridge === 'Y' ? 'Y' : 'X'; o.support = o.support === 'all' ? 'all' : 'ends'; o.load = o.load !== false; o.method = o.method === 'frame' ? 'frame' : 'area'; o.flip = o.flip === true;
      Object.keys(ROOF_DEF).forEach(k => {
        if (o[k] != null && o[k] !== '' && fin(o[k]) && num(o[k]) >= 0 && (k !== 'slope' || num(o[k]) <= 75) && ((k !== 'ps' && k !== 'rs' && k !== 'pp') || num(o[k]) >= 0.1) && (k !== 'fy' || num(o[k]) > 0)) { o[k] = num(o[k]); return; }
        if (o[k] != null && o[k] !== '') notes.push(`หลังคา ${o.name}: ${k} = "${o[k]}" ไม่ถูกต้อง ใช้ค่าตั้งต้น ${ROOF_DEF[k]}`);
        o[k] = ROOF_DEF[k];
      });
      o.fw = o.fw === 'auto' ? 'auto' : 'manual';   // น้ำหนักโครง: auto = จากขนาดเหล็ก ; ไฟล์เดิมใช้ค่าที่กรอก
      const sc = Object.assign({}, o.secs && typeof o.secs === 'object' ? o.secs : {}); o.secs = {};
      if (sc.tie) { delete sc.ridge; if (o.type !== 'shed' && o.support !== 'all') delete sc.post; }   // ไฟล์ก่อน v2.10 (มีขื่อ): อกไก่ยังไม่ได้พาดระหว่างดั้ง ใช้ขนาดตั้งต้นใหม่
      Object.keys(ROOF_SEC).forEach(k => { if (sc[k] != null && !STL.SEC[sc[k]]) notes.push(`หลังคา ${o.name}: ไม่รู้จักหน้าตัดเหล็ก "${sc[k]}" ใช้ ${STL.SEC[ROOF_SEC[k]].name}`); o.secs[k] = STL.SEC[sc[k]] ? sc[k] : ROOF_SEC[k]; });
      roofs.push(o);
    });
    // เกณฑ์การออกแบบ (ไม่บังคับ ไฟล์เก่าใช้ค่าตั้งต้น)
    const sd = src.design && typeof src.design === 'object' ? src.design : {};
    const design = { fc: pos(sd.fc) ? num(sd.fc) : DEFAULT_DESIGN.fc, Es: pos(sd.Es) ? num(sd.Es) : DEFAULT_DESIGN.Es,
      bars: Array.isArray(sd.bars) ? [...new Set(sd.bars.filter(g => STEEL_FY[g]))] : DEFAULT_DESIGN.bars.slice(),
      codes: typeof sd.codes === 'string' && sd.codes.trim() !== OLD_DEFAULT_CODES ? sd.codes : DEFAULT_DESIGN.codes,
      dl: Array.isArray(sd.dl) ? DL_LIB.map(x => x.k).filter(k => sd.dl.includes(k)) : DEFAULT_DESIGN.dl.slice(),
      ll: Array.isArray(sd.ll) ? LL_LIB.map(x => x.k).filter(k => sd.ll.includes(k)) : DEFAULT_DESIGN.ll.slice(),
      dlExtra: typeof sd.dlExtra === 'string' ? sd.dlExtra : '', llExtra: typeof sd.llExtra === 'string' ? sd.llExtra : '',
      showUsed: sd.showUsed !== false };
    if (sd.fc != null && !pos(sd.fc)) notes.push(`fc' = "${sd.fc}" ไม่ถูกต้อง ใช้ค่าตั้งต้น ${DEFAULT_DESIGN.fc} ksc`);
    if (!design.bars.length) design.bars = DEFAULT_DESIGN.bars.slice();
    return { model: { meta, level, grid, loads, design, beams, columns, slabs, roofs }, notes };
  }

  /* ---------- ตัวช่วยเชิงเส้น ---------- */
  function solveLinear(A, b) {          // Gauss + partial pivoting; คืน null ถ้า singular
    const n = b.length;
    const M = A.map((r, i) => r.concat([b[i]]));
    let scale = 0;
    for (let i = 0; i < n; i++) scale = Math.max(scale, Math.abs(A[i][i]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-9 * scale) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = c + 1; r < n; r++) {
        const f = M[r][c] / M[c][c];
        if (f === 0) continue;
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
      x[r] = s / M[r][r];
    }
    return x;
  }

  /* ---------- วิเคราะห์คานต่อเนื่องหนึ่งแนว ----------
   * nodes: [s...] เรียงจากน้อยไปมาก; supports: Set ของ index node; pts: {idx: P ลง(+)}
   * elems: [{w, EI}] ระหว่าง node i และ i+1 */
  // หน้าตัดเหล็กของคาน (null = คสล.) และขนาดที่ใช้แสดงผล (ม.)
  const steelOf = b => b.mat === 'steel' ? STL.SEC[b.sec] || STL.SEC[STL.DEF_SEC] : null;
  const beamSize = b => { const s = steelOf(b); return s ? { b: s.B / 1000, h: s.d / 1000 } : { b: b.b ?? 0.2, h: b.h ?? 0.4 }; };
  /* การแอ่นของแนวคาน (EI คงที่): อินทิเกรต M สองครั้ง ให้จุดรองรับเป็นศูนย์ -> [{ a, b, cant, pts: [[s, EIy]] }] หน่วย กก.·ม.³ ; ลง = บวก */
  function deflect(sol, sup) {
    const N = 40, P = []; let y = 0, th = 0;
    sol.elems.forEach((el, k) => { const h = (el.x1 - el.x0) / N; if (!k) P.push([el.x0, 0]);
      for (let i = 0; i < N; i++) { const m0 = Mat(el, i * h), mm = Mat(el, (i + 0.5) * h), m1 = Mat(el, (i + 1) * h); y += th * h + h * h / 6 * (m0 + 2 * mm); th += h / 6 * (m0 + 4 * mm + m1); P.push([el.x0 + (i + 1) * h, y]); } });
    const ss = sup.map(x => x.s).sort((a, b) => a - b), at = s => P.reduce((b, p) => Math.abs(p[0] - s) < Math.abs(b[0] - s) ? p : b)[1], z = ss[ss.length - 1], k = (at(z) - at(ss[0])) / (z - ss[0]), c = at(ss[0]);
    const Q = P.map(([s, v]) => [s, -(v - c - k * (s - ss[0]))]), a0 = P[0][0], b0 = P[P.length - 1][0], segs = [];
    if (ss[0] - a0 > EPS) segs.push({ a: a0, b: ss[0], cant: true }); for (let i = 0; i < ss.length - 1; i++) segs.push({ a: ss[i], b: ss[i + 1], cant: false }); if (b0 - z > EPS) segs.push({ a: z, b: b0, cant: true });
    segs.forEach(g => { g.pts = Q.filter(p => p[0] >= g.a - EPS && p[0] <= g.b + EPS); }); return segs;
  }
  function solveBeam(nodes, supportIdx, ptLoads, elems) {
    const n = nodes.length, nd = 2 * n;
    const K = Array.from({ length: nd }, () => new Array(nd).fill(0));
    const F = new Array(nd).fill(0);
    const store = [];
    for (let e = 0; e < n - 1; e++) {
      const L = nodes[e + 1] - nodes[e], w = elems[e].w, dw = elems[e].dw || 0, EI = elems[e].EI;   // แรงแผ่ w ที่ปลายซ้าย ถึง w+dw ที่ปลายขวา
      const c = EI / (L * L * L);
      const k = [[12 * c, 6 * L * c, -12 * c, 6 * L * c],
                 [6 * L * c, 4 * L * L * c, -6 * L * c, 2 * L * L * c],
                 [-12 * c, -6 * L * c, 12 * c, -6 * L * c],
                 [6 * L * c, 2 * L * L * c, -6 * L * c, 4 * L * L * c]];
      const fe = [w * L / 2 + 3 * dw * L / 20, w * L * L / 12 + dw * L * L / 30, w * L / 2 + 7 * dw * L / 20, -w * L * L / 12 - dw * L * L / 20];
      const idx = [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3];
      for (let i = 0; i < 4; i++) {
        F[idx[i]] -= fe[i];
        for (let j = 0; j < 4; j++) K[idx[i]][idx[j]] += k[i][j];
      }
      store.push({ x0: nodes[e], x1: nodes[e + 1], L, w, dw, k, fe, idx });
    }
    Object.keys(ptLoads).forEach(i => { F[2 * +i] -= ptLoads[i]; });
    const fixed = new Set(); supportIdx.forEach(i => fixed.add(2 * i));
    const free = []; for (let i = 0; i < nd; i++) if (!fixed.has(i)) free.push(i);
    const Kf = free.map(i => free.map(j => K[i][j])), Ff = free.map(i => F[i]);
    const uf = solveLinear(Kf, Ff);
    if (!uf) return null;
    const u = new Array(nd).fill(0); free.forEach((d, i) => { u[d] = uf[i]; });
    const reactions = {};
    supportIdx.forEach(i => {
      let r = -F[2 * i]; for (let j = 0; j < nd; j++) r += K[2 * i][j] * u[j];
      reactions[i] = r;
    });
    const out = store.map(s => {
      const f = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        f[i] = s.fe[i];
        for (let j = 0; j < 4; j++) f[i] += s.k[i][j] * u[s.idx[j]];
      }
      return { x0: s.x0, x1: s.x1, w: s.w, dw: s.dw, f };
    });
    return { reactions, elems: out };
  }
  const Mat = (el, s) => -el.f[1] + el.f[0] * s - el.w * s * s / 2 - (el.dw || 0) * s * s * s / (6 * (el.x1 - el.x0));
  const Vat = (el, s) => el.f[0] - el.w * s - (el.dw || 0) * s * s / (2 * (el.x1 - el.x0));

  function envelope(elems, a, b) {
    let mp = -Infinity, mn = Infinity, v = 0;
    for (const el of elems) {
      const lo = Math.max(a, el.x0), hi = Math.min(b, el.x1);
      if (hi - lo < 1e-9) continue;
      const n = 40;
      for (let i = 0; i <= n; i++) {
        const x = lo + (hi - lo) * i / n, s = x - el.x0;
        const M = Mat(el, s), V = Vat(el, s);
        if (M > mp) mp = M; if (M < mn) mn = M; if (Math.abs(V) > v) v = Math.abs(V);
      }
    }
    return { mp: Math.max(mp, 0), mn: Math.min(mn, 0), v };
  }

  /* ---------- พื้น -> ขอบ -> น้ำหนักบรรทุกต่อเมตรบนคาน ---------- */
  function slabEdges(s, loads) {
    const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2);
    const y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
    const lx = x2 - x1, ly = y2 - y1;
    const d = slabDL(s, loads), LLs = s.LL != null && s.LL !== '' ? +s.LL : loads.LL;
    const w = d.DL + LLs;
    const V = (c, a, b, q) => ({ o: 'V', c, a, b, q });   // ขอบแนวตั้ง x=c ช่วง y=a..b
    const H = (c, a, b, q) => ({ o: 'H', c, a, b, q });
    let edges = [], kind = '', oneWay = false;
    if (s.type === 'precast') {
      if (s.dir === 'X') {            // แผ่นพาดตามแกน x -> ลงคานแนวตั้งซ้าย-ขวา
        const L = s.span ? +s.span : lx, q = w * L / 2; kind = `สำเร็จรูปพาด X L=${L.toFixed(2)}`;
        edges = [V(x1, y1, y2, q), V(x2, y1, y2, q)];
      } else {
        const L = s.span ? +s.span : ly, q = w * L / 2; kind = `สำเร็จรูปพาด Y L=${L.toFixed(2)}`;
        edges = [H(y1, x1, x2, q), H(y2, x1, x2, q)];
      }
    } else {                           // หล่อในที่
      const sh = Math.min(lx, ly), lg = Math.max(lx, ly);
      if (lg / sh >= 2) {              // ทางเดียว พาดด้านสั้น
        const q = w * sh / 2; kind = 'หล่อในที่ ทางเดียว'; oneWay = true;
        edges = ly <= lx ? [H(y1, x1, x2, q), H(y2, x1, x2, q)] : [V(x1, y1, y2, q), V(x2, y1, y2, q)];
      } else {                         // สองทาง: ค่าเทียบเท่า
        const m = sh / lg, cs = sh / 3, cl = cs * (3 - m * m) / 2;
        kind = `หล่อในที่ สองทาง (สั้น ${(cs * w).toFixed(0)} / ยาว ${(cl * w).toFixed(0)} กก./ม.)`;
        if (lx <= ly) edges = [H(y1, x1, x2, cs * w), H(y2, x1, x2, cs * w), V(x1, y1, y2, cl * w), V(x2, y1, y2, cl * w)];
        else edges = [V(x1, y1, y2, cs * w), V(x2, y1, y2, cs * w), H(y1, x1, x2, cl * w), H(y2, x1, x2, cl * w)];
      }
    }
    return { edges, kind, oneWay, w, lx, ly, DL: d.DL, LL: LLs, t: d.t, finish: d.finish, customDL: d.custom };
  }

  /* ===== หลังคา =====
   * { name, type:'gable'|'hip'|'shed', x1,y1,x2,y2 = แนวศูนย์กลางคานที่รับ, ridge:'X'|'Y' = แกนที่ขนานสันและชายคา, flip (เพิงหมาแหงน: สลับด้านสูง),
   *   slope องศา, oh ระยะยื่นชายคารอบ (ม. วัดราบ), cover/frame กก./ตร.ม. ตามพื้นที่ลาดเอียง, LL กก./ตร.ม. ตามพื้นที่ราบ, support, load }
   * พิกัดย่อย: u = ตามแนวสัน, v = ขวางสัน */
  function roofGeom(rf, roofs) {
    const x1 = Math.min(rf.x1, rf.x2), x2 = Math.max(rf.x1, rf.x2), y1 = Math.min(rf.y1, rf.y2), y2 = Math.max(rf.y1, rf.y2);
    const along = rf.type === 'hip' ? (x2 - x1 >= y2 - y1 ? 'X' : 'Y') : rf.ridge;   // ปั้นหยา: สันตามด้านยาวเสมอ (ลาดเท่ากันทุกด้าน)
    const X = along === 'X', [u0, u1, v0, v1] = X ? [x1, x2, y1, y2] : [y1, y2, x1, x2];
    const L = u1 - u0, B = v1 - v0, th = rf.slope * Math.PI / 180, t = Math.tan(th), oh = rf.oh;
    const rise = rf.type === 'shed' ? B * t : B / 2 * t;
    // ปลายจั่วที่ชนหลังคาอื่น: ไม่มีชายคาปลายนั้น ; ถ้าชนด้านชายคา ให้ยืดเข้าไปจนพบผืนลาด (เฉพาะรูป 3 มิติ)
    const end = k => {
      const g = { oh, ext: 0, joined: false }; if (rf.type === 'hip') return g;
      const at = k ? u1 : u0;
      (roofs || []).forEach(o => {
        if (o === rf || g.joined) return;
        const a = X ? [o.x1, o.x2] : [o.y1, o.y2], c = X ? [o.y1, o.y2] : [o.x1, o.x2];
        const a0 = Math.min(...a), a1 = Math.max(...a), c0 = Math.min(...c), c1 = Math.max(...c);
        if (!near(k ? a0 : a1, at) || c0 > v0 + EPS || c1 < v1 - EPS) return;
        g.joined = true; g.oh = 0;
        const oAlong = o.type === 'hip' ? null : o.ridge;
        if (rf.type === 'gable' && o.type !== 'shed' && oAlong !== along) { const ot = Math.tan(o.slope * Math.PI / 180); g.ext = Math.min(ot > EPS ? rise / ot : 0, (a1 - a0) / 2); }
      });
      return g;
    };
    return { x1, x2, y1, y2, X, u0, u1, v0, v1, L, B, th, t, oh, rise, ends: [end(0), end(1)] };
  }
  /* ผิวหลังคาสำหรับวาด: h = ความสูงจากหลังคานรับ ; faces = ผืนลาด, walls = จั่ว/ผนังด้านสูง, lines = สันและตะเข้ (มีเฉพาะผัง) */
  function roofShape(rf, roofs) {
    const g = roofGeom(rf, roofs), { u0, u1, v0, v1, t, oh, rise, B } = g, m = (v0 + v1) / 2, P = (u, v, h) => g.X ? [u, v, h] : [v, u, h];
    const faces = [], walls = [], lines = [];
    if (rf.type === 'hip') {
      const a = u0 - oh, b = u1 + oh, c = v0 - oh, d = v1 + oh, e = -oh * t, r0 = u0 + B / 2, r1 = u1 - B / 2, R0 = P(r0, m, rise), R1 = P(r1, m, rise);
      const A = P(a, c, e), Q = P(b, c, e), C = P(b, d, e), D = P(a, d, e);
      if (r1 - r0 > EPS) { faces.push([A, Q, R1, R0], [C, D, R0, R1]); lines.push([R0, R1]); } else faces.push([A, Q, R0], [C, D, R0]);
      faces.push([D, A, R0], [Q, C, R1]); lines.push([A, R0], [D, R0], [Q, R1], [C, R1]);
    } else {
      const a = u0 - g.ends[0].oh - g.ends[0].ext, b = u1 + g.ends[1].oh + g.ends[1].ext;
      if (rf.type === 'gable') {
        faces.push([P(a, v0 - oh, -oh * t), P(b, v0 - oh, -oh * t), P(b, m, rise), P(a, m, rise)], [P(a, m, rise), P(b, m, rise), P(b, v1 + oh, -oh * t), P(a, v1 + oh, -oh * t)]);
        lines.push([P(a, m, rise), P(b, m, rise)]);
        [u0, u1].forEach((u, k) => { if (!g.ends[k].joined) walls.push([P(u, v0, 0), P(u, v1, 0), P(u, m, rise)]); });
      } else {
        const hv = v => (rf.flip ? v1 - v : v - v0) * t, lo = rf.flip ? v1 : v0, hi = rf.flip ? v0 : v1;
        faces.push([P(a, v0 - oh, hv(v0 - oh)), P(b, v0 - oh, hv(v0 - oh)), P(b, v1 + oh, hv(v1 + oh)), P(a, v1 + oh, hv(v1 + oh))]);
        if (rise > EPS) { [u0, u1].forEach((u, k) => { if (!g.ends[k].joined) walls.push([P(u, lo, 0), P(u, hi, 0), P(u, hi, rise)]); }); walls.push([P(u0, hi, 0), P(u1, hi, 0), P(u1, hi, rise), P(u0, hi, rise)]); }
      }
    }
    return { geom: g, faces, walls, lines };
  }
  /* น้ำหนักหลังคาลงคาน (กก./ม.) : q = (วัสดุมุง + โครง)/cosθ + LL ต่อพื้นที่ราบ
   * จั่ว/เพิงหมาแหงน: โครงถักหรือจันทันพาดขวางสัน ลงคานที่ขนานสัน ; ปั้นหยา: ลงคาน 4 ด้าน แบ่งพื้นที่ตามตะเข้สัน 45° ด้านสั้นรูปสามเหลี่ยม ด้านยาวรูปคางหมู ยอด q·S/2
   * + ชายคาแผ่คงที่ ; แรงรวมเท่าน้ำหนักหลังคาจริง */
  // ตัดกราฟน้ำหนัก prof = [[s, w], ...] เฉพาะช่วง a..b -> [{ s0, s1, w, w2 }] (เส้นตรงระหว่าง w ถึง w2)
  function profParts(prof, a, b) {
    const out = [];
    for (let i = 0; i < prof.length - 1; i++) {
      const [p, u] = prof[i], [q, v] = prof[i + 1], s0 = Math.max(a, p), s1 = Math.min(b, q), at = s => u + (v - u) * (s - p) / (q - p);
      if (s1 - s0 > EPS) out.push({ s0, s1, w: at(s0), w2: at(s1) });
    }
    return out;
  }
  /* ===== โหมดโครงหลังคาเหล็ก =====
   * วางแป จันทัน ตะเข้สันอัตโนมัติ แล้วไล่แรงตามโครงจริง: แป -> จันทัน -> (ตะเข้สัน/โครงหลัก) -> คาน เป็นแรงจุด
   * ทุกชิ้นคิดเป็นคานช่วงเดียว (รวมปลายยื่น) ใช้สมดุลอย่างเดียว คิดมือตามได้
   * จั่ว/เพิงหมาแหงน: sup = แนวคานรับ (พิกัด v) ; จั่วที่มีแค่คานริม = จันทันคู่ + ขื่อ
   * ปั้นหยา: จันทันสั้นถ่ายครึ่งบนลงตะเข้สัน ตะเข้สันลงมุมและหัวสัน ; หัวสันรับด้วยโครงหลัก (จันทันคู่ + ขื่อ) ลงคานด้านยาวข้างละครึ่ง
   * คืน { edges (pts = แรงจุด), members, sum } */
  /* เสาดั้งรับอกไก่: ช่วง a..b ตามแนวอกไก่ (ระยะ u) ที่ v = mid
   * วางที่ปลายอกไก่ทั้งสอง และทุกจุดที่มีคานขวางลอดใต้อกไก่ แล้วซอยเพิ่มไม่ให้ห่างเกิน rf.pp
   * on = 'cross' ตั้งบนคานขวาง, 'long' ตั้งบนคานใต้แนวอกไก่, null = ลอย (ไม่มีคานรับ) */
  function ridgePosts(rf, g, model, a, b, mid) {
    const bs = (model && model.beams || []).map(q => { const H = Math.abs(q.y1 - q.y2) < EPS, V = Math.abs(q.x1 - q.x2) < EPS; return H === V ? null : { along: H === g.X, c: H ? q.y1 : q.x1, s0: H ? Math.min(q.x1, q.x2) : Math.min(q.y1, q.y2), s1: H ? Math.max(q.x1, q.x2) : Math.max(q.y1, q.y2) }; }).filter(Boolean);
    const cross = u => bs.some(q => !q.along && near(q.c, u) && mid >= q.s0 - EPS && mid <= q.s1 + EPS), long = u => bs.some(q => q.along && near(q.c, mid) && u >= q.s0 - EPS && u <= q.s1 + EPS);
    const fix = [a, b]; bs.forEach(q => { if (!q.along && q.c > a + EPS && q.c < b - EPS && cross(q.c) && !fix.some(u => near(u, q.c))) fix.push(q.c); }); if (b - a < EPS) fix.pop(); fix.sort((p, r) => p - r);
    const us = [fix[0]]; for (let i = 1; i < fix.length; i++) { const d = fix[i] - fix[i - 1], n = Math.max(1, Math.ceil(d / (rf.pp || ROOF_DEF.pp) - 1e-6)); for (let k = 1; k <= n; k++) us.push(k === n ? fix[i] : fix[i - 1] + d * k / n); }
    return us.map(u => ({ u, x: g.X ? u : mid, y: g.X ? mid : u, H: g.rise, P: 0, on: cross(u) ? 'cross' : long(u) ? 'long' : null, o: g.X ? 'V' : 'H' }));   // o = แนวคานขวาง (ใช้เมื่อต้องใส่คานรับเพิ่ม)
  }
  function roofFrame(rf, g, q, sup, model) {
    // dem = แรงสำหรับตรวจหน้าตัด: raf/hip/ridge = จุดแรงตามระยะราบ, posts = แรงดั้ง
    const dem = { pur: { w: 0, L: 0, oh: 0 }, ridge: null, raf: new Map(), hip: new Map(), posts: new Map() };
    const hit = (m, k, x, P, o) => { let e = m.get(k); if (!e) m.set(k, e = Object.assign({ pts: [] }, o)); e.pts.push({ x, P }); }, inc = (m, k, P, o) => { const e = m.get(k) || Object.assign({ P: 0 }, o); e.P += P; m.set(k, e); };
    const { u0, u1, v0, v1, L, B, oh, th, t } = g, members = [], P3 = (u, v, h) => g.X ? [u, v, h] : [v, u, h];
    const add = (k, a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); if (l > 0.01) members.push({ k, a, b, l }); };
    const lever = (s, x) => { let i = 0; while (i < s.length - 2 && x > s[i + 1]) i++; const f = (x - s[i]) / (s[i + 1] - s[i]); return [[i, 1 - f], [i + 1, f]]; };
    // แรงแผ่คงที่ w ช่วง a..b บนแนวรองรับ s -> แรงลงแต่ละจุด
    const spread = (s, a, b, w, f) => { const c = [a, ...s.filter(x => x > a + EPS && x < b - EPS), b]; for (let i = 0; i < c.length - 1; i++) lever(s, (c[i] + c[i + 1]) / 2).forEach(([k, r]) => f(k, w * (c[i + 1] - c[i]) * r)); };
    // แนวแปจากชายคาถึงสัน (ระยะราบ) พร้อมความกว้างรับน้ำหนัก
    const purlins = (a, b) => { const n = Math.max(1, Math.ceil((b - a) / Math.cos(th) / rf.ps - 1e-6)), d = (b - a) / n; return Array.from({ length: n + 1 }, (_, i) => ({ x: a + d * i, d: i === 0 || i === n ? d / 2 : d })); };
    const div = (a, b, s) => { const n = Math.max(1, Math.ceil((b - a) / s - 1e-6)); return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n); };
    const acc = new Map(), put = (o, c, a, b, s, P) => { const k = o + c.toFixed(4); let e = acc.get(k); if (!e) acc.set(k, e = { o, c, a, b, m: new Map() }); const j = s.toFixed(4); e.m.set(j, (e.m.get(j) || 0) + P); };
    const A = (v, u, P) => put(g.X ? 'H' : 'V', v, u0, u1, u, P), C = (u, v, P) => put(g.X ? 'V' : 'H', u, v0, v1, v, P);   // A = คานขนานสัน, C = คานขวางสัน
    // อกไก่: คานช่วงเดียวพาดระหว่างดั้ง ; strip = น้ำหนักแถบที่ลงอกไก่ตรง ๆ (ตรวจหน้าตัดเป็นแรงแผ่ ส่งลงดั้งผ่านแนวจันทันเหมือนกัน)
    let posts = []; const toRidge = (u, P, strip) => { const l = posts.length > 1 ? lever(posts.map(p => p.u), u) : [[0, 1]]; l.forEach(([k, r]) => { posts[k].P += P * r; }); if (!strip) dem.ridge.pts.push({ x: u, P }); };
    const ridgeInit = (a, b, mid) => { posts = ridgePosts(rf, g, model, a, b, mid); dem.ridge = { pts: [], sups: posts.map(p => p.u), Lb: 0 }; }, stripW = (a, b, w) => { const n = Math.max(1, Math.ceil((b - a) / 0.2)); for (let i = 0; i < n; i++) dem.ridge.pts.push({ x: a + (b - a) * (i + 0.5) / n, P: w * (b - a) / n }); };
    if (rf.type !== 'hip') {
      const us = div(u0, u1, rf.rs), a = u0 - g.ends[0].oh, b = u1 + g.ends[1].oh, mid = (v0 + v1) / 2, gable = rf.type === 'gable';
      const H = v => gable ? (B / 2 - Math.abs(v - mid)) * t : (rf.flip ? v1 - v : v - v0) * t;
      const faces = gable ? [purlins(v0 - oh, mid), purlins(v0 - oh, mid).map(p => ({ x: v0 + v1 - p.x, d: p.d }))] : [purlins(v0 - oh, v1 + oh)];
      if (gable) { sup = [...sup.filter(c => Math.abs(c - mid) > 0.05), mid].sort((p, r) => p - r); ridgeInit(u0, u1, mid); }
      dem.pur = { w: q * Math.max(...faces[0].map(p => p.d)), L: us[1] - us[0], oh: Math.max(g.ends[0].oh, g.ends[1].oh) }; if (gable) dem.ridge.Lb = dem.pur.L;
      faces.forEach((f, fi) => f.forEach((p, i) => {
        const top = gable && i === f.length - 1; if (top) stripW(a, b, q * p.d);
        spread(us, a, b, q * p.d, (k, P) => {
          lever(sup, p.x).forEach(([j, r]) => { if (Math.abs(r) < 1e-12) return; if (gable && sup[j] === mid) return toRidge(us[k], P * r, top); A(sup[j], us[k], P * r); if (H(sup[j]) > 0.05) inc(dem.posts, k + '/' + j, P * r, { H: H(sup[j]) }); });
          hit(dem.raf, k + '/' + fi, p.x, P, { sups: gable ? sup.filter(c => fi ? c >= mid : c <= mid) : sup });
        });
        if (!top) add('purlin', P3(a, p.x, H(p.x)), P3(b, p.x, H(p.x)));
      }));
      if (gable) add('ridge', P3(a, mid, H(mid)), P3(b, mid, H(mid)));
      us.forEach(u => {
        if (gable) { add('rafter', P3(u, v0 - oh, H(v0 - oh)), P3(u, mid, H(mid))); add('rafter', P3(u, v1 + oh, H(v1 + oh)), P3(u, mid, H(mid))); }
        else add('rafter', P3(u, v0 - oh, H(v0 - oh)), P3(u, v1 + oh, H(v1 + oh)));
        sup.forEach(v => { if (H(v) > 0.05 && !(gable && v === mid)) add('post', P3(u, v, 0), P3(u, v, H(v))); });
      });
    } else {
      const h = B / 2, nj = Math.max(1, Math.ceil(h / rf.rs - 1e-6)), jk = Array.from({ length: nj - 1 }, (_, i) => h * (i + 1) / nj);
      ridgeInit(u0 + h, Math.max(u0 + h, u1 - h), v0 + h); const top = (e, P) => toRidge(e ? u1 - h : u0 + h, P, true);   // หัวสัน -> ดั้งที่ปลายอกไก่ (ลงดั้งตรง ไม่ดัดอกไก่)
      const hip = (e, s, x, P) => { const r = x / h, Q = P * (1 - r), u = e ? u1 : u0, v = s ? v1 : v0; hit(dem.hip, e + '/' + s, x * Math.SQRT2, P, { sups: [0, h * Math.SQRT2] }); A(v, u, Q / 2); C(u, v, Q / 2); top(e, P * r); };   // ตะเข้สัน: มุม (แบ่งคานสองตัวเท่ากัน) กับหัวสัน
      const ps = purlins(-oh, h), H = x => x * t;
      // ผืนหนึ่งด้าน: a = ระยะตามชายคาจากมุม, x = ระยะราบตั้งฉากชายคา ; hp(k, x, P) = ตะเข้ซ้าย/ขวา, ev(a, P) = ชายคา, tp(a, P) = ปลายบนที่สูงถึงสัน
      const face = (W, J, hp, ev, tp, pt, fk) => {
        ps.forEach(p => { const x = p.x, a = x, b = W - x; if (b - a < EPS) return;
          const js = J.filter(j => j > a + EPS && j < b - EPS), s = [a, ...js, b], gap = Math.max(...s.slice(1).map((y, i) => y - s[i])); if (near(x, h)) { if (fk[0] === 'L') { stripW(u0 + a, u0 + b, q * p.d); dem.ridge.Lb = gap; } } else { dem.pur.w = Math.max(dem.pur.w, q * p.d); dem.pur.L = Math.max(dem.pur.L, gap); }
          add(near(x, h) ? 'ridge0' : 'purlin', pt(a, x), pt(b, x));
          spread(s, a, b, q * p.d, (k, P) => {
            if (k === 0) return hp(0, x, P); if (k === s.length - 1) return hp(1, x, P);
            const j = s[k], d = Math.min(j, W - j, h); hit(dem.raf, fk + '/' + j.toFixed(4), x, P, { sups: [0, d] }); ev(j, P * (1 - x / d)); const T = P * x / d;
            if (d > h - EPS) tp(j, T, near(x, h)); else hp(j < W / 2 ? 0 : 1, d, T);
          }); });
        J.forEach(j => add('rafter', pt(j, -oh), pt(j, Math.min(j, W - j, h))));
      };
      const mids = L - B > EPS ? div(h, L - h, rf.rs) : [h], JL = [...jk, ...mids, ...jk.map(j => L - j).reverse()], JS = [...jk, h, ...jk.map(j => B - j).reverse()];
      [0, 1].forEach(s => { const v = s ? v1 : v0, k = s ? -1 : 1;
        face(L, JL, (e, x, P) => hip(e, s, x, P), (a, P) => A(v, u0 + a, P), (a, P, strip) => toRidge(u0 + a, P, strip), (a, x) => P3(u0 + a, v + k * x, H(x)), 'L' + s); });
      [0, 1].forEach(e => { const u = e ? u1 : u0, k = e ? -1 : 1;
        face(B, JS, (s, x, P) => hip(e, s, x, P), (a, P) => C(u, v0 + a, P), (a, P) => top(e, P), (a, x) => P3(u + k * x, v0 + a, H(x)), 'S' + e);
        [0, 1].forEach(s => add('hip', P3(u - k * oh, s ? v1 + oh : v0 - oh, -oh * t), P3(u + k * h, v0 + h, H(h)))); });
      add('ridge', P3(u0 + h, v0 + h, H(h)), P3(u1 - h, v0 + h, H(h)));
    }
    posts.forEach(p => { add('post', [p.x, p.y, 0], [p.x, p.y, p.H]); inc(dem.posts, 'r' + p.u.toFixed(4), p.P, { H: p.H }); if (p.on === 'cross') C(p.u, (v0 + v1) / 2, p.P); else if (p.on === 'long') A((v0 + v1) / 2, p.u, p.P); });
    const edges = [...acc.values()].map(e => { const pts = [...e.m].map(([s, P]) => ({ s: +s, P })).filter(p => Math.abs(p.P) > 1e-9).sort((p, r) => p.s - r.s), W = pts.reduce((n, p) => n + p.P, 0); return { o: e.o, c: e.c, a: e.a, b: e.b, q: W / (e.b - e.a), pts, W }; }).filter(e => e.pts.length);
    const mem = members.filter(m => m.k !== 'ridge0'), sum = {}; mem.forEach(m => { const s = sum[m.k] || (sum[m.k] = { n: 0, l: 0 }); s.n++; s.l += m.l; });
    return { edges, members: mem, sum, dem, posts };
  }
  // คานช่วงเดียวเอียง (รวมปลายยื่น) รับแรงดิ่ง pts ที่ระยะราบ x บนจุดรองรับ sups: คืน M, V ตั้งฉาก, การแอ่น (คิดบนความยาวลาด แรง × cosθ)
  function slopeBeam(pts, sups, c) {
    const out = { M: 0, V: 0, defs: [], L: 0 };
    for (let i = 0; i < sups.length - 1; i++) {
      const s0 = sups[i], s1 = sups[i + 1], first = i === 0, last = i === sups.length - 2;
      const p = pts.filter(q => (q.x > s0 + EPS && q.x < s1 - EPS) || (first && q.x < s0 - EPS) || (last && q.x > s1 + EPS)); out.L = Math.max(out.L, (s1 - s0) / c);
      if (!p.length) continue;
      const nodes = []; [s0, s1, ...p.map(q => q.x)].map(x => x / c).sort((a, b) => a - b).forEach(x => { if (!nodes.length || x - nodes[nodes.length - 1] > EPS) nodes.push(x); });
      const at = x => nodes.findIndex(y => Math.abs(y - x / c) < 2 * EPS), pt = {}; p.forEach(q => { const k = at(q.x); pt[k] = (pt[k] || 0) + q.P * c; });
      const sol = solveBeam(nodes, new Set([at(s0), at(s1)]), pt, nodes.slice(1).map(() => ({ w: 0, EI: 1 }))); if (!sol) continue;
      const e = envelope(sol.elems, nodes[0], nodes[nodes.length - 1]); out.M = Math.max(out.M, e.mp, -e.mn); out.V = Math.max(out.V, e.v);
      deflect(sol, [{ s: s0 / c }, { s: s1 / c }]).forEach(g => out.defs.push({ L: g.b - g.a, cant: g.cant, EIy: Math.max(...g.pts.map(q => Math.abs(q[1]))) }));
    }
    return out;
  }
  /* ตรวจหน้าตัดโครงหลังคา: คืนตัวที่วิกฤตที่สุดของแต่ละชนิด { purlin: { sec, M, V, N, T, L, ... }, ... } */
  function roofCheck(rf, info) {
    const { dem, sum } = info.frame, g = info.geom, cs = Math.cos(g.th), sn = Math.max(Math.sin(g.th), 1e-6), tn = sn / cs, fy = rf.fy || STL.FY0, out = {};
    const defs = (s, l) => l.map(d => ({ y: d.EIy * 1e6 / (STL.ES * s.Ix), lim: d.L * 100 / (d.cant ? 180 : 360), L: d.L, cant: d.cant }));
    const use = (k, f, d) => { const sec = roofSec(rf, k), r = Object.assign({ sec, fy }, f, STL.checkMember(sec, fy, Object.assign({ defs: d ? defs(sec, d) : [] }, f))); if (!out[k] || r.ratio > out[k].ratio) out[k] = r; };
    // แป/อกไก่: คานช่วงเดียวระหว่างจันทัน (รวมปลายยื่น) ; แปดัดสองแกนเพราะวางเอียง
    const bar = (k, p, wn, wt) => { const { L, oh } = p, nodes = oh > EPS ? [0, oh, oh + L] : [0, L], si = oh > EPS ? [1, 2] : [0, 1], mk = (nd, sp) => { const sol = solveBeam(nd, new Set(sp), {}, nd.slice(1).map(() => ({ w: wn, EI: 1 }))), e = envelope(sol.elems, 0, nd[nd.length - 1]); return { M: Math.max(e.mp, -e.mn), V: e.v, d: deflect(sol, sp.map(i => ({ s: nd[i] }))).map(q => ({ L: q.b - q.a, cant: q.cant, EIy: Math.max(...q.pts.map(z => Math.abs(z[1]))) })) }; };
      const a = mk([0, L], [0, 1]), b = mk(nodes, si); use(k, { M: Math.max(a.M, b.M), V: Math.max(a.V, b.V), My: wt * Math.max(L * L / 8, oh * oh / 2), Lb: Math.max(L, oh), L }, [...a.d, ...b.d]); };
    if (sum.purlin) bar('purlin', dem.pur, dem.pur.w * cs, dem.pur.w * sn);
    if (dem.ridge && dem.ridge.sups.length > 1) { const b = slopeBeam(dem.ridge.pts, dem.ridge.sups, 1); use('ridge', { M: b.M, V: b.V, Lb: Math.min(dem.ridge.Lb, b.L), L: b.L }, b.defs); }   // ค้ำข้างที่แนวจันทัน
    const n = Math.max(1, Math.ceil((g.B / 2 + g.oh) / cs / rf.ps - 1e-6)), pd = rf.type === 'shed' ? rf.ps : (g.B / 2 + g.oh) / cs / n;   // ระยะแปจริงตามลาด = ระยะค้ำข้างจันทัน
    dem.raf.forEach(m => { const b = slopeBeam(m.pts, m.sups, cs); use('rafter', { M: b.M, V: b.V, N: b.V * tn, Lb: Math.min(pd, b.L), Lx: b.L, L: b.L }, b.defs); });
    const th = Math.atan(tn / Math.SQRT2); dem.hip.forEach(m => { const b = slopeBeam(m.pts, m.sups, Math.cos(th)); use('hip', { M: b.M, V: b.V, N: b.V * Math.tan(th), Lb: Math.min(pd * cs * Math.SQRT2 / Math.cos(th), b.L), Lx: b.L, L: b.L }, b.defs); });
    if (sum.post) dem.posts.forEach(p => use('post', { N: Math.max(0, p.P), Lb: p.H, Lx: p.H, L: p.H }));
    return out;
  }
  /* เลือกขนาดเบาสุดที่ผ่านของทุกชิ้น ในชนิดหน้าตัดที่เลือกอยู่ (ดั้งคงขนาดเดิมถ้าผ่านอยู่แล้ว) ; คืน { secs, ok } */
  function roofPick(rf, model) {
    const t = Object.assign({}, rf, { secs: Object.assign({}, ROOF_SEC, rf.secs) }), run = () => { const i = roofEdges(t, model); return roofCheck(t, i); }; let c = run();
    for (let n = 0; n < 4; n++) { const was = JSON.stringify(t.secs);
      Object.keys(c).forEach(k => { if (k === 'post' && run()[k].ok) return; const fam = STL.famOf(STL.SEC[t.secs[k]]), l = Object.values(STL.SEC).filter(s => STL.famOf(s) === fam).sort((a, b) => a.w - b.w); t.secs[k] = (l.find(s => { t.secs[k] = s.key; return run()[k].ok; }) || l[l.length - 1]).key; });
      if (JSON.stringify(t.secs) === was) break; }
    c = run(); return { secs: t.secs, ok: Object.values(c).every(r => r.ok) };
  }
  function roofEdges(rf, model) {
    const g = roofGeom(rf, model && model.roofs), { u0, u1, v0, v1, L, B, oh, th } = g, isH = g.X, mode = rf.method === 'frame', auto = mode && rf.fw === 'auto', Lt = L + g.ends[0].oh + g.ends[1].oh;
    const sup = [v0];   // แนวคานรับที่ขนานสัน
    if (rf.type !== 'hip' && rf.support === 'all' && model) [...new Set((model.beams || []).filter(b => (Math.abs(b.y1 - b.y2) < EPS) === isH).map(b => +(isH ? b.y1 : b.x1).toFixed(4)))].sort((a, b) => a - b)
      .forEach(c => { if (c > v0 + 0.05 && c < v1 - 0.05 && !uncovered(model, isH, c, u0, u1).length) sup.push(c); });
    sup.push(v1);
    // น้ำหนักโครง (กก./ตร.ม. ลาด): จากขนาดและความยาวเหล็กจริง หรือค่าที่กรอก (รวมฝ้าแล้ว)
    let frameW = rf.frame, steelKg = null; const ceil = auto ? rf.ceil ?? ROOF_DEF.ceil : 0;
    if (auto) { const s = roofFrame(rf, g, 1, sup, model).sum; steelKg = Object.keys(s).reduce((n, k) => n + s[k].l * roofSec(rf, k).w, 0); frameW = steelKg * Math.cos(th) / (rf.type === 'hip' ? (L + 2 * oh) * (B + 2 * oh) : Lt * (B + 2 * oh)); }
    const DL = (rf.cover + frameW) / Math.cos(th) + ceil, q = DL + rf.LL;
    const E1 = (v, w) => ({ o: g.X ? 'H' : 'V', c: v, a: u0, b: u1, q: w }), E2 = (u, w) => ({ o: g.X ? 'V' : 'H', c: u, a: v0, b: v1, q: w });
    let edges, kind, area, frame = null;
    if (rf.type === 'hip') {
      const wo = s => q * oh * (s + oh) / s, pk = q * B / 2, h = B / 2;   // wo = ชายคา รวมมุมครึ่งละด้าน
      const pf = (e, a, len) => { const o = wo(len); e.prof = [[a, o], [a + h, o + pk]]; if (len - B > EPS) e.prof.push([a + len - h, o + pk]); e.prof.push([a + len, o]); e.eave = o; e.peak = pk; e.trap = len - B > EPS; return e; };
      edges = [pf(E1(v0, wo(L) + pk * (1 - h / L)), u0, L), pf(E1(v1, wo(L) + pk * (1 - h / L)), u0, L), pf(E2(u0, wo(B) + pk / 2), v0, B), pf(E2(u1, wo(B) + pk / 2), v0, B)]; area = (L + 2 * oh) * (B + 2 * oh); kind = 'ปั้นหยา ลงคาน 4 ด้าน';
      if (mode) frame = roofFrame(rf, g, q, [v0, v1], model);
    } else {
      const bnd = [v0 - oh, ...sup.slice(1).map((c, i) => (c + sup[i]) / 2), v1 + oh];
      edges = sup.map((c, i) => E1(c, q * (bnd[i + 1] - bnd[i]) * Lt / L)); area = Lt * (B + 2 * oh);
      kind = `${rf.type === 'gable' ? 'จั่ว' : 'เพิงหมาแหงน'} ลงคาน ${sup.length} แนว`;
      if (mode) frame = roofFrame(rf, g, q, sup, model);
    }
    if (frame) { edges = frame.edges; kind += ` (โครงเหล็ก แรงจุด${frame.posts.length ? ` + ดั้งรับอกไก่ ${frame.posts.length} ต้น` : ''})`; }
    if (rf.load === false) { edges = []; kind = 'แสดงรูปอย่างเดียว ไม่คิดน้ำหนัก'; }
    return { edges, kind, w: q, DL, LL: rf.LL, area, areaSlope: area / Math.cos(th), geom: g, rise: g.rise, frame, auto, frameW, ceil, steelKg };
  }

  /* ---------- วิเคราะห์ทั้งแบบ ---------- */
  function analyze(model, opts) {
    opts = opts || {};
    const warnings = [], refs = [];   // refs[i] = ชิ้นงาน/ตำแหน่งของคำเตือนที่ i (ให้หน้าจอพาไปดูในผัง)
    const warn = (t, ref) => { refs[warnings.length] = ref || null; warnings.push(t); };
    const L = Object.assign({}, DEFAULT_LOADS, model.loads || {});
    if (model.loads && model.loads.slabT == null && model.loads.DL != null) L.slabT = null;   // ข้อมูลรุ่นเก่า (ยังไม่ผ่าน normalize): ใช้ DL เดิม
    // 0) รหัสซ้ำ
    const dupCheck = (arr, key, label) => {
      const seen = new Map();
      (arr || []).forEach(o => { const k = String(o[key] ?? ''); seen.set(k, (seen.get(k) || 0) + 1); });
      seen.forEach((n, k) => { if (n > 1) warn(`${label}รหัส "${k}" ซ้ำกัน ${n} รายการ (ควรตั้งรหัสไม่ให้ซ้ำ)`, { items: arr.filter(o => String(o[key] ?? '') === k) }); });
    };
    dupCheck(model.beams, 'id', 'คาน'); dupCheck(model.columns, 'id', 'เสา'); dupCheck(model.slabs, 'name', 'พื้น'); dupCheck(model.roofs || [], 'name', 'หลังคา');
    // 1) คาน
    const beams = [];
    (model.beams || []).forEach((b, i) => {
      let dir;
      if (near(b.y1, b.y2)) dir = 'H'; else if (near(b.x1, b.x2)) dir = 'V';
      else { warn(`คาน ${b.id}: ไม่อยู่ในแนว X หรือ Y (ข้าม)`, { items: [b] }); return; }
      const c = dir === 'H' ? (b.y1 + b.y2) / 2 : (b.x1 + b.x2) / 2;
      const s0 = dir === 'H' ? Math.min(b.x1, b.x2) : Math.min(b.y1, b.y2);
      const s1 = dir === 'H' ? Math.max(b.x1, b.x2) : Math.max(b.y1, b.y2);
      if (s1 - s0 < EPS) { warn(`คาน ${b.id}: ยาวเป็นศูนย์ (ข้าม)`, { items: [b] }); return; }
      let bw = +b.b || 0.2, bh = +b.h || 0.4;
      if (bw <= 0 || bh <= 0) { warn(`คาน ${b.id}: ขนาดหน้าตัดไม่ถูกต้อง ใช้ 0.20×0.40 ม.`, { items: [b] }); bw = 0.2; bh = 0.4; }
      const st = steelOf(b); if (st) { bw = st.B / 1000; bh = st.d / 1000; }
      const wSelf = st ? st.w : bw * bh * L.concrete, wWall = b.wall === false ? 0 : L.wallWeight * L.wallHeight;
      beams.push({ src: b, id: b.id, group: b.group || '-', dir, c, s0, s1, bw, bh, st, EI: EI_CONST,
        wSelf, wWall, wExtra: +b.extraUDL || 0, w: wSelf + wWall + (+b.extraUDL || 0) });
    });
    // 2) แนวคานต่อเนื่อง (รวมคานแนวเดียวกันที่ต่อชนกัน)
    //    คานเหล็กที่ไม่ได้เลือก "ต่อเนื่อง" เป็นคานช่วงเดียว: ตัดแนวที่จุดรองรับ (เสาหรือคานตั้งฉาก) ยกเว้นปลายอีกข้างลอย (คานยื่น)
    const lines = [], supAt = (o, s) => (model.columns || []).some(q => near(o.dir === 'H' ? q.y : q.x, o.c) && near(o.dir === 'H' ? q.x : q.y, s)) || beams.some(q => q.dir !== o.dir && near(q.c, s) && o.c >= q.s0 - EPS && o.c <= q.s1 + EPS);
    const pinned = (p, q, bs) => {
      if (!(p.st && !p.src.cont) && !(q.st && !q.src.cont) || !near(p.s1, q.s0) || !supAt(p, p.s1)) return false;
      const held = (o, s) => supAt(o, s) || bs.some(x => x !== o && near(x.c, o.c) && (near(x.s0, s) || near(x.s1, s)));
      return held(p, p.s0) && held(q, q.s1);
    };
    ['H', 'V'].forEach(dir => {
      const bs = beams.filter(b => b.dir === dir).sort((p, q) => p.c - q.c || p.s0 - q.s0);
      let cur = null;
      bs.forEach(b => {
        if (cur && near(cur.c, b.c) && b.s0 <= cur.s1 + EPS && !pinned(cur.beams[cur.beams.length - 1], b, bs)) { cur.beams.push(b); cur.s1 = Math.max(cur.s1, b.s1); }
        else { cur = { dir, c: b.c, s0: b.s0, s1: b.s1, beams: [b] }; lines.push(cur); }
      });
    });
    lines.forEach((ln, i) => {
      ln.idx = i;
      ln.name = (ln.dir === 'H' ? 'y=' : 'x=') + ln.c.toFixed(2) + ` [${ln.s0.toFixed(2)}–${ln.s1.toFixed(2)}]`;
      ln.beams.forEach(b => { b.line = ln; });
      ln.cols = (model.columns || []).filter(col => {
        const cc = ln.dir === 'H' ? col.y : col.x, ss = ln.dir === 'H' ? col.x : col.y;
        return near(cc, ln.c) && ss >= ln.s0 - EPS && ss <= ln.s1 + EPS;
      }).map(col => ({ col, s: ln.dir === 'H' ? col.x : col.y }));
      ln.carried = [];   // ตำแหน่งที่แนวนี้ถูกรองรับด้วยคานอื่น {s, carrier, sc}
      ln.loadsFrom = []; // คานอื่นที่วางบนแนวนี้ {line, s, sOther}
      ln.pieces = [];    // น้ำหนักพื้นแบบช่วง {s0,s1,w,src}
      ln.points = [];    // แรงกระทำจุด {s,P,from}
    });
    // 3) จุดต่อคาน (ไม่มีเสา) -> ใครวางบนใคร
    const Hs = lines.filter(l => l.dir === 'H'), Vs = lines.filter(l => l.dir === 'V'), both = [];
    const rest = (carried, carrier, A, B) => {   // A = แนวนอน, B = แนวตั้ง
      const sC = carried.dir === 'H' ? B.c : A.c, sR = carrier.dir === 'H' ? B.c : A.c;
      carried.carried.push({ s: sC, carrier, sc: sR });
      carrier.loadsFrom.push({ line: carried, s: sR, sOther: sC });
    };
    Hs.forEach(A => Vs.forEach(B => {
      const sA = B.c, sB = A.c;
      if (sA < A.s0 - EPS || sA > A.s1 + EPS || sB < B.s0 - EPS || sB > B.s1 + EPS) return;
      if ((model.columns || []).some(c => near(c.x, B.c) && near(c.y, A.c))) return;   // มีเสา = จุดรองรับของเสา
      const endA = near(sA, A.s0) || near(sA, A.s1), endB = near(sB, B.s0) || near(sB, B.s1);
      const primA = A.cols.length > 0, primB = B.cols.length > 0;
      let carried = null, carrier = null;
      if (primA && !primB) { carried = B; carrier = A; }
      else if (primB && !primA) { carried = A; carrier = B; }
      else if (primA && primB) { both.push({ A, B, endA, endB }); return; }   // ทั้งสองแนวมีเสา: ตัดสินทีหลัง
      else if (endA && !endB) { carried = A; carrier = B; }
      else if (endB && !endA) { carried = B; carrier = A; }
      else {
        warn(`จุดต่อคาน (x=${B.c.toFixed(2)}, y=${A.c.toFixed(2)}) ไม่มีเสาและไม่ชัดเจนว่าใครวางบนใคร`, { at: [B.c, A.c] });
        carried = B; carrier = A;
      }
      rest(carried, carrier, A, B);
    }));
    // 3b) ทั้งสองแนวมีเสา แต่จุดต่อไม่มีเสา: ปลายที่มาชนวางบนแนวที่วิ่งผ่าน
    //     ยกเว้นแนวที่วิ่งผ่านมีจุดรองรับไม่ถึง 2 จุด (เช่น คานริมที่ปลายคานยื่นรับไว้) -> แนวนั้นวางบนอีกแนวแทน
    const nSup = new Map(lines.map(l => [l, l.cols.length + l.carried.length]));
    both.forEach(j => { if (j.endA && !j.endB) nSup.set(j.A, nSup.get(j.A) + 1); else if (j.endB && !j.endA) nSup.set(j.B, nSup.get(j.B) + 1); });
    both.forEach(({ A, B, endA, endB }) => {
      const okA = nSup.get(A) >= 2, okB = nSup.get(B) >= 2;
      if (endA !== endB) {
        const tip = endA ? A : B, thru = endA ? B : A;
        const tipAlone = nSup.get(tip) - 1 >= 2;       // ปลายที่มาชนอยู่ได้เองโดยไม่ต้องพึ่งจุดนี้
        if (nSup.get(thru) < 2 && tipAlone) { rest(thru, tip, A, B); nSup.set(thru, nSup.get(thru) + 1); nSup.set(tip, nSup.get(tip) - 1); }
        else rest(tip, thru, A, B);
      } else if (okA && !okB) { rest(B, A, A, B); nSup.set(B, nSup.get(B) + 1); }
      else if (okB && !okA) { rest(A, B, A, B); nSup.set(A, nSup.get(A) + 1); }
      else warn(`จุดต่อคาน (x=${B.c.toFixed(2)}, y=${A.c.toFixed(2)}) ไม่มีเสา และทั้งสองแนวมีเสารองรับของตัวเอง: คิดแยกกัน ไม่ถ่ายแรงให้กันที่จุดนี้`, { at: [B.c, A.c] });
    });
    // 4) น้ำหนักจากพื้น
    const slabInfo = [];
    let totalExternal = 0, lost = 0;   // lost = น้ำหนักพื้นที่ขอบไม่มีคานรับ (ไม่อยู่ใน totalExternal)
    beams.forEach(b => { totalExternal += b.w * (b.s1 - b.s0); });
    const toBeams = (info, nm, what) => {
      info.assigned = 0; info.missing = [];
      info.edges.forEach(ed => {
        if (ed.pts) {   // โครงหลังคาเหล็ก: แรงจุดแต่ละจุดลงคานที่อยู่ตรงนั้นตัวเดียว
          let kg = 0;
          ed.pts.forEach(p => {
            const bm = beams.find(b => b.dir === ed.o && near(b.c, ed.c) && p.s >= b.s0 - EPS && p.s <= b.s1 + EPS);
            if (bm) { { const ps = info.frame && info.frame.posts.find(z => z.on && near(ed.o === 'H' ? z.x : z.y, p.s) && near(ed.o === 'H' ? z.y : z.x, ed.c)); bm.line.points.push(Object.assign({ s: p.s, P: p.P, from: ps ? `เสาดั้ง ${nm}` : nm, bm: bm.id }, ps ? { post: true } : { roof: true })); } totalExternal += p.P; info.assigned += p.P; } else kg += p.P;
          });
          if (kg > 1e-6) {
            lost += kg; info.missing.push({ o: ed.o, c: ed.c, segs: uncovered(model, ed.o === 'H', ed.c, ed.a, ed.b), lost: kg });
            warn(`${what} ${nm}: แนว ${ed.o === 'H' ? 'y' : 'x'}=${ed.c.toFixed(2)} ไม่มีคานรับจันทันบางจุด น้ำหนัก${what} ${kg.toFixed(0)} กก. หายไปจากการคำนวณ ต้องใส่คานที่แนวนี้`, { items: [info.slab || info.roof], edge: ed });
          }
          return;
        }
        beams.forEach(bm => {
          if (bm.dir !== ed.o || !near(bm.c, ed.c)) return;
          const a = Math.max(ed.a, bm.s0), b2 = Math.min(ed.b, bm.s1);
          if (b2 - a < EPS) return;
          if (ed.prof) {   // น้ำหนักรูปสามเหลี่ยม/คางหมู: แยกเป็นช่วงเส้นตรง
            profParts(ed.prof, a, b2).forEach(p => { bm.line.pieces.push(Object.assign({ src: nm }, p)); const t = (p.w + p.w2) / 2 * (p.s1 - p.s0); totalExternal += t; info.assigned += t; });
            return;
          }
          bm.line.pieces.push({ s0: a, s1: b2, w: ed.q, src: nm });
          bm.pieceSum = (bm.pieceSum || 0);
          totalExternal += ed.q * (b2 - a); info.assigned += ed.q * (b2 - a);
        });
        const segs = uncovered(model, ed.o === 'H', ed.c, ed.a, ed.b), miss = segs.reduce((s, [p, q]) => s + q - p, 0);
        if (!segs.length) return;
        const kg = ed.prof ? segs.reduce((t, [p, q]) => t + profParts(ed.prof, p, q).reduce((u, x) => u + (x.w + x.w2) / 2 * (x.s1 - x.s0), 0), 0) : ed.q * miss; lost += kg; info.missing.push({ o: ed.o, c: ed.c, segs, lost: kg });
        warn(`${what} ${nm}: ขอบ ${ed.o === 'H' ? 'y' : 'x'}=${ed.c.toFixed(2)} ไม่มีคานรองรับตลอดช่วง (ขาด ${miss.toFixed(2)} ม.) น้ำหนัก${what} ${kg.toFixed(0)} กก. หายไปจากการคำนวณ ต้องใส่คานที่ขอบนี้`, { items: [info.slab || info.roof], edge: ed });
      });
    };
    (model.slabs || []).forEach(sl => {
      const info = slabEdges(sl, L); info.slab = sl; slabInfo.push(info); toBeams(info, sl.name || sl.id, 'พื้น');
      // พื้นหล่อในที่ทางเดียว: ต้องมีคานรอบ ตรวจขอบด้านสั้น (ไม่รับแรงพื้นในการคำนวณ) ด้วย
      if (info.oneWay) {
        const x1 = Math.min(sl.x1, sl.x2), x2 = Math.max(sl.x1, sl.x2), y1 = Math.min(sl.y1, sl.y2), y2 = Math.max(sl.y1, sl.y2);
        const ends = info.edges[0].o === 'H' ? [['V', x1, y1, y2], ['V', x2, y1, y2]] : [['H', y1, x1, x2], ['H', y2, x1, x2]];
        ends.forEach(([o, c, a, b]) => {
          const segs = uncovered(model, o === 'H', c, a, b); if (!segs.length) return;
          info.missing.push({ o, c, segs, lost: 0 });
          warn(`พื้น ${sl.name || sl.id}: ขอบด้านสั้น ${o === 'H' ? 'y' : 'x'}=${c.toFixed(2)} ไม่มีคาน (ขาด ${segs.reduce((s, [p, q]) => s + q - p, 0).toFixed(2)} ม.) พื้นหล่อในที่ทางเดียวควรมีคานรอบ`, { items: [sl], edge: { o, c, a, b } });
        });
      }
    });
    const roofInfo = (model.roofs || []).map(rf => { const info = roofEdges(rf, model); info.roof = rf; toBeams(info, rf.name, 'หลังคา');
      // เสาดั้งลอย: ไม่มีคานรับใต้ดั้ง
      if (info.frame && rf.load !== false) { const g = info.geom, fl = info.frame.posts.filter(p => !p.on && p.P > 0.5);
        fl.forEach(p => { lost += p.P; info.missing.push({ o: p.o, c: p.u, segs: [[g.v0, g.v1]], lost: p.P, post: true });
          warn(`หลังคา ${rf.name}: เสาดั้งที่ x=${p.x.toFixed(2)} y=${p.y.toFixed(2)} ลอย ไม่ได้ตั้งบนคาน น้ำหนัก ${p.P.toFixed(0)} กก. หายไปจากการคำนวณ ให้ใส่คานขื่อรับดั้งที่แนว ${p.o === 'H' ? 'y' : 'x'}=${p.u.toFixed(2)} (จาก ${p.o === 'H' ? 'x' : 'y'}=${g.v0.toFixed(2)} ถึง ${g.v1.toFixed(2)})`, { items: [rf], at: [p.x, p.y], edge: { o: p.o, c: p.u, a: g.v0, b: g.v1 } }); }); }
      if (info.auto) { info.check = roofCheck(rf, info); const N = { purlin: 'แป', ridge: 'อกไก่', rafter: 'จันทัน', hip: 'ตะเข้สัน', post: 'ดั้ง' }, bad = Object.keys(info.check).filter(k => !info.check[k].ok); if (bad.length) warn(`หลังคา ${rf.name}: เหล็กโครงหลังคาไม่ผ่าน: ${bad.map(k => `${N[k]} ${info.check[k].sec.name}`).join(', ')}`, { items: [rf] }); }
      return info; });
    // น้ำหนักซ้ำ: หลังคาที่คิดน้ำหนักทับหลังคาอื่นหรือทับพื้นในชั้นเดียวกัน
    const over = (a, b) => Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2)) - Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2)) > 0.01 && Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2)) - Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2)) > 0.01;
    const rfL = (model.roofs || []).filter(q => q.load !== false);
    rfL.forEach((q, i) => {
      rfL.slice(i + 1).forEach(o => { if (over(q, o)) warn(`หลังคา ${q.name} กับ ${o.name} ซ้อนกัน น้ำหนักส่วนที่ซ้อนคิดซ้ำ`, { items: [q, o] }); });
      const sl = (model.slabs || []).filter(o => over(q, o));
      if (sl.length) warn(`หลังคา ${q.name} อยู่เหนือพื้น ${sl.map(o => o.name || o.id).join(', ')} ในชั้นเดียวกัน: ถ้าพื้นนั้นใส่แทนน้ำหนักหลังคาไว้แล้ว น้ำหนักจะคิดซ้ำ`, { items: [q, ...sl] });
    });
    // 5) ลำดับการคำนวณ: คานที่ถูกวางบนแนวอื่นต้องคำนวณก่อน
    // 4a) แรงที่ใส่เองบนคาน
    const userLoads = [];
    beams.forEach(bm => (bm.src.loads || []).forEach(q => {
      const len = bm.s1 - bm.s0, v = +q.v || 0, note = q.note || ''; if (!v) return;
      if (q.type === 'P') {
        if (!(q.a >= 0 && q.a <= len + EPS)) { warn(`คาน ${bm.id}: แรงจุด ${v} กก. ที่ระยะ ${q.a} ม. อยู่นอกคาน (คานยาว ${len.toFixed(2)} ม.) ไม่ถูกนำมาคิด`, { items: [bm.src] }); return; }
        const s = bm.s0 + Math.min(q.a, len);
        bm.line.points.push({ s, P: v, from: `ใส่เอง ${bm.id}${note ? ': ' + note : ''}`, user: true }); totalExternal += v;
        userLoads.push({ beam: bm.id, type: 'P', v, s0: s, s1: s, a: q.a, b: q.a, note, total: v });
      } else {
        const a = Math.max(0, q.a), b2 = Math.min(len, q.b);
        if (q.b > len + EPS) warn(`คาน ${bm.id}: แรงแผ่ ${v} กก./ม. ช่วง ${q.a}–${q.b} ม. เลยปลายคาน (คานยาว ${len.toFixed(2)} ม.) คิดเฉพาะส่วนที่อยู่บนคาน`, { items: [bm.src] });
        if (!(b2 - a > EPS)) return;
        bm.line.pieces.push({ s0: bm.s0 + a, s1: bm.s0 + b2, w: v, src: `${bm.id}${note ? ': ' + note : ''}`, user: true }); totalExternal += v * (b2 - a);
        userLoads.push({ beam: bm.id, type: 'w', v, s0: bm.s0 + a, s1: bm.s0 + b2, a, b: b2, note, total: v * (b2 - a) });
      }
    }));
    // 4b) แรงจุดจากภายนอก (เสาชั้นบนที่ไม่มีเสาชั้นนี้รองรับ) -> ลงคานที่ผ่านตำแหน่งนั้น
    (opts.ext || []).forEach(e => {
      const cand = lines.filter(ln => { const c = ln.dir === 'H' ? e.y : e.x, sx = ln.dir === 'H' ? e.x : e.y; return near(c, ln.c) && sx >= ln.s0 - EPS && sx <= ln.s1 + EPS; });
      const sOf = ln => ln.dir === 'H' ? e.x : e.y;
      const ln = cand.find(l => !l.carried.some(c => near(c.s, sOf(l)))) || cand[0];
      if (!ln) { warn(`${e.from}: ไม่มีเสาหรือคานรองรับที่ (x=${e.x.toFixed(2)}, y=${e.y.toFixed(2)}) แรง ${e.P.toFixed(0)} กก. ไม่ถูกนำมาคิด`, { at: [e.x, e.y] }); return; }
      ln.points.push({ s: sOf(ln), P: e.P, from: e.from, ext: true }); totalExternal += e.P;
    });
    const order = []; const state = new Map();
    const visit = (ln, stack) => {
      if (state.get(ln) === 2) return;
      if (state.get(ln) === 1) { warn(`พบการรองรับวนรอบที่แนว ${ln.name}`, { items: ln.beams.map(b => b.src) }); return; }
      state.set(ln, 1);
      ln.loadsFrom.forEach(r => visit(r.line, stack));
      state.set(ln, 2); order.push(ln);
    };
    lines.forEach(l => visit(l, []));
    // 6) แก้ทีละแนว
    const colRes = new Map(); (model.columns || []).forEach(c => { colRes.set(c, { col: c, R: 0, parts: [] }); });   // แยกตามตัวเสา ไม่ใช่รหัส (กันรหัสซ้ำทับกัน)
    order.forEach(ln => {
      const sup = [];   // {s, type, col|carrier}
      ln.cols.forEach(c => sup.push({ s: c.s, type: 'col', col: c.col }));
      ln.carried.forEach(c => { if (!sup.some(x => near(x.s, c.s))) sup.push({ s: c.s, type: 'beam', carrier: c.carrier, sc: c.sc }); });
      if (sup.length < 1) { warn(`แนว ${ln.name}: ไม่มีจุดรองรับ (ไม่มีเสาและไม่ได้วางบนคาน)`, { items: ln.beams.map(b => b.src) }); ln.error = 'ไม่มีจุดรองรับ'; return; }
      // node
      const pos = [ln.s0, ln.s1]; sup.forEach(x => pos.push(x.s));
      ln.pieces.forEach(p => { pos.push(p.s0, p.s1); });
      ln.beams.forEach(b => { pos.push(b.s0, b.s1); });
      ln.loadsFrom.forEach(r => { r.P = null; pos.push(r.s); });
      ln.points.forEach(p => pos.push(p.s));
      pos.sort((a, b) => a - b);
      const nodes = []; pos.forEach(p => { if (p < ln.s0 - EPS || p > ln.s1 + EPS) return; if (!nodes.length || p - nodes[nodes.length - 1] > EPS) nodes.push(p); });
      const idxOf = s => { let bi = 0; nodes.forEach((n, i) => { if (Math.abs(n - s) < Math.abs(nodes[bi] - s)) bi = i; }); return bi; };
      const elems = [];
      for (let i = 0; i < nodes.length - 1; i++) {
        const mid = (nodes[i] + nodes[i + 1]) / 2;
        const bm = ln.beams.find(b => mid >= b.s0 && mid <= b.s1) || ln.beams[0];
        let w = bm.w, dw = 0;
        ln.pieces.forEach(p => { if (!(mid > p.s0 && mid < p.s1)) return; const k = ((p.w2 ?? p.w) - p.w) / (p.s1 - p.s0); w += p.w + k * (nodes[i] - p.s0); dw += k * (nodes[i + 1] - nodes[i]); });
        elems.push({ w, dw, EI: bm.EI });
      }
      const pt = {};
      ln.points.forEach(p => { const i = idxOf(p.s); pt[i] = (pt[i] || 0) + p.P; });
      const supIdx = new Set(sup.map(x => idxOf(x.s)));
      if (supIdx.size < 2 && nodes.length > 1) {
        // รองรับจุดเดียว: ใช้ได้เฉพาะกรณีไม่มีโมเมนต์ (ไม่เสถียร)
        warn(`แนว ${ln.name}: มีจุดรองรับเพียงจุดเดียว (ไม่เสถียร)${ln.beams.some(b => b.st && !b.src.cont) ? ' ถ้าเป็นคานเหล็กที่ต่อเนื่องกับช่วงข้างเคียง ให้เลือก “ต่อเนื่อง” ที่คานเหล็ก' : ''}`, { items: ln.beams.map(b => b.src) }); ln.error = 'ไม่เสถียร'; return;
      }
      const sol = solveBeam(nodes, supIdx, pt, elems);
      if (!sol) { warn(`แนว ${ln.name}: โครงสร้างไม่เสถียร`, { items: ln.beams.map(b => b.src) }); ln.error = 'ไม่เสถียร'; return; }
      ln.nodes = nodes; ln.sol = sol; ln.sup = sup; ln.supIdx = supIdx;
      ln.reactions = sup.map(x => ({ s: x.s, R: sol.reactions[idxOf(x.s)], type: x.type, col: x.col, carrier: x.carrier }));
      ln.reactions.forEach(r => {
        if (r.type === 'col') {
          const cr = colRes.get(r.col); cr.R += r.R; cr.parts.push({ line: ln.name, R: r.R });
        } else {
          if (r.R < -1) warn(`แนว ${ln.name}: เกิดแรงยกขึ้น ${r.R.toFixed(0)} กก. ที่จุดรองรับบนคาน`, { at: ln.dir === 'H' ? [r.s, ln.c] : [ln.c, r.s], items: ln.beams.map(b => b.src) });
          r.carrier.points.push({ s: r.carrier ? ln.carried.find(c => near(c.s, r.s)).sc : 0, P: r.R, from: ln.name });
        }
      });
      ln.reactions.forEach(r => { if (r.type === 'col' && r.R < -1) warn(`แนว ${ln.name}: เกิดแรงยกขึ้น ${r.R.toFixed(0)} กก. ที่เสา ${r.col.id} (แนวนี้เพียงอย่างเดียว; แรงรวมที่เสาดูในตาราง)`, { items: [r.col] }); });
      // แรงกระทำจุดที่คานอื่นส่งมา (บันทึกไว้สำหรับแสดงผล)
    });
    // 6b) แนวเดียวกันมีทั้งเหล็กและ คสล. ต่อเนื่องกัน
    lines.forEach(ln => { if (ln.beams.some(b => b.st) && ln.beams.some(b => !b.st)) warn(`แนว ${ln.name}: คานเหล็กต่อเนื่องกับคาน คสล. คิด EI คงที่ตลอดแนว รอยต่อต้องออกแบบให้ถ่ายโมเมนต์ได้จริง`, { items: ln.beams.map(b => b.src) }); });
    // 7) สรุปผลรายคาน/กลุ่ม/เสา
    const beamRes = beams.map(b => {
      const ln = b.line;
      const r = { id: b.id, group: b.group, line: ln.name, dir: ln.dir, s0: b.s0, s1: b.s1, w: b.w, wSelf: b.wSelf + b.wWall + b.wExtra, wBeam: b.wSelf, wWall: b.wWall, wExtra: b.wExtra, bw: b.bw, bh: b.bh, sec: b.st };
      if (ln.sol) {
        const e = envelope(ln.sol.elems, b.s0, b.s1);
        r.mp = e.mp; r.mn = e.mn; r.v = e.v;
        let wm = 0; ln.sol.elems.forEach(el => { const mid = (el.x0 + el.x1) / 2; if (mid > b.s0 && mid < b.s1) wm = Math.max(wm, el.w, el.w + el.dw); });
        r.wMax = wm;
        if (b.st) {
          const segs = (ln.defl || (ln.defl = deflect(ln.sol, ln.sup))).filter(g => Math.min(g.b, b.s1) - Math.max(g.a, b.s0) > EPS);
          const defs = segs.map(g => { const l = g.b - g.a; return { y: Math.max(...g.pts.filter(p => p[0] >= b.s0 - EPS && p[0] <= b.s1 + EPS).map(p => Math.abs(p[1]))) * 1e6 / (STL.ES * b.st.Ix), lim: l * 100 / (g.cant ? 180 : 360), L: l, cant: g.cant }; });
          const fy = +b.src.fy || STL.FY0, Lb = +b.src.Lb || Math.max(...segs.map(g => g.b - g.a)), M = Math.max(r.mp, -r.mn);
          r.steel = Object.assign({ sec: b.st, fy, Lb, M, V: r.v, cont: !!b.src.cont }, STL.check(b.st, fy, { M, V: r.v, Lb, defs }));
          if (!r.steel.ok) warn(`คานเหล็ก ${b.id} (${b.st.name}) ไม่ผ่าน: ${[r.steel.rb > 1.0005 && `หน่วยแรงดัด ${r.steel.fb.toFixed(0)} > ${r.steel.Fb.toFixed(0)} ksc`, r.steel.rv > 1.0005 && `หน่วยแรงเฉือน ${r.steel.fv.toFixed(0)} > ${r.steel.Fv.toFixed(0)} ksc`, r.steel.rd > 1.0005 && `แอ่น ${r.steel.def.y.toFixed(2)} > ${r.steel.def.lim.toFixed(2)} ซม.`, r.steel.thin && 'ผนังกล่องบางเกินเกณฑ์สำหรับ Fy นี้'].filter(Boolean).join(', ')}`, { items: [b.src] });
        }
      } else { r.mp = r.mn = r.v = NaN; r.wMax = NaN; }
      return r;
    });
    const groups = {};
    beamRes.forEach(r => {
      const g = groups[r.group] || (groups[r.group] = { name: r.group, members: [], mp: 0, mn: 0, v: 0, wMax: 0 });
      g.members.push(r.id);
      if (!isNaN(r.mp)) { g.mp = Math.max(g.mp, r.mp); g.mn = Math.min(g.mn, r.mn); g.v = Math.max(g.v, r.v); g.wMax = Math.max(g.wMax, r.wMax); }
    });
    Object.values(groups).forEach(g => { const m = beams.filter(b => b.group === g.name); g.steel = m.length > 0 && m.every(b => b.st); if (!g.steel && m.some(b => b.st)) warn(`กลุ่มคาน ${g.name} มีทั้งคาน คสล. และคานเหล็ก ควรแยกชื่อกลุ่ม เพราะค่าสูงสุดของกลุ่มใช้ออกแบบเหล็กเสริม`, { items: m.map(b => b.src) }); });
    const colList = [...colRes.values()];
    const totalReact = colList.reduce((s, c) => s + c.R, 0);
    // ตรวจสมดุล: เสา + (คานที่ไม่ได้ลงเสา) ; ถ้ามีแนวที่คำนวณไม่ได้ ข้าม
    const unsolved = lines.some(l => l.error);
    if (!unsolved && Math.abs(totalReact - totalExternal) > 0.5)
      warn(`สมดุลแรงคลาดเคลื่อน: น้ำหนักทั้งหมด ${totalExternal.toFixed(0)} กก. แต่แรงที่เสา ${totalReact.toFixed(0)} กก.`);
    return { lines, beams: beamRes, groups, columns: colList, slabs: slabInfo, roofs: roofInfo, warnings, refs, totalExternal, totalReact, lost, userLoads, loads: L, order };
  }

  /* จุดที่ควรแบ่งคาน: เสาที่อยู่บนคาน และคานแนวตั้งฉากที่ตัดผ่าน/มาชน (ไม่นับที่ปลายคานเอง)
   * คืนตำแหน่งตามแนวคาน (x ของคานนอน, y ของคานตั้ง) เรียงจากน้อยไปมาก ; skip = index คานที่ไม่ต้องดู */
  function splitPoints(model, b, skip) {
    const horiz = near(b.y1, b.y2), c = horiz ? b.y1 : b.x1;
    const s0 = horiz ? Math.min(b.x1, b.x2) : Math.min(b.y1, b.y2), s1 = horiz ? Math.max(b.x1, b.x2) : Math.max(b.y1, b.y2);
    const inner = v => v > s0 + 0.01 && v < s1 - 0.01, pts = [];
    (model.columns || []).forEach(col => { const cc = horiz ? col.y : col.x, ss = horiz ? col.x : col.y; if (near(cc, c) && inner(ss)) pts.push(ss); });
    (model.beams || []).forEach((o, i) => {
      if (i === skip || o === b) return;
      const oh = near(o.y1, o.y2); if (oh === horiz) return;            // สนใจเฉพาะคานตั้งฉาก
      const oc = oh ? o.y1 : o.x1, a0 = oh ? Math.min(o.x1, o.x2) : Math.min(o.y1, o.y2), a1 = oh ? Math.max(o.x1, o.x2) : Math.max(o.y1, o.y2);
      if (inner(oc) && c >= a0 - EPS && c <= a1 + EPS) pts.push(oc);
    });
    pts.sort((p, q) => p - q);
    return pts.filter((v, i) => i === 0 || v - pts[i - 1] > EPS);
  }
  /* ส่วนของช่วง [s0,s1] บนแนวคาน (horiz, c) ที่ยังไม่มีคานแนวเดียวกันทับอยู่ */
  function uncovered(model, horiz, c, s0, s1, skip) {
    let segs = [[s0, s1]];
    (model.beams || []).forEach((o, i) => {
      if (i === skip || near(o.y1, o.y2) !== horiz || !near(horiz ? o.y1 : o.x1, c)) return;
      const a = horiz ? Math.min(o.x1, o.x2) : Math.min(o.y1, o.y2), z = horiz ? Math.max(o.x1, o.x2) : Math.max(o.y1, o.y2);
      segs = segs.flatMap(([p, q]) => (z <= p + EPS || a >= q - EPS) ? [[p, q]] : [[p, Math.max(p, a)], [Math.min(q, z), q]].filter(([u, v]) => v - u > 0.01));
    });
    return segs;
  }

  /* ค่าสำหรับวาดแผนภาพของแนวคาน */
  function diagram(line, n = 24) {
    if (!line.sol) return null;
    const pts = [];
    line.sol.elems.forEach(el => {
      const len = el.x1 - el.x0;
      for (let i = 0; i <= n; i++) {
        const s = len * i / n;
        pts.push({ x: el.x0 + s, M: Mat(el, s), V: Vat(el, s), br: i === 0 || i === n });
      }
    });
    return pts;
  }

  /* ---------- คัดลอก / ย้าย / กลับด้าน ----------
   * f = { dx, dy } เลื่อน หรือ { axis: 'x'|'y', c } กลับด้านรอบแกน x = c หรือ y = c ; คืนชิ้นใหม่ (ไม่แก้ของเดิม) */
  function transformItem(t, o, f) {
    const r = v => Math.round(v * 1e6) / 1e6, q = JSON.parse(JSON.stringify(o));
    const X = v => r(f.axis === 'x' ? 2 * f.c - v : v + (f.dx || 0)), Y = v => r(f.axis === 'y' ? 2 * f.c - v : v + (f.dy || 0));
    if (t === 'col') { q.x = X(q.x); q.y = Y(q.y); return q; }
    ['x1', 'x2'].forEach(k => { q[k] = X(q[k]); }); ['y1', 'y2'].forEach(k => { q[k] = Y(q[k]); });
    // แรงที่ใส่เองวัดจากปลายซ้าย/บน: กลับด้านตามแนวคานต้องวัดจากอีกปลาย
    if (t === 'beam' && q.loads && f.axis === (near(o.y1, o.y2) ? 'x' : 'y')) { const L = beamLen(o); q.loads = q.loads.map(p => p.type === 'P' ? Object.assign({}, p, { a: r(L - p.a) }) : Object.assign({}, p, { a: r(L - p.b), b: r(L - p.a) })); }
    if (t === 'roof' && q.type === 'shed' && f.axis === (q.ridge === 'X' ? 'y' : 'x')) q.flip = !q.flip;   // ด้านสูงของเพิงสลับข้าง
    return q;
  }
  /* เพิ่มสำเนาของ items [{ t, o }] ลงใน model ; ส่วนที่ทับของเดิมไม่สร้างซ้ำ ; คืน { added: [{ t, i }], skipped } */
  function copyItems(model, items, f) {
    const ARR = { beam: 'beams', col: 'columns', slab: 'slabs', roof: 'roofs' }, added = []; let skipped = 0;
    const box = q => [Math.min(q.x1, q.x2), Math.max(q.x1, q.x2), Math.min(q.y1, q.y2), Math.max(q.y1, q.y2)];
    const over = (a, b) => { const p = box(a), q = box(b); return Math.min(p[1], q[1]) - Math.max(p[0], q[0]) > 0.01 && Math.min(p[3], q[3]) - Math.max(p[2], q[2]) > 0.01; };
    const push = (t, q) => { const arr = model[ARR[t]], key = t === 'beam' || t === 'col' ? 'id' : 'name', used = new Set(arr.map(a => String(a[key]))); let id = null;
      if (t === 'col') { const g = model.grid || { x: [], y: [] }, a = g.x.find(v => near(v.v, q.x)), b = g.y.find(v => near(v.v, q.y)); if (a && b && !used.has(a.n + b.n)) id = a.n + b.n; }
      if (!id) { const pre = t === 'col' ? 'C' : (/^(.*?)\d+[a-z]?$/.exec(q[key]) || [0, { beam: 'B', slab: 'G', roof: 'RF' }[t]])[1]; let n = arr.length + 1; while (used.has(pre + n)) n++; id = pre + n; }
      q[key] = id; arr.push(q); added.push({ t, i: arr.length - 1 }); };
    // เสาก่อน แล้วคาน พื้น หลังคา
    ['col', 'beam', 'slab', 'roof'].forEach(t => items.filter(x => x.t === t).forEach(({ o }) => {
      const q = transformItem(t, o, f);
      if (t === 'col') { if (model.columns.some(c => near(c.x, q.x) && near(c.y, q.y))) skipped++; else push(t, q); return; }
      if (t !== 'beam') { if (model[ARR[t]].some(a => over(a, q))) skipped++; else push(t, q); return; }
      const hz = near(q.y1, q.y2), k = hz ? 'x' : 'y', c = hz ? q.y1 : q.x1, s0 = Math.min(q[k + 1], q[k + 2]), s1 = Math.max(q[k + 1], q[k + 2]), segs = uncovered(model, hz, c, s0, s1), fwd = q[k + 2] >= q[k + 1];
      if (!segs.length) { skipped++; return; }
      segs.forEach(([u, v]) => { const p = Object.assign({}, q, { [k + 1]: fwd ? u : v, [k + 2]: fwd ? v : u }); if (q.loads) p.loads = sliceLoads(q.loads, u - s0, v - s0, s1 - s0); push(t, p); });
    }));
    return { added, skipped };
  }
  /* ---------- สร้างผังจากระยะกริด ----------
   * อ่านระยะช่วง "4, 4.5 3" หรือ "3@4" (3 ช่วง ช่วงละ 4 ม.) -> [ช่วง...] ; ผิดรูปแบบคืน null */
  function parseSpans(t) {
    const out = []; for (const w of String(t).trim().split(/[\s,;+]+/).filter(Boolean)) {
      const m = /^(?:(\d+)[@*xX×])?(\d+(?:\.\d+)?|\.\d+)$/.exec(w); if (!m) return null;
      const n = m[1] ? +m[1] : 1, v = +m[2]; if (!(n >= 1 && v >= 0.1 && v <= 100) || out.length + n > 40) return null; for (let i = 0; i < n; i++) out.push(v);
    }
    return out.length ? out : null;
  }
  /* o = { xs, ys (ระยะช่วง), levels, height, b, h, col, beams, slab: ''|'precast'|'cast' } -> อาคารใหม่ */
  function gridBuilding(o) {
    const B = defaultBuilding(), cum = a => a.reduce((r, v) => r.concat(Math.round((r[r.length - 1] + v) * 1e4) / 1e4), [0]), X = cum(o.xs), Y = cum(o.ys);
    const letter = i => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);
    B.grid.x = X.map((v, i) => ({ n: String(i + 1), v })); B.grid.y = Y.map((v, i) => ({ n: letter(i), v }));
    const one = i => { const L = { name: 'ชั้น ' + (i + 1), height: o.height || null, loads: Object.assign({}, B.levels[0].loads), beams: [], columns: [], slabs: [], roofs: [] };
      Y.forEach((y, j) => X.forEach((x, k) => L.columns.push({ id: B.grid.x[k].n + B.grid.y[j].n, x, y, cx: o.col, cy: o.col })));
      const bm = (x1, y1, x2, y2) => L.beams.push({ id: 'B' + (L.beams.length + 1), group: '-', x1, y1, x2, y2, b: o.b, h: o.h });
      if (o.beams !== false) { Y.forEach(y => X.slice(1).forEach((x, k) => bm(X[k], y, x, y))); X.forEach(x => Y.slice(1).forEach((y, k) => bm(x, Y[k], x, y))); }
      if (o.slab) Y.slice(1).forEach((y, j) => X.slice(1).forEach((x, k) => L.slabs.push({ name: 'G' + (L.slabs.length + 1), type: o.slab, dir: x - X[k] <= y - Y[j] ? 'X' : 'Y', x1: X[k], y1: Y[j], x2: x, y2: y })));
      return L; };
    B.levels = Array.from({ length: Math.max(1, o.levels || 1) }, (_, i) => one(i)); return B;
  }

  const api = { transformItem, copyItems, parseSpans, gridBuilding, STL, steelOf, beamSize, deflect, beamLen, sliceLoads, analyze, analyzeBuilding, normalizeBuilding, defaultBuilding, levelModel, diagram, defaultModel, normalizeModel, designParams, STEEL_FY, DEFAULT_DESIGN, DL_LIB, LL_LIB, parseLoadLines, slabEdges, slabDL, roofEdges, roofShape, ROOF_DEF, ROOF_SEC, roofSec, roofCheck, roofPick, slopeBeam, lostWhat, splitPoints, uncovered, solveBeam, near, EPS, SCHEMA };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BeamEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
