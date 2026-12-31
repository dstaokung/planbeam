// ทดสอบตัวคำนวณกับกรณีที่รู้คำตอบแน่นอน (สูตรมาตรฐาน)
const E = require('../js/engine.js');

let fail = 0, pass = 0;
function eq(name, got, exp, tol = 1) {
  if (Math.abs(got - exp) <= tol) pass++;
  else { fail++; console.log(`FAIL ${name}: ได้ ${got} คาดว่า ${exp}`); }
}
function ok(name, cond) { if (cond) pass++; else { fail++; console.log(`FAIL ${name}`); } }

// โมเดลว่าง: ไม่คิดน้ำหนักตัวคาน/ผนัง เพื่อให้ใส่น้ำหนักเองได้ตรง ๆ
function model(o) {
  return Object.assign({ meta: { name: 't' }, grid: { x: [], y: [] },
    loads: { DL: 0, LL: 0, wallWeight: 0, wallHeight: 0, concrete: 0 }, beams: [], columns: [], slabs: [] }, o);
}
const beam = (id, x1, y1, x2, y2, w = 0, extra = {}) => Object.assign({ id, group: id, x1, y1, x2, y2, extraUDL: w, wall: false }, extra);
const col = (id, x, y) => ({ id, x, y });
const R = (r, id) => r.columns.find(c => c.col.id === id).R;
const G = (r, name) => r.groups[name];

// 1) คานช่วงเดียว L=4 w=1000: R = wL/2, M+ = wL²/8, V = wL/2
{
  const r = E.analyze(model({ beams: [beam('B1', 0, 0, 4, 0, 1000)], columns: [col('C1', 0, 0), col('C2', 4, 0)] }));
  eq('ช่วงเดียว R1', R(r, 'C1'), 2000); eq('ช่วงเดียว R2', R(r, 'C2'), 2000);
  eq('ช่วงเดียว M+', G(r, 'B1').mp, 2000); eq('ช่วงเดียว M-', G(r, 'B1').mn, 0); eq('ช่วงเดียว V', G(r, 'B1').v, 2000);
  ok('ช่วงเดียว ไม่มีคำเตือน', r.warnings.length === 0);
}

// 2) คานต่อเนื่องสองช่วงเท่ากัน L=4: R ปลาย 0.375wL, R กลาง 1.25wL, M- = wL²/8, M+ = 9wL²/128
{
  const r = E.analyze(model({ beams: [beam('B1', 0, 0, 4, 0, 1000), beam('B2', 4, 0, 8, 0, 1000)],
    columns: [col('C1', 0, 0), col('C2', 4, 0), col('C3', 8, 0)] }));
  eq('สองช่วง R ปลาย', R(r, 'C1'), 1500); eq('สองช่วง R กลาง', R(r, 'C2'), 5000);
  eq('สองช่วง M-', G(r, 'B1').mn, -2000); eq('สองช่วง M+', G(r, 'B1').mp, 1125, 2); eq('สองช่วง V', G(r, 'B1').v, 2500);
}

// 3) คานยื่น 1 ม. ต่อจากช่วง 4 ม.: M- ที่หัวเสา = w·a²/2
{
  const r = E.analyze(model({ beams: [beam('B1', 0, 0, 4, 0, 1000), beam('K1', 4, 0, 5, 0, 1000)],
    columns: [col('C1', 0, 0), col('C2', 4, 0)] }));
  eq('คานยื่น M-', G(r, 'K1').mn, -500); eq('คานยื่น รวมแรง', R(r, 'C1') + R(r, 'C2'), 5000);
  eq('คานยื่น R2', R(r, 'C2'), 5000 * 2.5 / 4);
}

// 4) คานวางบนคาน: คานรอง x=2 ช่วง 4 ม. วางกลางคานหลักสองตัว -> แรงจุด P=2000 กลางคานหลัก
{
  const r = E.analyze(model({
    beams: [beam('H1', 0, 0, 4, 0), beam('H2', 0, 4, 4, 4), beam('S1', 2, 0, 2, 4, 1000)],
    columns: [col('A1', 0, 0), col('A2', 4, 0), col('B1', 0, 4), col('B2', 4, 4)] }));
  ['A1', 'A2', 'B1', 'B2'].forEach(c => eq('คานบนคาน R ' + c, R(r, c), 1000));
  eq('คานบนคาน M คานหลัก = PL/4', G(r, 'H1').mp, 2000); eq('คานบนคาน M คานรอง', G(r, 'S1').mp, 2000);
  ok('คานบนคาน ไม่มีคำเตือน', r.warnings.length === 0);
}

// 5) พื้นสำเร็จรูปพาด X 4×4 w=100: คานแนวตั้งรับ w·L/2 = 200 กก./ม.
{
  const e = E.slabEdges({ type: 'precast', dir: 'X', x1: 0, y1: 0, x2: 4, y2: 4 }, { DL: 100, LL: 0 });
  ok('สำเร็จรูป มี 2 ขอบแนวตั้ง', e.edges.length === 2 && e.edges.every(x => x.o === 'V'));
  eq('สำเร็จรูป q', e.edges[0].q, 200, 1e-9);
}

// 6) พื้นหล่อในที่สองทาง 4×4 w=300: m=1 ทุกขอบ = w·lx/3 = 400
{
  const e = E.slabEdges({ type: 'cast', x1: 0, y1: 0, x2: 4, y2: 4 }, { DL: 200, LL: 100 });
  ok('สองทาง มี 4 ขอบ', e.edges.length === 4);
  e.edges.forEach((x, i) => eq('สองทาง q' + i, x.q, 400, 1e-9));
}

// 7) พื้นหล่อในที่ 2×5 (ly/lx ≥ 2) = ทางเดียวพาดด้านสั้น ลงคานแนวยาว
{
  const e = E.slabEdges({ type: 'cast', x1: 0, y1: 0, x2: 2, y2: 5 }, { DL: 100, LL: 0 });
  ok('ทางเดียว ลงคานแนวตั้ง 2 ขอบ', e.edges.length === 2 && e.edges.every(x => x.o === 'V'));
  eq('ทางเดียว q', e.edges[0].q, 100, 1e-9);
}

// 8) พื้นทั้งแผ่นบนคานสี่ด้าน: แรงเสารวม = น้ำหนักพื้นทั้งหมด
{
  const r = E.analyze(model({ loads: { DL: 300, LL: 200, wallWeight: 0, wallHeight: 0, concrete: 0 },
    beams: [beam('H1', 0, 0, 4, 0), beam('H2', 0, 4, 4, 4), beam('V1', 0, 0, 0, 4), beam('V2', 4, 0, 4, 4)],
    columns: [col('A1', 0, 0), col('A2', 4, 0), col('B1', 0, 4), col('B2', 4, 4)],
    slabs: [{ name: 'S1', type: 'cast', x1: 0, y1: 0, x2: 4, y2: 4 }] }));
  // วิธีเดียวกับการคิดมือ: ใช้ w·lx/3 คิดทั้ง M และแรงลงเสา -> แรงรวม = 4 ขอบ × (w·lx/3) × lx = 10,667 (มากกว่าน้ำหนักจริง 8,000 โดยตั้งใจ)
  eq('พื้นสี่ด้าน แรงรวม (เทียบเท่า M)', r.totalReact, 4 * (500 * 4 / 3) * 4);
  eq('พื้นสี่ด้าน R มุม', R(r, 'A1'), 500 * 4 / 3 * 4 / 2 * 2);
  ok('พื้นสี่ด้าน ไม่มีคำเตือน', r.warnings.length === 0);
}

// 9) ไม่เสถียร: เสาต้นเดียว -> ต้องมีคำเตือน
{
  const r = E.analyze(model({ beams: [beam('B1', 0, 0, 4, 0, 1000)], columns: [col('C1', 0, 0)] }));
  ok('เสาต้นเดียว มีคำเตือนไม่เสถียร', r.warnings.some(w => w.includes('ไม่เสถียร')));
}

// 10) น้ำหนักตัวคาน + ผนังจากค่าทั่วไป: 0.2×0.4×2400 + 100×3 = 492 กก./ม.
{
  const r = E.analyze(model({ loads: { DL: 0, LL: 0, wallWeight: 100, wallHeight: 3, concrete: 2400 },
    beams: [{ id: 'B1', group: 'B1', x1: 0, y1: 0, x2: 4, y2: 0, b: 0.2, h: 0.4 }], columns: [col('C1', 0, 0), col('C2', 4, 0)] }));
  eq('น้ำหนักตัวคาน+ผนัง', r.beams[0].w, 492, 1e-9); eq('น้ำหนักตัวคาน+ผนัง R', R(r, 'C1'), 984);
}

// 11) เสารหัสซ้ำ: ต้องเตือน และแรงต้องไม่ทับกัน (แต่ละต้นยังได้แรงของตัวเอง)
{
  const r = E.analyze(model({ beams: [beam('B1', 0, 0, 4, 0, 1000)], columns: [col('C1', 0, 0), col('C1', 4, 0)] }));
  ok('รหัสซ้ำ มีคำเตือน', r.warnings.some(w => w.includes('ซ้ำ')));
  ok('รหัสซ้ำ แรงแยกกัน', r.columns.length === 2 && r.columns.every(c => Math.abs(c.R - 2000) < 1));
}

// 12) normalizeModel: ไฟล์รุ่นแรก (ไม่มี schema/level/grid) และข้อมูลเสีย
{
  const { model: m, notes } = E.normalizeModel({ meta: { name: 'old' }, loads: { DL: '300', LL: 'abc' },
    beams: [{ id: 'B1', x1: 0, y1: 0, x2: '4', y2: 0, b: 0, h: -1 }, { id: 'B2', x1: 0, y1: 0 }],
    columns: [{ id: 'C1', x: 0, y: 0 }, { x: 'x', y: 1 }], slabs: [{ name: 'S1', type: 'precast', x1: 0, y1: 0, x2: 4, y2: 3, span: '', DL: '' }] });
  ok('normalize schema', m.meta.schema === E.SCHEMA); ok('normalize level', m.level && m.level.z === 0);
  ok('normalize grid', Array.isArray(m.grid.x) && Array.isArray(m.grid.y));
  ok('normalize loads (DL 300 -> 10 ซม. + ผิว 60)', m.loads.slabT === 0.1 && m.loads.finish === 60 && !('DL' in m.loads) && m.loads.LL === 200 && m.loads.concrete === 2400);
  ok('normalize คานพิกัดไม่ครบถูกตัด', m.beams.length === 1 && m.beams[0].x2 === 4);
  ok('normalize b,h เสียถูกลบ', m.beams[0].b === undefined && m.beams[0].h === undefined);
  ok('normalize เสาเสียถูกตัด', m.columns.length === 1);
  const c2 = E.normalizeModel({ columns: [{ id: 'C1', x: 0, y: 0, cx: '0.25', cy: 0 }] }).model.columns[0];
  ok('normalize ขนาดเสา', c2.cx === 0.25 && c2.cy === undefined);
  ok('normalize พื้น dir/ค่าว่าง', m.slabs[0].dir === 'X' && !('span' in m.slabs[0]) && !('DL' in m.slabs[0]));
  ok('normalize มีหมายเหตุ', notes.length >= 4);
  let threw = false; try { E.normalizeModel({ foo: 1 }); } catch (e) { threw = true; } ok('normalize ไม่ใช่ไฟล์ -> error', threw);
  threw = false; try { E.normalizeModel([1, 2]); } catch (e) { threw = true; } ok('normalize array -> error', threw);
  // ตัวอย่างผ่าน normalize แล้วผลเท่าเดิม
  const ex = require('../examples/ground-floor.json');
  const a = E.analyze(ex), b = E.analyze(E.normalizeModel(ex).model);
  ok('normalize ตัวอย่าง ไม่มีหมายเหตุ', E.normalizeModel(ex).notes.length === 0);
  eq('normalize ตัวอย่าง แรงรวมเท่าเดิม', b.totalReact, a.totalReact, 1e-6);
}

