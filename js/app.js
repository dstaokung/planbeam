(function () {
'use strict';
const E = window.BeamEngine;
const VER = window.PLANBEAM_VERSION || { version: '?', date: '' };
const $ = s => document.querySelector(s);
const fmt = (v, d = 0) => (v == null || isNaN(v)) ? '-' : (Math.abs(v) < 0.5 * 10 ** -d ? 0 : Number(v)).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r2 = v => Math.round(v * 100) / 100;

const SHOW_DEF = { R: true, Mp: true, Mn: true, V: false, w: false };   // ค่าที่แสดงบนผัง (ปุ่มเปิด/ปิด)
const S = { show: Object.assign({}, SHOW_DEF), colorBy: 'group', bld: E.defaultBuilding(), lv: 0, sel: null, tool: 'select', view: { s: 60, ox: 80, oy: 80 }, res: null, hist: [], redo: [], draft: null, mouse: null, tab: 'general' };
/* อาคาร = S.bld (หลายชั้น) ; S.lv = ชั้นที่แก้อยู่ ; S.model = มุมมองของชั้นนั้น (meta/grid/design ใช้ร่วมกันทุกชั้น) */
const curLv = () => S.bld.levels[S.lv];
// ชื่อชั้นพร้อมคำว่า “ชั้น” (ไม่ซ้ำถ้าชื่อขึ้นต้นด้วย ชั้น อยู่แล้ว เช่น “ชั้น 1”, “ชั้นล่าง”)
const lvLabel = nm => /^\s*ชั้น/.test(nm) ? String(nm).trim() : 'ชั้น ' + nm;
const MV = {};
['meta', 'grid', 'design'].forEach(k => Object.defineProperty(MV, k, { enumerable: true, get: () => S.bld[k], set: v => { S.bld[k] = v; } }));
['loads', 'beams', 'columns', 'slabs', 'roofs'].forEach(k => Object.defineProperty(MV, k, { enumerable: true, get: () => curLv()[k], set: v => { curLv()[k] = v; } }));
Object.defineProperty(MV, 'level', { enumerable: true, get: () => ({ name: curLv().name, z: 0 }) });
Object.defineProperty(S, 'model', { get: () => MV });
const PAL = ['#1f77b4', '#d62728', '#2ca02c', '#9467bd', '#ff7f0e', '#17becf', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22'];
const gcol = {};
const groupColor = g => gcol[g] || (gcol[g] = PAL[Object.keys(gcol).length % PAL.length]);
const DEF_B = 0.2, DEF_H = 0.4, DEF_COL = 0.2;   // ขนาดตั้งต้น (ม.) ต้องตรงกับ engine.js
const cm = v => Math.round(v * 100);
const secName = b => { const s = E.steelOf(b); return s ? s.name : ''; };
const sizeKey = b => secName(b) || `${cm(b.b ?? DEF_B)}×${cm(b.h ?? DEF_H)}`;   // "20×40" (ซม.) หรือชื่อหน้าตัดเหล็ก
const secOpts = cur => E.STL.FAMILY.map(([k, t]) => `<optgroup label="${t}">${Object.values(E.STL.SEC).filter(q => E.STL.famOf(q) === k).map(q => `<option value="${q.key}" ${q.key === cur ? 'selected' : ''}>${q.name} (${fmt(q.w, 1)} กก./ม.)</option>`).join('')}</optgroup>`).join('');
const toMat = (b, steel) => { if (steel) { b.mat = 'steel'; if (!E.STL.SEC[b.sec]) b.sec = E.STL.DEF_SEC; } else ['mat', 'sec', 'fy', 'Lb', 'cont'].forEach(k => delete b[k]); };
const pass = v => v > 1.0005 ? 'neg' : '';
// ผลตรวจคานเหล็กหนึ่งตัว
function steelHtml(q) {
  const row = (t, a, l, u, k, d = 0) => `<tr><td class="l">${t}</td><td>${fmt(a, d)}</td><td>${fmt(l, d)}</td><td class="l">${u}</td><td class="${pass(k)}">${fmt(k, 2)}</td></tr>`;
  return `<table><tr><th class="l">ตรวจหน้าตัด (WSD)</th><th>ค่าจริง</th><th>ยอมให้</th><th></th><th>อัตราส่วน</th></tr>${row('หน่วยแรงดัด fb', q.fb, q.Fb, 'ksc', q.rb)}${row('หน่วยแรงเฉือน fv', q.fv, q.Fv, 'ksc', q.rv)}${q.def ? row(`แอ่น (${q.def.cant ? 'ปลายยื่น' : 'ช่วง'} ${fmt(q.def.L, 2)} ม.)`, q.def.y, q.def.lim, 'ซม.', q.rd, 2) : ''}</table>`;
}
const scol = {};
const sizeColor = k => scol[k] || (scol[k] = PAL[(Object.keys(scol).length + 3) % PAL.length]);
const beamColor = b => S.colorBy === 'size' ? sizeColor(sizeKey(b)) : groupColor(b.group || '-');
const tint = (hex, f = 0.72) => {   // ผสมสีกับขาว ใช้เป็นสีพื้นของคาน
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(x => Math.round(x + (255 - x) * f));
  return '#' + c.map(x => x.toString(16).padStart(2, '0')).join('');
};

/* ---------- การเลือก ----------
 * S.sel = null | {t, i} (ชิ้นเดียว) | {t:'multi', items:[{t,i}...]} (หลายชิ้น) ; t = beam | col | slab */
const ARR = { beam: 'beams', col: 'columns', slab: 'slabs', roof: 'roofs' };
const TNAME = { beam: 'คาน', col: 'เสา', slab: 'พื้น', roof: 'หลังคา' };
const RTYPE = { gable: 'จั่ว', hip: 'ปั้นหยา', shed: 'เพิงหมาแหงน' };
function selItems() { return !S.sel ? [] : S.sel.t === 'multi' ? S.sel.items : [S.sel]; }
function isSel(t, i) { return selItems().some(x => x.t === t && x.i === i); }
function setSel(items) {
  const seen = new Set(), u = items.filter(x => { const k = x.t + x.i; if (seen.has(k)) return false; seen.add(k); return true; });
  S.sel = !u.length ? null : u.length === 1 ? { t: u[0].t, i: u[0].i } : { t: 'multi', items: u };
}
function toggleSel(t, i) { const it = selItems(); setSel(isSel(t, i) ? it.filter(x => !(x.t === t && x.i === i)) : it.concat([{ t, i }])); }
function selectAll(types = ['beam', 'col', 'slab', 'roof']) {
  const items = []; types.forEach(t => S.model[ARR[t]].forEach((_, i) => items.push({ t, i }))); setSel(items);
}

/* ---------- เก็บ/ย้อนกลับ ---------- */
// hist = สถานะก่อนหน้า (ย้อนกลับ), redo = สถานะที่ย้อนออกมา (ทำซ้ำ) ; แก้ไขใหม่เมื่อไรล้าง redo
const stateStr = () => JSON.stringify({ b: S.bld, lv: S.lv });
function setState(t) { const o = JSON.parse(t); S.bld = o.b; S.lv = Math.min(o.lv || 0, S.bld.levels.length - 1); }
function snapshot() { S.hist.push(stateStr()); if (S.hist.length > 100) S.hist.shift(); S.redo = []; }
function persist() { try { localStorage.setItem('planBeam.model', JSON.stringify(S.bld)); localStorage.setItem('planBeam.lv', S.lv); } catch (e) {} }
function commit() { S.mark = null; persist(); update(); }
function undo() {
  const h = S.hist.pop(); if (!h) return;
  S.redo.push(stateStr());
  setState(h); S.sel = null; S.draft = null; commit();
}
function redo() {
  const h = S.redo.pop(); if (!h) return;
  S.hist.push(stateStr());
  setState(h); S.sel = null; S.draft = null; commit();
}

/* ---------- พิกัดหน้าจอ <-> เมตร ---------- */
const W2S = (x, y) => [S.view.ox + x * S.view.s, S.view.oy + y * S.view.s];
const S2W = (px, py) => [(px - S.view.ox) / S.view.s, (py - S.view.oy) / S.view.s];

function keyPoints() {
  const m = S.model, pts = [];
  m.grid.x.forEach(gx => m.grid.y.forEach(gy => pts.push([gx.v, gy.v])));
  m.columns.forEach(c => pts.push([c.x, c.y]));
  m.beams.forEach(b => { pts.push([b.x1, b.y1], [b.x2, b.y2]); });
  m.slabs.concat(m.roofs).forEach(s => { pts.push([s.x1, s.y1], [s.x2, s.y1], [s.x1, s.y2], [s.x2, s.y2]); });
  // จุดตัดคานกับแนวกริด
  m.grid.x.forEach(gx => m.beams.forEach(b => { if (Math.abs(b.y1 - b.y2) < 1e-6) pts.push([gx.v, b.y1]); }));
  m.grid.y.forEach(gy => m.beams.forEach(b => { if (Math.abs(b.x1 - b.x2) < 1e-6) pts.push([b.x1, gy.v]); }));
  return pts;
}
function snapPoint(px, py) {
  let [x, y] = S2W(px, py);
  if (!$('#optSnap').checked) return [r2(x), r2(y)];
  let best = null, bd = 12;
  (S.drag ? S.drag.keys : keyPoints()).forEach(p => {   // ระหว่างลาก ใช้จุดที่ไม่รวมตัวที่กำลังลาก (กัน snap ติดตัวเอง)
    const [sx, sy] = W2S(p[0], p[1]); const d = Math.hypot(sx - px, sy - py);
    if (d < bd) { bd = d; best = p; }
  });
  if (best) return [best[0], best[1]];
  return [Math.round(x * 20) / 20, Math.round(y * 20) / 20];
}

/* ---------- วาดผัง ---------- */
function draw() {
  const svg = $('#svg'), m = S.model, v = S.view, res = S.res;
  const w = svg.clientWidth, h = svg.clientHeight;
  let o = '';
  const sx = x => v.ox + x * v.s, sy = y => v.oy + y * v.s;
  const labels = [], obstacles = [];   // ป้ายข้อความทั้งหมดจัดวางรวมกันตอนท้าย (กันซ้อน)
  // กริด
  const xs = m.grid.x, ys = m.grid.y;
  const xr = [Math.min(...xs.map(g => g.v), -1) - 1.2, Math.max(...xs.map(g => g.v), 1) + 1.2];
  const yr = [Math.min(...ys.map(g => g.v), -1) - 1.2, Math.max(...ys.map(g => g.v), 1) + 1.2];
  xs.forEach(g => {
    o += `<line x1="${sx(g.v)}" y1="${sy(yr[0])}" x2="${sx(g.v)}" y2="${sy(yr[1])}" stroke="#9aa8b8" stroke-dasharray="14 3 2 3" stroke-width="0.8"/>`;
    o += `<circle cx="${sx(g.v)}" cy="${sy(yr[0]) - 12}" r="11" fill="#fff" stroke="#556"/><text x="${sx(g.v)}" y="${sy(yr[0]) - 8}" text-anchor="middle" font-size="12">${esc(g.n)}</text>`;
  });
  ys.forEach(g => {
    o += `<line x1="${sx(xr[0])}" y1="${sy(g.v)}" x2="${sx(xr[1])}" y2="${sy(g.v)}" stroke="#9aa8b8" stroke-dasharray="14 3 2 3" stroke-width="0.8"/>`;
    o += `<circle cx="${sx(xr[0]) - 12}" cy="${sy(g.v)}" r="11" fill="#fff" stroke="#556"/><text x="${sx(xr[0]) - 12}" y="${sy(g.v) + 4}" text-anchor="middle" font-size="12">${esc(g.n)}</text>`;
  });
  // เงาผังชั้นล่าง (คานและเสา) ช่วยวางให้ตรงกัน
  const low = S.lv > 0 && !S.snap ? S.bld.levels[S.lv - 1] : null;
  if (low) {
    o += '<g pointer-events="none" opacity=".55">';
    low.beams.forEach(b => { o += `<line x1="${sx(b.x1)}" y1="${sy(b.y1)}" x2="${sx(b.x2)}" y2="${sy(b.y2)}" stroke="#b9c2cc" stroke-width="${Math.max(2, E.beamSize(b).b * v.s)}" stroke-linecap="square"/>`; });
    low.columns.forEach(c => { const zx = Math.max(4, (c.cx ?? DEF_COL) * v.s / 2), zy = Math.max(4, (c.cy ?? DEF_COL) * v.s / 2);
      o += `<rect x="${sx(c.x) - zx}" y="${sy(c.y) - zy}" width="${2 * zx}" height="${2 * zy}" fill="none" stroke="#8a96a3" stroke-width="1.2" stroke-dasharray="3 2"/>`; });
    o += '</g>';
  }
  // หลังคา: พื้นที่ใต้พื้น ส่วนเส้นสัน/ชายคาวาดทับคานภายหลัง
  const rsh = m.roofs.map(q => E.roofShape(q, m.roofs)), rpt = p => `${sx(p[0])},${sy(p[1])}`;
  m.roofs.forEach((q, i) => { const g = rsh[i].geom; o += `<g data-t="roof" data-i="${i}" style="cursor:pointer"><rect x="${sx(g.x1)}" y="${sy(g.y1)}" width="${(g.x2 - g.x1) * v.s}" height="${(g.y2 - g.y1) * v.s}" fill="${isSel('roof', i) ? '#ffe9a8' : '#fbe6e0'}" fill-opacity=".75"/></g>`; });
  // พื้น
  m.slabs.forEach((s, i) => {
    const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
    const sel = isSel('slab', i);
    const cx = sx((x1 + x2) / 2), cy = sy((y1 + y2) / 2);
    // ชื่อพื้น + ความหนา (หรือ DL ถ้ากำหนดเอง) ; ความหนาไม่เท่าค่าทั่วไปใช้สีเด่น
    const d = E.slabDL(s, m.loads), tCm = +(d.t * 100).toFixed(1);
    const sub = d.custom ? `DL ${fmt(d.DL)}*` : `${tCm} ซม.`;
    const odd = d.custom || (s.t != null && Math.abs(s.t - m.loads.slabT) > 1e-9);
    const nameW = textW(s.name || '', 12, 600), subW = textW(' · ' + sub, 11, odd ? 700 : 400), x0 = cx - (nameW + subW) / 2;
    const hw = Math.max(22, (nameW + subW) / 2 + 2);
    obstacles.push({ box: [cx - hw, cy - 16, cx + hw, cy + 20], w: 1 });   // ชื่อพื้น + ลูกศร
    o += `<g data-t="slab" data-i="${i}" style="cursor:pointer"><rect x="${sx(x1)}" y="${sy(y1)}" width="${(x2 - x1) * v.s}" height="${(y2 - y1) * v.s}" fill="${s.type === 'precast' ? '#fff4d6' : '#dff1ff'}" fill-opacity="${sel ? .95 : .6}" stroke="${sel ? '#e0a800' : '#d0d7df'}" stroke-width="${sel ? 2 : 1}"/>`;
    o += `<text x="${x0}" y="${cy - 2}" font-size="12" font-weight="600" fill="#6b5d2f">${esc(s.name || '')}<tspan font-size="11" font-weight="${odd ? 700 : 400}" fill="${odd ? '#c0392b' : '#6b5d2f'}"> · ${esc(sub)}</tspan></text>`;
    if (s.type === 'precast') {
      const L = 18;
      if (s.dir === 'X') o += `<path d="M${cx - L} ${cy + 12} H${cx + L} M${cx - L + 5} ${cy + 8} L${cx - L} ${cy + 12} L${cx - L + 5} ${cy + 16} M${cx + L - 5} ${cy + 8} L${cx + L} ${cy + 12} L${cx + L - 5} ${cy + 16}" stroke="#8a6d1d" fill="none"/>`;
      else o += `<path d="M${cx} ${cy - L + 14} V${cy + L + 6} M${cx - 4} ${cy - L + 19} L${cx} ${cy - L + 14} L${cx + 4} ${cy - L + 19} M${cx - 4} ${cy + L + 1} L${cx} ${cy + L + 6} L${cx + 4} ${cy + L + 1}" stroke="#8a6d1d" fill="none"/>`;
    } else o += `<text x="${cx}" y="${cy + 13}" text-anchor="middle" font-size="10" fill="#2b6a99">หล่อในที่</text>`;
    o += '</g>';
  });
  // คาน: วาดเป็นแถบกว้างตามขนาดจริง b (ยื่นเลยปลายครึ่งความกว้างให้มุมต่อกันเต็ม)
  // วาด 2 รอบ: รอบแรกขอบ (ขยายออก) รอบสองสีพื้น -> ขอบที่คานซ้อนกันตรงจุดต่อจะถูกกลบ ได้โครงร่างต่อเนื่อง
  const beamGeo = m.beams.map((b, i) => {
    const half = E.beamSize(b).b / 2, horiz = Math.abs(b.y1 - b.y2) < 1e-6;
    const xa = Math.min(b.x1, b.x2), xb = Math.max(b.x1, b.x2), ya = Math.min(b.y1, b.y2), yb = Math.max(b.y1, b.y2);
    const r = horiz ? [xa - half, ya - half, xb + half, yb + half] : [xa - half, ya - half, xb + half, yb + half];
    let [X1, Y1] = W2S(r[0], r[1]), [X2, Y2] = W2S(r[2], r[3]);
    const minW = 3;   // ย่อแล้วคานยังมองเห็น
    if (X2 - X1 < minW) { const c = (X1 + X2) / 2; X1 = c - minW / 2; X2 = c + minW / 2; }
    if (Y2 - Y1 < minW) { const c = (Y1 + Y2) / 2; Y1 = c - minW / 2; Y2 = c + minW / 2; }
    const br = res && res.beams.find(q => q.id === b.id);
    return { b, i, X1, Y1, X2, Y2, horiz, br, err: br && isNaN(br.mp), col: beamColor(b), sel: isSel('beam', i) };
  });
  beamGeo.forEach(g => {
    const e = g.sel ? 2.5 : 1.2;
    o += `<rect x="${g.X1 - e}" y="${g.Y1 - e}" width="${g.X2 - g.X1 + 2 * e}" height="${g.Y2 - g.Y1 + 2 * e}" fill="${g.err ? '#e00' : g.sel ? '#e0a800' : g.col}" pointer-events="none"/>`;
  });
  beamGeo.forEach(g => {
    o += `<g data-t="beam" data-i="${g.i}" style="cursor:pointer">`;
    o += `<rect x="${g.X1 - 4}" y="${g.Y1 - 4}" width="${g.X2 - g.X1 + 8}" height="${g.Y2 - g.Y1 + 8}" fill="transparent"/>`;   // พื้นที่คลิก
    o += `<rect x="${g.X1}" y="${g.Y1}" width="${g.X2 - g.X1}" height="${g.Y2 - g.Y1}" fill="${g.err ? '#ffd9d9' : g.sel ? '#fff1b8' : tint(g.col)}"/>`;
    o += '</g>';
  });
  // ขอบพื้นที่ไม่มีคาน: แดง = น้ำหนักพื้นหาย, ส้ม = ขอบด้านสั้นของพื้นทางเดียว
  m.roofs.forEach((q, i) => {
    const sel = isSel('roof', i), c = sel ? '#d08a00' : '#b0452f', st = `fill="none" stroke="${c}" stroke-width="${sel ? 2.4 : 1.4}"`, g = rsh[i].geom, eave = rsh[i].faces, lines = rsh[i].lines;
    const all = eave.flat(), X = all.map(p => p[0]), Y = all.map(p => p[1]), ex = g.ends.map(e => e.ext);   // ชายคาในผังไม่รวมส่วนที่ยืดเข้าหลังคาข้างเคียง
    const bx = [Math.min(...X) + (g.X ? ex[0] : 0), Math.max(...X) - (g.X ? ex[1] : 0), Math.min(...Y) + (g.X ? 0 : ex[0]), Math.max(...Y) - (g.X ? 0 : ex[1])];
    const t = `${q.name} · ${RTYPE[q.type]} ${+q.slope.toFixed(1)}°${q.load === false ? ' (ไม่คิดน้ำหนัก)' : ''}`, tx = sx(g.x1) + 8, ty = sy(g.y1) + 0.16 * (g.y2 - g.y1) * v.s + 4, tw = textW(t, 12, 600);
    obstacles.push({ box: [tx, ty - 12, tx + tw, ty + 4], w: 1 });
    o += `<g data-t="roof" data-i="${i}" style="cursor:pointer"><rect x="${sx(bx[0])}" y="${sy(bx[2])}" width="${(bx[1] - bx[0]) * v.s}" height="${(bx[3] - bx[2]) * v.s}" ${st} stroke-dasharray="8 4" pointer-events="stroke"/>`
      + lines.map(l => `<polyline points="${l.map(rpt).join(' ')}" stroke="transparent" stroke-width="10" fill="none"/><polyline points="${l.map(rpt).join(' ')}" ${st}/>`).join('');
    // โหมดโครงเหล็ก: เส้นจันทัน/ตะเข้สัน และจุดลงคาน
    const fr = res && res.roofs.find(r => r.roof === q);
    if (fr && fr.frame) o += fr.frame.members.filter(m => m.k === 'rafter' || m.k === 'hip').map(m => `<line x1="${sx(m.a[0])}" y1="${sy(m.a[1])}" x2="${sx(m.b[0])}" y2="${sy(m.b[1])}" stroke="${m.k === 'hip' ? '#c76a16' : '#4a7bb5'}" stroke-width="${m.k === 'hip' ? 2 : 1}" opacity=".7" pointer-events="none"/>`).join('')
      + fr.edges.map(e => (e.pts || []).map(p => { const [x, y] = e.o === 'H' ? W2S(p.s, e.c) : W2S(e.c, p.s); return `<circle cx="${x}" cy="${y}" r="2.6" fill="#1a5fb4" pointer-events="none"/>`; }).join('')).join('');
    if (q.type === 'shed') { const mu = (g.u0 + g.u1) / 2, hi = q.flip ? g.v0 : g.v1, lo = q.flip ? g.v1 : g.v0, P = (u, w) => g.X ? [sx(u), sy(w)] : [sx(w), sy(u)], a = P(mu, hi + (lo - hi) * .3), b = P(mu, hi + (lo - hi) * .7), dx = Math.sign(b[0] - a[0]) * 7, dy = Math.sign(b[1] - a[1]) * 7;
      o += `<path d="M${a} L${b} M${b[0] - dx - dy * .6} ${b[1] - dy - dx * .6} L${b} L${b[0] - dx + dy * .6} ${b[1] - dy + dx * .6}" ${st}/>`; }
    o += `<text x="${tx}" y="${ty}" font-size="12" font-weight="600" fill="#8a2f20" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(t)}</text></g>`;
  });
  if (res) res.slabs.concat(res.roofs).forEach(q => q.missing.forEach(e => e.segs.forEach(([a, b]) => {
    const [X1, Y1] = e.o === 'H' ? W2S(a, e.c) : W2S(e.c, a), [X2, Y2] = e.o === 'H' ? W2S(b, e.c) : W2S(e.c, b);
    o += `<line x1="${X1}" y1="${Y1}" x2="${X2}" y2="${Y2}" stroke="${e.lost > 0.5 ? '#e00' : '#e67e00'}" stroke-width="5" stroke-dasharray="10 6" pointer-events="none"/>`;
  })));
  // ป้ายคาน: เสนอหลายตำแหน่งตามแนวคาน (กลาง, 1/3, 2/3, ...) ทั้งสองข้าง ให้ตัวจัดวางเลือกตำแหน่งที่ว่าง
  beamGeo.forEach(g => {
    const { b, horiz, br, col } = g;
    obstacles.push({ box: [g.X1, g.Y1, g.X2, g.Y2], w: 0.4, owner: 'b' + g.i });
    const extra = S.colorBy === 'size' ? ` ${sizeKey(b)}` : (b.group && b.group !== '-' ? ` (${b.group})` : '') + (E.steelOf(b) ? ' ' + secName(b).split('×').slice(0, 2).join('×') : '');
    const a0 = horiz ? sx(Math.min(b.x1, b.x2)) : sy(Math.min(b.y1, b.y2)), a1 = horiz ? sx(Math.max(b.x1, b.x2)) : sy(Math.max(b.y1, b.y2));
    const ts = [0.5, 0.35, 0.65, 0.2, 0.8];
    const sideA = [], sideB = [];   // A = บน/ขวา , B = ล่าง/ซ้าย
    ts.forEach(t => {
      const p = a0 + (a1 - a0) * t;
      if (horiz) { sideA.push({ x: p, y: g.Y1 - 4, anchor: 'middle' }); sideB.push({ x: p, y: g.Y2 + 12, anchor: 'middle' }); }
      else { sideA.push({ x: g.X2 + 4, y: p + 4, anchor: 'start' }); sideB.push({ x: g.X1 - 4, y: p + 4, anchor: 'end' }); }
    });
    const tag = `data-t="beam" data-i="${g.i}" style="cursor:pointer"`;
    const idL = { pri: 1, text: b.id + extra, size: 11, weight: 600, fill: col, tag, cands: sideA.concat(sideB), owner: 'b' + g.i, must: true };
    labels.push(idL);
    const parts = [];   // ค่าแรงที่เปิดแสดง รวมเป็นป้ายเดียว
    if (br && !isNaN(br.mp)) {
      if (S.show.Mp) parts.push(`M+${fmt(br.mp)}`);
      if (S.show.Mn) parts.push(`M−${fmt(Math.abs(br.mn))}`);
      if (S.show.V) parts.push(`V ${fmt(br.v)}`);
      if (S.show.w) parts.push(`w ${fmt(br.wMax)}`);
    }
    if (parts.length)
      labels.push({ pri: 3, text: parts.join(' / '), size: 10, weight: 400, fill: '#444', tag, owner: 'b' + g.i, kind: 'F',
        // ให้อยู่ติดชื่อคานก่อน: คานนอน = ฝั่งตรงข้ามตำแหน่งเดียวกัน, คานตั้ง = บรรทัดใต้ชื่อ ; ไม่ว่างค่อยไปที่อื่น
        cands: () => {
          const c = idL.at, k = c ? sideA.concat(sideB).indexOf(c) : -1, n = ts.length;
          if (k < 0) return sideB.concat(sideA);
          const near = horiz ? [(k < n ? sideB : sideA)[k % n]] : [{ x: c.x, y: c.y + 14, anchor: c.anchor }, { x: c.x, y: c.y - 16, anchor: c.anchor }];
          return near.concat(k < n ? sideB : sideA, k < n ? sideA : sideB);
        } });
  });
  // จุดจับปลายคานที่เลือก (ลากเพื่อย้ายปลายคาน)
  if (S.sel && S.sel.t === 'beam' && m.beams[S.sel.i]) {
    const b = m.beams[S.sel.i];
    [[b.x1, b.y1], [b.x2, b.y2]].forEach(([x, y]) => { const [X, Y] = W2S(x, y); o += `<rect x="${X - 5}" y="${Y - 5}" width="10" height="10" fill="#fff" stroke="#e0a800" stroke-width="2" pointer-events="none"/>`; });
  }
  // เสา
  m.columns.forEach((c, i) => {
    const sel = isSel('col', i);
    const [x, y] = W2S(c.x, c.y);
    const zx = Math.max(4, (c.cx ?? DEF_COL) * v.s / 2), zy = Math.max(4, (c.cy ?? DEF_COL) * v.s / 2);   // ครึ่งขนาดจริง (ขั้นต่ำ 4 px)
    o += `<g data-t="col" data-i="${i}" style="cursor:pointer"><rect x="${x - zx - 3}" y="${y - zy - 3}" width="${2 * zx + 6}" height="${2 * zy + 6}" fill="transparent"/>`;
    o += `<rect x="${x - zx}" y="${y - zy}" width="${2 * zx}" height="${2 * zy}" fill="${sel ? '#ffd24a' : '#2b2f36'}" stroke="${sel ? '#b07d00' : '#000'}" stroke-width="${sel ? 2 : 1}"/>`;
    o += `<path d="M${x - zx} ${y - zy} L${x + zx} ${y + zy} M${x + zx} ${y - zy} L${x - zx} ${y + zy}" stroke="${sel ? '#b07d00' : '#888'}" stroke-width="0.8"/>`;
    o += '</g>';
    obstacles.push({ box: [x - zx, y - zy, x + zx, y + zy], w: 2 });
    // มุมรอบเสา: ขวาบน ซ้ายบน ขวาล่าง ซ้ายล่าง
    const NE = { x: x + zx + 3, y: y - zy - 3, anchor: 'start' }, NW = { x: x - zx - 3, y: y - zy - 3, anchor: 'end' };
    const SE = { x: x + zx + 3, y: y + zy + 12, anchor: 'start' }, SW = { x: x - zx - 3, y: y + zy + 12, anchor: 'end' };
    const tag = `data-t="col" data-i="${i}" style="cursor:pointer"`;
    labels.push({ pri: 0, text: c.id, size: 11, weight: 700, fill: '#1d2733', tag, cands: [NE, NW, SE, SW], must: true });
    if (S.show.R && res) {
      const cr = res.columns.find(q => q.col === c);
      if (cr) labels.push({ pri: 2, text: `${fmt(cr.R)} กก.`, size: 11, weight: 400, fill: cr.R < 0 ? '#c00' : '#0a5', tag, cands: [SE, SW, NE, NW], must: true });
    }
  });
  // แรงที่ใส่เอง: ลูกศร = แรงจุด, แถบข้างคาน = แรงแผ่บางช่วง, สี่เหลี่ยม = แรงที่หัวเสา
  let uo = '';
  const UC = '#1a5fb4', tri = (x, y, up) => up ? `<path d="M${x - 6} ${y - 2} L${x + 6} ${y - 2} L${x} ${y - 13} Z" fill="${UC}" stroke="#fff"/>` : `<path d="M${x - 6} ${y - 13} L${x + 6} ${y - 13} L${x} ${y - 2} Z" fill="${UC}" stroke="#fff"/>`;
  beamGeo.forEach(g => (g.b.loads || []).forEach(q => {
    if (!q.v) return; const L = E.beamLen(g.b); if (q.a > L + 1e-3) return;
    const x0 = Math.min(g.b.x1, g.b.x2), y0 = Math.min(g.b.y1, g.b.y2), at = s => g.horiz ? W2S(x0 + s, y0) : W2S(x0, y0 + s);
    const lab = (x, y, text) => labels.push({ pri: 2, text, size: 10.5, weight: 700, fill: UC, tag: `data-t="beam" data-i="${g.i}" style="cursor:pointer"`, must: true,
      cands: [{ x: x + 9, y: y - 6, anchor: 'start' }, { x: x - 9, y: y - 6, anchor: 'end' }, { x, y: y - 18, anchor: 'middle' }, { x: x + 9, y: y + 14, anchor: 'start' }, { x: x - 9, y: y + 14, anchor: 'end' }] });
    if (q.type === 'P') { const [x, y] = at(q.a); uo += tri(x, y, q.v < 0); lab(x, y, `P=${fmt(q.v)}`); }
    else { const b2 = Math.min(q.b, L), [xa, ya] = at(q.a), [xb, yb] = at(b2);
      uo += g.horiz ? `<rect x="${xa}" y="${g.Y1 - 6}" width="${xb - xa}" height="5" fill="${UC}" fill-opacity=".6"/>` : `<rect x="${g.X1 - 6}" y="${ya}" width="5" height="${yb - ya}" fill="${UC}" fill-opacity=".6"/>`;
      lab((xa + xb) / 2, (ya + yb) / 2, `w=${fmt(q.v)}`); }
  }));
  m.columns.forEach((c, i) => { if (!c.P) return; const [x, y] = W2S(c.x, c.y); uo += tri(x, y, c.P < 0);
    labels.push({ pri: 2, text: `P เสา=${fmt(c.P)}`, size: 10.5, weight: 700, fill: UC, tag: `data-t="col" data-i="${i}" style="cursor:pointer"`, must: true,
      cands: [{ x: x + 14, y: y - 20, anchor: 'start' }, { x: x - 14, y: y - 20, anchor: 'end' }, { x: x + 14, y: y + 28, anchor: 'start' }, { x: x - 14, y: y + 28, anchor: 'end' }] }); });
  // แรงจากเสาดั้งรับอกไก่ลงคาน
  if (res && S.show.R) res.roofs.forEach(r => { if (r.frame && r.roof.load !== false) r.frame.posts.forEach(p => { const [x, y] = W2S(p.x, p.y);
    labels.push({ pri: 2, text: `ดั้ง P=${fmt(p.P)}`, size: 10.5, weight: 700, fill: p.on ? '#1f7a3a' : '#c00', tag: `data-t="roof" data-i="${m.roofs.indexOf(r.roof)}" style="cursor:pointer"`, must: true,
      cands: [{ x: x + 11, y: y - 9, anchor: 'start' }, { x: x - 11, y: y - 9, anchor: 'end' }, { x: x + 11, y: y + 26, anchor: 'start' }, { x: x - 11, y: y + 26, anchor: 'end' }, { x: x + 11, y: y - 22, anchor: 'start' }, { x: x - 11, y: y - 22, anchor: 'end' }] }); }); });
  const lp = placeLabels(labels, obstacles);
  o += `<g pointer-events="none">${uo}</g>` + lp.svg; S.hiddenF = lp.hiddenF;
  // แรงจุดจากเสาชั้นบนที่ไม่มีเสาชั้นนี้รองรับ (เสาตั้งบนคาน)
  if (res && res.ext) res.ext.forEach(e => {
    const px = sx(e.x), py = sy(e.y);
    o += `<g pointer-events="none"><path d="M${px - 7} ${py - 13} L${px + 7} ${py - 13} L${px} ${py - 2} Z" fill="#e67e22" stroke="#a04f0a"/>`
      + `<text x="${px + 9}" y="${py - 6}" font-size="11" font-weight="700" fill="#a04f0a" stroke="#fff" stroke-width="3" paint-order="stroke">P=${fmt(e.P)} (${esc(e.src.col.id)} ชั้นบน)</text></g>`;
  });
  // ร่างระหว่างวาด
  if (S.draft && S.mouse) {
    const [mx, my] = W2S(S.mouse[0], S.mouse[1]);
    if (S.draft.t === 'beam') { const [ax, ay] = W2S(S.draft.p[0], S.draft.p[1]); o += `<line x1="${ax}" y1="${ay}" x2="${mx}" y2="${my}" stroke="#1f6feb" stroke-width="3" stroke-dasharray="6 4"/>`; }
    if (S.draft.t === 'slab' || S.draft.t === 'roof') { const [ax, ay] = W2S(S.draft.p[0], S.draft.p[1]); o += `<rect x="${Math.min(ax, mx)}" y="${Math.min(ay, my)}" width="${Math.abs(mx - ax)}" height="${Math.abs(my - ay)}" fill="#1f6feb" fill-opacity=".12" stroke="#1f6feb" stroke-dasharray="6 4"/>`; }
  }
  // เสาดั้งรับอกไก่ (วาดทับเสาและคาน) สีแดง = ลอย ไม่มีคานรับ
  if (res) res.roofs.forEach(r => r.frame && r.frame.posts.forEach(p => { const [x, y] = W2S(p.x, p.y); o += `<rect x="${x - 5}" y="${y - 5}" width="10" height="10" fill="#fff" stroke="${r.roof.load === false ? '#999' : p.on ? '#2b9a4b' : '#e00'}" stroke-width="3" pointer-events="none"/>`; }));
  if (S.mark && !S.snap) o += markSvg();
  if (S.box) {   // กรอบเลือก: ลากไปขวา = ต้องอยู่ในกรอบทั้งชิ้น (เส้นทึบ), ลากไปซ้าย = แตะกรอบก็เลือก (เส้นประ)
    const b = S.box, win = b.x1 >= b.x0;
    o += `<rect x="${Math.min(b.x0, b.x1)}" y="${Math.min(b.y0, b.y1)}" width="${Math.abs(b.x1 - b.x0)}" height="${Math.abs(b.y1 - b.y0)}" fill="${win ? '#1f6feb' : '#2ca02c'}" fill-opacity=".08" stroke="${win ? '#1f6feb' : '#2ca02c'}" ${win ? '' : 'stroke-dasharray="6 4"'}/>`;
  }
  if (S.mouse && S.tool !== 'select') { const [mx, my] = W2S(S.mouse[0], S.mouse[1]); o += `<circle cx="${mx}" cy="${my}" r="5" fill="none" stroke="#e44"/>`; }
  svg.innerHTML = o;
  drawLegend();
  const sw = $('#slabWarn');
  if (sw) {
    const bad = res ? res.slabs.concat(res.roofs).filter(q => q.missing.length) : [], nmOf = a => a.map(q => (q.slab || q.roof).name).join(', '), bs = bad.filter(q => q.slab), br = bad.filter(q => q.roof);
    sw.hidden = !bad.length; sw.classList.toggle('lost', !!(res && res.lost > 0.5));
    sw.textContent = bad.length ? `⚠ ${[bs.length && 'พื้น ' + nmOf(bs), br.length && 'หลังคา ' + nmOf(br)].filter(Boolean).join(' และ ')}: ${[bad.some(q => q.missing.some(e => !e.post)) && 'ขอบไม่มีคาน', bad.some(q => q.missing.some(e => e.post)) && 'เสาดั้งลอย ต้องใส่คานขื่อรับ'].filter(Boolean).join(' และ')} (เส้นประในผัง)` + (res.lost > 0.5 ? ` น้ำหนัก${E.lostWhat(res)} ${fmt(res.lost)} กก. หายไป ผลคำนวณน้อยกว่าจริง` : '') : '';
  }
  const hm = $('#hintM'); if (hm) { hm.hidden = !S.hiddenF; hm.textContent = S.hiddenF ? `ซ่อนค่าแรง ${S.hiddenF} คานเพราะที่ไม่พอ (ซูมเข้าเพื่อดู)` : ''; }
}
/* ---------- พาไปดูจุดที่เตือน ----------
 * S.mark = { items: [ชิ้นงาน], at: [x, y], edge: { o, c, a, b } } วงสีแดงในผัง หายเมื่อคลิกผังหรือแก้แบบ */
function markBoxes(k) {
  const out = (k.items || []).filter(Boolean).map(q => q.x != null ? [q.x, q.y, q.x, q.y] : [Math.min(q.x1, q.x2), Math.min(q.y1, q.y2), Math.max(q.x1, q.x2), Math.max(q.y1, q.y2)]);
  if (k.at) out.push([k.at[0], k.at[1], k.at[0], k.at[1]]);
  return out;
}
function markSvg() {
  const k = S.mark, pad = 0.12 * S.view.s + 6; let o = '';
  const rect = ([a, b, c, d]) => { const [x, y] = W2S(a, b), [X, Y] = W2S(c, d); return `<rect x="${x - pad}" y="${y - pad}" width="${X - x + 2 * pad}" height="${Y - y + 2 * pad}" rx="7" fill="none" stroke="#e03131" stroke-width="2.5" stroke-dasharray="8 4"/>`; };
  markBoxes({ items: k.items }).forEach(b => { o += rect(b); });
  if (k.at) { const [x, y] = W2S(...k.at); o += `<circle cx="${x}" cy="${y}" r="20" fill="#e03131" fill-opacity=".14" stroke="#e03131" stroke-width="3"/>`; }
  if (k.edge) { const e = k.edge, [x, y] = e.o === 'H' ? W2S(e.a, e.c) : W2S(e.c, e.a), [X, Y] = e.o === 'H' ? W2S(e.b, e.c) : W2S(e.c, e.b); o += `<line x1="${x}" y1="${y}" x2="${X}" y2="${Y}" stroke="#e03131" stroke-width="9" stroke-opacity=".5" stroke-linecap="round"/>`; }
  return `<g pointer-events="none">${o}</g>`;
}
function goMark(ref) {
  if (!ref) return; close3d();
  if (ref.lv != null && ref.lv !== S.lv) { S.lv = ref.lv; S.draft = null; persist(); }
  S.tool = 'select'; S.draft = null;
  setSel(Object.keys(ARR).flatMap(t => (ref.items || []).map(o => ({ t, i: S.model[ARR[t]].indexOf(o) })).filter(x => x.i >= 0)));
  S.mark = ref; const b = markBoxes(ref);
  if (b.length) {   // อยู่นอกจอ หรือเล็กจนมองไม่เห็น: เลื่อน/ซูมไปหา
    const svg = $('#svg'), w = svg.clientWidth, h = svg.clientHeight, x0 = Math.min(...b.map(q => q[0])), y0 = Math.min(...b.map(q => q[1])), x1 = Math.max(...b.map(q => q[2])), y1 = Math.max(...b.map(q => q[3]));
    const [px, py] = W2S(x0, y0), [qx, qy] = W2S(x1, y1);
    if (px < 30 || py < 30 || qx > w - 30 || qy > h - 60 || S.view.s < 20) { const s = Math.max(20, Math.min(90, S.view.s < 20 ? 90 : S.view.s, (w - 120) / Math.max(x1 - x0, 0.1), (h - 160) / Math.max(y1 - y0, 0.1))); S.view = { s, ox: w / 2 - (x0 + x1) / 2 * s, oy: h / 2 - (y0 + y1) / 2 * s }; }
  }
  update();
}
/* ---------- จัดวางป้ายกันซ้อน ----------
 * แต่ละป้ายมีตำแหน่งให้เลือกหลายตำแหน่ง (cands) เรียงตามที่อยากได้
 * วางตามลำดับความสำคัญ (pri น้อย = สำคัญ): ชื่อเสา > ชื่อคาน > แรงเสา > ค่า M
 * เลือกตำแหน่งแรกที่ไม่ทับป้ายที่วางแล้วและสิ่งกีดขวาง (เสา, คานอื่น, ชื่อพื้น)
 * ไม่มีที่ว่าง: ป้ายสำคัญ (must) วางตำแหน่งที่ทับน้อยที่สุด, ค่า M ซ่อนไว้ (ซูมเข้าจะเห็น) */
let _mctx = null;
function textW(t, size, weight) {
  if (!_mctx) _mctx = document.createElement('canvas').getContext('2d');
  _mctx.font = `${weight} ${size}px Tahoma, "Noto Sans Thai", sans-serif`;
  return _mctx.measureText(t).width;
}
function placeLabels(labels, obstacles) {
  const placed = [];
  const ov = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  let svg = '', hiddenF = 0;
  labels.map((l, k) => Object.assign(l, { k })).sort((a, b) => a.pri - b.pri || a.k - b.k).forEach(l => {
    const w = textW(l.text, l.size, l.weight) + 2, pad = 1;
    let best = null, bestScore = Infinity;
    for (const c of (typeof l.cands === 'function' ? l.cands() : l.cands)) {
      const x0 = c.anchor === 'middle' ? c.x - w / 2 : c.anchor === 'end' ? c.x - w : c.x;
      const box = [x0 - pad, c.y - l.size * 0.92 - pad, x0 + w + pad, c.y + l.size * 0.25 + pad];
      let score = 0;
      placed.forEach(p => { score += ov(box, p) * 3; });
      obstacles.forEach(o => { if (o.owner !== l.owner || l.owner == null) score += ov(box, o.box) * o.w; });
      if (score < bestScore - 1e-6) { bestScore = score; best = { c, box }; }
      if (score < 0.5) break;   // ว่างพอ ใช้ตำแหน่งนี้เลย
    }
    if (bestScore >= 0.5 && !l.must) { if (l.kind === 'F') hiddenF++; return; }
    placed.push(best.box); l.at = best.c;
    svg += `<g ${l.tag}><text x="${best.c.x}" y="${best.c.y}" text-anchor="${best.c.anchor}" font-size="${l.size}" font-weight="${l.weight}" fill="${l.fill}" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(l.text)}</text></g>`;
  });
  return { svg, hiddenF };
}
function drawLegend() {   // คำอธิบายสีคาน มุมบนขวาของผัง
  const el = $('#legend'); if (!el) return;
  const items = new Map();
  S.model.beams.forEach(b => { const k = S.colorBy === 'size' ? sizeKey(b) : (b.group || '-'); if (!items.has(k)) items.set(k, beamColor(b)); });
  if (!items.size) { el.hidden = true; return; }
  el.hidden = false;
  const keys = [...items.keys()].sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));
  el.innerHTML = `<b>${S.colorBy === 'size' ? 'ขนาดคาน b×h (ซม.)' : 'กลุ่มคาน'}</b>` +
    keys.map(k => `<div><span style="background:${tint(items.get(k))};border-color:${items.get(k)}"></span>${esc(k)}</div>`).join('');
}

/* ---------- แผงด้านขวา ---------- */
/* อ่านตัวเลขจากช่องกรอก: ไม่ถูกต้อง -> แจ้งเตือน คืนค่าเดิมในช่อง และคืน null (old ไม่ได้ใช้แล้ว เก็บไว้อ่านง่าย)
 * opt.pos = ต้องมากกว่า 0, opt.min0 = ห้ามติดลบ, opt.blank = ยอมให้ว่าง (คืน undefined) */
function readNum(inp, old, opt = {}) {
  const t = inp.value.trim();
  if (t === '' && opt.blank) return undefined;
  const v = +t; let msg = null;
  if (t === '' || !Number.isFinite(v)) msg = 'กรุณากรอกตัวเลข';
  else if (opt.pos && v <= 0) msg = 'ค่านี้ต้องมากกว่า 0';
  else if (opt.min0 && v < 0) msg = 'ค่านี้ต้องไม่ติดลบ';
  else if (opt.least != null && v < opt.least) msg = `ค่านี้ต้องไม่น้อยกว่า ${opt.least}`;
  else if (opt.max != null && v > opt.max) msg = `ค่านี้ต้องไม่เกิน ${opt.max}`;
  if (msg) { alert(msg); inp.value = inp.defaultValue; return null; }   // คืนค่าที่แสดงอยู่ก่อนแก้
  return v;
}
/* รับข้อมูลโครงการจากภายนอก (ไฟล์/ตัวอย่าง) ผ่านตัวตรวจ แล้วแจ้งรายการที่ถูกแก้ */
function loadModel(raw, label) {
  const { building, notes } = E.normalizeBuilding(raw);
  snapshot(); S.bld = building; S.lv = 0; S.sel = null; commit(); fit();
  if (notes.length) alert(`${label}: ปรับข้อมูลบางส่วนให้ใช้ได้\n- ` + notes.slice(0, 15).join('\n- ') + (notes.length > 15 ? `\n(และอีก ${notes.length - 15} รายการ)` : ''));
}
function field(label, id, val, type = 'number', step = '0.01') {
  return `<label>${label}</label><input id="${id}" type="${type}" ${type === 'number' ? `step="${step}"` : ''} value="${esc(val ?? '')}">`;
}
/* ---------- แท็บชั้น ---------- */
function renderLevels() {
  const el = $('#levels'); if (!el) return; const L = S.bld.levels;
  el.innerHTML = L.map((l, i) => `<button class="lvt ${i === S.lv ? 'on' : ''}" data-lv="${i}" title="ดับเบิลคลิกเพื่อเปลี่ยนชื่อ${l.height ? ' · สูง ' + l.height + ' ม.' : ''}">${esc(l.name)}</button>`).join('')
    + `<button id="lvAdd" title="เพิ่มชั้นใหม่ไว้บนสุด โดยคัดลอกเฉพาะเสาจากชั้นบนสุด">+ ชั้นใหม่</button><button id="lvCopy" title="คัดลอกเสา คาน พื้น และน้ำหนักบรรทุกของชั้นนี้ ไปเป็นชั้นใหม่บนสุด">⧉ คัดลอกชั้นนี้</button>`;
  el.querySelectorAll('[data-lv]').forEach(b => { b.onclick = () => switchLevel(+b.dataset.lv); b.ondblclick = () => renameLevel(+b.dataset.lv); });
  $('#lvAdd').onclick = () => addLevel(false); $('#lvCopy').onclick = () => addLevel(true);
}
function switchLevel(i) { if (i === S.lv || !S.bld.levels[i]) return; S.lv = i; S.mark = null; S.sel = null; S.draft = null; persist(); update(); }
function renameLevel(i) {
  const l = S.bld.levels[i], t = prompt('ชื่อชั้น', l.name); if (t == null || !t.trim() || t.trim() === l.name) return;
  snapshot(); l.name = t.trim(); commit();
}
function addLevel(copyAll) {
  const L = S.bld.levels, src = copyAll ? curLv() : L[L.length - 1];
  const t = prompt(copyAll ? `ชื่อชั้นใหม่ (คัดลอกจาก "${src.name}")` : 'ชื่อชั้นใหม่ (คัดลอกเฉพาะเสาจากชั้นบนสุด)', 'ชั้น ' + (L.length + 1)); if (t == null) return;
  const c = JSON.parse(JSON.stringify(src));
  snapshot();
  L.push({ name: t.trim() || 'ชั้น ' + (L.length + 1), height: c.height, loads: c.loads, beams: copyAll ? c.beams : [], columns: copyAll ? c.columns : c.columns.map(({ P, Pnote, ...o }) => o), slabs: copyAll ? c.slabs : [], roofs: copyAll ? c.roofs : [] });
  S.lv = L.length - 1; S.sel = null; S.draft = null; commit();
}
function renderGeneral() {
  const m = S.model, L = m.loads;
  let h = `<p class="note"><button id="g_openProj">ข้อมูลโครงการ และเกณฑ์การออกแบบ…</button> (ชื่อโครงการ เจ้าของ วิศวกร วันที่ fc' เหล็ก มาตรฐาน Loading Condition สำหรับรายการคำนวณ)</p>`;
  const LV = curLv(), nL = S.bld.levels.length;
  h += `<h3>ชั้นนี้: ${esc(LV.name)} <small>(ชั้นที่ ${S.lv + 1} จาก ${nL} นับจากล่าง)</small></h3><div class="f">
    ${field('ชื่อชั้น', 'V_name', LV.name, 'text')}${field('ความสูงชั้น (ม.) ไม่บังคับ', 'V_height', LV.height ?? '', 'number', 0.05)}</div>
    <p class="note">ความสูงชั้น = จากชั้นนี้ลงไปถึงชั้นล่างถัดไป (ชั้นล่างสุดวัดถึงฐานราก) ใช้คิดน้ำหนักตัวเสา = ขนาดเสาชั้นนี้ × ความสูง × คอนกรีต ; เว้นว่าง = ไม่คิด</p>
    <div class="btnrow"><button id="V_up" ${S.lv >= nL - 1 ? 'disabled' : ''}>เลื่อนขึ้น ▲</button><button id="V_down" ${S.lv <= 0 ? 'disabled' : ''}>เลื่อนลง ▼</button><button id="V_del" ${nL <= 1 ? 'disabled' : ''}>ลบชั้นนี้</button></div>`;
  h += `<h3>น้ำหนักบรรทุกของชั้นนี้ (ค่าใช้งาน WSD ไม่คูณ load factor)</h3><div class="f">
    ${field('ความหนาพื้น (ซม.)', 'L_slabT', +(L.slabT * 100).toFixed(2), 'number', 0.5)}${field('วัสดุปูผิว+ฝ้า (กก./ตร.ม.)', 'L_finish', L.finish, 'number', 1)}
    <label>DL พื้น</label><div class="calc">${fmt(L.slabT, 3)} × ${fmt(L.concrete)} + ${fmt(L.finish)} = <b>${fmt(L.slabT * L.concrete + L.finish)}</b> กก./ตร.ม.</div>
    ${field('LL พื้น (กก./ตร.ม.)', 'L_LL', L.LL, 'number', 1)}
    ${field('น้ำหนักผนัง (กก./ตร.ม.)', 'L_wallWeight', L.wallWeight, 'number', 1)}${field('ความสูงผนัง (ม.)', 'L_wallHeight', L.wallHeight, 'number', 0.1)}
    ${field('คอนกรีต (กก./ลบ.ม.)', 'L_concrete', L.concrete, 'number', 10)}</div>
    <p class="note">ความหนาพื้นนี้เป็นค่าตั้งต้นของพื้นทุกแผ่น พื้นที่หนาต่างไปกำหนดเป็นรายแผ่นในแท็บ “รายการที่เลือก” (ในผังแสดงความหนาข้างชื่อพื้น สีแดง = ไม่เท่าค่าตั้งต้น)<br>ทุกคานมีผนังตามความสูงนี้ (ปิดเป็นรายคานได้ในแท็บ “รายการที่เลือก”) น้ำหนักตัวคานคิดจาก b×h×หน่วยน้ำหนักคอนกรีต</p>`;
  h += `<h3>แนวกริด</h3><div class="note">แนวตั้ง (เลขบนสุด) ระยะ x จากแนวแรก</div>`;
  m.grid.x.forEach((g, i) => { h += `<div class="gridrow"><input data-gx="${i}" data-k="n" type="text" value="${esc(g.n)}"><input data-gx="${i}" data-k="v" type="number" step="0.01" value="${g.v}"><button data-gxdel="${i}">×</button></div>`; });
  h += `<button id="addGx">+ แนวกริดเลข</button><div class="note" style="margin-top:8px">แนวนอน (ตัวอักษรด้านข้าง) ระยะ y</div>`;
  m.grid.y.forEach((g, i) => { h += `<div class="gridrow"><input data-gy="${i}" data-k="n" type="text" value="${esc(g.n)}"><input data-gy="${i}" data-k="v" type="number" step="0.01" value="${g.v}"><button data-gydel="${i}">×</button></div>`; });
  h += `<button id="addGy">+ แนวกริดตัวอักษร</button>
    <p class="note">แนวกริดใช้เป็นเส้นอ้างอิงและจุด snap เท่านั้น ตำแหน่งคาน/เสาใช้พิกัดจริง (ม.) ของตัวเอง</p>`;
  $('#tab-general').innerHTML = h;
  const num = (id, key) => { const e = $('#' + id); e.onchange = () => { const v = readNum(e, S.model.loads[key], { min0: true }); if (v == null) return; snapshot(); S.model.loads[key] = v; commit(); }; };
  ['finish', 'LL', 'wallWeight', 'wallHeight', 'concrete'].forEach(k => num('L_' + k, k));
  $('#L_slabT').onchange = e => { const v = readNum(e.target, null, { pos: true }); if (v == null) return; snapshot(); S.model.loads.slabT = v / 100; commit(); };
  $('#g_openProj').onclick = openProject;
  $('#V_name').onchange = e => { const t = e.target.value.trim(); if (!t) { e.target.value = curLv().name; return; } snapshot(); curLv().name = t; commit(); };
  $('#V_height').onchange = e => { const v = readNum(e.target, null, { pos: true, blank: true }); if (v === null) return; snapshot(); curLv().height = v === undefined ? null : v; commit(); };
  const mv = d => { const L = S.bld.levels, j = S.lv + d; if (j < 0 || j >= L.length) return; snapshot(); [L[S.lv], L[j]] = [L[j], L[S.lv]]; S.lv = j; commit(); };
  $('#V_up').onclick = () => mv(1); $('#V_down').onclick = () => mv(-1);
  $('#V_del').onclick = () => { if (S.bld.levels.length <= 1 || !confirm(`ลบ "${curLv().name}" ทั้งชั้น? (ย้อนกลับได้)`)) return; snapshot(); S.bld.levels.splice(S.lv, 1); S.lv = Math.max(0, S.lv - 1); S.sel = null; commit(); };
  document.querySelectorAll('[data-gx],[data-gy]').forEach(inp => {
    inp.onchange = () => {
      const isX = inp.dataset.gx != null, i = +(isX ? inp.dataset.gx : inp.dataset.gy), arr = isX ? S.model.grid.x : S.model.grid.y;
      let v = inp.value;
      if (inp.dataset.k === 'v') { v = readNum(inp, arr[i].v); if (v == null) return; }
      snapshot(); arr[i][inp.dataset.k] = v; commit();
    };
  });
  document.querySelectorAll('[data-gxdel]').forEach(b => b.onclick = () => { snapshot(); S.model.grid.x.splice(+b.dataset.gxdel, 1); commit(); });
  document.querySelectorAll('[data-gydel]').forEach(b => b.onclick = () => { snapshot(); S.model.grid.y.splice(+b.dataset.gydel, 1); commit(); });
  $('#addGx').onclick = () => { snapshot(); const a = S.model.grid.x; a.push({ n: String(a.length + 1), v: a.length ? r2(a[a.length - 1].v + 3) : 0 }); commit(); };
  $('#addGy').onclick = () => { snapshot(); const a = S.model.grid.y; a.push({ n: String.fromCharCode(65 + a.length % 26), v: a.length ? r2(a[a.length - 1].v + 3) : 0 }); commit(); };
}
function renderProject() {
  const pg = $('#projPage'); if (!pg || pg.hidden) return;
  if (S.ppKeep) { S.ppKeep = false; return; }   // แก้ช่องข้อความ: ไม่วาดใหม่ เพื่อให้กด Tab ไปช่องถัดไปได้
  const m = S.model, L = m.loads;
  const META = [['name', 'ชื่อโครงการ'], ['owner', 'ชื่อเจ้าของ'], ['location', 'สถานที่ก่อสร้าง'], ['engineer', 'วิศวกรโยธา'], ['license', 'เลขทะเบียน กว.']];
  let a = `<h3>ข้อมูลโครงการ</h3><p class="note">แสดงที่หน้าปก หัวกระดาษ และช่องลงชื่อวิศวกรผู้ออกแบบท้ายทุกหน้าของรายการคำนวณ</p><div class="f">${META.map(([k, t]) => `<label>${t}</label><input id="g_${k}" type="text" value="${esc(m.meta[k] || '')}"${k === 'license' ? ' placeholder="เช่น ภย.12345 (ไม่บังคับ)"' : ''}>`).join('')}<label>วันที่เอกสาร</label><span><input id="g_date" type="date" value="${esc(m.meta.date || '')}"> <button id="g_dateToday" title="ใช้วันที่ของวันที่เปิดเอกสาร">ใช้วันปัจจุบัน</button></span></div><p class="note">ว่าง = ใช้วันที่ที่เปิดรายการคำนวณ</p>`;
  const D = m.design, dp = E.designParams(D);
  a += `<h3>วัสดุและหน่วยแรงใช้งาน</h3><div class="f">
    ${field("fc' คอนกรีต 28 วัน ทรงกระบอก (ksc)", 'D_fc', D.fc, 'number', 1)}
    <label>เหล็กเสริม</label><div>${Object.keys(E.STEEL_FY).map(g => `<label class="chk"><input type="checkbox" data-bar="${g}"${D.bars.includes(g) ? ' checked' : ''}> ${g}</label>`).join(' ')}</div>
    <label>หน่วยแรงใช้งาน</label><div class="calc">fc = ${fmt(dp.fc, 2)} , vc = ${fmt(dp.vc, 2)} ksc , n = ${fmt(dp.n, 2)}</div>
</div>
    <table class="ppt"><tr><th>เหล็ก</th><th>fy</th><th>fs = 0.5fy</th><th>k</th><th>j</th><th>R</th></tr>${dp.steel.map(s => `<tr><td>${s.grade}</td><td>${fmt(s.fy)}</td><td>${fmt(s.fs)}</td><td>${fmt(s.k, 3)}</td><td>${fmt(s.j, 3)}</td><td>${fmt(s.R, 3)}</td></tr>`).join('')}</table>`;
  let b = `<h3>มาตรฐานอ้างอิงในการออกแบบ <small>(บรรทัดละ 1 รายการ)</small></h3><textarea id="D_codes" rows="9">${esc(D.codes)}</textarea>
    <p class="note">ใช้แสดงในหน้าปกและหน้า Design Criteria ของรายการคำนวณ ไม่มีผลต่อการคำนวณแรง</p>
    <h3>Loading Condition (ติ๊กรายการที่จะแสดงในหน้า Design Criteria)</h3>
    <div class="ppbox"><h4>Dead Load : เลือก ${D.dl.length} / ${E.DL_LIB.length} รายการ</h4><div class="libl">${E.DL_LIB.map(x => `<label class="chk"><input type="checkbox" data-dl="${x.k}"${D.dl.includes(x.k) ? ' checked' : ''}> ${esc(x.name)} <small>${fmt(x.k === 'rc' ? L.concrete : x.v)} ${x.u}</small></label>`).join('')}</div>
      <label class="note">เพิ่มเอง (บรรทัดละรายการ: ชื่อ = ค่า หน่วย ; ไม่ใส่หน่วย = kg./m.²)</label><textarea id="D_dlExtra" rows="3" placeholder="เช่น กระเบื้องปูพื้น = 50">${esc(D.dlExtra)}</textarea></div>
    <div class="ppbox"><h4>Live Load : เลือก ${D.ll.length} / ${E.LL_LIB.length} รายการ</h4><div class="libl">${E.LL_LIB.map(x => `<label class="chk"><input type="checkbox" data-ll="${x.k}"${D.ll.includes(x.k) ? ' checked' : ''}> ${esc(x.name)} <small>${fmt(x.v)}</small></label>`).join('')}</div>
      <label class="note">เพิ่มเอง (บรรทัดละรายการ: ชื่อ = ค่า หน่วย)</label><textarea id="D_llExtra" rows="3" placeholder="เช่น ดาดฟ้า = 200">${esc(D.llExtra)}</textarea></div>
    <label class="chk" style="white-space:normal"><input type="checkbox" id="D_showUsed"${D.showUsed ? ' checked' : ''}> แสดงตาราง "น้ำหนักบรรทุกที่ใช้คำนวณในโครงการนี้" (ค่าจริงจากโมเดล)</label>`;
  $('#ppLeft').innerHTML = a; $('#ppRight').innerHTML = b;
  $('#D_fc').onchange = e => { const v = readNum(e.target, S.model.design.fc, { pos: true }); if (v == null) return; snapshot(); S.model.design.fc = v; commit(); };
  $('#D_codes').onchange = e => { snapshot(); S.ppKeep = true; S.model.design.codes = e.target.value; commit(); };
  ['dl', 'll'].forEach(t => document.querySelectorAll(`[data-${t}]`).forEach(c => c.onchange = () => {
    snapshot(); S.model.design[t] = [...document.querySelectorAll(`[data-${t}]`)].filter(x => x.checked).map(x => x.dataset[t]); commit(); }));
  ['dlExtra', 'llExtra'].forEach(k => { $('#D_' + k).onchange = e => { snapshot(); S.ppKeep = true; S.model.design[k] = e.target.value; commit(); }; });
  $('#D_showUsed').onchange = e => { snapshot(); S.model.design.showUsed = e.target.checked; commit(); };
  document.querySelectorAll('[data-bar]').forEach(c => c.onchange = () => {
    const bars = Object.keys(E.STEEL_FY).filter(g => document.querySelector(`[data-bar="${g}"]`).checked);
    if (!bars.length) { alert('เลือกเหล็กเสริมอย่างน้อย 1 ชนิด'); c.checked = true; return; }
    snapshot(); S.model.design.bars = bars; commit(); });
  $('#g_date').onchange = e => { snapshot(); S.ppKeep = true; S.model.meta.date = e.target.value || ''; commit(); };
  $('#g_dateToday').onclick = () => { if (!S.model.meta.date) return; snapshot(); S.model.meta.date = ''; commit(); };
  ['name', 'owner', 'location', 'engineer', 'license'].forEach(k => { $('#g_' + k).onchange = e => { snapshot(); S.ppKeep = true; S.model.meta[k] = e.target.value.trim(); commit(); }; });
}
function openProject() { $('#projPage').hidden = false; renderProject(); }
function closeProject() { $('#projPage').hidden = true; }

function bindId(id, obj, arr, key, label) {   // แก้รหัส: ห้ามว่าง ห้ามซ้ำ
  const inp = $('#' + id);
  inp.onchange = () => {
    const v = inp.value.trim();
    if (!v) { alert(`รหัส${label}ห้ามว่าง`); inp.value = obj[key]; return; }
    if (idTaken(arr, key, v, obj)) { alert(`รหัส${label} "${v}" มีอยู่แล้ว กรุณาใช้รหัสอื่น`); inp.value = obj[key]; return; }
    snapshot(); obj[key] = v; commit();
  };
}
function renderMulti(el) {
  const m = S.model, items = selItems();
  const by = { beam: [], col: [], slab: [], roof: [] }; items.forEach(x => { const o = m[ARR[x.t]][x.i]; if (o) by[x.t].push(o); });
  const cnt = Object.keys(by).filter(t => by[t].length).map(t => `${TNAME[t]} ${by[t].length}`).join(', ');
  // ช่องกรอกของหลายชิ้น: ค่าเท่ากันทุกชิ้นแสดงค่า ไม่เท่ากันเว้นว่าง (หลายค่า) ; แก้แล้วใช้กับทุกชิ้นของชนิดนั้น
  const same = (arr, f) => { const v = arr.map(f); return v.every(x => x === v[0]) ? v[0] : undefined; };
  const mf = (label, id, v, type = 'number', step = '0.01') => `<label>${label}</label><input id="${id}" type="${type}" ${type === 'number' ? `step="${step}"` : ''} value="${esc(v ?? '')}" placeholder="${v === undefined ? 'หลายค่า' : ''}">`;
  let h = `<h3>เลือก ${items.length} รายการ</h3><p class="note">${cnt} · Shift+คลิก เพื่อเพิ่ม/เอาออก · แก้ค่าด้านล่างจะใช้กับทุกรายการที่เลือกของชนิดนั้น</p>
    <div class="btnrow">${['beam', 'col', 'slab', 'roof'].filter(t => by[t].length && by[t].length < items.length).map(t => `<button data-only="${t}">เหลือเฉพาะ${TNAME[t]}</button>`).join('')}</div>`;
  if (by.beam.length) {
    const wall = same(by.beam, b => b.wall !== false);
    h += `<h3>คาน ${by.beam.length} ตัว</h3><div class="f">
      ${mf('กลุ่ม (ขนาดเหล็กเสริม)', 'm_group', same(by.beam, b => b.group), 'text')}
      <label>ชนิดคาน</label><select id="m_mat">${(v => `<option value="">${v === undefined ? '(หลายค่า) ไม่เปลี่ยน' : 'ไม่เปลี่ยน'}</option><option value="rc" ${v === 'rc' ? 'selected' : ''}>คสล.</option><option value="steel" ${v === 'steel' ? 'selected' : ''}>เหล็กรูปพรรณ</option>`)(same(by.beam, b => b.mat || 'rc'))}</select>
      ${by.beam.every(b => b.mat === 'steel') ? `<label>หน้าตัด</label><select id="m_sec"><option value="">ไม่เปลี่ยน</option>${secOpts(same(by.beam, b => b.sec))}</select>${mf('Fy (ksc)', 'm_fy', same(by.beam, b => b.fy ?? E.STL.FY0), 'number', 50)}
      <label>ต่อเนื่องกับช่วงข้างเคียง</label><select id="m_cont">${(v => `<option value="">ไม่เปลี่ยน</option><option value="0" ${v === false ? 'selected' : ''}>ไม่ (ช่วงเดียว)</option><option value="1" ${v === true ? 'selected' : ''}>ต่อเนื่อง</option>`)(same(by.beam, b => !!b.cont))}</select>`
      : by.beam.some(b => b.mat === 'steel') ? '' : mf('กว้าง b (ม.)', 'm_b', same(by.beam, b => b.b ?? DEF_B)) + mf('ลึก h (ม.)', 'm_h', same(by.beam, b => b.h ?? DEF_H))}
      ${mf('น้ำหนักเพิ่ม (กก./ม.)', 'm_extra', same(by.beam, b => b.extraUDL ?? 0), 'number', 1)}
      <label>มีผนังบนคาน</label><select id="m_wall"><option value="">${wall === undefined ? '(หลายค่า) ไม่เปลี่ยน' : 'ไม่เปลี่ยน'}</option><option value="1" ${wall === true ? 'selected' : ''}>มีผนัง</option><option value="0" ${wall === false ? 'selected' : ''}>ไม่มีผนัง</option></select></div>
      <p class="note">คาน: ${by.beam.map(b => esc(b.id)).join(', ')}</p><button id="m_splitX" title="แบ่งคานที่เลือกที่เสาและคานตั้งฉาก">แบ่งคานที่จุดตัด</button>`;
  }
  if (by.col.length) {
    h += `<h3>เสา ${by.col.length} ต้น</h3><div class="f">
      ${mf('ขนาดด้าน x (ม.)', 'm_cx', same(by.col, c => c.cx ?? DEF_COL))}${mf('ขนาดด้าน y (ม.)', 'm_cy', same(by.col, c => c.cy ?? DEF_COL))}${mf('แรงใส่เองลงหัวเสา P (กก./ต้น)', 'm_P', same(by.col, c => c.P ?? 0), 'number', 1)}</div>
      <p class="note">เสา: ${by.col.map(c => esc(c.id)).join(', ')}</p>`;
  }
  if (by.roof.length) h += `<h3>หลังคา ${by.roof.length} ผืน</h3><div class="f">
      ${mf('ความลาดเอียง (องศา)', 'm_rslope', same(by.roof, q => q.slope), 'number', 1)}${mf('ชายคายื่น (ม.)', 'm_roh', same(by.roof, q => q.oh), 'number', 0.05)}
      ${mf('วัสดุมุง (กก./ตร.ม.)', 'm_rcover', same(by.roof, q => q.cover), 'number', 1)}${mf('โครงหลังคา+ฝ้า (กก./ตร.ม.)', 'm_rframe', same(by.roof, q => q.frame), 'number', 1)}${mf('LL (กก./ตร.ม.)', 'm_rLL', same(by.roof, q => q.LL), 'number', 1)}</div>`;
  if (by.slab.length) {
    const ty = same(by.slab, s => s.type === 'precast' ? 'precast' : 'cast'), tv = same(by.slab, s => s.t ?? null);   // null = ใช้ค่าทั่วไปทุกแผ่น, undefined = หลายค่า
    h += `<h3>พื้น ${by.slab.length} แผ่น</h3><div class="f">
      <label>ชนิดพื้น</label><select id="m_type"><option value="">${ty === undefined ? '(หลายค่า) ไม่เปลี่ยน' : 'ไม่เปลี่ยน'}</option><option value="precast" ${ty === 'precast' ? 'selected' : ''}>แผ่นพื้นสำเร็จรูป</option><option value="cast" ${ty === 'cast' ? 'selected' : ''}>หล่อในที่</option></select>
      ${mf(`ความหนา (ซม.) ว่าง=${+(m.loads.slabT * 100).toFixed(2)}`, 'm_t', tv === undefined ? undefined : tv == null ? '' : +(tv * 100).toFixed(2), 'number', 0.5)}
      ${mf('วัสดุปูผิว+ฝ้า (กก./ตร.ม.) ว่าง=ค่าทั่วไป', 'm_finish', same(by.slab, s => s.finish ?? ''), 'number', 1)}
      ${mf('LL (กก./ตร.ม.) ว่าง=ค่าทั่วไป', 'm_LL', same(by.slab, s => s.LL ?? ''), 'number', 1)}</div>
      <p class="note">พื้น: ${by.slab.map(s => esc(s.name)).join(', ')}</p>`;
  }
  h += `<div style="margin-top:10px"><button id="m_del">ลบทั้ง ${items.length} รายการ</button></div>`;
  el.innerHTML = h;
  el.querySelectorAll('[data-only]').forEach(b => b.onclick = () => { setSel(items.filter(x => x.t === b.dataset.only)); update(); });
  const apply = (arr, f) => { snapshot(); arr.forEach(f); commit(); };
  const numIn = (id, arr, key, opt, scale = 1) => { const e = $('#' + id); if (!e) return; e.onchange = () => {
    const v = readNum(e, null, opt); if (v === null) return;
    apply(arr, o => { if (v === undefined) delete o[key]; else o[key] = v / scale; }); }; };
  if (by.beam.length) {
    $('#m_group').onchange = e => { const v = e.target.value.trim(); if (!v) { e.target.value = e.target.defaultValue; return; } apply(by.beam, b => { b.group = v; }); };
    numIn('m_b', by.beam, 'b', { pos: true }); numIn('m_h', by.beam, 'h', { pos: true }); numIn('m_extra', by.beam, 'extraUDL', {});
    $('#m_mat').onchange = e => { if (e.target.value) apply(by.beam, b => toMat(b, e.target.value === 'steel')); };
    if ($('#m_sec')) { $('#m_sec').onchange = e => { if (e.target.value) apply(by.beam, b => { b.sec = e.target.value; }); }; $('#m_cont').onchange = e => { if (e.target.value) apply(by.beam, b => { b.cont = e.target.value === '1'; }); }; numIn('m_fy', by.beam, 'fy', { pos: true }); }
    $('#m_wall').onchange = e => { if (!e.target.value) return; apply(by.beam, b => { b.wall = e.target.value === '1'; }); };
  }
  if (by.col.length) { numIn('m_cx', by.col, 'cx', { pos: true }); numIn('m_cy', by.col, 'cy', { pos: true }); numIn('m_P', by.col, 'P', {}); }
  if (by.roof.length) ['slope', 'oh', 'cover', 'frame', 'LL'].forEach(k => numIn('m_r' + k, by.roof, k, { min0: true, max: k === 'slope' ? 75 : undefined }));
  if (by.slab.length) {
    $('#m_type').onchange = e => { if (!e.target.value) return; apply(by.slab, s => { s.type = e.target.value; if (s.type === 'precast' && !s.dir) s.dir = 'X'; }); };
    numIn('m_t', by.slab, 't', { pos: true, blank: true }, 100); numIn('m_finish', by.slab, 'finish', { min0: true, blank: true }); numIn('m_LL', by.slab, 'LL', { min0: true, blank: true });
  }
  $('#m_del').onclick = delSel; copyUI(el);
  if ($('#m_splitX')) $('#m_splitX').onclick = () => {
    const keepOther = items.filter(x => x.t !== 'beam');
    const r = splitExisting(items.filter(x => x.t === 'beam').map(x => x.i));
    if (!r) { flash('คานที่เลือกไม่มีเสา/คานขวางอยู่ระหว่างปลาย'); return; }
    // index เสา/พื้นไม่เปลี่ยน ; คาน: ใช้ index ใหม่ทั้งหมด (คานที่ไม่ถูกแบ่งก็รวมอยู่ใน r)
    setSel(keepOther.concat(r.map(i => ({ t: 'beam', i })))); commit();
  };
}
/* แรงที่ใส่เองบนคาน: ตารางแก้ไขได้ในแท็บรายการที่เลือก */
function loadsHtml(b) {
  const horiz = Math.abs(b.y1 - b.y2) < 1e-6, from = horiz ? 'ปลายซ้าย' : 'ปลายบน', L = E.beamLen(b);
  const inp = (i, k, v, t = 'number', step = '0.05') => `<input data-ld="${i}" data-k="${k}" type="${t}" ${t === 'number' ? `step="${step}"` : ''} value="${esc(v ?? '')}">`;
  let h = `<h3>แรงที่ใส่เองบนคานนี้</h3>`;
  if ((b.loads || []).length) h += `<table class="lds"><tr><th class="l">ชนิด</th><th>ขนาด</th><th>จาก (ม.)</th><th>ถึง (ม.)</th><th class="l">หมายเหตุ</th><th></th></tr>`
    + b.loads.map((q, i) => `<tr><td class="l">${q.type === 'P' ? 'จุด P (กก.)' : 'แผ่ w (กก./ม.)'}</td><td>${inp(i, 'v', q.v, 'number', '1')}</td><td>${inp(i, 'a', q.a)}</td><td>${q.type === 'w' ? inp(i, 'b', q.b) : '-'}</td><td>${inp(i, 'note', q.note, 'text')}</td><td><button data-ldel="${i}" title="ลบแรงนี้">✕</button></td></tr>`).join('') + '</table>';
  return h + `<div class="btnrow"><button id="p_addP">+ แรงจุด P</button><button id="p_addW">+ แรงแผ่บางช่วง w</button></div>
    <p class="note">ระยะวัดจาก<b>${from}</b>ของคาน (คานยาว ${fmt(L, 2)} ม.) ; ค่าบวก = กดลง ค่าลบ = ยกขึ้น ; ใส่ค่าใช้งาน (ไม่คูณ load factor)</p>`;
}
function bindLoads(el, b) {
  const L = E.beamLen(b), add = q => { snapshot(); b.loads = [...(b.loads || []), q]; commit();
    const f = document.querySelector(`#tab-props [data-ld="${b.loads.length - 1}"][data-k="v"]`); if (f) { f.focus(); f.select(); } };
  $('#p_addP').onclick = () => add({ type: 'P', v: 0, a: r2(L / 2) });
  $('#p_addW').onclick = () => add({ type: 'w', v: 0, a: 0, b: r2(L) });
  el.querySelectorAll('[data-ldel]').forEach(x => x.onclick = () => { snapshot(); b.loads = b.loads.filter((q, i) => i !== +x.dataset.ldel); if (!b.loads.length) delete b.loads; commit(); });
  el.querySelectorAll('[data-ld]').forEach(x => x.onchange = () => {
    const q = b.loads[+x.dataset.ld], k = x.dataset.k; let v = x.value.trim();
    if (k !== 'note') {
      v = readNum(x, q[k], k === 'v' ? {} : { min0: true }); if (v == null) return;
      const a = k === 'a' ? v : q.a, z = k === 'b' ? v : q.type === 'w' ? q.b : a;
      const msg = k === 'v' ? '' : z > L + 1e-3 || a > L + 1e-3 ? `ระยะต้องไม่เกินความยาวคาน ${fmt(L, 2)} ม.` : q.type === 'w' && z <= a ? 'ระยะ “ถึง” ต้องมากกว่า “จาก”' : '';
      if (msg) { alert(msg); x.value = x.defaultValue; return; }
    }
    snapshot(); if (k === 'note' && !v) delete q.note; else q[k] = v; commit();
  });
}
function renderProps() {
  const m = S.model, el = $('#tab-props'), sel = S.sel;
  if (sel && sel.t === 'multi') return renderMulti(el);
  if (!sel) { el.innerHTML = '<p class="note">ยังไม่ได้เลือกอะไร คลิกคาน เสา หรือพื้นในผังเพื่อแก้ไขข้อมูล<br>เลือกหลายรายการ: Shift+คลิก, Shift+ลากกรอบ หรือ Ctrl+A (เลือกทั้งหมด)</p>'; return; }
  let h = '';
  if (sel.t === 'beam') {
    const b = m.beams[sel.i]; if (!b) { S.sel = null; return renderProps(); }
    h = `<h3>คาน ${esc(b.id)}</h3><div class="f">
      ${field('รหัสคาน', 'p_id', b.id, 'text')}${field('กลุ่ม (ขนาดเหล็กเสริม)', 'p_group', b.group, 'text')}
      ${field('x เริ่ม (ม.)', 'p_x1', b.x1)}${field('y เริ่ม (ม.)', 'p_y1', b.y1)}${field('x จบ (ม.)', 'p_x2', b.x2)}${field('y จบ (ม.)', 'p_y2', b.y2)}
      <label>ชนิดคาน</label><select id="p_mat"><option value="rc" ${b.mat === 'steel' ? '' : 'selected'}>คสล.</option><option value="steel" ${b.mat === 'steel' ? 'selected' : ''}>เหล็กรูปพรรณ</option></select>
      ${b.mat === 'steel' ? `<label>หน้าตัด</label><select id="p_sec">${secOpts(E.steelOf(b).key)}</select>
      ${field('Fy (ksc)', 'p_fy', b.fy ?? E.STL.FY0, 'number', 50)}${field('ระยะค้ำข้าง Lb (ม.) ว่าง=เต็มช่วง', 'p_Lb', b.Lb ?? '', 'number', 0.1)}
      <label title="ไม่ติ๊ก = คานช่วงเดียว ปลายเป็นหมุดที่เสา/คานรองรับ">ต่อเนื่องกับช่วงข้างเคียง (รอยต่อรับโมเมนต์)</label><input id="p_cont" type="checkbox" ${b.cont ? 'checked' : ''}>`
      : field('กว้าง b (ม.)', 'p_b', b.b ?? 0.2) + field('ลึก h (ม.)', 'p_h', b.h ?? 0.4)}
      ${field('น้ำหนักเพิ่มเต็มช่วง (กก./ม.)', 'p_extra', b.extraUDL ?? 0, 'number', 1)}
      <label>มีผนังบนคาน</label><input id="p_wall" type="checkbox" ${b.wall === false ? '' : 'checked'}></div>
      ${(() => { const q = S.res && S.res.beams.find(x => x.id === b.id); return b.mat !== 'steel' ? '' : (q && q.steel ? `<div class="${q.steel.ok ? 'ok' : 'warn lost'}"><b>${q.steel.sec.name} : ${q.steel.ok ? 'ผ่าน' : 'ไม่ผ่าน'}</b> (อัตราส่วนสูงสุด ${fmt(q.steel.ratio, 2)})${q.steel.thin ? ' ผนังกล่องบางเกินเกณฑ์' : ''}<br>M = ${fmt(q.steel.M)} กก.·ม. ; V = ${fmt(q.steel.V)} กก. ; Zx = ${fmt(q.steel.sec.Zx, 1)} ซม.³ ; Ix = ${fmt(q.steel.sec.Ix)} ซม.⁴ ; Lb = ${fmt(q.steel.Lb, 2)} ม.${steelHtml(q.steel)}</div>` : '') + '<div class="btnrow"><button id="p_auto" title="ลองทุกขนาดในชนิดเดียวกัน แล้วเลือกตัวเบาที่สุดที่ผ่าน">เลือกขนาดเบาสุดที่ผ่าน</button></div><p class="note">ตรวจดัด เฉือน และแอ่นจากน้ำหนักรวม DL+LL (ไม่เกิน L/360 คานยื่น L/180) ยังไม่ตรวจรอยต่อ แผ่นเสริม และแรงกดเฉพาะจุด</p>'; })()}
      ${loadsHtml(b)}
      <p class="note">คานต่อเนื่องคือคานที่อยู่แนวเดียวกันและต่อชนปลายกัน ชื่อกลุ่มต่างกันได้ (ใช้แยกขนาดเหล็กเสริม) ระบบจะคำนวณเป็นคานต่อเนื่องเส้นเดียว แล้วสรุปค่าสูงสุดตามกลุ่ม</p>
      <button id="p_split">แบ่งคานตรงกลาง</button> <button id="p_splitX" title="แบ่งที่เสาและคานที่ตั้งฉากซึ่งอยู่บนคานนี้">แบ่งที่จุดตัด</button> <button id="p_selGroup">เลือกทุกคานกลุ่ม ${esc(b.group || '-')}</button> <button id="p_selSize">เลือกทุกคานขนาด ${sizeKey(b)}</button>`;
    el.innerHTML = h;
    const bind = (id, k, num, opt) => { $('#' + id).onchange = e => {
      let v = e.target.value; if (num) { v = readNum(e.target, b[k], opt); if (v == null) return; }
      snapshot(); b[k] = v; commit(); }; };
    bindId('p_id', b, m.beams, 'id', 'คาน'); bind('p_group', 'group'); bind('p_x1', 'x1', 1); bind('p_y1', 'y1', 1); bind('p_x2', 'x2', 1); bind('p_y2', 'y2', 1);
    if (b.mat !== 'steel') { bind('p_b', 'b', 1, { pos: true }); bind('p_h', 'h', 1, { pos: true }); }
    else {
      bind('p_sec', 'sec'); bind('p_fy', 'fy', 1, { pos: true });
      $('#p_Lb').onchange = e => { const v = readNum(e.target, b.Lb ?? '', { pos: true, blank: true }); if (v === null) return; snapshot(); if (v === undefined) delete b.Lb; else b.Lb = v; commit(); };
      $('#p_cont').onchange = e => { snapshot(); b.cont = e.target.checked; commit(); };
      $('#p_auto').onclick = () => {
        const fam = E.STL.famOf(E.steelOf(b)), old = b.sec, lv = S.lv;
        const hit = Object.values(E.STL.SEC).filter(q => E.STL.famOf(q) === fam).sort((p, q) => p.w - q.w).find(q => { b.sec = q.key; const x = E.analyzeBuilding(S.bld).levels[lv].beams.find(z => z.id === b.id); return x && x.steel && x.steel.ok; });
        b.sec = old; if (!hit) { alert('ไม่มีขนาดในชนิดนี้ที่ผ่าน ลองเปลี่ยนชนิดหน้าตัด ลดระยะค้ำข้าง Lb หรือเพิ่มจุดรองรับ'); return; }
        if (hit.key === old) { flash('ขนาดนี้เบาที่สุดที่ผ่านแล้ว'); return; } snapshot(); b.sec = hit.key; commit();
      };
    }
    $('#p_mat').onchange = e => { snapshot(); toMat(b, e.target.value === 'steel'); commit(); };
    bind('p_extra', 'extraUDL', 1);
    bindLoads(el, b);
    $('#p_wall').onchange = e => { snapshot(); b.wall = e.target.checked; commit(); };
    $('#p_splitX').onclick = () => { const r = splitExisting([sel.i]); if (!r) { flash('คานนี้ไม่มีเสา/คานขวางอยู่ระหว่างปลาย'); return; } setSel(r.map(i => ({ t: 'beam', i }))); commit(); };
    $('#p_selGroup').onclick = () => { setSel(m.beams.map((x, i) => ({ t: 'beam', i, x })).filter(o => (o.x.group || '-') === (b.group || '-'))); update(); };
    $('#p_selSize').onclick = () => { setSel(m.beams.map((x, i) => ({ t: 'beam', i, x })).filter(o => sizeKey(o.x) === sizeKey(b))); update(); };
    $('#p_split').onclick = () => {
      snapshot(); const mx = r2((b.x1 + b.x2) / 2), my = r2((b.y1 + b.y2) / 2);
      const L0 = E.beamLen(b), ls = b.loads, half = Math.max(Math.abs(mx - b.x1), Math.abs(my - b.y1)), fwd = b.x2 > b.x1 || b.y2 > b.y1;
      const base = b.id, n = Object.assign({}, b, { x1: mx, y1: my }); b.x2 = mx; b.y2 = my;
      if (ls) { const lo = E.sliceLoads(ls, 0, fwd ? half : L0 - half, L0), hi = E.sliceLoads(ls, fwd ? half : L0 - half, L0, L0); b.loads = fwd ? lo : hi; n.loads = fwd ? hi : lo; }
      b.id = uniqueId(base + 'a', m.beams, 'id', b); n.id = uniqueId(base + 'b', m.beams, 'id', n);
      m.beams.splice(sel.i + 1, 0, n); commit();
    };
  } else if (sel.t === 'col') {
    const c = m.columns[sel.i]; if (!c) { S.sel = null; return renderProps(); }
    h = `<h3>เสา ${esc(c.id)}</h3><div class="f">${field('รหัสเสา', 'p_id', c.id, 'text')}${field('x (ม.)', 'p_x', c.x)}${field('y (ม.)', 'p_y', c.y)}
      ${field('ขนาดด้าน x (ม.)', 'p_cx', c.cx ?? DEF_COL)}${field('ขนาดด้าน y (ม.)', 'p_cy', c.cy ?? DEF_COL)}
      ${field('แรงที่ใส่เองลงหัวเสา P (กก.)', 'p_P', c.P ?? 0, 'number', 1)}${field('หมายเหตุแรง', 'p_Pnote', c.Pnote ?? '', 'text')}</div>
      <p class="note">P บวก = กดลง ลบ = ยกขึ้น ; รวมใน N ของเสาชั้นนี้และส่งต่อลงชั้นล่างถึงฐานราก</p>
      <p class="note">ขนาดเสาใช้แสดงในผัง (และเป็นค่าตั้งต้นของเสาต้นถัดไปที่วาง) ใช้คิดน้ำหนักตัวเสาเมื่อกำหนดความสูงชั้น เสาเป็นจุดรองรับที่ศูนย์กลางเสา</p>`;
    const cr = S.res && S.res.columns.find(q => q.col === c || q.col.id === c.id);
    if (cr) { h += `<h3>แรงปฏิกิริยา</h3><div class="big">${fmt(cr.R)} กก.</div><table><tr><th class="l">จากแนวคาน</th><th>กก.</th></tr>${cr.parts.map(p => `<tr><td class="l">${esc(p.line)}</td><td>${fmt(p.R)}</td></tr>`).join('')}</table>`;
      const st = S.res.stack.find(q => q.col === cr.col);
      if (st && (st.above || st.sw || st.P || S.bld.levels.length > 1)) h += `<h3>แรงในเสา (ส่งลงชั้นล่าง)</h3><table><tr><td class="l">จากคานชั้นนี้</td><td>${fmt(st.R)}</td></tr><tr><td class="l">จากเสาชั้นบน${st.aboveFrom.length ? ' (' + st.aboveFrom.map(a => esc(a.col.id)).join(', ') + ')' : ''}</td><td>${fmt(st.above)}</td></tr><tr><td class="l">น้ำหนักตัวเสา</td><td>${fmt(st.sw)}</td></tr>${st.P ? `<tr><td class="l">แรงที่ใส่เอง${c.Pnote ? ' (' + esc(c.Pnote) + ')' : ''}</td><td>${fmt(st.P)}</td></tr>` : ''}<tr><td class="l"><b>รวม N</b></td><td><b>${fmt(st.N)}</b></td></tr></table>`;
    }
    el.innerHTML = h;
    const bind = (id, k, opt) => { $('#' + id).onchange = e => { const v = readNum(e.target, c[k], opt); if (v == null) return; snapshot(); c[k] = v; commit(); }; };
    bindId('p_id', c, m.columns, 'id', 'เสา'); bind('p_x', 'x'); bind('p_y', 'y'); bind('p_cx', 'cx', { pos: true }); bind('p_cy', 'cy', { pos: true }); bind('p_P', 'P');
    $('#p_Pnote').onchange = e => { snapshot(); c.Pnote = e.target.value.trim(); if (!c.Pnote) delete c.Pnote; commit(); };
  } else if (sel.t === 'slab') {
    const s = m.slabs[sel.i]; if (!s) { S.sel = null; return renderProps(); }
    const info = S.res && S.res.slabs.find(q => q.slab === s);
    h = `<h3>พื้น ${esc(s.name)}</h3><div class="f">
      ${field('ชื่อพื้น', 'p_name', s.name, 'text')}
      <label>ชนิดพื้น</label><select id="p_type"><option value="precast" ${s.type === 'precast' ? 'selected' : ''}>แผ่นพื้นสำเร็จรูป (ทางเดียว)</option><option value="cast" ${s.type !== 'precast' ? 'selected' : ''}>หล่อในที่</option></select>
      <label>ทิศพาดแผ่น</label><select id="p_dir" ${s.type !== 'precast' ? 'disabled' : ''}><option value="X" ${s.dir === 'X' ? 'selected' : ''}>พาดซ้าย–ขวา (ลงคานแนวตั้ง)</option><option value="Y" ${s.dir === 'Y' ? 'selected' : ''}>พาดบน–ล่าง (ลงคานแนวนอน)</option></select>
      ${field('x มุม 1', 'p_x1', s.x1)}${field('y มุม 1', 'p_y1', s.y1)}${field('x มุม 2', 'p_x2', s.x2)}${field('y มุม 2', 'p_y2', s.y2)}
      ${field('ช่วงพาด L (ม.) ว่าง=อัตโนมัติ', 'p_span', s.span ?? '')}
      ${field(`ความหนา (ซม.) ว่าง=${+(m.loads.slabT * 100).toFixed(2)}`, 'p_t', s.t != null ? +(s.t * 100).toFixed(2) : '', 'number', 0.5)}
      ${field(`วัสดุปูผิว+ฝ้า (กก./ตร.ม.) ว่าง=${fmt(m.loads.finish)}`, 'p_finish', s.finish ?? '', 'number', 1)}
      ${field('LL เฉพาะพื้นนี้ (กก./ตร.ม.) ว่าง=ค่าทั่วไป', 'p_LL', s.LL ?? '', 'number', 1)}
      ${field('DL กำหนดเอง (กก./ตร.ม.) ว่าง=คิดจากความหนา', 'p_DL', s.DL ?? '', 'number', 1)}</div>
      <p class="note">DL กำหนดเอง ใช้กับพื้นพิเศษ เช่น แผ่นพื้นกลวง (hollow core) ที่น้ำหนักไม่เท่าความหนา×คอนกรีต ถ้ากรอก จะไม่ใช้ความหนาคิด DL</p>
      <p class="note">ช่วงพาดของแผ่นสำเร็จรูป = ระยะระหว่างศูนย์กลางคาน ปล่อยว่างจะใช้ขนาดมิติของพื้น แต่ละคานรับ w·L/2 หล่อในที่: สองทางใช้สามเหลี่ยม/คางหมู ถ้า ly/lx ≥ 2 ใช้ทางเดียว</p>`;
    if (info) h += `<div class="ok">${esc(info.kind)}<br>DL = ${info.customDL ? `${fmt(info.DL)} (กำหนดเอง)` : `${fmt(info.t, 3)} × ${fmt(m.loads.concrete)} + ${fmt(info.finish)} = ${fmt(info.DL)}`} ; LL = ${fmt(info.LL)} ; w = <b>${fmt(info.w)}</b> (กก./ตร.ม.)</div>`;
    el.innerHTML = h;
    const bind = (id, k, kind, opt) => { $('#' + id).onchange = e => {
      let v = e.target.value;
      if (kind === 'n') { v = readNum(e.target, s[k]); if (v == null) return; }
      else if (kind === 'o') { v = readNum(e.target, s[k], Object.assign({ blank: true }, opt)); if (v === null) return; }
      snapshot(); if (v === undefined) delete s[k]; else s[k] = v; commit(); }; };
    bindId('p_name', s, m.slabs, 'name', 'พื้น'); bind('p_type', 'type'); bind('p_dir', 'dir'); bind('p_x1', 'x1', 'n'); bind('p_y1', 'y1', 'n'); bind('p_x2', 'x2', 'n'); bind('p_y2', 'y2', 'n');
    bind('p_span', 'span', 'o', { pos: true }); bind('p_DL', 'DL', 'o', { min0: true }); bind('p_finish', 'finish', 'o', { min0: true });
    $('#p_t').onchange = e => { const v = readNum(e.target, null, { blank: true, pos: true }); if (v === null) return; snapshot(); if (v === undefined) delete s.t; else s.t = v / 100; commit(); }; bind('p_LL', 'LL', 'o', { min0: true });
  } else if (sel.t === 'roof') {
    const q = m.roofs[sel.i]; if (!q) { S.sel = null; return renderProps(); }
    renderRoof(el, q);
  }
  const bb = document.createElement('div'); bb.style.marginTop = '10px';
  bb.innerHTML = '<button id="p_del">ลบรายการนี้</button>'; el.appendChild(bb); $('#p_del').onclick = delSel; copyUI(el);
}

/* ---------- คัดลอก / กลับด้าน / ย้าย รายการที่เลือก ---------- */
const CP = { dx: 0, dy: 0, n: 1, side: 'R', keep: true };
function copyUI(el) {
  const items = selItems().map(x => ({ t: x.t, i: x.i, o: S.model[ARR[x.t]][x.i] })).filter(x => x.o); if (!items.length) return;
  const b = markBoxes({ items: items.map(x => x.o) }), lim = { L: Math.min(...b.map(q => q[0])), R: Math.max(...b.map(q => q[2])), T: Math.min(...b.map(q => q[1])), B: Math.max(...b.map(q => q[3])) };
  const d = document.createElement('div'); d.className = 'cpbox', d.innerHTML = `<h3>คัดลอก / ย้าย</h3><div class="f">
    ${field('ไปทางขวา (ม.) ซ้าย = ลบ', 'cp_dx', CP.dx)}${field('ลงล่าง (ม.) ขึ้นบน = ลบ', 'cp_dy', CP.dy)}${field('จำนวนชุด', 'cp_n', CP.n, 'number', 1)}</div>
    <div class="btnrow"><button id="cp_copy">คัดลอก</button><button id="cp_move">ย้าย</button></div>
    <h3>กลับด้าน (mirror)</h3><div class="f"><label>กลับไปทาง</label><select id="cp_side">${[['R', 'ขวา'], ['L', 'ซ้าย'], ['B', 'ล่าง'], ['T', 'บน']].map(([k, t]) => `<option value="${k}" ${CP.side === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <label id="cp_axl"></label><input id="cp_ax" type="number" step="0.01"></div>
    <label class="chk"><input type="checkbox" id="cp_keep" ${CP.keep ? 'checked' : ''}> เก็บของเดิมไว้ (ได้สองฝั่งสมมาตร)</label>
    <div class="btnrow"><button id="cp_mir">กลับด้าน</button></div><p class="note">ส่วนที่ทับเสา คาน พื้น หรือหลังคาเดิมจะไม่สร้างซ้ำ ; ขนาด กลุ่ม และแรงที่ใส่เองคัดลอกตามไปด้วย</p>`;
  el.appendChild(d);
  const q = id => d.querySelector('#' + id), num = (id, k, o) => { q(id).onchange = e => { const v = readNum(e.target, null, o); if (v != null) CP[k] = v; }; };
  num('cp_dx', 'dx'); num('cp_dy', 'dy'); num('cp_n', 'n', { least: 1, max: 50 });
  const ax = () => CP.side === 'L' || CP.side === 'R' ? 'x' : 'y', sync = () => { q('cp_axl').textContent = `แกนกลับด้าน ${ax()} = (ม.)`; q('cp_ax').value = q('cp_ax').defaultValue = r2(lim[CP.side]); }; sync();
  q('cp_side').onchange = e => { CP.side = e.target.value; sync(); }; q('cp_keep').onchange = e => { CP.keep = e.target.checked; };
  const done = r => { if (!r.added.length) { undo(); S.redo.pop(); $('#btnRedo').disabled = !S.redo.length; flash('ตำแหน่งใหม่มีของเดิมอยู่แล้วทั้งหมด ไม่ได้สร้างซ้ำ'); return; } setSel(r.added); commit(); flash(`สร้าง ${r.added.length} รายการ` + (r.skipped ? ` ข้าม ${r.skipped} รายการที่ทับของเดิม` : '')); };
  const inPlace = f => { snapshot(); items.forEach(x => { S.model[ARR[x.t]][x.i] = E.transformItem(x.t, x.o, f); }); commit(); };
  const zero = () => { if (Math.abs(CP.dx) + Math.abs(CP.dy) > 1e-6) return false; flash('กรอกระยะที่จะเลื่อนก่อน'); return true; };
  q('cp_copy').onclick = () => { if (zero()) return; snapshot(); const r = { added: [], skipped: 0 }; for (let k = 1; k <= Math.round(CP.n); k++) { const c = E.copyItems(S.model, items, { dx: CP.dx * k, dy: CP.dy * k }); r.added.push(...c.added); r.skipped += c.skipped; } done(r); };
  q('cp_move').onclick = () => { if (!zero()) inPlace({ dx: CP.dx, dy: CP.dy }); };
  q('cp_mir').onclick = () => { const c = readNum(q('cp_ax'), null); if (c == null) return; const f = { axis: ax(), c }; if (!CP.keep) { inPlace(f); return; } snapshot(); done(E.copyItems(S.model, items, f)); };
}
/* ---------- หน้าเริ่มต้น: สร้างผังจากระยะกริด ---------- */
const ST = { xs: '4 4', ys: '3 4', levels: 1, height: 3, b: 20, h: 40, col: 20, beams: true, slab: '' };
const isEmpty = () => S.bld.levels.every(l => !l.beams.length && !l.columns.length && !l.slabs.length && !l.roofs.length) && !S.bld.grid.x.length && !S.bld.grid.y.length;
function renderStart() {
  const el = $('#start'), show = isEmpty(); if (show && !el.hidden) return; el.hidden = !show; if (!show) { el.innerHTML = ''; return; }
  const ck = (id, v, t) => `<label></label><label class="chk"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}> ${t}</label>`;
  el.innerHTML = `<div class="card"><h2>เริ่มโครงการใหม่จากระยะกริด</h2><div class="f">
    ${field('ระยะช่วงแนวนอน 1–2–3… (ม.)', 's_xs', ST.xs, 'text')}${field('ระยะช่วงแนวตั้ง A–B–C… (ม.)', 's_ys', ST.ys, 'text')}
    ${field('จำนวนชั้นที่มีคาน', 's_levels', ST.levels, 'number', 1)}${field('ความสูงชั้น (ม.)', 's_height', ST.height, 'number', 0.1)}
    ${field('คาน กว้าง b (ซม.)', 's_b', ST.b, 'number', 5)}${field('คาน ลึก h (ซม.)', 's_h', ST.h, 'number', 5)}${field('เสา (ซม.)', 's_col', ST.col, 'number', 5)}
    ${ck('s_beams', ST.beams, 'วางคานทุกแนวกริด')}
    <label>พื้นทุกช่อง</label><select id="s_slab"><option value="">ยังไม่ใส่ (วาดเอง)</option><option value="precast">แผ่นพื้นสำเร็จรูป</option><option value="cast">หล่อในที่</option></select></div>
    <p class="note">คั่นแต่ละช่วงด้วยเว้นวรรค เช่น <b>4 3.5 4</b> หรือพิมพ์ <b>3@4</b> = 3 ช่วง ช่วงละ 4 ม. ; เสาวางให้ทุกจุดตัด ลบหรือแก้ทีหลังได้</p>
    <div id="s_prev"></div><div class="btnrow"><button class="go" id="s_go">สร้างผัง</button><button id="s_blank">เริ่มจากผังว่าง</button></div></div>
    <div class="card"><b>หรือ</b> <button id="s_open">เปิดไฟล์ .json</button> <button id="s_ex">ดูตัวอย่างบ้าน 2 ชั้น</button></div>`;
  const q = id => el.querySelector('#' + id); q('s_slab').value = ST.slab;
  const prev = () => {   // ภาพย่อ อัปเดตระหว่างพิมพ์
    const xs = E.parseSpans(q('s_xs').value), ys = E.parseSpans(q('s_ys').value), P = q('s_prev'); q('s_go').disabled = !xs || !ys;
    if (!xs || !ys) { P.innerHTML = `<div class="warn">ระยะ${!xs ? 'แนวนอน' : 'แนวตั้ง'}ไม่ถูกต้อง ใส่ตัวเลข 0.1–100 ม. คั่นด้วยเว้นวรรค</div>`; return; }
    const g = E.gridBuilding({ xs, ys }).grid, W = g.x[g.x.length - 1].v, H = g.y[g.y.length - 1].v, k = Math.min(380 / W, 170 / H), X = v => 40 + v * k, Y = v => 34 + v * k, lab = (x, y, t, c = '#445') => `<text x="${x}" y="${y}" font-size="11" text-anchor="middle" fill="${c}">${esc(t)}</text>`;
    P.innerHTML = `<svg width="${W * k + 60}" height="${H * k + 50}">${g.x.map((a, i) => `<line x1="${X(a.v)}" y1="${Y(0)}" x2="${X(a.v)}" y2="${Y(H)}" stroke="#6b8fb5" stroke-width="2"/>` + lab(X(a.v), 12, a.n) + (i ? lab(X((a.v + g.x[i - 1].v) / 2), 27, String(xs[i - 1]), '#1f6feb') : '')).join('')}${g.y.map((a, i) => `<line x1="${X(0)}" y1="${Y(a.v)}" x2="${X(W)}" y2="${Y(a.v)}" stroke="#6b8fb5" stroke-width="2"/>` + lab(9, Y(a.v) + 4, a.n) + (i ? lab(25, Y((a.v + g.y[i - 1].v) / 2) + 4, String(ys[i - 1]), '#1f6feb') : '')).join('')}${g.x.map(a => g.y.map(b => `<rect x="${X(a.v) - 4}" y="${Y(b.v) - 4}" width="8" height="8" fill="#2b2f36"/>`).join('')).join('')}</svg><p class="note" style="text-align:center">กว้างรวม ${fmt(W, 2)} × ${fmt(H, 2)} ม. ; เสา ${g.x.length * g.y.length} ต้นต่อชั้น</p>`; };
  q('s_xs').oninput = q('s_ys').oninput = prev; prev();
  q('s_go').onclick = () => {
    const o = { xs: E.parseSpans(q('s_xs').value), ys: E.parseSpans(q('s_ys').value), beams: q('s_beams').checked, slab: q('s_slab').value };
    for (const [k, opt, sc] of [['levels', { least: 1, max: 20 }, 1], ['height', { pos: true, blank: true }, 1], ['b', { pos: true }, 100], ['h', { pos: true }, 100], ['col', { pos: true }, 100]]) { const v = readNum(q('s_' + k), null, opt); if (v === null) return; o[k] = v === undefined ? null : k === 'levels' ? Math.round(v) : v / sc; }
    Object.assign(ST, { xs: q('s_xs').value, ys: q('s_ys').value, slab: o.slab, beams: o.beams });
    snapshot(); S.bld = E.gridBuilding(o); S.lv = 0; S.sel = null; commit(); fit(); flash('สร้างผังแล้ว ลบเสา/คานที่ไม่ใช้ แล้วกด + พื้น หรือ + หลังคา ต่อได้เลย');
  };
  q('s_blank').onclick = () => { snapshot(); S.bld.grid.x = [{ n: '1', v: 0 }, { n: '2', v: 4 }]; S.bld.grid.y = [{ n: 'A', v: 0 }, { n: 'B', v: 4 }]; commit(); fit(); };
  q('s_open').onclick = () => $('#fileIn').click(); q('s_ex').onclick = () => { $('#selExample').value = 'two-storey-house'; $('#selExample').onchange({ target: $('#selExample') }); };
}
/* ---------- หลังคา ---------- */
const COVERS = ['cpac', 'tile_dbl', 'corr_l', 'corr_s', 'shingle', 'metal', 'zinc'];
function renderRoof(el, q) {
  const m = S.model, info = S.res && S.res.roofs.find(r => r.roof === q), opt = (v, t, on) => `<option value="${v}" ${on ? 'selected' : ''}>${t}</option>`, lib = COVERS.map(k => E.DL_LIB.find(x => x.k === k));
  const hip = q.type === 'hip', au = q.method === 'frame' && q.fw === 'auto', known = lib.find(x => x.k === q.coverK && x.v === q.cover) || lib.find(x => x.v === q.cover);
  let h = `<h3>หลังคา ${esc(q.name)}</h3><div class="f">
    ${field('ชื่อหลังคา', 'p_name', q.name, 'text')}
    <label>ทรงหลังคา</label><select id="p_rtype">${Object.keys(RTYPE).map(k => opt(k, RTYPE[k], q.type === k)).join('')}</select>
    <label>แนวสัน / ชายคา</label><select id="p_ridge" ${hip ? 'disabled' : ''}>${hip ? opt('', 'ตามด้านยาว (อัตโนมัติ)', true) : opt('X', 'ซ้าย–ขวา (ลงคานแนวนอน)', q.ridge === 'X') + opt('Y', 'บน–ล่าง (ลงคานแนวตั้ง)', q.ridge === 'Y')}</select>
    ${q.type === 'shed' ? `<label>ด้านสูง</label><select id="p_flip">${opt('0', q.ridge === 'X' ? 'ด้านล่างของผัง' : 'ด้านขวาของผัง', !q.flip)}${opt('1', q.ridge === 'X' ? 'ด้านบนของผัง' : 'ด้านซ้ายของผัง', q.flip)}</select>` : ''}
    ${field('ความลาดเอียง (องศา)', 'p_slope', q.slope, 'number', 1)}${field('ชายคายื่น (ม. วัดราบ)', 'p_oh', q.oh, 'number', 0.05)}
    ${field('x มุม 1', 'p_x1', q.x1)}${field('y มุม 1', 'p_y1', q.y1)}${field('x มุม 2', 'p_x2', q.x2)}${field('y มุม 2', 'p_y2', q.y2)}</div>
    <h3>น้ำหนักหลังคา</h3><div class="f">
    <label>คิดน้ำหนักลงคาน</label><select id="p_rload">${opt('1', 'คิด', q.load !== false)}${opt('0', 'ไม่คิด (แสดงรูปอย่างเดียว)', q.load === false)}</select>
    <label>วัสดุมุง</label><select id="p_cov">${opt('', 'กำหนดเอง', !known)}${lib.map(x => opt(x.k, `${esc(x.name)} (${x.v})`, known === x)).join('')}</select>
    ${field('น้ำหนักวัสดุมุง (กก./ตร.ม.)', 'p_cover', q.cover, 'number', 1)}${au ? field('ฝ้า+โครงคร่าว (กก./ตร.ม. พื้นที่ราบ)', 'p_ceil', q.ceil, 'number', 1) : field('โครงหลังคา+ฝ้า (กก./ตร.ม.)', 'p_frame', q.frame, 'number', 1)}${field('LL (กก./ตร.ม. พื้นที่ราบ)', 'p_rLL', q.LL, 'number', 1)}
    <label>วิธีลงคาน</label><select id="p_method">${opt('area', 'แบ่งพื้นที่ (เร็ว) ลงเป็นแรงแผ่', q.method !== 'frame')}${opt('frame', 'โครงหลังคาเหล็ก ลงเป็นแรงจุดที่จันทัน', q.method === 'frame')}</select>
    ${q.method === 'frame' ? field('ระยะแปไม่เกิน (ม. ตามลาด)', 'p_ps', q.ps) + field('ระยะจันทันไม่เกิน (ม.)', 'p_rs', q.rs, 'number', 0.1) + (q.type === 'shed' ? '' : field('ระยะเสาดั้งไม่เกิน (ม.)', 'p_pp', q.pp, 'number', 0.1))
      + `<label>น้ำหนักโครงเหล็ก</label><select id="p_fw">${opt('auto', 'คิดจากขนาดเหล็กที่เลือก', au)}${opt('manual', 'กรอกเอง (กก./ตร.ม.)', !au)}</select>`
      + (au && info && info.frame ? Object.keys(MNAME).filter(k => info.frame.sum[k]).map(k => `<label>ขนาด${MNAME[k]}</label><select data-rsec="${k}">${secOpts(E.roofSec(q, k).key)}</select>`).join('') + field('Fy (ksc)', 'p_rfy', q.fy, 'number', 50) : '') : ''}
    ${hip ? '' : `<label>ลงคานแนวไหน</label><select id="p_sup">${opt('ends', q.method !== 'frame' ? 'คานริมสองข้าง (โครงถัก/จันทันพาดเต็มช่วง)' : q.type === 'gable' ? 'คานอะเสสองข้าง + ดั้งรับอกไก่' : 'คานริมสองข้าง', q.support !== 'all')}${opt('all', q.method === 'frame' && q.type === 'gable' ? 'เพิ่มเสารับจันทันบนทุกคานที่ขนานสัน' : 'ทุกคานที่ขนานสัน (มีเสารับกลาง)', q.support === 'all')}</select>`}</div>`;
  if (info) h += `<div class="${info.missing.length ? 'warn lost' : 'ok'}">${roofCalc(info)}</div>`;
  if (info && info.check) h += `<details class="chk2" id="p_chk" ${S.chkOpen || !Object.values(info.check).every(c => c.ok) ? 'open' : ''}><summary>ตรวจขนาดเหล็กเบื้องต้น: ${Object.values(info.check).every(c => c.ok) ? 'ผ่านทุกชิ้น' : '<b class="neg">มีชิ้นที่ไม่ผ่าน</b>'}</summary>${roofChkTable(info)}<div class="btnrow"><button id="p_rpick" title="ลองทุกขนาดในชนิดหน้าตัดที่เลือกอยู่ แล้วเลือกตัวเบาที่สุดที่ผ่านของแต่ละชิ้น">เลือกขนาดเบาสุดที่ผ่านทุกชิ้น</button></div></details>`;
  if (info && info.frame && info.edges.length) h += `<div class="ptl">${roofPtTable(info)}</div><p class="note">ระยะแปทั่วไป: กระเบื้องซีแพค 0.32–0.34 ม. ลอนคู่ประมาณ 1.0 ม. Metal Sheet 1.0–1.5 ม. (ตรวจกับผู้ผลิต) โปรแกรมแบ่งระยะให้เท่ากันไม่เกินค่าที่กรอก</p>`;
  h += `<p class="note">พิกัด = แนวศูนย์กลางคานที่รับหลังคา (ไม่รวมชายคา) น้ำหนักวัสดุมุงและโครงคิดตามพื้นที่ลาดเอียง LL คิดตามพื้นที่ราบ ; ไม่คิดแรงลมและแรงถีบออกด้านข้างที่หัวเสา</p>`;
  el.innerHTML = h;
  const put = f => { snapshot(); f(); commit(); }, num = (id, k, o) => { $('#' + id).onchange = e => { const v = readNum(e.target, q[k], o); if (v != null) put(() => { q[k] = v; }); }; };
  bindId('p_name', q, m.roofs, 'name', 'หลังคา');
  $('#p_rtype').onchange = e => put(() => { q.type = e.target.value; }); $('#p_ridge').onchange = e => put(() => { q.ridge = e.target.value; });
  if ($('#p_flip')) $('#p_flip').onchange = e => put(() => { q.flip = e.target.value === '1'; }); if ($('#p_sup')) $('#p_sup').onchange = e => put(() => { q.support = e.target.value; });
  const pick = () => { const p = E.roofPick(q, curLv()); q.secs = p.secs; return p.ok; }, NG = 'บางชิ้นไม่มีขนาดในชนิดหน้าตัดนี้ที่ผ่าน ลองเปลี่ยนชนิดหน้าตัด ลดระยะจันทัน หรือเพิ่มแนวคานรับ';
  // เปิดโหมดโครงเหล็ก: คิดน้ำหนักจากขนาดเหล็ก และเลือกขนาดที่ผ่านให้ (ถ้าขนาดเดิมยังผ่าน ใช้ต่อ)
  $('#p_method').onchange = e => put(() => { q.method = e.target.value; if (q.method === 'frame') { const first = q.fw !== 'auto'; q.fw = 'auto'; if (first || !Object.values(E.roofCheck(q, E.roofEdges(q, curLv()))).every(c => c.ok)) pick(); } });
  if ($('#p_fw')) $('#p_fw').onchange = e => put(() => { q.fw = e.target.value; });
  if ($('#p_ceil')) num('p_ceil', 'ceil', { min0: true }); if ($('#p_rfy')) num('p_rfy', 'fy', { pos: true });
  el.querySelectorAll('[data-rsec]').forEach(x => x.onchange = () => put(() => { q.secs = Object.assign({}, q.secs, { [x.dataset.rsec]: x.value }); }));
  if ($('#p_chk')) $('#p_chk').querySelector('summary').onclick = () => { S.chkOpen = !$('#p_chk').open; };
  if ($('#p_rpick')) $('#p_rpick').onclick = () => { let ok; put(() => { ok = pick(); }); if (!ok) alert(NG); }; if ($('#p_ps')) { num('p_ps', 'ps', { least: 0.1 }); num('p_rs', 'rs', { least: 0.1 }); if ($('#p_pp')) num('p_pp', 'pp', { least: 0.1 }); }
  $('#p_rload').onchange = e => put(() => { q.load = e.target.value === '1'; });
  $('#p_cov').onchange = e => { const x = lib.find(a => a.k === e.target.value); if (x) put(() => { q.cover = x.v; q.coverK = x.k; }); };
  num('p_slope', 'slope', { min0: true, max: 75 }); [['p_oh', 'oh'], ['p_cover', 'cover'], ...(au ? [] : [['p_frame', 'frame']]), ['p_rLL', 'LL']].forEach(a => num(a[0], a[1], { min0: true }));
  ['x1', 'y1', 'x2', 'y2'].forEach(k => { $('#p_' + k).onchange = e => { const v = readNum(e.target, q[k]); if (v == null) return; const o = k[0] + (k[1] === '1' ? 2 : 1); if (Math.abs(v - q[o]) < 0.1) { alert('หลังคาต้องกว้างอย่างน้อย 0.10 ม.'); e.target.value = q[k]; return; } put(() => { q[k] = v; }); }; });
}
const roofEdgeTxt = (info, f = fmt) => info.edges.map(e => `${e.o === 'H' ? 'y' : 'x'}=${f(e.c, 2)}: ` + (e.pts ? `${e.pts.length} จุด รวม ${f(e.W)} กก. (มากสุด ${f(Math.max(...e.pts.map(p => p.P)))})` : e.prof ? `${e.trap ? 'คางหมู' : 'สามเหลี่ยม'}ยอด ${f(e.peak)}${e.eave > 0.5 ? ' + ชายคา ' + f(e.eave) : ''}` : f(e.q))).join(', ');
const PRELIM = 'ผลตรวจขนาดเหล็กเป็นการตรวจเบื้องต้น วิศวกรต้องตรวจสอบก่อนนำไปใช้ ; ';
const STEEL_NOTE = PRELIM + 'คานเหล็ก: fb = M/Zx เทียบ Fb ไม่เกิน 0.6Fy (หน้าตัด H ลดตามระยะค้ำข้าง Lb ด้วยสูตร AISC ASD, ตัวซีเดี่ยวตาม AISI ASD, Cb = 1) ; fv = V/(d·tw) เทียบ 0.4Fy ; แอ่นจาก DL+LL ทั้งหมด E = 2.04×10⁶ ksc ไม่เกิน L/360 (คานยื่น L/180) ถือว่าจุดรองรับไม่ทรุด ; ไม่ได้ตรวจรอยต่อ แผ่นเสริม แรงกดเฉพาะจุด แรงบิด และแรงลม';
const MNAME = { purlin: 'แป', ridge: 'อกไก่', rafter: 'จันทัน', hip: 'ตะเข้สัน', post: 'ดั้ง' };
const memTxt = (fr, f = fmt) => Object.keys(MNAME).filter(k => fr.sum[k]).map(k => `${MNAME[k]} ${fr.sum[k].n} ท่อน ${f(fr.sum[k].l, 1)} ม.`).join(' ; ');
// ตารางแรงจุดแต่ละตำแหน่งบนคาน
const roofPtTable = (info, f = fmt) => `<table><thead><tr><th class="l">แนวคาน</th><th class="l">ตำแหน่ง (ม.): แรงจุด (กก.)</th><th>รวม (กก.)</th></tr></thead>${info.edges.map(e => `<tr><td class="l">${e.o === 'H' ? 'y' : 'x'}=${f(e.c, 2)}</td><td class="l" style="font-size:11px">${e.pts.map(p => `${e.o === 'H' ? 'x' : 'y'} ${f(p.s, 2)}: <b>${f(p.P)}</b>`).join(' ; ')}</td><td>${f(e.W)}</td></tr>`).join('')}</table>` + (info.frame.posts.length ? `<table><thead><tr><th class="l">เสาดั้งรับอกไก่ (ม.)</th><th>สูง (ม.)</th><th>แรง (กก.)</th><th class="l">ตั้งบน</th></tr></thead>${info.frame.posts.map(p => `<tr><td class="l">x ${f(p.x, 2)} , y ${f(p.y, 2)}</td><td>${f(p.H, 2)}</td><td>${f(p.P)}</td><td class="l${p.on ? '' : ' neg'}">${p.on ? `คานแนว ${(p.on === 'cross') === (p.o === 'H') ? `y=${f(p.y, 2)}` : `x=${f(p.x, 2)}`}` : '<b>ไม่มีคาน ต้องใส่คานขื่อ</b>'}</td></tr>`).join('')}</table>` : '');
const FRAME_NOTE = 'โครงหลังคาเหล็ก: แปรับน้ำหนักตามระยะแป ส่งลงจันทันเป็นคานช่วงเดียว (รวมปลายยื่น) จันทันส่งลงคานเป็นแรงจุดด้วยสมดุล ; จันทันจั่วพาดจากคานอะเสถึงอกไก่ อกไก่พาดระหว่างเสาดั้งเป็นคานช่วงเดียว ดั้งลงคานหลังคาเป็นแรงจุด ; ดั้งวางที่ปลายอกไก่และทุกคานที่ลอดใต้อกไก่ ห่างไม่เกินระยะที่กรอก ถ้าใต้ดั้งไม่มีคาน โปรแกรมเตือนให้ใส่คานขื่อรับ ; ปั้นหยา: จันทันสั้นส่งปลายบนลงตะเข้สัน ตะเข้สันส่งลงมุม (แบ่งคานสองตัวเท่ากัน) และดั้งที่ปลายอกไก่ ; น้ำหนักโครงคิดจากขนาดและความยาวเหล็กที่เลือก เฉลี่ยลงทั้งผืน (หรือใช้ค่า กก./ตร.ม. ที่กรอกเอง)';
const ROOF_NOTE = PRELIM + 'ตรวจโครงหลังคาแบบ WSD จาก DL+LL: แปดัดสองแกน (น้ำหนักแยกตามความลาด) ; จันทันและตะเข้สันรับดัด + อัด fa/Fa + fb/(Fb(1−fa/F′e)) ค้ำข้างด้วยแป ; อกไก่ดัดระหว่างดั้ง ค้ำข้างที่แนวจันทัน ; ดั้งรับแรงอัด ; แอ่นไม่เกิน L/360 (ปลายยื่น L/180) ; ไม่ได้ตรวจรอยเชื่อม/รอยต่อ แรงลม และจุดยึดหัวเสา';
// w = (วัสดุมุง + โครง)/cosθ [+ ฝ้า] + LL
const roofW = (info, cs, f = fmt) => `(${f(info.roof.cover)} + ${f(info.frameW, info.auto ? 1 : 0)})/${cs}${info.auto ? ' + ' + f(info.ceil) : ''} + ${f(info.LL)} = <b>${f(info.w, 1)}</b>`;
const kgOf = (info, k) => info.frame.sum[k].l * info.check[k].sec.w;
function roofChkTable(info, f = fmt) {
  return `<table><thead><tr><th class="l">ชิ้น</th><th class="l">ขนาด</th><th>น้ำหนัก (กก.)</th><th>หน่วยแรง</th><th>เฉือน</th><th>แอ่น</th><th>ผล</th></tr></thead>${Object.keys(MNAME).filter(k => info.check[k]).map(k => { const c = info.check[k]; return `<tr><td class="l">${MNAME[k]}</td><td class="l">${c.sec.name}</td><td>${f(kgOf(info, k))}</td><td class="${pass(c.rs)}">${f(c.rs, 2)}</td><td class="${pass(c.rv)}">${f(c.rv, 2)}</td><td class="${pass(c.rd)}">${f(c.rd, 2)}</td><td class="${c.ok ? '' : 'neg'}"><b>${c.ok ? 'ผ่าน' : 'ไม่ผ่าน'}</b></td></tr>`; }).join('')}</table>`;
}
// ตารางละเอียดสำหรับรายการคำนวณ (ตัวที่วิกฤตที่สุดของแต่ละชนิด)
function roofChkFull(info, f) {
  const z = (v, d = 0) => v ? f(v, d) : '-', c2 = (v, c) => `<td${c ? ` class="${c}"` : ''}>${v}</td>`;
  return `<table><thead><tr><th>ชิ้น</th><th>ขนาด</th><th>ยาวรวม (ม.)</th><th>น้ำหนัก (กก.)</th><th>ช่วง (ม.)</th><th>M (กก.·ม.)</th><th>อัด/ดึง (กก.)</th><th>fb / Fb</th><th>fa / Fa</th><th>รวม ≤ 1</th><th>แอ่น / ยอมให้ (ซม.)</th><th>ผล</th></tr></thead>${Object.keys(MNAME).filter(k => info.check[k]).map(k => { const c = info.check[k];
    return `<tr>${c2(MNAME[k], 'l')}${c2(c.sec.name, 'l')}${c2(f(info.frame.sum[k].l, 1))}${c2(f(kgOf(info, k)))}${c2(f(c.L, 2))}${c2(z(c.M))}${c2(c.T ? f(c.T) + ' ดึง' : c.N ? f(c.N) + ' อัด' : '-')}${c2(c.M ? `${f(c.fb)} / ${f(c.Fb)}${c.fby ? `<br>แกนรอง ${f(c.fby)} / ${f(c.Ft)}` : ''}` : '-')}${c2(c.T ? `${f(c.ft)} / ${f(c.Ft)}` : c.N ? `${f(c.fa)} / ${f(c.Fa)}` : '-')}${c2(f(c.rs, 2), pass(c.rs))}${c2(c.def ? `${f(c.def.y, 2)} / ${f(c.def.lim, 2)}` : '-', pass(c.rd))}${c2(c.ok ? 'ผ่าน' : '<b>ไม่ผ่าน</b>', c.ok ? '' : 'neg')}</tr>`; }).join('')}<tr><td class="l" colspan="3"><b>รวม</b></td><td><b>${f(info.steelKg)}</b></td><td class="l" colspan="8">÷ พื้นที่ลาด ${f(info.areaSlope, 1)} ตร.ม. = <b>${f(info.frameW, 1)}</b> กก./ตร.ม.</td></tr></table><p class="small">Fy = ${f(info.roof.fy)} ksc ; ${ROOF_NOTE}</p>`;
}
function roofCalc(info) {
  const q = info.roof;
  return `${esc(info.kind)}<br>สูงจากหลังคานถึงสัน ${fmt(info.rise, 2)} ม. ; พื้นที่ลาด ${fmt(info.areaSlope, 1)} ตร.ม. (ราบ ${fmt(info.area, 1)})<br>w = ${roofW(info, `cos ${+q.slope.toFixed(1)}°`)} กก./ตร.ม. พื้นที่ราบ${info.auto ? `<br>เหล็กโครง ${fmt(info.steelKg)} กก. = <b>${fmt(info.frameW, 1)}</b> กก./ตร.ม. ลาด` : ''}`
    + (info.frame ? `<br>โครง: ${memTxt(info.frame)}` : '') + (info.edges.length ? `<br>ลงคาน ${info.frame ? '' : '(กก./ม.) '}${esc(roofEdgeTxt(info))}<br>รวมลงคาน <b>${fmt(info.assigned)}</b> กก.` : '');
}

function lineOfBeam(id) { return S.res && S.res.lines.find(l => l.beams.some(b => b.id === id)); }

function diagramSvg(ln) {
  const pts = E.diagram(ln); if (!pts) return '';
  const W = 390, pad = 26, H1 = 70, x0 = ln.s0, x1 = ln.s1, sc = (W - 2 * pad) / (x1 - x0);
  const X = x => pad + (x - x0) * sc;
  const Mmax = Math.max(1, ...pts.map(p => Math.abs(p.M))), Vmax = Math.max(1, ...pts.map(p => Math.abs(p.V)));
  const panel = (title, key, mx, yoff, down) => {
    let d = '', lab = '';
    const y0 = yoff + 18 + H1 / 2;
    pts.forEach((p, i) => { const y = y0 + (down ? 1 : -1) * p[key] / mx * (H1 / 2 - 8); d += (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + y.toFixed(1); });
    let o = `<text x="4" y="${yoff + 10}" font-size="11" font-weight="700">${title}</text><line x1="${pad}" y1="${y0}" x2="${W - pad}" y2="${y0}" stroke="#889"/>`;
    o += `<path d="${d}" fill="none" stroke="#c0392b" stroke-width="1.6"/>`;
    // ค่าที่จุดสำคัญ: ที่จุดรองรับและค่าสูงสุดเฉพาะที่
    const seen = [];
    const put = (x, val) => { if (Math.abs(val) < 0.02 * mx) return; if (seen.some(s => Math.abs(s - x) < 0.6 / sc * 10)) return; seen.push(x); const y = y0 + (down ? 1 : -1) * val / mx * (H1 / 2 - 8); o += `<circle cx="${X(x)}" cy="${y}" r="2" fill="#c0392b"/><text x="${X(x)}" y="${y + (val >= 0 === down ? 11 : -4)}" font-size="9.5" text-anchor="middle">${fmt(val)}</text>`; };
    ln.sol.elems.forEach(el => {
      const seg = pts.filter(p => p.x >= el.x0 - 1e-9 && p.x <= el.x1 + 1e-9);
      let mxp = seg[0], mnp = seg[0]; seg.forEach(p => { if (p[key] > mxp[key]) mxp = p; if (p[key] < mnp[key]) mnp = p; });
      if (key === 'M') { put(mxp.x, mxp.M); put(mnp.x, mnp.M); }
      else { put(el.x0, seg[0].V); put(el.x1, seg[seg.length - 1].V); }
    });
    return o;
  };
  let o = `<svg class="dg" viewBox="0 0 ${W} ${2 * H1 + 128}" width="100%">`;
  // คานและจุดรองรับ
  const yb = 50;
  // น้ำหนักแผ่ (UDL): แถบสี่เหลี่ยมวางบนคานพร้อมลูกศรลงตลอดช่วง สูงตามขนาด w ; ช่วงติดกันที่ w เท่ากันรวมเป็นแถบเดียว
  const runs = [];
  ln.sol.elems.forEach(el => { const last = runs[runs.length - 1]; if (last && Math.abs(last.w - el.w) < 0.5 && Math.abs(last.dw) < 0.5 && Math.abs(el.dw) < 0.5 && Math.abs(last.x1 - el.x0) < 1e-6) last.x1 = el.x1; else runs.push({ x0: el.x0, x1: el.x1, w: el.w, dw: el.dw }); });
  runs.forEach(u => { u.w2 = u.w + u.dw; u.pk = Math.abs(u.w2) > Math.abs(u.w) ? u.w2 : u.w; });   // w2 = ค่าที่ปลายขวา (แรงแบบเอียง)
  const wmax = Math.max(1, ...runs.map(u => Math.abs(u.pk))), yOf = w => yb - 3 - (7 + 9 * Math.abs(w) / wmax), uTop = u => yOf(u.pk);
  runs.forEach(u => { if (Math.abs(u.pk) < 0.5) return; const a = X(u.x0), b = X(u.x1), t = yOf(u.w), t2 = yOf(u.w2);
    o += `<path d="M${a} ${yb - 3} L${a} ${t} L${b} ${t2} L${b} ${yb - 3}z" fill="#fbe3d0" stroke="none"/><line x1="${a}" y1="${t}" x2="${b}" y2="${t2}" stroke="#b5651d" stroke-width="1.2"/>`;
    const nA = Math.max(1, Math.round((b - a) / 11)); for (let i = 0; i <= nA; i++) { const x = a + 2 + (b - a - 4) * i / nA;
      o += `<line x1="${x}" y1="${t + (t2 - t) * (x - a) / (b - a)}" x2="${x}" y2="${yb - 5}" stroke="#b5651d" stroke-width="0.8"/><path d="M${x} ${yb - 2.5} l-2.2 -4 h4.4z" fill="#b5651d"/>`; } });
  o += `<line x1="${X(x0)}" y1="${yb}" x2="${X(x1)}" y2="${yb}" stroke="#222" stroke-width="4"/>`;
  ln.reactions.forEach(r => { o += `<path d="M${X(r.s)} ${yb + 2} l-6 11 h12z" fill="${r.type === 'col' ? '#222' : '#fff'}" stroke="#222"/><text x="${X(r.s)}" y="${yb + 24}" font-size="9.5" text-anchor="middle" fill="${r.R < 0 ? '#c00' : '#0a5'}">${fmt(r.R)}</text>`; });
  // แรงจุด (เช่น คานฝากที่วางบนคานนี้) : ลูกศรพร้อมขนาดแรง
  const pxs = [];
  const ptsP = [...(ln.points || [])].sort((a, b) => a.s - b.s);
  ptsP.forEach((p, k) => { const x = X(p.s), up = p.P < 0;
    if (p.roof) {   // แรงจุดจากจันทัน: ลูกศรเล็ก แสดงตัวเลขเมื่อมีที่พอ
      const gap = Math.min(k ? x - X(ptsP[k - 1].s) : 99, k < ptsP.length - 1 ? X(ptsP[k + 1].s) - x : 99), tx = Math.min(W - 10, Math.max(10, x));
      o += `<line x1="${x}" y1="${yb - 32}" x2="${x}" y2="${yb - 6}" stroke="#1a5fb4" stroke-width="1.1"/><path d="M${x} ${up ? yb - 34 : yb - 3} l-2.6 ${up ? 5 : -5} h5.2z" fill="#1a5fb4"/>` + (gap > 22 ? `<text x="${tx}" y="${yb - 36}" font-size="8.5" text-anchor="middle" fill="#1a5fb4">${fmt(p.P)}</text>` : '');
      return;
    }
    pxs.push(x);
    const nb = k > 0 && x - X(ptsP[k - 1].s) < 60, na = k < ptsP.length - 1 && X(ptsP[k + 1].s) - x < 60;
    const anc = x > W - 30 ? 'end' : x < 30 ? 'start' : na ? 'end' : nb ? 'start' : 'middle', tx = anc === 'end' ? x + 4 : anc === 'start' ? x - 4 : x;
    o += `<line x1="${x}" y1="${yb - 34}" x2="${x}" y2="${yb - 4}" stroke="#1a5fb4" stroke-width="1.8"/>`
      + (up ? `<path d="M${x} ${yb - 36} l-4 7 h8z" fill="#1a5fb4"/>` : `<path d="M${x} ${yb - 3} l-4 -7 h8z" fill="#1a5fb4"/>`)
      + `<text x="${Math.min(W - 2, Math.max(2, tx))}" y="${yb - 37}" font-size="9.5" font-weight="700" text-anchor="${anc}" fill="#1a5fb4">P=${fmt(Math.abs(p.P))}</text>`; });
  runs.forEach(u => { if (Math.abs(u.pk) < 0.5) return; const a = X(u.x0), b = X(u.x1);
    const wt = Math.abs(u.dw) < 0.5 ? fmt(u.w) : `${fmt(u.w)}→${fmt(u.w2)}`;
    for (const txt of ['w=' + wt, wt]) { const tw = 2.65 * txt.length;
      const c = [0.5, 0.3, 0.7, 0.2, 0.8, 0.15, 0.85].map(f => a + f * (b - a)).find(c => c - tw >= a - 2 && c + tw <= b + 2 && pxs.every(px => px < c - tw - 3 || px > c + tw + 3));
      if (c != null) { o += `<text x="${c}" y="${uTop(u) - 2.5}" font-size="9.5" text-anchor="middle" stroke="#fff" stroke-width="2.5" paint-order="stroke" fill="#8a4a12">${txt}</text>`; break; } } });
  o += panel('แรงเฉือน V (กก.)', 'V', Vmax, 82, false);
  o += panel('โมเมนต์ M (กก.·ม.) ท้องคานดึง=ลง', 'M', Mmax, 82 + H1 + 22, true);
  o += '</svg>';
  return o;
}

// แรงจุดบนคานของชั้นนี้ เรียงตามแนวคาน (จันทันรวมเป็นบรรทัดเดียวต่อแนว)
function pointTable(r) {
  let rows = ''; const td = (v, l) => `<td${l ? ' class="l"' : ''}>${v}</td>`;
  r.lines.forEach(ln => { const ax = ln.dir === 'H' ? 'x' : 'y', nm = `${ln.dir === 'H' ? 'y' : 'x'}=${fmt(ln.c, 2)}`, one = [...ln.points].filter(p => !p.roof).sort((a, b) => a.s - b.s), raf = ln.points.filter(p => p.roof);
    const at = s => { const b = ln.beams.find(b => s >= b.s0 - 1e-3 && s <= b.s1 + 1e-3); return b ? b.id : ''; }, row = (id, pos, src, P, ids) => { rows += `<tr class="clk" data-beam="${esc(id)}">${td(esc(ids || id), 1)}${td(nm, 1)}${td(pos, 1)}${td(esc(src), 1)}${td(`<b>${fmt(P)}</b>`)}</tr>`; };
    one.forEach(p => { const c = r.lines.find(l => l.name === p.from); row(p.bm || at(p.s), `${ax} ${fmt(p.s, 2)}`, p.post || p.user || p.ext ? p.from : c ? `คาน ${c.beams.map(b => b.id).join(', ')}` : p.from, p.P); });
    [...new Set(raf.map(p => p.from))].forEach(f => { const q = raf.filter(p => p.from === f); row(q[0].bm, `${q.length} จุด`, `จันทัน ${f} (มากสุด ${fmt(Math.max(...q.map(p => p.P)))})`, q.reduce((n, p) => n + p.P, 0), [...new Set(q.map(p => p.bm))].join(', ')); }); });
  const off = r.roofs.filter(q => q.roof.load === false && q.frame).map(q => q.roof.name);
  return (rows ? `<h3>แรงจุดบนคาน (point load)</h3><table><tr><th class="l">คาน</th><th class="l">แนว</th><th class="l">ตำแหน่ง (ม.)</th><th class="l">มาจาก</th><th>P (กก.)</th></tr>${rows}</table><div class="note">คลิกแถวเพื่อเลือกคานและดูแผนภาพ M, V ; แรงจันทันแต่ละจุดดูได้ที่หลังคาในแท็บ “รายการที่เลือก”</div>` : '')
    + (off.length ? `<div class="warn">หลังคา ${esc(off.join(', '))} ตั้งเป็น “ไม่คิดน้ำหนัก (แสดงรูปอย่างเดียว)” จันทันและเสาดั้งจึงไม่ถ่ายแรงลงคาน ถ้าต้องการให้ถ่ายแรง คลิกหลังคาแล้วเปลี่ยน “คิดน้ำหนักลงคาน” เป็น “คิด”</div>` : '');
}
function renderResults() {
  const r = S.res, el = $('#tab-results'); if (!r) { el.innerHTML = ''; return; }
  let h = '';
  if (r.lost > 0.5) h += `<div class="warn lost"><b>⚠ น้ำหนัก${E.lostWhat(r)}หาย ${fmt(r.lost)} กก.</b> ขอบ${E.lostWhat(r)}หรือเสาดั้งไม่มีคานรับ แรงในคานและเสาน้อยกว่าจริง ห้ามนำผลไปใช้จนกว่าจะใส่คาน</div>`;
  // คำเตือน: คลิกแล้วพาไปดูในผัง ; ชั้นอื่นที่มีคำเตือนแสดงเป็นลิงก์ไปชั้นนั้น
  const wh = (w, ref, k) => ref ? `<button class="warn" data-w="${k}">⚠ ${esc(w)} <u>ดูในผัง</u></button>` : `<div class="warn">⚠ ${esc(w)}</div>`;
  h += S.bres.warnings.map((w, i) => wh(w, S.bres.refs[i], 'b' + i)).join('');
  h += S.bres.levels.map((q, i) => i !== S.lv && q.warnings.length ? `<button class="warn" data-wlv="${i}">⚠ ${esc(lvLabel(q.name))} มีคำเตือน ${q.warnings.length} รายการ <u>ไปที่ชั้นนี้</u></button>` : '').join('');
  if (r.warnings.length) h += r.warnings.map((w, i) => wh(w, r.refs[i], 'l' + i)).join('');
  else h += `<div class="ok">สมดุลแรง: น้ำหนักทั้งหมด ${fmt(r.totalExternal)} กก. = แรงที่เสา ${fmt(r.totalReact)} กก.</div>`;
  const selBeam = S.sel && S.sel.t === 'beam' ? S.model.beams[S.sel.i] : null;
  const ln = selBeam ? lineOfBeam(selBeam.id) : null;
  if (ln && ln.sol) {
    h += `<h3>แผนภาพแนวคาน ${esc(ln.name)}</h3><div class="note">หน่วยคาน: น้ำหนักบรรทุก กก./ม. (บนคาน) · ปฏิกิริยา กก. (ใต้คาน, สามเหลี่ยมทึบ = เสา, โปร่ง = คานรองรับ)</div>${diagramSvg(ln)}`;
  } else h += '<p class="note">คลิกคานในผังเพื่อดูแผนภาพ M, V ของแนวคานนั้น</p>';
  const stl = r.beams.filter(b => b.steel);
  if (stl.length) h += `<h3>ตรวจคานเหล็กรูปพรรณ (WSD) เบื้องต้น</h3><table><tr><th class="l">คาน</th><th class="l">หน้าตัด</th><th>ดัด</th><th>เฉือน</th><th>แอ่น</th><th>ผล</th></tr>${stl.map(b => { const q = b.steel; return `<tr class="clk" data-beam="${esc(b.id)}"><td class="l">${esc(b.id)}</td><td class="l">${q.sec.name}</td><td class="${pass(q.rb)}">${fmt(q.rb, 2)}</td><td class="${pass(q.rv)}">${fmt(q.rv, 2)}</td><td class="${pass(q.rd)}">${fmt(q.rd, 2)}</td><td class="${q.ok ? '' : 'neg'}"><b>${q.ok ? 'ผ่าน' : 'ไม่ผ่าน'}</b></td></tr>`; }).join('')}</table><div class="note">ตัวเลข = ค่าจริง / ค่าที่ยอมให้ (ไม่เกิน 1.00)</div>`;
  const hasP = r.stack.some(c => c.P);
  const multi = S.bld.levels.length > 1, top = S.lv === S.bld.levels.length - 1, base = S.lv === 0;
  h += `<h3>แรงในเสา ${esc(lvLabel(r.name))} (service, กก.)</h3><table><tr><th class="l">เสา</th><th>จากคานชั้นนี้</th>${multi && !top ? '<th>จากชั้นบน</th>' : ''}<th>น้ำหนักเสา</th>${hasP ? '<th>ใส่เอง</th>' : ''}<th>รวม N</th><th>ตัน</th></tr>`;
  let sR = 0, sA = 0, sW = 0, sN = 0;
  r.stack.forEach(c => { sR += c.R; sA += c.above; sW += c.sw; sN += c.N;
    h += `<tr class="clk" data-col="${esc(c.col.id)}"><td class="l">${esc(c.col.id)}</td><td class="${c.R < 0 ? 'neg' : ''}">${fmt(c.R)}</td>${multi && !top ? `<td>${c.above ? fmt(c.above) : '-'}</td>` : ''}<td>${c.sw ? fmt(c.sw) : '-'}</td>${hasP ? `<td>${c.P ? fmt(c.P) : '-'}</td>` : ''}<td><b>${fmt(c.N)}</b></td><td>${fmt(c.N / 1000, 2)}</td></tr>`; });
  h += `<tr><td class="l"><b>รวม</b></td><td><b>${fmt(sR)}</b></td>${multi && !top ? `<td><b>${fmt(sA)}</b></td>` : ''}<td><b>${fmt(sW)}</b></td>${hasP ? `<td><b>${fmt(r.stack.reduce((s, c) => s + c.P, 0))}</b></td>` : ''}<td><b>${fmt(sN)}</b></td><td><b>${fmt(sN / 1000, 2)}</b></td></tr></table>`;
  h += `<div class="note">${base ? 'ชั้นล่างสุด: N คือแรงลงฐานราก (เสาตอม่อ)' : 'N ส่งต่อลงเสาชั้นล่างที่ตำแหน่งเดียวกัน'}${r.height ? ` · น้ำหนักเสาคิดจากความสูง ${fmt(r.height, 2)} ม.` : ' · ไม่ได้กำหนดความสูงชั้น จึงไม่คิดน้ำหนักเสา'}</div>`;
  if (r.ext.length) h += `<div class="note">เสาชั้นบนที่ตั้งบนคานชั้นนี้ (แรงจุดลงคาน): ${r.ext.map(e => `${esc(e.src.col.id)} ${fmt(e.P)} กก.`).join(', ')}</div>`;
  if (multi) h += `<div class="note">แรงลงฐานรากทั้งอาคาร ${fmt(S.bres.footing)} กก. (${fmt(S.bres.footing / 1000, 2)} ตัน) · ตารางเสาทุกชั้นอยู่ในรายการคำนวณและไฟล์ CSV</div>`;
  h += `<h3>แรงภายในสูงสุดตามกลุ่มคาน</h3><table><tr><th class="l">กลุ่ม</th><th>M+ (กก.·ม.)</th><th>M− (กก.·ม.)</th><th>V (กก.)</th><th class="l">คาน</th></tr>`;
  Object.values(r.groups).sort((a, b) => String(a.name).localeCompare(String(b.name), 'en', { numeric: true })).forEach(g => {
    h += `<tr><td class="l"><span style="color:${groupColor(g.name)}">■</span> <b>${esc(g.name)}</b></td><td>${fmt(g.mp)}</td><td>${fmt(g.mn)}</td><td>${fmt(g.v)}</td><td class="l" style="font-size:11px">${esc(g.members.join(', '))}</td></tr>`;
  });
  h += '</table><div class="note">ค่า M, V เป็นค่าสูงสุดของทุกช่วงในกลุ่มเดียวกัน (envelope) ใช้ออกแบบเหล็กเสริม ค่า M− คือโมเมนต์ลบ (ที่เสา/ปลายยื่น)</div>';
  h += `<h3>รายคาน</h3><table><tr><th class="l">คาน</th><th>กลุ่ม</th><th>ยาว</th><th>w สูงสุด</th><th>M+</th><th>M−</th><th>V</th></tr>`;
  r.beams.forEach(b => { h += `<tr class="clk ${selBeam && selBeam.id === b.id ? 'sel' : ''}" data-beam="${esc(b.id)}"><td class="l">${esc(b.id)}</td><td>${esc(b.group)}</td><td>${fmt(b.s1 - b.s0, 2)}</td><td>${fmt(b.wMax)}</td><td>${fmt(b.mp)}</td><td>${fmt(b.mn)}</td><td>${fmt(b.v)}</td></tr>`; });
  h += '</table>';
  h += pointTable(r);
  h += `<h3>น้ำหนักจากพื้น</h3><table><tr><th class="l">พื้น</th><th>หนา (ซม.)</th><th>DL</th><th>LL</th><th class="l">การถ่ายน้ำหนัก</th><th>ลงคาน (กก.)</th></tr>`;
  r.slabs.forEach(s => { h += `<tr><td class="l">${esc(s.slab.name)}</td><td>${s.customDL ? '-' : fmt(s.t * 100, 1)}</td><td>${fmt(s.DL)}${s.customDL ? '*' : ''}</td><td>${fmt(s.LL)}</td><td class="l" style="font-size:11.5px">${esc(s.kind)}</td><td>${fmt(s.assigned)}</td></tr>`; });
  h += '</table><div class="note">DL, LL หน่วย กก./ตร.ม. ; * = DL กำหนดเอง</div>';
  if (r.roofs.length) h += `<h3>น้ำหนักจากหลังคา</h3><table><tr><th class="l">หลังคา</th><th>w (กก./ตร.ม.)</th><th class="l">การถ่ายน้ำหนัก (กก./ม.)</th><th>ลงคาน (กก.)</th></tr>${r.roofs.map(q => `<tr class="clk" data-roof="${esc(q.roof.name)}"><td class="l">${esc(q.roof.name)}</td><td>${fmt(q.w, 1)}</td><td class="l" style="font-size:11.5px">${esc(q.kind)}<br>${esc(roofEdgeTxt(q))}</td><td>${fmt(q.assigned)}</td></tr>`).join('')}</table>`;
  h += '<div class="note">สมมติฐาน: คานต่อเนื่อง EI คงที่ ฐานรองรับแนวดิ่งแข็ง บรรทุกเต็มทุกช่วง (ไม่สลับ LL) ไม่คิดแรงบิดจากคานยื่น</div>';
  el.innerHTML = h;
  el.querySelectorAll('[data-w]').forEach(b => b.onclick = () => goMark((b.dataset.w[0] === 'b' ? S.bres : S.res).refs[+b.dataset.w.slice(1)]));
  el.querySelectorAll('[data-wlv]').forEach(b => b.onclick = () => switchLevel(+b.dataset.wlv));
  el.querySelectorAll('[data-beam]').forEach(tr => tr.onclick = () => { const i = S.model.beams.findIndex(b => b.id === tr.dataset.beam); if (i >= 0) { S.sel = { t: 'beam', i }; update(); } });
  el.querySelectorAll('[data-roof]').forEach(tr => tr.onclick = () => { const i = S.model.roofs.findIndex(b => b.name === tr.dataset.roof); if (i >= 0) { S.sel = { t: 'roof', i }; setTab('props'); update(); } });
  el.querySelectorAll('[data-col]').forEach(tr => tr.onclick = () => { const i = S.model.columns.findIndex(b => b.id === tr.dataset.col); if (i >= 0) { S.sel = { t: 'col', i }; update(); } });
}

const HELP = `<div class="help"><h3>เริ่มต้นใช้งาน</h3><ol>
<li>เริ่มงานใหม่: เมนู <b>ไฟล์ → ใหม่</b> กรอกระยะช่วงเสา เช่น <code>4 3.5 4</code> หรือ <code>3@4</code> แล้วกด “สร้างผัง” จะได้กริด เสา และคานทันที ; ดูตัวอย่างที่ <b>ไฟล์ → โหลดตัวอย่าง…</b></li>
<li><b>คัดลอก / ย้าย / กลับด้าน</b>: เลือกชิ้นงาน (หรือลากกรอบเลือกหลายชิ้น) แล้วใช้ช่องด้านล่างของแท็บ “รายการที่เลือก” ส่วนที่ทับของเดิมจะไม่สร้างซ้ำ</li>
<li><b>คำเตือน</b>: ตัวเลขสีส้มที่แท็บ “ผลลัพธ์” คือจำนวนคำเตือนทั้งอาคาร คลิกคำเตือนเพื่อไปดูจุดนั้นในผัง (กรอบ/วงสีแดง)</li>
<li>กด <b>+ คาน</b> (วาดยาวผ่านเสา/คานขวางได้ โปรแกรมแบ่งเป็นช่วงที่จุดนั้นให้ และไม่สร้างซ้ำทับคานเดิม คานเดิมแบ่งได้ด้วยปุ่ม “แบ่งที่จุดตัด”) คลิกจุดเริ่มและจุดจบ (คานเอียงจะถูกจัดให้ตรงแนวนอน/แนวตั้งอัตโนมัติ) คานยาวที่ต้องการแบ่งชื่อกลุ่ม ให้วาดเป็นหลายท่อนต่อกัน หรือใช้ปุ่ม “แบ่งคานตรงกลาง”</li>
<li>กด <b>+ เสา</b> แล้วคลิกตำแหน่งเสา (จะ snap เข้าจุดกริด/ปลายคาน) ขนาดเสาแก้ได้ในแท็บ “รายการที่เลือก” เสาต้นถัดไปจะใช้ขนาดเดียวกับต้นล่าสุด</li>
<li>ผังวาดคานกว้างตามขนาด b จริง และเสาตามขนาดจริง เลือก <b>สีคาน</b> ในเมนู “แสดงค่า”: ตามกลุ่ม หรือตามขนาด b×h (ดูคำอธิบายสีที่มุมขวาบนของผัง)</li>
<li>เมนู <b>แสดงค่า</b> เปิด/ปิดค่าบนผังทีละอย่าง: แรงเสา (กก.), M+ และ M− (กก.·ม.), V แรงเฉือนสูงสุด (กก.), w น้ำหนักแผ่สูงสุดบนคาน (กก./ม.) ปุ่ม “ซ่อนทั้งหมด” ปิดทุกค่า</li>
<li>ป้ายชื่อและตัวเลขในผังจัดวางอัตโนมัติไม่ให้ซ้อนกัน ถ้าที่ไม่พอจะซ่อนค่าแรงบางคาน (มีแจ้งที่มุมซ้ายบน) ซูมเข้าเพื่อดู หรือดูครบในแท็บ “ผลลัพธ์”</li>
<li>กด <b>+ พื้น</b> แล้วคลิกมุมสองมุม เลือกชนิดพื้นและทิศพาดที่แท็บ “รายการที่เลือก” <i>ทิศพาดคือทิศที่แผ่นสำเร็จรูปวางพาด</i> กำหนดความหนาพื้นตั้งต้นในแท็บ “ข้อมูลทั่วไป” และแก้เป็นรายแผ่นได้ DL = ความหนา × คอนกรีต + วัสดุปูผิว/ฝ้า</li>
<li><b>เลือกหลายรายการ</b>: Shift+คลิก (หรือ Ctrl+คลิก) เพิ่ม/เอาออกทีละชิ้น, Shift+ลากกรอบ: ลากไปทางขวา = เลือกเฉพาะที่อยู่ในกรอบทั้งชิ้น ลากไปทางซ้าย = แตะกรอบก็เลือก, Ctrl+A เลือกทั้งหมด แล้วแก้กลุ่ม/ขนาดคาน ผนัง ขนาดเสา ความหนาพื้น หรือลบพร้อมกันในแท็บ “รายการที่เลือก” ในคานเดี่ยวมีปุ่มเลือกทุกคานกลุ่มเดียวกัน/ขนาดเดียวกัน</li>
<li><b>ลากย้าย</b> (เครื่องมือ “เลือก”): ลากเสาเพื่อย้าย, ลากปลายคานเพื่อยืด/หดคาน (คานนอนเลื่อนแนว x คานตั้งเลื่อนแนว y) ตำแหน่งจะ snap เข้ากริด/ปลายคาน/เสา คานที่เลือกมีจุดจับสีขาวที่ปลาย ลากได้แม้อยู่ใต้เสา ตรงมุมที่คานชนกันจะเลือกคานตามทิศที่ลาก กด Esc ระหว่างลากเพื่อยกเลิก ย้อนกลับได้ด้วย Ctrl+Z<br><small>ย้ายเฉพาะชิ้นที่ลาก คาน/เสาที่ต่ออยู่ไม่ขยับตาม</small></li>
<li><b>ใส่แรงเอง</b>: เลือกคาน แล้วกด “+ แรงจุด P” หรือ “+ แรงแผ่บางช่วง w” ในแท็บ “รายการที่เลือก” ระยะวัดจากปลายซ้าย/ปลายบนของคาน ; เลือกเสาแล้วกรอก “แรงที่ใส่เองลงหัวเสา P” ; ค่าบวก = กดลง ค่าลบ = ยกขึ้น แสดงเป็นสีน้ำเงินในผัง</li>
<li><b>หลังคา</b>: ไปที่ชั้นที่มีคานรับหลังคา กด <b>+ หลังคา</b> แล้วคลิกมุมสองมุมบนแนวคาน เลือกทรง (จั่ว ปั้นหยา เพิงหมาแหงน) ความลาด ชายคา และวัสดุมุงที่แท็บ “รายการที่เลือก” น้ำหนักจะลงคานให้เอง วิธีลงคานมี 2 แบบ: <b>แบ่งพื้นที่ (เร็ว)</b> ลงเป็นแรงแผ่ หรือ <b>โครงหลังคาเหล็ก</b> กรอกระยะแป จันทัน และเสาดั้ง เลือกขนาดเหล็กแต่ละชิ้น (หรือกด “เลือกขนาดเบาสุดที่ผ่านทุกชิ้น”) โปรแกรมวางโครง คิดน้ำหนักโครงจากเหล็กจริง ตรวจหน้าตัด และลงเป็นแรงจุดตามตำแหน่งจันทันและเสาดั้งรับอกไก่ (กรอบสี่เหลี่ยมเขียวในผัง สีแดง = ดั้งลอย ต้องใส่คานขื่อรับ สีเทา = ไม่คิดน้ำหนัก) ดูแรงจุดทั้งหมดที่ตาราง “แรงจุดบนคาน” ในแท็บผลลัพธ์ ถ้าเคยใส่น้ำหนักหลังคาเป็นพื้นหรือน้ำหนักเพิ่มไว้แล้ว ให้เลือก “ไม่คิด (แสดงรูปอย่างเดียว)” หรือลบของเดิมออก</li>
<li><b>3 มิติ</b>: กดปุ่ม <b>3 มิติ</b> ดูทั้งอาคาร ลาก = หมุน, Shift+ลาก = เลื่อน, ลูกกลิ้ง = ซูม, คลิกชิ้นงานเพื่อแก้ค่า <b>Solid / Solid + เส้น / เส้น (Analysis)</b> สลับชิ้นงานขนาดจริงกับแบบจำลองเส้นแกน (จุดแดง = เสารองรับ เขียว = วางบนคานอื่น), <b>Diagram</b> แสดง M, V, น้ำหนัก หรือแรงในเสา N ในโมเดล (M วาดด้านรับแรงดึง M+ ลงล่าง) ปรับความสูงด้วยแถบ “ขนาด”, ช่องติ๊กปิด/เปิดชิ้นส่วนแต่ละชนิด, เลื่อน “แยกชั้น” เพื่อดูทีละชั้น และ “บันทึกภาพ” เป็น PNG ; ชั้นที่ไม่ได้กรอกความสูงจะวาดสูง 3 ม. (ชั้นล่างสุด 1 ม.)</li>
<li>ดูผลที่แท็บ “ผลลัพธ์” คลิกคานเพื่อดูแผนภาพ M, V</li>
<li><b>หลายชั้น</b>: แท็บชั้นเหนือผัง (ดับเบิลคลิกเปลี่ยนชื่อ) “+ ชั้นใหม่” คัดลอกเสาจากชั้นบนสุด “⧉ คัดลอกชั้นนี้” คัดลอกทั้งชั้น ; ความสูงชั้นและการเลื่อน/ลบชั้นอยู่ในแท็บข้อมูลทั่วไป ; เสาต่อกันด้วยตำแหน่ง เสาชั้นบนที่ไม่มีเสารองรับเป็นแรงจุดลงคาน (ลูกศรสีส้ม)</li>
<li>กด <b>ข้อมูลโครงการ</b> เปิดหน้าเต็มจอ กรอกชื่อโครงการ เจ้าของ สถานที่ วิศวกร วันที่ fc' เหล็กเสริม มาตรฐานอ้างอิง และเลือกรายการ Loading Condition ที่จะแสดงในรายการคำนวณ (Esc = ปิด)</li>
<li>กด <b>รายการคำนวณ</b> เปิดเอกสารในแท็บใหม่ (ข้อมูล/สมมติฐาน, ผัง, น้ำหนักพื้น, น้ำหนักบนคาน, M-V ทุกแนวตามลำดับคำนวณ, สรุปตามกลุ่ม, แรงเสา, ตรวจสมดุล, ช่องลงชื่อ) แล้วกด “พิมพ์ / บันทึก PDF” เลือก “Save as PDF” กระดาษ A4 — ค่าในผังของเอกสารใช้ปุ่ม “แสดงค่า” ตามที่ตั้งไว้ (ถ้าเบราว์เซอร์บล็อกหน้าต่างใหม่ ให้อนุญาต pop-up)</li></ol>
<h3>หลักการคำนวณ</h3><ul>
<li>พื้นสำเร็จรูป: คานที่รับปลายแผ่นแต่ละข้างได้ w·L/2 คานที่ขนานทิศพาดไม่ได้รับ</li>
<li>พื้นหล่อในที่สองทาง: ด้านสั้น w·lx/3 ด้านยาว (w·lx/3)(3−m²)/2 ; ly/lx ≥ 2 ทางเดียว w·L/2<br><small>ค่านี้คือน้ำหนักแผ่สม่ำเสมอเทียบเท่าที่ให้ M เท่ากับน้ำหนักสามเหลี่ยม/สี่เหลี่ยมคางหมูจริง โปรแกรมใช้ค่าเดียวกันคิด V และแรงลงเสาด้วย (เหมือนการคิดมือ) จึงได้แรงรวมมากกว่าน้ำหนักพื้นจริง เช่น พื้นจัตุรัส +33% เป็นค่าเผื่อด้านปลอดภัย</small></li>
<li>หลังคา: w = (วัสดุมุง + โครง)/cosθ + LL ; จั่วและเพิงหมาแหงนลงคานที่ขนานสันตามความกว้างรับน้ำหนักรวมชายคา ; ปั้นหยาลงคาน 4 ด้านตามพื้นที่จริง แบ่งด้วยตะเข้สัน 45°: ด้านสั้นรูปสามเหลี่ยม ด้านยาวรูปคางหมู ยอด w·S/2 + ชายคา (แรงรวมเท่าน้ำหนักหลังคา)</li>
<li>${FRAME_NOTE}</li>
<li>${ROOF_NOTE}</li>
<li>เลือกคานแล้วเปลี่ยน <b>ชนิดคาน</b> เป็นเหล็กรูปพรรณได้ทีละตัวหรือหลายตัวพร้อมกัน ; ค่าตั้งต้นคิดเป็นคานช่วงเดียว ถ้ารอยต่อรับโมเมนต์ได้ให้ติ๊ก “ต่อเนื่อง”</li>
<li>${STEEL_NOTE}</li>
<li>ทุกคาน = น้ำหนักตัวคาน + ผนัง (ปิดได้เป็นรายคาน)</li>
<li>คานแนวเดียวกันที่ต่อชนกัน = คานต่อเนื่อง; คานที่ปลาย/กลางวางบนคานอื่นโดยไม่มีเสา ถือว่าวางบนคานนั้น (คำนวณก่อน แล้วส่งปฏิกิริยาเป็นแรงจุด)</li>
<li>จุดรองรับของแนวคาน = เสาบนแนวนั้น หรือจุดที่คานนั้นวางบนคานอื่น</li></ul>
<h3>ปุ่มลัด</h3><p><code>V</code> เลือก <code>B</code> คาน <code>C</code> เสา <code>S</code> พื้น <code>R</code> หลังคา <code>3</code> 3 มิติ <code>Esc</code> ยกเลิก <code>Delete</code> ลบ <code>Ctrl+S</code> บันทึก .json <code>Ctrl+Z</code> ย้อนกลับ <code>Ctrl+Y</code> / <code>Ctrl+Shift+Z</code> ทำซ้ำ ลูกกลิ้งเมาส์ = ซูม ลากพื้นหลัง = เลื่อนผัง</p>
<h3>ข้อจำกัดรุ่นนี้</h3><ul><li>เสาต่อกันระหว่างชั้นด้วยตำแหน่ง (x, y) ตรงกัน ไม่ใช้รหัส</li><li>ไม่สลับ LL, ไม่คิดแรงบิด/การทรุด/ความแข็งของเสา</li><li>ข้อมูลเก็บในเครื่อง (บันทึกอัตโนมัติใน browser) ใช้ปุ่ม “บันทึก .json” เพื่อเก็บไฟล์</li></ul></div>`;

function update() {
  S.bres = E.analyzeBuilding(S.bld); S.res = S.bres.levels[S.lv];
  draw(); renderLevels(); draw3d(); renderGeneral(); renderProps(); renderResults(); renderProject();
  $('#tab-help').innerHTML = HELP + `<p class="note">PlanBeam เวอร์ชัน ${VER.version} (อัปเดต ${VER.date}) · ดูประวัติการปรับปรุงใน CHANGELOG.md</p>`;
  const hints = { select: 'คลิกเพื่อเลือก · ลากเสาหรือปลายคานเพื่อย้าย · Shift+คลิก/Shift+ลากกรอบ = เลือกหลายรายการ · ลากพื้นหลังเพื่อเลื่อน · ลูกกลิ้ง = ซูม', beam: S.draft ? 'คลิกจุดจบของคาน (Esc ยกเลิก)' : 'คลิกจุดเริ่มต้นของคาน', column: 'คลิกตำแหน่งเสา', slab: S.draft ? 'คลิกมุมตรงข้ามของพื้น' : 'คลิกมุมแรกของพื้น', roof: S.draft ? 'คลิกมุมตรงข้ามของหลังคา' : 'คลิกมุมแรกของหลังคา บนแนวศูนย์กลางคานที่รับ (ชายคายื่นเพิ่มให้เอง)' };
  const hint = $('#hint'); hint.dataset.base = hints[S.tool]; if (!hint.classList.contains('flash')) hint.textContent = hints[S.tool];
  document.querySelectorAll('#tools button').forEach(b => b.classList.toggle('on', b.dataset.tool === S.tool));
  const nw = S.bres.levels.reduce((n, r) => n + r.warnings.length, 0), wb = $('#wBadge'); wb.hidden = !nw; wb.textContent = nw; wb.title = `คำเตือนทั้งอาคาร ${nw} รายการ`;
  renderStart();
  $('#btnUndo').disabled = !S.hist.length; $('#btnRedo').disabled = !S.redo.length;
}
function setTab(t) {
  S.tab = t;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  document.querySelectorAll('.tabc').forEach(c => c.hidden = c.id !== 'tab-' + t);
}
function setTool(t) { if (t !== 'select') close3d(); S.tool = t; S.draft = null; update(); }
function delSel() {
  const items = selItems(); if (!items.length) return;
  if (items.length > 1 && !confirm(`ลบ ${items.length} รายการที่เลือก? (ย้อนกลับได้ด้วย Ctrl+Z)`)) return;
  snapshot();
  items.slice().sort((a, b) => b.i - a.i).forEach(x => S.model[ARR[x.t]].splice(x.i, 1));   // ลบจาก index มากไปน้อย ไม่ให้ index เลื่อน
  S.sel = null; commit();
}

/* ---------- แบ่งคานที่จุดตัด ----------
 * วาดคาน a->q: ตัดส่วนที่ทับคานเดิมแนวเดียวกันทิ้ง แล้วแบ่งที่เสาและคานตั้งฉาก ; คืน index คานที่สร้าง */
function addBeamSplit(a, q) {
  const m = S.model, horiz = Math.abs(a[1] - q[1]) < 1e-9, c = horiz ? a[1] : a[0];
  const s0 = horiz ? Math.min(a[0], q[0]) : Math.min(a[1], q[1]), s1 = horiz ? Math.max(a[0], q[0]) : Math.max(a[1], q[1]);
  const pt = s => horiz ? [s, c] : [c, s], fwd = horiz ? q[0] >= a[0] : q[1] >= a[1];
  const spans = [];
  E.uncovered(m, horiz, c, s0, s1).forEach(([u, v]) => {
    const tmp = horiz ? { x1: u, y1: c, x2: v, y2: c } : { x1: c, y1: u, x2: c, y2: v };
    const cut = [u, ...E.splitPoints(m, tmp), v];
    for (let k = 0; k < cut.length - 1; k++) spans.push([cut[k], cut[k + 1]]);
  });
  if (!fwd) spans.reverse();   // เรียงตามทิศที่วาด
  if (!spans.length) return [];
  snapshot();
  return spans.map(([u, v]) => {
    const [p1, p2] = fwd ? [pt(u), pt(v)] : [pt(v), pt(u)];
    m.beams.push({ id: nextId('B', m.beams, 'id'), group: '-', x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] });
    return m.beams.length - 1;
  });
}
/* แบ่งคานที่มีอยู่ (index ที่ให้มา) ที่เสา/คานตั้งฉาก ; ชิ้นแรกใช้รหัส <เดิม>a, <เดิม>b, ... ; คืน index ใหม่ของทุกชิ้น */
function splitExisting(idx) {
  const m = S.model, plan = [];
  idx.forEach(i => { const b = m.beams[i]; const pts = E.splitPoints(m, b, i); if (pts.length) plan.push({ i, b, pts }); });
  if (!plan.length) return null;
  snapshot();
  const keep = new Set(idx.map(i => m.beams[i]));
  plan.sort((p, q) => q.i - p.i).forEach(({ i, b, pts }) => {
    const horiz = Math.abs(b.y1 - b.y2) < 1e-9, c = horiz ? b.y1 : b.x1, fwd = horiz ? b.x2 >= b.x1 : b.y2 >= b.y1;
    const s0 = horiz ? Math.min(b.x1, b.x2) : Math.min(b.y1, b.y2), s1 = horiz ? Math.max(b.x1, b.x2) : Math.max(b.y1, b.y2);
    let cut = [s0, ...pts, s1]; if (!fwd) cut = cut.reverse();
    const pt = s => horiz ? [s, c] : [c, s], base = b.id, parts = [];
    for (let k = 0; k < cut.length - 1; k++) {
      const [p1, p2] = [pt(cut[k]), pt(cut[k + 1])];
      const u = Math.min(cut[k], cut[k + 1]) - s0, v = Math.max(cut[k], cut[k + 1]) - s0;
      parts.push(Object.assign({}, b, { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] }, b.loads ? { loads: E.sliceLoads(b.loads, u, v, s1 - s0) } : {}));
    }
    m.beams.splice(i, 1, ...parts);
    parts.forEach((o, k) => { o.id = uniqueId(base + String.fromCharCode(97 + k), m.beams, 'id', o); keep.add(o); });
    keep.delete(b);
  });
  return m.beams.map((o, i) => keep.has(o) ? i : -1).filter(i => i >= 0);
}
function flash(msg) {   // ข้อความแจ้งชั่วคราวที่แถบคำแนะนำ แล้วกลับเป็นคำแนะนำปกติ
  const h = $('#hint'); h.textContent = msg; h.classList.add('flash'); clearTimeout(flash.t);
  flash.t = setTimeout(() => { h.classList.remove('flash'); h.textContent = h.dataset.base || ''; }, 2500);
}

/* ---------- เมาส์ ---------- */
function uniqueId(base, arr, key, self) {   // base ถ้ายังไม่ซ้ำ ไม่งั้นต่อท้าย -2, -3 ...
  const used = id => arr.some(a => a !== self && a[key] === id);
  if (!used(base)) return base; let n = 2; while (used(base + '-' + n)) n++; return base + '-' + n;
}
function idTaken(arr, key, id, self) { return arr.some(a => a !== self && String(a[key]) === String(id)); }
function nextId(prefix, arr, key) { let n = arr.length + 1; while (arr.some(a => a[key] === prefix + n)) n++; return prefix + n; }
function colName(x, y) {
  const g = S.model.grid, gx = g.x.find(a => Math.abs(a.v - x) < 1e-3), gy = g.y.find(a => Math.abs(a.v - y) < 1e-3);
  return gx && gy ? gx.n + gy.n : null;
}
function selectHit(h, add) {
  S.mark = null;
  if (add) { toggleSel(h.t, h.i); setTab('props'); }
  else { S.sel = { t: h.t, i: h.i }; setTab(S.tab === 'results' && h.t === 'beam' ? 'results' : 'props'); }   // แท็บผลลัพธ์มีแผนภาพเฉพาะคาน
  update();
}
function onClick(e) {
  const svg = $('#svg'), rc = svg.getBoundingClientRect(), px = e.clientX - rc.left, py = e.clientY - rc.top;
  const tgt = e.target.closest('[data-t]'); S.mark = null;
  if (S.tool === 'select') {
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (tgt) { selectHit({ t: tgt.dataset.t, i: +tgt.dataset.i }, add); return; }
    if (!add) S.sel = null;
    update(); return;
  }
  const p = snapPoint(px, py);
  if (S.tool === 'column') {
    const ex = S.model.columns.findIndex(c => Math.abs(c.x - p[0]) < 1e-3 && Math.abs(c.y - p[1]) < 1e-3);
    if (ex >= 0) { S.sel = { t: 'col', i: ex }; setTab('props'); update(); return; }   // มีเสาอยู่แล้ว: เลือกแทนการวางซ้ำ
    const gn = colName(p[0], p[1]);
    snapshot(); const id = gn && !idTaken(S.model.columns, 'id', gn) ? gn : gn ? uniqueId(gn, S.model.columns, 'id') : nextId('C', S.model.columns, 'id');
    const last = S.model.columns[S.model.columns.length - 1], nc = { id, x: p[0], y: p[1] };
    if (last && last.cx != null) nc.cx = last.cx; if (last && last.cy != null) nc.cy = last.cy;   // ใช้ขนาดเดียวกับเสาต้นล่าสุด
    S.model.columns.push(nc); S.sel = { t: 'col', i: S.model.columns.length - 1 }; commit();
  } else if (S.tool === 'beam') {
    if (!S.draft) { S.draft = { t: 'beam', p }; update(); return; }
    let q = p; const a = S.draft.p;
    if (Math.abs(q[0] - a[0]) >= Math.abs(q[1] - a[1])) q = [q[0], a[1]]; else q = [a[0], q[1]];
    if (Math.hypot(q[0] - a[0], q[1] - a[1]) < 0.05) { S.draft = null; update(); return; }
    const made = addBeamSplit(a, q);
    if (!made.length) { S.draft = { t: 'beam', p: q }; flash('แนวนี้มีคานอยู่แล้วทั้งช่วง ไม่ได้สร้างคานซ้ำ'); update(); return; }
    setSel(made.map(i => ({ t: 'beam', i }))); S.draft = { t: 'beam', p: q }; commit();
    if (made.length > 1) flash(`แบ่งเป็น ${made.length} ช่วงที่เสา/คานขวาง`);
  } else if (S.tool === 'slab') {
    if (!S.draft) { S.draft = { t: 'slab', p }; update(); return; }
    const a = S.draft.p; if (Math.abs(p[0] - a[0]) < 0.1 || Math.abs(p[1] - a[1]) < 0.1) { S.draft = null; update(); return; }
    snapshot(); const lx = Math.abs(p[0] - a[0]), ly = Math.abs(p[1] - a[1]);
    S.model.slabs.push({ name: nextId('G', S.model.slabs, 'name'), type: 'precast', dir: lx <= ly ? 'X' : 'Y', x1: a[0], y1: a[1], x2: p[0], y2: p[1] });
    S.sel = { t: 'slab', i: S.model.slabs.length - 1 }; S.draft = null; setTab('props'); commit();
  } else if (S.tool === 'roof') {
    if (!S.draft) { S.draft = { t: 'roof', p }; update(); return; }
    const a = S.draft.p, lx = Math.abs(p[0] - a[0]), ly = Math.abs(p[1] - a[1]); if (lx < 0.1 || ly < 0.1) { S.draft = null; update(); return; }
    const last = S.model.roofs[S.model.roofs.length - 1], keep = {};   // ใช้ความลาด ชายคา และน้ำหนักเดียวกับผืนล่าสุด
    if (last) ['type', 'slope', 'oh', 'cover', 'coverK', 'frame', 'LL', 'load', 'support', 'method', 'ps', 'rs', 'pp'].forEach(k => { if (last[k] !== undefined) keep[k] = last[k]; });
    snapshot(); S.model.roofs.push(Object.assign({ type: 'gable', method: 'area', support: 'ends', load: true, flip: false }, E.ROOF_DEF, keep, { name: nextId('RF', S.model.roofs, 'name'), ridge: lx >= ly ? 'X' : 'Y', x1: a[0], y1: a[1], x2: p[0], y2: p[1] }));
    S.sel = { t: 'roof', i: S.model.roofs.length - 1 }; S.draft = null; S.tool = 'select'; setTab('props'); commit();
  }
}
/* รายการที่โดนกรอบเลือก: ลากไปขวา (window) = ต้องอยู่ในกรอบทั้งชิ้น ; ลากไปซ้าย (crossing) = แตะกรอบก็เลือก */
function boxHits(b) {
  const [ax, ay] = S2W(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1)), [bx, by] = S2W(Math.max(b.x0, b.x1), Math.max(b.y0, b.y1));
  const win = b.x1 >= b.x0, m = S.model, out = [];
  const inside = (x1, y1, x2, y2) => Math.min(x1, x2) >= ax && Math.max(x1, x2) <= bx && Math.min(y1, y2) >= ay && Math.max(y1, y2) <= by;
  const touch = (x1, y1, x2, y2) => Math.max(x1, x2) >= ax && Math.min(x1, x2) <= bx && Math.max(y1, y2) >= ay && Math.min(y1, y2) <= by;
  const hit = (x1, y1, x2, y2) => win ? inside(x1, y1, x2, y2) : touch(x1, y1, x2, y2);
  m.beams.forEach((o, i) => { if (hit(o.x1, o.y1, o.x2, o.y2)) out.push({ t: 'beam', i }); });
  m.columns.forEach((o, i) => { if (inside(o.x, o.y, o.x, o.y)) out.push({ t: 'col', i }); });
  m.slabs.forEach((o, i) => { if (hit(o.x1, o.y1, o.x2, o.y2)) out.push({ t: 'slab', i }); });
  m.roofs.forEach((o, i) => { if (hit(o.x1, o.y1, o.x2, o.y2)) out.push({ t: 'roof', i }); });
  return out;
}
/* ---------- ลากย้ายเสา / ปลายคาน ---------- */
// คืนสิ่งที่ลากได้ใต้เมาส์ ลำดับ: 1) ปลายของคานที่เลือกอยู่ (จุดจับ แม้อยู่ใต้เสา) 2) เสา 3) ปลายคาน (ใกล้ปลาย ~10 px)
// ตรงมุมที่หลายคานมาชนกัน เก็บไว้ทุกตัว (cands) แล้วเลือกตามทิศที่ลาก: ลากแนวนอน = คานนอน, แนวตั้ง = คานตั้ง
function beamEndsNear(px, py, only) {
  const out = [];
  S.model.beams.forEach((b, i) => {
    if (only != null && i !== only) return;
    const tol = Math.max(10, E.beamSize(b).b / 2 * S.view.s + 6);
    [1, 2].forEach(end => {
      const [X, Y] = W2S(b['x' + end], b['y' + end]), dist = Math.hypot(X - px, Y - py);
      if (dist <= tol) out.push({ t: 'end', i, end, horiz: Math.abs(b.y1 - b.y2) < 1e-6, dist });
    });
  });
  return out.sort((a, b) => a.dist - b.dist);
}
function dragTarget(el, px, py) {
  if (S.sel && S.sel.t === 'beam') { const c = beamEndsNear(px, py, S.sel.i); if (c.length) return c[0]; }   // (เลือกหลายชิ้น = ไม่มีจุดจับ)
  const g = el && el.closest && el.closest('[data-t]'); if (!g) return null;
  if (g.dataset.t === 'col') return { t: 'col', i: +g.dataset.i };
  if (g.dataset.t !== 'beam') return null;
  const c = beamEndsNear(px, py);
  return c.length ? Object.assign({}, c[0], { cands: c }) : null;
}
function dragMove(e, px, py) {
  const d = S.drag, m = S.model;
  if (!d.moved) {
    if (Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) <= 3) return;   // ยังไม่ถือว่าลาก (เป็นการคลิก)
    if (d.cands && d.cands.length > 1) {   // มุมคาน: เลือกคานที่วางตามทิศที่ลาก
      const wantH = Math.abs(e.clientX - d.x0) >= Math.abs(e.clientY - d.y0);
      Object.assign(d, d.cands.find(c => c.horiz === wantH) || d.cands[0]);
    }
    d.moved = true; snapshot();
    // จุด snap ทั้งหมด ยกเว้นตัวที่กำลังลาก
    const self = d.t === 'col' ? m.columns[d.i] : m.beams[d.i], keep = {};
    if (d.t === 'col') { keep.x = self.x; self.x = NaN; } else { keep.x = self['x' + d.end]; self['x' + d.end] = NaN; }
    d.keys = keyPoints().filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (d.t === 'col') self.x = keep.x; else self['x' + d.end] = keep.x;
  }
  const p = snapPoint(px, py);
  if (d.t === 'col') { const c = m.columns[d.i]; c.x = p[0]; c.y = p[1]; }
  else {
    const b = m.beams[d.i], k = d.end, o = k === 1 ? 2 : 1;
    if (d.horiz) { if (Math.abs(p[0] - b['x' + o]) >= 0.05) b['x' + k] = p[0]; }   // คานนอน: เลื่อนได้แค่แนว x
    else { if (Math.abs(p[1] - b['y' + o]) >= 0.05) b['y' + k] = p[1]; }          // คานตั้ง: เลื่อนได้แค่แนว y
  }
  const q = d.t === 'col' ? m.columns[d.i] : { x: m.beams[d.i]['x' + d.end], y: m.beams[d.i]['y' + d.end] };
  $('#coord').textContent = `x ${q.x.toFixed(2)}  y ${q.y.toFixed(2)} ม.`;
  S.bres = E.analyzeBuilding(S.bld); S.res = S.bres.levels[S.lv]; draw();
}
function wire() {
  const svg = $('#svg'); let pan = null, moved = false;
  const local = e => { const rc = svg.getBoundingClientRect(); return [e.clientX - rc.left, e.clientY - rc.top]; };
  svg.addEventListener('pointerdown', e => {
    svg._skip = false;   // ธงข้ามคลิกหลังลาก ใช้ได้แค่คลิกที่ตามมาทันที (บางครั้งเบราว์เซอร์ไม่ส่งคลิกหลังลาก ธงจะค้าง)
    if (S.tool === 'select' && e.button === 0 && e.shiftKey) {   // Shift+ลาก = กรอบเลือก ; Shift+คลิก (ไม่ลาก) = เพิ่ม/เอาออกชิ้นที่คลิก
      const [px, py] = local(e), g = e.target.closest('[data-t]');
      S.box = { x0: px, y0: py, x1: px, y1: py, moved: false, base: selItems(), hit: g ? { t: g.dataset.t, i: +g.dataset.i } : null };
      svg.setPointerCapture(e.pointerId); return;
    }
    if (S.tool === 'select' && e.button === 0) {
      const d = dragTarget(e.target, ...local(e));
      const g = e.target.closest('[data-t]');   // สิ่งที่กดจริง (คลิกหลังจับเมาส์จะชี้ไปที่ svg แทน)
      if (d) { S.drag = Object.assign(d, { hit: g ? { t: g.dataset.t, i: +g.dataset.i } : null, x0: e.clientX, y0: e.clientY, moved: false }); svg.setPointerCapture(e.pointerId); return; }
    }
    if (S.tool === 'select' && !e.target.closest('[data-t]') || e.button === 1) { pan = { x: e.clientX, y: e.clientY, ox: S.view.ox, oy: S.view.oy }; moved = false; svg.setPointerCapture(e.pointerId); }
  });
  svg.addEventListener('pointermove', e => {
    const [px, py] = local(e);
    if (S.drag) { dragMove(e, px, py); return; }
    if (S.box) { S.box.x1 = px; S.box.y1 = py; if (Math.abs(px - S.box.x0) + Math.abs(py - S.box.y0) > 4) S.box.moved = true; draw(); return; }
    if (pan) { const dx = e.clientX - pan.x, dy = e.clientY - pan.y; if (Math.abs(dx) + Math.abs(dy) > 3) moved = true; S.view.ox = pan.ox + dx; S.view.oy = pan.oy + dy; draw(); return; }
    S.mouse = snapPoint(px, py); $('#coord').textContent = `x ${S.mouse[0].toFixed(2)}  y ${S.mouse[1].toFixed(2)} ม.`;
    if (S.tool !== 'select') draw();
    else { const d = dragTarget(e.target, px, py); svg.style.cursor = !d ? '' : d.t === 'col' ? 'move' : d.horiz ? 'ew-resize' : 'ns-resize'; }
  });
  svg.addEventListener('pointerup', e => {
    if (S.box) {
      const b = S.box; S.box = null;
      svg._skip = true;   // จัดการที่นี่แล้ว ไม่ต้องให้ click ทำซ้ำ
      if (b.moved) setSel(b.base.concat(boxHits(b)));
      else if (b.hit) toggleSel(b.hit.t, b.hit.i);
      setTab('props'); update();
      return;
    }
    if (S.drag) {
      const d = S.drag; S.drag = null;
      if (d.moved) { svg._skip = true; S.sel = d.t === 'col' ? { t: 'col', i: d.i } : { t: 'beam', i: d.i }; commit(); }
      else { svg._skip = true; if (d.hit) selectHit(d.hit, e.ctrlKey || e.metaKey); }   // กดแล้วปล่อยโดยไม่ลาก = คลิกเลือก
      return;
    }
    if (pan) { pan = null; if (moved) { moved = false; svg._skip = true; } }
  });
  svg.addEventListener('click', e => { if (svg._skip) { svg._skip = false; return; } onClick(e); });
  svg.addEventListener('wheel', e => {
    e.preventDefault(); const rc = svg.getBoundingClientRect(), px = e.clientX - rc.left, py = e.clientY - rc.top;
    const [wx, wy] = S2W(px, py), f = e.deltaY < 0 ? 1.15 : 1 / 1.15; S.view.s = Math.max(8, Math.min(400, S.view.s * f));
    S.view.ox = px - wx * S.view.s; S.view.oy = py - wy * S.view.s; draw();
  }, { passive: false });
  window.addEventListener('resize', draw);
  document.querySelectorAll('#tools button').forEach(b => b.onclick = () => setTool(b.dataset.tool));
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  $('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo; $('#btnDel').onclick = delSel; $('#btnFit').onclick = fit;
  const showBtns = document.querySelectorAll('#show button[data-show]');
  const syncShow = () => showBtns.forEach(b => b.classList.toggle('on', !!S.show[b.dataset.show]));
  showBtns.forEach(b => b.onclick = () => {
    S.show[b.dataset.show] = !S.show[b.dataset.show]; syncShow(); draw();
    try { localStorage.setItem('planBeam.show', JSON.stringify(S.show)); } catch (x) {}
  });
  $('#showNone').onclick = () => { Object.keys(S.show).forEach(k => S.show[k] = false); syncShow(); draw(); try { localStorage.setItem('planBeam.show', JSON.stringify(S.show)); } catch (x) {} };
  syncShow();
  $('#optColorBy').value = S.colorBy;
  $('#optColorBy').onchange = e => { S.colorBy = e.target.value; e.target.blur(); try { localStorage.setItem('planBeam.colorBy', S.colorBy); } catch (x) {} draw(); };
  $('#selExample').onchange = async e => {
    const file = `examples/${e.target.value}.json`; if (!e.target.value) return; e.target.value = ''; e.target.blur(); $('#menuFile').open = false; close3d();
    try {
      const r = await fetch(file); const j = await r.json(); loadModel(j, 'ตัวอย่าง'); setTab('results');
    } catch (err) { alert(`โหลดไฟล์ตัวอย่างไม่ได้ (ถ้าเปิดไฟล์โดยตรงจากดิสก์ ให้ใช้ปุ่ม “เปิด .json” เลือก ${file} หรือเปิดผ่านเว็บเซิร์ฟเวอร์/GitHub Pages)`); }
  };
  $('#btnNew').onclick = () => { if (isEmpty() || !confirm('เริ่มโครงการใหม่? (ข้อมูลปัจจุบันย้อนกลับได้ด้วยปุ่มย้อนกลับ)')) return; close3d(); snapshot(); S.bld = E.defaultBuilding(); S.lv = 0; S.sel = null; S.tool = 'select'; commit(); fit(); };
  // เมนู: เปิดทีละเมนู ปิดเมื่อคลิกที่อื่นหรือเลือกคำสั่งไฟล์แล้ว
  const menus = [...document.querySelectorAll('.menu')];
  document.addEventListener('pointerdown', e => menus.forEach(m => { if (!m.contains(e.target)) m.open = false; }), true);
  $('#menuFile').addEventListener('click', e => { if (e.target.closest('button')) $('#menuFile').open = false; });
  $('#slabWarn').onclick = () => { const i = S.res.refs.findIndex(q => q && q.edge); setTab('results'); if (i >= 0) goMark(S.res.refs[i]); const w = $('#tab-results .warn'); if (w) w.scrollIntoView({ block: 'nearest' }); };
  $('#btnSave').onclick = () => download((S.model.meta.name || 'beam-plan') + '.json', JSON.stringify({ ...S.bld, meta: { ...S.bld.meta, schema: E.SCHEMA, appVersion: VER.version } }, null, 1), 'application/json');
  $('#btnLoad').onclick = () => $('#fileIn').click();
  $('#fileIn').onchange = e => {
    const f = e.target.files[0]; if (!f) return; const rd = new FileReader();
    rd.onload = () => {
      let j; try { j = JSON.parse(rd.result); } catch (x) { alert('เปิดไฟล์ไม่ได้: ไม่ใช่ไฟล์ .json ที่ถูกต้อง'); return; }
      if (j && typeof j === 'object' && !(j.meta && j.meta.name)) { j.meta = Object.assign({}, j.meta, { name: f.name.replace(/\.json$/i, '') }); }
      try { loadModel(j, 'ไฟล์ ' + f.name); } catch (x) { alert('เปิดไฟล์ไม่ได้: ' + x.message); }
    };
    rd.readAsText(f); e.target.value = '';
  };
  $('#btnCsv').onclick = exportCsv;
  $('#btnReport').onclick = openReport; wire3d();
  $('#btnProject').onclick = openProject;
  $('#ppClose').onclick = $('#ppClose2').onclick = closeProject;
  $('#ppReport').onclick = openReport;
  $('#projPage').onclick = e => { if (e.target.id === 'projPage') closeProject(); };
  window.addEventListener('keydown', e => {
    // แป้นภาษาไทย: e.key เป็นอักษรไทย (Z = ผ) ให้ดูตำแหน่งปุ่มแทน
    const k = /^[\x00-\x7f]+$/.test(e.key) || !/^Key[A-Z]$/.test(e.code) ? e.key.toLowerCase() : e.code[3].toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 's') { e.preventDefault(); if (document.activeElement) document.activeElement.blur(); $('#btnSave').click(); return; }
    if (k === 'escape' && document.querySelector('.menu[open]')) { document.querySelectorAll('.menu').forEach(m => { m.open = false; }); return; }
    if (!$('#projPage').hidden && k === 'escape') { closeProject(); return; }
    const f = document.activeElement;
    if (/INPUT|SELECT|TEXTAREA/.test(f.tagName)) {
      // ช่องที่กำลังพิมพ์ค้างอยู่ใช้ย้อนกลับของเบราว์เซอร์ ; เมนู ช่องติ๊ก และช่องที่ยังไม่แก้ ใช้ย้อนกลับของผัง
      const typing = f.tagName !== 'SELECT' && f.type !== 'checkbox' && f.value !== f.defaultValue;
      if (!(mod && (k === 'z' || k === 'y')) || typing) return;
    }
    if (!$('#projPage').hidden && !(e.ctrlKey || e.metaKey)) return;   // หน้าข้อมูลโครงการเปิดอยู่: ไม่ใช้ปุ่มลัดของผัง (ยกเว้น Ctrl+Z/Y)
    if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); selectAll(); setTab('props'); update(); }
    else if ((e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); undo(); }
    else if (k === 'escape' && !$('#v3').hidden) close3d();
    else if (k === 'escape' && S.box) { S.box = null; draw(); }
    else if (k === 'escape' && S.drag) { const d = S.drag; S.drag = null; if (d.moved) { undo(); S.redo.pop(); $('#btnRedo').disabled = !S.redo.length; } }
    else if (k === 'escape') { S.draft = null; if (S.tool !== 'select') setTool('select'); else { S.sel = null; S.mark = null; update(); } }
    else if (k === 'delete' || k === 'backspace') delSel();
    else if (mod || e.altKey || !$('#start').hidden) return;   // Ctrl+C, Ctrl+V ฯลฯ ไม่ใช่ปุ่มเลือกเครื่องมือ
    else if (k === 'v') setTool('select'); else if (k === 'b') setTool('beam'); else if (k === 'c') setTool('column'); else if (k === 's') setTool('slab'); else if (k === 'r') setTool('roof'); else if (e.code === 'Digit3' || k === '3') toggle3d();
  });
}
function fit() {
  if (V3 && !$('#v3').hidden) V3.fit();
  const svg = $('#svg'); S.view = fitView(svg.clientWidth || 800, svg.clientHeight || 600); draw();
}
/* ---------- 3 มิติ ---------- */
let V3 = null;
const V3_VIEW = { iso: [0.6, 0.45], front: [0, 0.02], side: [Math.PI / 2, 0.02], top: [0, 1.5707] };
function draw3d() {
  if (!V3 || $('#v3').hidden) return; const on = id => $('#' + id).checked;
  $('#v3').style.top = $('#levels').offsetHeight + 'px';
  V3.set(PlanView3D.build(S.bld, { only: on('v3only') ? S.lv : null, gap: on('v3only') ? 0 : +$('#v3gap').value, roof: on('v3roof'), clear: on('v3clear'), frame: on('v3frame'), slab: on('v3slab'), wall: on('v3wall'), col: on('v3col'), beam: on('v3beam'), mode: S.v3mode || 'solid', diag: $('#v3diag').value, dscale: +$('#v3dsc').value, res: S.bres, beamColor, isSel: (lv, t, i) => lv === S.lv && isSel(t, i) }), on('v3text'));
}
function pick3d(h, add) {
  if (!h) { if (!add) { S.sel = null; update(); } return; }
  if (h.lv !== S.lv) { S.lv = h.lv; S.sel = null; S.draft = null; persist(); }
  selectHit({ t: h.t, i: h.i }, add);
}
function toggle3d() {
  if (!$('#v3').hidden) { close3d(); return; }
  const first = !V3; if (first) V3 = PlanView3D.create($('#v3c'), $('#v3t'), pick3d);
  if (!V3) { alert('เบราว์เซอร์นี้เปิดภาพ 3 มิติไม่ได้ (ไม่มี WebGL) ผัง 2 มิติและการคำนวณยังใช้ได้ตามปกติ'); return; }
  S.draft = null; S.tool = 'select'; $('#v3').hidden = false; $('#btn3d').classList.add('on'); update(); if (first) V3.view(...V3_VIEW.iso); else V3.fit();
}
function close3d() { if ($('#v3').hidden) return; $('#v3').hidden = true; $('#btn3d').classList.remove('on'); draw(); }
function wire3d() {
  $('#btn3d').onclick = toggle3d; $('#v3close').onclick = close3d;
  document.querySelectorAll('#v3bar [data-view]').forEach(b => { b.onclick = () => V3.view(...V3_VIEW[b.dataset.view]); });
  document.querySelectorAll('#v3mode button').forEach(b => { b.onclick = () => { S.v3mode = b.dataset.mode; document.querySelectorAll('#v3mode button').forEach(q => q.classList.toggle('on', q === b)); draw3d(); }; });
  $('#v3diag').onchange = e => { e.target.blur(); draw3d(); }; $('#v3dsc').oninput = draw3d; $('#v3dsc').onchange = e => e.target.blur();
  ['v3col', 'v3beam', 'v3roof', 'v3clear', 'v3frame', 'v3slab', 'v3wall', 'v3text'].forEach(id => { $('#' + id).onchange = e => { e.target.blur(); draw3d(); }; });
  $('#v3only').onchange = e => { e.target.blur(); draw3d(); V3.fit(); }; $('#v3gap').oninput = () => { draw3d(); V3.fit(); }; $('#v3gap').onchange = e => e.target.blur();
  $('#v3png').onclick = () => V3.png().toBlob(b => download((S.model.meta.name || 'planbeam') + '-3D.png', b, 'image/png'));
  if (window.ResizeObserver) new ResizeObserver(() => { if (V3 && !$('#v3').hidden) V3.ask(); }).observe($('#v3'));
}
function fitView(w, h, maxS = 120) {   // มุมมองที่ให้ทั้งแบบพอดีกรอบ w×h (px)
  const m = S.model, xs = [], ys = [];
  m.beams.forEach(b => { xs.push(b.x1, b.x2); ys.push(b.y1, b.y2); }); m.columns.forEach(c => { xs.push(c.x); ys.push(c.y); });
  m.slabs.concat(m.roofs.map(q => { const a = E.roofShape(q).faces.flat(), X = a.map(p => p[0]), Y = a.map(p => p[1]); return { x1: Math.min(...X), x2: Math.max(...X), y1: Math.min(...Y), y2: Math.max(...Y) }; })).forEach(s => { xs.push(s.x1, s.x2); ys.push(s.y1, s.y2); }); m.grid.x.forEach(g => xs.push(g.v)); m.grid.y.forEach(g => ys.push(g.v));
  if (!xs.length) return { s: 60, ox: 80, oy: 80 };
  const x0 = Math.min(...xs) - 1.5, x1 = Math.max(...xs) + 2.5, y0 = Math.min(...ys) - 1.5, y1 = Math.max(...ys) + 1.5;
  const s = Math.max(10, Math.min(maxS, (w - 20) / (x1 - x0), (h - 40) / (y1 - y0)));
  return { s, ox: (w - (x1 - x0) * s) / 2 - x0 * s, oy: 30 - y0 * s };   // จัดกึ่งกลางแนวนอน
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function exportCsv() {
  const q = v => '"' + String(v).replace(/"/g, '""') + '"', row = a => a.map(q).join(',');
  const n = (v, d = 0) => isNaN(v) ? '' : (+v).toFixed(d);
  const B = S.bres, LV = S.bld.levels, mt = S.bld.meta, top = LV.length - 1;
  const L = [row(['โครงการ', mt.name]), ...[['เจ้าของ', mt.owner], ['สถานที่ก่อสร้าง', mt.location], ['วิศวกรโยธา', [mt.engineer, mt.license].filter(Boolean).join(' ')]].filter(x => x[1]).map(row), row(['หน่วย', 'กก., กก.·ม. (ค่าใช้งาน WSD)']), ''];
  // ตารางรวมแรงในเสาทุกชั้น (บนลงล่าง) -> แรงลงฐานราก
  L.push(row(['แรงในเสาทุกชั้น N (กก.) = จากคานชั้นนั้น + จากชั้นบน + น้ำหนักตัวเสา + แรงที่ใส่เอง']));
  L.push(row(['เสา', 'x', 'y', ...LV.map((l, i) => LV[top - i].name), 'แรงลงฐานราก (กก.)']));
  B.rows.forEach(w => L.push(row([w.id, w.x, w.y, ...LV.map((l, i) => { const st = w.at[top - i]; return st ? n(st.N) : ''; }), w.base != null ? n(w.base) : ''])));
  L.push(row(['รวม', '', '', ...LV.map(() => ''), n(B.footing)]));
  for (let li = top; li >= 0; li--) {
    const r = B.levels[li];
    L.push('', row([`ชั้น: ${LV[li].name}`, LV[li].height ? `สูง ${LV[li].height} ม.` : 'ไม่กำหนดความสูง']));
    L.push(row(['เสา', 'x', 'y', 'จากคานชั้นนี้ (กก.)', 'จากชั้นบน (กก.)', 'น้ำหนักตัวเสา (กก.)', 'แรงที่ใส่เอง (กก.)', 'N รวม (กก.)']));
    r.stack.forEach(c => L.push(row([c.col.id, c.col.x, c.col.y, n(c.R), n(c.above), n(c.sw), n(c.P), n(c.N)])));
    if (r.ext.length) r.ext.forEach(e => L.push(row([`เสาชั้นบน ${e.src.col.id} ตั้งบนคาน`, e.x, e.y, '', n(e.P), '', '', ''])));
    if (r.userLoads.length) { L.push(row(['แรงที่ใส่เองบนคาน']), row(['คาน', 'ชนิด', 'ขนาด (กก. หรือ กก./ม.)', 'จาก (ม.)', 'ถึง (ม.)', 'รวม (กก.)', 'หมายเหตุ']));
      r.userLoads.forEach(q => L.push(row([q.beam, q.type, q.v, n(q.a, 2), q.type === 'w' ? n(q.b, 2) : '', n(q.total), q.note]))); }
    if (r.roofs.length) { L.push(row(['น้ำหนักจากหลังคา']), row(['หลังคา', 'ทรง', 'ลาด (องศา)', 'w (กก./ตร.ม. ราบ)', 'ลงคาน (กก./ม.)', 'รวมลงคาน (กก.)'])); r.roofs.forEach(q => L.push(row([q.roof.name, RTYPE[q.roof.type], q.roof.slope, n(q.w, 1), roofEdgeTxt(q), n(q.assigned)])));
      r.roofs.filter(q => q.check).forEach(q => { L.push(row([`เหล็กโครงหลังคา ${q.roof.name}`, `รวม ${n(q.steelKg)} กก.`, `${n(q.frameW, 1)} กก./ตร.ม. ลาด`]), row(['ชิ้น', 'ขนาด', 'จำนวน (ท่อน)', 'ยาวรวม (ม.)', 'น้ำหนัก (กก.)', 'หน่วยแรงรวม', 'เฉือน', 'แอ่น', 'ผล'])); Object.keys(MNAME).filter(k => q.check[k]).forEach(k => { const c = q.check[k]; L.push(row([MNAME[k], c.sec.name, q.frame.sum[k].n, n(q.frame.sum[k].l, 1), n(kgOf(q, k)), n(c.rs, 2), n(c.rv, 2), n(c.rd, 2), c.ok ? 'ผ่าน' : 'ไม่ผ่าน'])); }); });
      r.roofs.filter(q => q.frame && q.edges.length).forEach(q => { L.push(row([`แรงจุดจากโครงหลังคา ${q.roof.name}`]), row(['แนวคาน', 'ตำแหน่ง (ม.)', 'P (กก.)'])); q.edges.forEach(e => e.pts.forEach(p => L.push(row([`${e.o === 'H' ? 'y' : 'x'}=${n(e.c, 2)}`, n(p.s, 2), n(p.P)])))); }); }
    L.push(row(['กลุ่มคาน (envelope)']), row(['กลุ่ม', 'M+ (กก.·ม.)', 'M- (กก.·ม.)', 'V (กก.)', 'คานในกลุ่ม']));
    Object.values(r.groups).forEach(g => L.push(row([g.name, n(g.mp), n(g.mn), n(g.v), g.members.join(' ')])));
    const stl = r.beams.filter(b => b.steel);
    if (stl.length) { L.push(row(['ตรวจคานเหล็กรูปพรรณ (WSD)']), row(['คาน', 'หน้าตัด', 'Fy (ksc)', 'Lb (ม.)', 'fb', 'Fb', 'fv', 'Fv', 'แอ่น (ซม.)', 'ยอมให้ (ซม.)', 'ผล'])); stl.forEach(b => { const q = b.steel; L.push(row([b.id, q.sec.name, q.fy, n(q.Lb, 2), n(q.fb), n(q.Fb), n(q.fv), n(q.Fv), q.def ? n(q.def.y, 2) : '', q.def ? n(q.def.lim, 2) : '', q.ok ? 'ผ่าน' : 'ไม่ผ่าน'])); }); }
    L.push(row(['รายคาน']), row(['คาน', 'กลุ่ม', 'แนวคานต่อเนื่อง', 'ยาว (ม.)', 'w สูงสุด (กก./ม.)', 'M+', 'M-', 'V']));
    r.beams.forEach(b => L.push(row([b.id, b.group, b.line, n(b.s1 - b.s0, 2), n(b.wMax), n(b.mp), n(b.mn), n(b.v)])));
  }
  download((mt.name || 'result') + '-ผลคำนวณ.csv', '\ufeff' + L.join('\r\n'), 'text/csv;charset=utf-8');
}

/* ---------- รายการคำนวณ (เปิดแท็บใหม่ พิมพ์/บันทึก PDF) ---------- */
// ภาพผังสำหรับเอกสาร: วาดด้วย draw() เดิมที่ขนาด W×H แล้วคืนค่ามุมมอง/การเลือกเดิม
function planSnapshot(W, H, show) {
  const keep = { view: S.view, sel: S.sel, draft: S.draft, mouse: S.mouse, box: S.box, show: S.show, hiddenF: S.hiddenF };
  Object.assign(S, { sel: null, draft: null, mouse: null, box: null, show, view: fitView(W, H, 200) });
  S.snap = true; draw(); S.snap = false; const inner = $('#svg').innerHTML, hidden = S.hiddenF;
  Object.assign(S, keep); draw();
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" class="plan">${inner}</svg>`, hidden };
}
function openReport() {
  const r = S.res, m = S.model, L = m.loads; if (!r) return;
  const win = window.open('', '_blank');
  if (!win) { alert('เบราว์เซอร์บล็อกหน้าต่างใหม่ กรุณาอนุญาต pop-up สำหรับหน้านี้'); return; }
  const today = (m.meta.date ? new Date(m.meta.date + 'T00:00:00') : new Date()).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });
  const n = (v, d = 0) => fmt(v, d), td = (v, c = '') => `<td${c ? ` class="${c}"` : ''}>${v}</td>`;
  const lineNo = new Map(); r.order.forEach((ln, k) => lineNo.set(ln, k + 1));
  const lineRef = name => { const ln = r.lines.find(l => l.name === name); return ln ? `แนว ${lineNo.get(ln)}` : esc(name); };
  let h = '';
  const M = m.meta, D = m.design, dp = E.designParams(D), codes = String(D.codes || '').split('\n').map(s => s.trim().replace(/^\d+\s*[.)]\s*/, '')).filter(Boolean);
  // หน้าปก
  h += `<section class="cover"><div class="ct">รายการคำนวณและออกแบบ</div><div class="cp">${esc(M.name)}</div>
    <table class="ckv"><tr><th>ชื่อเจ้าของโครงการ :</th><td colspan="2">${esc(M.owner || '')}</td></tr>
    <tr><th>ที่อยู่โครงการ :</th><td colspan="2">${esc(M.location || '')}</td></tr>
    <tr><th>วิศวกรผู้ออกแบบ :</th><td>${esc(M.engineer || '')}</td><td>${esc(M.license || '')}</td></tr>
    <tr><th>ทฤษฎีในการออกแบบ :</th><td colspan="2">หน่วยแรงใช้งาน (Working Stress Design)</td></tr>
    <tr><th>วันที่ :</th><td colspan="2">${today}</td></tr></table>
    <h3>มาตรฐานอ้างอิงในการออกแบบ</h3><ol>${codes.map(c => `<li>${esc(c)}</li>`).join('')}</ol>
    <h3>หน่วยที่ใช้ออกแบบ</h3><table class="units">${[['หน่วยความยาว', 'เมตร (m.)'], ['หน่วยน้ำหนัก', 'กิโลกรัม (kg.) , ตัน (Ton.)'], ['หน่วยแรง (หน่วยแรงวัสดุ)', 'กิโลกรัมต่อตารางเซนติเมตร (ksc.)'], ['น้ำหนักแผ่', 'กิโลกรัมต่อตารางเมตร (kg./m.²) , กิโลกรัมต่อเมตร (kg./m.)'], ['แรงดัด', 'กิโลกรัม-เมตร (kg.-m.)'], ['แรงเฉือน', 'กิโลกรัม (kg.)']].map(([a, b]) => `<tr><td>${a}</td><td>=</td><td>${b}</td></tr>`).join('')}</table>
    <p class="cnote">******* หากในรายการคำนวณไม่ได้ระบุหน่วย ให้ใช้หน่วย Metric *******</p></section>`;
  // หัวกระดาษของหน้าเกณฑ์ออกแบบ
  // หัวกระดาษแบบเดียวกับหน้ารายการคำนวณ (ใช้ทั้งหน้า Design Criteria และหน้าคำนวณ)
  const docHead = (title, lvName) => `<h1>${title}</h1>
    <table class="kv"><tr><th>โครงการ</th><td>${esc(M.name)}</td><th>วันที่</th><td>${today}</td></tr>
    <tr><th>เจ้าของ</th><td>${esc(M.owner || '-')}</td><th>ชั้น</th><td>${esc(lvName || (S.bld.levels.length > 1 ? 'ทุกชั้น (' + S.bld.levels.length + ' ชั้น)' : curLv().name))}</td></tr>
    <tr><th>สถานที่ก่อสร้าง</th><td>${esc(M.location || '-')}</td><th>โปรแกรม</th><td>PlanBeam v${VER.version}</td></tr>
    <tr><th>วิศวกรโยธา</th><td>${esc(M.engineer || '-')}</td><th>เลขทะเบียน กว.</th><td>${esc(M.license || '-')}</td></tr></table>`;
  // แต่ละหัวข้อใหญ่ = ตาราง 1 ตัว: thead (ข้อมูลโครงการ) และ tfoot (ที่ว่างช่องลงชื่อ) ถูกพิมพ์ซ้ำทุกหน้า
  const wrapEnd = '</td></tr></tbody><tfoot><tr><td><div class="fsp"></div></td></tr></tfoot></table>';
  const page = (title, lvName) => `${wrapEnd}<table class="wrap pg"><thead><tr><td>${docHead(title, lvName)}</td></tr></thead><tbody><tr><td>`;
  const kv = (a, b, c, u) => `<tr><td class="l">${a}</td><td class="l">${b}</td><td>=</td><td>${c}</td><td class="l">${u}</td></tr>`;
  // รายการน้ำหนักบรรทุกที่เลือกแสดง (คลังจาก Excel + รายการเพิ่มเอง) ; คอนกรีตใช้ค่าในโมเดล
  const dlRows = [...E.DL_LIB.filter(x => D.dl.includes(x.k)).map(x => x.k === 'rc' ? { ...x, v: L.concrete } : x), ...E.parseLoadLines(D.dlExtra)];
  const llRows = [...E.LL_LIB.filter(x => D.ll.includes(x.k)), ...E.parseLoadLines(D.llExtra)];
  // ตารางค่าน้ำหนักบรรทุกที่ใช้จริงในโมเดล
  const tUsed = new Map(), llUsed = new Map();
  const multiLv = S.bld.levels.length > 1;
  S.bld.levels.forEach(LVv => LVv.slabs.forEach(s => { const L = LVv.loads, sd = E.slabDL(s, L), dl = sd.DL, k = sd.custom ? `DL กำหนดเอง ${n(dl)}` : `หนา ${n(sd.t * 100, 1)} ซม.${sd.finish ? ` + ปูผิว/ฝ้า ${n(sd.finish)}` : ''}`;
    const nm = (multiLv ? LVv.name + ':' : '') + (s.name || s.id);
    (tUsed.get(k) || tUsed.set(k, { dl, ids: [] }).get(k)).ids.push(nm);
    const ll = s.LL != null && s.LL !== '' ? +s.LL : L.LL; (llUsed.get(ll) || llUsed.set(ll, []).get(ll)).push(nm); }));
  h += `${page('เกณฑ์การออกแบบ (Structure Design Criteria)')}<section class="crit">
    <h2>1. Reinforced Concrete</h2><h3>1.1 Code of Practices</h3><ol class="small">${codes.map(c => `<li>${esc(c)}</li>`).join('')}</ol>
    <h3>1.2 Material Properties</h3><table class="crt">
    ${kv("Concrete fc' at 28 days (Cylinder)", '', n(dp.fcp), 'ksc.')}${kv("Allowable Stress of Concrete", "fc = 0.375 fc'", n(dp.fc, 3), 'ksc.')}${kv('Allowable Stress of Shear', "vc = 0.29 √fc'", n(dp.vc, 3), 'ksc.')}
    ${kv('Elastic Modulus of Steel', 'Es', n(dp.Es), 'ksc.')}${kv('Elastic Modulus of Concrete', "Ec = 15,120 √fc'", n(dp.Ec), 'ksc.')}${kv('Modular ratio', 'n = Es / Ec', n(dp.n, 2), '')}</table>
    <table><tr><th class="l">Design Parameter</th>${dp.steel.map(s => `<th>${s.grade}</th>`).join('')}<th></th></tr>
    ${[['Yield stress , fy', 'fy', 0, 'ksc.'], ['Allowable Stress of Steel , fs = 0.5 fy', 'fs', 0, 'ksc.'], ['k = 1 / (1 + fs / (n·fc))', 'k', 3, ''], ['j = 1 − k/3', 'j', 3, ''], ['R = 0.5·fc·k·j', 'R', 3, 'ksc.']].map(([t, key, d, u]) => `<tr><td class="l">${t}</td>${dp.steel.map(s => td(n(s[key], d))).join('')}<td class="l">${u}</td></tr>`).join('')}</table>
    </section>${page('เกณฑ์การออกแบบ (Structure Design Criteria) (ต่อ)')}<section class="crit">
    <h2>2. Loading Condition</h2>
    <h3>2.1 Dead Load</h3><table class="crt">${dlRows.map(x => kv('DL.', esc(x.name), n(x.v), esc(x.u))).join('') || '<tr><td class="l">-</td></tr>'}</table>
    <h3>2.2 Live Load</h3><table class="crt">${llRows.map(x => kv('LL.', esc(x.name), n(x.v), esc(x.u))).join('') || '<tr><td class="l">-</td></tr>'}</table>
    ${D.showUsed ? `<h3>2.3 น้ำหนักบรรทุกที่ใช้คำนวณในโครงการนี้</h3><table class="crt">
    ${kv('DL.', 'คอนกรีตเสริมเหล็ก', n(L.concrete), 'kg./m.³')}${kv('DL.', `ผนัง (${n(L.wallWeight)} kg./m.² × สูง ${n(L.wallHeight, 2)} m.)`, n(L.wallWeight * L.wallHeight), 'kg./m.')}${kv('DL.', 'ตัวคาน = b × h × ' + n(L.concrete), '', 'kg./m.')}
    ${[...tUsed].map(([k, v]) => kv('DL.', `พื้น ${k} (${v.ids.map(esc).join(', ')})`, n(v.dl), 'kg./m.²')).join('')}
    ${[...llUsed].map(([ll, ids]) => kv('LL.', `พื้น (${ids.map(esc).join(', ')})`, n(ll), 'kg./m.²')).join('') || kv('LL.', 'พื้น', n(L.LL), 'kg./m.²')}</table>` : ''}
    <h2>3. Load Combination (WSD)</h2><table><tr><th>LCB</th><th class="l">Description</th></tr><tr><td>1</td><td class="l">DL + LL (ค่าใช้งาน ไม่คูณ load factor)</td></tr></table>
    </section>`;
  // 1. ข้อมูลโครงการ
  const lv0 = S.lv, nLv = S.bld.levels.length;
  for (let li = nLv - 1; li >= 0; li--) {
  S.lv = li; S.res = S.bres.levels[li];
  const r = S.bres.levels[li], m = S.model, L = m.loads, LVc = curLv();
  const lineNo = new Map(); r.order.forEach((ln, k) => lineNo.set(ln, k + 1));
  const lineRef = name => { const ln = r.lines.find(l => l.name === name); return ln ? `แนว ${lineNo.get(ln)}` : esc(name); };
  h += page(nLv > 1 ? `รายการคำนวณ: ${esc(LVc.name)} (แรงในคานและเสา)` : 'รายการคำนวณ: แรงในคานและเสา', LVc.name);
  h += `<h2>1. ข้อมูลและสมมติฐาน</h2><ul class="small">
    ${nLv > 1 ? `<li>${esc(lvLabel(LVc.name))} (ชั้นที่ ${li + 1} จาก ${nLv} นับจากล่าง) ; คำนวณจากชั้นบนสุดลงล่าง เสาต่อกันระหว่างชั้นด้วยตำแหน่ง (x, y) เดียวกัน ; เสาชั้นบนที่ไม่มีเสาชั้นนี้รองรับ ส่งแรงเป็นแรงจุดลงคานชั้นนี้</li>` : ''}
    <li>${LVc.height ? `ความสูงชั้น ${n(LVc.height, 2)} ม. ; น้ำหนักตัวเสา = ขนาดเสาชั้นนี้ × ${n(LVc.height, 2)} × ${n(L.concrete)}` : 'ไม่ได้กำหนดความสูงชั้น จึงไม่คิดน้ำหนักตัวเสา'}</li>
    <li>วิธีหน่วยแรงใช้งาน (WSD) ใช้ค่าน้ำหนักบรรทุกใช้งาน ไม่คูณ load factor ; หน่วย: กก., ม., กก.·ม.</li>
    <li>DL พื้น (ค่าตั้งต้น) = ความหนา × หน่วยน้ำหนักคอนกรีต + วัสดุปูผิว/ฝ้า = ${n(L.slabT, 3)} × ${n(L.concrete)} + ${n(L.finish)} = <b>${n(L.slabT * L.concrete + L.finish)}</b> กก./ตร.ม. ; LL = <b>${n(L.LL)}</b> กก./ตร.ม.</li>
    <li>ผนัง = ${n(L.wallWeight)} กก./ตร.ม. × สูง ${n(L.wallHeight, 2)} ม. = <b>${n(L.wallWeight * L.wallHeight)}</b> กก./ม. (คานที่ระบุว่าไม่มีผนังไม่คิด) ; น้ำหนักตัวคาน = b × h × ${n(L.concrete)}${r.beams.some(b => b.sec) ? ' ; คานเหล็กรูปพรรณ = พื้นที่หน้าตัด × 7,850 กก./ลบ.ม.' : ''}</li>
    <li>แผ่นพื้นสำเร็จรูป: คานที่รับปลายแผ่นรับ w·L/2 ; พื้นหล่อในที่สองทาง: ด้านสั้น w·lx/3 ด้านยาว (w·lx/3)(3−m²)/2 (ใช้ค่าเดียวกันคิด V และแรงลงเสา) ; ly/lx ≥ 2 ทางเดียว w·lx/2</li>
    <li>คานแนวเดียวกันที่ต่อกัน = คานต่อเนื่อง วิเคราะห์ด้วย stiffness method EI คงที่ จุดรองรับแนวดิ่งแข็ง บรรทุกเต็มทุกช่วง ${r.beams.some(b => b.sec) ? '(คานเหล็กที่ไม่ได้ระบุว่าต่อเนื่อง คิดเป็นคานช่วงเดียว) ' : ''}; คานที่วางบนคานคำนวณก่อน แล้วส่งปฏิกิริยาเป็นแรงจุดลงคานที่รองรับ</li></ul>`;
  // 2. ผัง
  const p1 = planSnapshot(1000, 700, { R: false, Mp: false, Mn: false, V: false, w: false });
  const p2 = planSnapshot(1000, 700, { R: true, Mp: false, Mn: false, V: false, w: false });
  const legend = [...new Map(m.beams.map(b => [S.colorBy === 'size' ? sizeKey(b) : (b.group || '-'), beamColor(b)])).entries()]
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'en', { numeric: true }))
    .map(([k, c]) => `<span class="lg"><i style="background:${tint(c)};border-color:${c}"></i>${esc(k)}</span>`).join(' ');
  h += `<section><h2>2. ผังคาน–พื้น–เสา</h2>${p1.svg}<p class="small">${S.colorBy === 'size' ? 'สีคานตามขนาด b×h (ซม.)' : 'สีคานตามกลุ่ม'}: ${legend} ; ชื่อพื้นแสดงความหนา (สีแดง = ต่างจากค่าตั้งต้น)</p></section>`;
  // 3. น้ำหนักพื้น
  h += `<h2>3. น้ำหนักจากพื้น</h2><table><thead><tr><th>พื้น</th><th>ชนิด</th><th>lx × ly (ม.)</th><th>หนา (ซม.)</th><th>DL</th><th>LL</th><th>w</th><th class="l">การถ่ายน้ำหนักลงคาน (กก./ม.)</th><th>รวมลงคาน (กก.)</th></tr></thead>`;
  r.slabs.forEach(s => {
    const ed = s.edges.map(e => `${e.o === 'H' ? 'y' : 'x'}=${n(e.c, 2)}: ${n(e.q)}`).join(', ');
    h += `<tr>${td(esc(s.slab.name), 'l')}${td(s.slab.type === 'precast' ? `สำเร็จรูป (${s.slab.dir})` : 'หล่อในที่', 'l')}${td(`${n(s.lx, 2)} × ${n(s.ly, 2)}`)}${td(s.customDL ? '-' : n(s.t * 100, 1))}${td(n(s.DL) + (s.customDL ? '*' : ''))}${td(n(s.LL))}${td(n(s.w))}${td(esc(s.kind) + '<br>' + ed, 'l small')}${td(n(s.assigned))}</tr>`;
  });
  h += `</table><p class="small">DL, LL, w หน่วย กก./ตร.ม. ; * = DL กำหนดเอง</p>`;
  if (r.roofs.length) h += `<h3>น้ำหนักจากหลังคา</h3><table><thead><tr><th>หลังคา</th><th>ทรง</th><th>กว้าง × ยาว (ม.)</th><th>ลาด</th><th>ชายคา (ม.)</th><th class="l">w (กก./ตร.ม. พื้นที่ราบ)</th><th class="l">การถ่ายน้ำหนักลงคาน (กก./ม.)</th><th>รวมลงคาน (กก.)</th></tr></thead>${r.roofs.map(q => { const f = q.roof;
    return `<tr>${td(esc(f.name), 'l')}${td(RTYPE[f.type], 'l')}${td(`${n(q.geom.B, 2)} × ${n(q.geom.L, 2)}`)}${td(n(f.slope, 1) + '°')}${td(n(f.oh, 2))}${td(roofW(q, 'cosθ', n), 'l small')}${td(esc(q.kind) + '<br>' + esc(roofEdgeTxt(q)), 'l small')}${td(n(q.assigned))}</tr>`; }).join('')}</table>
    <p class="small">วัสดุมุงและโครงหลังคาคิดตามพื้นที่ลาดเอียง (หาร cosθ) LL คิดตามพื้นที่ราบ ; จั่วและเพิงหมาแหงน: คานที่ขนานสันรับ w × ความกว้างรับน้ำหนัก (รวมชายคา) × (ความยาวรวมชายคาปลาย / ความยาวคาน) ; ปั้นหยา: แบ่งพื้นที่ตามตะเข้สัน 45° ด้านสั้นรูปสามเหลี่ยม ด้านยาวรูปคางหมู ยอด w·S/2 (S = ด้านสั้น) + ชายคาแผ่คงที่ w·oh·(L+oh)/L ; แรงรวม = w × พื้นที่ราบรวมชายคา ; ไม่คิดแรงลมและแรงถีบด้านข้าง</p>${r.roofs.filter(q => q.frame).map(q => `<h3>โครงหลังคาเหล็ก ${esc(q.roof.name)}</h3><p class="small">แปไม่เกิน ${n(q.roof.ps, 2)} ม. (ตามลาด) จันทันไม่เกิน ${n(q.roof.rs, 2)} ม. ; ${memTxt(q.frame, n)}</p>${q.check ? roofChkFull(q, n) : ''}${q.edges.length ? roofPtTable(q, n) : ''}`).join('')}${r.roofs.some(q => q.frame) ? `<p class="small">${FRAME_NOTE}</p>` : ''}`;
  // 4. น้ำหนักบนคาน
  h += `<h2>4. น้ำหนักแผ่บนคาน (ไม่รวมพื้น)</h2><table><thead><tr><th>คาน</th><th>กลุ่ม</th><th>b×h (ม.)</th><th>ยาว (ม.)</th><th>ตัวคาน</th><th>ผนัง</th><th>เพิ่ม</th><th>รวม (กก./ม.)</th></tr></thead>`;
  r.beams.forEach(b => { h += `<tr>${td(esc(b.id), 'l')}${td(esc(b.group))}${td(b.sec ? b.sec.name : `${n(b.bw, 2)}×${n(b.bh, 2)}`)}${td(n(b.s1 - b.s0, 2))}${td(n(b.wBeam))}${td(n(b.wWall))}${td(n(b.wExtra))}${td('<b>' + n(b.wSelf) + '</b>')}</tr>`; });
  h += '</table>';
  const colP = r.stack.filter(c => c.P);
  if (r.userLoads.length || colP.length) h += `<h3>แรงที่ผู้คำนวณใส่เพิ่มเอง</h3><table><tr><th>ตำแหน่ง</th><th>ชนิด</th><th>ขนาด</th><th>ระยะจากปลายซ้าย/บน (ม.)</th><th>รวม (กก.)</th><th class="l">หมายเหตุ</th></tr>`
    + r.userLoads.map(q => `<tr>${td('คาน ' + esc(q.beam), 'l')}${td(q.type === 'P' ? 'แรงจุด' : 'แรงแผ่', 'l')}${td(n(q.v) + (q.type === 'P' ? ' กก.' : ' กก./ม.'))}${td(q.type === 'P' ? n(q.a, 2) : `${n(q.a, 2)}–${n(q.b, 2)}`)}${td(n(q.total), q.total < 0 ? 'neg' : '')}${td(esc(q.note), 'l')}</tr>`).join('')
    + colP.map(c => `<tr>${td('เสา ' + esc(c.col.id), 'l')}${td('แรงลงหัวเสา', 'l')}${td(n(c.P) + ' กก.')}${td('-')}${td(n(c.P), c.P < 0 ? 'neg' : '')}${td(esc(c.col.Pnote || ''), 'l')}</tr>`).join('') + '</table>';
  // 5. คานต่อเนื่องทีละแนว (ตามลำดับการคำนวณ)
  h += `<h2>5. วิเคราะห์คานต่อเนื่องทีละแนว</h2><p class="small">เรียงตามลำดับการคำนวณ: คานที่วางบนคานอื่นคำนวณก่อน แล้วส่งแรงจุดให้คานที่รองรับ</p>`;
  r.order.forEach(ln => {
    const k = lineNo.get(ln);
    h += `<section class="ln"><h3>แนว ${k}: ${esc(ln.name)}</h3><p class="small">คาน: ${ln.beams.map(b => esc(b.id)).join(', ')}</p>`;
    if (!ln.sol) { h += `<p class="warn">คำนวณไม่ได้: ${esc(ln.error || '')}</p></section>`; return; }
    const sup = ln.reactions.map(x => `${x.type === 'col' ? 'เสา ' + esc(x.col.id) : 'วางบน' + lineRef(x.carrier.name)} @${n(x.s, 2)}`).join(', ');
    h += `<p class="small">จุดรองรับ: ${sup}</p>`;
    const pcs = u => ln.pieces.filter(pc => !!pc.user === u).map(pc => `${esc(pc.src)} ${n(pc.s0, 2)}–${n(pc.s1, 2)}: ${n(pc.w)}${pc.w2 != null && Math.abs(pc.w2 - pc.w) > 0.5 ? '→' + n(pc.w2) : ''}`).join(' ; '), pieces = pcs(false), uPieces = pcs(true);
    if (uPieces) h += `<p class="small">แรงแผ่ที่ใส่เอง (กก./ม.): ${uPieces}</p>`;
    if (pieces) h += `<p class="small">น้ำหนักจากพื้น${r.roofs.length ? '/หลังคา' : ''} (กก./ม.): ${pieces}</p>`;
    const rpts = ln.points.filter(p => p.roof), opts = ln.points.filter(p => !p.roof);
    if (rpts.length) h += `<p class="small">แรงจุดจากจันทันหลังคา ${esc([...new Set(rpts.map(p => p.from))].join(', '))}: ${rpts.length} จุด รวม ${n(rpts.reduce((s, p) => s + p.P, 0))} กก.</p>`;
    if (opts.length) h += `<p class="small">แรงจุด (จากคานที่วางบนแนวนี้ / เสาชั้นบน / ใส่เอง): ${opts.map(pt => `${n(pt.P)} กก. @${n(pt.s, 2)} (${pt.user ? '' : 'จาก'}${lineRef(pt.from)})`).join(' ; ')}</p>`;
    h += `<div class="cols"><div>${diagramSvg(ln)}</div><div><table><tr><th>ช่วง (ม.)</th><th>w (กก./ม.)</th></tr>`;
    ln.sol.elems.forEach(el => { h += `<tr>${td(`${n(el.x0, 2)}–${n(el.x1, 2)}`)}${td(Math.abs(el.dw) < 0.5 ? n(el.w) : `${n(el.w)} → ${n(el.w + el.dw)}`)}</tr>`; });
    if (ln.points.length) { h += `</table><table><tr><th>แรงจุด P จาก</th><th>@ (ม.)</th><th>P (กก.)</th></tr>`;
      [...ln.points].sort((a, b) => a.s - b.s).forEach(pt => { h += `<tr>${td(lineRef(pt.from), 'l')}${td(n(pt.s, 2))}${td(n(pt.P), pt.P < 0 ? 'neg' : '')}</tr>`; }); }
    h += `</table><table><tr><th>จุดรองรับ</th><th>R (กก.)</th></tr>`;
    ln.reactions.forEach(x => { h += `<tr>${td((x.type === 'col' ? 'เสา ' + esc(x.col.id) : lineRef(x.carrier.name)) + ` @${n(x.s, 2)}`, 'l')}${td(n(x.R), x.R < 0 ? 'neg' : '')}</tr>`; });
    h += `</table></div></div><table><tr><th>คาน</th><th>กลุ่ม</th><th>ช่วง (ม.)</th><th>M+ (กก.·ม.)</th><th>M− (กก.·ม.)</th><th>V (กก.)</th></tr>`;
    r.beams.filter(b => b.line === ln.name).forEach(b => { h += `<tr>${td(esc(b.id), 'l')}${td(esc(b.group))}${td(`${n(b.s0, 2)}–${n(b.s1, 2)}`)}${td(n(b.mp))}${td(n(b.mn))}${td(n(b.v))}</tr>`; });
    h += '</table></section>';
  });
  // 6. สรุปกลุ่มคาน
  h += `<section class="pg"><h2>6. สรุปแรงภายในสูงสุดตามกลุ่มคาน (ใช้ออกแบบเหล็กเสริม)</h2><table><tr><th>กลุ่ม</th><th>M+ (กก.·ม.)</th><th>M− (กก.·ม.)</th><th>V (กก.)</th><th>w สูงสุด (กก./ม.)</th><th class="l">คานในกลุ่ม</th></tr>`;
  Object.values(r.groups).sort((a, b) => String(a.name).localeCompare(String(b.name), 'en', { numeric: true }))
    .forEach(g => { h += `<tr>${td('<b>' + esc(g.name) + '</b>', 'l')}${td(n(g.mp))}${td(n(g.mn))}${td(n(g.v))}${td(n(g.wMax))}${td(g.members.map(esc).join(', '), 'l small')}</tr>`; });
  h += '</table>';
  const stl = r.beams.filter(b => b.steel);
  if (stl.length) h += `<h3>ตรวจคานเหล็กรูปพรรณ (WSD) เบื้องต้น</h3><table><thead><tr><th>คาน</th><th>หน้าตัด</th><th>Zx (ซม.³)</th><th>Ix (ซม.⁴)</th><th>Lb (ม.)</th><th>M (กก.·ม.)</th><th>fb / Fb (ksc)</th><th>V (กก.)</th><th>fv / Fv (ksc)</th><th>แอ่น / ยอมให้ (ซม.)</th><th>ผล</th></tr></thead>${stl.map(b => { const q = b.steel; return `<tr>${td(esc(b.id), 'l')}${td(q.sec.name, 'l')}${td(n(q.sec.Zx, 1))}${td(n(q.sec.Ix))}${td(n(q.Lb, 2))}${td(n(q.M))}${td(`${n(q.fb)} / ${n(q.Fb)}`, pass(q.rb))}${td(n(q.V))}${td(`${n(q.fv)} / ${n(q.Fv)}`, pass(q.rv))}${td(q.def ? `${n(q.def.y, 2)} / ${n(q.def.lim, 2)}` : '-', pass(q.rd))}${td(q.ok ? 'ผ่าน' : '<b>ไม่ผ่าน</b>', q.ok ? '' : 'neg')}</tr>`; }).join('')}</table><p class="small">Fy = ${[...new Set(stl.map(b => n(b.steel.fy)))].join(', ')} ksc ; ${STEEL_NOTE}</p>`;
  // 7. แรงเสา
  const showAb = li < nLv - 1;
  h += `<h2>7. แรงในเสา${nLv > 1 ? ' ' + esc(lvLabel(LVc.name)) : ''}</h2>${p2.svg}<table><thead><tr><th>เสา</th><th>x, y (ม.)</th><th>ขนาด (ซม.)</th><th class="l">จากคานชั้นนี้ (กก.)</th><th>รวมจากคาน</th>${showAb ? '<th>จากชั้นบน</th>' : ''}<th>น้ำหนักเสา</th>${colP.length ? '<th>ใส่เอง</th>' : ''}<th>N (กก.)</th><th>ตัน</th></tr></thead>`;
  let tA = 0, tW = 0, tN = 0;
  r.stack.forEach(c => { const cr = r.columns.find(q => q.col === c.col); tA += c.above; tW += c.sw; tN += c.N;
    h += `<tr>${td(esc(c.col.id), 'l')}${td(`${n(c.col.x, 2)}, ${n(c.col.y, 2)}`)}${td(`${cm(c.col.cx ?? DEF_COL)}×${cm(c.col.cy ?? DEF_COL)}`)}${td(cr.parts.map(pt => `${lineRef(pt.line)}: ${n(pt.R)}`).join(' ; '), 'l small')}${td(n(c.R), c.R < 0 ? 'neg' : '')}${showAb ? td(c.above ? n(c.above) + (c.aboveFrom.length ? `<br><span class="small">(${c.aboveFrom.map(a => esc(a.col.id)).join(', ')})</span>` : '') : '-') : ''}${td(c.sw ? n(c.sw) : '-')}${colP.length ? td(c.P ? n(c.P) : '-') : ''}${td('<b>' + n(c.N) + '</b>')}${td(n(c.N / 1000, 2))}</tr>`; });
  h += `<tr><td class="l" colspan="4"><b>รวม</b></td>${td('<b>' + n(r.totalReact) + '</b>')}${showAb ? td('<b>' + n(tA) + '</b>') : ''}${td('<b>' + n(tW) + '</b>')}${colP.length ? td('<b>' + n(colP.reduce((s, c) => s + c.P, 0)) + '</b>') : ''}${td('<b>' + n(tN) + '</b>')}${td('<b>' + n(tN / 1000, 2) + '</b>')}</tr></table>
    <p class="small">N = แรงจากคานชั้นนี้ + แรงจากเสาชั้นบน + น้ำหนักตัวเสา${colP.length ? ' + แรงที่ใส่เอง' : ''} ; ${li === 0 ? '<b>ชั้นล่างสุด: N คือแรงลงฐานราก (เสาตอม่อ)</b>' : 'N ส่งต่อลงเสาชั้นล่างที่ตำแหน่งเดียวกัน'}</p>`;
  if (r.ext.length) h += `<p class="small">เสาชั้นบนที่ตั้งบนคานชั้นนี้ (คิดเป็นแรงจุดบนคาน): ${r.ext.map(e => `${esc(e.src.col.id)} @(${n(e.x, 2)}, ${n(e.y, 2)}) = ${n(e.P)} กก.`).join(' ; ')}</p>`;
  // 8. ตรวจสอบ
  const diff = r.totalReact - r.totalExternal;
  h += `<h2>8. ตรวจสอบ</h2><p>น้ำหนักทั้งหมด (คาน + พื้นที่ส่งลงคาน${r.roofs.some(q => q.assigned) ? ' + หลังคา' : ''}${r.userLoads.length ? ' + แรงที่ใส่เองบนคาน' : ''}) = ${n(r.totalExternal)} กก. ; แรงที่เสารวม = ${n(r.totalReact)} กก. ; ผลต่าง = ${n(diff, 1)} กก. ${r.lost > 0.5 ? `<b class="neg">น้ำหนัก${E.lostWhat(r)}ไม่ครบ</b>` : Math.abs(diff) <= 0.5 ? '<b class="okt">สมดุล</b>' : '<b class="neg">ไม่สมดุล</b>'}</p>`;
  if (r.lost > 0.5) h += `<p style="color:#c00"><b>น้ำหนัก${E.lostWhat(r)}หาย ${n(r.lost)} กก.</b> ขอบ${E.lostWhat(r)}หรือเสาดั้งไม่มีคานรับ จึงไม่อยู่ในผลรวมข้างบน แรงในคานและเสาน้อยกว่าจริง ต้องใส่คานก่อนนำผลไปใช้</p>`;
  h += r.warnings.length ? `<p><b>ข้อสังเกต/คำเตือน</b></p><ul class="small">${r.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '<p class="small">ไม่มีคำเตือน</p>';
  h += '</section>';
  }
  S.lv = lv0; S.res = S.bres.levels[lv0]; draw();
  // สรุปแรงในเสาทุกชั้น -> ฐานราก
  {
    const B = S.bres, LVs = S.bld.levels, top = LVs.length - 1, ord = LVs.map((_, i) => top - i);
    h += `${page('สรุปแรงในเสาทุกชั้น และแรงลงฐานราก')}<section><h2>สรุปแรงในเสา N (กก.) ไล่จากชั้นบนลงฐานราก</h2>
      <table><thead><tr><th>เสา</th><th>x, y (ม.)</th>${ord.map(i => `<th>${esc(LVs[i].name)}${LVs[i].height ? `<br><span class="small">สูง ${n(LVs[i].height, 2)} ม.</span>` : ''}</th>`).join('')}<th>ลงฐานราก (กก.)</th><th>ตัน</th></tr></thead>`;
    B.rows.forEach(w => { h += `<tr>${td('<b>' + esc(w.id) + '</b>', 'l')}${td(`${n(w.x, 2)}, ${n(w.y, 2)}`)}${ord.map(i => { const st = w.at[i]; if (st) return td(n(st.N) + (st.col.id !== w.id ? ` <span class="small">(${esc(st.col.id)})</span>` : ''));
        const onBeam = w.at.slice(i + 1).some(Boolean) && B.levels[i].ext.some(e => E.near(e.x, w.x) && E.near(e.y, w.y)); return td(onBeam ? '<span class="small">ลงคาน</span>' : '-'); }).join('')}${td(w.base != null ? '<b>' + n(w.base) + '</b>' : '-')}${td(w.base != null ? n(w.base / 1000, 2) : '-')}</tr>`; });
    h += `<tr><td class="l" colspan="${2 + LVs.length}"><b>รวมแรงลงฐานราก</b></td>${td('<b>' + n(B.footing) + '</b>')}${td('<b>' + n(B.footing / 1000, 2) + '</b>')}</tr></table>
      <p class="small">ค่าในแต่ละชั้นคือ N ของเสาช่วงใต้พื้นชั้นนั้น (แรงจากคานชั้นนั้น + จากเสาชั้นบน + น้ำหนักตัวเสาช่วงนั้น) ใช้ออกแบบเสาแต่ละช่วง ; คอลัมน์ “ลงฐานราก” = N ของเสาชั้นล่างสุด (เสาตอม่อ) ใช้ออกแบบฐานราก ; “ลงคาน” = เสาตั้งบนคานชั้นนั้น (แรงไปรวมในเสาที่รับคาน)</p>
      <p>ตรวจสมดุลทั้งอาคาร: น้ำหนักทุกชั้นรวมน้ำหนักเสา = ${n(B.total)} กก. ; แรงลงฐานรากรวม = ${n(B.footing)} กก. ; ${B.lost > 0.5 ? '<b class="neg">น้ำหนักพื้น/หลังคาไม่ครบ</b>' : Math.abs(B.total - B.footing) <= 0.5 ? '<b class="okt">สมดุล</b>' : '<b class="neg">ไม่สมดุล</b>'}</p>
      ${B.warnings.length ? `<ul class="small">${B.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}</section>`;
  }
  const css = `@page{size:A4;margin:14mm 12mm}*{box-sizing:border-box}body{font:12px/1.45 Tahoma,"Noto Sans Thai","Sarabun",sans-serif;color:#111;margin:0 auto;max-width:186mm;padding:8px}
    h1{font-size:18px;margin:0 0 6px}h2{font-size:15px;margin:16px 0 6px;border-bottom:1.5px solid #333;padding-bottom:2px}h3{font-size:13px;margin:10px 0 4px}
    table{border-collapse:collapse;width:100%;margin:4px 0}th,td{border:1px solid #999;padding:2px 5px;text-align:right;vertical-align:top}th{background:#eee;text-align:center}
    td.l,th.l{text-align:left}.small{font-size:11px}td.small{font-size:10.5px}.neg{color:#c00}.okt{color:#070}.warn{color:#a50}
    .wrap>thead{display:table-header-group;break-inside:avoid}.wrap>thead>tr>td{padding-bottom:4px}.wrap>thead h1{font-size:16px;margin:0 0 4px}.kv{table-layout:fixed}.kv td{overflow-wrap:anywhere}.kv th{width:15%;text-align:left}.kv td{text-align:left}.plan{border:1px solid #bbb;display:block;margin:4px 0}.dg{border:1px solid #ccc;width:100%}
    .cols{display:grid;grid-template-columns:minmax(0,60fr) minmax(0,40fr);gap:8px}.cols table{width:100%}.ln{break-inside:avoid;page-break-inside:avoid;border-top:1px dashed #bbb;margin-top:8px}
    .pg{break-before:page;page-break-before:always}.lg{white-space:nowrap;margin-right:6px}.lg i{display:inline-block;width:16px;height:7px;border:1.5px solid;margin-right:3px;vertical-align:middle}
    .cover{text-align:center;padding-top:22mm}.cover .ct{font-size:30px;font-weight:700;margin-bottom:14px}.cover .cp{font-size:22px;color:#0b4f9c;border-bottom:2px solid #0b4f9c;display:inline-block;padding:0 24px 4px;margin-bottom:22px}
    .cover h3,.cover ol,.cover .units{text-align:left;margin-left:8%}.cover ol{font-size:11.5px;margin-right:4%;padding-left:22px}.ckv{width:78%;margin:0 auto 10px}.ckv th,.ckv td{border:0;border-bottom:1px solid #999;text-align:left;padding:4px 6px}.ckv th{background:none;width:32%;text-align:right;border:0}
    .units{width:auto}.units td{border:0;text-align:left;padding:1px 8px}.cnote{margin-top:18px}
    .ctr{text-align:center}.crit h3{margin-left:8px}.crt{width:auto;min-width:80%}.crt td{border:0;padding:1px 8px}
    tr,thead{break-inside:avoid}h2,h3{break-after:avoid}
    .bar{position:sticky;top:0;background:#fff;border-bottom:1px solid #ccc;padding:6px 0;margin-bottom:8px}.bar button{font:inherit;padding:4px 12px}
    table.wrap{border:0;margin:0}.wrap>thead>tr>td,.wrap>tbody>tr>td,.wrap>tfoot>tr>td{border:0;padding:0;text-align:left;vertical-align:top}.wrap>tbody>tr{break-inside:auto}
    .sigfoot{display:none}.fsp{height:0}
    @media print{.bar{display:none}body{padding:0 3px 0 1px;max-width:none}
      .fsp{height:25mm}.sigfoot{display:flex;position:fixed;left:1px;right:3px;bottom:0;height:22mm;border-top:1px solid #666;padding-top:2mm;font-size:10.5px;justify-content:space-between;align-items:flex-start;background:#fff}
      .sigfoot .sl{color:#555;max-width:45%}.sigfoot .sr{text-align:center;line-height:1.5;padding-top:6mm}}`;
  win.document.open();
  // ที่ลงลายมือชื่อวิศวกรผู้ออกแบบทุกหน้า (พิมพ์): แถบ fixed ซ้ำทุกหน้า + tfoot ว่างกันเนื้อหาไม่ให้ทับ
  const sigFoot = `<div class="sigfoot"><div class="sl">${esc(M.name)}${M.location ? ' · ' + esc(M.location) : ''}</div><div class="sr">ลงชื่อ ...................................................... วิศวกรผู้ออกแบบ<br>(${M.engineer ? esc(M.engineer) : '......................................................'})${M.license ? '<br>' + esc(M.license) : ''}</div></div>`;
  win.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>รายการคำนวณ - ${esc(m.meta.name)}</title><style>${css}</style></head><body>
    <div class="bar"><button onclick="print()">พิมพ์ / บันทึก PDF</button> <span class="small">เลือกเครื่องพิมพ์ “Save as PDF / บันทึกเป็น PDF” เพื่อได้ไฟล์ PDF ; กระดาษ A4 ; เมื่อพิมพ์ ตารางข้อมูลโครงการจะอยู่หัวทุกหน้า (ยกเว้นหน้าปก) และช่องลงชื่อวิศวกรผู้ออกแบบอยู่ท้ายทุกหน้า</span></div>
    <table class="wrap"><tbody><tr><td>${h}${wrapEnd}${sigFoot}</body></html>`);
  win.document.close();
}

function init() {
  try { const t = localStorage.getItem('planBeam.model'); if (t) { S.bld = E.normalizeBuilding(JSON.parse(t)).building; S.lv = Math.max(0, Math.min(+localStorage.getItem('planBeam.lv') || 0, S.bld.levels.length - 1)); } } catch (e) { S.bld = E.defaultBuilding(); S.lv = 0; }   // ข้อมูลค้างในเบราว์เซอร์เสีย -> เริ่มใหม่
  const ve = $('#appVer'); ve.textContent = 'v' + VER.version; ve.title = 'อัปเดตล่าสุด ' + VER.date;
  document.title += ' (v' + VER.version + ')';
  try { if (localStorage.getItem('planBeam.colorBy') === 'size') S.colorBy = 'size'; } catch (e) {}
  try { const t = JSON.parse(localStorage.getItem('planBeam.show') || 'null'); if (t) Object.keys(SHOW_DEF).forEach(k => { if (typeof t[k] === 'boolean') S.show[k] = t[k]; }); } catch (e) {}
  wire(); setTab('general'); update(); fit();
  window.__S = S; window.__update = update;
}
init();
})();
