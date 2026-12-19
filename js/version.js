/* เวอร์ชันของ PlanBeam — แก้ที่นี่ทุกครั้งที่อัปเดต และเพิ่มบันทึกใน CHANGELOG.md ให้ตรงกัน
 * รูปแบบ MAJOR.MINOR.PATCH : MAJOR = เปลี่ยนใหญ่/ไฟล์เก่าเปิดไม่ได้, MINOR = เพิ่มความสามารถ, PATCH = แก้บั๊ก/ปรับเล็กน้อย
 */
(function (root) {
  const v = { version: '1.10.1', date: '2026-12-19' };
  if (typeof module !== 'undefined' && module.exports) module.exports = v; else root.PLANBEAM_VERSION = v;
})(typeof window !== 'undefined' ? window : globalThis);