// 13) ขนาดคานติดลบที่หลุดเข้ามา -> เตือนและใช้ค่าตั้งต้น
{
  const r = E.analyze(model({ beams: [beam('B1', 0, 0, 4, 0, 1000, { b: -0.2, h: 0.4 })], columns: [col('C1', 0, 0), col('C2', 4, 0)] }));
  ok('ขนาดคานติดลบ เตือน', r.warnings.some(w => w.includes('หน้าตัด')));
}

// 14) EI คงที่: คานสองช่วงขนาดต่างกัน (ไม่คิดน้ำหนักตัวคาน) ต้องได้ผลเหมือนขนาดเท่ากัน
{
  const r = E.analyze(model({ beams: [beam('B1', 0, 0, 4, 0, 1000, { b: 0.2, h: 0.4 }), beam('B2', 4, 0, 8, 0, 1000, { b: 0.2, h: 0.8 })],
    columns: [col('C1', 0, 0), col('C2', 4, 0), col('C3', 8, 0)] }));
  eq('EI คงที่ M-', G(r, 'B1').mn, -2000); eq('EI คงที่ R กลาง', R(r, 'C2'), 5000);
}

// 15) DL พื้นจากความหนา
{
  const L = { slabT: 0.10, finish: 50, concrete: 2400, LL: 200 };
  eq('DL ค่าทั่วไป = 0.10×2400+50', E.slabDL({}, L).DL, 290, 1e-9);
  eq('DL พื้นหนา 12 ซม.', E.slabDL({ t: 0.12 }, L).DL, 0.12 * 2400 + 50, 1e-9);
  eq('DL พื้นหนา 12 ซม. ผิว 100', E.slabDL({ t: 0.12, finish: 100 }, L).DL, 388, 1e-9);
  const c = E.slabDL({ t: 0.12, DL: 350 }, L); ok('DL กำหนดเองชนะความหนา', c.DL === 350 && c.custom);
  const e = E.slabEdges({ type: 'precast', dir: 'X', t: 0.15, x1: 0, y1: 0, x2: 4, y2: 4 }, L);
  eq('slabEdges ใช้ความหนา: q = (0.15×2400+50+200)×4/2', e.edges[0].q, (360 + 50 + 200) * 2, 1e-9);
  // แปลงไฟล์เก่า: DL ต่ำกว่า 240 -> ความหนาน้อยลง DL เท่าเดิมพอดี
  const m2 = E.normalizeModel({ loads: { DL: 200 }, slabs: [] }).model;
  eq('แปลง DL 200 เท่าเดิม', m2.loads.slabT * m2.loads.concrete + m2.loads.finish, 200, 1e-9);
  // โมเดลเก่าที่ไม่ผ่าน normalize ยังใช้ DL เดิม
  const old = { loads: { DL: 300, LL: 200, wallWeight: 0, wallHeight: 0, concrete: 2400 },
    beams: [beam('H1', 0, 0, 4, 0), beam('H2', 0, 4, 4, 4)], columns: [col('A1', 0, 0), col('A2', 4, 0), col('B1', 0, 4), col('B2', 4, 4)],
    slabs: [{ name: 'S1', type: 'precast', dir: 'Y', x1: 0, y1: 0, x2: 4, y2: 4 }] };
  eq('โมเดลเก่า DL 300 ไม่ normalize', E.analyze(old).totalReact, 500 * 16 + 2 * 4 * 192, 1e-6);
  eq('โมเดลเก่า DL 300 หลัง normalize', E.analyze(E.normalizeModel(old).model).totalReact, 500 * 16 + 2 * 4 * 192, 1e-6);
}

// 16) จุดแบ่งคาน / ช่วงที่ยังไม่มีคาน
{
  const m = require('../examples/ground-floor.json');
  ok('splitPoints แนว y=3.05', JSON.stringify(E.splitPoints(m, { x1: 0, y1: 3.05, x2: 8.8, y2: 3.05 })) === '[1.65,2.65,5]');
  ok('splitPoints แนว x=5', JSON.stringify(E.splitPoints(m, { x1: 5, y1: 0, x2: 5, y2: 10.85 })) === '[3.05,4.35,5.55,9.55]');
  ok('splitPoints ไม่นับปลายคาน', E.splitPoints(m, { x1: 5, y1: 3.05, x2: 8.8, y2: 3.05 }).length === 0);
  ok('uncovered ตัดส่วนที่มีคานแล้ว', JSON.stringify(E.uncovered(m, true, -0.6, 0, 8.8)) === '[[5,8.8]]');
  ok('uncovered ทับทั้งช่วง = ว่าง', E.uncovered(m, true, 3.05, 5, 8.8).length === 0);
}

// 17) ข้อมูลโครงการ (เจ้าของ สถานที่ วิศวกร) ไม่บังคับ
{
  const a = E.normalizeModel({ meta: { name: 'X' }, beams: [] }).model.meta;
  ok('ไฟล์เก่าไม่มีข้อมูลเจ้าของ/วิศวกร → ค่าว่าง', a.owner === '' && a.location === '' && a.engineer === '' && a.license === '');
  const b = E.normalizeModel({ meta: { name: 'X', owner: ' นาย ก ', engineer: 'นาย ข', license: 'ภย.1', location: 'กทม' }, beams: [] }).model.meta;
  ok('วันที่ถูกต้องคงอยู่', E.normalizeModel({ meta: { date: '2026-12-25' }, beams: [] }).model.meta.date === '2026-12-25');
  ok('วันที่ผิดรูปแบบ → ว่าง', E.normalizeModel({ meta: { date: '25/12/2026' }, beams: [] }).model.meta.date === '');
  ok('ข้อมูลโครงการคงอยู่หลัง normalize', b.owner === 'นาย ก' && b.engineer === 'นาย ข' && b.license === 'ภย.1' && b.location === 'กทม');
}

// 18) เกณฑ์การออกแบบ WSD เทียบกับไฟล์ Excel RC_Design_Database (fc' = 173 ksc)
{
  const d = E.designParams({ fc: 173, bars: ['SR24', 'SD30'] });
  eq("fc = 0.375fc'", d.fc, 64.875, 1e-9); eq("vc = 0.29√fc'", d.vc, 3.814354467, 1e-6); eq("Ec = 15120√fc'", d.Ec, 198872.5501, 1e-3); eq('n', d.n, 10.25782592, 1e-6);
  eq('SR24 k', d.steel[0].k, 0.3567327019, 1e-8); eq('SR24 j', d.steel[0].j, 0.8810890994, 1e-8); eq('SR24 R', d.steel[0].R, 10.19553751, 1e-6);
  eq('SD30 fs', d.steel[1].fs, 1500, 0); eq('SD30 k', d.steel[1].k, 0.3073117949, 1e-8); eq('SD30 R', d.steel[1].R, 8.947288016, 1e-6);
  const nm = E.normalizeModel({ beams: [] }).model.design;
  ok('ไฟล์เก่าได้เกณฑ์ออกแบบค่าตั้งต้น', nm.fc === 173 && nm.bars.join() === 'SR24,SD30' && nm.codes.length > 0);
  ok('มาตรฐานอ้างอิงตั้งต้น 13 รายการ', nm.codes.split('\n').length === 13 && nm.codes.startsWith('กฎกระทรวง'));
  const oldList = ['วิศวกรรมสถานแห่งประเทศไทย (ว.ส.ท.) สำหรับอาคารคอนกรีตเสริมเหล็ก (วิธีกำลังวัสดุ)', 'วิศวกรรมสถานแห่งประเทศไทย (ว.ส.ท.) สำหรับอาคารเหล็กรูปพรรณ', 'American Concrete Institute (ACI 318-99)', 'ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544', 'กฎกระทรวงกำหนดการออกแบบโครงสร้างอาคารและลักษณะและคุณสมบัติของวัสดุที่ใช้ในงานโครงสร้างอาคาร พ.ศ. 2566'].join('\n');
  ok('รายการตั้งต้นรุ่นก่อนเปลี่ยนเป็นรายการใหม่', E.normalizeModel({ beams: [], design: { codes: oldList } }).model.design.codes === nm.codes);
  ok('รายการที่ผู้ใช้แก้เองคงไว้', E.normalizeModel({ beams: [], design: { codes: 'ก\nข' } }).model.design.codes === 'ก\nข');
  const bad = E.normalizeModel({ beams: [], design: { fc: -5, bars: ['XX'] } });
  ok('fc ติดลบ/เกรดเหล็กไม่รู้จัก → ค่าตั้งต้น', bad.model.design.fc === 173 && bad.model.design.bars.join() === 'SR24,SD30' && bad.notes.length > 0);
}

// 19) Loading Condition: คลังน้ำหนักและการเลือกแสดง
{
  ok('คลัง LL มี 39 รายการ (ตาม Excel)', E.LL_LIB.length === 39 && E.LL_LIB[0].name === 'หลังคา' && E.LL_LIB[0].v === 50);
  ok('คลัง DL มีอิฐมวลเบาครึ่งแผ่น 90', E.DL_LIB.find(x => x.k === 'aac_half').v === 90);
  const d = E.normalizeModel({ beams: [] }).model.design;
  ok('ค่าตั้งต้น DL/LL ตามตัวอย่าง Excel', d.dl.length === 11 && d.ll.join() === 'L01,L02,L06,L13' && d.showUsed === true);
  const d2 = E.normalizeModel({ beams: [], design: { dl: ['xx', 'steel'], ll: [], showUsed: false } }).model.design;
  ok('รหัสที่ไม่รู้จักถูกตัด / เลือกว่างได้', d2.dl.join() === 'steel' && d2.ll.length === 0 && d2.showUsed === false);
  const ex = E.parseLoadLines('กระเบื้องปูพื้น = 50\nถังน้ำ = 1,000 kg./m.³\nไม่มีเครื่องหมายเท่ากับ');
  ok('รายการเพิ่มเอง: แยกชื่อ ค่า หน่วย', ex.length === 2 && ex[0].u === 'kg./m.²' && ex[1].v === 1000 && ex[1].u === 'kg./m.³');
}

