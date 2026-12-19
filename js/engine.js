/* ผังคาน-พื้น-เสา: ตัวคำนวณ (ไม่พึ่ง DOM ใช้ได้ทั้งเบราว์เซอร์และ Node)
 * หน่วย: เมตร, กก. (kg), กก.·ม. ; x ไปทางขวา, y ลงล่าง (ตามแปลน)
 * วิธีการ: พื้น -> ถ่ายลงคาน (WSD ไม่คูณ load factor) -> คานต่อเนื่องทีละแนว (direct stiffness)
 *          คานที่วางบนคาน (ไม่มีเสา) ถูกคำนวณก่อน แล้วส่งปฏิกิริยาเป็นแรงกระทำจุดลงคานที่รองรับ
 */
(function (root) {
  'use strict';
  const EPS = 1e-3;                 // ความคลาดเคลื่อนเรขาคณิต 1 มม.
  const E_CONC = 2.4e9;             // kg/m2 (ค่าสัมพัทธ์ ไม่มีผลต่อแรงเมื่อใช้หน้าตัดเท่ากัน)
  const near = (a, b, t = EPS) => Math.abs(a - b) <= t;

  function defaultModel() {
    return {
      meta: { name: 'โครงการใหม่' },
      grid: { x: [], y: [] },
      loads: { DL: 240, LL: 200, wallWeight: 110, wallHeight: 3, concrete: 2400 },
      beams: [], columns: [], slabs: []
    };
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
  function solveBeam(nodes, supportIdx, ptLoads, elems) {
    const n = nodes.length, nd = 2 * n;
    const K = Array.from({ length: nd }, () => new Array(nd).fill(0));
    const F = new Array(nd).fill(0);
    const store = [];
    for (let e = 0; e < n - 1; e++) {
      const L = nodes[e + 1] - nodes[e], w = elems[e].w, EI = elems[e].EI;
      const c = EI / (L * L * L);
      const k = [[12 * c, 6 * L * c, -12 * c, 6 * L * c],
                 [6 * L * c, 4 * L * L * c, -6 * L * c, 2 * L * L * c],
                 [-12 * c, -6 * L * c, 12 * c, -6 * L * c],
                 [6 * L * c, 2 * L * L * c, -6 * L * c, 4 * L * L * c]];
      const fe = [w * L / 2, w * L * L / 12, w * L / 2, -w * L * L / 12];
      const idx = [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3];
      for (let i = 0; i < 4; i++) {
        F[idx[i]] -= fe[i];
        for (let j = 0; j < 4; j++) K[idx[i]][idx[j]] += k[i][j];
      }
      store.push({ x0: nodes[e], x1: nodes[e + 1], L, w, k, fe, idx });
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
      return { x0: s.x0, x1: s.x1, w: s.w, f };
    });
    return { reactions, elems: out };
  }
  const Mat = (el, s) => -el.f[1] + el.f[0] * s - el.w * s * s / 2;
  const Vat = (el, s) => el.f[0] - el.w * s;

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
    const w = (s.DL != null && s.DL !== '' ? +s.DL : loads.DL) + (s.LL != null && s.LL !== '' ? +s.LL : loads.LL);
    const V = (c, a, b, q) => ({ o: 'V', c, a, b, q });   // ขอบแนวตั้ง x=c ช่วง y=a..b
    const H = (c, a, b, q) => ({ o: 'H', c, a, b, q });
    let edges = [], kind = '';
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
        const q = w * sh / 2; kind = 'หล่อในที่ ทางเดียว';
        edges = ly <= lx ? [H(y1, x1, x2, q), H(y2, x1, x2, q)] : [V(x1, y1, y2, q), V(x2, y1, y2, q)];
      } else {                         // สองทาง: ค่าเทียบเท่า
        const m = sh / lg, cs = sh / 3, cl = cs * (3 - m * m) / 2;
        kind = `หล่อในที่ สองทาง (สั้น ${(cs * w).toFixed(0)} / ยาว ${(cl * w).toFixed(0)} กก./ม.)`;
        if (lx <= ly) edges = [H(y1, x1, x2, cs * w), H(y2, x1, x2, cs * w), V(x1, y1, y2, cl * w), V(x2, y1, y2, cl * w)];
        else edges = [V(x1, y1, y2, cs * w), V(x2, y1, y2, cs * w), H(y1, x1, x2, cl * w), H(y2, x1, x2, cl * w)];
      }
    }
    return { edges, kind, w, lx, ly };
  }

  /* ---------- วิเคราะห์ทั้งแบบ ---------- */
  function analyze(model) {
    const warnings = [];
    const L = Object.assign({ DL: 240, LL: 200, wallWeight: 110, wallHeight: 3, concrete: 2400 }, model.loads || {});
    // 0) รหัสซ้ำ
    const dupCheck = (arr, key, label) => {
      const seen = new Map();
      (arr || []).forEach(o => { const k = String(o[key] ?? ''); seen.set(k, (seen.get(k) || 0) + 1); });
      seen.forEach((n, k) => { if (n > 1) warnings.push(`${label}รหัส "${k}" ซ้ำกัน ${n} รายการ (ควรตั้งรหัสไม่ให้ซ้ำ)`); });
    };
    dupCheck(model.beams, 'id', 'คาน'); dupCheck(model.columns, 'id', 'เสา'); dupCheck(model.slabs, 'name', 'พื้น');
    // 1) คาน
    const beams = [];
    (model.beams || []).forEach((b, i) => {
      let dir;
      if (near(b.y1, b.y2)) dir = 'H'; else if (near(b.x1, b.x2)) dir = 'V';
      else { warnings.push(`คาน ${b.id}: ไม่อยู่ในแนว X หรือ Y (ข้าม)`); return; }
      const c = dir === 'H' ? (b.y1 + b.y2) / 2 : (b.x1 + b.x2) / 2;
      const s0 = dir === 'H' ? Math.min(b.x1, b.x2) : Math.min(b.y1, b.y2);
      const s1 = dir === 'H' ? Math.max(b.x1, b.x2) : Math.max(b.y1, b.y2);
      if (s1 - s0 < EPS) { warnings.push(`คาน ${b.id}: ยาวเป็นศูนย์ (ข้าม)`); return; }
      const bw = b.b || 0.2, bh = b.h || 0.4;
      const wSelf = bw * bh * L.concrete, wWall = b.wall === false ? 0 : L.wallWeight * L.wallHeight;
      beams.push({ src: b, id: b.id, group: b.group || '-', dir, c, s0, s1, bw, bh, EI: E_CONC * bw * bh ** 3 / 12,
        wSelf, wWall, wExtra: +b.extraUDL || 0, w: wSelf + wWall + (+b.extraUDL || 0) });
    });
    // 2) แนวคานต่อเนื่อง (รวมคานแนวเดียวกันที่ต่อชนกัน)
    const lines = [];
    ['H', 'V'].forEach(dir => {
      const bs = beams.filter(b => b.dir === dir).sort((p, q) => p.c - q.c || p.s0 - q.s0);
      let cur = null;
      bs.forEach(b => {
        if (cur && near(cur.c, b.c) && b.s0 <= cur.s1 + EPS) { cur.beams.push(b); cur.s1 = Math.max(cur.s1, b.s1); }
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
    const Hs = lines.filter(l => l.dir === 'H'), Vs = lines.filter(l => l.dir === 'V');
    Hs.forEach(A => Vs.forEach(B => {
      const sA = B.c, sB = A.c;
      if (sA < A.s0 - EPS || sA > A.s1 + EPS || sB < B.s0 - EPS || sB > B.s1 + EPS) return;
      if ((model.columns || []).some(c => near(c.x, B.c) && near(c.y, A.c))) return;   // มีเสา = จุดรองรับของเสา
      const endA = near(sA, A.s0) || near(sA, A.s1), endB = near(sB, B.s0) || near(sB, B.s1);
      const primA = A.cols.length > 0, primB = B.cols.length > 0;
      let carried = null, carrier = null;
      if (primA && !primB) { carried = B; carrier = A; }
      else if (primB && !primA) { carried = A; carrier = B; }
      else if (primA && primB) return;
      else if (endA && !endB) { carried = A; carrier = B; }
      else if (endB && !endA) { carried = B; carrier = A; }
      else {
        warnings.push(`จุดต่อคาน (x=${B.c.toFixed(2)}, y=${A.c.toFixed(2)}) ไม่มีเสาและไม่ชัดเจนว่าใครวางบนใคร`);
        carried = B; carrier = A;
      }
      const sC = carried.dir === 'H' ? B.c : A.c, sR = carrier.dir === 'H' ? B.c : A.c;
      carried.carried.push({ s: sC, carrier, sc: sR });
      carrier.loadsFrom.push({ line: carried, s: sR, sOther: sC });
    }));
    // 4) น้ำหนักจากพื้น
    const slabInfo = [];
    let totalExternal = 0;
    beams.forEach(b => { totalExternal += b.w * (b.s1 - b.s0); });
    (model.slabs || []).forEach(sl => {
      const info = slabEdges(sl, L); info.slab = sl; info.assigned = 0; slabInfo.push(info);
      info.edges.forEach(ed => {
        const len = ed.b - ed.a; let covered = 0;
        beams.forEach(bm => {
          if (bm.dir !== ed.o || !near(bm.c, ed.c)) return;
          const a = Math.max(ed.a, bm.s0), b2 = Math.min(ed.b, bm.s1);
          if (b2 - a < EPS) return;
          bm.line.pieces.push({ s0: a, s1: b2, w: ed.q, src: sl.name || sl.id });
          bm.pieceSum = (bm.pieceSum || 0);
          covered += b2 - a; totalExternal += ed.q * (b2 - a); info.assigned += ed.q * (b2 - a);
        });
        if (covered < len - 5 * EPS) warnings.push(`พื้น ${sl.name || sl.id}: ขอบ ${ed.o === 'H' ? 'y' : 'x'}=${ed.c.toFixed(2)} ไม่มีคานรองรับตลอดช่วง (ขาด ${(len - covered).toFixed(2)} ม.)`);
      });
    });
    // 5) ลำดับการคำนวณ: คานที่ถูกวางบนแนวอื่นต้องคำนวณก่อน
    const order = []; const state = new Map();
    const visit = (ln, stack) => {
      if (state.get(ln) === 2) return;
      if (state.get(ln) === 1) { warnings.push(`พบการรองรับวนรอบที่แนว ${ln.name}`); return; }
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
      if (sup.length < 1) { warnings.push(`แนว ${ln.name}: ไม่มีจุดรองรับ (ไม่มีเสาและไม่ได้วางบนคาน)`); ln.error = 'ไม่มีจุดรองรับ'; return; }
      // node
      const pos = [ln.s0, ln.s1]; sup.forEach(x => pos.push(x.s));
      ln.pieces.forEach(p => { pos.push(p.s0, p.s1); });
      ln.beams.forEach(b => { pos.push(b.s0, b.s1); });
      ln.loadsFrom.forEach(r => { r.P = null; pos.push(r.s); });
      pos.sort((a, b) => a - b);
      const nodes = []; pos.forEach(p => { if (p < ln.s0 - EPS || p > ln.s1 + EPS) return; if (!nodes.length || p - nodes[nodes.length - 1] > EPS) nodes.push(p); });
      const idxOf = s => { let bi = 0; nodes.forEach((n, i) => { if (Math.abs(n - s) < Math.abs(nodes[bi] - s)) bi = i; }); return bi; };
      const elems = [];
      for (let i = 0; i < nodes.length - 1; i++) {
        const mid = (nodes[i] + nodes[i + 1]) / 2;
        const bm = ln.beams.find(b => mid >= b.s0 && mid <= b.s1) || ln.beams[0];
        let w = bm.w; ln.pieces.forEach(p => { if (mid > p.s0 && mid < p.s1) w += p.w; });
        elems.push({ w, EI: bm.EI });
      }
      const pt = {};
      ln.points.forEach(p => { const i = idxOf(p.s); pt[i] = (pt[i] || 0) + p.P; });
      const supIdx = new Set(sup.map(x => idxOf(x.s)));
      if (supIdx.size < 2 && nodes.length > 1) {
        // รองรับจุดเดียว: ใช้ได้เฉพาะกรณีไม่มีโมเมนต์ (ไม่เสถียร)
        warnings.push(`แนว ${ln.name}: มีจุดรองรับเพียงจุดเดียว (ไม่เสถียร)`); ln.error = 'ไม่เสถียร'; return;
      }
      const sol = solveBeam(nodes, supIdx, pt, elems);
      if (!sol) { warnings.push(`แนว ${ln.name}: โครงสร้างไม่เสถียร`); ln.error = 'ไม่เสถียร'; return; }
      ln.nodes = nodes; ln.sol = sol; ln.sup = sup; ln.supIdx = supIdx;
      ln.reactions = sup.map(x => ({ s: x.s, R: sol.reactions[idxOf(x.s)], type: x.type, col: x.col, carrier: x.carrier }));
      ln.reactions.forEach(r => {
        if (r.type === 'col') {
          const cr = colRes.get(r.col); cr.R += r.R; cr.parts.push({ line: ln.name, R: r.R });
        } else {
          if (r.R < -1) warnings.push(`แนว ${ln.name}: เกิดแรงยกขึ้น ${r.R.toFixed(0)} กก. ที่จุดรองรับบนคาน`);
          r.carrier.points.push({ s: r.carrier ? ln.carried.find(c => near(c.s, r.s)).sc : 0, P: r.R, from: ln.name });
        }
      });
      ln.reactions.forEach(r => { if (r.type === 'col' && r.R < -1) warnings.push(`แนว ${ln.name}: เกิดแรงยกขึ้น ${r.R.toFixed(0)} กก. ที่เสา ${r.col.id} (แนวนี้เพียงอย่างเดียว; แรงรวมที่เสาดูในตาราง)`); });
      // แรงกระทำจุดที่คานอื่นส่งมา (บันทึกไว้สำหรับแสดงผล)
    });
    // 7) สรุปผลรายคาน/กลุ่ม/เสา
    const beamRes = beams.map(b => {
      const ln = b.line;
      const r = { id: b.id, group: b.group, line: ln.name, dir: ln.dir, s0: b.s0, s1: b.s1, w: b.w, wSelf: b.wSelf + b.wWall + b.wExtra, bw: b.bw, bh: b.bh };
      if (ln.sol) {
        const e = envelope(ln.sol.elems, b.s0, b.s1);
        r.mp = e.mp; r.mn = e.mn; r.v = e.v;
        let wm = 0; ln.sol.elems.forEach(el => { const mid = (el.x0 + el.x1) / 2; if (mid > b.s0 && mid < b.s1) wm = Math.max(wm, el.w); });
        r.wMax = wm;
      } else { r.mp = r.mn = r.v = NaN; r.wMax = NaN; }
      return r;
    });
    const groups = {};
    beamRes.forEach(r => {
      const g = groups[r.group] || (groups[r.group] = { name: r.group, members: [], mp: 0, mn: 0, v: 0, wMax: 0 });
      g.members.push(r.id);
      if (!isNaN(r.mp)) { g.mp = Math.max(g.mp, r.mp); g.mn = Math.min(g.mn, r.mn); g.v = Math.max(g.v, r.v); g.wMax = Math.max(g.wMax, r.wMax); }
    });
    const colList = [...colRes.values()];
    const totalReact = colList.reduce((s, c) => s + c.R, 0);
    // ตรวจสมดุล: เสา + (คานที่ไม่ได้ลงเสา) ; ถ้ามีแนวที่คำนวณไม่ได้ ข้าม
    const unsolved = lines.some(l => l.error);
    if (!unsolved && Math.abs(totalReact - totalExternal) > 0.5)
      warnings.push(`สมดุลแรงคลาดเคลื่อน: น้ำหนักทั้งหมด ${totalExternal.toFixed(0)} กก. แต่แรงที่เสา ${totalReact.toFixed(0)} กก.`);
    return { lines, beams: beamRes, groups, columns: colList, slabs: slabInfo, warnings, totalExternal, totalReact, loads: L, order };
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

  const api = { analyze, diagram, defaultModel, slabEdges, solveBeam, near, EPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BeamEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
