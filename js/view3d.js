/* PlanBeam 3 มิติ: สร้างรูปจากข้อมูลอาคารชุดเดียวกับที่คำนวณ แล้ววาดด้วย WebGL (ไม่ใช้ไลบรารีภายนอก)
 * พิกัดโลก [x, ความสูง, y] (ม.) ; ความสูง 0 = ใต้เสาชั้นล่างสุด (หัวฐานราก) */
(function (root) {
'use strict';
const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.BeamEngine;
const DEF = { b: 0.2, h: 0.4, col: 0.2, H: 3, H0: 1 };   // ความสูงชั้นที่ไม่ได้กรอก: ใช้เฉพาะการแสดงผล
const COL = { col: [0.55, 0.58, 0.62], precast: [0.93, 0.86, 0.68], cast: [0.74, 0.85, 0.93], roof: [0.72, 0.33, 0.25], gable: [0.93, 0.90, 0.84], wall: [0.90, 0.87, 0.80], purlin: [0.62, 0.66, 0.72], rafter: [0.24, 0.42, 0.66], hip: [0.80, 0.42, 0.10], post: [0.35, 0.50, 0.42], sel: [1, 0.80, 0.10], beam: [0.45, 0.6, 0.8] };
const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map(v => v / 255); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ระดับหลังคานของแต่ละชั้น (เสาชั้น i อยู่ใต้คานชั้น i)
function levelZ(bld, gap = 0) { let z = 0; return bld.levels.map((l, i) => { const H = +l.height > 0 ? +l.height : i ? DEF.H : DEF.H0, bot = z + (i ? gap : 0); z = bot + H; return { bot, top: z }; }); }

/* opt: { only: ดัชนีชั้น|null, gap, col, beam, slab, roof, frame, wall, clear, beamColor(b)->hex, isSel(lv,t,i),
 *        mode: 'solid' | 'both' (ชิ้นงานโปร่ง + เส้นแกน) | 'line' (analysis model: เส้นแกน จุดต่อ จุดรองรับ),
 *        res: ผลจาก analyzeBuilding, diag: '' | 'M' | 'V' | 'w' | 'N', dscale } -> { tris, lines, labels, legend, min, max } */
function build(bld, opt = {}) {
  const o = Object.assign({ only: null, gap: 0, slab: true, roof: true, wall: false, clear: false, frame: true, col: true, beam: true, mode: 'solid', diag: '', dscale: 1, res: null }, opt), Z = levelZ(bld, o.gap);
  const tris = [], lines = [], labels = [], min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const grow = p => { for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); } };
  const solid = o.mode !== 'line', axis = o.mode !== 'solid', gh = o.mode === 'both' || (o.diag && o.res) ? 0.2 : 1;   // gh = ความทึบของชิ้นงานเมื่อต้องเห็นเส้นแกนหรือ diagram
  const poly = (pts, c, item, a = 1, up) => {
    let n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))); if (up && dot(n, up) < 0) n = n.map(v => -v);
    pts.forEach(grow); for (let k = 1; k < pts.length - 1; k++) tris.push({ p: [pts[0], pts[k], pts[k + 1]], n, c, a: a * gh, item });
  };
  const ln2 = (a, b) => lines.push(gh < 1 ? [a, b, [0.3, 0.35, 0.42], 0.3] : [a, b]);
  const edge = pts => pts.forEach((p, k) => ln2(p, pts[(k + 1) % pts.length]));
  const box = (x0, x1, h0, h1, y0, y1, c, item, a = 1) => {
    if (!(x1 > x0 && h1 > h0 && y1 > y0)) return;
    const q = [[x0, h0, y0], [x1, h0, y0], [x1, h0, y1], [x0, h0, y1], [x0, h1, y0], [x1, h1, y0], [x1, h1, y1], [x0, h1, y1]];
    [[0, 1, 2, 3, [0, -1, 0]], [4, 5, 6, 7, [0, 1, 0]], [0, 1, 5, 4, [0, 0, -1]], [3, 2, 6, 7, [0, 0, 1]], [0, 3, 7, 4, [-1, 0, 0]], [1, 2, 6, 5, [1, 0, 0]]].forEach(f => poly(f.slice(0, 4).map(i => q[i]), c, item, a, f[4]));
    edge([q[0], q[1], q[2], q[3]]); edge([q[4], q[5], q[6], q[7]]); for (let k = 0; k < 4; k++) ln2(q[k], q[k + 4]);
  };
  // ชิ้นส่วนเหล็กเอียงได้: แท่งจาก a ถึง b กว้าง w ลึก d ผิวบนต่ำกว่าแนว a-b ลงไป top
  const bar = (a, b, w, d, drop, c, item) => {
    const u = unit(sub(b, a)), side = Math.abs(u[1]) > 0.99 ? [1, 0, 0] : unit(cross(u, [0, 1, 0])), dn = cross(u, side), nd = dn[1] > 0 ? dn.map(v => -v) : dn;
    const at = (p, s, k) => p.map((v, i) => v + side[i] * s * w / 2 + (Math.abs(u[1]) > 0.99 ? nd[i] * (k - d / 2) : nd[i] * k + (i === 1 ? -drop : 0)));
    const q = [a, b].flatMap(p => [at(p, -1, 0), at(p, 1, 0), at(p, 1, d), at(p, -1, d)]), m = [0, 1, 2].map(i => q.reduce((s, p) => s + p[i], 0) / 8);
    [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].forEach(f => poly(f.map(i => q[i]), c, item, 1, sub(f.map(i => q[i]).reduce((s, p) => s.map((v, i) => v + p[i] / 4), [0, 0, 0]), m)));
  };
  // ---- เส้นแกน จุดต่อ และแผ่นสีของ diagram (ไม่จางตาม gh และไม่คิดแสง) ----
  const flat = (pts, c, a, item) => { pts.forEach(grow); for (let k = 1; k < pts.length - 1; k++) tris.push({ p: [pts[0], pts[k], pts[k + 1]], n: [0, 1, 0], c, a, item, flat: true }); };
  const block = (p, r, c, item) => { const q = [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]].map(s => p.map((v, i) => v + s[i] * r)); q.forEach(grow);
    [[0, 1, 2, 3, [0, -1, 0]], [4, 5, 6, 7, [0, 1, 0]], [0, 1, 5, 4, [0, 0, -1]], [3, 2, 6, 7, [0, 0, 1]], [0, 3, 7, 4, [-1, 0, 0]], [1, 2, 6, 5, [1, 0, 0]]].forEach(f => [[0, 1, 2], [0, 2, 3]].forEach(t => tris.push({ p: t.map(k => q[f[k]]), n: f[4], c, a: 1, item }))); };
  const stick = (a, b, r, c, item) => { const u = unit(sub(b, a)), s = unit(cross(u, Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), t = cross(u, s), at = (p, i, j) => p.map((v, k) => v + r * (i * s[k] + j * t[k])); if (Math.hypot(...sub(b, a)) < 1e-6) return;
    [[-1, -1, 1, -1, t.map(v => -v)], [1, -1, 1, 1, s], [1, 1, -1, 1, t], [-1, 1, -1, -1, s.map(v => -v)]].forEach(([i, j, k, l, n]) => { const q = [at(a, i, j), at(a, k, l), at(b, k, l), at(b, i, j)]; q.forEach(grow); [[0, 1, 2], [0, 2, 3]].forEach(x => tris.push({ p: x.map(z => q[z]), n, c, a: 1, item })); }); };
  const NODE = [0.85, 0.12, 0.12], REST = [0.10, 0.55, 0.30], AX = { col: [0.22, 0.26, 0.33], slab: [0.55, 0.62, 0.72] };
  bld.levels.forEach((L, li) => {
    if (o.only != null && o.only !== li) return;
    const { bot, top } = Z[li], sel = (t, i) => o.isSel && o.isSel(li, t, i), it = (t, i) => ({ lv: li, t, i });
    if (o.col) (L.columns || []).forEach((c, i) => {
      if (axis) stick([c.x, bot, c.y], [c.x, top, c.y], 0.03, sel('col', i) ? COL.sel : AX.col, it('col', i));
      const a = (c.cx ?? DEF.col) / 2 + 0.004, b = (c.cy ?? DEF.col) / 2 + 0.004;   // ใหญ่กว่าคานเล็กน้อย กันผิวซ้อนกระพริบ
      if (solid) box(c.x - a, c.x + a, bot, top + 0.004, c.y - b, c.y + b, sel('col', i) ? COL.sel : COL.col, it('col', i));
      labels.push({ p: [c.x, top + 0.25, c.y], t: c.id, k: 'col', lv: li });
    });
    if (o.beam) (L.beams || []).forEach((b, i) => {
      const st = E.steelOf(b), z = E.beamSize(b), w = z.b / 2, h = z.h, H = Math.abs(b.y1 - b.y2) < 1e-6, x0 = Math.min(b.x1, b.x2), x1 = Math.max(b.x1, b.x2), y0 = Math.min(b.y1, b.y2), y1 = Math.max(b.y1, b.y2);
      const c = sel('beam', i) ? COL.sel : o.beamColor ? hex(o.beamColor(b)).map(v => 0.35 + 0.65 * v) : COL.beam, tp = top - (H ? 0 : 0.003);
      if (axis) stick([x0, top, y0], [x1, top, y1], 0.03, sel('beam', i) ? COL.sel : o.beamColor ? hex(o.beamColor(b)) : COL.beam, it('beam', i));
      if (!solid) return;
      // ชิ้นส่วนตามแนวคาน: a..b = ระยะข้างจากแกน, p..q = ระดับ
      const seg = (a, b2, p, q) => H ? box(x0, x1, p, q, y0 + a, y0 + b2, c, it('beam', i)) : box(x0 + a, x0 + b2, p, q, y0, y1, c, it('beam', i));
      if (st && (st.k === 'H' || (st.k === 'C' && st.n !== 2))) {   // หน้าตัดเปิด: ปีกบน ปีกล่าง เอว (ซีมีขอบพับ)
        const f = (st.tf || st.t) / 1000, t = (st.tw || st.t) / 1000, e = st.k === 'H' ? -t / 2 : -w;
        seg(-w, w, tp - f, tp); seg(-w, w, tp - h, tp - h + f); seg(e, e + t, tp - h + f, tp - f);
        if (st.k === 'C') { seg(w - t, w, tp - st.c / 1000, tp - f); seg(w - t, w, tp - h + f, tp - h + st.c / 1000); }
      } else seg(-w, w, tp - h, tp);
      const wh = +(L.loads && L.loads.wallHeight) || 0;
      if (o.wall && b.wall !== false && wh > 0) {
        const lim = Z[li + 1] && o.only == null ? Math.min(top + wh, Z[li + 1].top - 0.3) : top + wh;
        H ? box(x0, x1, top + 0.004, lim, y0 - 0.05, y0 + 0.05, COL.wall, null, 0.45) : box(x0 - 0.05, x0 + 0.05, top + 0.004, lim, y0, y1, COL.wall, null, 0.45);
      }
    });
    const roofs = L.roofs || [], under = s => (o.roof || o.frame) && s.DL != null && roofs.some(r => Math.min(Math.max(r.x1, r.x2), Math.max(s.x1, s.x2)) - Math.max(Math.min(r.x1, r.x2), Math.min(s.x1, s.x2)) > 0.01 && Math.min(Math.max(r.y1, r.y2), Math.max(s.y1, s.y2)) - Math.max(Math.min(r.y1, r.y2), Math.min(s.y1, s.y2)) > 0.01);
    if (o.slab) (L.slabs || []).forEach((s, i) => {
      if (under(s)) return;   // พื้นที่กำหนด DL เองใต้หลังคา = ใส่แทนน้ำหนักหลังคา ไม่ใช่แผ่นจริง
      if (!solid) { const q = [[s.x1, s.y1], [s.x2, s.y1], [s.x2, s.y2], [s.x1, s.y2]].map(p => [p[0], top, p[1]]); flat(q, sel('slab', i) ? COL.sel : AX.slab, 0.14, it('slab', i)); q.forEach((p, k) => lines.push([p, q[(k + 1) % 4], AX.slab, 0.8])); return; }
      const t = E.slabDL(s, L.loads || {}).t, tp = top - 0.012;
      box(Math.min(s.x1, s.x2), Math.max(s.x1, s.x2), tp - (t > 0 ? t : 0.1), tp, Math.min(s.y1, s.y2), Math.max(s.y1, s.y2), sel('slab', i) ? COL.sel : s.type === 'precast' ? COL.precast : COL.cast, it('slab', i));
    });
    roofs.forEach((r, i) => {
      const info = r.method === 'frame' ? E.roofEdges(r, { beams: L.beams, roofs }) : null; if (!o.roof && !(info && o.frame)) return;
      const q = E.roofShape(r, roofs), cs = Math.cos(q.geom.th), sz = k => { const s = info.auto ? E.roofSec(r, k) : null; return s ? [s.B / 1000, s.d / 1000] : { purlin: [0.05, 0.05], ridge: [0.05, 0.05], rafter: [0.06, 0.1], hip: [0.08, 0.13], post: [0.1, 0.1] }[k]; }, up = 0.09 + 0.13 * q.geom.t + (info ? (sz('purlin')[1] + sz('rafter')[1] + 0.02) / cs : 0) * (solid ? 1 : 0);   // ยกให้ท้องหลังคา (และโครงเหล็ก) พ้นมุมบนของคาน
      const W = (p, d = 0) => [p[0], top + up + p[2] + d, p[1]], c = sel('roof', i) ? COL.sel : COL.roof, a = o.clear || (info && o.frame) ? 0.35 : 1, th = 0.07;   // มีโครงเหล็ก: ผืนหลังคาโปร่งให้เห็นโครง
      if (axis && info && o.frame) info.frame.members.forEach(m => stick(m.k === 'post' ? [m.a[0], top, m.a[1]] : W(m.a), W(m.b), m.k === 'purlin' ? 0.012 : 0.022, sel('roof', i) ? COL.sel : m.k === 'ridge' ? COL.hip : COL[m.k], it('roof', i)));
      if (!solid) { if (o.roof) q.faces.forEach(f => { const g = f.map(p => W(p)); flat(g, c, 0.1, it('roof', i)); g.forEach((p, k) => lines.push([p, g[(k + 1) % g.length], COL.roof, 0.8])); }); }
      else if (info && o.frame) info.frame.members.forEach(m => {   // แปใต้วัสดุมุง จันทันใต้แป ; ดั้งตั้งบนคาน
        const s = sel('roof', i) ? COL.sel : null, z = sz(m.k), F = m.k === 'post' ? null : [...z, m.k === 'purlin' || m.k === 'ridge' ? th : th + sz('purlin')[1] / cs];
        if (F) bar(W(m.a), W(m.b), F[0], F[1], F[2], s || (m.k === 'ridge' ? COL.purlin : COL[m.k]), it('roof', i));
        else bar([m.a[0], top + m.a[2], m.a[1]], [m.b[0], top + up - th - 0.05 + m.b[2], m.b[1]], z[0], z[1], 0, s || COL.post, it('roof', i));
      });
      if (o.roof && solid) q.faces.forEach(f => {
        poly(f.map(p => W(p)), c, it('roof', i), a, [0, 1, 0]); poly(f.map(p => W(p, -th)), c.map(v => v * 0.8), it('roof', i), a, [0, -1, 0]);
        f.forEach((p, k) => { const n = f[(k + 1) % f.length]; poly([W(p), W(n), W(n, -th), W(p, -th)], c.map(v => v * 0.85), it('roof', i), a); });
        edge(f.map(p => W(p)));
      });
      if (o.roof && solid) q.walls.forEach(f => { poly(f.map(p => W(p, -th - 0.005)), sel('roof', i) ? COL.sel : COL.gable, it('roof', i), a); edge(f.map(p => W(p, -th - 0.005))); });
      const f = q.lines[0] || [q.faces[0][0], q.faces[0][2]];
      labels.push({ p: W([(f[0][0] + f[1][0]) / 2, (f[0][1] + f[1][1]) / 2, Math.max(f[0][2], f[1][2])], 0.3), t: r.name, k: 'roof', lv: li });
    });
    // จุดต่อของแบบจำลองวิเคราะห์: แดง = เสารองรับ, เขียว = วางบนคานอื่น ; ฐานล่างสุด = จุดรองรับ
    const R = o.res && o.res.levels[li];
    if (axis && R) {
      R.lines.forEach(ln => (ln.reactions || []).forEach(r => { const p = ln.dir === 'H' ? [r.s, top, ln.c] : [ln.c, top, r.s]; block(p, r.type === 'col' ? 0.075 : 0.06, r.type === 'col' ? NODE : REST); }));
      R.ext.forEach(e => block([e.x, top, e.y], 0.06, REST));
      if (o.col && li === 0) L.columns.forEach(c => { const t = [c.x, bot, c.y], q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(s => [c.x + s[0] * 0.16, bot - 0.24, c.y + s[1] * 0.16]); q.forEach((p, k) => { const n = q[(k + 1) % 4]; poly2([t, p, n]); }); });
    }
  });
  const legend = o.diag && o.res ? diagrams() : null;
  function poly2(p) { p.forEach(grow); tris.push({ p, n: unit([p[1][0] + p[2][0] - 2 * p[0][0], 0.3, p[1][2] + p[2][2] - 2 * p[0][2]]), c: REST, a: 1 }); }
  /* diagram ในโมเดล: ใช้สเกลเดียวทุกชั้นที่แสดง ; M วาดด้านรับแรงดึง (M+ ลงล่าง) ตรงกับแผนภาพ 2 มิติ */
  function diagrams() {
    const lv = o.res.levels.map((r, i) => ({ r, i, top: Z[i].top, bot: Z[i].bot })).filter(q => o.only == null || o.only === q.i), POS = [0.10, 0.40, 0.85], NEG = [0.85, 0.18, 0.16], LOAD = [0.80, 0.42, 0.08], PT = [0.10, 0.37, 0.70];
    const f0 = v => { const s = Math.round(v).toLocaleString('en-US'); return s === '-0' ? '0' : s; }, K = o.dscale;
    let mx = 0, who = ''; const see = (v, w) => { if (Math.abs(v) > mx) { mx = Math.abs(v); who = w; } };
    const val = (p, v, c) => { if (Math.abs(v) >= Math.max(1, 0.03 * mx)) labels.push({ p, t: f0(v), k: 'val', v: Math.abs(v), c }); };
    if (o.diag === 'N') {
      lv.forEach(q => q.r.stack.forEach(s => see(s.N, `เสา ${s.col.id} ${q.r.name}`))); if (!mx) return null;
      lv.forEach(q => q.r.stack.forEach(s => { const w = Math.abs(s.N) / mx * 0.9 * K, c = s.N < 0 ? NEG : POS, x = s.col.x, y = s.col.y, i = bld.levels[q.i].columns.indexOf(s.col), g = [[x, q.bot, y], [x + w, q.bot, y], [x + w, q.top - 0.02, y], [x, q.top - 0.02, y]];
        flat(g, c, 0.45, i < 0 ? null : { lv: q.i, t: 'col', i }); g.forEach((p, k) => lines.push([p, g[(k + 1) % 4], c, 1])); val([x + w, (q.bot + q.top) / 2, y], s.N, c); }));
      return { title: 'แรงในเสา N (กก.)', items: [[POS, 'อัด (+)'], [NEG, 'ดึง (−)']], max: mx, who };
    }
    const all = []; lv.forEach(q => q.r.lines.forEach(ln => { if (ln.sol) all.push({ q, ln, L: bld.levels[q.i], pt: (s, h) => ln.dir === 'H' ? [s, q.top + h, ln.c] : [ln.c, q.top + h, s] }); }));
    const item = (a, s) => { const b = a.ln.beams.find(b => s >= b.s0 - 1e-6 && s <= b.s1 + 1e-6), i = b ? a.L.beams.indexOf(b.src) : -1; return i < 0 ? null : { lv: a.q.i, t: 'beam', i }; };
    if (o.diag === 'w') {
      let pm = 0; all.forEach(a => { a.ln.sol.elems.forEach(e => [e.w, e.w + e.dw].forEach(v => see(v, `แนว ${a.ln.name} ${a.q.r.name}`))); a.ln.points.forEach(p => { pm = Math.max(pm, Math.abs(p.P)); }); }); if (!mx) return null;
      const H = v => v / mx * 0.7 * K;
      all.forEach(a => {
        a.ln.sol.elems.forEach(e => { const w2 = e.w + e.dw, g = [a.pt(e.x0, 0), a.pt(e.x1, 0), a.pt(e.x1, H(w2)), a.pt(e.x0, H(e.w))]; flat(g, LOAD, 0.35, item(a, (e.x0 + e.x1) / 2)); lines.push([g[3], g[2], LOAD, 1]);
          const n = Math.max(1, Math.round((e.x1 - e.x0) / 0.4)); for (let k = 0; k <= n; k++) { const f = k / n, x = e.x0 + (e.x1 - e.x0) * f; lines.push([a.pt(x, 0), a.pt(x, H(e.w + e.dw * f)), LOAD, 0.8]); } });
        a.ln.beams.forEach(b => { let m = null; a.ln.sol.elems.forEach(e => { const x0 = Math.max(e.x0, b.s0), x1 = Math.min(e.x1, b.s1); if (x1 - x0 < 1e-6) return; const w = x => e.w + e.dw * (x - e.x0) / (e.x1 - e.x0), v = Math.max(w(x0), w(x1)); if (!m || v > m.v + 0.5) m = { v, x0, x1 }; else if (Math.abs(v - m.v) <= 0.5 && Math.abs(m.x1 - x0) < 1e-6) m.x1 = x1; }); if (m) val(a.pt((m.x0 + m.x1) / 2, H(m.v) + 0.08), m.v, LOAD); });
        a.ln.points.forEach(p => { if (Math.abs(p.P) < 1) return; const l = (0.35 + 0.75 * Math.abs(p.P) / pm) * K, up = p.P < 0, tip = a.pt(p.s, 0.02), t2 = a.pt(p.s, l), u = a.ln.dir === 'H' ? [0.07, 0, 0] : [0, 0, 0.07], at = (b, h, s) => b.map((v, i) => v + u[i] * s + (i === 1 ? h : 0));
          stick(tip, t2, 0.014, PT, item(a, p.s)); flat(up ? [t2, at(t2, -0.16, 1), at(t2, -0.16, -1)] : [tip, at(tip, 0.16, 1), at(tip, 0.16, -1)], PT, 1, item(a, p.s)); labels.push({ p: a.pt(p.s, l + 0.08), t: 'P ' + f0(p.P), k: 'val', v: Math.abs(p.P), c: PT }); });
      });
      return { title: 'น้ำหนักบนคาน', items: [[LOAD, 'แรงแผ่ w รวม (กก./ม.)'], [PT, 'แรงจุด P (กก.)']], max: mx, who };
    }
    const k = o.diag, sg = k === 'M' ? -1 : 1; all.forEach(a => { a.d = E.diagram(a.ln, 12); a.ln.beams.forEach(b => a.d.forEach(p => { if (p.x >= b.s0 - 1e-6 && p.x <= b.s1 + 1e-6) see(p[k], `คาน ${b.id} ${a.q.r.name}`); })); }); if (mx < 1e-6) return null;
    const H = v => sg * v / mx * 1.0 * K;
    all.forEach(a => {
      for (let i = 0; i < a.d.length - 1; i++) { const p = a.d[i], n = a.d[i + 1];
        if (n.x - p.x < 1e-9) { lines.push([a.pt(p.x, H(p[k])), a.pt(n.x, H(n[k])), p[k] + n[k] < 0 ? NEG : POS, 1]); continue; }
        const it = item(a, (p.x + n.x) / 2), part = (x0, v0, x1, v1) => { const c = v0 + v1 < 0 ? NEG : POS; if (Math.abs(v0) + Math.abs(v1) < 1e-6) return; flat([a.pt(x0, 0), a.pt(x1, 0), a.pt(x1, H(v1)), a.pt(x0, H(v0))], c, 0.45, it); lines.push([a.pt(x0, H(v0)), a.pt(x1, H(v1)), c, 1]); };
        if (p[k] * n[k] < 0) { const xm = p.x + (n.x - p.x) * p[k] / (p[k] - n[k]); part(p.x, p[k], xm, 0); part(xm, 0, n.x, n[k]); } else part(p.x, p[k], n.x, n[k]); }
      [a.d[0], a.d[a.d.length - 1]].forEach(p => lines.push([a.pt(p.x, 0), a.pt(p.x, H(p[k])), p[k] < 0 ? NEG : POS, 1]));
      a.ln.beams.forEach(b => { const d = a.d.filter(p => p.x >= b.s0 - 1e-6 && p.x <= b.s1 + 1e-6); if (!d.length) return; const hi = d.reduce((m, p) => p[k] > m[k] ? p : m), lo = d.reduce((m, p) => p[k] < m[k] ? p : m);
        if (hi[k] > 0) val(a.pt(hi.x, H(hi[k]) + sg * 0.1), hi[k], POS); if (lo[k] < 0) val(a.pt(lo.x, H(lo[k]) - sg * 0.1), lo[k], NEG); });
    });
    return { title: k === 'M' ? 'โมเมนต์ดัด M (กก.·ม.)' : 'แรงเฉือน V (กก.)', items: [[POS, k === 'M' ? 'M+ ท้องคานรับดึง' : 'V+'], [NEG, k === 'M' ? 'M− หลังคานรับดึง' : 'V−']], max: mx, who };
  }
  // แนวกริดที่ระดับล่างสุดที่แสดง
  const z0 = o.only != null && Z[o.only] ? Z[o.only].bot : 0, g = bld.grid || { x: [], y: [] }, grid = [];
  if (g.x.length && g.y.length) {
    const X = g.x.map(a => a.v), Y = g.y.map(a => a.v), x0 = Math.min(...X) - 1.5, x1 = Math.max(...X) + 0.8, y0 = Math.min(...Y) - 0.8, y1 = Math.max(...Y) + 1.5;
    g.x.forEach(a => { grid.push([[a.v, z0, y0], [a.v, z0, y1]]); labels.push({ p: [a.v, z0, y1 + 0.35], t: a.n, k: 'grid' }); });
    g.y.forEach(a => { grid.push([[x0, z0, a.v], [x1, z0, a.v]]); labels.push({ p: [x0 - 0.35, z0, a.v], t: a.n, k: 'grid' }); });
    if (min[0] < Infinity) bld.levels.forEach((l, i) => { if (o.only == null || o.only === i) labels.push({ p: [x0 - 0.35, Z[i].top, y1 + 0.35], t: `${l.name} +${(Z[i].top - (i ? o.gap * i : 0)).toFixed(2)}`, k: 'lv' }); });
  }
  if (min[0] === Infinity) { [[0, 0, 0], [4, 3, 4]].forEach(grow); (g.x || []).forEach(a => grow([a.v, 0, 0])); (g.y || []).forEach(a => grow([0, 0, a.v])); }
  return { tris, lines, grid, labels, legend, min, max };
}