// 20) หลายชั้น: เสาต่อกันตามตำแหน่ง, น้ำหนักตัวเสา, เสาบนคาน
{
  const lv = (name, o, height = null) => Object.assign({ name, height, loads: { slabT: 0.1, finish: 0, LL: 0, wallWeight: 0, wallHeight: 0, concrete: 0 }, beams: [], columns: [], slabs: [] }, o);
  // ชั้น 2: คาน 4 ม. w=1000 บนเสา C1(0,0) C2(4,0); ชั้น 1: เหมือนกัน w=500, สูง 3 ม., เสา 0.2×0.3, concrete 2400
  const b = { meta: { name: 't' }, levels: [
    lv('ชั้นล่าง', { loads: { slabT: 0.1, finish: 0, LL: 0, wallWeight: 0, wallHeight: 0, concrete: 2400 },
      beams: [beam('B1', 0, 0, 4, 0, 500, { b: 0.0001, h: 0.0001 })], columns: [Object.assign(col('C1', 0, 0), { cx: 0.2, cy: 0.3 }), col('C2', 4, 0)] }, 3),
    lv('ชั้นบน', { beams: [beam('2B1', 0, 0, 4, 0, 1000)], columns: [col('2C1', 0, 0), col('2C2', 4, 0)] }, 3) ] };
  const nb = E.normalizeBuilding(b);
  ok('normalizeBuilding อ่าน 2 ชั้น', nb.building.levels.length === 2 && nb.building.levels[1].name === 'ชั้นบน' && nb.building.levels[0].height === 3);
  const r = E.analyzeBuilding(nb.building);
  const st = (i, id) => r.levels[i].stack.find(s => s.col.id === id);
  eq('ชั้นบน: N = R = 2000', st(1, '2C1').N, 2000, 1e-6);
  const c1 = st(0, 'C1'), wSelfBeam = 0.0001 * 0.0001 * 2400 * 2;
  eq('ชั้นล่าง: แรงจากชั้นบน 2000', c1.above, 2000, 1e-6);
  eq('ชั้นล่าง: น้ำหนักเสา 0.2×0.3×3×2400 = 432', c1.sw, 432, 1e-6);
  eq('ชั้นล่าง: N = R + บน + เสา', c1.N, 1000 + wSelfBeam + 2000 + 432, 1e-6);
  eq('แรงลงฐานรากรวม = น้ำหนักทั้งหมด', r.footing, r.total, 1e-6);
  ok('สมดุลทั้งอาคารไม่มีคำเตือน', r.warnings.length === 0);
  ok('ตารางรวม 2 ตำแหน่ง ต่อกันข้ามชั้น', r.rows.length === 2 && r.rows[0].at[0] && r.rows[0].at[1] && r.rows[0].base != null);
  // ไม่ใส่ความสูง -> ไม่คิดน้ำหนักเสา
  const nb2 = E.normalizeBuilding(JSON.parse(JSON.stringify(b))); nb2.building.levels[0].height = null;
  eq('ไม่มีความสูง -> น้ำหนักเสา 0', E.analyzeBuilding(nb2.building).levels[0].stack.find(s => s.col.id === 'C1').sw, 0, 1e-9);
  // เสาบนคาน: ชั้นบนมีเสาที่ (2,0) ไม่มีเสาชั้นล่าง -> แรงจุดกลางคานชั้นล่าง
  const b3 = { levels: [
    lv('1', { beams: [beam('B1', 0, 0, 4, 0, 0)], columns: [col('C1', 0, 0), col('C2', 4, 0)] }),
    lv('2', { beams: [beam('2B1', 2, 0, 2, 3, 1000)], columns: [col('P1', 2, 0), col('P2', 2, 3)] }) ] };
  const r3 = E.analyzeBuilding(E.normalizeBuilding(b3).building);
  eq('เสาบนคาน: P = 1500 ลงกลางคาน -> C1 = 750', r3.levels[0].stack.find(s => s.col.id === 'C1').N, 750, 1e-6);
  ok('เสาบนคานอีกต้นไม่มีที่รองรับ -> คำเตือน', r3.levels[0].warnings.some(w => w.includes('P2')));
  const ln = r3.levels[0].lines[0];
  ok('แรงจุดจากเสาชั้นบนแสดงใน points', ln.points.some(p => p.ext && p.P === 1500 && p.from.includes('P1')));
  eq('M+ กลางคาน PL/4 = 1500', r3.levels[0].groups.B1.mp, 1500, 1e-6);
  // ไฟล์ชั้นเดียวรุ่นก่อน -> 1 ชั้น ผลเท่าเดิม
  const ex = require('../examples/ground-floor.json');
  const one = E.normalizeBuilding(ex);
  ok('ไฟล์ชั้นเดียวแปลงเป็น 1 ชั้น ไม่มีหมายเหตุ', one.building.levels.length === 1 && one.notes.length === 0);
  eq('ไฟล์ชั้นเดียว: แรงลงฐานรากเท่าผลรวมเดิม', E.analyzeBuilding(one.building).footing, E.analyze(ex).totalReact, 1e-6);
  let threw = false; try { E.normalizeBuilding({ levels: [] }); } catch (e) { threw = true; } ok('levels ว่าง -> error', threw);
  ok('defaultBuilding มี 1 ชั้น', E.defaultBuilding().levels.length === 1);
}

// 21) บ้าน 2 ชั้น เทียบกับค่าคิดมือ (หลังคาใส่เป็นพื้นจำลองให้ตัวเลขลงตัว)
{
  const n = E.normalizeBuilding(require('./data/two-storey-hand.json')), r = E.analyzeBuilding(n.building);
  const [g, u, f] = r.levels, bm = (l, id) => l.beams.find(b => b.id === id), own = l => l.totalExternal - l.ext.reduce((s, e) => s + e.P, 0);
  ok('บ้าน 2 ชั้น: 3 ระดับ ไม่มีหมายเหตุ สมดุล', r.levels.length === 3 && n.notes.length === 0 && r.warnings.length === 0);
  // พื้นห้องน้ำ 2×3 สองทาง w=500: สั้น 500×2/3 ยาว (500×2/3)(3−(2/3)²)/2
  const cs = 500 * 2 / 3, cl = cs * (3 - 4 / 9) / 2, bath = 2 * (cs * 2 + cl * 3);
  // คาน 0.2×0.4 (192) + คาน 0.2×0.3 (144) + ผนัง 110×2.6 (286) + พื้น 500
  const w1 = 45 * 192 + 3 * 144 + 37 * 286 + 50 * 500 + bath;
  const w2 = 47.4 * 192 + 11 * 144 + 46.5 * 286 + 11.9 * 100 + 48.8 * 500 + 6 * 700 + bath;
  const w3 = 43.5 * 144 + 16 * 120 + 50 * 120, wc = 9 * 96 + 19 * 288;
  eq('บ้าน 2 ชั้น: น้ำหนักชั้นล่าง', own(g), w1, 1e-6); eq('บ้าน 2 ชั้น: น้ำหนักชั้นบน', own(u), w2, 1e-6); eq('บ้าน 2 ชั้น: น้ำหนักหลังคา', own(f), w3, 1e-6);
  eq('บ้าน 2 ชั้น: แรงลงฐานราก', r.footing, w1 + w2 + w3 + wc, 1e-6);
  eq('G15 คานช่วงเดียว wL²/8', bm(g, 'G15').mp, (144 + 286 + 500 + cl) * 9 / 8, 1e-6);
  eq('B21 คานริมระเบียง', bm(u, 'B21').mp, (144 + 100 + 300) * 16 / 8, 1e-6);
  eq('B11 คานยื่น wL²/2 + PL', bm(u, 'B11').mn, -((192 + 100) * 1.2 * 1.2 / 2 + 1088 * 1.2), 1e-6);
  eq('G9 สองช่วง (สมการสามโมเมนต์)', bm(g, 'G9').mn, -((192 + 286 + 1000) * 64 + (192 + 286 + cl) * 27) / (8 * 7), 1e-6);
  eq('R1 สองช่วงเท่ากัน wL²/8', bm(f, 'R1').mn, -(144 + 120 + 240) * 16 / 8, 1e-6);
  ok('เสาบนคาน P1 P2 ลงคานชั้นบน', u.ext.map(e => e.src.col.id).join() === 'P1,P2' && u.lines.reduce((s, l) => s + l.points.filter(p => p.ext).length, 0) === 2);
}

// 22) จุดต่อที่ทั้งสองแนวมีเสา: ปลายคานที่ชนคานหลักวางบนคานหลัก
{
  const R = (r, id) => r.columns.find(c => c.col.id === id).R;
  // คาน S สองช่วง 4+4 ม. w=1000 เสาที่ 0,4 ปลายขวาชนกลางคานหลัก M (ช่วง 4 ม. เสาหัวท้าย)
  const M = beam('M', 8, 0, 8, 4, 0), mc = [col('c', 8, 0), col('d', 8, 4)];
  const a = E.analyze(model({ beams: [beam('S', 0, 2, 8, 2, 1000), M], columns: [col('a', 0, 2), col('b', 4, 2), ...mc] }));
  eq('ปลายชนคานหลัก: R ปลาย 3wL/8 = 1500 ลงเสา c 750', R(a, 'c'), 750, 1e-6);
  eq('ปลายชนคานหลัก: เสากลาง 10wL/8 = 5000', R(a, 'b'), 5000, 1e-6);
  eq('ปลายชนคานหลัก: M− = wL²/8', a.beams[0].mn, -2000, 1e-6);
  eq('คานหลักรับแรงจุด: M+ = PL/4', a.groups.M ? a.groups.M.mp : a.beams[1].mp, 1500, 1e-6);
  ok('ปลายชนคานหลัก: ไม่มีคำเตือน', a.warnings.length === 0);
  // เสาต้นเดียว + ปลายวางบนคานหลัก (เดิมแจ้งไม่เสถียร)
  const b = E.analyze(model({ beams: [beam('S', 4, 2, 8, 2, 1000), M], columns: [col('b', 4, 2), ...mc] }));
  eq('เสาต้นเดียว + คานหลัก: wL/2', R(b, 'b'), 2000, 1e-6); ok('เสาต้นเดียว + คานหลัก: ไม่มีคำเตือน', b.warnings.length === 0);
  // คานริม E มีเสาต้นเดียวที่ปลาย อีกจุดวางบนปลายคานยื่น K -> K ยังเป็นคานยื่น รับแรงจุด
  const c = E.analyze(model({ beams: [beam('E', 0, 5, 5, 5, 1000), beam('K', 4, 0, 4, 5, 0)], columns: [col('e', 0, 5), col('k1', 4, 0), col('k2', 4, 4)] }));
  eq('คานริมวางบนคานยื่น: เสา e', R(c, 'e'), 1000 * 5 * 1.5 / 4, 1e-6);
  eq('คานริมวางบนคานยื่น: M− ของคานยื่น', c.beams.find(x => x.id === 'K').mn, -(1000 * 5 * 2.5 / 4) * 1, 1e-6);
  // คานตัดกันกลางช่วง ต่างมีเสาหัวท้าย -> คิดแยก (ผลเดิม) แต่แจ้งเตือน
  const d = E.analyze(model({ beams: [beam('H', 0, 2, 4, 2, 1000), beam('V', 2, 0, 2, 4, 1000)], columns: [col('1', 0, 2), col('2', 4, 2), col('3', 2, 0), col('4', 2, 4)] }));
  eq('คานตัดกันกลางช่วง: คิดแยก', R(d, '1'), 2000, 1e-6); ok('คานตัดกันกลางช่วง: เตือน', d.warnings.length === 1 && d.warnings[0].includes('คิดแยกกัน'));
}

