// ตรวจว่าเลขเวอร์ชันใน js/version.js ตรงกับรายการบนสุดของ CHANGELOG.md
const fs = require('fs'), path = require('path');
const V = require('../js/version.js');
const log = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
const m = log.match(/^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})/m);
if (!m) { console.log('FAIL: ไม่พบรายการเวอร์ชันใน CHANGELOG.md'); process.exit(1); }
if (m[1] !== V.version || m[2] !== V.date) {
  console.log(`FAIL: version.js = ${V.version} (${V.date}) แต่ CHANGELOG.md บนสุด = ${m[1]} (${m[2]})`); process.exit(1);
}
console.log(`OK version ${V.version} (${V.date}) ตรงกับ CHANGELOG.md`);