/* ---------- เมทริกซ์ (column-major) ---------- */
const mul = (a, b) => { const r = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) r[c * 4 + i] += a[k * 4 + i] * b[c * 4 + k]; return r; };
const FOV = 35 * Math.PI / 180;
function camera(cam, w, h) {
  const cp = Math.cos(cam.pitch), dir = [cp * Math.sin(cam.yaw), Math.sin(cam.pitch), cp * Math.cos(cam.yaw)];   // จากเป้าหมายไปหากล้อง
  const right = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)], up = cross(dir, right), eye = cam.t.map((v, i) => v + dir[i] * cam.d);
  const V = [right[0], up[0], dir[0], 0, right[1], up[1], dir[1], 0, right[2], up[2], dir[2], 0, -dot(right, eye), -dot(up, eye), -dot(dir, eye), 1];
  const f = 1 / Math.tan(FOV / 2), n = Math.max(0.05, cam.d / 200), F = cam.d * 8 + 200;
  const M = mul([f / (w / h), 0, 0, 0, 0, f, 0, 0, 0, 0, (F + n) / (n - F), -1, 0, 0, 2 * F * n / (n - F), 0], V);
  return { M, eye, dir, right, up, f, aspect: w / h };
}
function project(M, p, w, h) {
  const c = [0, 1, 3].map(i => M[i] * p[0] + M[4 + i] * p[1] + M[8 + i] * p[2] + M[12 + i]); if (c[2] <= 0) return null;
  return [(c[0] / c[2] + 1) / 2 * w, (1 - c[1] / c[2]) / 2 * h];
}
// ชิ้นแรกที่รังสีจากจุดบนจอชน (ข้ามผนังซึ่งเลือกไม่ได้)
function pick(scene, cam, px, py, w, h) { const r = ray(scene, cam, px, py, w, h); return r && r.item; }
// มีชิ้นทึบบังจุด p (ใกล้กล้องกว่าเกิน 0.35 ม.) หรือไม่
function hidden(scene, cam, p, q, w, h) { const r = ray(scene, cam, q[0], q[1], w, h, true); return !!r && r.t < Math.hypot(...sub(p, camera(cam, w, h).eye)) - 0.35; }
function ray(scene, cam, px, py, w, h, opaque) {
  const c = camera(cam, w, h), nx = (2 * px / w - 1) * c.aspect / c.f, ny = (1 - 2 * py / h) / c.f;
  const d = unit([0, 1, 2].map(i => c.right[i] * nx + c.up[i] * ny - c.dir[i])); let best = null, bt = Infinity;
  scene.tris.forEach(q => {
    if (!q.item || (opaque && q.a < 1)) return; const e1 = sub(q.p[1], q.p[0]), e2 = sub(q.p[2], q.p[0]), P = cross(d, e2), det = dot(e1, P); if (Math.abs(det) < 1e-12) return;
    const T = sub(c.eye, q.p[0]), u = dot(T, P) / det; if (u < 0 || u > 1) return; const Q = cross(T, e1), v = dot(d, Q) / det; if (v < 0 || u + v > 1) return;
    const t = dot(e2, Q) / det; if (t > 1e-6 && t < bt) { bt = t; best = q.item; }
  });
  return best && { item: best, t: bt };
}
function fitCam(scene, cam, aspect) {
  const t = scene.min.map((v, i) => (v + scene.max[i]) / 2), r = Math.hypot(...sub(scene.max, scene.min)) / 2;
  return Object.assign(cam, { t, d: Math.max(3, r / Math.sin(FOV / 2) * (aspect < 1 ? 1 / aspect : 1) * 1.08) });
}