// 23) พื้นหล่อในที่ทางเดียวต้องมีคานรอบ: ลืมคานริมนอก
{
  const cs = [col('1', 0, 0), col('2', 4, 0), col('3', 0, 4), col('4', 4, 4)];
  const W = beam('W', 0, 0, 4, 0, 0), K1 = beam('K1', 0, -1.2, 0, 4, 0), K2 = beam('K2', 4, -1.2, 4, 4, 0), T = beam('T', 0, -1.2, 4, -1.2, 0);
  const run = bs => E.analyze(model({ beams: bs, columns: cs, slabs: [{ name: 'S', type: 'cast', DL: 300, LL: 200, x1: 0, y1: -1.2, x2: 4, y2: 0 }] }));
  const full = run([W, K1, K2, T]), a = run([W, K1, K2]), b = run([W, K1, T]);
  ok('คานครบรอบ: ไม่มีขอบขาด', full.lost === 0 && full.slabs[0].missing.length === 0);
  eq('ลืมคานริมนอก: แรงหาย 500×1.2/2×4', a.lost, 1200, 1e-6);
  eq('แรงหาย + แรงในระบบ = น้ำหนักพื้นจริง', a.lost + a.totalExternal, 2400, 1e-6);
  ok('ลืมคานริมนอก: เตือนพร้อมจำนวน กก.', a.warnings.some(w => w.includes('y=-1.20') && w.includes('1200 กก.')));
  ok('ขาดคานด้านสั้น: เตือน แต่แรงไม่หาย', b.lost === 0 && b.warnings.some(w => w.includes('ขอบด้านสั้น x=4.00')));
  const B = E.analyzeBuilding({ levels: [{ name: 'ก', loads: {}, beams: [W, K1, K2], columns: cs, slabs: [{ name: 'S', type: 'cast', DL: 300, LL: 200, x1: 0, y1: -1.2, x2: 4, y2: 0 }] }] });
  ok('คำเตือนรวมทั้งอาคาร', B.lost === 1200 && B.warnings.some(w => w.includes('1200 กก.')));
}

// 24) แรงที่ใส่เอง
{
  const cs = [col('1', 0, 0), col('2', 6, 0)], R = (r, id) => r.columns.find(c => c.col.id === id).R;
  const run = (loads, o) => E.analyze(model({ beams: [Object.assign(beam('B', 0, 0, 6, 0, 0), { loads }, o)], columns: cs }));
  const p = run([{ type: 'P', v: 3000, a: 2 }]);
  eq('แรงจุด P a=2 L=6: R1 = Pb/L', R(p, '1'), 2000, 1e-6); eq('แรงจุด: M = Pab/L', p.groups.B1 ? p.groups.B1.mp : p.beams[0].mp, 4000, 1e-6);
  eq('วาดคานกลับทิศ ผลเท่ากัน', R(run([{ type: 'P', v: 3000, a: 2 }], { x1: 6, x2: 0 }), '1'), 2000, 1e-6);
  const w = run([{ type: 'w', v: 600, a: 0, b: 3 }]);
  eq('แรงแผ่ครึ่งช่วง: R1 = 3wL/8', R(w, '1'), 1350, 1e-6); eq('แรงแผ่ครึ่งช่วง: M+ = R²/2w', w.beams[0].mp, 1350 * 1350 / 1200, 2);
  eq('แรงรวมสมดุล', w.totalExternal, w.totalReact, 1e-6);
  eq('แรงลบ = ยกขึ้น', R(run([{ type: 'P', v: -600, a: 3 }]), '1'), -300, 1e-6);
  const out = run([{ type: 'P', v: 1000, a: 7 }]);
  ok('แรงนอกคาน: เตือน ไม่คิด', out.totalExternal === 0 && out.warnings.some(x => x.includes('อยู่นอกคาน')));
  // แรงจุดตรงรอยแบ่งต้องไม่หายและไม่ซ้ำ
  const ls = [{ type: 'P', v: 100, a: 0 }, { type: 'P', v: 200, a: 2 }, { type: 'P', v: 300, a: 6 }, { type: 'w', v: 50, a: 1, b: 5 }];
  const a = E.sliceLoads(ls, 0, 2, 6), b = E.sliceLoads(ls, 2, 6, 6);
  ok('แบ่งคาน: แรงจุดไม่ซ้ำ', a.filter(q => q.type === 'P').map(q => q.v).join() === '100' && b.filter(q => q.type === 'P').map(q => q.v + '@' + q.a).join() === '200@0,300@4');
  ok('แบ่งคาน: แรงแผ่ถูกตัดตามช่วง', a[1].a === 1 && a[1].b === 2 && b[2].a === 0 && b[2].b === 3);
  const f1 = run(ls), f2 = E.analyze(model({ beams: [Object.assign(beam('Ba', 0, 0, 2, 0, 0), { loads: a }), Object.assign(beam('Bb', 2, 0, 6, 0, 0), { loads: b })], columns: cs }));
  eq('แบ่งคาน: แรงปฏิกิริยาเท่าเดิม', R(f2, '1'), R(f1, '1'), 1e-6);
  const nm = E.normalizeModel({ beams: [{ id: 'B', x1: 0, y1: 0, x2: 6, y2: 0, loads: [{ type: 'P', v: '500', a: '1' }, { type: 'P', v: 'x', a: 1 }, { type: 'w', v: 5, a: 3, b: 2 }] }] });
  ok('อ่านไฟล์: เก็บแรงที่ถูกต้อง ตัดที่ผิดพร้อมแจ้ง', nm.model.beams[0].loads.length === 1 && nm.model.beams[0].loads[0].v === 500 && nm.notes.length === 2);
  // แรงลงหัวเสาชั้นบน ส่งถึงฐานราก
  const base = E.normalizeBuilding(JSON.parse(JSON.stringify(require('../examples/two-storey-house.json')))).building, f0 = E.analyzeBuilding(base).levels[0].stack.find(s => s.col.id === '2B').N;
  base.levels[1].columns.find(c => c.id === '2B').P = 5000;
  const rb = E.analyzeBuilding(base);
  eq('แรงหัวเสา 2B ชั้นบน +5000 ถึงฐานราก', rb.levels[0].stack.find(s => s.col.id === '2B').N - f0, 5000, 1e-6);
  ok('แรงหัวเสา: อาคารสมดุล', rb.warnings.length === 0 && Math.abs(rb.footing - rb.total) < 1e-6);
}

// 25) หลังคา: รูปทรงและน้ำหนักลงคาน
{
  const near4 = s => Math.abs(s - 4) < 1e-6;
  const bm = (id, x1, y1, x2, y2) => ({ id, group: '-', x1, y1, x2, y2, b: 0.2, h: 0.4, wall: false });
  const base = roofs => E.normalizeModel({ loads: { concrete: 0 }, columns: [[0, 0], [8, 0], [0, 6], [8, 6]].map(([x, y], i) => ({ id: 'C' + i, x, y })),
    beams: [bm('T', 0, 0, 8, 0), bm('D', 0, 6, 8, 6), bm('Lf', 0, 0, 0, 6), bm('Rt', 8, 0, 8, 6)], roofs }).model;
  const rf = o => Object.assign({ name: 'RF1', type: 'gable', x1: 0, y1: 0, x2: 8, y2: 6, ridge: 'X', slope: 30, oh: 0.5, cover: 50, frame: 20, LL: 50 }, o);
  const q = 70 / Math.cos(Math.PI / 6) + 50, W = (r, id) => r.beams.find(b => b.id === id).wMax;
  let r = E.analyze(base([rf()]));
  eq('จั่ว: ลงคานชายคา = q(B/2+oh)(L+2oh)/L', W(r, 'T'), q * 3.5 * 9 / 8, 1e-6); eq('จั่ว: คานปลายจั่วไม่รับ', W(r, 'Lf'), 0, 1e-9);
  eq('จั่ว: รวม = q × พื้นที่ราบรวมชายคา', r.totalExternal, q * 9 * 7, 1e-6); eq('จั่ว: ลงเสาครบ', r.totalReact, q * 63, 1e-6); eq('จั่ว: สูง = B/2·tan30', r.roofs[0].rise, 3 * Math.tan(Math.PI / 6), 1e-9);
  r = E.analyze(base([rf({ type: 'shed', ridge: 'Y', oh: 0 })]));
  eq('เพิงหมาแหงน: ลงคานซ้ายขวา q·B/2', W(r, 'Lf'), q * 4, 1e-6); eq('เพิงหมาแหงน: รวม', r.totalExternal, q * 48, 1e-6); eq('เพิงหมาแหงน: สูง = B·tan', r.roofs[0].rise, 8 * Math.tan(Math.PI / 6), 1e-9);
  r = E.analyze(base([rf({ type: 'hip', oh: 0 })]));
  const bR = id => r.beams.find(b => b.id === id);
  eq('ปั้นหยา: รวม = q × พื้นที่', r.totalExternal, q * 48, 1e-6); eq('ปั้นหยา: ลงเสาครบ', r.totalReact, q * 48, 1e-6);
  eq('ปั้นหยา: ยอดน้ำหนัก qS/2', W(r, 'Lf'), q * 3, 1e-6); eq('ปั้นหยา: ด้านยาว ยอด qS/2', W(r, 'T'), q * 3, 1e-6);
  eq('ปั้นหยา: ด้านสั้นสามเหลี่ยม M = w0L²/12', bR('Lf').mp, q * 3 * 36 / 12, 0.01); eq('ปั้นหยา: ด้านสั้น V = w0L/4', bR('Lf').v, q * 3 * 6 / 4, 1e-6);
  eq('ปั้นหยา: ด้านยาวคางหมู M = w0(3L²−4a²)/24', bR('T').mp, q * 3 * (3 * 64 - 4 * 9) / 24, 0.01); eq('ปั้นหยา: ด้านยาว V = w0(L−a)/2', bR('T').v, q * 3 * 5 / 2, 1e-6);
  { const c2 = base([rf({ type: 'hip', oh: 0 })]); c2.columns.push({ id: 'M', x: 4, y: 0 }); const t = E.analyze(c2), T = t.beams.find(b => b.id === 'T');   // เทียบคานต่อเนื่องกับการซอยเป็นช่วงแรงคงที่
    const N = 400, nodes = Array.from({ length: N + 1 }, (_, i) => 8 * i / N), el = nodes.slice(1).map((x, i) => { const m = (x + nodes[i]) / 2; return { w: q * Math.min(m, 8 - m, 3), EI: 1 }; });
    const f = E.solveBeam(nodes, new Set([0, N / 2, N]), {}, el); eq('ปั้นหยา: คานสองช่วง แรงเสากลาง', t.lines.find(l => l.beams.some(b => b.id === 'T')).reactions.find(x => near4(x.s)).R, f.reactions[N / 2], 0.05); ok('ปั้นหยา: คานสองช่วงมี M−', T.mn < 0); }
  { const g2 = base([rf({ type: 'hip', oh: 0 })]); g2.beams = g2.beams.map(b => b.id === 'T' ? Object.assign({}, b, { x2: 5 }) : b); const t = E.analyze(g2); eq('ปั้นหยา: คานขาดช่วงปลาย นับแรงที่หาย', t.lost, q * 4.5, 1e-6); }
  const r5 = E.analyze(base([rf({ type: 'hip' })]));
  eq('ปั้นหยา: ชายคารวม = q × พื้นที่ชายคา', r5.totalExternal - r.totalExternal, q * (9 * 7 - 48), 1e-6);
  const mid = base([rf({ support: 'all', oh: 0 })]); mid.beams.push(bm('M', 0, 2, 8, 2));
  r = E.analyze(mid); eq('ลงทุกคาน: คานกลางรับครึ่งช่วงสองข้าง', W(r, 'M'), q * 3, 1e-6); eq('ลงทุกคาน: คานริมล่าง', W(r, 'D'), q * 2, 1e-6); eq('ลงทุกคาน: รวมเท่าพื้นที่', r.totalExternal, q * 48, 1e-6);
  const no = base([rf()]); no.beams = no.beams.filter(b => b.id !== 'D');
  r = E.analyze(no); eq('ไม่มีคานรับชายคา: นับแรงที่หาย', r.lost, q * 31.5, 1e-6); ok('ไม่มีคานรับชายคา: เตือน', r.warnings.some(w => /หลังคา RF1.*หายไป/.test(w)));
  r = E.analyze(base([rf({ load: false })])); ok('ไม่คิดน้ำหนัก: ไม่มีแรงและไม่เตือน', r.totalExternal === 0 && !r.lost && !r.warnings.length);
  const dup = base([rf(), rf({ name: 'RF2', x1: 4 })]); dup.slabs = [{ name: 'S1', type: 'cast', x1: 0, y1: 0, x2: 8, y2: 6 }];
  r = E.analyze(dup); ok('เตือนหลังคาซ้อนกัน และซ้อนกับพื้น', r.warnings.some(w => w.includes('RF1 กับ RF2')) && r.warnings.some(w => w.includes('อยู่เหนือพื้น S1')));
  // พื้นที่ผิวจริงจากรูปทรงต้องตรงกับพื้นที่ที่ใช้คิดน้ำหนัก
  const area = f => { let n = [0, 0, 0]; f.forEach((a, i) => { const b = f[(i + 1) % f.length]; n[0] += a[1] * b[2] - a[2] * b[1]; n[1] += a[2] * b[0] - a[0] * b[2]; n[2] += a[0] * b[1] - a[1] * b[0]; }); return Math.hypot(...n) / 2; };
  ['gable', 'hip', 'shed'].forEach(type => ['X', 'Y'].forEach(ridge => { const m = base([rf({ type, ridge })]), i = E.analyze(m).roofs[0];
    eq(`${type} ${ridge}: พื้นที่ผิวลาดตรงกับรูป`, E.roofShape(m.roofs[0]).faces.reduce((t, f) => t + area(f), 0), i.areaSlope, 1e-6); }));
  // จั่วปีกชนชายคาหลังคาหลัก
  const wing = base([rf(), rf({ name: 'RF2', x1: 0, x2: 4, y1: 6, y2: 9, ridge: 'Y' })]), g = E.roofShape(wing.roofs[1], wing.roofs).geom;
  ok('ปีกชนชายคา: ปลายที่ชนไม่มีชายคา', g.ends[0].joined && g.ends[0].oh === 0 && !g.ends[1].joined && g.ends[1].oh === 0.5); eq('ปีกชนชายคา: ยืดถึงแนวตะเข้ราง', g.ends[0].ext, 2, 1e-9);
  const nb = E.normalizeBuilding({ levels: [{ beams: [], roofs: [{ x1: 0, y1: 0, x2: 4, y2: 4, slope: 'x', type: '?' }, { x1: 0, y1: 0, x2: 0, y2: 4 }] }] });
  ok('อ่านไฟล์: หลังคาค่าผิดใช้ค่าตั้งต้น ตัดขนาดศูนย์', nb.building.levels[0].roofs.length === 1 && nb.building.levels[0].roofs[0].slope === 30 && nb.building.levels[0].roofs[0].type === 'gable' && nb.notes.length === 2);
}

