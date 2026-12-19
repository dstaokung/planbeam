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

console.log(fail ? `FAIL engine-test: ผิด ${fail} จาก ${pass + fail}` : `OK engine-test: ผ่าน ${pass} รายการ`);
if (fail) process.exitCode = 1;