/* ---------- ส่วนวาดบนจอ ---------- */
function create(gc, tc, onPick) {
  const gl = gc.getContext('webgl', { antialias: true, preserveDrawingBuffer: true }); if (!gl) return null;
  let prog, loc, bufs, scene = null, count = {}, raf = 0; const cam = { yaw: 0.6, pitch: 0.45, d: 20, t: [0, 0, 0] };
  const init = () => {
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec3 p;attribute vec4 c;uniform mat4 m;varying vec4 v;void main(){v=c;gl_Position=m*vec4(p,1.0);}'));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec4 v;void main(){gl_FragColor=vec4(v.rgb*v.a,v.a);}'));
    gl.linkProgram(prog); gl.useProgram(prog); loc = { p: gl.getAttribLocation(prog, 'p'), c: gl.getAttribLocation(prog, 'c'), m: gl.getUniformLocation(prog, 'm') };
    bufs = { solid: gl.createBuffer(), clear: gl.createBuffer(), line: gl.createBuffer() };
  };
  init();
  const light = unit([0.45, 0.8, 0.62]);
  const upload = () => {
    const solid = [], clear = [], line = [];
    scene.tris.forEach(q => { const k = q.flat ? 1 : 0.66 + 0.34 * Math.max(0, dot(q.n, light)) + 0.06 * q.n[0]; const to = q.a < 1 ? clear : solid; q.p.forEach(p => to.push(...p, ...q.c.map(v => Math.min(1, v * k)), q.a)); });
    scene.lines.forEach(l => [l[0], l[1]].forEach(p => line.push(...p, ...(l[2] || [0.2, 0.24, 0.3]), l[3] || 0.55))); scene.grid.forEach(l => l.forEach(p => line.push(...p, 0.5, 0.58, 0.68, 0.8)));
    Object.entries({ solid, clear, line }).forEach(([k, a]) => { gl.bindBuffer(gl.ARRAY_BUFFER, bufs[k]); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.STATIC_DRAW); count[k] = a.length / 7; });
  };
  const drawBuf = (k, mode) => { if (!count[k]) return; gl.bindBuffer(gl.ARRAY_BUFFER, bufs[k]); gl.enableVertexAttribArray(loc.p); gl.enableVertexAttribArray(loc.c); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 28, 0); gl.vertexAttribPointer(loc.c, 4, gl.FLOAT, false, 28, 12); gl.drawArrays(mode, 0, count[k]); };
  let showText = true;
  const render = () => {
    raf = 0; if (!scene || gl.isContextLost()) return; const w = gc.clientWidth, h = gc.clientHeight, r = Math.min(2, window.devicePixelRatio || 1); if (!w || !h) return;
    [gc, tc].forEach(c => { if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); } });
    const M = camera(cam, w, h).M;
    gl.viewport(0, 0, gc.width, gc.height); gl.clearColor(0.955, 0.968, 0.985, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniformMatrix4fv(loc.m, false, new Float32Array(M));
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1); drawBuf('solid', gl.TRIANGLES); drawBuf('line', gl.LINES);
    gl.depthMask(false); drawBuf('clear', gl.TRIANGLES); gl.depthMask(true);
    const x = tc.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, h); x.textAlign = 'center'; x.textBaseline = 'middle';
    const css = c => `rgb(${c.map(v => Math.round(v * 200)).join(',')})`;
    scene.labels.forEach(l => {
      if (l.k === 'val') return; if (!showText && (l.k === 'col' || l.k === 'roof')) return; const p = project(M, l.p, w, h); if (!p || (l.k === 'col' && hidden(scene, cam, l.p, p, w, h))) return;
      if (l.k === 'grid') { x.beginPath(); x.arc(p[0], p[1], 10, 0, 7); x.fillStyle = '#fff'; x.fill(); x.strokeStyle = '#556'; x.lineWidth = 1; x.stroke(); }
      x.font = `${l.k === 'col' ? 11 : 12}px Tahoma,"Noto Sans Thai",sans-serif`; if (l.k === 'lv') p[0] = Math.max(p[0], x.measureText(l.t).width / 2 + 6);   // ไม่ให้ชื่อชั้นตกขอบซ้าย
      if (l.k !== 'grid') { x.lineWidth = 3; x.strokeStyle = 'rgba(255,255,255,.9)'; x.strokeText(l.t, p[0], p[1]); }
      x.fillStyle = l.k === 'roof' ? '#8a2f20' : l.k === 'lv' ? '#1f4f9c' : '#223'; x.fillText(l.t, p[0], p[1]);
    });
    // ค่าบน diagram: ค่ามากก่อน ที่ทับกันไม่แสดง (ซูมเข้าเพื่อดูเพิ่ม)
    x.font = 'bold 11px Tahoma,"Noto Sans Thai",sans-serif'; const used = [];
    scene.labels.filter(l => l.k === 'val').sort((a, b) => b.v - a.v).forEach(l => { const p = project(M, l.p, w, h); if (!p) return; const b = x.measureText(l.t).width / 2 + 2, q = [p[0] - b, p[1] - 7, p[0] + b, p[1] + 7]; if (used.some(u => q[0] < u[2] && q[2] > u[0] && q[1] < u[3] && q[3] > u[1])) return; used.push(q);
      x.lineWidth = 3; x.strokeStyle = 'rgba(255,255,255,.95)'; x.strokeText(l.t, p[0], p[1]); x.fillStyle = css(l.c); x.fillText(l.t, p[0], p[1]); });
    if (scene.legend) { const g = scene.legend, T = [g.title, ...g.items.map(i => i[1]), `มากสุด ${Math.round(g.max).toLocaleString('en-US')} ที่ ${g.who}`]; x.font = '12px Tahoma,"Noto Sans Thai",sans-serif'; const W = Math.max(...T.map(t => x.measureText(t).width)) + 34, Hh = T.length * 18 + 10, X = w - W - 10, Y = h - Hh - 10;
      x.fillStyle = 'rgba(255,255,255,.94)'; x.strokeStyle = '#c5ced9'; x.lineWidth = 1; x.fillRect(X, Y, W, Hh); x.strokeRect(X, Y, W, Hh); x.textAlign = 'left';
      T.forEach((t, i) => { const y = Y + 14 + i * 18, it = g.items[i - 1]; if (it) { x.fillStyle = css(it[0]); x.fillRect(X + 9, y - 5, 11, 11); } x.fillStyle = '#223'; x.fillText(t, X + (it ? 26 : 9), y); }); }
  };
  const ask = () => { if (!raf) raf = requestAnimationFrame(render); };
  gc.addEventListener('webglcontextlost', e => e.preventDefault()); gc.addEventListener('webglcontextrestored', () => { init(); if (scene) upload(); ask(); });
  // เมาส์: ลากซ้าย = หมุน, ลากขวา/กลาง/Shift+ลาก = เลื่อน, ลูกกลิ้ง = ซูม ; จอสัมผัส: นิ้วเดียวหมุน สองนิ้วซูม+เลื่อน
  const ptr = new Map(); let moved = 0;
  const pan = (dx, dy) => { const c = camera(cam, gc.clientWidth, gc.clientHeight), k = 2 * cam.d * Math.tan(FOV / 2) / gc.clientHeight; cam.t = cam.t.map((v, i) => v - c.right[i] * dx * k + c.up[i] * dy * k); };
  const zoom = f => { cam.d = Math.max(1, Math.min(500, cam.d * f)); };
  gc.addEventListener('contextmenu', e => e.preventDefault());
  gc.addEventListener('pointerdown', e => { gc.setPointerCapture(e.pointerId); if (!ptr.size) moved = 0; ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button }); if (ptr.size > 1) moved = 99; });
  gc.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (ptr.size === 2) { const o = [...ptr.entries()].find(q => q[0] !== e.pointerId)[1], a = Math.hypot(p.x - o.x, p.y - o.y), b = Math.hypot(e.clientX - o.x, e.clientY - o.y); if (a > 5 && b > 5) zoom(a / b); pan(dx / 2, dy / 2); }
    else if (p.b || e.shiftKey) pan(dx, dy);
    else if (moved + Math.abs(dx) + Math.abs(dy) > 4) { cam.yaw -= dx * 0.008; cam.pitch = Math.max(-0.3, Math.min(1.5707, cam.pitch + dy * 0.008)); }
    moved += Math.abs(dx) + Math.abs(dy); p.x = e.clientX; p.y = e.clientY; ask();
  });
  const end = click => e => { const p = ptr.get(e.pointerId); ptr.delete(e.pointerId); if (click && p && !p.b && moved <= 4 && scene) { const r = gc.getBoundingClientRect(); onPick(pick(scene, cam, e.clientX - r.left, e.clientY - r.top, r.width, r.height), e.shiftKey || e.ctrlKey || e.metaKey); } };
  gc.addEventListener('pointerup', end(true)); gc.addEventListener('pointercancel', end(false));
  gc.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(Math.max(-100, Math.min(100, e.deltaY)) * 0.0015)); ask(); }, { passive: false });
  return {
    cam, render,
    set(s, text) { scene = s; showText = text; upload(); ask(); },
    fit() { if (scene) { fitCam(scene, cam, gc.clientWidth / Math.max(1, gc.clientHeight)); ask(); } },
    view(yaw, pitch) { cam.yaw = yaw; cam.pitch = pitch; this.fit(); }, ask,
    png() { render(); const c = document.createElement('canvas'); c.width = gc.width; c.height = gc.height; const x = c.getContext('2d'); x.drawImage(gc, 0, 0); x.drawImage(tc, 0, 0); return c; }
  };
}
const api = { build, levelZ, camera, project, pick, fitCam, create };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PlanView3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