// 25b) โหมดโครงหลังคาเหล็ก: แรงรวมเท่าโหมดเร็ว และแรงแต่ละจุดตรงกับสมดุล
{
  const bm = (id, x1, y1, x2, y2) => ({ id, group: '-', x1, y1, x2, y2, b: 0.2, h: 0.4, wall: false });
  const base = (o, extra = []) => E.normalizeModel({ loads: { concrete: 0 }, columns: [[0, 0], [8, 0], [0, 6], [8, 6]].map(([x, y], i) => ({ id: 'C' + i, x, y })),
    beams: [bm('T', 0, 0, 8, 0), bm('D', 0, 6, 8, 6), bm('Lf', 0, 0, 0, 6), bm('Rt', 8, 0, 8, 6), ...extra], roofs: [Object.assign({ name: 'RF1', type: 'gable', x1: 0, y1: 0, x2: 8, y2: 6, ridge: 'X', slope: 30, oh: 0.6, cover: 50, frame: 20, LL: 50, method: 'frame', ps: 1, rs: 1 }, o)] }).model;
  const q = 70 / Math.cos(Math.PI / 6) + 50, edge = (r, o, c) => r.roofs[0].edges.find(e => e.o === o && Math.abs(e.c - c) < 1e-6), at = (e, s) => e.pts.find(p => Math.abs(p.s - s) < 1e-3).P;
  [['gable', 'X'], ['gable', 'Y'], ['shed', 'X'], ['shed', 'Y'], ['hip', 'X']].forEach(([type, ridge]) => [0, 0.6].forEach(oh => [0.33, 1.7].forEach(ps => [0.7, 1, 2.5].forEach(rs => {
    const r = E.analyze(base({ type, ridge, oh, ps, rs }, type === 'shed' ? [] : ridge === 'X' ? [bm('K', 0, 3, 8, 3)] : [bm('K', 4, 0, 4, 6)])), A = q * (8 + 2 * oh) * (6 + 2 * oh), nm = `โครง ${type} ${ridge} oh${oh} แป${ps} จันทัน${rs}`;
    // สมดุลแรงและโมเมนต์รอบแกนทั้งสอง (ศูนย์ถ่วงอยู่กลางหลังคา)
    let mx = 0, my = 0; r.roofs[0].edges.forEach(e => e.pts.forEach(p => { mx += p.P * (e.o === 'H' ? p.s : e.c); my += p.P * (e.o === 'H' ? e.c : p.s); }));
    ok(`${nm}: รวม = q×พื้นที่ และศูนย์ถ่วงอยู่กลาง`, Math.abs(r.totalExternal - A) < 0.01 && Math.abs(r.totalReact - A) < 0.01 && Math.abs(mx / A - 4) < 1e-6 && Math.abs(my / A - 3) < 1e-6 && !r.lost && !r.warnings.length);
  }))));
  let r = E.analyze(base({ oh: 0 })), e = edge(r, 'H', 0);
  ok('โครงจั่ว: จันทัน 9 แนว', e.pts.length === 9); eq('โครงจั่ว: จันทันกลาง = q·s·B/4', at(e, 4), q * 1.5, 1e-6); eq('โครงจั่ว: จันทันริมรับครึ่ง', at(e, 0), q * 0.75, 1e-6);
  r = E.analyze(base({})); e = edge(r, 'H', 0); { const V = q * 3.6 * 3.6 / 6; eq('โครงจั่ว: ชายคาปลาย จันทันริม = V(s+oh)²/2s', at(e, 0), V * 1.6 * 1.6 / 2, V * 0.02); eq('โครงจั่ว: จันทันถัดไปลดจากปลายยื่น', at(e, 1), V * (1 - 0.18), V * 0.02); }
  // เทียบโมเมนต์: ระยะจันทันถี่ต้องเข้าใกล้โหมดเร็ว
  const mp = (o, id) => E.analyze(base(o)).beams.find(b => b.id === id).mp;
  eq('โครงจั่ว: จันทันถี่ คานอะเสรับครึ่งของโหมดเร็ว (อีกครึ่งลงดั้ง)', mp({ oh: 0, rs: 0.1, ps: 0.1 }, 'T') / mp({ oh: 0, method: 'area' }, 'T'), 0.5, 0.002);
  // ปั้นหยา: คิดมือ oh = 0, h = 3, จันทัน 1 ม.
  r = E.analyze(base({ type: 'hip', oh: 0, ps: 0.1 })); e = edge(r, 'H', 0);
  eq('โครงปั้นหยา: จันทันกลาง = q·s·h/2', at(e, 4), q * 1.5, q * 0.01); eq('โครงปั้นหยา: จันทันสั้น d=1 ลงคาน ~ q·s·d/2', at(e, 1), q * 0.5, q * 0.1);
  ok('โครงปั้นหยา: สมมาตร', Math.abs(at(e, 3) - at(e, 5)) < 1e-6);
  ok('โครงปั้นหยา: มีตะเข้สัน 4 ท่อน', r.roofs[0].frame.sum.hip.n === 4); eq('โครงปั้นหยา: ความยาวตะเข้สัน', r.roofs[0].frame.members.find(m => m.k === 'hip').l, Math.hypot(3, 3, 3 * Math.tan(Math.PI / 6)), 1e-9);
  r = E.analyze(base({ type: 'hip', x2: 6, oh: 0.5 })); r = E.analyze(Object.assign(base({ type: 'hip', x2: 6, oh: 0.5 }), { beams: [bm('T', 0, 0, 6, 0), bm('D', 0, 6, 6, 6), bm('Lf', 0, 0, 0, 6), bm('Rt', 6, 0, 6, 6), bm('K', 3, 0, 3, 6)], columns: [[0, 0], [6, 0], [0, 6], [6, 6]].map(([x, y], i) => ({ id: 'C' + i, x, y })) })); eq('โครงปั้นหยาจัตุรัส: รวม', r.totalExternal, q * 49, 0.01);
  // หลายแนวคาน: คานกลางไม่สมมาตร
  r = E.analyze(base({ type: 'shed', oh: 0, support: 'all', ps: 0.1 }, [bm('M', 0, 2, 8, 2)])); eq('โครงเพิง 3 แนว: คานกลางรับ q·(2+4)/2 ต่อเมตร', edge(r, 'H', 2).W, q * 3 * 8, 2); eq('โครงเพิง 3 แนว: รวม', r.totalExternal, q * 48, 0.01);
  const no = base({ ps: 0.1 }, [bm('K', 4, 0, 4, 6)]); no.beams = no.beams.filter(b => b.id !== 'D'); r = E.analyze(no); eq('โครง: ไม่มีคานรับ นับแรงที่หาย', r.lost, q * 9.2 * 3.6 * 3.6 / 6, 3); ok('โครง: ไม่มีคานรับ เตือนและมีเส้นประ', r.warnings.some(w => w.includes('ไม่มีคานรับจันทัน')) && r.roofs[0].missing[0].segs.length === 1);
  // เสาดั้งรับอกไก่
  { const X = (id, x) => bm(id, x, 0, x, 6), P = (o, ex) => { const z = E.analyze(base(o, ex)); return { z, i: z.roofs[0], p: z.roofs[0].frame.posts }; };
    let a = P({ oh: 0, ps: 0.1 }, [X('K', 4)]); ok('ดั้ง: ปลายอกไก่และคานกลาง', JSON.stringify(a.p.map(v => [v.u, v.on])) === '[[0,"cross"],[4,"cross"],[8,"cross"]]'); eq('ดั้ง: กลาง = q·(B/2)·4', a.p[1].P, q * 12, 1e-6); eq('ดั้ง: ริม', a.p[0].P, q * 6, 1e-6); eq('ดั้ง: สูง = B/2·tanθ', a.p[1].H, 3 * Math.tan(Math.PI / 6), 1e-9);
    eq('ดั้ง: M คานรับ = PL/4', a.z.beams.find(b => b.id === 'K').mp, q * 12 * 6 / 4, 0.01); eq('ดั้ง: ลงครบ', a.z.totalReact, q * 48, 0.01); ok('ดั้ง: ไม่มีคำเตือน', !a.z.warnings.length && !a.z.lost && !a.i.frame.sum.tie);
    a = P({ oh: 0, ps: 0.1 }); { const w = a.z.warnings.filter(t => t.includes('ลอย')), f = a.z.refs.find(t => t && t.at); ok('ดั้งลอย: เตือนและบอกแนวคานขื่อ', w.length === 1 && w[0].includes('คานขื่อ') && w[0].includes('x=4.00') && f.edge.o === 'V' && f.edge.c === 4 && f.at[1] === 3); eq('ดั้งลอย: นับเป็นน้ำหนักหาย', a.z.lost, q * 12, 1e-6); eq('ดั้งลอย: ที่เหลือลงคาน', a.z.totalReact, q * 36, 0.01); }
    a = P({ oh: 0, ps: 0.1, pp: 8 }); ok('ดั้ง: เพิ่มระยะแล้วไม่ลอย', a.p.length === 2 && !a.z.lost); a = P({ oh: 0, pp: 2 }, [X('K', 5)]); ok('ดั้ง: ซอยระหว่างคานไม่เกินระยะ', a.p.length === 6 && a.p.filter(v => !v.on).length === 3);
    a = P({ oh: 0, load: false }); ok('ดั้ง: แสดงรูปอย่างเดียวไม่เตือน', !a.z.warnings.length); a = P({ type: 'shed' }); ok('เพิง: ไม่มีอกไก่และดั้งรับอกไก่', !a.p.length && !a.z.warnings.length);
    a = P({ type: 'hip', oh: 0 }, [X('K1', 3), X('K2', 5)]); ok('ปั้นหยา: ดั้งที่ปลายอกไก่', JSON.stringify(a.p.map(v => [v.u, v.on])) === '[[3,"cross"],[5,"cross"]]' && !a.z.warnings.length); eq('ปั้นหยา: ดั้งสมมาตร', a.p[0].P, a.p[1].P, 1e-6);
    const n = E.normalizeModel({ beams: [], roofs: [{ x1: 0, y1: 0, x2: 4, y2: 4, secs: { tie: 'C75x45x2.3', ridge: 'C75x45x2.3', post: 'T75x75x3.2' } }, { x1: 0, y1: 0, x2: 4, y2: 4, secs: { post: 'T50x50x2.3' } }] }).model.roofs; ok('ไฟล์มีขื่อ: ดั้งและอกไก่ใช้ค่าตั้งต้นใหม่', n[0].secs.post === 'T100x100x2.3' && n[0].secs.ridge === '2C150x50x2.3' && !n[0].secs.tie && n[0].pp === 4 && n[1].secs.post === 'T50x50x2.3'); }
  const old = E.normalizeModel({ beams: [], roofs: [{ x1: 0, y1: 0, x2: 4, y2: 4 }, { x1: 0, y1: 0, x2: 4, y2: 4, rs: 0 }] }); ok('โครง: ไฟล์เดิมเป็นโหมดเร็ว ระยะ 0 ใช้ค่าตั้งต้น', old.model.roofs[0].method === 'area' && old.model.roofs[1].rs === 1 && old.notes.length === 1);
}

