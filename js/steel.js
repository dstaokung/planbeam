/* เหล็กรูปพรรณ: หน้าตัด (คำนวณคุณสมบัติจากขนาด) และการตรวจแบบ WSD ; ไม่พึ่ง DOM
 * หน่วย: ขนาดหน้าตัด มม. ; A ซม.², I ซม.⁴, Z ซม.³ ; หน่วยแรง กก./ซม.² (ksc) */
(function (root) {
'use strict';
const FY0 = 2400, ES = 2040000;   // ksc
const H = (d, b, tw, tf, r) => ({ k: 'H', d, b, tw, tf, r }), T = (d, b, t) => ({ k: 'T', d, b, t }), C = (d, b, c, t) => ({ k: 'C', d, b, c, t });
const RAW = [
  H(100, 100, 6, 8, 10), H(125, 125, 6.5, 9, 10), H(150, 75, 5, 7, 8), H(148, 100, 6, 9, 11), H(150, 150, 7, 10, 11), H(200, 100, 5.5, 8, 11), H(194, 150, 6, 9, 13), H(200, 200, 8, 12, 13),
  H(250, 125, 6, 9, 12), H(244, 175, 7, 11, 16), H(250, 250, 9, 14, 16), H(300, 150, 6.5, 9, 13), H(294, 200, 8, 12, 18), H(300, 300, 10, 15, 18), H(350, 175, 7, 11, 14), H(400, 200, 8, 13, 16),
  C(75, 45, 15, 2.3), C(100, 50, 20, 2.3), C(100, 50, 20, 3.2), C(125, 50, 20, 2.3), C(125, 50, 20, 3.2), C(150, 50, 20, 2.3), C(150, 50, 20, 3.2), C(150, 65, 20, 3.2), C(200, 75, 20, 3.2),
  T(50, 50, 2.3), T(50, 50, 3.2), T(75, 75, 3.2), T(100, 100, 2.3), T(100, 100, 3.2), T(100, 100, 4.5), T(125, 125, 4.5), T(150, 150, 4.5), T(150, 150, 6), T(200, 200, 6),
  T(100, 50, 3.2), T(125, 75, 3.2), T(150, 75, 4.5), T(150, 100, 4.5), T(200, 100, 4.5), T(200, 100, 6),
];
function props(s) {
  const n = s.n || 1; let A, Ix, Iy, Aw, rT = 0, cy = s.b / 2;   // cy = ระยะจากหลังหน้าตัดถึงแกน y
  if (s.k === 'H') {
    const { d, b, tw, tf, r } = s, hw = d - 2 * tf, af = (1 - Math.PI / 4) * r * r, y = hw / 2 - 0.2234 * r, x = tw / 2 + 0.2234 * r;   // af = มุมโค้งต่อมุม
    A = 2 * b * tf + hw * tw + 4 * af;
    Ix = (b * d ** 3 - (b - tw) * hw ** 3) / 12 + 4 * (af * y * y + 0.00755 * r ** 4);
    Iy = (2 * tf * b ** 3 + hw * tw ** 3) / 12 + 4 * (af * x * x + 0.00755 * r ** 4); Aw = d * tw;
    rT = Math.sqrt((tf * b ** 3 / 12) / (b * tf + hw * tw / 6)) / 10;   // รัศมีไจเรชันของปีกอัด + 1/3 เอวส่วนอัด (ซม.)
  } else if (s.k === 'T') {
    // มุมนอก 2t มุมใน t
    const R = (w, h, r) => { const q = (1 - Math.PI / 4) * r * r, e = o => o / 2 - 0.2234 * r; return [w * h - 4 * q, w * h ** 3 / 12 - 4 * (q * e(h) ** 2 + 0.00755 * r ** 4), h * w ** 3 / 12 - 4 * (q * e(w) ** 2 + 0.00755 * r ** 4)]; };
    const o = R(s.b, s.d, 2 * s.t), i = R(s.b - 2 * s.t, s.d - 2 * s.t, s.t); [A, Ix, Iy] = o.map((v, k) => v - i[k]); Aw = 2 * s.d * s.t;
  } else {
    // เส้นกึ่งกลางความหนา มุมดัดรัศมี 1.5t: รวมทีละชิ้นเล็ก (ครึ่งบน × 2)
    const { d, b, c, t } = s, r = 1.5 * t, h = (d - t) / 2, w = b - t, l = c - t / 2; let a = 0, sx = 0, ix = 0, iy = 0;
    const add = (x, y, ds, cos) => { const q = t * ds; a += q; sx += q * x; ix += q * y * y + t ** 3 / 12 * ds * cos * cos; iy += q * x * x + t ** 3 / 12 * ds * (1 - cos * cos); }, N = 200;
    for (let i = 0; i < N; i++) { const f = (i + 0.5) / N, th = f * Math.PI / 2, da = r * Math.PI / 2 / N;
      add(0, f * (h - r), (h - r) / N, 0); add(r + f * (w - 2 * r), h, (w - 2 * r) / N, 1); add(w, h - r - f * (l - r), (l - r) / N, 0);
      add(r - r * Math.cos(th), h - r + r * Math.sin(th), da, Math.sin(th)); add(w - r + r * Math.sin(th), h - r + r * Math.cos(th), da, Math.cos(th)); }
    A = 2 * a; Ix = 2 * ix; cy = 2 * sx / A + t / 2; Iy = 2 * iy - (2 * sx) ** 2 / A; Aw = d * t;
    if (n === 2) { Iy = 2 * (Iy + A * (b - cy) ** 2); cy = 0; }   // ซีคู่หันปากชนกัน แกนอยู่ที่รอยประกบ
  }
  A /= 100; Ix /= 1e4; Iy /= 1e4; Aw /= 100;
  return { A: A * n, Ix: Ix * n, Iy, rx: Math.sqrt(Ix / A), ry: Math.sqrt(Iy / (A * n)), Zy: Iy / ((s.b - cy) / 10), Zx: Ix * n / (s.d / 20), Aw: Aw * n, w: A * n * 0.785, rT };
}
const SEC = {}, reg = (key, name, s) => { SEC[key] = Object.assign({ key, name, B: s.b * (s.n || 1) }, s, props(s)); };
RAW.forEach(s => {
  if (s.k === 'H') reg(`H${s.d}x${s.b}`, `H ${s.d}×${s.b}×${s.tw}×${s.tf}`, s);
  else if (s.k === 'T') reg(`T${s.d}x${s.b}x${s.t}`, `กล่อง ${s.d}×${s.b}×${s.t}`, s);
  else { reg(`C${s.d}x${s.b}x${s.t}`, `C ${s.d}×${s.b}×${s.c}×${s.t}`, s); reg(`2C${s.d}x${s.b}x${s.t}`, `2C ${s.d}×${s.b}×${s.c}×${s.t}`, Object.assign({}, s, { n: 2 })); }
});
const FAMILY = [['H', 'เหล็ก H (WF)'], ['T', 'เหล็กกล่อง'], ['2C', 'ตัวซีคู่ประกบเป็นกล่อง'], ['C', 'ตัวซีเดี่ยว']], famOf = s => s.k === 'C' && s.n === 2 ? '2C' : s.k;
const DEF_SEC = 'H200x100';

/* หน่วยแรงดัดที่ยอมให้ (ksc) ; Lb = ระยะค้ำข้างปีกอัด (ม.) ; Cb = 1
 * H: AISC ASD (F1-6..F1-8) ไม่ใช้ค่า 0.66Fy ; กล่อง/ซีคู่ = 0.6Fy ; ซีเดี่ยว: AISI ASD โก่งข้าง-บิด ตัวหาร 1.67 */
function allowBend(s, fy, Lb) {
  const top = 0.6 * fy, L = Lb * 100; if (!(L > 0) || s.k === 'T' || s.n === 2) return top;
  if (s.k === 'H') {
    const x = L / s.rT, a = x <= Math.sqrt(7.171e6 / fy) ? top : x <= Math.sqrt(3.5857e7 / fy) ? (2 / 3 - fy * x * x / 1.0757e8) * fy : 1.195e7 / (x * x);
    return Math.min(top, Math.max(a, 8.437e5 / (L * (s.d / 10) / (s.b * s.tf / 100))));
  }
  const Fe = Math.PI ** 2 * ES * (s.d / 10) * (s.Iy / 2) / (s.Zx * L * L), Fc = Fe >= 2.78 * fy ? fy : Fe > 0.56 * fy ? 10 / 9 * fy * (1 - 10 * fy / (36 * Fe)) : Fe;
  return Math.min(top, Fc / 1.67);
}
/* หน่วยแรงอัดที่ยอมให้ (AISC ASD E2) ; kl = KL/r */
function allowComp(fy, kl) {
  const Cc = Math.sqrt(2 * Math.PI ** 2 * ES / fy), x = kl / Cc;
  return kl <= Cc ? (1 - x * x / 2) * fy / (5 / 3 + 3 * x / 8 - x ** 3 / 8) : 12 * Math.PI ** 2 * ES / (23 * kl * kl);
}
/* ชิ้นส่วนรับดัด + แรงตามแนวแกน ; f เพิ่ม: N อัด กก., T ดึง กก., Lx ช่วงแกนหลัก ม., My กก.·ม. (ดัดแกนรอง) */
const thinW = (s, fy, w) => (w - 3 * s.t) / s.t > 1995 / Math.sqrt(fy);   // กล่อง: ความกว้างราบ = กว้าง − 3t (AISC ASD B5.1) เทียบ 238/√Fy(ksi)
function checkMember(s, fy, f) {
  const r = check(s, fy, { M: f.M || 0, V: f.V || 0, Lb: f.Lb || 0, defs: f.defs }), N = f.N || 0;
  r.fby = (f.My || 0) * 100 / s.Zy; r.ft = (f.T || 0) / s.A; r.Ft = 0.6 * fy; r.fa = N / s.A; r.Fa = 0; let ra = 0, amp = 1;
  if (N > 0) { const kx = (f.Lx || 0) * 100 / s.rx; r.kl = Math.max(kx, (f.Lb || 0) * 100 / s.ry); r.Fa = allowComp(fy, r.kl); ra = r.fa / r.Fa; const Fe = kx > 0 ? 12 * Math.PI ** 2 * ES / (23 * kx * kx) : Infinity; amp = r.fa < Fe ? 1 / (1 - r.fa / Fe) : Infinity; }
  if (N > 0 && s.k === 'T' && thinW(s, fy, Math.max(s.d, s.b))) r.thin = true;
  r.rs = ra + (r.rb ? r.rb * amp : 0) + r.fby / r.Ft + r.ft / r.Ft;   // รวมหน่วยแรงตามแนวแกนและดัดสองแกน
  r.ratio = Math.max(r.rs, r.rv, r.rd); r.ok = r.ratio <= 1.0005 && !r.thin && !(r.kl > 200); return r;
}
/* f: { M กก.·ม., V กก., Lb ม., defs: [{ y ซม., lim ซม., L, cant }] } */
function check(s, fy, f) {
  const Fb = allowBend(s, fy, f.Lb), fb = f.M * 100 / s.Zx, Fv = 0.4 * fy, fv = f.V / s.Aw, df = (f.defs || []).reduce((m, q) => !m || q.y / q.lim > m.y / m.lim ? q : m, null);
  const rb = fb / Fb, rv = fv / Fv, rd = df ? df.y / df.lim : 0, thin = s.k === 'T' && thinW(s, fy, s.b), ratio = Math.max(rb, rv, rd);
  return { Fb, fb, Fv, fv, def: df, rb, rv, rd, ratio, thin, ok: ratio <= 1.0005 && !thin };
}
const api = { SEC, FAMILY, famOf, DEF_SEC, FY0, ES, allowBend, allowComp, check, checkMember };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BeamSteel = api;
})(typeof window !== 'undefined' ? window : globalThis);