// 25c) คานเหล็กรูปพรรณ
{
  const G = E.STL, near1 = (n, k, w, I, Z) => { const s = G.SEC[k]; ok(`หน้าตัด ${n} ตรงตาราง (±1%)`, [[s.w, w], [s.Ix, I], [s.Zx, Z]].every(([a, b]) => Math.abs(a / b - 1) < 0.01)); };
  near1('H200x100', 'H200x100', 21.3, 1840, 184); near1('H300x150', 'H300x150', 36.7, 7210, 481); near1('H400x200', 'H400x200', 66, 23700, 1190); near1('C150x50x20x3.2', 'C150x50x3.2', 6.76, 280, 37.4); near1('กล่อง 100x100x3.2', 'T100x100x3.2', 9.52, 187, 37.5); near1('2C', '2C150x50x3.2', 13.52, 560, 74.8);
  const st = (id, x1, y1, x2, y2, o) => Object.assign({ id, group: 'S', x1, y1, x2, y2, wall: false, mat: 'steel', sec: 'H200x100', extraUDL: 500 }, o), c = (id, x, y) => ({ id, x, y }), M = (beams, columns) => E.normalizeModel({ loads: {}, beams, columns }).model, f = (r, id) => r.beams.find(b => b.id === id);
  let r = E.analyze(M([st('B1', 0, 0, 4, 0)], [c('a', 0, 0), c('b', 4, 0)])), b = f(r, 'B1'), s = G.SEC.H200x100, w = 500 + s.w;
  eq('เหล็ก: น้ำหนักรวมตัวคาน', b.w, w, 1e-9); eq('เหล็ก: fb = wL²/8/Zx', b.steel.fb, w * 16 / 8 * 100 / s.Zx, 1e-6); eq('เหล็ก: fv', b.steel.fv, w * 2 / (20 * 0.55), 1e-6);
  eq('เหล็ก: แอ่น 5wL⁴/384EI', b.steel.def.y, 5 * (w / 100) * 400 ** 4 / (384 * G.ES * s.Ix), 1e-4); eq('เหล็ก: ยอมให้ L/360', b.steel.def.lim, 400 / 360, 1e-9);
  // Fb คิดมือ: Lb = 400 ซม. Af = 8 ซม.² -> 843700/(400·20/8) = 843.7 ; ทาง rT ให้น้อยกว่า
  eq('เหล็ก: Fb ลดตาม Lb', b.steel.Fb, 843.7, 1e-6); eq('เหล็ก: Lb สั้น Fb = 0.6Fy', G.allowBend(s, 2400, 0.5), 1440, 1e-9); eq('เหล็ก: กล่องไม่ลดตาม Lb', G.allowBend(G.SEC['T100x100x3.2'], 2400, 6), 1440, 1e-9);
  ok('เหล็ก: Fb ไม่เพิ่มตาม Lb', Object.values(G.SEC).every(q => { let p = Infinity; for (let l = 0.2; l < 12; l += 0.1) { const v = G.allowBend(q, 2400, l); if (!(v > 0 && v <= p + 1e-6)) return false; p = v; } return true; }));
  // สองช่วง: ตั้งต้นช่วงเดียว ; ต่อเนื่องเมื่อเลือก
  const two = o => E.analyze(M([st('B1', 0, 0, 4, 0, o), st('B2', 4, 0, 8, 0, o)], [c('a', 0, 0), c('b', 4, 0), c('d', 8, 0)]));
  r = two({}); eq('เหล็กช่วงเดียว: M+', f(r, 'B1').mp, w * 2, 0.01); eq('เหล็กช่วงเดียว: M− = 0', f(r, 'B1').mn, 0, 1e-6); eq('เหล็กช่วงเดียว: เสากลาง', r.columns[1].R, w * 4, 0.01); ok('เหล็กช่วงเดียว: สมดุล ไม่เตือน', !r.warnings.length);
  r = two({ cont: true }); eq('เหล็กต่อเนื่อง: M− = wL²/8', f(r, 'B1').mn, -w * 2, 0.01); eq('เหล็กต่อเนื่อง: เสากลาง 1.25wL', r.columns[1].R, 1.25 * w * 4, 0.01); eq('เหล็กต่อเนื่อง: แอ่น wL⁴/184.6EI', f(r, 'B2').steel.def.y, (w / 100) * 400 ** 4 / (184.6 * G.ES * s.Ix), 0.001);
  { const D = E.deflect(r.lines[0].sol, r.lines[0].sup); ok('แอ่น: จุดรองรับกลางเป็นศูนย์', Math.abs(D[0].pts[D[0].pts.length - 1][1]) < 1e-6 && D.length === 2); }
  // คานยื่นปลายลอยยังต่อเนื่องเอง ; แอ่นปลายเทียบสูตร
  r = E.analyze(M([st('B1', 0, 0, 4, 0), st('B2', 4, 0, 5, 0)], [c('a', 0, 0), c('b', 4, 0)])); ok('เหล็กยื่น: ไม่ตัดแนว', r.lines.length === 1 && !r.lines[0].error); eq('เหล็กยื่น: M−', f(r, 'B2').mn, -w / 2, 0.01); ok('เหล็กยื่น: ใช้ L/180', f(r, 'B2').steel.def.cant && Math.abs(f(r, 'B2').steel.def.lim - 100 / 180) < 1e-9);
  { const EI = 1, L = 4, a = 1, th = w * L ** 3 / 24 - (w * a * a / 2) * L / 3, tip = w * a ** 4 / 8 - th * a, g = E.deflect(r.lines[0].sol, r.lines[0].sup).find(q => q.cant); eq('แอ่น: ปลายยื่นเทียบสูตร', g.pts[g.pts.length - 1][1] * EI, tip, 0.01); }
  // วางบนคานหลักที่ไม่มีเสา: สองช่วงแยกกันแต่แรงลงคานหลักครบ
  r = E.analyze(M([st('M1', 4, -3, 4, 3, { sec: 'H300x150' }), st('B1', 0, 0, 4, 0), st('B2', 4, 0, 8, 0)], [c('a', 0, 0), c('d', 8, 0), c('p', 4, -3), c('q', 4, 3)])); eq('เหล็กบนคานหลัก: ช่วงเดียว', f(r, 'B1').mn, 0, 1e-6); eq('เหล็กบนคานหลัก: แรงจุดรวม', r.lines.find(l => l.dir === 'V').points.reduce((n, p) => n + p.P, 0), w * 4, 0.01); eq('เหล็กบนคานหลัก: สมดุล', r.totalReact, r.totalExternal, 0.01);
  // เหล็กชน คสล. และเตือน
  r = E.analyze(M([st('B1', 0, 0, 4, 0, { cont: true, group: 'X' }), { id: 'B2', group: 'X', x1: 4, y1: 0, x2: 8, y2: 0 }], [c('a', 0, 0), c('b', 4, 0), c('d', 8, 0)])); ok('ปนกัน: เตือนแนวและกลุ่ม', r.warnings.some(q => q.includes('ถ่ายโมเมนต์')) && r.warnings.some(q => q.includes('ควรแยกชื่อกลุ่ม')) && !f(r, 'B2').steel);
  r = E.analyze(M([st('B1', 0, 0, 8, 0)], [c('a', 0, 0), c('b', 8, 0)])); ok('ไม่ผ่าน: เตือน', !f(r, 'B1').steel.ok && r.warnings.some(q => q.includes('ไม่ผ่าน')));
  const nm = E.normalizeModel({ beams: [st('A', 0, 0, 1, 0, { sec: 'zzz', fy: -1, Lb: '' }), { id: 'R', x1: 0, y1: 1, x2: 1, y2: 1, mat: 'wood' }] }); ok('เหล็ก: normalize', nm.model.beams[0].sec === 'H200x100' && nm.model.beams[0].fy === undefined && nm.model.beams[0].cont === false && nm.model.beams[1].mat === undefined && nm.notes.length === 2);
}

// 25e) ขนาดเหล็กโครงหลังคา: น้ำหนักจริงและการตรวจหน้าตัด
{
  const G = E.STL, S = G.SEC, bm = (id, x1, y1, x2, y2) => ({ id, group: '-', x1, y1, x2, y2, b: 0.2, h: 0.4, wall: false });
  const base = o => E.normalizeModel({ loads: { concrete: 0 }, columns: [[0, 0], [8, 0], [0, 6], [8, 6]].map(([x, y], i) => ({ id: 'C' + i, x, y })), beams: [bm('T', 0, 0, 8, 0), bm('D', 0, 6, 8, 6), bm('Lf', 0, 0, 0, 6), bm('Rt', 8, 0, 8, 6), ...(o && o.type === 'shed' ? [] : [bm('K', 0, 3, 8, 3)])],
    roofs: [Object.assign({ name: 'RF1', type: 'gable', x1: 0, y1: 0, x2: 8, y2: 6, ridge: 'X', slope: 30, oh: 0, cover: 50, frame: 20, LL: 50, ceil: 10, method: 'frame', ps: 0.1, rs: 1, fw: 'auto' }, o)] }).model;
  const go = o => { const r = E.analyze(base(o)); return Object.assign(r.roofs[0], { r }); }, c = Math.cos(Math.PI / 6), s = 0.5;
  // คุณสมบัติแกนรองเทียบตาราง
  ok('C100x50x20x2.3 แกนรอง (±1%)', Math.abs(S['C100x50x2.3'].Iy / 19 - 1) < 0.01 && Math.abs(S['C100x50x2.3'].Zy / 6.06 - 1) < 0.01); ok('C75x45x15x2.3 และกล่อง 50x50x2.3 น้ำหนักตรงตาราง', Math.abs(S['C75x45x2.3'].w - 3.25) < 0.02 && Math.abs(S['T50x50x2.3'].w - 3.34) < 0.02);
  eq('Fa: kl/r = 100, Fy 2400', G.allowComp(2400, 100), (() => { const C = Math.sqrt(2 * Math.PI ** 2 * 2040000 / 2400), x = 100 / C; return (1 - x * x / 2) * 2400 / (5 / 3 + 3 * x / 8 - x ** 3 / 8); })(), 1e-9); ok('Fa: ต่อเนื่องที่ Cc', (C => Math.abs(G.allowComp(2400, C - 1e-6) - G.allowComp(2400, C + 1e-6)) < 0.01)(Math.sqrt(2 * Math.PI ** 2 * 2040000 / 2400)));
  let i = go({}); const kg = Object.entries(i.frame.sum).reduce((n, [k, v]) => n + v.l * E.roofSec(i.roof, k).w, 0);
  eq('โครง: น้ำหนักเหล็ก = Σ ยาว × กก./ม.', i.steelKg, kg, 1e-6); eq('โครง: w รวมฝ้า', i.w, 50 / c + kg / 48 + 10 + 50, 1e-6); eq('โครง: ลงคานครบ', i.r.totalReact, (50 / c + 60) * 48 + kg, 0.01);
  // จันทันกลาง แปถี่ = แรงแผ่ : M = wL²/8 (ราบ), แรงดึงขื่อ = wB²/(8·สูง), แอ่น 5wL⁴/384EI ตามแนวลาด
  const R = i.check.rafter, w = i.w * 1; eq('จันทัน: M = wL²/8', R.M / (w * 9 / 8), 1, 0.01); { const q = i.check.ridge; eq('อกไก่: M = (w·B/2)L²/8', q.M / (i.w * 3 * 16 / 8), 1, 0.01); eq('ดั้ง: แรง = w·B/2·L', i.check.post.N, i.w * 12, 0.01); ok('ดั้งตั้งต้น 100x100x2.3 ผ่าน', i.check.post.sec.key === 'T100x100x2.3' && i.check.post.ok); }
  eq('จันทัน: แรงอัด = V·sinθ', R.N / (w * 1.5 * s), 1, 0.05); { const l = 3 / c * 100, wn = w * c * c / 100; eq('จันทัน: แอ่น 5wL⁴/384EI', R.def.y / (5 * wn * l ** 4 / (384 * G.ES * R.sec.Ix)), 1, 0.01); }
  // แป: ดัดสองแกน
  i = go({ ps: 1 }); { const P = i.check.purlin, d = 3 / 4, q = i.w * d; eq('แป: Mx = w cosθ L²/8', P.M, q * c / 8, 1e-6); eq('แป: My = w sinθ L²/8', P.My, q * s / 8, 1e-6); eq('แป: รวมสองแกน', P.rs, P.fb / P.Fb + P.fby / 1440, 1e-9); }
  // ดั้ง: เพิงหมาแหงน แนวสูง รับครึ่งหนึ่งของแนวจันทัน
  i = go({ type: 'shed', ps: 0.1 }); eq('ดั้ง: P = w·B/2', i.check.post.N, i.w * 3, i.w * 0.05); eq('ดั้ง: สูง', i.check.post.L, 6 * Math.tan(Math.PI / 6), 1e-9);
  // ปั้นหยา: ดั้งรับหัวสัน และสมดุล
  i = go({ type: 'hip' }); ok('ปั้นหยา: ตรวจครบทุกชิ้น', ['purlin', 'ridge', 'rafter', 'hip', 'post'].every(k => i.check[k] && Number.isFinite(i.check[k].ratio))); eq('ปั้นหยา: ลงเสาครบ', i.r.totalReact, i.w * 48, 0.01);
  // เลือกขนาด: ผ่านทุกชิ้น และเล็กลงหนึ่งขนาดต้องไม่ผ่าน
  ['gable', 'hip'].forEach(type => { const m = base({ type, oh: 0.6, ps: 0.33 }), rf = m.roofs[0], p = E.roofPick(rf, m); rf.secs = p.secs; const f = E.analyze(m).roofs[0]; ok(`${type}: ขนาดที่เลือกผ่านทุกชิ้น`, p.ok && Object.values(f.check).every(q => q.ok));
    ok(`${type}: ดั้งคงขนาดตั้งต้น`, p.secs.post === 'T100x100x2.3'); ok(`${type}: เบากว่านี้ไม่ผ่าน`, Object.keys(f.check).filter(k => k !== 'post').every(k => { const a = S[p.secs[k]], l = Object.values(S).filter(q => G.famOf(q) === G.famOf(a) && q.w < a.w - 1e-9); return l.every(q => { rf.secs = Object.assign({}, p.secs, { [k]: q.key }); return !E.analyze(m).roofs[0].check[k].ok; }); })); });
  i = go({ secs: { rafter: 'C75x45x2.3' }, rs: 2 }); ok('ไม่ผ่าน: เตือนชื่อชิ้น', i.r.warnings.some(q => q.includes('ไม่ผ่าน') && q.includes('จันทัน'))); 
  i = go({ fw: undefined }); eq('ไฟล์เดิม: ใช้ค่าที่กรอก', i.w, 70 / c + 50, 1e-9); ok('ไฟล์เดิม: ไม่ตรวจหน้าตัด', !i.check);
  ok('อ่านไฟล์: ขนาดเหล็กไม่รู้จัก', E.normalizeModel({ beams: [], roofs: [{ x1: 0, y1: 0, x2: 4, y2: 4, secs: { rafter: 'zz' } }] }).notes.length === 1);
}

// 25f) คัดลอก/กลับด้าน สร้างจากกริด และตำแหน่งของคำเตือน
{
  ok('ระยะช่วง: อ่านได้หลายแบบ', JSON.stringify([E.parseSpans('4, 3.5 4'), E.parseSpans('3@4'), E.parseSpans('2x3 1.5')]) === '[[4,3.5,4],[4,4,4],[3,3,1.5]]'); ok('ระยะช่วง: ผิดรูปแบบ', ['', '4 a', '0', '-3', '4..5', '99@4'].every(t => E.parseSpans(t) === null));
  const o = { xs: [4, 4], ys: [3, 4], levels: 2, height: 3, b: 0.2, h: 0.4, col: 0.2, slab: 'precast' }, B = E.gridBuilding(o), L = B.levels[0], R = E.analyzeBuilding(B);
  ok('กริด: จำนวนชิ้น', B.levels.length === 2 && L.columns.length === 9 && L.beams.length === 12 && L.slabs.length === 4 && L.columns[8].id === '3C'); ok('กริด: ไม่มีคำเตือนอื่นนอกจากแรงยกรายแนว', !R.warnings.length && R.levels.every(r => r.warnings.every(t => t.includes('แรงยก'))));
  eq('กริด: สมดุล', R.footing, R.total, 0.01); ok('กริด: ไฟล์อ่านกลับได้', E.normalizeBuilding(JSON.parse(JSON.stringify(B))).notes.length === 0);
  // กลับด้านรอบแนวขวา: ได้สองฝั่งสมมาตร แนวกลางไม่ซ้ำ
  const all = l => [...l.columns.map(o => ({ t: 'col', o })), ...l.beams.map(o => ({ t: 'beam', o })), ...l.slabs.map(o => ({ t: 'slab', o })), ...(l.roofs || []).map(o => ({ t: 'roof', o }))];
  const mk = () => { const b = E.gridBuilding(Object.assign({}, o, { xs: [3, 5], levels: 1 })), l = b.levels[0]; l.beams[0].loads = [{ type: 'P', v: 1000, a: 1 }, { type: 'w', v: 200, a: 0.5, b: 2 }]; l.roofs = [{ name: 'RF1', type: 'shed', ridge: 'Y', flip: false, x1: 0, y1: 0, x2: 8, y2: 7, slope: 10, oh: 0, cover: 50, frame: 20, LL: 50, support: 'ends', load: true, method: 'area' }]; return b; };
  const M = mk(), l = M.levels[0], model = E.levelModel(M, 0), c = E.copyItems(model, all(l), { axis: 'x', c: 8 }), r = E.analyzeBuilding(M);
  ok('กลับด้าน: จำนวนชิ้น ข้ามแนวกลาง', l.columns.length === 15 && l.beams.length === 22 && l.slabs.length === 8 && l.roofs.length === 2 && c.skipped === 5); ok('กลับด้าน: รหัสไม่ซ้ำ', new Set(l.beams.map(b => b.id)).size === 22 && r.levels[0].warnings.every(t => !t.includes('ซ้ำกัน')));
  { const q = l.beams.filter(b => b.loads)[1]; ok('กลับด้าน: แรงบนคานวัดจากอีกปลาย', q.loads[0].a === 2 && q.loads[1].a === 1 && q.loads[1].b === 2.5); ok('กลับด้าน: เพิงสลับด้านสูง', l.roofs[1].flip === true && l.roofs[0].flip === false); }
  { const N = (x, y) => r.levels[0].stack.find(s => Math.abs(s.col.x - x) < 1e-6 && Math.abs(s.col.y - y) < 1e-6).N; ok('กลับด้าน: แรงเสาสมมาตร', [0, 3].every(x => [0, 3, 7].every(y => Math.abs(N(x, y) - N(16 - x, y)) < 0.01))); }
  { const b = mk(), k = b.levels[0], n0 = E.analyzeBuilding(b).footing, d = E.copyItems(E.levelModel(b, 0), all(k), { dx: 20, dy: 0 }); ok('คัดลอก: ครบทุกชิ้น', d.skipped === 0 && k.columns.length === 18 && k.beams.length === 24); eq('คัดลอก: แรงรวมสองเท่า', E.analyzeBuilding(b).footing, 2 * n0, 0.01);
    const e = E.copyItems(E.levelModel(b, 0), all(k), { dx: 0, dy: 0 }); ok('คัดลอกทับที่เดิม: ไม่สร้างซ้ำ', !e.added.length); }
  // คานทับบางส่วน: สร้างเฉพาะช่วงที่ยังไม่มีคาน พร้อมแรงของช่วงนั้น
  { const m = E.normalizeModel({ beams: [{ id: 'A1', x1: 0, y1: 0, x2: 4, y2: 0, loads: [{ type: 'P', v: 500, a: 3 }] }, { id: 'A2', x1: 6, y1: 0, x2: 8, y2: 0 }], columns: [], slabs: [] }).model; const e = E.copyItems(m, [{ t: 'beam', o: m.beams[0] }], { dx: 6, dy: 0 }), q = m.beams[2]; ok('คัดลอกทับบางส่วน', e.added.length === 1 && q.x1 === 8 && q.x2 === 10 && q.loads.length === 1 && q.loads[0].a === 1 && q.id === 'A3'); }
  // คำเตือนมีตำแหน่ง
  { const b = E.gridBuilding(o); b.levels[0].beams = b.levels[0].beams.filter(q => q.id !== 'B1'); const t = E.analyzeBuilding(b), z = t.levels[0], i = z.refs.findIndex(q => q && q.edge); ok('คำเตือน: ชี้พื้นและขอบ', z.refs.length === z.warnings.length && i >= 0 && z.refs[i].items.every(Boolean));
    const g = E.gridBuilding(Object.assign({}, o, { levels: 1 })); g.levels[0].slabs = []; g.levels[0].columns = g.levels[0].columns.filter(q => q.y !== 0 || q.x !== 0); g.levels[0].beams = g.levels[0].beams.filter(q => q.id === 'B2'); g.levels[0].columns = []; const u = E.analyzeBuilding(g).levels[0]; ok('คำเตือน: ชี้คานที่ไม่มีจุดรองรับ', u.warnings.length > 0 && u.refs[0].items[0] === g.levels[0].beams[0]); }
  { const b = E.gridBuilding(o); b.levels[0].beams.splice(0, 1); b.levels[0].slabs.forEach(q => { q.dir = 'Y'; }); const t = E.analyzeBuilding(b); ok('คำเตือนอาคาร: ชี้ชั้นและพื้น', t.lost > 0 && t.refs[t.warnings.length - 1].lv === 0 && t.refs[t.warnings.length - 1].items.length > 0); }
}

// 25d) ตัวอย่างทุกไฟล์: โหลดสะอาด สมดุล และตัวอย่างหลังคามีโครงเหล็ก
{
  const go = n => { const x = E.normalizeBuilding(JSON.parse(JSON.stringify(require(`../examples/${n}.json`)))); return { notes: x.notes, r: E.analyzeBuilding(x.building) }; };
  ['two-storey-house', 'roof-house', 'steel-roof-house'].forEach(n => { const { notes, r } = go(n), rf = r.levels.flatMap(l => l.roofs);
    const ws = r.levels.flatMap(l => l.warnings);
    // บ้าน 2 ชั้น: แรงยกรายแนวที่เสา P1 P2 (ช่วงสั้น 1.5 ม. ข้างช่วงยาวที่รับดั้ง) แต่แรงรวมที่เสายังกดลง
    ok(`ตัวอย่าง ${n}: ไม่มีคำเตือนใหม่`, !notes.length && !r.warnings.length && (n === 'two-storey-house' ? ws.length === 2 && ws.every(w => w.includes('แรงยกขึ้น') && /เสา P[12]/.test(w)) && r.levels[2].columns.every(c => c.R > 0) : !ws.length)); ok(`ตัวอย่าง ${n}: มีโครงหลังคา`, rf.length > 0 && rf.every(q => q.frame && q.frame.members.length > 20)); });
  ok('ตัวอย่างคานเหล็ก: ผ่านทุกตัว', go('steel-roof-house').r.levels[1].beams.every(b => b.steel && b.steel.ok)); { const r = go('two-storey-house').r, f = r.levels[2], ln = f.lines.find(l => l.dir === 'V' && l.c === 4), p = ln.points.find(q => q.post), i = f.roofs[0];
    ok('บ้าน 2 ชั้น: ดั้งลงคาน R9 เป็นแรงจุดกลางช่วง', p && p.bm === 'R9' && Math.abs(p.s - 2.75) < 1e-9 && Math.abs(p.P - i.frame.posts[1].P) < 1e-9 && p.P > 1000); eq('บ้าน 2 ชั้น: หลังคาลงคานครบ', f.roofs.reduce((n, q) => n + q.assigned - q.w * q.area, 0), 0, 0.01);
    eq('บ้าน 2 ชั้น: แรงจุดรวม = แรงหลังคา', f.lines.reduce((n, l) => n + l.points.filter(q => q.post || q.roof).reduce((m, q) => m + q.P, 0), 0), f.roofs.reduce((n, q) => n + q.assigned, 0), 0.01); eq('บ้าน 2 ชั้น: อาคารสมดุล', r.footing, r.total, 0.01); }
}

// 26) ภาพ 3 มิติ: ตำแหน่ง ระดับ และการเลือกชิ้นงาน
{
  const V = require('../js/view3d.js'), b = E.normalizeBuilding(JSON.parse(JSON.stringify(require('../examples/two-storey-house.json')))).building;
  { const c = E.normalizeBuilding(JSON.parse(JSON.stringify(require('./data/two-storey-hand.json')))).building; eq('บ้าน 2 ชั้น: หลังคาไม่คิดน้ำหนัก ไม่เปลี่ยนแรงลงฐานราก', E.analyzeBuilding(c).footing, 126726, 1); }
  ok('3D: ระดับชั้น 1, 4, 7 ม.', V.levelZ(b).map(z => z.top).join() === '1,4,7');
  const s = V.build(b); ok('3D: พิกัดครบไม่มี NaN', s.tris.length > 500 && s.tris.every(t => t.p.every(p => p.every(Number.isFinite)) && t.n.every(Number.isFinite)));
  ok('3D: หลังคาสูงเหนือคานบนสุด', s.max[1] > 8.5 && V.build(b, { roof: false, frame: false }).max[1] < 7.1);
  const cam = V.fitCam(s, { yaw: 0.6, pitch: 0.45, t: [0, 0, 0], d: 1 }, 1.5), at = p => { const q = V.project(V.camera(cam, 900, 600).M, p, 900, 600); return V.pick(s, cam, q[0], q[1], 900, 600); };
  ok('3D: คลิกหลังคาได้หลังคา', at([6, 7.08 + 1.25 * Math.tan(Math.PI / 6), 4.25]).t === 'roof'); ok('3D: ทุกจุดของแบบอยู่ในภาพ', s.tris.every(t => t.p.every(p => { const q = V.project(V.camera(cam, 900, 600).M, p, 900, 600); return q && q[0] > 0 && q[0] < 900 && q[1] > 0 && q[1] < 600; })));
  { const fb = JSON.parse(JSON.stringify(require('../examples/roof-house.json'))); fb.levels[1].roofs[0].method = 'frame'; const B2 = E.normalizeBuilding(fb).building, on = V.build(B2), off = V.build(B2, { frame: false });
    ok('3D: โหมดโครงเหล็กวาดโครง ปิดได้ และพิกัดครบ', on.tris.length > off.tris.length + 500 && on.tris.every(t => t.p.every(p => p.every(Number.isFinite)) && t.n.every(Number.isFinite)));
    const own = V.build(B2, { roof: false }); ok('3D: ปิดผืนหลังคา ยังเห็นโครง', own.tris.some(t => t.item && t.item.t === 'roof')); }
  { const q = E.normalizeBuilding(JSON.parse(JSON.stringify(require('../examples/roof-house.json')))).building; ['H200x100', 'C150x50x3.2', '2C150x50x3.2', 'T100x100x3.2'].forEach((sec, i) => Object.assign(q.levels[1].beams[i], { mat: 'steel', sec })); ok('3D: คานเหล็กพิกัดครบ', V.build(q).tris.every(t => t.p.every(p => p.every(Number.isFinite)))); }
  // diagram และแบบเส้น (analysis model)
  { const q = E.normalizeBuilding(JSON.parse(JSON.stringify(require('../examples/two-storey-house.json')))).building, res = E.analyzeBuilding(q), fin = s => s.tris.every(t => t.p.every(p => p.every(Number.isFinite)) && t.n.every(Number.isFinite)) && s.lines.every(l => [l[0], l[1]].every(p => p.every(Number.isFinite)));
    const vals = s => s.labels.filter(l => l.k === 'val'), most = k => Math.max(...res.levels.flatMap(r => r.beams.map(b => k === 'M' ? Math.max(b.mp, -b.mn) : b.v)));
    ['solid', 'both', 'line'].forEach(mode => ['', 'M', 'V', 'w', 'N'].forEach(diag => ok(`3D ${mode}/${diag || '-'}: พิกัดครบ`, fin(V.build(q, { mode, diag, res })) && fin(V.build(q, { mode, diag, res, only: 1 })))));
    ['M', 'V'].forEach(k => { const s = V.build(q, { diag: k, res }); eq(`3D diagram ${k}: ค่ามากสุดตรงกับผลคำนวณ`, s.legend.max, most(k), most(k) * 0.01); ok(`3D diagram ${k}: ตัวเลขมากสุดแสดง`, vals(s).some(l => Math.abs(l.v - s.legend.max) < 1e-6)); });
    const n = V.build(q, { diag: 'N', res }); eq('3D diagram N: มากสุด', n.legend.max, Math.max(...res.levels.flatMap(r => r.stack.map(s => Math.abs(s.N)))), 1e-6); eq('3D diagram N: ทุกเสา', vals(n).length, res.levels.reduce((m, r) => m + r.stack.filter(s => s.N > 0.03 * n.legend.max).length, 0), 0);
    ok('3D น้ำหนัก: มีแรงดั้ง', vals(V.build(q, { diag: 'w', res })).some(l => l.t === 'P 1,378'));
    // M+ อยู่ใต้แกนคาน M− อยู่เหนือแกน ; สเกลสองเท่า สูงสองเท่า
    const m = E.gridBuilding({ xs: [4], ys: [4], levels: 1, height: 3, b: 0.2, h: 0.4, col: 0.2 }), r1 = E.analyzeBuilding(m), low = K => Math.min(...V.build(m, { mode: 'line', diag: 'M', res: r1, dscale: K }).tris.filter(t => t.flat).flatMap(t => t.p.map(p => p[1]))); eq('3D M+: ลึกสุด 1 ม. ใต้คาน', low(1), 2, 1e-6); eq('3D M+: ปรับขนาดสองเท่า', low(2), 1, 1e-6);
    const ln = V.build(q, { mode: 'line', res }), so = V.build(q, { res }); ok('3D เส้น: คลิกเลือกได้ครบชนิด', ['beam', 'col', 'slab', 'roof'].every(t => ln.tris.some(x => x.item && x.item.t === t))); ok('3D: ปิดคาน/เสา', !V.build(q, { beam: false }).tris.some(t => t.item && t.item.t === 'beam') && !V.build(q, { mode: 'line', res, col: false }).tris.some(t => t.item && t.item.t === 'col')); ok('3D solid: ยังทึบเมื่อไม่เปิด diagram', so.tris.filter(t => t.item && t.item.t === 'beam').every(t => t.a === 1)); ok('3D: ไม่มีผลคำนวณไม่ล้ม', !V.build(q, { mode: 'line', diag: 'M' }).legend); }
  const e = V.build(E.defaultBuilding()); ok('3D: แบบว่างไม่ล้ม', e.min.every(Number.isFinite));
  const hj = JSON.parse(JSON.stringify(require('../examples/roof-house.json'))); hj.levels[1].roofs[0].fw = 'manual';
  const h = E.analyzeBuilding(E.normalizeBuilding(hj).building), q = 70 / Math.cos(Math.PI / 6) + 50;
  eq('ตัวอย่างหลังคาจั่ว: รวมลงคาน', h.levels[1].roofs[0].assigned, q * 9.2 * 7.2, 1e-6); ok('ตัวอย่างหลังคาจั่ว: สมดุล ไม่มีคำเตือน', !h.warnings.length && h.levels.every(r => !r.warnings.length) && Math.abs(h.footing - h.total) < 1e-6);
}

console.log(fail ? `FAIL engine-test: ผิด ${fail} จาก ${pass + fail}` : `OK engine-test: ผ่าน ${pass} รายการ`);
if (fail) process.exitCode = 1;
