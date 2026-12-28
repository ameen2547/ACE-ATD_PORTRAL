/**
 * ============================================================================
 * ACE WORK ATTENDANCE | Fingerprint Attendance Web App System
 * Backend Script: Code.gs
 * ============================================================================
 */

const SOURCE_SPREADSHEET_ID = PropertiesService.getScriptProperties().getProperty('SOURCE_SPREADSHEET_ID') || ''; // Configure in Apps Script Script Properties; never commit real spreadsheet IDs.

// Where the employee roster lives. 'source' (default, the original behaviour): the
// external source spreadsheet is authoritative and the sync rewrites 'vj mc all'.
// 'portal': the portal's own 'vj mc all' sheet is the employee database; members are
// added and edited only in the app, and the source spreadsheet is no longer read or
// written. Switched by a Super Admin on the Employee registry page (setRosterMode).
const ROSTER_MODE_KEY_ = 'ROSTER_MODE';
function rosterMode_() {
  try { return PropertiesService.getScriptProperties().getProperty(ROSTER_MODE_KEY_) === 'portal' ? 'portal' : 'source'; } catch (e) { return 'source'; }
}
function isPortalRosterPrimary_() { return rosterMode_() === 'portal'; }
// True when member changes must also be written to the source spreadsheet.
function sourceRosterActive_() { return !!SOURCE_SPREADSHEET_ID && !isPortalRosterPrimary_(); }

// Version of this release. Raise it (and CLIENT_APP_VERSION in Index.html) with every update,
// so the System status page can show what is deployed and open pages can offer a reload.
const APP_VERSION = '1.43.1';
const APP_RELEASE_DATE = '2026-12-28';
const APP_CHANGELOG_ = [
  { version: '1.43.1', date: '2026-12-28', title: 'แก้การเปิดเว็บ HR แยก',
    notes: ['เว็บ HR แยกโหลดหน้าแบบบีบอัด และแสดงรหัสปัญหาเมื่อเปิดไม่ได้'] },
  { version: '1.43.0', date: '2026-12-28', title: 'งาน HR ครบขั้นตอนขึ้น',
    notes: ['HR เชื่อม LINE ได้: แจ้งเมื่อมีผู้สมัครใหม่ ส่งรูปและวิดีโอครบ หรือตอบนัดออดิชัน และพิมพ์ "ผู้สมัคร" ในแชทเพื่อดูสรุป',
      'นัดออดิชันผ่าน LINE: ส่งเวลาให้ผู้สมัครแตะเลือกในแชท ระบบบันทึกนัดและเตือนก่อนถึงเวลา',
      'ลิงก์รับสมัครแยกตามช่องทาง (TikTok, Facebook, Instagram, LINE, เพื่อนแนะนำ, ป้าย) พร้อมตารางสรุปว่าช่องทางไหนได้คนที่ผ่าน',
      'รับเข้าทำงานแล้วกดเพิ่มเป็นพนักงานได้จากหน้าผู้สมัคร',
      'หน้าแรกของ HR "วันนี้" รวมคำขอรออนุมัติ ผู้สมัคร นัดออดิชัน และสัญญาหรือทดลองงานที่ใกล้ครบ',
      'แฟ้มพนักงานเก็บเอกสารพร้อมวันหมดอายุ และมีเช็กลิสต์เข้างานและลาออก'] },
  { version: '1.42.0', date: '2026-12-28', title: 'ระบบแยกสำหรับ HR',
    notes: ['หน้า HR มีลิงก์ของตัวเอง (เมนู จัดการผู้ดูแลระบบ > ระบบ HR) เห็นเฉพาะงานสรรหา พนักงาน เวลา และวันลา ใช้ข้อมูลชุดเดิม',
      'บัญชีบทบาทใหม่ HR และ HR รับสมัคร (เห็นเฉพาะผู้สมัครและแชท LINE) ทั้งสองแบบไม่เห็นเงินเดือน KPI และการตั้งค่าระบบ เปลี่ยนบทบาทบัญชีเดิมได้จากปุ่มแก้ไข',
      'รองรับเว็บ HR ที่แยกเป็นอีกโปรเจกต์ เชื่อมด้วยรหัสที่ Super Admin สร้าง'] },
  { version: '1.41.0', date: '2026-12-28', title: 'ส่งวันมาทำงานไป ACE Connect',
    notes: ['นับจากชีตรายเดือน VJ วันที่มียอด และ MC วันที่มีชื่อในช่อง รวมกับที่แก้ในหน้าตารางงานรายเดือน ไม่ส่งตัวเลขยอด',
      'ช่องที่ยังไม่กรอกจะไม่ถูกนับเป็นวันหยุด'] },
  { version: '1.40.0', date: '2026-12-28', title: 'จัดตารางงานจาก ACE Connect ได้',
    notes: ['แอดมินเพิ่ม แก้ ยกเลิก และประกาศคิว MC และตั้งวันทำงานของพนักงานจากหน้า ตารางงาน ใน ACE Connect ได้ ระบบบันทึกลงชีตเดิมและตรวจคิวซ้อน วันลา และงวดที่ปิดเหมือนหน้าจัดคิว',
      'ใช้ได้เฉพาะตอนที่ Super Admin เปิดการส่งข้อมูลไป ACE Connect และส่งวันทำงาน เวลาทำงาน และวันหยุดเพิ่มไปด้วย'] },
  { version: '1.39.0', date: '2026-12-28', title: 'รวมข้อมูลไว้ใน ACE Connect มากขึ้น',
    notes: ['การส่งข้อมูลไป ACE Connect เพิ่มวันลา OT คำขอแก้เวลา และตารางคิวที่ประกาศแล้ว ชีตเดิมยังเป็นข้อมูลหลัก ระบบอ่านอย่างเดียว',
      'ไม่ส่งเหตุผลการลา OT หรือการแก้เวลา และถ้าข้อมูลมีมาก ระบบจะทยอยส่งในรอบชั่วโมงถัดไป'] },
  { version: '1.38.0', date: '2026-12-28', title: 'ส่งข้อมูลพนักงานไป ACE Connect',
    notes: ['Super Admin เปิดส่งรายชื่อพนักงานและเวลาเข้างานไป ACE Connect ได้ในเมนู "ย่อลิงก์" ระบบส่งทุกชั่วโมงเฉพาะส่วนที่เปลี่ยน',
      'ส่งเฉพาะรหัส ชื่อ ทีม ตำแหน่ง วันเริ่มงาน กะ และเวลาเข้า-ออก ไม่ส่งข้อมูลติดต่อ บัตรประชาชน หรือเงินเดือน ปิดไว้จนกว่าจะเปิดเอง'] },
  { version: '1.37.0', date: '2026-12-27', title: 'ตามผู้สมัคร VJ / MC ไม่ให้ตกหล่น',
    notes: ['บอทบอกผู้สมัครว่ายังขาดรูปหรือวิดีโออะไร ทุกครั้งที่ส่งไฟล์หรือถามสถานะ',
      'หน้าสรรหามีป้าย ไฟล์ครบ / ยังขาด ตัวกรองคนที่ยังไม่เข้าแชท LINE หรือไฟล์ไม่ครบ และปุ่มโทร',
      'เตือนใบสมัครที่ยังไม่ตัดสินและค้างนาน (ตั้งจำนวนวันได้ เริ่มต้น 30 วัน)'] },
  { version: '1.35.0', date: '2026-12-27', title: 'ใบสมัคร VJ / MC ละเอียดขึ้น พร้อมรูปและวิดีโอ',
    notes: ['ใบสมัครถามอายุ ประสบการณ์กี่ปี เคยทำที่ไหนมาบ้าง ลิงก์ผลงาน และคำถามเพิ่มเติมที่ตั้งเองได้ในแท็บตั้งค่า',
      'ข้อมูลที่กรอกถูกส่งไปในแชท LINE ด้วย และแจ้งผู้มีสิทธิ์สรรหาแบบครบทุกข้อ',
      'ระบบขอรูปและวิดีโอตามตำแหน่ง VJ / MC ในแชท แล้วเก็บเข้าหน้าผู้สมัครให้เปิดดูได้'] },
  { version: '1.34.0', date: '2026-12-27', title: 'ย่อลิงก์ด้วย ACE Connect',
    notes: ['เมนูใหม่ "ย่อลิงก์" สำหรับผู้ดูแลระบบ: วางลิงก์แล้วได้ลิงก์ย่อพร้อม QR ตั้งชื่อลิงก์เองได้ และเห็นจำนวนคลิก',
      'ปุ่มแชร์ที่มุมบนของทุกหน้า ได้ลิงก์ย่อและ QR ที่เปิดตรงหน้านั้นหลังเข้าสู่ระบบ',
      'ลิงก์รับสมัคร ลิงก์ลงทะเบียน QR ลิงก์ระบบ และลิงก์ของระบบ ACE อื่นย่อให้อัตโนมัติ',
      'Super Admin ใส่ API key ของ ACE Connect ครั้งเดียวก่อนเริ่มใช้ ลิงก์เข้าสู่ระบบส่วนตัวย่อไม่ได้เพื่อความปลอดภัย'] },
  { version: '1.33.0', date: '2026-12-27', title: 'เข้า ACE Connect ด้วยบัญชี ACE WORK',
    notes: ['เมนู QR & ระบบ ACE มี ACE Connect (ย่อลิงก์) เพิ่ม กดเปิดแล้วเข้าด้วยบัญชี ACE WORK ได้เลย ครั้งแรกเลือกผูกบัญชีเดิมหรือสร้างบัญชีใหม่',
      'เพิ่มลิงก์ ACE System Monitoring (สถานะระบบ) ซึ่งเข้าด้วยบัญชี Google ขององค์กรตามเดิม',
      'ทั้งสองระบบจะแสดงเมื่อ Super Admin ใส่ลิงก์แล้ว'] },
  { version: '1.32.0', date: '2026-12-27', title: 'รับสมัคร VJ / MC ออนไลน์ ต่อเข้าแชท LINE OA',
    notes: ['ฟอร์มสมัครงานสาธารณะ (ปิดไว้จนกว่าจะเปิดในแท็บตั้งค่าของหน้า PK · สรรหา · ทรัพย์สิน) กรอกเสร็จแล้วพาเข้าแชท LINE OA พร้อมข้อความที่พิมพ์ไว้ให้',
      'ใบสมัครเข้าหน้าสรรหาทันที และแจ้งผู้มีสิทธิ์สรรหาทาง LINE',
      'เมื่อผู้สมัครกดส่งข้อความในแชท ระบบผูก LINE กับใบสมัครและตอบสถานะให้เอง ทีมงานอ่านและตอบแชทได้จากหน้าผู้สมัคร'] },
  { version: '1.31.0', date: '2026-12-26', title: 'PK สรรหา ชุด/อุปกรณ์ และขอซื้อตามงบ (เฟส 5)',
    notes: ['หน้าใหม่ \'PK · สรรหา · ทรัพย์สิน\' (ปิดไว้จนกว่าจะเปิดใช้): กิจกรรม PK ที่ผู้จัดกรอกกติกาเองและต้องยืนยันก่อนเริ่ม บันทึกหรือนำเข้าคะแนน จัดอันดับตามกติกาการตัดสินเสมอ และจอ LED',
      'คะแนนพิเศษและการปรับคะแนนต้องให้อีกคนอนุมัติ ถ้าเสมอแล้วกติกาตัดสินไม่ได้ ระบบไม่ให้ปิดคะแนนจนผู้มีสิทธิ์กำหนดลำดับพร้อมเหตุผล',
      'สรรหา VJ/MC: ผู้สมัคร ให้คะแนนออดิชันตามเกณฑ์ที่ตั้งเอง การตัดสินโดยคนพร้อมเหตุผล และล้างข้อมูลติดต่อของผู้ไม่ผ่านตามระยะเวลาที่กำหนด',
      'ชุดและอุปกรณ์: จอง ยืม คืน นับสต็อก ไม่ให้จองซ้อนเกินจำนวนหรือสต็อกติดลบ · ขอซื้อตามงบแผนก ผู้ขออนุมัติเองไม่ได้ และอนุมัติเกินงบคงเหลือไม่ได้'] },
  { version: '1.30.0', date: '2026-12-26', title: 'เป้า KPI และชั่วโมง LIVE จากชีตอัตโนมัติ',
    notes: ['หน้า KPI อ่านเป้ารายคนจากแผ่นงาน KPI_Targets ในชีต ACE Content เอง ไม่ต้องกรอกซ้ำ',
      'เป้าของทีมและทั้งบริษัทคือผลรวมเป้ารายคน จึงเห็น % ที่ทำได้ คาดการณ์สิ้นเดือน และยอดที่ต้องทำต่อวันของทุกทีม',
      'แท็บเป้าหมายบอกว่าใครยังไม่มีเป้า และชื่อไหนในชีตไม่ตรงกับเดือนนั้น ถ้าตั้งเป้าในระบบ จะใช้ค่าที่ตั้งแทนชีต',
      'หน้า KPI แสดงชั่วโมง LIVE และ Diamonds ต่อชั่วโมงของแต่ละทีมจากชีต อ่านแบบ ชั่วโมง.นาที และแจ้งช่องที่ควรตรวจ'] },
  { version: '1.29.0', date: '2026-12-26', title: 'เปรียบเทียบ KPI ย้อนหลังหลายเดือน',
    notes: ['หน้าใหม่ "เปรียบเทียบ KPI ย้อนหลัง" เทียบยอด Diamonds ของทุกทีมและ VJ ทุกคนหลายเดือนในตารางเดียว พร้อม % เปลี่ยนจากเดือนก่อน (MoM)',
      'นับ VJ ตามรหัสพนักงาน (ID) บอกว่าใครย้ายทีมจากไหนไปไหน ใครเป็น VJ ใหม่ของเดือนล่าสุด และใครลาออกแล้ว',
      'เลือกช่วงเดือน ค้นหาชื่อ กรองทีม และส่งออกเป็น PDF หรือ Excel ได้'] },
  { version: '1.28.0', date: '2026-12-26', title: 'ดีไซน์ใหม่โทนฟ้า เมนูจัดหมวด โปรไฟล์เปิดไวขึ้น',
    notes: ['เมนูซ้ายจัดเป็นหมวดพร้อมสีประจำหมวด กดชื่อหมวดเพื่อพับหรือกางได้ บนมือถือใช้หมวดและสีเดียวกัน',
      'หน้าโปรไฟล์และแฟ้มพนักงานเปิดทันทีที่กด แล้วเติมสถิติและข้อมูล TikTok เมื่อโหลดเสร็จ',
      'แก้หน้าต่างโหลดค้าง ข้อความแจ้งเตือนที่ไปอยู่หลังหน้าต่างอื่น และหน้าต่างที่กดปิดแล้วไม่ปิด',
      'โทนสีใหม่ ฟ้า ขาว และชมพูจากโลโก้ และหน้าเข้าสู่ระบบเป็นภาพท้องฟ้าที่เปลี่ยนตามเวลาจริง'] },
  { version: '1.27.0', date: '2026-12-25', title: 'ยอดรายวัน / รายเดือนจากชีตอัตโนมัติ',
    notes: ['หน้าใหม่ "ยอดรายวัน / รายเดือน" แสดงยอด Diamonds รายวัน รายคน และรายเดือนของทุกทีมจากชีต ACE Content โดยอ่านใหม่เองทุก 2 นาที',
      'หน้า KPI ใช้ยอดจากชีตเดียวกันโดยไม่ต้องกดนำเข้า และเริ่มที่หน่วย Diamonds',
      'แจ้งจุดที่ยอดรวมในชีตไม่ตรงกับผลบวกยอดรายวัน'] },
  { version: '1.25.0', date: '2026-12-25', title: 'วันหยุดประจำทีม',
    notes: ['เมนูใหม่ "วันหยุดประจำทีม" ตั้งวันหยุดให้ทีมเดียว หลายทีม หรือทุกทีมได้ในครั้งเดียว เลือกเป็นช่วงวันได้',
      'เห็นวันหยุดของแต่ละทีม วันหยุดที่จะถึง และวันหยุดประจำสัปดาห์ในหน้าเดียว',
      'วันหยุดเข้าตารางงานรายเดือน คำนวณวันทำงาน ขาดงาน วันลา และคิว MC ให้เอง พนักงานเห็นรายการวันหยุดของทีมตัวเองใต้ปฏิทิน',
      'MC ใช้วันหยุดของทีมประจำ และของทีมที่ลงงานในวันนั้น ไม่รวมทีมอื่นที่เคยไปช่วยในเดือนเดียวกัน'] },
  { version: '1.24.0', date: '2026-12-25', title: 'บัตรพร้อมข้อมูล TikTok ในหน้าแอดมิน',
    notes: ['แอดมินมีบัตรของตัวเองพร้อมข้อมูล TikTok เปิดได้จากรูปหรือปุ่มบัตรที่มุมล่างของเมนู และแก้ TikTok ID ได้ในหน้าต่างเดียวกัน',
      'หน้าโปรไฟล์และแฟ้มพนักงานแสดงเป็นบัตรพนักงานแบบเดียวกับที่พนักงานเห็น'] },
  { version: '1.23.0', date: '2026-12-25', title: 'ข้อมูลโปรไฟล์ TikTok บนบัตรและหน้าโปรไฟล์',
    notes: ['บัตรพนักงานแสดงชื่อ คำอธิบาย ผู้ติดตาม ถูกใจ และจำนวนวิดีโอจาก TikTok',
      'แอดมินเห็นข้อมูลเดียวกันในหน้าโปรไฟล์และแฟ้มพนักงาน และกดดึงข้อมูลใหม่ได้',
      'ระบบดึงใหม่เองเมื่อข้อมูลเก่ากว่า 6 ชั่วโมง ถ้า TikTok ไม่ตอบ จะแสดงข้อมูลครั้งล่าสุดพร้อมเวลา'] },
  { version: '1.22.0', date: '2026-12-25', title: 'บัตรพนักงานบนหน้าหลักพนักงาน',
    notes: ['การ์ดบนหน้าหลักพนักงานเป็นบัตรพนักงาน: รูป ชื่อ ตำแหน่ง ทีม รหัสพนักงาน และ TikTok ID',
      'แสดงวันเริ่มงานและอายุงาน แทนเวลาเข้างานกะและเวลาถือว่าสาย'] },
  { version: '1.21.0', date: '2026-12-25', title: 'สรุปข้อมูลและแท็บสถานะในหน้าจัดการพนักงาน',
    notes: ['หน้า "จัดการพนักงาน" แสดงจำนวนพนักงานทั้งหมด ทำงานอยู่ พ้นสภาพ บัญชีถูกล็อก และเข้าใหม่เดือนนี้ พร้อมจำนวนแยกตามตำแหน่งและทีม',
      'มีแท็บ ทั้งหมด / ทำงานอยู่ / พ้นสภาพ/ลาออก / บัญชีถูกล็อก พร้อมจำนวนคนในแต่ละแท็บ',
      'พิมพ์ PDF และดาวน์โหลด Excel ได้เฉพาะคนในแท็บที่เลือก'] },
  { version: '1.20.0', date: '2026-12-25', title: 'โหมดนักพัฒนา: แอดมินเปิดดูหน้าของพนักงาน',
    notes: ['Super Admin เปิดโหมดนักพัฒนาได้ที่เมนู "โหมดนักพัฒนา" เมื่อเปิดแล้ว แอดมินเลือกพนักงานและดูหน้าระบบแบบที่คนนั้นเห็นได้',
      'ดูได้อย่างเดียว ระบบไม่ให้ส่งหรือแก้ข้อมูลแทนพนักงาน และไม่แสดงสลิปเงินเดือน',
      'ทุกครั้งที่เปิดดูมีบันทึกในประวัติการใช้งานว่าใครดูหน้าของใคร'] },
  { version: '1.19.0', date: '2026-12-25', title: 'คำนวณวันทำงานจากชีตรายเดือน',
    notes: ['หน้า "คำนวณวันทำงาน" นับวันจากชีตรายเดือน และแสดงวันจากสแกนนิ้วไว้เทียบ',
      'คนที่ไม่มีข้อมูลในชีต หรือเดือนที่ยังไม่มีแผ่นงาน ใช้สแกนนิ้วแทน และมีป้ายบอก',
      'สรุปทำเงินเดือนและ ACE Pay ใช้จำนวนวันชุดเดียวกัน ค่าที่กรอกเองยังใช้ก่อนเสมอ'] },
  { version: '1.18.0', date: '2026-12-25', title: 'ตารางงานรายเดือนในหน้าพนักงาน',
    notes: ['พนักงานเห็นตารางงานรายเดือนของตัวเองบนหน้าหลัก: วันทำงาน วันหยุด วันลา และ OT',
      'กดลูกศรเพื่อดูเดือนก่อนหน้าหรือเดือนถัดไป แตะวันที่เพื่อดูรายละเอียดของวันนั้น',
      'MC เห็นด้วยว่าวันไหนอยู่ทีมไหน',
      'ข้อมูลชุดเดียวกับหน้า "ตารางงานรายเดือน" ของแอดมิน แต่ละคนเห็นเฉพาะของตัวเอง'] },
  { version: '1.17.0', date: '2026-12-25', title: 'ดีไซน์ใหม่ทั้งบนคอมและมือถือ',
    notes: ['หน้าตาใหม่ทั้งบนคอมและมือถือ อ่านง่ายขึ้น ฟีเจอร์และข้อมูลเดิมอยู่ครบ',
      'คอม: แถบเมนูสีดำตามโลโก้ แถบบนบอกชื่อหน้าที่เปิดอยู่ ตัวเลขสรุปใหญ่ขึ้น',
      'มือถือ: แถบเมนูลอยด้านล่าง เมนูทั้งหมดเปิดเป็นแผ่นปุ่มใหญ่ กดง่ายด้วยมือเดียว',
      'หน้าหลักพนักงาน: เห็นเวลาเข้างานทันที พร้อมปุ่มลัด ขอลา ส่ง OT แก้เวลา และ QR',
      'หน้าเข้าสู่ระบบใหม่ มีนาฬิกาเวลาไทย',
      'กราฟใช้สีเดียวกันทุกหน้า: ปกติสีม่วง สายสีเหลืองอำพัน'] },
  { version: '1.16.0', date: '2026-12-24', title: 'เข้าสู่ระบบด้วย QR และลิงก์ไป ACE Portal / ACE Live Tracking',
    notes: ['เมนูใหม่ "QR & ระบบ ACE": สร้าง QR ส่วนตัว สแกนด้วยกล้องมือถือแล้วเข้าสู่ระบบได้ทันที ไม่ต้องพิมพ์รหัส',
      'สแกนแล้วเลือกได้ว่าจะไประบบไหน: ACE WORK ATTENDANCE, ACE Portal หรือ ACE Live Tracking',
      'Super Admin ใส่ลิงก์ของแต่ละระบบ และออกบัตร QR ให้พนักงานรายคนหรือทั้งทีมเพื่อพิมพ์แจก',
      'QR ลงทะเบียนใบเดียวใช้ได้ทุกคน: คนที่มีชื่อในระบบแล้วสแกน ยืนยันด้วยรหัสเดิมครั้งเดียว แล้วได้ QR ส่วนตัว',
      'QR หาย กดสร้างใหม่หรือยกเลิกได้ทันที ตั้งรหัสผ่านใหม่หรือล็อกบัญชีจะยกเลิก QR เดิมให้เอง',
      'ผู้ดูแลระบบใช้ QR แบบครั้งเดียว อายุ 3 นาที',
      'เปิด ACE Portal และ ACE Live Tracking จากระบบนี้ได้โดยไม่ต้องล็อกอินซ้ำ (หลัง Super Admin ตั้งรหัสเชื่อมระบบ)'] },
  { version: '1.15.0', date: '2026-12-21', title: 'ตารางงาน: นับ OT แก้ไขรายวันได้เอง จัดการวันหยุด และ VJ ดึงจากชีตรายเดือน',
    notes: ['ตารางงานรายเดือนมีคอลัมน์ วันหยุด และ OT (วันและชั่วโมง) ทำงานในวันหยุดนับเป็นวัน OT และรวม OT ที่อนุมัติจากหน้า OT ตามชื่อ ไม่ผูกกับทีม',
      'แตะช่องวันเพื่อดูรายละเอียดและแก้สถานะ (ทำงาน / หยุด / วันหยุด / ลา) ใส่ชั่วโมง OT และหมายเหตุได้เอง ไม่แก้ไฟล์ต้นทาง',
      'ปุ่ม "วันหยุด" หรือแตะหัววันที่เพื่อเพิ่ม/ลบวันหยุด วันหยุด (H) สีแดงอมชมพู แยกจากวันหยุดปกติ OFF (–) สีเทา',
      'ตารางงาน VJ ใช้สแกนนิ้วก่อน ถ้ายังไม่มีไฟล์สแกนหรือวันที่ยังไม่สแกน ดึงจากแผ่นงานรายเดือนในไฟล์ ACE Content (ยอดรายวัน = ทำงาน, OFF, HOLIDAY)'] },
  { version: '1.15.0', date: '2026-12-21', title: 'จัดคิว MC อัตโนมัติตามทีมประจำ และแก้คิวเมื่อมีคนลา',
    notes: ['ตารางคิว MC แท็บใหม่ "จัดคิวตามทีมประจำ": MC แต่ละคนลงคิวของทีมที่ประจำอยู่ในวันทำงานของตัวเอง (ข้ามวันหยุด) ใช้ห้องและเวลาของทีม ดูตัวอย่างก่อนบันทึกเป็นฉบับร่าง',
      'เลือกใช้วันทำงานจากระบบ หรือจากตารางงาน MC รายเดือนในชีต ACE Content ได้ กดซ้ำได้ วันที่มีคิวอยู่แล้วจะไม่ถูกแตะ',
      'คนที่ลา: คิวเหลือที่ว่างพร้อมหมายเหตุ และในตารางคิวมีกล่อง "คิวที่ต้องแก้เพราะมีคนลา" กดหาคนแทน เปลี่ยนตัว หรือนำออกได้ทันที'] },
  { version: '1.14.0', date: '2026-12-21', title: 'ลายน้ำในไฟล์รายงานทุกไฟล์ และตารางงานรายเดือนแบบมีหัวรายงานและช่องลายเซ็น',
    notes: ['ไฟล์ PDF, Excel และ Word ที่ส่งออกจากระบบมีลายน้ำ ACE WORK ATTENDANCE พร้อมชื่อผู้ออกรายงานและเวลา (หน้าพิมพ์ก็มีลายน้ำ)',
      'Excel: ลายน้ำเป็นภาพพื้นหลังของชีตและพิมพ์ออกทุกหน้า ท้ายกระดาษบอกผู้ออกรายงาน · Word เปลี่ยนเป็นไฟล์ .docx จริง มีโลโก้ รายละเอียดรายงาน และช่องลายเซ็น',
      'PDF ตารางงานรายเดือน: หัวรายงานมีโลโก้ เลขที่เอกสาร ผู้ออกรายงาน งวด ทีม แหล่งข้อมูล ตัวเลขสรุป และช่องลายเซ็นผู้จัดทำ ผู้ตรวจสอบ ผู้อนุมัติด้านล่าง',
      'รายชื่อพนักงานและคิว MC ส่งออกเป็น Excel (มีลายน้ำ) แทน CSV'] },
  { version: '1.13.0', date: '2026-12-20', title: 'แจ้งเตือนรายบุคคลผ่าน LINE OA และหน้าสรุปสำหรับผู้ดูแล (ปิดไว้จนกว่าเจ้าของจะเปิด)',
    notes: ['พนักงานและผู้ดูแลแต่ละคนเชื่อม LINE ของตัวเองได้จากเมนู "LINE แจ้งเตือน" ด้วยรหัส 6 หลัก แล้วรับแจ้งเตือนส่วนตัว เช่น ผลการลา OT แก้เวลา ตารางคิว สลิป',
      'ในแชท LINE พิมพ์ เวลา / ลา / OT / ตาราง / สลิป / คำขอ / ประกาศ (พนักงาน) หรือ รออนุมัติ / สรุป / KPI / คิว (ผู้ดูแล) ได้ทันทีโดยไม่ใช้โควตา',
      'หน้า "LINE OA" ของผู้ดูแล: ใครเชื่อมแล้ว ข้อความที่ส่ง ได้รับ ไม่สำเร็จ รายคนและรายทีม โควตาของเดือน และส่งข้อความถึงคน ทีม หรือทุกคน',
      'ทุกระบบผ่าน LINE OA เดียว: ประกาศ ตารางคิว MC สลิป คำขอ KPI และเมนูลัดใต้แชท ผู้ดูแลกดอนุมัติวันลา OT แก้เวลา และคำขอได้ในแชท'] },
  { version: '1.12.0', date: '2026-12-20', title: 'เตรียมเงินเดือน โบนัส และสลิปเงินเดือน (ปิดไว้จนกว่าเจ้าของจะเปิด)',
    notes: ['เมนูใหม่ "เงินเดือน & สลิป" (ACE Operations Hub Phase 4): สร้างงวด เตรียมยอดจากวันทำงาน OT สาย ขาด คิว MC ที่ยืนยัน KPI และเบิกค่าใช้จ่ายที่อนุมัติ ตามกฎที่ Super Admin ยืนยัน',
      'ขั้นตอน เตรียมยอด → HR ตรวจ → การเงินอนุมัติ → ปิดงวด → เผยแพร่สลิป ปิดงวดแล้วแก้ไม่ได้ แก้หลังเผยแพร่เป็นรายการแก้ไขที่มีประวัติ',
      'พนักงานเห็นเฉพาะสลิปของตนเอง พิมพ์หรือบันทึก PDF ได้ ระบบไม่โอนเงินและไม่ตั้งอัตราเอง'] },
  { version: '1.11.1', date: '2026-12-20', title: 'ตารางงาน MC รายเดือนดึงจากชีต ACE Content',
    notes: ['หน้า "ตารางงานรายเดือน" ของ MC อ่านชื่อ MC รายวันจากแผ่นงานของเดือนนั้น (เช่น DECEMBER 2026) ในไฟล์ ACE Content โดยอัตโนมัติ',
      'แตะชื่อเพื่อดูว่าแต่ละวันอยู่ทีมไหน วันที่มี MC 2 คนนับให้ทั้งสองคน ชื่อเขียนต่างกัน (MC_naphat / Naphat) รวมเป็นคนเดียว',
      'ยังเลือกดูจากสแกนนิ้วแบบเดิมได้ ชีตต้นทางอ่านอย่างเดียว ไม่มีการแก้ไข'] },
  { version: '1.11.0', date: '2026-12-20', title: 'คำขอ & อนุมัติหลายขั้น ศูนย์แจ้งเตือน และประกาศบริษัท',
    notes: ['เมนูใหม่ "คำขอ & อนุมัติ" (ACE Operations Hub Phase 3): ขอสลับคิว แจ้งขาดคิว สลับวันทำงาน เบิกค่าใช้จ่าย และคำขอทั่วไป พนักงานยื่นและติดตามสถานะเองได้',
      'อนุมัติหลายขั้นตามเส้นทางที่ Super Admin กำหนด (ตามบทบาทหรือระบุชื่อ แบบคนใดคนหนึ่งหรือทุกคน) มีเวอร์ชันและวันที่มีผล ส่งกลับให้แก้ไขได้ และมอบหมายให้อนุมัติแทนตามช่วงวัน',
      'กันอนุมัติคำขอตัวเอง กันอนุมัติซ้ำ และกันข้อมูลที่ถูกแก้ไขระหว่างนั้น ทุกการตัดสินใจมีประวัติ',
      'หนังสือเตือน: ผู้ดูแลร่าง Super Admin อนุมัติ พนักงานกดรับทราบหรือยื่นอุทธรณ์ได้ (ระบบไม่หักเงินหรือลงโทษเอง)',
      'กระดิ่งแจ้งเตือนมุมขวาบน: คำขอใหม่ ผลอนุมัติ ตารางคิวที่เผยแพร่ และประกาศบริษัทแบบต้องกดรับทราบ ส่วนใบลา แก้เวลา และ OT ยังใช้เมนูเดิมตามปกติ'] },
  { version: '1.10.0', date: '2026-12-20', title: 'ตารางคิว MC: จัดคิวตามห้อง ตรวจคิวชน เสนอการจัดคิว ยืนยันคิว และปิดงวด',
    notes: ['เมนูใหม่ "ตารางคิว MC" (ACE Operations Hub Phase 2) ดูรายวัน/สัปดาห์/เดือน กรองทีมและห้อง ลากคิวไปวันหรือห้องอื่นได้',
      'ระบบตรวจคิวซ้อน ห้องเต็ม วันลา วันหยุด เวลาพัก และคิวข้ามเที่ยงคืน ก่อนบันทึกทุกครั้ง พร้อมเปลี่ยนตัว MC โดยเก็บประวัติคนเดิม',
      'เสนอ MC ให้คิวที่ว่างพร้อมเหตุผล (ยังไม่บันทึกจนกว่าจะกดใช้) คัดลอก/ทำซ้ำตารางรายสัปดาห์ และ Export CSV',
      'ยืนยันคิวจากข้อมูลสแกนนิ้ว (ข้อมูลไม่ครบต้องใส่เหตุผล) ปิดงวดได้เมื่อยืนยันครบ และเปิดงวดพร้อมเหตุผล',
      'ลายน้ำจางๆ ชื่อระบบ + ผู้ใช้ + วันเวลา บนทุกหน้าหลังเข้าสู่ระบบ'] },
  { version: '1.9.1', date: '2026-12-20', title: 'KPI: กดนำเข้ายอดจากไฟล์ ACE Content 月度总结 ได้โดยตรง',
    notes: ['แท็บนำเข้ายอดแสดงชีตในไฟล์ KPI (เช่น Revenue_Daily_Log และชีตรายเดือน) ให้เลือกได้ทันที ระบบอ่านอย่างเดียว ไม่แก้ไฟล์',
      'ชีตที่เคยนำเข้าแล้วจะจำการจับคู่คอลัมน์ไว้ ครั้งต่อไปกดอ่านชีต ตรวจสอบ และบันทึกได้เลย ยอดเดิมไม่ถูกนับซ้ำ',
      'Super Admin เปลี่ยนไฟล์ KPI ได้ด้วยการวางลิงก์ Google Sheets'] },
  { version: '1.9.0', date: '2026-12-20', title: 'เตรียมโมดูล ACE Operations Hub: KPI & Intelligence (ปิดไว้จนกว่าเจ้าของระบบเปิดใช้)',
    notes: ['หน้าเดิมทุกหน้าทำงานเหมือนเดิม โมดูลใหม่อยู่ในไฟล์แยก AceHub.gs / AceHubUI.html',
      'เมื่อเปิดใช้: ยอดจริงเทียบเป้า ยอดที่ควรได้ คาดการณ์สิ้นเดือน เป้าต่อวัน ความเสี่ยงรายทีม อันดับประสิทธิภาพ สัดส่วนยอด แนวโน้ม และคุณภาพข้อมูล',
      'นำเข้ายอด Coins / Diamonds / คะแนน / บาท จากไฟล์ CSV / Excel หรือชีตเดิมแบบอ่านอย่างเดียว ไม่นับซ้ำ'] },
  { version: '1.8.0', date: '2026-12-14', title: 'ตารางงานรายเดือน: ดูว่าใครทำงาน / หยุดวันไหน ทั้งเดือนในหน้าเดียว',
    notes: ['เมนูใหม่ "ตารางงานรายเดือน" แสดงทุกคนเป็นแถว ทุกวันของเดือนเป็นคอลัมน์ ✓ = ทำงาน, – = หยุด, ล = ลา (นับจากไฟล์สแกนนิ้ว)',
      'เลือกดูเฉพาะ MC, VJ หรือทุกตำแหน่ง และกรองตามทีมได้ MC แสดงทุกทีมที่ทำในเดือนนั้น',
      'เรียงคนที่ทำงานมากสุดขึ้นก่อน พร้อมจำนวนวันทำงาน / วันหยุด และ "นับแล้วกี่วัน"',
      'ใช้บนมือถือได้: ปุ่ม "ตารางงาน" ในแถบล่าง ตารางเลื่อนซ้าย–ขวาโดยชื่อค้างไว้ แตะชื่อเพื่อดูปฏิทินรายคน',
      'ส่งออก Excel และ PDF / พิมพ์ (แนวนอน A4)'] },
  { version: '1.7.4', date: '2026-12-14', title: 'รายงาน PDF ในหน้าสถานะระบบ',
    notes: ['ปุ่ม "รายงาน PDF" ในหน้าสถานะระบบ & อัปเดต: สรุปภาพรวม สิ่งที่ต้องดำเนินการ ผลตรวจทุกส่วน สถานะการอัปเดต และข้อมูลอัปเดตล่าสุด',
      'หัวรายงานและช่องลงชื่อรับทราบแบบเดียวกับรายงานอื่น'] },
  { version: '1.7.3', date: '2026-12-14', title: 'เปลี่ยนชื่อระบบเป็น ACE WORK ATTENDANCE',
    notes: ['ชื่อใหม่ในหน้าเว็บ หน้าเข้าสู่ระบบ รายงาน PDF อีเมลแจ้งเตือน และแอปคอมพิวเตอร์ (เวอร์ชัน 1.2.0)'] },
  { version: '1.7.2', date: '2026-12-14', title: 'ลิงก์ดาวน์โหลดแอปคอมพิวเตอร์รุ่นล่าสุดอยู่ในระบบ',
    notes: ['หน้าเข้าสู่ระบบมีลิงก์ดาวน์โหลดแอป Windows / Mac รุ่นล่าสุด (จาก GitHub Releases)',
      'เมนู "ดาวน์โหลดแอป PC / Mac" แสดงเลขเวอร์ชันล่าสุดและลิงก์ดูทุกเวอร์ชัน',
      'ไฟล์ติดตั้งเป็นวิธีที่แนะนำ เพราะแอปอัปเดตตัวเองอัตโนมัติ'] },
  { version: '1.7.1', date: '2026-12-14', title: 'ปรับทุกหน้าจอให้ใช้บนมือถือได้ดีขึ้น และแก้จุดเล็กๆ ในรายงาน',
    notes: ['ตารางทุกหน้าบนมือถือเป็นการ์ดกระชับ 2 คอลัมน์ ไม่ล้นจอ (รายงานเวลา, นำเข้าไฟล์สแกน, ทะเบียนพนักงาน ฯลฯ)',
      'หน้าอุปกรณ์ที่เข้าสู่ระบบบนมือถือแสดงหัวข้อตรงกับข้อมูล',
      'รายงานแสดงวันที่โดยไม่มี 00:00:00 และกราฟสรุปตามทีมแสดงข้อมูลทันที',
      'ตรวจแล้ว: การนำเข้าไฟล์สแกนนิ้ว .xlsx / .xls / .csv ทำงานเหมือนเดิม'] },
  { version: '1.7.0', date: '2026-12-14', title: 'ระบบอัปเดตอัตโนมัติบนเว็บและแอป พร้อมโลโก้ใหม่',
    notes: ['เว็บและแอปบนมือถือตรวจหาเวอร์ชันใหม่เอง กดอัปเดตครั้งเดียวโดยไม่ต้องเข้าสู่ระบบใหม่',
      'หน้าเข้าสู่ระบบอัปเดตเป็นเวอร์ชันใหม่ให้เองทันที และแสดง "มีอะไรใหม่" หลังอัปเดต',
      'แอปเดสก์ท็อป 1.1.0: Windows ดาวน์โหลดและติดตั้งอัปเดตเอง, Mac แจ้งเตือนพร้อมลิงก์ดาวน์โหลด',
      'โลโก้ใหม่ทั้งเว็บ ไอคอนแอป และรูปโปรไฟล์สำรอง'] },
  { version: '1.6.0', date: '2026-12-14', title: 'ระบบจัดการพนักงานเป็นระบบหลัก: ทะเบียนพนักงานและแฟ้มพนักงาน ใช้ข้อมูลจากฐานข้อมูลเดิม' },
  { version: '1.5.0', date: '2026-12-13', title: 'หน้าสถานะระบบ ตรวจสุขภาพทุกส่วน และแจ้งเตือนเมื่อมีเวอร์ชันใหม่' },
  { version: '1.4.0', date: '2026-12-13', title: 'สร้างรหัสเข้าระบบตัวเลข 5 หลักอัตโนมัติให้ VJ/MC ใหม่' },
  { version: '1.3.0', date: '2026-12-11', title: 'ดีไซน์เรียบหรู โหลดเร็วขึ้น export เงินเดือน งานรออนุมัติ ย้ายข้อมูลเก่า' },
  { version: '1.2.0', date: '2026-12-10', title: 'วันลา วันหยุด ขาดงาน แก้เวลา สำรองข้อมูล และแจ้งเตือนอีเมล' },
  { version: '1.1.0', date: '2026-12-10', title: 'เสริมความปลอดภัยและความเร็วฝั่งเซิร์ฟเวอร์' }
];

function passwordDigest_(password, salt, rounds) {
  const iterations = Math.max(1000, Math.min(Number(rounds) || 5000, 10000));
  let value = String(salt) + ':' + String(password);
  for (let i = 0; i < iterations; i++) {
    const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
    value = bytes.map(function(byte) { return ('0' + ((byte + 256) % 256).toString(16)).slice(-2); }).join('');
  }
  return value;
}

function makeStoredPassword_(password) {
  const salt = Utilities.getUuid().replace(/-/g, '');
  const rounds = 5000;
  return 'SHA256$' + rounds + '$' + salt + '$' + passwordDigest_(password, salt, rounds);
}

function storedPasswordMatches_(stored, submitted) {
  const value = String(stored == null ? '' : stored);
  if (!value || !String(submitted == null ? '' : submitted)) return { success: false, needsUpgrade: false };
  const match = value.match(/^SHA256\$(\d+)\$([a-f0-9]{32})\$([a-f0-9]{64})$/i);
  if (!match) return { success: value === String(submitted), needsUpgrade: value === String(submitted) };
  const actual = passwordDigest_(submitted, match[2], Number(match[1]));
  return { success: actual === match[3].toLowerCase(), needsUpgrade: false };
}

// Admin_Users stores new credentials as plain text per deployment requirement.
// Legacy SHA256 values are intentionally rejected; they cannot be reversed.
function adminPasswordMatches_(stored, submitted) {
  const saved = String(stored == null ? '' : stored);
  const entered = String(submitted == null ? '' : submitted);
  if (!saved || !entered || /^SHA256\$\d+\$[a-f0-9]{32}\$[a-f0-9]{64}$/i.test(saved)) return false;
  return saved === entered;
}

function isValidPasswordLength_(password) {
  const length = String(password == null ? '' : password).length;
  return length >= 5 && length <= 8;
}
// Login code for a newly registered VJ/MC: 5 random digits (10000–99999, never a leading 0
// so Sheets cannot turn it into a shorter number).
// Pass the passwords already in use (a Set of strings) to get a code nobody else has.
function generateMemberPassword_(usedPasswords) {
  for (let i = 0; i < 1000; i++) {
    const code = String(10000 + Math.floor(Math.random() * 90000));
    if (!usedPasswords || !usedPasswords.has(code)) return code;
  }
  for (let n = 10000; n <= 99999; n++) if (!usedPasswords.has(String(n))) return String(n);
  throw new Error('รหัส 5 หลักถูกใช้ครบแล้ว');
}

function createAuthSession_(user, clientIp) {
  const token = Utilities.getUuid() + Utilities.getUuid();
  const sessionId = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  const session = {
    sessionId: sessionId,
    userType: user.userType,
    username: user.username || user.stgeName || user.name,
    name: user.name || user.stgeName || user.username,
    stgeName: user.stgeName || '',
    employeeId: user.employeeId || '',
    team: user.team || '',
    role: user.role || '',
    issuedAt: Date.now()
  };
  CacheService.getScriptCache().put('AUTH_SESSION_' + token, JSON.stringify(session), 21600);
  registerAuthSession_(session, clientIp);
  user.sessionToken = token;
  user.sessionId = sessionId;
  return user;
}

/* ---------- Account sessions / devices ---------- */
const SESSION_SHEET_ = 'Auth_Sessions';
const SESSION_HEADERS_ = ['SessionId', 'UserType', 'Username', 'Name', 'Role', 'Device', 'IP', 'SignedInAt', 'Status', 'EndedAt'];

function sessionSheet_() {
  return ensureSheetWithHeaders_(getDatabase(), SESSION_SHEET_, SESSION_HEADERS_);
}

// Writes straight to the sheet (no data-version bump: sessions do not affect reports).
function registerAuthSession_(session, clientIp) {
  try {
    const sheet = sessionSheet_();
    sheet.appendRow([session.sessionId, session.userType, String(session.username || ''), String(session.name || ''), String(session.role || ''), '', String(clientIp || '').slice(0, 60), new Date(), 'Active', '']);
    if (sheet.getLastRow() > 3000) sheet.deleteRows(2, 500);
  } catch (e) {}
}

function sessionRowIndex_(sheet, sessionId) {
  const last = sheet.getLastRow();
  if (last < 2 || !sessionId) return -1;
  const from = Math.max(2, last - 1500);
  const ids = sheet.getRange(from, 1, last - from + 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === String(sessionId)) return from + i;
  return -1;
}

function touchSession_(session) {
  try {
    if (!session || !session.sessionId) return;
    const cache = CacheService.getScriptCache();
    const key = 'SESS_SEEN_' + session.sessionId;
    if (cache.get(key)) return;
    cache.put(key, String(Date.now()), 21600);
    cache.put('SESS_LAST_' + session.sessionId, String(Date.now()), 21600);
  } catch (e) {}
}

function markSessionEnded_(sessionId, status) {
  try {
    const sheet = sessionSheet_();
    const row = sessionRowIndex_(sheet, sessionId);
    if (row > 0) sheet.getRange(row, 9, 1, 2).setValues([[status, new Date()]]);
  } catch (e) {}
}

function registerSessionDevice(clientUser, device) {
  const session = getAuthenticatedSession_(clientUser);
  if (!session || !session.sessionId) return { success: false };
  try {
    const sheet = sessionSheet_();
    const row = sessionRowIndex_(sheet, session.sessionId);
    if (row > 0) sheet.getRange(row, 6).setValue(safeImportCellText_(String(device || '').slice(0, 200)));
    return { success: true };
  } catch (e) { return { success: false }; }
}

function listAccountSessions(clientUser, scope) {
  const session = getAuthenticatedSession_(clientUser);
  if (!session) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  const all = scope === 'ALL' && session.userType === 'Admin' && session.role === 'Super Admin';
  try {
    const sheet = sessionSheet_();
    const last = sheet.getLastRow();
    if (last < 2) return { success: true, sessions: [], all: all };
    const from = Math.max(2, last - 1500);
    const rows = sheet.getRange(from, 1, last - from + 1, SESSION_HEADERS_.length).getValues();
    const cache = CacheService.getScriptCache();
    const cutoff = Date.now() - 21600 * 1000;
    const recentCutoff = Date.now() - 30 * 86400000;
    const list = [];
    rows.forEach(function(r) {
      const signedIn = r[7] instanceof Date ? r[7].getTime() : new Date(r[7]).getTime();
      if (!signedIn || signedIn < recentCutoff) return;
      const mine = String(r[1]) === session.userType && String(r[2]).toLowerCase() === String(session.username).toLowerCase();
      if (!all && !mine) return;
      let status = String(r[8] || 'Active');
      if (status === 'Active' && signedIn < cutoff) status = 'Expired';
      if (status === 'Active') {
        const revokedAt = Number(cache.get(authRevocationKey_(r[1], r[2])) || 0);
        if ((revokedAt && signedIn <= revokedAt) || cache.get('SESS_REVOKED_' + r[0])) status = 'Signed out';
      }
      const lastActive = Number(cache.get('SESS_LAST_' + r[0]) || 0) || signedIn;
      list.push({ sessionId: String(r[0]), userType: String(r[1]), username: String(r[2]), name: String(r[3]), role: String(r[4]), device: String(r[5] || ''), ip: String(r[6] || ''),
        signedInAt: Utilities.formatDate(new Date(signedIn), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm'),
        lastActiveAt: status === 'Active' ? Utilities.formatDate(new Date(lastActive), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') : (r[9] ? Utilities.formatDate(new Date(r[9]), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') : '-'),
        status: status, current: String(r[0]) === String(session.sessionId) });
    });
    list.sort(function(a, b) { return (b.current - a.current) || ((b.status === 'Active') - (a.status === 'Active')) || b.signedInAt.localeCompare(a.signedInAt); });
    return { success: true, sessions: list.slice(0, 300), all: all };
  } catch (e) {
    return { success: false, message: 'โหลดรายการอุปกรณ์ไม่สำเร็จ: ' + e.toString() };
  }
}

function signOutAccountSession(clientUser, sessionId, clientIp) {
  const session = getAuthenticatedSession_(clientUser);
  if (!session) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  const isSuper = session.userType === 'Admin' && session.role === 'Super Admin';
  try {
    const sheet = sessionSheet_();
    const targets = [];
    if (sessionId === 'OTHERS') {
      const last = sheet.getLastRow();
      if (last >= 2) {
        const from = Math.max(2, last - 1500);
        sheet.getRange(from, 1, last - from + 1, 9).getValues().forEach(function(r, i) {
          if (String(r[1]) === session.userType && String(r[2]).toLowerCase() === String(session.username).toLowerCase() && String(r[8]) === 'Active' && String(r[0]) !== session.sessionId) targets.push({ id: String(r[0]), row: from + i });
        });
      }
    } else {
      const row = sessionRowIndex_(sheet, sessionId);
      if (row < 0) return { success: false, message: 'ไม่พบอุปกรณ์นี้' };
      const r = sheet.getRange(row, 1, 1, 3).getValues()[0];
      const mine = String(r[1]) === session.userType && String(r[2]).toLowerCase() === String(session.username).toLowerCase();
      if (!mine && !isSuper) return { success: false, message: 'ไม่มีสิทธิ์ออกจากระบบอุปกรณ์นี้' };
      targets.push({ id: String(r[0]), row: row });
    }
    const cache = CacheService.getScriptCache();
    targets.forEach(function(t) {
      cache.put('SESS_REVOKED_' + t.id, '1', 21600);
      sheet.getRange(t.row, 9, 1, 2).setValues([['Signed out', new Date()]]);
    });
    logSystemAction_(session.userType, session.username, 'REVOKE_SESSION', clientIp, 'ออกจากระบบอุปกรณ์ ' + targets.length + ' เครื่อง');
    return { success: true, message: targets.length ? 'ออกจากระบบ ' + targets.length + ' อุปกรณ์แล้ว' : 'ไม่มีอุปกรณ์อื่นที่ยังใช้งานอยู่', count: targets.length };
  } catch (e) {
    return { success: false, message: 'ทำรายการไม่สำเร็จ: ' + e.toString() };
  }
}

function getAuthenticatedSession_(clientUser) {
  if (VIEW_AS_SESSION_) return VIEW_AS_SESSION_;
  try {
    const token = clientUser && String(clientUser.sessionToken || '');
    if (!/^[a-f0-9-]{72}$/i.test(token)) return null;
    const stored = CacheService.getScriptCache().get('AUTH_SESSION_' + token);
    if (!stored) return null;
    const session = JSON.parse(stored);
    const revokedAt = Number(CacheService.getScriptCache().get(authRevocationKey_(session.userType, session.username)) || 0);
    if ((revokedAt && Number(session.issuedAt || 0) <= revokedAt) || (session.sessionId && CacheService.getScriptCache().get('SESS_REVOKED_' + session.sessionId))) {
      CacheService.getScriptCache().remove('AUTH_SESSION_' + token);
      return null;
    }
    touchSession_(session);
    return session;
  } catch (e) {
    return null;
  }
}

function authRevocationKey_(userType, username) {
  const identity = String(userType || '') + '|' + String(username || '').trim().toLowerCase().slice(0, 150);
  return 'AUTH_REVOKED_' + Utilities.base64EncodeWebSafe(identity).slice(0, 200);
}

// Ends every session issued so far for an account (lock, resignation, deletion, password reset).
// Sessions live at most 6 hours, so the marker only needs to outlive them.
function revokeUserSessions_(userType, username) {
  try {
    if (!String(username || '').trim()) return;
    CacheService.getScriptCache().put(authRevocationKey_(userType, username), String(Date.now()), 21600);
  } catch (e) {}
  if (userType === 'Employee') revokeLoginQrByName_(username);
}

// Limited staff accounts in Admin_Users. A function that asks for 'Admin' refuses both, so new
// functions stay closed to them until they ask for 'HR' on purpose. See docs/HR_APP.md.
const HR_ROLE_ = 'HR';
const RECRUITER_ROLE_ = 'Recruiter';
function isHrRole_(role) { return role === HR_ROLE_ || role === RECRUITER_ROLE_; }

// The signed-in person of this server call, used to stamp employee history rows.
var CURRENT_ACTOR_ = '';
function isAuthorizedUser_(clientUser, requiredRole) {
  const session = getAuthenticatedSession_(clientUser);
  if (!session) return null;
  CURRENT_ACTOR_ = String(session.name || session.username || session.stgeName || '');
  if (requiredRole === 'Employee') return session.userType === 'Employee' ? session : null;
  if (session.userType !== 'Admin') return null;
  if (requiredRole === 'Super Admin') return session.role === 'Super Admin' ? session : null;
  // 'HR' opens employee, time and leave work to HR accounts too. Recruiters only use the recruitment module (AceOps.gs).
  if (requiredRole === 'HR' && session.role === HR_ROLE_) return session;
  return session.role === 'Admin' || session.role === 'Super Admin' ? session : null;
}

function logoutUser(clientUser) {
  const token = clientUser && String(clientUser.sessionToken || '');
  if (/^[a-f0-9-]{72}$/i.test(token)) {
    const session = getAuthenticatedSession_(clientUser);
    if (session && session.sessionId) markSessionEnded_(session.sessionId, 'Signed out');
    CacheService.getScriptCache().remove('AUTH_SESSION_' + token);
  }
  return { success: true };
}

function doGet(e) {
  recordAppVersion_();
  // Public job application form (AceApply.gs), e.g. …/exec?apply=1.
  if (e && e.parameter && e.parameter.apply && typeof aceApplyPage_ === 'function') return aceApplyPage_(e.parameter.from);
  // The HR page (AceHr.gs), e.g. …/exec?app=hr: this portal showing only HR work.
  const hrPage = !!(e && e.parameter && e.parameter.app === 'hr' && typeof aceHrPage_ === 'function');
  return (hrPage ? aceHrPage_(false) : HtmlService.createTemplateFromFile('Index').evaluate())
    .setTitle(hrPage ? 'ACE HR | ระบบงานบุคคล' : 'ACE WORK ATTENDANCE | ระบบบันทึกและสรุปเวลาเข้า-ออกงาน')
    .setFaviconUrl('https://raw.githubusercontent.com/ameen2547/ACE-ATD_PORTRAL/main/assets/logo-192.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
}

const WEB_APP_URL_ = 'https:\/\/script.google.com/macros/s/AKfycbxZHguoGmCs0B1Ddxo1YZN_KIlRfSabaKkQ3CfrTwkjuh6Fmr-JHel9rQZlE9LxszpA7g/exec';
// Public: web-app URL and optional desktop-installer download link for the install guide.
function getDesktopInstallInfo() {
  let download = '';
  try { download = PropertiesService.getScriptProperties().getProperty('DESKTOP_DOWNLOAD_URL') || ''; } catch (e) {}
  return {
    appUrl: WEB_APP_URL_,
    downloadUrl: /^https:\/\//.test(download) ? download : '',
    macUrl: desktopLinkProp_('DESKTOP_MAC_URL', DESKTOP_RELEASE_BASE_ + '/ACE-Work-Attendance.dmg'),
    winUrl: desktopLinkProp_('DESKTOP_WIN_URL', DESKTOP_RELEASE_BASE_ + '/ACE-Work-Attendance-Setup.exe'),
    releasesUrl: 'https:\/\/github.com/ameen2547/ACE-ATD_PORTRAL/releases',
    version: latestDesktopVersion_()
  };
}

// Newest desktop app version from version.json (cached 6 hours); '' when it cannot be checked.
function latestDesktopVersion_() {
  try {
    const cached = CacheService.getScriptCache().get('ACE_LATEST_RELEASE_V1');
    const latest = cached ? JSON.parse(cached) : fetchLatestRelease_(false);
    return latest && latest.ok ? String(latest.desktopVersion || '') : '';
  } catch (e) { return ''; }
}

// Installers come from the latest GitHub release ("desktop-v<version>", built by
// .github/workflows/desktop.yml). Script Properties DESKTOP_WIN_URL / DESKTOP_MAC_URL override them.
const DESKTOP_RELEASE_BASE_ = 'https:\/\/github.com/ameen2547/ACE-ATD_PORTRAL/releases/latest/download';
function desktopLinkProp_(key, fallback) {
  try { const v = PropertiesService.getScriptProperties().getProperty(key) || ''; if (/^https:\/\//.test(v)) return v; } catch (e) {}
  return fallback;
}

// Public: what an open page needs to update itself: the deployed version, the newest release
// notes, and the newest desktop app version (from version.json on GitHub, cached 6 hours).
function getAppUpdateInfo() {
  let desktop = null;
  try {
    const cached = CacheService.getScriptCache().get('ACE_LATEST_RELEASE_V1');
    const latest = cached ? JSON.parse(cached) : fetchLatestRelease_(false);
    if (latest && latest.ok && latest.desktopVersion) desktop = { version: latest.desktopVersion, winUrl: desktopLinkProp_('DESKTOP_WIN_URL', DESKTOP_RELEASE_BASE_ + '/ACE-Work-Attendance-Setup.exe'), macUrl: desktopLinkProp_('DESKTOP_MAC_URL', DESKTOP_RELEASE_BASE_ + '/ACE-Work-Attendance.dmg') };
  } catch (e) {}
  return { version: APP_VERSION, date: APP_RELEASE_DATE, changelog: APP_CHANGELOG_.slice(0, 5), desktop: desktop };
}

// Public: after an update reload the page asks whether its saved sign-in is still valid, so the
// person keeps working without signing in again. Returns nothing about the account.
function resumeAuthSession(clientUser) {
  const session = getAuthenticatedSession_(clientUser);
  if (!session || !clientUser) return { success: false };
  const same = String(session.userType) === String(clientUser.userType || '') && String(session.sessionId) === String(clientUser.sessionId || '');
  if (!same || session.userType !== 'Employee') return { success: same };
  // Pages signed in before 1.22.0 do not hold the start date shown on the employee card.
  let found = null;
  try { found = findEmployeeRow_(getDatabase(), session); } catch (e) { console.warn('resumeAuthSession: ' + e); }
  return found ? { success: true, startDate: employeeStartDate_(found.row, found.idx) } : { success: true };
}

// Public clock endpoint: returns only server time and its display timezone.
function getServerClockTime() {
  const now = new Date();
  return {
    epochMs: now.getTime(),
    timeZone: 'Asia/Bangkok',
    formatted: Utilities.formatDate(now, 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss'),
    appVersion: APP_VERSION
  };
}

/**
 * Helper: ดึง Google Sheet ฐานข้อมูลระบบ
 */
function getDatabase() {
  if (DATABASE_MEMO_) return DATABASE_MEMO_;
  const prop = PropertiesService.getScriptProperties();
  let dbId = prop.getProperty('SPREADSHEET_ID');
  
  if (!dbId) {
    try {
      const activeSs = SpreadsheetApp.getActiveSpreadsheet();
      if (activeSs) {
        dbId = activeSs.getId();
        prop.setProperty('SPREADSHEET_ID', dbId);
      }
    } catch (e) {
      throw new Error('กรุณารันฟังก์ชัน createNewSpreadsheetDatabase_() ก่อนเริ่มใช้งานระบบ');
    }
  }
  
  DATABASE_MEMO_ = SpreadsheetApp.openById(dbId);
  return DATABASE_MEMO_;
}

// ------------------------------ Speed: caching -------------------------------
// Opening the spreadsheet and reading whole sheets are the slowest parts of every
// request. Each server call is a fresh execution, so these memos live for one call
// only; results that are expensive to compute are also kept in CacheService and
// tagged with a data version that every write bumps, so a page never shows data
// older than the last change made through the app (sheet edits made by hand show
// up within RESULT_CACHE_TTL_ seconds).
var DATABASE_MEMO_ = null;
var ATTENDANCE_ROWS_MEMO_ = null;
var DATA_VERSION_MEMO_ = null;
const DATA_VERSION_KEY_ = 'ACE_DATA_VERSION';
const RESULT_CACHE_TTL_ = 600;
const ROSTER_SYNC_KEY_ = 'ACE_ROSTER_LAST_SYNC_AT';
const ROSTER_SYNC_MIN_GAP_MS_ = 3 * 60 * 1000;

function getDataVersion_() {
  if (DATA_VERSION_MEMO_) return DATA_VERSION_MEMO_;
  const cache = CacheService.getScriptCache();
  let version = cache.get(DATA_VERSION_KEY_);
  if (!version) { version = String(Date.now()); cache.put(DATA_VERSION_KEY_, version, 21600); }
  DATA_VERSION_MEMO_ = version;
  return version;
}

// Call after any write that changes what pages show.
function bumpDataVersion_() {
  ATTENDANCE_ROWS_MEMO_ = null;
  DATA_VERSION_MEMO_ = String(Date.now()) + Math.floor(Math.random() * 1000);
  try { CacheService.getScriptCache().put(DATA_VERSION_KEY_, DATA_VERSION_MEMO_, 21600); } catch (e) {}
}

// Attendance_Logs read once per server call (columns A..K, header row included).
function readAttendanceRows_(ss) {
  if (ATTENDANCE_ROWS_MEMO_) return ATTENDANCE_ROWS_MEMO_;
  const sheet = (ss || getDatabase()).getSheetByName('Attendance_Logs');
  const lastRow = sheet ? sheet.getLastRow() : 0;
  if (lastRow < 1) { ATTENDANCE_ROWS_MEMO_ = []; return ATTENDANCE_ROWS_MEMO_; }
  const lastCol = Math.min(Math.max(sheet.getLastColumn(), 10), 11);
  const rows = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  if (lastCol < 11) rows.forEach(row => { while (row.length < 11) row.push(''); });
  ATTENDANCE_ROWS_MEMO_ = rows;
  return rows;
}

// Values over 100 KB are split across several cache keys.
function cachePutLarge_(key, value, ttl) {
  try {
    const text = JSON.stringify(value);
    const size = 30000; // characters; Thai text can take 3 bytes each
    const parts = Math.ceil(text.length / size) || 1;
    if (parts > 40) return false;
    const entries = {};
    for (let i = 0; i < parts; i++) entries[key + '#' + i] = text.slice(i * size, (i + 1) * size);
    entries[key] = 'PARTS:' + parts;
    CacheService.getScriptCache().putAll(entries, ttl);
    return true;
  } catch (e) { return false; }
}

function cacheGetLarge_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const head = cache.get(key);
    if (!head || head.indexOf('PARTS:') !== 0) return null;
    const parts = Number(head.slice(6));
    const keys = [];
    for (let i = 0; i < parts; i++) keys.push(key + '#' + i);
    const found = cache.getAll(keys);
    let text = '';
    for (let i = 0; i < parts; i++) { if (found[keys[i]] == null) return null; text += found[keys[i]]; }
    return JSON.parse(text);
  } catch (e) { return null; }
}

// Returns compute() from cache when nothing changed since it was stored. Only
// successful results are cached.
function cachedResult_(name, args, compute) {
  const keySource = name + '|' + getDataVersion_() + '|' + JSON.stringify(args || []);
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, keySource, Utilities.Charset.UTF_8);
  const key = 'R_' + Utilities.base64EncodeWebSafe(digest).replace(/=+$/, '');
  const hit = cacheGetLarge_(key);
  if (hit !== null) return hit;
  const result = compute();
  const ok = Array.isArray(result) || (result && result.success !== false);
  if (ok) cachePutLarge_(key, result, RESULT_CACHE_TTL_);
  return result;
}

function rosterSyncedRecently_() {
  const last = Number(CacheService.getScriptCache().get(ROSTER_SYNC_KEY_) || 0);
  return last && Date.now() - last < ROSTER_SYNC_MIN_GAP_MS_;
}

// Page loads re-sync the roster at most every few minutes; the source edit trigger
// and the 15-minute trigger keep it fresh in between.
function syncRosterIfStale_() {
  if (isPortalRosterPrimary_()) return { success: true, message: '', skipped: true, portal: true };
  if (rosterSyncedRecently_()) return { success: true, message: '', skipped: true };
  return syncEmployeeRosterFromSource_();
}

function normalizeRosterHeader_(value) {
  return String(value == null ? '' : value).trim().toUpperCase().replace(/[\s_\-./()]+/g, ' ');
}

function findRosterHeaderIndex_(headers, aliases) {
  const normalized = headers.map(normalizeRosterHeader_);
  for (let i = 0; i < aliases.length; i++) {
    const index = normalized.indexOf(normalizeRosterHeader_(aliases[i]));
    if (index >= 0) return index;
  }
  return -1;
}

function firstRosterValue_(row, headers, aliases) {
  for (let i = 0; i < aliases.length; i++) {
    const index = findRosterHeaderIndex_(headers, [aliases[i]]);
    if (index >= 0 && row[index] !== '' && row[index] != null) return row[index];
  }
  return '';
}


function employeeCodePart_(value, fallback) {
  const compact = String(value == null ? '' : value).trim().toUpperCase().replace(/[^A-Z0-9\u0E00-\u0E7F]/g, '');
  const aliases = { 'ACET': 'TACE', 'ACEA': 'AACE', 'ACEZ': 'ZACE', 'TRANSLATOR': 'OP', 'TRANSLA': 'OP', '\u0E0A\u0E48\u0E32\u0E07\u0E41\u0E15\u0E48\u0E07\u0E2B\u0E19\u0E49\u0E32': 'MAKEUP' };
  return aliases[compact] || compact.slice(0, 24) || fallback;
}
function employeeIdPrefix_(role) { return 'ACE_' + employeeCodePart_(role, 'EMP'); }
function isValidEmployeeId_(employeeId, role) {
  const value = String(employeeId || '').trim();
  const prefix = employeeIdPrefix_(role) + '-';
  return value.length <= 80 && value.toUpperCase().startsWith(prefix.toUpperCase()) && /^\d{1,12}$/.test(value.slice(prefix.length));
}
function assignEmployeeIdsToRows_(rows) {
  if (!rows || !rows.length) return { idIndex: -1, changed: false };
  const headers = rows[0].map(value => String(value == null ? '' : value).trim());
  let idIndex = findRosterHeaderIndex_(headers, ['EMPLOYEE ID', 'EMPLOYEE CODE', 'STAFF ID', 'รหัสพนักงาน']);
  if (idIndex < 0) { idIndex = headers.length; rows[0].push('EMPLOYEE ID'); for (let r = 1; r < rows.length; r++) rows[r].push(''); }
  else { for (let r = 1; r < rows.length; r++) while (rows[r].length <= idIndex) rows[r].push(''); rows[0][idIndex] = 'EMPLOYEE ID'; }
  const nameIndex = findRosterHeaderIndex_(headers, ['STGE NAME', 'STAGE NAME', 'NAME', 'ชื่อพนักงาน', 'ชื่อ']);
  const roleIndex = findRosterHeaderIndex_(headers, ['ROLE', 'POSITION', 'JOB TITLE', 'ตำแหน่ง', 'บทบาท']);
  const teamIndex = findRosterHeaderIndex_(headers, ['TEAM', 'DEPARTMENT', 'DEPT', 'ทีม', 'แผนก', 'สังกัด']);
  const counters = Object.create(null);
  let changed = false;
  for (let r = 1; r < rows.length; r++) { const id = String(rows[r][idIndex] || '').trim(); if (/^ACE-[^-]+-[^-]+-\d+$/i.test(id)) { rows[r][idIndex] = ''; changed = true; continue; } const match = id.match(/^(ACE_[A-Z0-9\u0E00-\u0E7F]+)-(\d+)$/i); if (match) counters[match[1]] = Math.max(counters[match[1]] || 0, Number(match[2])); }
  for (let r = 1; r < rows.length; r++) { if (String(rows[r][idIndex] || '').trim() || (nameIndex >= 0 && !String(rows[r][nameIndex] || '').trim())) continue; const prefix = employeeIdPrefix_(roleIndex >= 0 ? rows[r][roleIndex] : ''); counters[prefix] = (counters[prefix] || 0) + 1; rows[r][idIndex] = prefix + '-' + String(counters[prefix]).padStart(4, '0'); changed = true; }
  return { idIndex: idIndex, changed: changed };
}
// Fill in missing employee IDs. Reads first and only takes the lock when something
// must be written, and never waits long for it: the roster sync assigns IDs anyway,
// so a busy lock (import or sync running) must not block the caller.
function ensureEmployeeIds_(sheet) {
  if (!sheet) return false;
  const preview = sheet.getDataRange().getValues();
  if (!preview.length) return false;
  const previewHeaders = preview[0].map(value => String(value == null ? '' : value).trim());
  if (!assignEmployeeIdsToRows_(preview).changed && findRosterHeaderIndex_(previewHeaders, ['EMPLOYEE ID']) >= 0) return false;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return false;
  try { const rows = sheet.getDataRange().getValues(); if (!rows.length) return false; const result = assignEmployeeIdsToRows_(rows); if (!result.changed && String(rows[0][result.idIndex] || '') === 'EMPLOYEE ID') return false; sheet.getRange(1, result.idIndex + 1).setValue('EMPLOYEE ID'); if (rows.length > 1) sheet.getRange(2, result.idIndex + 1, rows.length - 1, 1).setValues(rows.slice(1).map(row => [row[result.idIndex] || ''])); bumpDataVersion_(); return result.changed; }
  finally { lock.releaseLock(); }
}
// Next free ID for a role prefix, from rows already read (caller holds the script lock).
function nextEmployeeId_(rows, role) {
  const idIndex = rows && rows.length ? rosterFieldIndexes_(rows[0]).employeeId : -1;
  const prefix = employeeIdPrefix_(role), marker = (prefix + '-').toUpperCase();
  let max = 0;
  for (let r = 1; idIndex >= 0 && r < rows.length; r++) {
    const id = String(rows[r][idIndex] || '').trim();
    if (!id.toUpperCase().startsWith(marker)) continue;
    const suffix = id.slice(marker.length);
    if (/^\d+$/.test(suffix)) max = Math.max(max, Number(suffix));
  }
  return prefix + '-' + String(max + 1).padStart(4, '0');
}

// ---------------------------------------------------------------------------
// Roster member identity and writes
// The same Stage Name can exist in several teams, so a member is identified by
// Employee ID first, then Stage Name + team (+ role), and by Stage Name alone
// only when that name is unique.
// ---------------------------------------------------------------------------
const ROSTER_FIELD_ALIASES_ = {
  fullName: ['NAME', 'FULL NAME', 'EMPLOYEE NAME', 'STAFF NAME', 'ชื่อ', 'ชื่อพนักงาน', 'ชื่อ-สกุล'],
  stgeName: ['STGE NAME', 'STAGE NAME', 'STAGE', 'STGE', 'NICKNAME', 'ชื่อเวที', 'ชื่อสเตจ', 'ชื่อเล่น'],
  team: ['TEAM', 'TEAM NAME', 'DEPARTMENT', 'DEPT', 'ทีม', 'แผนก', 'สังกัด'],
  role: ['ROLE', 'POSITION', 'JOB TITLE', 'ตำแหน่ง', 'บทบาท'],
  workStart: ['WORK START', 'START TIME', 'เวลาเข้างาน', 'เวลาเริ่มงาน'],
  workTime: ['WORK TIME', 'SERVICE LENGTH', 'อายุงาน'],
  password: ['PASSWORD', 'PASS', 'รหัสผ่าน'],
  idTikTok: ['IDTIKTOK', 'TIKTOK ID', 'TIKTOK', 'ID TIKTOK'],
  shift: ['SHIFT', 'SHIFT NAME', 'กะ'],
  status: ['STATUS', 'ACCOUNT STATUS', 'สถานะบัญชี'],
  employmentStatus: ['EMPLOYMENT_STATUS', 'EMPLOYMENT STATUS', 'WORK STATUS', 'สถานะพนักงาน'],
  employeeId: ['EMPLOYEE ID', 'EMPLOYEE CODE', 'STAFF ID', 'รหัสพนักงาน']
};
const ROSTER_FIELD_HEADERS_ = { fullName: 'NAME', stgeName: 'STGE NAME', team: 'TEAM', role: 'ROLE', workStart: 'WORK START', workTime: 'WORK TIME', password: 'PASSWORD', idTikTok: 'IDTIKTOK', shift: 'SHIFT', status: 'STATUS', employmentStatus: 'EMPLOYMENT_STATUS', employeeId: 'EMPLOYEE ID' };
// When the source roster has no column for these, the sync keeps the database value,
// so they are written to the database only instead of adding a column to the source.
const ROSTER_FIELDS_KEPT_BY_SYNC_ = { team: true, role: true, password: true, status: true, employmentStatus: true };

function rosterFieldIndexes_(headerRow) {
  const headers = (headerRow || []).map(value => String(value == null ? '' : value).trim());
  const idx = {};
  Object.keys(ROSTER_FIELD_ALIASES_).forEach(function(key) { idx[key] = findRosterHeaderIndex_(headers, ROSTER_FIELD_ALIASES_[key]); });
  return idx;
}

function rosterMemberIdentity_(value) {
  const ident = value || {};
  return {
    employeeId: String(ident.employeeId || '').trim(),
    stgeName: String(ident.stgeName || '').trim(),
    team: ident.team == null ? '' : String(ident.team).trim(),
    role: ident.role == null ? '' : String(ident.role).trim()
  };
}

// Returns the 1-based row numbers of roster rows that match the identity.
function findRosterMemberRows_(rows, identity) {
  if (!rows || rows.length < 2) return [];
  const ident = rosterMemberIdentity_(identity);
  const idx = rosterFieldIndexes_(rows[0]);
  const norm = value => String(value == null ? '' : value).trim().toLowerCase();
  const stageOf = row => (idx.stgeName >= 0 ? row[idx.stgeName] : '') || (idx.fullName >= 0 ? row[idx.fullName] : '');
  if (ident.employeeId && idx.employeeId >= 0) {
    const byId = [];
    for (let i = 1; i < rows.length; i++) if (norm(rows[i][idx.employeeId]) === norm(ident.employeeId)) byId.push(i + 1);
    if (byId.length) return byId;
  }
  if (!ident.stgeName) return [];
  const matches = [];
  for (let i = 1; i < rows.length; i++) {
    if (norm(stageOf(rows[i])) !== norm(ident.stgeName)) continue;
    if (ident.team && idx.team >= 0 && norm(rows[i][idx.team] || 'DEFAULT') !== norm(ident.team)) continue;
    if (ident.role && idx.role >= 0 && norm(rows[i][idx.role] || 'Employee') !== norm(ident.role)) continue;
    matches.push(i + 1);
  }
  return matches;
}

function openSourceRosterSheet_() {
  if (!SOURCE_SPREADSHEET_ID) return null;
  const sourceSs = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
  return sourceSs.getSheetByName('vj mc all') || sourceSs.getSheets()[0];
}

function writeRosterMemberRow_(sheet, identity, changes, options) {
  const opts = options || {};
  const rows = sheet.getDataRange().getValues();
  if (!rows.length) throw new Error('ชีตพนักงานว่างเปล่า');
  const matches = findRosterMemberRows_(rows, identity);
  if (matches.length > 1) return { status: 'ambiguous' };
  let rowNumber = matches[0] || -1;
  if (rowNumber < 0) {
    if (!opts.allowCreate) return { status: 'missing' };
    rowNumber = sheet.getLastRow() + 1;
  }
  let idx = rosterFieldIndexes_(rows[0]);
  const keys = Object.keys(changes).filter(key => Object.prototype.hasOwnProperty.call(ROSTER_FIELD_HEADERS_, key) && changes[key] != null);
  keys.forEach(function(key) {
    if (idx[key] >= 0) return;
    if (opts.isSource && ROSTER_FIELDS_KEPT_BY_SYNC_[key]) return;
    const column = ensureColumnHeader(sheet, ROSTER_FIELD_HEADERS_[key]);
    idx[key] = column;
  });
  keys.forEach(function(key) {
    if (idx[key] < 0) return;
    const value = key === 'password' ? String(changes[key]) : safeImportCellText_(changes[key]);
    sheet.getRange(rowNumber, idx[key] + 1).setValue(value);
  });
  bumpDataVersion_();
  return { status: matches.length ? 'updated' : 'added', row: rowNumber };
}

// Writes a member change to the source roster first (it is authoritative and the
// sync rewrites the database from it), then to the database. If the source write
// fails the database is left unchanged, so nothing is silently reverted later.
function applyRosterMemberChange_(identity, changes, options) {
  const opts = options || {};
  const ss = getDatabase();
  const dbSheet = ss.getSheetByName('vj mc all');
  if (!dbSheet) return { success: false, message: 'ไม่พบชีตข้อมูลพนักงาน (vj mc all)' };
  const dbRows = dbSheet.getDataRange().getValues();
  const dbMatches = findRosterMemberRows_(dbRows, identity);
  if (dbMatches.length > 1) return { success: false, message: 'พบพนักงานชื่อนี้มากกว่า 1 คน กรุณาระบุทีมหรือรหัสพนักงาน' };
  if (!dbMatches.length && !opts.allowCreate) return { success: false, message: 'ไม่พบพนักงานที่เลือก กรุณาโหลดรายชื่อใหม่' };
  let sourceResult = null;
  if (sourceRosterActive_()) {
    try {
      const sourceSheet = openSourceRosterSheet_();
      if (!sourceSheet) throw new Error('ไม่พบชีตพนักงานในไฟล์ต้นฉบับ');
      sourceResult = writeRosterMemberRow_(sourceSheet, identity, changes, { allowCreate: !!opts.allowCreate && !dbMatches.length, isSource: true });
    } catch (e) {
      return { success: false, message: 'บันทึกลงไฟล์ต้นฉบับไม่สำเร็จ จึงยังไม่เปลี่ยนข้อมูล (ระบบซิงค์จะเขียนทับจากไฟล์ต้นฉบับ): ' + (e && e.message ? e.message : e) };
    }
    if (sourceResult.status === 'ambiguous') return { success: false, message: 'ไฟล์ต้นฉบับมีพนักงานชื่อนี้ซ้ำในทีมเดียวกัน กรุณาแก้ไฟล์ต้นฉบับก่อน' };
    if (sourceResult.status === 'missing') return { success: false, message: 'ไม่พบพนักงานคนนี้ในไฟล์ต้นฉบับ กรุณากดซิงค์รายชื่อแล้วลองใหม่' };
  }
  const dbResult = writeRosterMemberRow_(dbSheet, identity, changes, { allowCreate: !!opts.allowCreate });
  if (dbResult.status === 'ambiguous' || dbResult.status === 'missing') return { success: false, message: 'ไม่พบพนักงานที่เลือก กรุณาโหลดรายชื่อใหม่' };
  try { recordRosterChangeHistory_(ss, dbRows, dbMatches[0] || 0, changes, dbResult.status === 'added'); } catch (e) {}
  CacheService.getScriptCache().remove('EMPLOYEE_LOGIN_NAME_OPTIONS_V2');
  return { success: true, status: dbResult.status, row: dbResult.row };
}

function rosterRowsEqual_(oldRows, newRows) {
  if (!oldRows || oldRows.length !== newRows.length) return false;
  const cell = value => value instanceof Date ? 'D' + value.getTime() : String(value == null ? '' : value);
  for (let r = 0; r < newRows.length; r++) {
    const a = oldRows[r], b = newRows[r];
    const width = Math.max(a.length, b.length);
    for (let c = 0; c < width; c++) if (cell(a[c]) !== cell(b[c])) return false;
  }
  return true;
}

// Refresh the full employee roster and the downstream Team/Position masters.
// Raw source columns are retained; canonical columns are added for app features.
// Every roster sync (page load, source edit, 15-minute trigger, button) records its
// outcome so the System status page can show when it last ran and whether it worked.
function syncEmployeeRosterFromSource_(options) {
  // Portal-primary: the app's own roster is authoritative, so nothing is read from or
  // written over by the source spreadsheet (only setRosterMode imports, with force).
  if (isPortalRosterPrimary_() && !(options && options.force)) {
    return { success: true, skipped: true, portal: true, message: 'ใช้พอร์ทัลเป็นฐานข้อมูลพนักงานหลัก จึงไม่ซิงค์จากไฟล์ต้นฉบับ' };
  }
  const result = syncEmployeeRosterFromSourceCore_();
  try {
    const busy = result && !result.success && /กำลังซิงค์/.test(String(result.message || ''));
    if (!busy) {
      const props = PropertiesService.getScriptProperties();
      const record = { at: nowText_(), ok: !!(result && result.success), message: String((result && result.message) || '').slice(0, 300), count: result && result.count != null ? Number(result.count) : null };
      props.setProperty('ROSTER_LAST_SYNC', JSON.stringify(record));
      if (!record.ok) props.setProperty('ROSTER_LAST_SYNC_ERROR', JSON.stringify(record));
    }
  } catch (e) {}
  return result;
}

function syncEmployeeRosterFromSourceCore_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'กำลังซิงค์ข้อมูลอยู่ กรุณาลองใหม่' };
  try {
    if (!SOURCE_SPREADSHEET_ID) return { success: false, message: 'ยังไม่ได้ตั้งค่าไฟล์ต้นฉบับ' };
    const sourceSs = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
    const sourceSheet = sourceSs.getSheetByName('vj mc all') || sourceSs.getSheets()[0];
    if (!sourceSheet) return { success: false, message: 'ไม่พบชีตพนักงานในไฟล์ต้นฉบับ' };
    const sourceData = sourceSheet.getDataRange().getValues();
    if (!sourceData || sourceData.length < 2 || !sourceData[0].length || sourceData[0].every(value => !String(value || '').trim())) {
      return { success: false, message: 'ไฟล์ต้นฉบับไม่มีรายการพนักงาน จึงไม่เขียนทับข้อมูลเดิม' };
    }

    const db = getDatabase();
    let target = db.getSheetByName('vj mc all');
    if (!target) target = db.insertSheet('vj mc all');

    const sourceHeaders = sourceData[0].map(value => String(value == null ? '' : value).trim());
    const header = sourceHeaders.map((value, index) => value || ('SOURCE_COLUMN_' + (index + 1)));
    const canonical = [
      { key: 'name', header: 'NAME', aliases: ['NAME', 'FULL NAME', 'EMPLOYEE NAME', 'STAFF NAME', 'ชื่อ', 'ชื่อพนักงาน', 'ชื่อ-สกุล'] },
      { key: 'stage', header: 'STGE NAME', aliases: ['STGE NAME', 'STAGE NAME', 'STAGE', 'STGE', 'NICKNAME', 'ชื่อเวที', 'ชื่อสเตจ', 'ชื่อเล่น'] },
      { key: 'team', header: 'TEAM', aliases: ['TEAM', 'TEAM NAME', 'TEAM / DEPARTMENT', 'DEPARTMENT / TEAM', 'DEPARTMENT', 'DEPT', 'GROUP', 'ทีม', 'แผนก', 'สังกัด'] },
      { key: 'role', header: 'ROLE', aliases: ['ROLE', 'POSITION', 'POSITION NAME', 'JOB TITLE', 'JOB POSITION', 'ตำแหน่ง', 'ตำแหน่งงาน', 'บทบาท'] },
      { key: 'workStart', header: 'WORK START', aliases: ['WORK START', 'START TIME', 'เวลาเข้างาน', 'เวลาเริ่มงาน'] },
      { key: 'workTime', header: 'WORK TIME', aliases: ['WORK TIME', 'SERVICE LENGTH', 'อายุงาน'] },
      { key: 'password', header: 'PASSWORD', aliases: ['PASSWORD', 'PASS', 'รหัสผ่าน'] },
      { key: 'tiktok', header: 'IDTIKTOK', aliases: ['IDTIKTOK', 'TIKTOK ID', 'TIKTOK', 'ID TIKTOK'] },
      { key: 'shift', header: 'SHIFT', aliases: ['SHIFT', 'SHIFT NAME', 'กะ'] },
      { key: 'status', header: 'STATUS', aliases: ['STATUS', 'ACCOUNT STATUS', 'สถานะบัญชี'] },
      { key: 'employment', header: 'EMPLOYMENT_STATUS', aliases: ['EMPLOYMENT_STATUS', 'EMPLOYMENT STATUS', 'WORK STATUS', 'สถานะพนักงาน'] },
      { key: 'employeeId', header: 'EMPLOYEE ID', aliases: ['EMPLOYEE ID', 'EMPLOYEE CODE', 'STAFF ID', 'รหัสพนักงาน'] }
    ];
    const outputIndexes = {};
    canonical.forEach(function(spec) {
      let index = spec.key === 'employeeId' ? findRosterHeaderIndex_(header, spec.aliases) : findRosterHeaderIndex_(header, [spec.header]);
      if (index < 0) { index = header.length; header.push(spec.header); }
      outputIndexes[spec.key] = index;
    });
    const sourceIndexes = {};
    canonical.forEach(function(spec) { sourceIndexes[spec.key] = findRosterHeaderIndex_(sourceHeaders, spec.aliases); });
    if (sourceIndexes.name < 0 && sourceIndexes.stage < 0) return { success: false, message: 'ไฟล์ต้นฉบับไม่มีคอลัมน์ชื่อพนักงาน จึงไม่เขียนทับข้อมูลเดิม' };

    const oldData = target.getLastRow() ? target.getDataRange().getValues() : [];
    const oldHeaders = oldData.length ? oldData[0].map(value => String(value == null ? '' : value).trim()) : [];
    const oldIdx = {
      name: findRosterHeaderIndex_(oldHeaders, canonical[0].aliases), stage: findRosterHeaderIndex_(oldHeaders, canonical[1].aliases),
      team: findRosterHeaderIndex_(oldHeaders, canonical[2].aliases), role: findRosterHeaderIndex_(oldHeaders, canonical[3].aliases),
      password: findRosterHeaderIndex_(oldHeaders, canonical[6].aliases), status: findRosterHeaderIndex_(oldHeaders, canonical[9].aliases), employment: findRosterHeaderIndex_(oldHeaders, canonical[10].aliases),
      employeeId: findRosterHeaderIndex_(oldHeaders, canonical[11].aliases)
    };
    const norm = value => String(value == null ? '' : value).trim().toLocaleLowerCase();
    const retainedByIdentity = {}, retainedByStage = {};
    const identityKey = (stage, team, role) => [norm(stage), norm(team), norm(role || 'Employee')].join('|');
    for (let i = 1; i < oldData.length; i++) {
      const row = oldData[i];
      const stage = (oldIdx.stage >= 0 ? row[oldIdx.stage] : '') || (oldIdx.name >= 0 ? row[oldIdx.name] : '');
      if (!String(stage || '').trim()) continue;
      const saved = {
        stage: stage,
        team: oldIdx.team >= 0 ? row[oldIdx.team] : '',
        role: oldIdx.role >= 0 ? row[oldIdx.role] : '',
        password: oldIdx.password >= 0 ? row[oldIdx.password] : '',
        status: oldIdx.status >= 0 ? row[oldIdx.status] : 'Active',
        employment: oldIdx.employment >= 0 ? row[oldIdx.employment] : 'Active',
        employeeId: oldIdx.employeeId >= 0 ? row[oldIdx.employeeId] : ''
      };
      const savedKey = identityKey(stage, saved.team, saved.role);
      if (Object.prototype.hasOwnProperty.call(retainedByIdentity, savedKey)) retainedByIdentity[savedKey] = null;
      else retainedByIdentity[savedKey] = saved;
      if (!retainedByStage[norm(stage)]) retainedByStage[norm(stage)] = [];
      retainedByStage[norm(stage)].push(saved);
    }

    const output = [header];
    for (let i = 1; i < sourceData.length; i++) {
      const sourceRow = sourceData[i];
      if (sourceRow.every(value => value === '' || value == null)) continue;
      const row = sourceRow.slice();
      while (row.length < header.length) row.push('');
      const values = {};
      canonical.forEach(function(spec) { values[spec.key] = firstRosterValue_(sourceRow, sourceHeaders, spec.aliases); });
      if (!values.stage) values.stage = values.name;
      if (!values.name) values.name = values.stage;

      const stageKey = norm(values.stage || values.name);
      let previous = retainedByIdentity[identityKey(values.stage || values.name, values.team, values.role)];
      if (!previous && stageKey && retainedByStage[stageKey] && retainedByStage[stageKey].length === 1) previous = retainedByStage[stageKey][0];
      if (sourceIndexes.team < 0 && previous) values.team = previous.team;
      if (sourceIndexes.role < 0 && previous && previous.role) values.role = previous.role;
      if (sourceIndexes.password < 0 && previous && previous.password !== '') values.password = previous.password;
      if (sourceIndexes.status < 0 && previous && previous.status !== '') values.status = previous.status;
      if (sourceIndexes.employment < 0 && previous && previous.employment !== '') values.employment = previous.employment;
      if (!values.employeeId && previous && previous.employeeId) values.employeeId = previous.employeeId;
      if (!values.role) values.role = 'Employee';
      if (!values.status) values.status = 'Active';
      if (!values.employment) values.employment = 'Active';
      Object.keys(outputIndexes).forEach(function(key) { row[outputIndexes[key]] = values[key] == null ? '' : values[key]; });
      output.push(row);
    }
    if (output.length < 2) return { success: false, message: 'ไม่พบแถวข้อมูล จึงไม่เขียนทับข้อมูลเดิม' };
    assignEmployeeIdsToRows_(output);

    // Most syncs (every 15 minutes, on page loads) find nothing new. Skip the
    // clear-and-rewrite then: it is the slowest step and it would empty the
    // roster for a moment while other requests read it.
    let sourceHasAllIds = sourceIndexes.employeeId >= 0;
    if (sourceHasAllIds) {
      let outRow = 0;
      for (let sourceRow = 1; sourceRow < sourceData.length && sourceHasAllIds; sourceRow++) {
        if (sourceData[sourceRow].every(value => value === '' || value == null)) continue;
        outRow++;
        const id = output[outRow][outputIndexes.employeeId];
        if (id && String(sourceData[sourceRow][sourceIndexes.employeeId] || '') !== String(id)) sourceHasAllIds = false;
      }
    }
    if (sourceHasAllIds && rosterRowsEqual_(oldData, output)) {
      CacheService.getScriptCache().put(ROSTER_SYNC_KEY_, String(Date.now()), 21600);
      return { success: true, unchanged: true, message: 'รายชื่อพนักงานเป็นปัจจุบันแล้ว', count: output.length - 1 };
    }

    // The source roster is authoritative. Remove stale team dropdown rules before
    // writing so a newly added source team cannot make setValues fail (for example C69).
    const teamColumn = outputIndexes.team + 1;
    const rowsToPrepare = Math.max(target.getLastRow(), output.length);
    if (rowsToPrepare > 1) target.getRange(2, teamColumn, rowsToPrepare - 1, 1).clearDataValidations();
    target.clearContents();
    target.getRange(1, 1, output.length, header.length).setValues(output);
    try {
      const sourceIdIndex = sourceIndexes.employeeId >= 0 ? sourceIndexes.employeeId : sourceHeaders.length;
      if (sourceIndexes.employeeId < 0) sourceSheet.getRange(1, sourceIdIndex + 1).setValue('EMPLOYEE ID');
      let outRow = 1;
      for (let sourceRow = 1; sourceRow < sourceData.length; sourceRow++) {
        if (sourceData[sourceRow].every(value => value === '' || value == null)) continue;
        outRow++;
        const id = output[outRow - 1][outputIndexes.employeeId];
        if (id && String(sourceData[sourceRow][sourceIdIndex] || '') !== String(id)) sourceSheet.getRange(sourceRow + 1, sourceIdIndex + 1).setValue(id);
      }
    } catch (sourceIdError) { console.warn('Could not write employee IDs back to source roster: ' + sourceIdError); }
    const legacyTeams = oldData.length > 1 && oldIdx.team >= 0 ? oldData.slice(1).map(row => row[oldIdx.team]) : [];
    const legacyPositions = oldData.length > 1 && oldIdx.role >= 0 ? oldData.slice(1).map(row => row[oldIdx.role]) : [];
    const masters = syncTeamPositionMasters_(db, legacyTeams, legacyPositions);
    const teamSheet = db.getSheetByName('Teams');
    const currentTeams = teamSheet && teamSheet.getLastRow() > 1
      ? teamSheet.getRange(2, 1, teamSheet.getLastRow() - 1, 1).getDisplayValues().flat().map(value => String(value || '').trim()).filter(Boolean)
      : [];
    // Rebuild the dropdown from the refreshed master list, so it accepts all
    // teams now present in the roster and stays useful for direct sheet edits.
    if (currentTeams.length && currentTeams.length <= 500 && output.length > 1) {
      const teamRule = SpreadsheetApp.newDataValidation().requireValueInList(currentTeams, true).setAllowInvalid(false).build();
      target.getRange(2, teamColumn, output.length - 1, 1).setDataValidation(teamRule);
    }
    CacheService.getScriptCache().remove('EMPLOYEE_LOGIN_NAME_OPTIONS_V2');
    CacheService.getScriptCache().put(ROSTER_SYNC_KEY_, String(Date.now()), 21600);
    bumpDataVersion_();
    return { success: true, message: 'ซิงค์ข้อมูลพนักงานครบทุกคอลัมน์และเตรียม master ทีม/ตำแหน่งเรียบร้อยแล้ว', count: output.length - 1, teams: masters.teams, positions: masters.positions };
  } catch (e) {
    return { success: false, message: 'ซิงค์ข้อมูลจากไฟล์ต้นฉบับไม่สำเร็จ: ' + e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function syncTeamPositionMasters_(ss, legacyTeams, legacyPositions, replacePositions, requestedPositions) {
  const roster = ss.getSheetByName('vj mc all');
  if (!roster || roster.getLastRow() < 1) return { teams: 0, positions: 0 };
  const data = roster.getDataRange().getValues();
  const headers = data[0].map(value => String(value == null ? '' : value).trim());
  const teamIdx = findRosterHeaderIndex_(headers, ['TEAM', 'DEPT', 'DEPARTMENT', 'ทีม', 'แผนก', 'สังกัด']);
  const roleIdx = findRosterHeaderIndex_(headers, ['ROLE', 'POSITION', 'JOB TITLE', 'ตำแหน่ง', 'บทบาท']);
  const teamCounts = {}, teamNames = {}, positionCounts = {}, positionNames = {};
  const addCountedName_ = function(counts, names, value, increment) {
    const label = String(value || '').trim();
    if (!label || label === '-') return;
    const key = label.toLocaleLowerCase();
    if (!names[key]) names[key] = label;
    counts[key] = (counts[key] || 0) + (increment || 0);
  };
  for (let i = 1; i < data.length; i++) {
    const team = teamIdx >= 0 ? String(data[i][teamIdx] || '').trim() : '';
    const role = roleIdx >= 0 ? String(data[i][roleIdx] || '').trim() : '';
    addCountedName_(teamCounts, teamNames, team, 1);
    addCountedName_(positionCounts, positionNames, role, 1);
  }
  const teamSheet = ss.getSheetByName('Teams') || ss.insertSheet('Teams');
  const oldTeams = teamSheet.getLastRow() > 1 ? teamSheet.getRange(2, 1, teamSheet.getLastRow() - 1, 1).getValues().flat() : [];
  const shiftSheet = ss.getSheetByName('Shift_Settings');
  const shiftTeams = shiftSheet && shiftSheet.getLastRow() > 1 ? shiftSheet.getRange(2, 1, shiftSheet.getLastRow() - 1, 1).getValues().flat() : [];
  (legacyTeams || []).concat(oldTeams, shiftTeams).forEach(value => { const name = String(value || '').trim(); if (name && name.toUpperCase() !== 'DEFAULT') addCountedName_(teamCounts, teamNames, name, 0); });
  const syncedAt = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
  const teamRows = Object.keys(teamNames).sort((a, b) => teamNames[a].localeCompare(teamNames[b])).map(key => [teamNames[key], teamCounts[key], syncedAt]);
  teamSheet.clearContents();
  teamSheet.getRange(1, 1, 1, 3).setValues([['TEAM', 'EMPLOYEE_COUNT', 'SYNCED_AT']]);
  if (teamRows.length) teamSheet.getRange(2, 1, teamRows.length, 3).setValues(teamRows);

  let positionSheet = ss.getSheetByName('Positions');
  const oldPositions = !replacePositions && positionSheet && positionSheet.getLastRow() > 1 ? positionSheet.getRange(2, 1, positionSheet.getLastRow() - 1, 1).getValues().flat() : [];
  let savedPositions = [];
  (requestedPositions || []).forEach(value => addCountedName_(positionCounts, positionNames, value, 0));
  if (!replacePositions) {
    try { savedPositions = JSON.parse(PropertiesService.getScriptProperties().getProperty('MASTER_POSITIONS') || '[]'); } catch (e) {}
    (legacyPositions || []).concat(oldPositions, savedPositions).forEach(value => addCountedName_(positionCounts, positionNames, value, 0));
  }
  const positionRows = Object.keys(positionNames).sort((a, b) => positionNames[a].localeCompare(positionNames[b])).map(key => [positionNames[key], positionCounts[key], syncedAt]);
  if (!positionSheet) positionSheet = ss.insertSheet('Positions');
  positionSheet.clearContents();
  positionSheet.getRange(1, 1, 1, 3).setValues([['POSITION', 'EMPLOYEE_COUNT', 'SYNCED_AT']]);
  if (positionRows.length) positionSheet.getRange(2, 1, positionRows.length, 3).setValues(positionRows);
  const positionList = Object.keys(positionNames).map(key => positionNames[key]).sort((a, b) => a.localeCompare(b));
  const positionJson = JSON.stringify(positionList);
  const properties = PropertiesService.getScriptProperties();
  if (positionJson.length <= 8000) properties.setProperty('MASTER_POSITIONS', positionJson);
  else properties.deleteProperty('MASTER_POSITIONS');

  let shift = ss.getSheetByName('Shift_Settings');
  if (!shift) {
    shift = ss.insertSheet('Shift_Settings');
    shift.getRange(1, 1, 1, 5).setValues([['TEAM', 'WORK_START', 'WORK_END', 'LATE_THRESHOLD', 'Note']]);
    shift.appendRow(['DEFAULT', '08:30:00', '17:30:00', '08:45:00', 'เวลามาตรฐาน']);
  }
  const shiftData = shift.getDataRange().getValues();
  const known = {};
  for (let i = 1; i < shiftData.length; i++) { const name = String(shiftData[i][0] || '').trim().toUpperCase(); if (name) known[name] = true; }
  Object.keys(teamNames).forEach(function(key) {
    const team = teamNames[key];
    if (!known[team.toUpperCase()]) shift.appendRow([team, '08:30:00', '17:30:00', '08:45:00', 'ซิงค์อัตโนมัติจากทะเบียนทีม']);
  });
  return { teams: Object.keys(teamNames).length, positions: Object.keys(positionNames).length };
}

// Install once from the Apps Script editor while signed in as the script owner.
function installSourceRosterSyncTriggers_() {
  const sourceSs = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(trigger => {
    const handler = trigger.getHandlerFunction();
    if (['sourceRosterChanged', 'scheduledSourceRosterSync', 'sourceRosterChanged_', 'scheduledSourceRosterSync_'].includes(handler)) ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger('sourceRosterChanged_').forSpreadsheet(sourceSs).onEdit().create();
  ScriptApp.newTrigger('sourceRosterChanged_').forSpreadsheet(sourceSs).onChange().create();
  ScriptApp.newTrigger('scheduledSourceRosterSync_').timeBased().everyMinutes(15).create();
  return { success: true, message: 'ติดตั้งระบบซิงค์อัตโนมัติเมื่อไฟล์ต้นฉบับเปลี่ยน และตรวจซ้ำทุก 15 นาที' };
}

function sourceRosterChanged_(e) { return syncEmployeeRosterFromSource_(); }
function scheduledSourceRosterSync_() { return syncEmployeeRosterFromSource_(); }

function syncSourceRosterNow(currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Admin')) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const result = syncEmployeeRosterFromSource_();
  if (result.success) {
    const authUser = isAuthorizedUser_(currentUser, 'Admin');
    logSystemAction_('Admin', authUser.username, 'SYNC_SOURCE_ROSTER', '-', result.message + ' (' + result.count + ' รายการ)');
  }
  return result;
}

/**
 * 1. ฟังก์ชันสร้างฐานข้อมูลใหม่ (Initial Setup)
 */
function createNewSpreadsheetDatabase_() {
  try {
    const sourceSs = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
    const sourceSheet = sourceSs.getSheetByName('vj mc all') || sourceSs.getSheets()[0];
    const sourceData = sourceSheet.getDataRange().getValues();

    const newSs = SpreadsheetApp.create('Attendance_System_Database_ACE_Work');
    const newSsId = newSs.getId();
    
    PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', newSsId);

    // 1. vj mc all
    let sheet1 = newSs.getActiveSheet();
    sheet1.setName('vj mc all');
    if (sourceData.length > 0) {
      sheet1.getRange(1, 1, sourceData.length, sourceData[0].length).setValues(sourceData);
      ensureColumnHeader(sheet1, 'STATUS', 'Active');
      ensureColumnHeader(sheet1, 'EMPLOYMENT_STATUS', 'Active');
      ensureColumnHeader(sheet1, 'ROLE', 'Employee');
    } else {
      sheet1.appendRow(['Name', 'STGE NAME', 'TEAM', 'ROLE', 'WORK START', 'WORK TIME', 'PASSWORD', 'IDTIKTOK', 'Shift', 'STATUS', 'EMPLOYMENT_STATUS']);
    }

    // 2. Admin_Users
    let sheet2 = newSs.insertSheet('Admin_Users');
    sheet2.appendRow(['Username', 'Password', 'Name', 'Role', 'CreatedAt', 'IDTIKTOK']);
    const initialAdminPassword = Utilities.getUuid().replace(/-/g, '').substring(0, 8);
    sheet2.appendRow(['admin', initialAdminPassword, 'ผู้ดูแลระบบสูงสุด ACE - Work', 'Super Admin', new Date(), 'acework']);

    // 3. Attendance_Logs
    let sheet3 = newSs.insertSheet('Attendance_Logs');
    sheet3.appendRow(['LogID', 'Name', 'Date', 'TimeIn', 'TimeOut', 'WorkHours', 'Status', 'IPAddress', 'ImportedBy', 'ImportedAt', 'Dept']);

    // 4. System_Logs
    let sheet4 = newSs.insertSheet('System_Logs');
    sheet4.appendRow(['LogID', 'Timestamp', 'UserType', 'Username_Name', 'Action', 'IPAddress', 'Details']);

    // 5. Shift_Settings
    let sheet5 = newSs.insertSheet('Shift_Settings');
    sheet5.appendRow(['TEAM', 'WORK_START', 'WORK_END', 'LATE_THRESHOLD', 'Note']);
    sheet5.appendRow(['DEFAULT', '08:30:00', '17:30:00', '08:45:00', 'เวลามาตรฐาน']);

    // 6. Monthly_Summaries
    let sheet6 = newSs.insertSheet('Monthly_Summaries');
    sheet6.appendRow(['SummaryID', 'YearMonth', 'Name', 'Team', 'TotalDays', 'NormalDays', 'LateDays', 'TotalHours', 'ConsolidatedAt']);

    // 7. Overtime_Logs
    let sheet7 = newSs.insertSheet('Overtime_Logs');
    sheet7.appendRow(['OTID', 'Date', 'Name', 'Team', 'StartTime', 'EndTime', 'BreakMinutes', 'Hours', 'Reason', 'Status', 'RecordedBy', 'RecordedAt', 'Role']);

    const rosterSync = syncEmployeeRosterFromSource_();
    if (!rosterSync.success) throw new Error(rosterSync.message || 'ซิงค์ข้อมูลพนักงาน/ทีม/ตำแหน่งเริ่มต้นไม่สำเร็จ');

    logSystemAction_Direct_(newSs, 'System', 'Setup', 'INITIAL_SETUP', '127.0.0.1', 'สร้างฐานข้อมูล ACE WORK ATTENDANCE สำเร็จ');

    return {
      success: true,
      message: 'สร้างฐานข้อมูล ACE WORK ATTENDANCE สำเร็จ พร้อมข้อมูลพนักงาน ทีม และตำแหน่ง ' + rosterSync.count + ' รายการ',
      url: newSs.getUrl(),
      id: newSsId,
      initialAdminCredentials: { username: 'admin', password: initialAdminPassword }
    };
  } catch (error) {
    return { success: false, message: 'เกิดข้อผิดพลาดในการสร้างฐานข้อมูล: ' + error.toString() };
  }
}

/**
 * Helper: ตรวจสอบและเพิ่ม Header Column หากไม่มีอยู่
 */
function ensureColumnHeader(sheet, colName, defaultValue) {
  const data = sheet.getDataRange().getValues();
  if (data.length === 0) return 0;
  const headers = data[0].map(h => String(h).toUpperCase().trim());
  let idx = headers.indexOf(colName.toUpperCase().trim());
  
  if (idx === -1) {
    sheet.getRange(1, headers.length + 1).setValue(colName);
    idx = headers.length;
    if (data.length > 1 && defaultValue !== undefined) {
      for (let r = 2; r <= data.length; r++) {
        sheet.getRange(r, idx + 1).setValue(defaultValue);
      }
    }
  }
  return idx;
}

/**
 * Helper: ดึง Map สังกัดทีมของพนักงาน
 */
function getEmployeeTeamMap(ss) {
  const empSheet = ss.getSheetByName('vj mc all');
  const teamMap = {};
  if (!empSheet) return teamMap;

  const lastRow = empSheet.getLastRow();
  if (lastRow <= 1) return teamMap;
  // Only the first three columns (name, stage name, team) are needed here.
  const data = empSheet.getRange(1, 1, lastRow, 3).getValues();
  if (data.length <= 1) return teamMap;

  const headers = data[0].map(h => String(h).trim().toUpperCase());
  const stgeIdx = headers.indexOf('STGE NAME') !== -1 ? headers.indexOf('STGE NAME') : headers.indexOf('NAME');
  const nameIdx = headers.indexOf('NAME');
  const teamIdx = headers.indexOf('TEAM');

  for (let i = 1; i < data.length; i++) {
    const stge = String(data[i][stgeIdx] || data[i][nameIdx] || '').trim();
    const fullName = String(data[i][nameIdx] || '').trim();
    const team = String(data[i][teamIdx] || 'DEFAULT').trim();

    if (stge) teamMap[stge.toLowerCase()] = team;
    if (fullName) teamMap[fullName.toLowerCase()] = team;
  }
  return teamMap;
}


/**
 * 2. ดึงรายชื่อ Stage Name พนักงาน (เฉพาะผู้ที่ยังทำงานอยู่ Active)
 */
function getEmployeeList(currentUser) {
  try {
    if (!isAuthorizedUser_(currentUser, 'HR')) return [];
    const ss = getDatabase();
    const sheet = ss.getSheetByName('vj mc all');
    if (!sheet) return [];
    ensureEmployeeIds_(sheet);
    ensureColumnHeader(sheet, 'EMPLOYMENT_STATUS', 'Active');
    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) return [];

    const headers = data[0].map(h => String(h).trim().toUpperCase());
    let stgeIdx = headers.indexOf('STGE NAME');
    if (stgeIdx === -1) stgeIdx = headers.indexOf('NAME');
    let empStatusIdx = headers.indexOf('EMPLOYMENT_STATUS');
    
    if (stgeIdx === -1) return [];

    const list = [];
    for (let i = 1; i < data.length; i++) {
      const name = String(data[i][stgeIdx]).trim();
      const empStatus = empStatusIdx !== -1 && data[i][empStatusIdx] ? String(data[i][empStatusIdx]).trim() : 'Active';
      
      if (name && empStatus === 'Active' && !list.includes(name)) {
        list.push(name);
      }
    }
    return list.sort();
  } catch (e) {
    return [];
  }
}

/** Public login helper: expose active Stage Name, team and position only; never credentials. */
function getEmployeeLoginNameOptions() {
  const cache = CacheService.getScriptCache();
  const cacheKey = 'EMPLOYEE_LOGIN_NAME_OPTIONS_V2';
  try {
    const cached = cache.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const sheet = getDatabase().getSheetByName('vj mc all');
    if (!sheet) return [];
    const data = sheet.getDataRange().getDisplayValues();
    if (data.length <= 1) return [];
    const headers = data[0].map(function(value) { return String(value).trim().toUpperCase(); });
    let nameIdx = headers.indexOf('STGE NAME');
    if (nameIdx < 0) nameIdx = headers.indexOf('NAME');
    const teamIdx = headers.indexOf('TEAM');
    let positionIdx = headers.indexOf('ROLE');
    if (positionIdx < 0) positionIdx = headers.indexOf('POSITION');
    const statusIdx = headers.indexOf('EMPLOYMENT_STATUS');
    if (nameIdx < 0) return [];

    const unique = {};
    const options = [];
    for (let i = 1; i < data.length; i++) {
      const name = String(data[i][nameIdx] || '').trim();
      const status = statusIdx >= 0 && String(data[i][statusIdx] || '').trim()
        ? String(data[i][statusIdx]).trim() : 'Active';
      const team = teamIdx >= 0 ? String(data[i][teamIdx] || '').trim() : '';
      const position = positionIdx >= 0 ? String(data[i][positionIdx] || '').trim() : '';
      const key = [name, team, position].join('|').toLocaleLowerCase();
      if (name && status === 'Active' && !unique[key]) {
        unique[key] = true;
        options.push({ stageName: name, team: team, position: position });
      }
    }
    options.sort(function(a, b) {
      return a.stageName.localeCompare(b.stageName) || a.team.localeCompare(b.team) || a.position.localeCompare(b.position);
    });
    cache.put(cacheKey, JSON.stringify(options), 300);
    return options;
  } catch (error) {
    return [];
  }
}

/**
 * 3. เข้าสู่ระบบพนักงาน
 */
function getEmployeeNameCandidates(currentUser) {
  try {
    if (!isAuthorizedUser_(currentUser, 'HR')) return [];
    syncRosterIfStale_();
    const ss = getDatabase();
    const sheet = ss.getSheetByName('vj mc all');
    if (!sheet) return [];
    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) return [];
    const headers = data[0].map(function(value) { return String(value).trim().toUpperCase(); });
    const nameIdx = headers.indexOf('NAME');
    let stgeIdx = headers.indexOf('STGE NAME');
    if (stgeIdx === -1) stgeIdx = nameIdx;
    const teamIdx = headers.indexOf('TEAM');
    const roleIdx = headers.indexOf('ROLE');
    const statusIdx = headers.indexOf('EMPLOYMENT_STATUS');
    const results = [];
    const seen = {};
    for (let i = 1; i < data.length; i++) {
      const status = statusIdx >= 0 && data[i][statusIdx] ? String(data[i][statusIdx]).trim() : 'Active';
      if (status !== 'Active') continue;
      const canonical = String(data[i][stgeIdx] || (nameIdx >= 0 ? data[i][nameIdx] : '') || '').trim();
      if (!canonical) continue;
      const fullName = nameIdx >= 0 ? String(data[i][nameIdx] || '').trim() : '';
      const team = teamIdx >= 0 ? String(data[i][teamIdx] || '').trim() : '';
      const role = roleIdx >= 0 ? String(data[i][roleIdx] || '').trim() : '';
      const key = [canonical, fullName, team, role].join('|').toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      const aliases = [canonical, fullName].filter(function(value, index, array) { return value && array.indexOf(value) === index; });
      results.push({ canonical: canonical, fullName: fullName, aliases: aliases, team: team, role: role });
    }
    return results;
  } catch (e) {
    return [];
  }
}
function checkLoginAttempt_(loginType, account, clientIp) {
  const cache = CacheService.getScriptCache();
  const normalize = function(value) { return String(value || '').trim().toLowerCase().slice(0, 120); };
  const key = 'LOGIN_FAIL_' + Utilities.base64EncodeWebSafe(loginType + '|' + normalize(account)).slice(0, 120);
  const attempts = Number(cache.get(key) || 0);
  if (attempts >= 10) return { allowed: false };
  return { allowed: true, key: key, attempts: attempts };
}

function recordLoginFailure_(attempt) {
  if (attempt && attempt.key) CacheService.getScriptCache().put(attempt.key, String(attempt.attempts + 1), 600);
}


// team is optional: the login list sends it so people who share a Stage Name
// in different teams sign in to their own account.
function loginEmployee(stgeName, password, clientIp, team) {
  try {
    if (String(stgeName || '').length > 120 || !String(password || '') || String(password).length > 256) return { success: false, message: 'Stage Name หรือรหัสผ่านไม่ถูกต้อง' };
    const loginAttempt = checkLoginAttempt_('EMPLOYEE', stgeName, clientIp);
    if (!loginAttempt.allowed) return { success: false, message: 'ลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอ 10 นาทีแล้วลองใหม่' };
    const ss = getDatabase();
    const sheet = ss.getSheetByName('vj mc all');
    ensureColumnHeader(sheet, 'STATUS', 'Active');
    ensureColumnHeader(sheet, 'EMPLOYMENT_STATUS', 'Active');
    
    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => String(h).trim().toUpperCase());

    const idx = {
      name: headers.indexOf('NAME'),
      stgeName: headers.indexOf('STGE NAME'),
      team: headers.indexOf('TEAM'),
      role: headers.indexOf('ROLE'),
      workStart: headers.indexOf('WORK START'),
      password: headers.indexOf('PASSWORD'),
      idTikTok: headers.indexOf('IDTIKTOK'),
      shift: headers.indexOf('SHIFT'),
      status: headers.indexOf('STATUS'),
      empStatus: headers.indexOf('EMPLOYMENT_STATUS'),
      employeeId: headers.indexOf('EMPLOYEE ID')
    };

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const curStge = String(row[idx.stgeName] || row[idx.name]).trim();
      const empPass = idx.password >= 0 ? String(row[idx.password] == null ? '' : row[idx.password]) : '';
      const teamMatches = !String(team || '').trim() || idx.team < 0 || String(row[idx.team] || '').trim().toLowerCase() === String(team).trim().toLowerCase();
      const passwordCheck = idx.password >= 0 && teamMatches && curStge.toLowerCase() === String(stgeName).trim().toLowerCase() ? storedPasswordMatches_(empPass, String(password).trim()) : { success: false };
      if (passwordCheck.success) {
        return finishEmployeeLogin_(ss, row, idx, clientIp, '', function() { CacheService.getScriptCache().remove(loginAttempt.key); });
      }
    }

    recordLoginFailure_(loginAttempt);
    logSystemAction_('Employee', stgeName, 'LOGIN_FAILED', clientIp, 'รหัสผ่านไม่ถูกต้อง');
    return { success: false, message: 'Stage Name หรือรหัสผ่านไม่ถูกต้อง' };
  } catch (error) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + error.toString() };
  }
}

// First working day (yyyy-MM-dd) from the WORK START column, or '' when the cell is empty or holds only a time.
function employeeStartDate_(row, idx) {
  const key = idx.workStart >= 0 ? hrDateText_(row[idx.workStart]) : '';
  return key >= '1950' ? key : '';
}

// What the employee pages know about the signed-in person, from one row of 'vj mc all'.
function employeeUserData_(ss, row, idx) {
  const curStge = String(row[idx.stgeName] || row[idx.name]).trim();
  const teamName = row[idx.team] ? String(row[idx.team]).trim() : 'DEFAULT';
  const shiftConfig = getTeamShiftConfig_(ss, teamName);

  return {
    startDate: employeeStartDate_(row, idx),
    name: row[idx.name] || curStge,
    stgeName: curStge,
    employeeId: idx.employeeId >= 0 ? String(row[idx.employeeId] || '') : '',
    team: teamName,
    role: row[idx.role] || 'Employee',
    workStart: shiftConfig.workStart || formatDateOrTime(row[idx.workStart]) || '08:30:00',
    workEnd: shiftConfig.workEnd || '17:30:00',
    lateThreshold: shiftConfig.lateThreshold || '08:45:00',
    idTikTok: row[idx.idTikTok] || '',
    shift: row[idx.shift] || 'กะปกติ',
    userType: 'Employee'
  };
}

// Last step of every employee sign-in (password or QR): blocks resigned and locked accounts, then opens the session.
function finishEmployeeLogin_(ss, row, idx, clientIp, via, onAllowed) {
  const curStge = String(row[idx.stgeName] || row[idx.name]).trim();
  const userStatus = idx.status !== -1 ? String(row[idx.status]).trim() : 'Active';
  const employmentStatus = idx.empStatus !== -1 && row[idx.empStatus] ? String(row[idx.empStatus]).trim() : 'Active';
  if (employmentStatus === 'Resigned') {
    logSystemAction_('Employee', curStge, 'LOGIN_BLOCKED_RESIGNED', clientIp, 'พยายามเข้าสู่ระบบแต่พ้นสภาพการทำงาน (Resigned)');
    return { 
      success: false, 
      code: 'RESIGNED',
      message: 'บัญชีของคุณถูกระงับเนื่องจากพ้นสภาพการทำงานแล้ว ไม่สามารถเข้าสู่ระบบได้จนกว่าผู้ดูแลระบบจะเปิดสิทธิ์ให้' 
    };
  }

  if (userStatus === 'Locked') {
    logSystemAction_('Employee', curStge, 'LOGIN_LOCKED', clientIp, 'พยายามเข้าสู่ระบบแต่บัญชีถูกล็อค');
    return { 
      success: false, 
      code: 'LOCKED',
      message: 'บัญชีของคุณถูกล็อคการใช้งาน (Locked) กรุณาติดต่อผู้ดูแลระบบ' 
    };
  }

  const empData = employeeUserData_(ss, row, idx);

  if (onAllowed) onAllowed();
  logSystemAction_('Employee', curStge, 'LOGIN_SUCCESS', clientIp, 'เข้าสู่ระบบสำเร็จ' + (via ? ' ' + via : '') + ' (Stage Name: ' + curStge + ')');
  return { success: true, user: createAuthSession_(empData, clientIp) };
}

/* ---------- QR sign-in + links to the other ACE systems ----------
   Employee: one personal QR that works until it is replaced or cancelled.
   Admin: one-time QR, valid 3 minutes, never stored in a sheet.
   Only a SHA-256 hash of each code is kept, so a QR can be shown only at the moment it is created. */
const LOGIN_QR_SHEET_ = 'QR_Login';
const LOGIN_QR_HEADERS_ = ['TokenHash', 'EmployeeID', 'StageName', 'Team', 'Status', 'CreatedBy', 'CreatedAt', 'LastUsedAt', 'EndedAt'];
const ADMIN_QR_SECONDS_ = 180;
const LOGIN_QR_BATCH_MAX_ = 100;
const SYSTEM_LINKS_PROP_ = 'ACE_SYSTEM_LINKS';
// url: used until a Super Admin saves the links; a link saved as blank stays blank.
const SYSTEM_LINK_DEFS_ = [
  { key: 'portal', name: 'ACE Portal', url: 'https:\/\/script.google.com/macros/s/AKfycbykXi_svLi7BmHsHn4p8gUjuMp6qF5ZPfv0kdpTzV_YpHpg9IxuwPrzEAf-B3fNqY1C/exec' },
  { key: 'live', name: 'ACE Live Tracking', url: 'https:\/\/script.google.com/macros/s/AKfycbyQDAZb0AulFSiP5ooRXBO2bTYDkfiJxF7wUKSQ4AGNeWmcP02vaqFdrH-vHzp4idCMBg/exec' },
  // No default address: a Super Admin pastes each web app's /exec link in QR & ระบบ ACE.
  { key: 'tracking', name: 'ACE Tracking (KPI & Bonus)', url: '' },
  { key: 'tiktok', name: 'TikTok User Management', url: '' },
  // Not an Apps Script app: its ticket goes in the URL fragment, which browsers never send to a server or its logs.
  { key: 'shortlink', name: 'ACE Connect', url: 'https:\/\/go.acecn.workers.dev/login', fragment: true },
  // Signs people in with their Google Workspace account, so it never gets a ticket.
  { key: 'health', name: 'ACE System Monitoring', url: '', noTicket: true }
];

function newLoginQrToken_(kind) { return kind + Utilities.getUuid().replace(/-/g, ''); }
function loginQrHash_(token) {
  return 'h' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token), Utilities.Charset.UTF_8)).replace(/=+$/, '');
}
function loginQrUrl_(token) { return WEB_APP_URL_ + '?qr=' + token; }
function loginQrSheet_() { return ensureSheetWithHeaders_(getDatabase(), LOGIN_QR_SHEET_, LOGIN_QR_HEADERS_); }
function loginQrTime_(value) { return value ? Utilities.formatDate(new Date(value), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') : ''; }

// Same person: Employee ID when both sides have one, otherwise Stage Name + team.
function sameQrPerson_(a, b) {
  if (a.employeeId && b.employeeId) return a.employeeId === b.employeeId;
  return a.stgeName.toLowerCase() === b.stgeName.toLowerCase() && a.team.toLowerCase() === b.team.toLowerCase();
}

function readActiveLoginQrs_(sheet) {
  const last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return [];
  const list = [];
  sheet.getRange(2, 1, last - 1, LOGIN_QR_HEADERS_.length).getValues().forEach(function(r, i) {
    if (String(r[4]) !== 'Active') return;
    list.push({ row: i + 2, hash: String(r[0]), employeeId: String(r[1] || '').trim(), stgeName: String(r[2] || '').trim(), team: String(r[3] || '').trim(), createdAt: r[6], lastUsedAt: r[7] });
  });
  return list;
}

function endLoginQrs_(sheet, items, status) {
  items.forEach(function(q) {
    sheet.getRange(q.row, 5).setValue(status);
    sheet.getRange(q.row, 9).setValue(new Date());
  });
}

// Called with revokeUserSessions_: a new password, a lock or a resignation also cancels the QR.
function revokeLoginQrByName_(stgeName) {
  try {
    const sheet = getDatabase().getSheetByName(LOGIN_QR_SHEET_);
    if (!sheet) return;
    const name = String(stgeName || '').trim().toLowerCase();
    endLoginQrs_(sheet, readActiveLoginQrs_(sheet).filter(function(q) { return q.stgeName.toLowerCase() === name; }), 'Revoked');
  } catch (e) { console.error('revokeLoginQrByName_: ' + e); }
}

// Runs fn while holding the script lock, so two requests cannot both use or replace the same code.
function withLoginQrLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { success: false, message: 'ระบบกำลังทำงานอยู่ กรุณาลองใหม่อีกครั้ง' };
  try { return fn(); } finally { lock.releaseLock(); }
}

// Replaces any QR these people have and returns the new links, the only time they can be seen.
function issueLoginQrs_(people, createdBy) {
  return withLoginQrLock_(function() {
    const sheet = loginQrSheet_();
    endLoginQrs_(sheet, readActiveLoginQrs_(sheet).filter(function(q) { return people.some(function(p) { return sameQrPerson_(p, q); }); }), 'Replaced');
    const now = new Date();
    const cards = people.map(function(p) { return { token: newLoginQrToken_('p'), person: p }; });
    const range = sheet.getRange(sheet.getLastRow() + 1, 1, cards.length, LOGIN_QR_HEADERS_.length);
    range.setNumberFormat('@');
    range.setValues(cards.map(function(c) {
      return [loginQrHash_(c.token), c.person.employeeId, safeImportCellText_(c.person.stgeName), safeImportCellText_(c.person.team), 'Active', safeImportCellText_(createdBy), now.toISOString(), '', ''];
    }));
    return { success: true, cards: cards.map(function(c) { return { stgeName: c.person.stgeName, team: c.person.team, employeeId: c.person.employeeId, url: loginQrUrl_(c.token) }; }) };
  });
}

function readSystemLinks_() {
  let saved = {};
  try { saved = JSON.parse(PropertiesService.getScriptProperties().getProperty(SYSTEM_LINKS_PROP_) || '{}') || {}; } catch (e) {}
  return SYSTEM_LINK_DEFS_.map(function(d) { return { key: d.key, name: d.name, url: cleanSystemUrl_(d.key in saved ? saved[d.key] : d.url) }; });
}

// Only plain https links; anything else becomes ''.
function cleanSystemUrl_(value) {
  const url = String(value == null ? '' : value).trim();
  return url.length <= 500 && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?([\/?#][^\s"'<>\\`]*)?$/i.test(url) ? url : '';
}

function saveSystemLinks(clientUser, links, clientIp) {
  const admin = isAuthorizedUser_(clientUser, 'Super Admin');
  if (!admin) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  const saved = {};
  for (let i = 0; i < SYSTEM_LINK_DEFS_.length; i++) {
    const def = SYSTEM_LINK_DEFS_[i];
    const raw = String((links && links[def.key]) || '').trim();
    saved[def.key] = cleanSystemUrl_(raw);
    if (raw && !saved[def.key]) return { success: false, message: 'ลิงก์ ' + def.name + ' ไม่ถูกต้อง ต้องขึ้นต้นด้วย https:\/\/' };
    // Any page of ACE Connect may be pasted; people always arrive at its sign-in page.
    if (def.fragment && saved[def.key]) saved[def.key] = saved[def.key].replace(/^(https:\/\/[^\/?#]+).*$/i, '$1/login');
  }
  try {
    PropertiesService.getScriptProperties().setProperty(SYSTEM_LINKS_PROP_, JSON.stringify(saved));
    logSystemAction_('Super Admin', admin.username, 'SAVE_SYSTEM_LINKS', clientIp, 'ตั้งลิงก์ระบบ: ' + JSON.stringify(saved));
    return { success: true, message: 'บันทึกลิงก์แล้ว', links: readSystemLinks_() };
  } catch (e) { return { success: false, message: 'บันทึกไม่สำเร็จ: ' + e.toString() }; }
}

/* ---------- ACE CENTRAL: one sign-in for every system in SYSTEM_LINK_DEFS_ ----------
   Opening another system attaches a ticket signed with the Script Property ACE_SSO_SECRET, which must hold
   the same value in every linked system (ACE Connect keeps it as a Cloudflare Worker secret). A ticket names one person and one system, lasts 2 minutes,
   and the receiving system accepts it once. It never carries a password or a session. See docs/SSO.md. */
const SSO_SECRET_PROP_ = 'ACE_SSO_SECRET';
const SSO_TICKET_SECONDS_ = 120;

function ssoSecret_() {
  const value = String(PropertiesService.getScriptProperties().getProperty(SSO_SECRET_PROP_) || '').trim();
  return value.length >= 32 ? value : '';
}
function ssoBase64_(value) { return Utilities.base64EncodeWebSafe(value, Utilities.Charset.UTF_8).replace(/=+$/, ''); }
function signSsoTicket_(payload, secret) {
  const body = ssoBase64_(JSON.stringify(payload));
  return body + '.' + Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, secret, Utilities.Charset.UTF_8)).replace(/=+$/, '');
}

// Who the ticket is for, read from the sheets now rather than from the session; null when the account may not sign in.
function ssoIdentity_(session) {
  if (session.userType === 'Admin') {
    const row = getDatabase().getSheetByName('Admin_Users').getDataRange().getValues().slice(1).filter(function(r) { return String(r[0]).trim() === session.username; })[0];
    // Linked systems read 'A:' as an administrator, so HR accounts get the plain link and sign in there themselves.
    return row && String(row[3] || '').trim() && !isHrRole_(String(row[3]).trim()) ? { sub: 'A:' + session.username, name: String(row[2] || row[0]).trim(), employeeId: '', stageName: '' } : null;
  }
  const me = qrPersonForSession_(session);
  if (!me || !me.employeeId) return null;
  const rows = getDatabase().getSheetByName('vj mc all').getDataRange().getValues();
  const headers = rows[0].map(function(h) { return String(h).trim().toUpperCase(); });
  const idCol = headers.indexOf('EMPLOYEE ID'), statusCol = headers.indexOf('STATUS');
  const mine = rows.slice(1).filter(function(r) { return String(r[idCol] || '').trim() === me.employeeId; });
  if (mine.length !== 1 || (statusCol >= 0 && String(mine[0][statusCol]).trim() === 'Locked')) return null;
  return { sub: 'E:' + me.employeeId, name: me.stgeName, employeeId: me.employeeId, stageName: me.stgeName };
}

// Returns the address to open. sso is false when only the plain link is available.
function openLinkedSystem(clientUser, target, clientIp) {
  const session = getAuthenticatedSession_(clientUser);
  if (!session) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  try {
    const link = readSystemLinks_().filter(function(l) { return l.key === target && l.url; })[0];
    if (!link) return { success: false, message: 'ยังไม่ได้ตั้งลิงก์ของระบบนี้' };
    const secret = ssoSecret_();
    const def = SYSTEM_LINK_DEFS_.filter(function(d) { return d.key === target; })[0];
    // A ticket is only ever sent to an Apps Script web app, or to the sign-in page saved for ACE Connect.
    const accepts = def.fragment ? /^https:\/\/[^\/?#]+\/login$/ : /^https:\/\/script\.google\.com\/(a\/)?macros\/[^?#]+\/exec([?#]|$)/;
    if (!secret || def.noTicket || !accepts.test(link.url)) return { success: true, sso: false, url: link.url };
    const who = ssoIdentity_(session);
    if (!who) return { success: true, sso: false, url: link.url };
    const ticket = signSsoTicket_({ v: 1, iss: 'work', aud: target, sub: who.sub, name: who.name, employeeId: who.employeeId, stageName: who.stageName, exp: Date.now() + SSO_TICKET_SECONDS_ * 1000, jti: Utilities.getUuid().replace(/-/g, '') }, secret);
    logSystemAction_(session.userType, who.name, 'SSO_OPEN', clientIp, 'เปิด ' + link.name + ' ด้วยบัญชี ACE WORK');
    if (def.fragment) return { success: true, sso: true, url: link.url + '#sso=' + ticket };
    const base = link.url.split('#')[0];
    return { success: true, sso: true, url: base + (base.indexOf('?') < 0 ? '?' : '&') + 'sso=' + ticket };
  } catch (e) { return { success: false, message: 'เปิดระบบไม่สำเร็จ: ' + e.toString() }; }
}

// Super Admin: makes a new shared code and returns it once, to paste into the other two projects.
function createSsoSecret(clientUser, clientIp) {
  const admin = isAuthorizedUser_(clientUser, 'Super Admin');
  if (!admin) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  try {
    const secret = [1, 2, 3].map(function() { return Utilities.getUuid().replace(/-/g, ''); }).join('');
    PropertiesService.getScriptProperties().setProperty(SSO_SECRET_PROP_, secret);
    logSystemAction_('Super Admin', admin.username, 'SSO_SECRET_CREATED', clientIp, 'สร้างรหัสเชื่อมระบบใหม่');
    return { success: true, property: SSO_SECRET_PROP_, secret: secret };
  } catch (e) { return { success: false, message: 'สร้างรหัสไม่สำเร็จ: ' + e.toString() }; }
}

// The signed-in employee as { employeeId, stgeName, team } from the roster.
function qrPersonForSession_(session) {
  const p = findRosterPersonForSession_(getDatabase(), session);
  return p ? { employeeId: p.employeeId, stgeName: p.stgeName, team: p.team } : null;
}

function getQrAccess(clientUser) {
  const session = getAuthenticatedSession_(clientUser);
  if (!session) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  try {
    const res = { success: true, appUrl: WEB_APP_URL_, links: readSystemLinks_(), kind: session.userType, canManage: session.userType === 'Admin' && session.role === 'Super Admin', mine: null };
    const active = readActiveLoginQrs_(getDatabase().getSheetByName(LOGIN_QR_SHEET_));
    if (session.userType === 'Employee') {
      const me = qrPersonForSession_(session);
      const q = me && active.filter(function(x) { return sameQrPerson_(me, x); })[0];
      if (q) res.mine = { createdAt: loginQrTime_(q.createdAt), lastUsedAt: loginQrTime_(q.lastUsedAt) };
    }
    if (res.canManage) {
      res.ssoReady = !!ssoSecret_();
      res.people = readActiveRoster_(getDatabase()).filter(function(p) { return !p.resigned && p.stgeName; }).map(function(p) {
        const q = active.filter(function(x) { return sameQrPerson_(p, x); })[0];
        return { employeeId: p.employeeId, stgeName: p.stgeName, team: p.team, role: p.role, hasQr: !!q, lastUsedAt: q ? loginQrTime_(q.lastUsedAt) : '' };
      });
    }
    return res;
  } catch (e) { return { success: false, message: 'โหลดข้อมูล QR ไม่สำเร็จ: ' + e.toString() }; }
}

function createMyLoginQr(clientUser, clientIp) {
  const session = getAuthenticatedSession_(clientUser);
  if (!session) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  try {
    if (session.userType === 'Admin') {
      const token = newLoginQrToken_('a');
      CacheService.getScriptCache().put('LOGIN_QR_ADMIN_' + loginQrHash_(token), JSON.stringify({ username: session.username, issuedAt: Date.now() }), ADMIN_QR_SECONDS_);
      logSystemAction_('Admin', session.username, 'LOGIN_QR_CREATED', clientIp, 'สร้าง QR เข้าระบบแบบครั้งเดียว');
      return { success: true, once: true, seconds: ADMIN_QR_SECONDS_, cards: [{ stgeName: session.name, team: session.role, employeeId: '', url: loginQrUrl_(token) }] };
    }
    const me = qrPersonForSession_(session);
    if (!me) return { success: false, message: 'ไม่พบข้อมูลของคุณในทะเบียนพนักงาน กรุณาติดต่อผู้ดูแลระบบ' };
    const res = issueLoginQrs_([me], me.stgeName);
    if (res.success) logSystemAction_('Employee', me.stgeName, 'LOGIN_QR_CREATED', clientIp, 'สร้าง QR เข้าระบบของตนเอง');
    return res;
  } catch (e) { return { success: false, message: 'สร้าง QR ไม่สำเร็จ: ' + e.toString() }; }
}

function cancelMyLoginQr(clientUser, clientIp) {
  const session = isAuthorizedUser_(clientUser, 'Employee');
  if (!session) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  try {
    const me = qrPersonForSession_(session);
    if (!me) return { success: false, message: 'ไม่พบข้อมูลของคุณในทะเบียนพนักงาน' };
    return withLoginQrLock_(function() {
      const sheet = loginQrSheet_();
      endLoginQrs_(sheet, readActiveLoginQrs_(sheet).filter(function(q) { return sameQrPerson_(me, q); }), 'Revoked');
      logSystemAction_('Employee', me.stgeName, 'LOGIN_QR_REVOKED', clientIp, 'ยกเลิก QR ของตนเอง');
      return { success: true, message: 'ยกเลิก QR แล้ว' };
    });
  } catch (e) { return { success: false, message: 'ยกเลิกไม่สำเร็จ: ' + e.toString() }; }
}

// Super Admin: action 'ISSUE' (new QR cards) or 'REVOKE' for the chosen employees.
function manageLoginQrs(clientUser, action, targets, clientIp) {
  const admin = isAuthorizedUser_(clientUser, 'Super Admin');
  if (!admin) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  try {
    const wanted = (Array.isArray(targets) ? targets : []).map(function(t) { return { employeeId: String((t && t.employeeId) || '').trim(), stgeName: String((t && t.stgeName) || '').trim(), team: String((t && t.team) || '').trim() }; });
    if (!wanted.length) return { success: false, message: 'กรุณาเลือกพนักงานอย่างน้อย 1 คน' };
    if (wanted.length > LOGIN_QR_BATCH_MAX_) return { success: false, message: 'ทำได้ครั้งละไม่เกิน ' + LOGIN_QR_BATCH_MAX_ + ' คน' };
    const people = readActiveRoster_(getDatabase()).filter(function(p) { return !p.resigned && p.stgeName && wanted.some(function(w) { return sameQrPerson_(p, w); }); })
      .map(function(p) { return { employeeId: p.employeeId, stgeName: p.stgeName, team: p.team }; });
    if (!people.length) return { success: false, message: 'ไม่พบพนักงานที่เลือก กรุณาโหลดหน้าใหม่' };
    const names = people.map(function(p) { return p.stgeName + ' / ' + p.team; }).join(', ');
    if (action === 'REVOKE') {
      return withLoginQrLock_(function() {
        const sheet = loginQrSheet_();
        const items = readActiveLoginQrs_(sheet).filter(function(q) { return people.some(function(p) { return sameQrPerson_(p, q); }); });
        endLoginQrs_(sheet, items, 'Revoked');
        logSystemAction_('Super Admin', admin.username, 'LOGIN_QR_REVOKED', clientIp, 'ยกเลิก QR: ' + names);
        return { success: true, message: 'ยกเลิก QR ' + items.length + ' คนแล้ว' };
      });
    }
    if (action !== 'ISSUE') return { success: false, message: 'คำสั่งไม่ถูกต้อง' };
    const res = issueLoginQrs_(people, admin.username);
    if (res.success) logSystemAction_('Super Admin', admin.username, 'LOGIN_QR_CREATED', clientIp, 'ออกบัตร QR: ' + names);
    return res;
  } catch (e) { return { success: false, message: 'ทำรายการไม่สำเร็จ: ' + e.toString() }; }
}

// Public: sign in with the code from a scanned QR.
function loginWithQr(token, clientIp) {
  const invalid = { success: false, message: 'QR นี้ใช้ไม่ได้แล้ว อาจถูกยกเลิก หมดอายุ หรือสร้างใหม่ไปแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่าน' };
  try {
    const code = String(token || '');
    if (!/^[pa][a-f0-9]{32}$/i.test(code)) return invalid;
    return code.charAt(0) === 'a' ? loginAdminQr_(code, clientIp, invalid) : loginEmployeeQr_(code, clientIp, invalid);
  } catch (e) { return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() }; }
}

// The one row of 'vj mc all' for { employeeId, stgeName, team }; null when nobody or more than one person matches.
function findEmployeeRow_(ss, person) {
  const data = ss.getSheetByName('vj mc all').getDataRange().getValues();
  const headers = data[0].map(function(h) { return String(h).trim().toUpperCase(); });
  const idx = { name: headers.indexOf('NAME'), stgeName: headers.indexOf('STGE NAME'), team: headers.indexOf('TEAM'), role: headers.indexOf('ROLE'), workStart: headers.indexOf('WORK START'), idTikTok: headers.indexOf('IDTIKTOK'), shift: headers.indexOf('SHIFT'), status: headers.indexOf('STATUS'), empStatus: headers.indexOf('EMPLOYMENT_STATUS'), employeeId: headers.indexOf('EMPLOYEE ID') };
  const matches = data.slice(1).filter(function(row) {
    return sameQrPerson_(person, { employeeId: idx.employeeId >= 0 ? String(row[idx.employeeId] || '').trim() : '', stgeName: String(row[idx.stgeName] || row[idx.name] || '').trim(), team: idx.team >= 0 ? String(row[idx.team] || '').trim() || 'DEFAULT' : 'DEFAULT' });
  });
  return matches.length === 1 ? { row: matches[0], idx: idx } : null;
}

function loginEmployeeQr_(code, clientIp, invalid) {
  const ss = getDatabase();
  const qrSheet = ss.getSheetByName(LOGIN_QR_SHEET_);
  const hash = loginQrHash_(code);
  const qr = readActiveLoginQrs_(qrSheet).filter(function(q) { return q.hash === hash; })[0];
  if (!qr) return invalid;
  const found = findEmployeeRow_(ss, qr);
  if (!found) return invalid;
  return finishEmployeeLogin_(ss, found.row, found.idx, clientIp, 'ด้วย QR', function() { qrSheet.getRange(qr.row, 8).setValue(new Date().toISOString()); });
}

function loginAdminQr_(code, clientIp, invalid) {
  const taken = withLoginQrLock_(function() {
    const cache = CacheService.getScriptCache();
    const key = 'LOGIN_QR_ADMIN_' + loginQrHash_(code);
    const stored = cache.get(key);
    if (stored) cache.remove(key);
    return { success: true, stored: stored };
  });
  if (!taken.success) return taken;
  if (!taken.stored) return invalid;
  const issued = JSON.parse(taken.stored);
  const revokedAt = Number(CacheService.getScriptCache().get(authRevocationKey_('Admin', issued.username)) || 0);
  if (Date.now() - issued.issuedAt > ADMIN_QR_SECONDS_ * 1000 || (revokedAt && issued.issuedAt <= revokedAt)) return invalid;
  const row = getDatabase().getSheetByName('Admin_Users').getDataRange().getValues().slice(1).filter(function(r) { return String(r[0]).trim() === issued.username; })[0];
  if (!row) return invalid;
  const adminData = { username: String(row[0]).trim(), name: String(row[2]).trim(), role: String(row[3]).trim(), idTikTok: row[5] ? String(row[5]).trim() : '', userType: 'Admin' };
  logSystemAction_('Admin', adminData.username, 'LOGIN_SUCCESS', clientIp, 'เข้าสู่ระบบแอดมินด้วย QR (' + adminData.role + ')');
  return { success: true, user: createAuthSession_(adminData, clientIp) };
}

/* ---------- Developer mode: an admin sees an employee's pages, read-only ----------
   No employee session is created. The admin keeps their own sign-in, and viewAsCall runs one of
   VIEW_AS_READS_ as the chosen employee for that single server call. Everything else is refused here
   on the server, so nothing can be sent or changed in the employee's name. See docs/DEV_MODE.md. */
const DEV_MODE_PROP_ = 'DEV_MODE';
const VIEW_AS_SECONDS_ = 3600;
// Payslips (acePay…) are left out on purpose: payroll staff open them from the payroll page under their own rights.
const VIEW_AS_READS_ = ['getEmployeeAttendance', 'getMyWorkGrid', 'getMyOvertimeLogs', 'getOvertimeTeamOptions', 'getLeaveOptions', 'getHolidays',
  'getMyLeaveRequests', 'getMyAttendanceExceptions', 'getMyTimeCorrections', 'getQrAccess', 'getTikTokProfile',
  'aceWorkBootstrap', 'aceWorkListRequests', 'aceWorkGetRequest', 'aceWorkMyNotifications', 'aceLineBootstrap',
  'aceOpsBootstrap', 'aceOpsListEvents', 'aceOpsGetEvent', 'aceOpsMyItems'];
// Set only while viewAsCall runs; getAuthenticatedSession_ then answers with this employee.
var VIEW_AS_SESSION_ = null;

function devModeOn_() { return PropertiesService.getScriptProperties().getProperty(DEV_MODE_PROP_) === 'on'; }

function getDevMode(clientUser) {
  const admin = isAuthorizedUser_(clientUser, 'Admin');
  if (!admin) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  try {
    const on = devModeOn_();
    const people = on ? readActiveRoster_(getDatabase()).map(function(p) { return { employeeId: p.employeeId, stgeName: p.stgeName, team: p.team, role: p.role }; }) : [];
    return { success: true, on: on, canManage: admin.role === 'Super Admin', people: people };
  } catch (e) { return { success: false, message: 'โหลดข้อมูลไม่สำเร็จ: ' + e.toString() }; }
}

function setDevMode(clientUser, on, clientIp) {
  const admin = isAuthorizedUser_(clientUser, 'Super Admin');
  if (!admin) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  try {
    PropertiesService.getScriptProperties().setProperty(DEV_MODE_PROP_, on === true ? 'on' : 'off');
    logSystemAction_('Super Admin', admin.username, on === true ? 'DEV_MODE_ON' : 'DEV_MODE_OFF', clientIp, on === true ? 'เปิดโหมดนักพัฒนา' : 'ปิดโหมดนักพัฒนา');
    return { success: true, on: on === true };
  } catch (e) { return { success: false, message: 'บันทึกไม่สำเร็จ: ' + e.toString() }; }
}

// Opens the view of one employee and logs it. viewId is needed for every read and works only with this admin's session.
function startViewAs(clientUser, target, clientIp) {
  const admin = isAuthorizedUser_(clientUser, 'Admin');
  if (!admin) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  try {
    if (!devModeOn_()) return { success: false, message: 'โหมดนักพัฒนาปิดอยู่ ให้ Super Admin เปิดก่อน' };
    const t = target || {};
    const ss = getDatabase();
    const wanted = { employeeId: String(t.employeeId || '').trim(), stgeName: String(t.stgeName || '').trim(), team: String(t.team || '').trim() };
    const found = findEmployeeRow_(ss, wanted);
    if (!found) return { success: false, message: 'ไม่พบพนักงานคนนี้ หรือมีข้อมูลซ้ำในทะเบียน' };
    if (found.idx.empStatus >= 0 && String(found.row[found.idx.empStatus]).trim() === 'Resigned') return { success: false, message: 'พนักงานคนนี้พ้นสภาพการทำงานแล้ว' };
    const user = employeeUserData_(ss, found.row, found.idx);
    const viewId = Utilities.getUuid();
    CacheService.getScriptCache().put('VIEW_AS_' + viewId, JSON.stringify({ adminSessionId: admin.sessionId, session: {
      sessionId: '', userType: 'Employee', username: user.stgeName, name: user.name, stgeName: user.stgeName, employeeId: user.employeeId, team: user.team, role: user.role, issuedAt: Date.now()
    } }), VIEW_AS_SECONDS_);
    logSystemAction_(admin.role, admin.username, 'VIEW_AS_START', clientIp, 'เปิดดูหน้าของพนักงาน: ' + user.stgeName + ' / ' + user.team + (user.employeeId ? ' (' + user.employeeId + ')' : ''));
    return { success: true, viewId: viewId, user: user, reads: VIEW_AS_READS_ };
  } catch (e) { return { success: false, message: 'เปิดดูไม่สำเร็จ: ' + e.toString() }; }
}

// Both answer shapes used by the pages: { success, message } and the ACE modules' { ok, error }.
function viewAsRefusal_(code, message) {
  return { success: false, ok: false, viewAsEnded: code === 'VIEW_ENDED', message: message, error: { code: code, message: message } };
}

function viewAsCall(clientUser, viewId, method, args) {
  const admin = isAuthorizedUser_(clientUser, 'Admin');
  const stored = admin && devModeOn_() && /^[a-f0-9-]{36}$/i.test(String(viewId || '')) ? CacheService.getScriptCache().get('VIEW_AS_' + viewId) : null;
  const view = stored ? JSON.parse(stored) : null;
  if (!view || !view.adminSessionId || view.adminSessionId !== admin.sessionId) return viewAsRefusal_('VIEW_ENDED', 'การเปิดดูหน้านี้หมดเวลา หรือโหมดนักพัฒนาถูกปิดแล้ว');
  if (VIEW_AS_READS_.indexOf(method) < 0 || typeof globalThis[method] !== 'function') return viewAsRefusal_('VIEW_ONLY', 'กำลังดูหน้าของพนักงานแบบดูอย่างเดียว ส่งหรือแก้ข้อมูลไม่ได้');
  VIEW_AS_SESSION_ = view.session;
  try { return globalThis[method].apply(null, Array.isArray(args) ? args : []); } finally { VIEW_AS_SESSION_ = null; }
}

/**
 * 4. เข้าสู่ระบบแอดมิน
 */
function loginAdmin(username, password, clientIp) {
  try {
    if (String(username || '').length > 120 || !String(password || '') || String(password).length > 256) return { success: false, message: 'Username หรือ Password ไม่ถูกต้อง' };
    const loginAttempt = checkLoginAttempt_('ADMIN', username, clientIp);
    if (!loginAttempt.allowed) return { success: false, message: 'ลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอ 10 นาทีแล้วลองใหม่' };
    const ss = getDatabase();
    const sheet = ss.getSheetByName('Admin_Users');
    ensureColumnHeader(sheet, 'IDTIKTOK', 'acework');
    
    const data = sheet.getDataRange().getValues();

    for (let i = 1; i < data.length; i++) {
      const uName = String(data[i][0]).trim();
      const uPass = String(data[i][1] == null ? '' : data[i][1]);
      const name = String(data[i][2]).trim();
      const role = String(data[i][3]).trim();
      const idTikTok = data[i][5] ? String(data[i][5]).trim() : '';

      const passwordCheck = uName === String(username).trim() ? adminPasswordMatches_(uPass, password) : false;
      if (passwordCheck) {
        const adminData = { username: uName, name: name, role: role, idTikTok: idTikTok, userType: 'Admin' };
        CacheService.getScriptCache().remove(loginAttempt.key);
        logSystemAction_('Admin', uName, 'LOGIN_SUCCESS', clientIp, 'เข้าสู่ระบบแอดมินสำเร็จ (' + role + ')');
        return { success: true, user: createAuthSession_(adminData, clientIp) };
      }
    }

    recordLoginFailure_(loginAttempt);
    logSystemAction_('Admin', username, 'LOGIN_FAILED', clientIp, 'Username/Password แอดมินผิด');
    return { success: false, message: 'Username หรือ Password ไม่ถูกต้อง' };
  } catch (error) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + error.toString() };
  }
}

/**
 * 5. ดึงข้อมูลบันทึกเวลาพร้อมระบบกรองข้อมูลแบบยืดหยุ่น (Multi-Criteria Filter)
 */
function getAllAttendanceLogs(filterOptions, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Admin')) return [];
  return cachedResult_('allLogs', [filterOptions || null], () => getAllAttendanceLogsUncached_(filterOptions));
}

function getAllAttendanceLogsUncached_(filterOptions) {
  try {
    const ss = getDatabase();
    const data = readAttendanceRowsForPeriod_(ss, filterOptions && filterOptions.month);
    if (data.length <= 1) return [];

    const empTeamMap = getEmployeeTeamMap(ss);
    const logs = [];

    for (let i = 1; i < data.length; i++) {
      const dateStr = formatLogDate_(data[i][2]);
      const empName = String(data[i][1]).trim();
      // Attendance log team is the source of truth when names collide across teams.
      const loggedTeam = data[i].length > 10 ? String(data[i][10] || '').trim() : '';
      const empTeam = loggedTeam || empTeamMap[empName.toLowerCase()] || 'DEFAULT';
      const status = String(data[i][6]).trim();

      const logItem = {
        logId: data[i][0],
        name: empName,
        team: empTeam,
        date: dateStr,
        timeIn: formatDateOrTime(data[i][3]),
        timeOut: formatDateOrTime(data[i][4]),
        workHours: data[i][5],
        status: status,
        ipAddress: data[i][7],
        importedBy: data[i][8],
        importedAt: formatDateString(data[i][9])
      };

      let match = true;
      if (filterOptions) {
        if (filterOptions.searchName && !logItem.name.toLowerCase().includes(filterOptions.searchName.toLowerCase())) {
          match = false;
        }
        if (filterOptions.month && !dateStr.startsWith(filterOptions.month)) {
          match = false;
        }
        if (filterOptions.team && filterOptions.team !== 'ALL' && empTeam.toUpperCase() !== filterOptions.team.toUpperCase()) {
          match = false;
        }
        if (filterOptions.status && filterOptions.status !== 'ALL' && status !== filterOptions.status) {
          match = false;
        }
      }

      if (match) logs.push(logItem);
    }

    return logs.reverse();
  } catch (e) {
    return [];
  }
}

/**
 * 6. ดึงข้อมูลสรุปครอบคลุม 3 มิติ (รายเดือน / รายทีม / รายคน)
 */
function getComprehensiveSummaries(filterOptions, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Admin')) return { success: false, message: 'ไม่มีสิทธิ์เข้าถึงข้อมูล' };
  return cachedResult_('summaries', [filterOptions || null], () => getComprehensiveSummariesUncached_(filterOptions));
}

function getComprehensiveSummariesUncached_(filterOptions) {
  try {
    const ss = getDatabase();
    const logData = readAttendanceRowsForPeriod_(ss, filterOptions && filterOptions.month);
    const empTeamMap = getEmployeeTeamMap(ss);

    const monthlyMap = {};
    const teamMap = {};
    const individualMap = {};

    for (let i = 1; i < logData.length; i++) {
      const dateStr = formatLogDate_(logData[i][2]);
      if (!dateStr || dateStr === '-') continue;

      const dateParts = dateStr.split('-');
      if (dateParts.length < 2) continue;

      const yearMonth = dateParts[0] + '-' + dateParts[1];
      const empName = String(logData[i][1]).trim();
      // Use the team recorded on the log so identical names in different teams stay distinct.
      const loggedTeam = logData[i].length > 10 ? String(logData[i][10] || '').trim() : '';
      const empTeam = loggedTeam || empTeamMap[empName.toLowerCase()] || 'DEFAULT';
      const status = String(logData[i][6]).trim();
      const hours = parseFloat(logData[i][5]) || 0;

      // Filter Logic
      if (filterOptions) {
        if (filterOptions.month && yearMonth !== filterOptions.month) continue;
        if (filterOptions.team && filterOptions.team !== 'ALL' && empTeam.toUpperCase() !== filterOptions.team.toUpperCase()) continue;
        if (filterOptions.searchName && !empName.toLowerCase().includes(filterOptions.searchName.toLowerCase())) continue;
        if (filterOptions.status && filterOptions.status !== 'ALL' && status !== filterOptions.status) continue;
      }

      // 1. Monthly Summary Data
      const mKey = yearMonth + '_' + empName + '_' + empTeam;
      if (!monthlyMap[mKey]) {
        monthlyMap[mKey] = { yearMonth: yearMonth, name: empName, team: empTeam, totalDays: 0, normalDays: 0, lateDays: 0, totalHours: 0 };
      }
      monthlyMap[mKey].totalDays++;
      if (status === 'สาย') monthlyMap[mKey].lateDays++;
      else monthlyMap[mKey].normalDays++;
      monthlyMap[mKey].totalHours += hours;

      // 2. Team Summary Data
      if (!teamMap[empTeam]) {
        teamMap[empTeam] = { team: empTeam, membersSet: new Set(), totalDays: 0, normalDays: 0, lateDays: 0, totalHours: 0 };
      }
      teamMap[empTeam].membersSet.add(empName);
      teamMap[empTeam].totalDays++;
      if (status === 'สาย') teamMap[empTeam].lateDays++;
      else teamMap[empTeam].normalDays++;
      teamMap[empTeam].totalHours += hours;

      // 3. Individual Summary Data
      const individualKey = empName.toLowerCase() + '_' + empTeam.toLowerCase();
      if (!individualMap[individualKey]) {
        individualMap[individualKey] = { name: empName, team: empTeam, totalDays: 0, normalDays: 0, lateDays: 0, totalHours: 0 };
      }
      individualMap[individualKey].totalDays++;
      if (status === 'สาย') individualMap[individualKey].lateDays++;
      else individualMap[individualKey].normalDays++;
      individualMap[individualKey].totalHours += hours;
    }

    const monthlyList = Object.keys(monthlyMap).map(k => ({
      summaryId: 'SUM-' + k,
      yearMonth: monthlyMap[k].yearMonth,
      name: monthlyMap[k].name,
      team: monthlyMap[k].team,
      totalDays: monthlyMap[k].totalDays,
      normalDays: monthlyMap[k].normalDays,
      lateDays: monthlyMap[k].lateDays,
      totalHours: monthlyMap[k].totalHours.toFixed(1)
    }));

    const teamList = Object.keys(teamMap).map(t => {
      const item = teamMap[t];
      const onTimeRate = item.totalDays > 0 ? ((item.normalDays / item.totalDays) * 100).toFixed(1) : '0.0';
      return {
        team: item.team,
        totalMembers: item.membersSet.size,
        totalDays: item.totalDays,
        normalDays: item.normalDays,
        lateDays: item.lateDays,
        totalHours: item.totalHours.toFixed(1),
        onTimeRate: onTimeRate
      };
    });

    const individualList = Object.keys(individualMap).map(n => {
      const item = individualMap[n];
      const onTimeRate = item.totalDays > 0 ? ((item.normalDays / item.totalDays) * 100).toFixed(1) : '0.0';
      return {
        name: item.name,
        team: item.team,
        totalDays: item.totalDays,
        normalDays: item.normalDays,
        lateDays: item.lateDays,
        totalHours: item.totalHours.toFixed(1),
        onTimeRate: onTimeRate
      };
    });

    return {
      success: true,
      monthly: monthlyList,
      teams: teamList,
      individuals: individualList
    };
  } catch (e) {
    return { success: false, message: e.toString() };
  }
}

/**
 * 7. ดึงข้อมูลกราฟวิเคราะห์สถิตีย้อนหลัง
 */
function getHistoricalAnalyticsData(targetYear, targetTeam, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Admin')) return { success: false, message: 'ไม่มีสิทธิ์เข้าถึงข้อมูล' };
  return cachedResult_('analytics', [targetYear || '', targetTeam || 'ALL'], () => getHistoricalAnalyticsDataUncached_(targetYear, targetTeam));
}

function getHistoricalAnalyticsDataUncached_(targetYear, targetTeam) {
  try {
    const ss = getDatabase();
    const empTeamMap = getEmployeeTeamMap(ss);
    const logData = readAttendanceRowsForPeriod_(ss, String(targetYear || ''));

    const monthlyTrend = Array(12).fill(0).map(() => ({ normal: 0, late: 0, totalHours: 0 }));
    const teamStatsMap = {};
    const empLateCountMap = {};

    let totalLogs = 0;
    let totalNormal = 0;
    let totalLate = 0;
    let totalHoursSum = 0;

    for (let i = 1; i < logData.length; i++) {
      const dateStr = formatLogDate_(logData[i][2]);
      if (!dateStr || dateStr === '-') continue;

      const dateParts = dateStr.split('-');
      if (dateParts.length < 3) continue;

      const year = dateParts[0];
      const month = parseInt(dateParts[1], 10) - 1;
      const empName = String(logData[i][1]).trim();
      // Same rule as the reports: the team recorded on the log wins.
      const empTeam = String(logData[i][10] || '').trim() || empTeamMap[empName.toLowerCase()] || 'DEFAULT';
      const status = String(logData[i][6]).trim();
      const hours = parseFloat(logData[i][5]) || 0;

      if (targetYear && year !== String(targetYear)) continue;
      if (targetTeam && targetTeam !== 'ALL' && empTeam.toUpperCase() !== String(targetTeam).toUpperCase()) continue;

      totalLogs++;
      totalHoursSum += hours;

      if (status === 'สาย') {
        totalLate++;
        monthlyTrend[month].late++;
        empLateCountMap[empName] = (empLateCountMap[empName] || 0) + 1;
      } else {
        totalNormal++;
        monthlyTrend[month].normal++;
      }
      monthlyTrend[month].totalHours += hours;

      if (!teamStatsMap[empTeam]) {
        teamStatsMap[empTeam] = { normal: 0, late: 0, totalHours: 0 };
      }
      if (status === 'สาย') teamStatsMap[empTeam].late++;
      else teamStatsMap[empTeam].normal++;
      teamStatsMap[empTeam].totalHours += hours;
    }

    const topLateEmployees = Object.keys(empLateCountMap)
      .map(name => ({ name: name, lateCount: empLateCountMap[name] }))
      .sort((a, b) => b.lateCount - a.lateCount)
      .slice(0, 5);

    const onTimeRate = totalLogs > 0 ? ((totalNormal / totalLogs) * 100).toFixed(1) : 0;
    const avgWorkHours = totalLogs > 0 ? (totalHoursSum / totalLogs).toFixed(1) : 0;

    return {
      success: true,
      kpi: {
        totalLogs: totalLogs,
        onTimeRate: onTimeRate,
        totalLate: totalLate,
        avgWorkHours: avgWorkHours
      },
      monthlyTrend: monthlyTrend,
      teamStats: teamStatsMap,
      topLateEmployees: topLateEmployees
    };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาดในการโหลดวิเคราะห์ข้อมูล: ' + e.toString() };
  }
}

/* ===== TikTok profiles =====
   Public profile details for the TikTok ID in the roster, read from the profile page. The last good
   answer is kept in TikTok_Profiles, so the card still has data when TikTok refuses a request.
   See docs/TIKTOK_PROFILE.md. */
const TIKTOK_SHEET_ = 'TikTok_Profiles';
const TIKTOK_HEADERS_ = ['TIKTOK ID', 'UPDATED AT', 'PROFILE JSON'];
const TIKTOK_FRESH_MS_ = 6 * 3600 * 1000;
const TIKTOK_REFRESH_MIN_MS_ = 60 * 1000;
const TIKTOK_RETRY_SECONDS_ = 1800; // wait after a failed read, so page loads do not keep asking

// Accepts name, @name or a profile link. '' when it is not a TikTok ID.
function tiktokHandle_(value) {
  const text = String(value == null ? '' : value).trim();
  const link = text.match(/tiktok\.com\/@([A-Za-z0-9._]+)/i);
  const handle = (link ? link[1] : text.replace(/^@/, '')).toLowerCase();
  return /^[a-z0-9._]{1,64}$/.test(handle) ? handle : '';
}

function tiktokCount_(value) {
  const n = value == null || value === '' ? NaN : Number(value);
  return isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function tiktokProfile_(handle, user, stats) {
  const picture = String(user.avatarLarger || user.avatarMedium || user.avatarThumb || '');
  return {
    handle: handle,
    nickname: String(user.nickname || '').slice(0, 120),
    bio: String(user.signature || '').slice(0, 500),
    verified: user.verified === true,
    avatar: /^https:\/\/[a-z0-9.-]+\.(tiktokcdn|tiktokcdn-us|tiktokcdn-eu|ttwstatic)\.com\//i.test(picture) ? picture : '',
    followers: tiktokCount_(stats.followerCount),
    following: tiktokCount_(stats.followingCount),
    likes: tiktokCount_(stats.heartCount != null ? stats.heartCount : stats.heart),
    videos: tiktokCount_(stats.videoCount)
  };
}

function tiktokGet_(url) {
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9' } });
  return res.getResponseCode() === 200 ? res.getContentText() : '';
}

// { profile }, { notFound: true } or {} when the page has no usable data (blocked, or its format changed).
function parseTikTokPage_(html, handle) {
  const tag = String(html).match(/<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (!tag) return {};
  let detail;
  try { detail = (JSON.parse(tag[1]).__DEFAULT_SCOPE__ || {})['webapp.user-detail']; } catch (e) { return {}; }
  if (!detail) return {};
  const info = detail.userInfo || {};
  if (info.user && String(info.user.uniqueId || '').toLowerCase() === handle) return { profile: tiktokProfile_(handle, info.user, info.statsV2 || info.stats || {}) };
  return [10202, 10221].indexOf(Number(detail.statusCode)) >= 0 ? { notFound: true } : {};
}

function fetchTikTokProfile_(handle) {
  try {
    const page = parseTikTokPage_(tiktokGet_('https:\/\/www.tiktok.com/@' + encodeURIComponent(handle)), handle);
    if (page.profile || page.notFound) return page;
  } catch (e) { console.warn('TikTok page: ' + e); }
  // The live-room answer carries the name, bio and followers, but no likes or video count.
  try {
    const data = JSON.parse(tiktokGet_('https:\/\/www.tiktok.com/api-live/user/room?aid=1988&sourceType=54&uniqueId=' + encodeURIComponent(handle)) || '{}').data || {};
    if (data.user && String(data.user.uniqueId || '').toLowerCase() === handle) return { profile: tiktokProfile_(handle, data.user, data.stats || {}) };
  } catch (e) { console.warn('TikTok live room: ' + e); }
  return {};
}

function readStoredTikTok_(sheet, handle) {
  const last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return null;
  const rows = sheet.getRange(2, 1, last - 1, TIKTOK_HEADERS_.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    let item = null;
    try { item = JSON.parse(rows[i][2]); } catch (e) { continue; }
    if (item && item.profile && item.profile.handle === handle) return { row: i + 2, at: Number(item.at) || 0, profile: item.profile };
  }
  return null;
}

function storeTikTok_(profile, at) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const sheet = ensureSheetWithHeaders_(getDatabase(), TIKTOK_SHEET_, TIKTOK_HEADERS_);
    const old = readStoredTikTok_(sheet, profile.handle);
    const range = sheet.getRange(old ? old.row : sheet.getLastRow() + 1, 1, 1, TIKTOK_HEADERS_.length);
    range.setNumberFormat('@');
    range.setValues([[profile.handle, nowText_(), JSON.stringify({ at: at, profile: profile })]]);
  } finally { lock.releaseLock(); }
}

// An employee always gets their own profile; an admin names the TikTok ID and may ask for a new read.
// refresh 'saved' answers at once with what is stored and never waits for TikTok; stale: true means that a
// second call without it would read the page again.
function getTikTokProfile(clientUser, tiktokId, refresh) {
  const session = getAuthenticatedSession_(clientUser);
  if (!session) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  try {
    const ss = getDatabase();
    const isAdmin = session.userType === 'Admin';
    if (!isAdmin) {
      const me = qrPersonForSession_(session);
      const found = me && findEmployeeRow_(ss, me);
      tiktokId = found && found.idx.idTikTok >= 0 ? found.row[found.idx.idTikTok] : '';
    }
    if (!String(tiktokId == null ? '' : tiktokId).trim()) return { success: true, status: 'none', profile: null };
    const handle = tiktokHandle_(tiktokId);
    if (!handle) return { success: true, status: 'notFound', profile: null };

    const stored = readStoredTikTok_(ss.getSheetByName(TIKTOK_SHEET_), handle);
    const answer = function(status) { return { success: true, status: status, profile: stored ? stored.profile : null, updatedAt: stored ? Utilities.formatDate(new Date(stored.at), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') : '' }; };
    const age = stored ? Date.now() - stored.at : Infinity;
    const force = isAdmin && refresh === true;
    if (age < (force ? TIKTOK_REFRESH_MIN_MS_ : TIKTOK_FRESH_MS_)) return answer('ok');
    if (refresh === 'saved' && !VIEW_AS_SESSION_) return Object.assign(answer(stored ? 'ok' : 'unavailable'), { stale: true });
    // Developer mode only looks: nothing is fetched or saved while an admin views an employee's page.
    if (VIEW_AS_SESSION_) return answer(stored ? 'ok' : 'unavailable');

    const cache = CacheService.getScriptCache();
    const missKey = 'TIKTOK_MISS_' + handle;
    const missed = force ? null : cache.get(missKey);
    if (missed) return answer(missed);
    const fetched = fetchTikTokProfile_(handle);
    if (!fetched.profile) {
      const status = fetched.notFound ? 'notFound' : 'unavailable';
      cache.put(missKey, status, TIKTOK_RETRY_SECONDS_);
      return answer(status);
    }
    const at = Date.now();
    cache.remove(missKey);
    storeTikTok_(fetched.profile, at);
    return { success: true, status: 'ok', profile: fetched.profile, updatedAt: Utilities.formatDate(new Date(at), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') };
  } catch (e) { return { success: false, message: 'โหลดข้อมูล TikTok ไม่สำเร็จ: ' + e.toString() }; }
}

// Totals and the last 10 scans of every name + team, from one read of Attendance_Logs. The first profile
// builds it and the next ones take it from the cache until the data changes.
function profileAttendanceIndex_(ss) {
  return cachedResult_('profileIndex', [], function() {
    const people = {};
    readAttendanceRows_(ss).forEach(function(row, i) {
      if (i === 0) return;
      const key = JSON.stringify([String(row[1]).trim(), String(row[10] == null ? '' : row[10]).trim().toLowerCase()]);
      const p = people[key] || (people[key] = { days: 0, late: 0, hours: 0, recent: [] });
      p.days++;
      if (row[6] === 'สาย') p.late++;
      p.hours += parseFloat(row[5]) || 0;
      p.recent.push(i);
      if (p.recent.length > 10) p.recent.shift();
    });
    const rows = readAttendanceRows_(ss);
    Object.keys(people).forEach(function(key) {
      people[key].recent = people[key].recent.map(i => [i, formatLogDate_(rows[i][2]), formatDateOrTime(rows[i][3]), formatDateOrTime(rows[i][4]), rows[i][5], rows[i][6]]);
    });
    return people;
  });
}

// Same rows as getEmployeeAttendance for an admin: the full name or the stage name, in this team or with no team.
function profileAttendance_(ss, member) {
  const index = profileAttendanceIndex_(ss);
  const team = String(member.team || '').trim().toLowerCase();
  const names = [String(member.fullName).trim(), String(member.stgeName).trim()];
  let days = 0, late = 0, hours = 0, recent = [];
  Object.keys(index).forEach(function(key) {
    const who = JSON.parse(key);
    if (names.indexOf(who[0]) < 0 || (team && who[1] && who[1] !== team)) return;
    days += index[key].days; late += index[key].late; hours += index[key].hours;
    recent = recent.concat(index[key].recent);
  });
  recent.sort((a, b) => b[0] - a[0]);
  return {
    stats: { totalDays: days, normalDays: days - late, lateDays: late, totalHours: hours.toFixed(1) },
    recentLogs: recent.slice(0, 10).map(r => ({ date: r[1], timeIn: r[2], timeOut: r[3], workHours: r[4], status: r[5] }))
  };
}

/**
 * 8. ดึงข้อมูลโปรไฟล์พนักงานแบบรายละเอียด
 */
function getMemberProfileDetails(stgeName, currentUser, team, employeeId) {
  try {
    if (!isAuthorizedUser_(currentUser, 'HR')) return { success: false, message: 'ไม่มีสิทธิ์เข้าถึงข้อมูล' };
    const ss = getDatabase();
    const empSheet = ss.getSheetByName('vj mc all');
    let empData = empSheet.getDataRange().getValues();
    let headers = empData[0].map(h => String(h).trim().toUpperCase());
    if (headers.indexOf('EMPLOYMENT_STATUS') < 0 || headers.indexOf('ROLE') < 0) {
      ensureColumnHeader(empSheet, 'EMPLOYMENT_STATUS', 'Active');
      ensureColumnHeader(empSheet, 'ROLE', 'Employee');
      empData = empSheet.getDataRange().getValues();
      headers = empData[0].map(h => String(h).trim().toUpperCase());
    }

    const idx = {
      name: headers.indexOf('NAME'),
      stge: headers.indexOf('STGE NAME') !== -1 ? headers.indexOf('STGE NAME') : headers.indexOf('NAME'),
      team: headers.indexOf('TEAM'),
      role: headers.indexOf('ROLE'),
      workStart: headers.indexOf('WORK START'),
      password: headers.indexOf('PASSWORD'),
      tiktok: headers.indexOf('IDTIKTOK'),
      status: headers.indexOf('STATUS'),
      empStatus: headers.indexOf('EMPLOYMENT_STATUS'),
      employeeId: headers.indexOf('EMPLOYEE ID')
    };

    let member = null;
    const profileMatches = findRosterMemberRows_(empData, { stgeName: stgeName, team: team, employeeId: employeeId });
    if (profileMatches.length > 1) return { success: false, message: 'พบพนักงานชื่อนี้หลายทีม กรุณาเปิดโปรไฟล์จากหน้ารายชื่อพนักงาน' };
    for (let i = 1; i < empData.length; i++) {
      const curStge = String(empData[i][idx.stge] || empData[i][idx.name]).trim();
      if (profileMatches[0] === i + 1) {
        const teamName = empData[i][idx.team] ? String(empData[i][idx.team]).trim() : 'DEFAULT';
        const shiftConfig = getTeamShiftConfig_(ss, teamName);

        member = {
          employeeId: idx.employeeId !== -1 ? String(empData[i][idx.employeeId] || '').trim() : '',
          startDate: employeeStartDate_(empData[i], idx),
          fullName: empData[i][idx.name] || curStge,
          stgeName: curStge,
          team: teamName,
          role: idx.role !== -1 && empData[i][idx.role] ? String(empData[i][idx.role]).trim() : 'Employee',
          workStart: shiftConfig.workStart || formatDateOrTime(empData[i][idx.workStart]) || '08:30:00',
          workEnd: shiftConfig.workEnd || '17:30:00',
          lateThreshold: shiftConfig.lateThreshold || '08:45:00',
          idTikTok: empData[i][idx.tiktok] || '',
          status: idx.status !== -1 && empData[i][idx.status] ? empData[i][idx.status] : 'Active',
          employmentStatus: idx.empStatus !== -1 && empData[i][idx.empStatus] ? empData[i][idx.empStatus] : 'Active'
        };
        break;
      }
    }

    if (!member) return { success: false, message: 'ไม่พบข้อมูลพนักงาน' };

    const attendance = profileAttendance_(ss, member);
    return { success: true, member: member, stats: attendance.stats, recentLogs: attendance.recentLogs };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() };
  }
}

/**
 * 9. ปรับเปลี่ยนสถานะการทำงาน (Active / Resigned)
 */
function toggleEmploymentStatus(stgeName, newEmpStatus, currentUser, clientIp, team, employeeId) {
  try {
    const authUser = isAuthorizedUser_(currentUser, 'HR');
    if (!authUser) return { success: false, message: 'คุณไม่มีสิทธิ์ดำเนินการนี้' };
    if (newEmpStatus !== 'Active' && newEmpStatus !== 'Resigned') return { success: false, message: 'สถานะการทำงานไม่ถูกต้อง' };
    if (!String(stgeName || '').trim() || String(stgeName).length > 150) return { success: false, message: 'ชื่อพนักงานไม่ถูกต้อง' };
    const identity = { stgeName: stgeName, team: team, employeeId: employeeId };
    const result = applyRosterMemberChange_(identity, { employmentStatus: newEmpStatus });
    if (!result.success) return result;
    if (newEmpStatus !== 'Active') revokeUserSessions_('Employee', stgeName);
    const actionText = newEmpStatus === 'Active' ? 'เปิดสิทธิ์เข้าใช้งาน (ทำงานอยู่)' : 'ระงับการเข้าใช้งาน (พ้นสภาพการทำงาน)';
    logSystemAction_('Admin', authUser.name, 'TOGGLE_EMPLOYMENT_STATUS', clientIp, actionText + ': ' + stgeName + (team ? ' / ' + team : ''));
    return {
      success: true,
      message: 'ปรับสถานะการทำงานของ ' + stgeName + ' เป็น ' + (newEmpStatus === 'Active' ? 'ทำงานอยู่ (Active)' : 'พ้นสภาพ (Resigned)') + ' เรียบร้อยแล้ว'
    };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() };
  }
}

/**
 * 9.1 ปรับเปลี่ยนสถานะบัญชี (Active / Locked)
 */
function toggleAccountLockStatus(stgeName, newStatus, currentUser, clientIp, team, employeeId) {
  try {
    const authUser = isAuthorizedUser_(currentUser, 'HR');
    if (!authUser) return { success: false, message: 'คุณไม่มีสิทธิ์ดำเนินการนี้' };
    if (newStatus !== 'Active' && newStatus !== 'Locked') return { success: false, message: 'สถานะบัญชีไม่ถูกต้อง' };
    if (!String(stgeName || '').trim() || String(stgeName).length > 150) return { success: false, message: 'ชื่อพนักงานไม่ถูกต้อง' };
    const identity = { stgeName: stgeName, team: team, employeeId: employeeId };
    const result = applyRosterMemberChange_(identity, { status: newStatus });
    if (!result.success) return result;
    if (newStatus === 'Locked') revokeUserSessions_('Employee', stgeName);
    const actionText = newStatus === 'Locked' ? 'ล็อกบัญชีผู้ใช้งาน' : 'ปลดล็อกบัญชีผู้ใช้งาน';
    logSystemAction_('Admin', authUser.name, 'TOGGLE_ACCOUNT_LOCK', clientIp, actionText + ': ' + stgeName + (team ? ' / ' + team : ''));
    return {
      success: true,
      message: 'ปรับสถานะบัญชีของ ' + stgeName + ' เป็น ' + (newStatus === 'Locked' ? 'ถูกล็อค (Locked)' : 'ปกติ (Active)') + ' เรียบร้อยแล้ว'
    };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() };
  }
}

/**
 * 10. ดึงข้อมูลพนักงานทั้งหมดพร้อมตำแหน่ง (Role)
 */
/**
 * ดึงข้อมูลพนักงานอ่านจาก คอลัมน์ A-I, L, M
 */
function getAllMembersWithTeams(currentUser, skipSync) {
  try {
    if (!isAuthorizedUser_(currentUser, 'HR')) return { success: false, members: [], message: 'ไม่มีสิทธิ์ดูข้อมูลพนักงาน กรุณาเข้าสู่ระบบใหม่ด้วยบัญชีผู้ดูแล' };
    const syncResult = skipSync ? { success: true, message: '' } : syncRosterIfStale_();
    const ss = getDatabase();
    const sheet = ss.getSheetByName('vj mc all');
    if (!sheet) return { success: false, members: [], message: 'ไม่พบชีต vj mc all ในฐานข้อมูล และซิงค์ไฟล์ต้นฉบับไม่สำเร็จ: ' + (syncResult.message || 'ไม่ทราบสาเหตุ') };

    ensureEmployeeIds_(sheet);
    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) {
      return { success: true, members: [], syncSuccess: !!syncResult.success, message: syncResult.success ? 'ซิงค์สำเร็จแต่ไม่พบแถวพนักงานในชีตต้นฉบับ' : (syncResult.message || 'ไม่พบข้อมูลพนักงาน') };
    }

    const headers = data[0].map(h => String(h).trim().toUpperCase());
    const employeeIdIdx = headers.indexOf('EMPLOYEE ID');
    const nameIdx = headers.indexOf('NAME') !== -1 ? headers.indexOf('NAME') : 0;
    const stgeIdx = headers.indexOf('STGE NAME') !== -1 ? headers.indexOf('STGE NAME') : 1;
    const teamIdx = headers.indexOf('TEAM') !== -1 ? headers.indexOf('TEAM') : 2;
    const roleIdx = headers.indexOf('ROLE') !== -1 ? headers.indexOf('ROLE') : 3;
    const startIdx = headers.indexOf('WORK START') !== -1 ? headers.indexOf('WORK START') : 4;
    const workTimeIdx = headers.indexOf('WORK TIME') !== -1 ? headers.indexOf('WORK TIME') : 5;
    const passIdx = headers.indexOf('PASSWORD') !== -1 ? headers.indexOf('PASSWORD') : 6;
    const tiktokIdx = headers.indexOf('IDTIKTOK') !== -1 ? headers.indexOf('IDTIKTOK') : 7;
    const shiftIdx = headers.indexOf('SHIFT') !== -1 ? headers.indexOf('SHIFT') : 8;
    const statusIdx = headers.indexOf('STATUS') !== -1 ? headers.indexOf('STATUS') : 11; // Column L
    const empStatusIdx = headers.indexOf('EMPLOYMENT_STATUS') !== -1 ? headers.indexOf('EMPLOYMENT_STATUS') : 12; // Column M

    const members = [];
    const scheduleMap = getEmployeeScheduleMap_(ss);
    for (let i = 1; i < data.length; i++) {
      const stge = data[i][stgeIdx] || data[i][nameIdx];
      if (!stge) continue;

      members.push({
        fullName: data[i][nameIdx] || stge,
        stgeName: stge,
        employeeId: employeeIdIdx >= 0 ? String(data[i][employeeIdIdx] || '') : '',
        team: data[i][teamIdx] || 'DEFAULT',
        role: roleIdx !== -1 && data[i][roleIdx] ? String(data[i][roleIdx]).trim() : 'Employee',
        workStart: startIdx !== -1 && data[i][startIdx] ? formatDateString(data[i][startIdx]) : '',
        workTime: workTimeIdx !== -1 && data[i][workTimeIdx] ? String(data[i][workTimeIdx]) : '',
        idTikTok: tiktokIdx !== -1 ? String(data[i][tiktokIdx] || '') : '',
        shift: shiftIdx !== -1 ? String(data[i][shiftIdx] || '') : '',
        status: statusIdx !== -1 && data[i][statusIdx] ? String(data[i][statusIdx]).trim() : 'Active',
        employmentStatus: empStatusIdx !== -1 && data[i][empStatusIdx] ? String(data[i][empStatusIdx]).trim() : 'Active',
        workDays: employeeIdIdx >= 0 ? (scheduleMap[String(data[i][employeeIdIdx] || '').trim().toUpperCase()] || '') : ''
      });
    }
    return { success: true, members: members, rosterMode: rosterMode_(), syncSuccess: !!syncResult.success, message: syncResult.success ? '' : 'แสดงข้อมูลเดิมจากฐานข้อมูล แต่ซิงค์ไฟล์ต้นฉบับไม่สำเร็จ: ' + (syncResult.message || 'ไม่ทราบสาเหตุ') };
  } catch (e) {
    return { success: false, members: [], message: 'โหลดรายชื่อพนักงานไม่สำเร็จ: ' + (e && e.message ? e.message : String(e)) };
  }
}

/**
 * บันทึกหรืออัปเดตข้อมูลพนักงาน โดยหาคอลัมน์จากหัวตาราง (NAME, STGE NAME, TEAM, ROLE,
 * WORK START, WORK TIME, PASSWORD, IDTIKTOK, SHIFT, STATUS, EMPLOYMENT_STATUS, EMPLOYEE ID)
 * เขียนลงไฟล์ต้นฉบับก่อน แล้วจึงเขียนลงฐานข้อมูล
 */
function addNewMemberToTeam(memberObj, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  if (!memberObj || typeof memberObj !== 'object') return { success: false, message: 'ข้อมูลพนักงานไม่ถูกต้อง' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ss.getSheetByName('vj mc all');
    if (!sheet) return { success: false, message: 'ไม่พบชีตข้อมูลพนักงาน (vj mc all)' };

    const stgeName = String(memberObj.stgeName || '').trim();
    if (!stgeName) return { success: false, message: 'กรุณาระบุ Stage Name (คอลัมน์ B)' };
    if (stgeName.length > 150) return { success: false, message: 'Stage Name ยาวเกิน 150 ตัวอักษร' };
    if (memberObj.password && !isValidPasswordLength_(memberObj.password)) return { success: false, message: 'รหัสผ่านต้องมีความยาว 5–8 ตัวอักษร' };
    if (memberObj.status && ['Active', 'Normal', 'Locked'].indexOf(memberObj.status) < 0) return { success: false, message: 'สถานะบัญชีไม่ถูกต้อง' };
    if (memberObj.employmentStatus && memberObj.employmentStatus !== 'Active' && memberObj.employmentStatus !== 'Resigned') return { success: false, message: 'สถานะการทำงานไม่ถูกต้อง' };

    // คำนวณจำนวนวันทำงาน Auto หากมีการส่ง WORK START มา แต่ไม่มี WORK TIME
    if (memberObj.workStart && (!memberObj.workTime || String(memberObj.workTime).trim() === '')) {
      const startDate = new Date(memberObj.workStart);
      if (!isNaN(startDate.getTime())) {
        const today = new Date();
        startDate.setHours(0, 0, 0, 0);
        today.setHours(0, 0, 0, 0);
        const diffDays = Math.floor((today - startDate) / (1000 * 60 * 60 * 24));
        memberObj.workTime = (diffDays >= 0 ? (diffDays + 1) : 0) + ' วัน';
      }
    }

    // ensureEmployeeIds_ is not called here: it takes and releases the script lock,
    // which would release the lock this function holds.
    const rows = sheet.getDataRange().getValues();
    if (!rows.length) return { success: false, message: 'ชีตข้อมูลพนักงานว่างเปล่า' };
    const idx = rosterFieldIndexes_(rows[0]);
    // Editing: the form sends the member's original Employee ID / team so a renamed team
    // or a Stage Name shared with another team never updates the wrong person.
    const identity = memberObj.originalEmployeeId || memberObj.originalTeam != null
      ? { employeeId: memberObj.originalEmployeeId, stgeName: stgeName, team: memberObj.originalTeam }
      : { stgeName: stgeName, team: memberObj.team || '' };
    const matches = findRosterMemberRows_(rows, identity);
    if (matches.length > 1) return { success: false, message: 'พบพนักงานชื่อนี้มากกว่า 1 คนในทีมเดียวกัน กรุณาแก้ไขในไฟล์ต้นฉบับ' };
    if (!matches.length && memberObj.originalEmployeeId) return { success: false, message: 'ไม่พบพนักงานที่กำลังแก้ไข กรุณาโหลดรายชื่อใหม่' };
    const isNew = !matches.length;
    if (!isNew && memberObj.mustBeNew) return { success: false, message: 'มีพนักงานชื่อ ' + stgeName + ' ในทีมนี้แล้ว กรุณาใช้ Stage Name อื่น' };
    // An employee's login also opens their payslips, so HR gets a code only for a new employee.
    if (!isNew && authUser.role === HR_ROLE_ && memberObj.password) return { success: false, message: 'บัญชี HR เปลี่ยนรหัสเข้าระบบของพนักงานเดิมไม่ได้ กรุณาแจ้งแอดมิน' };
    // Login codes in use by everyone except the member being saved.
    const usedPasswords = new Set();
    if (idx.password >= 0) rows.forEach(function(row, index) {
      if (index > 0 && (isNew || index !== matches[0] - 1)) { const value = String(row[idx.password] == null ? '' : row[idx.password]).trim(); if (value) usedPasswords.add(value); }
    });
    // New member without a password: generate a unique 5-digit login code automatically.
    // A code generated in the form (autoPassword) is regenerated if someone took it meanwhile.
    let generatedPassword = '';
    const typedPassword = String(memberObj.password || '').trim();
    if ((isNew && !typedPassword) || (memberObj.autoPassword && usedPasswords.has(typedPassword))) { generatedPassword = generateMemberPassword_(usedPasswords); memberObj.password = generatedPassword; }
    else if (memberObj.autoPassword && typedPassword) generatedPassword = typedPassword;
    const currentPassword = !isNew && idx.password >= 0 ? String(rows[matches[0] - 1][idx.password] == null ? '' : rows[matches[0] - 1][idx.password]).trim() : '';
    if (memberObj.password && String(memberObj.password).trim() !== currentPassword && usedPasswords.has(String(memberObj.password).trim())) return { success: false, message: 'รหัสผ่านนี้ซ้ำกับพนักงานคนอื่น กรุณาใช้รหัสอื่นหรือกดสร้างรหัส 5 หลัก' };
    if (isNew && !isValidPasswordLength_(memberObj.password)) return { success: false, message: 'พนักงานใหม่ต้องกำหนดรหัสผ่าน 5–8 ตัวอักษร' };
    const oldRow = isNew ? [] : rows[matches[0] - 1];
    const oldValue = key => (idx[key] >= 0 && oldRow[idx[key]] != null ? String(oldRow[idx[key]]).trim() : '');

    const oldEmployeeId = oldValue('employeeId');
    const employeeRole = String(memberObj.role || oldValue('role') || 'Employee');
    let employeeId = String(memberObj.employeeId || '').trim() || oldEmployeeId;
    if (!employeeId || (employeeId === oldEmployeeId && !isValidEmployeeId_(employeeId, employeeRole))) {
      employeeId = nextEmployeeId_(rows, employeeRole);
    } else if (!isValidEmployeeId_(employeeId, employeeRole)) {
      return { success: false, message: 'รหัสพนักงานต้องอยู่ในรูปแบบ ' + employeeIdPrefix_(employeeRole) + '-ตัวเลข เช่น ' + employeeIdPrefix_(employeeRole) + '-0001' };
    }
    const duplicateEmployeeId = idx.employeeId >= 0 && rows.some(function(row, index) {
      return index > 0 && index !== matches[0] - 1 && String(row[idx.employeeId] || '').trim().toLowerCase() === employeeId.toLowerCase();
    });
    if (duplicateEmployeeId) return { success: false, message: 'รหัสพนักงานนี้ถูกใช้แล้ว กรุณาระบุรหัสอื่น' };

    // บันทึกเฉพาะช่องที่มีข้อมูลส่งมาเท่านั้น (หากไม่มีค่าให้ข้าม)
    const changes = { employeeId: employeeId };
    ['fullName', 'stgeName', 'team', 'role', 'workStart', 'workTime', 'password', 'idTikTok', 'shift', 'status', 'employmentStatus'].forEach(function(key) {
      const value = memberObj[key];
      if (value !== null && value !== undefined && String(value).trim() !== '') changes[key] = String(value).trim();
    });
    if (isNew) {
      if (!changes.fullName) changes.fullName = stgeName;
      if (!changes.role) changes.role = 'Employee';
      if (!changes.team) changes.team = 'DEFAULT';
      if (!changes.status) changes.status = 'Active';
      if (!changes.employmentStatus) changes.employmentStatus = 'Active';
    }
    const result = applyRosterMemberChange_(isNew ? { stgeName: stgeName, team: changes.team } : { employeeId: oldEmployeeId, stgeName: stgeName, team: oldValue('team') }, changes, { allowCreate: isNew });
    if (!result.success) return result;
    // Personal work days (empty = use the team's work days).
    if (memberObj.workDays !== undefined) saveEmployeeWorkDays_(ss, employeeId, stgeName, changes.team || oldValue('team'), memberObj.workDays, authUser.name || authUser.username);
    if (!isNew && oldEmployeeId && oldEmployeeId !== employeeId) { try { renameEmployeeProfileId_(ss, oldEmployeeId, employeeId); } catch (e) {} }

    // A new password, a lock or a resignation must end the member's current sessions.
    const revoked = !isNew && (changes.password || changes.status === 'Locked' || changes.employmentStatus === 'Resigned');
    if (revoked) revokeUserSessions_('Employee', oldValue('stgeName') || stgeName);

    // บันทึก Log การทำงาน (ใช้ชื่อจาก session ที่ตรวจสอบแล้ว ไม่ใช้ค่าจากเบราว์เซอร์)
    logSystemAction_('Admin', authUser.name || authUser.username, isNew ? 'ADD_MEMBER' : 'UPDATE_MEMBER', clientIp,
      (isNew ? 'เพิ่มพนักงาน: ' : 'บันทึกข้อมูลพนักงาน: ') + stgeName + ' (' + employeeId + ')' + (generatedPassword ? ' | สร้างรหัสเข้าระบบอัตโนมัติ' : changes.password ? ' | เปลี่ยนรหัสผ่าน' : '') + (revoked ? ' | ออกจากระบบทุกอุปกรณ์' : ''));

    return {
      success: true,
      message: 'บันทึกข้อมูลพนักงาน ' + stgeName + ' เรียบร้อยแล้ว (' + employeeId + ')' + (isNew || generatedPassword ? ' | รหัสเข้าระบบ: ' + changes.password : ''),
      employeeId: employeeId,
      password: isNew || generatedPassword ? changes.password : ''
    };
  } catch (err) {
    return { success: false, message: 'เกิดข้อผิดพลาดฝั่งเซิร์ฟเวอร์: ' + err.toString() };
  } finally {
    lock.releaseLock();
  }
}
/**
 * 11. ดึงประวัติการลงเวลาพนักงาน (รองรับการกรองตามงวดเดือน targetMonth: YYYY-MM)
 */
function getEmployeeAttendance(empName, stgeName, targetMonth, currentUser, team) {
  try {
    const sessionUser = getAuthenticatedSession_(currentUser);
    if (!sessionUser) return [];
    const isAdmin = sessionUser.userType === 'Admin' && (sessionUser.role === 'Admin' || sessionUser.role === 'Super Admin');
    if (!isAdmin && (sessionUser.userType !== 'Employee' || String(sessionUser.stgeName).toLowerCase() !== String(stgeName).toLowerCase())) return [];
    if (!isAdmin) {
      // Employees may only read their own records: never trust the client-supplied full name.
      stgeName = sessionUser.stgeName;
      empName = sessionUser.name || sessionUser.stgeName;
      team = sessionUser.team;
    }
    return cachedResult_('empLogs', [String(empName || ''), String(stgeName || ''), targetMonth || '', String(team || '')], () => getEmployeeAttendanceUncached_(empName, stgeName, targetMonth, team));
  } catch (e) {
    return [];
  }
}

function getEmployeeAttendanceUncached_(empName, stgeName, targetMonth, team) {
  try {
    const teamFilter = String(team || '').trim().toLowerCase();
    const data = readAttendanceRowsForPeriod_(getDatabase(), targetMonth && targetMonth !== 'ALL' ? targetMonth : '');
    if (data.length <= 1) return [];

    const logs = [];
    for (let i = 1; i < data.length; i++) {
      const recName = String(data[i][1]).trim();
      const recDate = formatLogDate_(data[i][2]);

      // Logs record the team (Dept); skip same-named people from other teams.
      const recTeam = String(data[i][10] == null ? '' : data[i][10]).trim().toLowerCase();
      if (teamFilter && recTeam && recTeam !== teamFilter) continue;
      if (recName === String(empName).trim() || recName === String(stgeName).trim()) {
        
        // กรองตามงวดเดือน (หากมีการระบุ targetMonth)
        if (targetMonth && targetMonth !== 'ALL' && !recDate.startsWith(targetMonth)) {
          continue;
        }

        logs.push({
          logId: data[i][0],
          name: data[i][1],
          date: recDate,
          timeIn: formatDateOrTime(data[i][3]),
          timeOut: formatDateOrTime(data[i][4]),
          workHours: data[i][5],
          status: data[i][6],
          ip: data[i][7],
          importedBy: data[i][8],
          importedAt: formatDateString(data[i][9])
        });
      }
    }
    return logs.reverse();
  } catch (e) {
    return [];
  }
}

function ensureOvertimeSheet_(spreadsheetObj) {
  const ss = spreadsheetObj || getDatabase();
  let sheet = ss.getSheetByName('Overtime_Logs');
  if (!sheet) sheet = ss.insertSheet('Overtime_Logs');
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['OTID', 'Date', 'Name', 'Team', 'StartTime', 'EndTime', 'BreakMinutes', 'Hours', 'Reason', 'Status', 'RecordedBy', 'RecordedAt', 'Role', 'CoverTeam']);
  }
  ensureColumnHeader(sheet, 'Role', '');
  ensureColumnHeader(sheet, 'CoverTeam', '');
  return sheet;
}

function getOvertimeLogs(yearMonth, currentUser) {
  try {
    if (!isAuthorizedUser_(currentUser, 'HR')) return [];
    const month = String(yearMonth || '').trim();
    if (month && !/^\d{4}-\d{2}$/.test(month)) return [];
    const sheet = ensureOvertimeSheet_(getDatabase());
    const rows = sheet.getDataRange().getValues();
    const result = [];
    for (let i = 1; i < rows.length; i++) {
      const date = formatDateString(rows[i][1]);
      if (!date || date === '-' || (month && !date.startsWith(month))) continue;
      result.push({
        otId: String(rows[i][0] || ''), date: date.slice(0, 10), name: String(rows[i][2] || ''), team: String(rows[i][3] || ''),
        startTime: formatDateOrTime(rows[i][4]), endTime: formatDateOrTime(rows[i][5]), breakMinutes: Number(rows[i][6]) || 0,
        hours: Number(rows[i][7]) || 0, reason: String(rows[i][8] || ''), status: String(rows[i][9] || 'Pending'),
        recordedBy: String(rows[i][10] || ''), recordedAt: formatDateString(rows[i][11]), role: String(rows[i][12] || ''), coverTeam: String(rows[i][13] || '')
      });
    }
    return result.reverse();
  } catch (e) {
    return [];
  }
}

function resolveEmployeeOvertimeIdentity_(employeeSession) {
  if (!employeeSession || employeeSession.userType !== 'Employee' || !employeeSession.stgeName) return null;
  const sheet = getDatabase().getSheetByName('vj mc all');
  if (!sheet) return null;
  const data = sheet.getDataRange().getDisplayValues();
  if (data.length <= 1) return null;
  const headers = data[0].map(function(value) { return String(value).trim().toUpperCase(); });
  const nameIdx = headers.indexOf('NAME');
  let stgeIdx = headers.indexOf('STGE NAME');
  if (stgeIdx < 0) stgeIdx = nameIdx;
  const teamIdx = headers.indexOf('TEAM');
  const roleIdx = headers.indexOf('ROLE');
  const employmentIdx = headers.indexOf('EMPLOYMENT_STATUS');
  const accountIdx = headers.indexOf('STATUS');
  if (stgeIdx < 0) return null;
  const wantedName = String(employeeSession.stgeName).trim().toLocaleLowerCase();
  const wantedTeam = String(employeeSession.team || '').trim().toLocaleLowerCase();
  const wantedRole = String(employeeSession.role || '').trim().toLocaleLowerCase();
  const matches = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (String(row[stgeIdx] || '').trim().toLocaleLowerCase() !== wantedName) continue;
    if (employmentIdx >= 0 && String(row[employmentIdx] || 'Active').trim() === 'Resigned') continue;
    if (accountIdx >= 0 && String(row[accountIdx] || 'Active').trim() === 'Locked') continue;
    const team = teamIdx >= 0 ? String(row[teamIdx] || '').trim() : '';
    if (wantedTeam && team.toLocaleLowerCase() !== wantedTeam) continue;
    const role = roleIdx >= 0 ? String(row[roleIdx] || '').trim() : '';
    if (wantedRole && role.toLocaleLowerCase() !== wantedRole) continue;
    matches.push({
      canonical: String(row[stgeIdx] || '').trim(),
      fullName: nameIdx >= 0 ? String(row[nameIdx] || '').trim() : '',
      team: team,
      role: role
    });
  }
  // An old session may not carry its team. Do not guess if the Stage Name is ambiguous.
  return matches.length === 1 ? matches[0] : null;
}

function getMyOvertimeLogs(yearMonth, currentUser) {
  try {
    const employeeSession = isAuthorizedUser_(currentUser, 'Employee');
    const person = resolveEmployeeOvertimeIdentity_(employeeSession);
    if (!person) return [];
    const month = String(yearMonth || '').trim();
    if (month && !/^\d{4}-\d{2}$/.test(month)) return [];
    const sheet = ensureOvertimeSheet_(getDatabase());
    const rows = sheet.getDataRange().getValues();
    const norm = value => String(value || '').trim().toLocaleLowerCase();
    return rows.slice(1).filter(function(row) {
      const date = formatDateString(row[1]);
      return date && date !== '-' && (!month || date.startsWith(month)) &&
        norm(row[2]) === norm(person.canonical) && norm(row[3]) === norm(person.team);
    }).map(function(row) {
      return {
        otId: String(row[0] || ''), date: formatDateString(row[1]).slice(0, 10),
        startTime: formatDateOrTime(row[4]), endTime: formatDateOrTime(row[5]),
        breakMinutes: Number(row[6]) || 0, hours: Number(row[7]) || 0,
        reason: String(row[8] || ''), status: String(row[9] || 'Pending'), coverTeam: String(row[13] || '')
      };
    }).reverse();
  } catch (error) {
    return [];
  }
}

function getOvertimeTeamOptions(currentUser) {
  if (!isAuthorizedUser_(currentUser, 'HR') && !isAuthorizedUser_(currentUser, 'Employee')) return [];
  try {
    const sheet = getDatabase().getSheetByName('vj mc all');
    if (!sheet) return [];
    const data = sheet.getDataRange().getDisplayValues();
    if (data.length <= 1) return [];
    const headers = data[0].map(function(value) { return String(value).trim().toUpperCase(); });
    const teamIdx = headers.indexOf('TEAM');
    const employmentIdx = headers.indexOf('EMPLOYMENT_STATUS');
    if (teamIdx < 0) return [];
    const seen = {};
    const teams = [];
    for (let i = 1; i < data.length; i++) {
      const status = employmentIdx >= 0 && String(data[i][employmentIdx] || '').trim()
        ? String(data[i][employmentIdx]).trim() : 'Active';
      const team = String(data[i][teamIdx] || '').trim();
      const key = team.toLocaleLowerCase();
      if (status === 'Active' && team && !seen[key]) { seen[key] = true; teams.push(team); }
    }
    return teams.sort(function(a, b) { return a.localeCompare(b); });
  } catch (error) {
    return [];
  }
}

function saveOvertimeLog(item, currentUser, clientIp) {
  const adminUser = isAuthorizedUser_(currentUser, 'HR');
  const employeeSession = isAuthorizedUser_(currentUser, 'Employee');
  const authUser = adminUser || employeeSession;
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  item = item || {};
  const date = normalizeImportDate_(item.date);
  const startTime = normalizeImportTime_(item.startTime);
  const endTime = normalizeImportTime_(item.endTime);
  const employeePerson = employeeSession ? resolveEmployeeOvertimeIdentity_(employeeSession) : null;
  if (employeeSession && !employeePerson) return { success: false, message: 'ไม่สามารถยืนยันทีมพนักงานได้ กรุณาออกจากระบบแล้วเข้าสู่ระบบใหม่ หรือติดต่อผู้ดูแล' };
  const nameInput = employeePerson ? employeePerson.canonical : String(item.name || '').trim();
  const teamInput = employeePerson ? employeePerson.team : String(item.team || '').trim();
  const breakMinutes = Number(item.breakMinutes || 0);
  const reason = safeImportCellText_(item.reason || '');
  const coverTeam = safeImportCellText_(item.coverTeam || '');
  if (!date || startTime === null || endTime === null || startTime === '-' || endTime === '-' || startTime === endTime) {
    return { success: false, message: 'กรุณาระบุวันที่และเวลาเริ่ม/สิ้นสุด OT ให้ถูกต้อง' };
  }
  if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 1440) return { success: false, message: 'นาทีพักต้องเป็นจำนวนเต็มระหว่าง 0 ถึง 1,440 นาที' };
  if (!nameInput || nameInput.length > 150 || teamInput.length > 150 || reason.length > 500 || coverTeam.length > 150) return { success: false, message: 'ชื่อ ทีมที่ทำแทน หรือหมายเหตุไม่ถูกต้อง (ทีมไม่เกิน 150 และหมายเหตุไม่เกิน 500 ตัวอักษร)' };
  const toSeconds = value => { const p = value.split(':').map(Number); return p[0] * 3600 + p[1] * 60 + p[2]; };
  let elapsed = toSeconds(endTime) - toSeconds(startTime);
  if (elapsed < 0) elapsed += 86400;
  const hours = (elapsed - breakMinutes * 60) / 3600;
  if (hours <= 0 || hours > 24) return { success: false, message: 'ช่วงเวลา OT ต้องมากกว่า 0 และไม่เกิน 24 ชั่วโมงหลังหักเวลาพัก' };

  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const candidates = adminUser ? getEmployeeNameCandidates(currentUser).filter(candidate =>
    normalize(candidate.canonical) === normalize(nameInput) && normalize(candidate.team) === normalize(teamInput) &&
    normalize(candidate.fullName || candidate.canonical) === normalize(item.fullName || item.name) &&
    normalize(candidate.role) === normalize(item.role || candidate.role)
  ) : [];
  if (adminUser && candidates.length !== 1) return { success: false, message: 'ไม่พบพนักงานที่ตรงกับชื่อ ทีม และตำแหน่งที่เลือก กรุณาเลือกใหม่จากทะเบียน' };
  const person = employeePerson || candidates[0];
  const name = safeImportCellText_(person.canonical);
  const team = safeImportCellText_(person.team);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  let notify = null;
  try {
    const sheet = ensureOvertimeSheet_(getDatabase());
    const records = sheet.getDataRange().getValues();
    const key = [date, normalize(name), normalize(team), startTime, endTime].join('|');
    for (let i = 1; i < records.length; i++) {
      const existingKey = [formatDateString(records[i][1]).slice(0, 10), normalize(records[i][2]), normalize(records[i][3]), normalizeImportTime_(records[i][4]), normalizeImportTime_(records[i][5])].join('|');
      if (existingKey === key) return { success: false, message: 'มีรายการ OT ช่วงเวลาเดียวกันของพนักงานคนนี้อยู่แล้ว' };
    }
    const recordedAt = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
    const recordedBy = safeImportCellText_(employeeSession ? (employeeSession.stgeName || employeeSession.name) : (authUser.name || authUser.username));
    const otId = 'OT-' + Utilities.getUuid().substring(0, 8).toUpperCase();
    sheet.appendRow([otId, date, name, team, startTime, endTime, breakMinutes, hours.toFixed(2), reason, 'Pending', recordedBy, recordedAt, safeImportCellText_(person.role || ''), coverTeam]);
    bumpDataVersion_();
    logSystemAction_(employeeSession ? 'Employee' : 'Admin', recordedBy, 'CREATE_OVERTIME_LOG', clientIp, otId + ' ' + name + ' ' + date + ' ' + hours.toFixed(2) + ' ชม.');
    if (employeeSession) notify = { name: name, team: team, date: date, startTime: startTime, endTime: endTime, hours: hours.toFixed(2), reason: reason };
    return { success: true, message: 'บันทึก OT ' + hours.toFixed(2) + ' ชั่วโมงแล้ว (รออนุมัติ)', otId: otId };
  } catch (e) {
    return { success: false, message: 'บันทึก OT ไม่สำเร็จ: ' + e.toString() };
  } finally {
    lock.releaseLock();
    if (notify) notifyOvertimeRequested_(notify);
  }
}

function updateOvertimeStatus(otId, status, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const id = String(otId || '').trim();
  if (!/^OT-[A-Z0-9-]{4,40}$/.test(id) || !['Pending', 'Approved', 'Rejected'].includes(status)) return { success: false, message: 'รหัส OT หรือสถานะไม่ถูกต้อง' };
  let lineNotice = null;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const sheet = ensureOvertimeSheet_(getDatabase());
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === id) {
        sheet.getRange(i + 1, 10).setValue(status);
        bumpDataVersion_();
        logSystemAction_('Admin', authUser.name || authUser.username, 'UPDATE_OVERTIME_STATUS', clientIp, id + ' -> ' + status);
        if (status !== 'Pending' && String(rows[i][9] || '') !== status) {
          lineNotice = { person: { stgeName: String(rows[i][2] || '').trim(), team: String(rows[i][3] || '').trim() }, title: 'รายการ OT ของคุณ' + (status === 'Approved' ? 'ได้รับอนุมัติ ✅' : 'ไม่ได้รับอนุมัติ'),
            body: attendanceDateKey_(rows[i][1]) + ' · ' + (parseFloat(rows[i][7]) || 0) + ' ชม.' };
        }
        return { success: true, message: 'อัปเดตสถานะ OT แล้ว' };
      }
    }
    return { success: false, message: 'ไม่พบรายการ OT นี้' };
  } catch (e) {
    return { success: false, message: 'อัปเดตสถานะไม่สำเร็จ: ' + e.toString() };
  } finally {
    lock.releaseLock();
    if (lineNotice && typeof aceLineNotifyPerson_ === 'function') aceLineNotifyPerson_(lineNotice.person, 'OT_DECIDED', lineNotice.title, lineNotice.body);
  }
}

function deleteOvertimeLog(otId, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'Super Admin');
  if (!authUser) return { success: false, message: 'เฉพาะ Super Admin เท่านั้นที่ลบรายการ OT ได้' };
  const id = String(otId || '').trim();
  if (!/^OT-[A-Z0-9-]{4,40}$/.test(id)) return { success: false, message: 'รหัส OT ไม่ถูกต้อง' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const sheet = ensureOvertimeSheet_(getDatabase());
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === id) {
        sheet.deleteRow(i + 1);
        bumpDataVersion_();
        logSystemAction_('Admin', authUser.name || authUser.username, 'DELETE_OVERTIME_LOG', clientIp, id);
        return { success: true, message: 'ลบรายการ OT แล้ว' };
      }
    }
    return { success: false, message: 'ไม่พบรายการ OT นี้' };
  } catch (e) {
    return { success: false, message: 'ลบรายการไม่สำเร็จ: ' + e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function consolidateMonthlyData(yearMonth, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'Admin');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const month = String(yearMonth || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { success: false, message: 'กรุณาเลือกเดือนในรูปแบบ YYYY-MM' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const logSheet = ss.getSheetByName('Attendance_Logs');
    if (!logSheet) return { success: false, message: 'ไม่พบชีต Attendance_Logs' };
    let summarySheet = ss.getSheetByName('Monthly_Summaries');
    const summaryHeader = ['SummaryID', 'YearMonth', 'Name', 'Team', 'TotalDays', 'NormalDays', 'LateDays', 'TotalHours', 'ConsolidatedAt'];
    if (!summarySheet) {
      summarySheet = ss.insertSheet('Monthly_Summaries');
      summarySheet.appendRow(summaryHeader);
    }

    const logData = logSheet.getDataRange().getValues();
    const headers = (logData[0] || []).map(function(value) { return String(value).trim().toUpperCase(); });
    const deptColumn = headers.indexOf('DEPT') >= 0 ? headers.indexOf('DEPT') : 10;
    const empTeamMap = getEmployeeTeamMap(ss);
    const empStats = {};

    for (let i = 1; i < logData.length; i++) {
      if (attendanceDateKey_(logData[i][2]).slice(0, 7) !== month) continue;
      const empName = String(logData[i][1]).trim();
      if (!empName) continue;
      // Use the team recorded on the log, so people with the same name in different teams stay separate.
      const team = String(logData[i][deptColumn] || '').trim() || empTeamMap[empName.toLowerCase()] || 'DEFAULT';
      const key = empName.toLowerCase() + '|' + team.toLowerCase();
      if (!empStats[key]) empStats[key] = { name: empName, team: team, totalDays: 0, normalDays: 0, lateDays: 0, totalHours: 0 };
      const stat = empStats[key];
      stat.totalDays++;
      if (String(logData[i][6]).trim() === 'สาย') stat.lateDays++;
      else stat.normalDays++;
      stat.totalHours += parseFloat(logData[i][5]) || 0;
    }

    const consolidatedAt = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
    const newRows = Object.keys(empStats).sort().map(function(key) {
      const stat = empStats[key];
      return [
        'SUM-' + month + '-' + Utilities.getUuid().substring(0, 8).toUpperCase(),
        month,
        safeImportCellText_(stat.name),
        safeImportCellText_(stat.team),
        stat.totalDays,
        stat.normalDays,
        stat.lateDays,
        stat.totalHours.toFixed(1),
        consolidatedAt
      ];
    });

    // Rewrite the sheet once: keep other months, replace this month (no per-row delete/append).
    const sumData = summarySheet.getDataRange().getValues();
    const width = Math.max(summaryHeader.length, sumData[0] ? sumData[0].length : 0);
    const pad = function(row) { const out = row.slice(0, width); while (out.length < width) out.push(''); return out; };
    // Sheets may have turned older 'yyyy-MM' text into a Date; normalise it back to text.
    const monthText = function(value) { return value instanceof Date ? Utilities.formatDate(value, 'Asia/Bangkok', 'yyyy-MM') : String(value).trim(); };
    const kept = sumData.slice(1).filter(function(row) {
      return monthText(row[1]) !== month && row.join('') !== '';
    }).map(function(row) { const copy = row.slice(); copy[1] = monthText(row[1]); return copy; });
    const output = kept.concat(newRows).map(pad);
    if (summarySheet.getLastRow() > 1) summarySheet.getRange(2, 1, summarySheet.getLastRow() - 1, width).clearContent();
    if (output.length) {
      summarySheet.getRange(2, 2, output.length, 1).setNumberFormat('@');
      summarySheet.getRange(2, 1, output.length, width).setValues(output);
    }

    logSystemAction_('Admin', authUser.name, 'CONSOLIDATE_MONTHLY', clientIp, 'ประมวลผลสรุปเดือน ' + month + ' จำนวน ' + newRows.length + ' รายการ');
    return { success: true, message: 'รวมข้อมูลสรุปเดือน ' + month + ' สำเร็จเรียบร้อยแล้ว (' + newRows.length + ' รายการ)' };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function autoSyncTeamsFromSheet(currentUser) {
  try {
    if (!isAuthorizedUser_(currentUser, 'HR')) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
    const ss = getDatabase();
    const masters = syncTeamPositionMasters_(ss);
    return { success: true, teams: masters.teams, positions: masters.positions };
  } catch (e) {}
  return { success: false, message: 'ซิงค์ทีมและตำแหน่งจากทะเบียนไม่สำเร็จ' };
}

function getTeamShiftConfig_(spreadsheetObj, teamName) {
  try {
    const ss = spreadsheetObj || getDatabase();
    const sheet = ss.getSheetByName('Shift_Settings');
    if (!sheet) return { workStart: '08:30:00', workEnd: '17:30:00', lateThreshold: '08:45:00' };

    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).toUpperCase() === String(teamName).toUpperCase()) {
        return {
          team: data[i][0],
          workStart: formatDateOrTime(data[i][1]),
          workEnd: formatDateOrTime(data[i][2]),
          lateThreshold: formatDateOrTime(data[i][3])
        };
      }
    }
  } catch (e) {}
  return { workStart: '08:30:00', workEnd: '17:30:00', lateThreshold: '08:45:00' };
}

function getShiftSettings(currentUser) {
  try {
    if (!isAuthorizedUser_(currentUser, 'HR')) return [];
    autoSyncTeamsFromSheet(currentUser);
    const ss = getDatabase();
    const sheet = ss.getSheetByName('Shift_Settings');
    if (!sheet) return [];

    const data = sheet.getDataRange().getValues();
    const workDaysIdx = (data[0] || []).map(value => String(value || '').trim().toUpperCase()).indexOf('WORK_DAYS');
    const settings = [];
    for (let i = 1; i < data.length; i++) {
      if (data[i][0]) {
        settings.push({
          team: data[i][0],
          workStart: formatDateOrTime(data[i][1]),
          workEnd: formatDateOrTime(data[i][2]),
          lateThreshold: formatDateOrTime(data[i][3]),
          note: data[i][4] || '',
          workDays: normalizeWorkDays_(workDaysIdx >= 0 ? data[i][workDaysIdx] : '') || DEFAULT_WORK_DAYS_
        });
      }
    }
    return settings;
  } catch (e) {
    return [];
  }
}

function getImportShiftThresholds(currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Admin')) throw new Error('ไม่มีสิทธิ์อ่านการตั้งค่ากะทีม');
  const sheet = getDatabase().getSheetByName('Shift_Settings');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const data = sheet.getDataRange().getDisplayValues();
  const settings = [];
  for (let i = 1; i < data.length; i++) {
    const team = String(data[i][0] || '').trim();
    if (!team) continue;
    settings.push({ team: team, lateThreshold: normalizeImportTime_(data[i][3]) || '08:45:00' });
  }
  return settings;
}

function saveShiftSettings(settingsArray, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'Admin');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  if (!Array.isArray(settingsArray) || settingsArray.length > 500) return { success: false, message: 'รูปแบบข้อมูลการตั้งค่ากะไม่ถูกต้อง' };

  // Validate everything before touching the sheet, so a bad row can never wipe the saved settings.
  const rows = [];
  const seenTeams = {};
  for (let i = 0; i < settingsArray.length; i++) {
    const item = settingsArray[i] || {};
    const team = String(item.team || '').trim();
    if (!team) continue;
    if (team.length > 100) return { success: false, message: 'ชื่อทีมแถวที่ ' + (i + 1) + ' ยาวเกิน 100 ตัวอักษร' };
    const teamKey = team.toUpperCase();
    if (seenTeams[teamKey]) return { success: false, message: 'ทีม ' + team + ' ถูกตั้งค่าซ้ำ กรุณาเหลือไว้แถวเดียว' };
    seenTeams[teamKey] = true;
    const workStart = normalizeImportTime_(item.workStart);
    const workEnd = normalizeImportTime_(item.workEnd);
    const lateThreshold = normalizeImportTime_(item.lateThreshold);
    if (!workStart || workStart === '-' || !workEnd || workEnd === '-' || !lateThreshold || lateThreshold === '-') {
      return { success: false, message: 'เวลาของทีม ' + team + ' ไม่ถูกต้อง (ใช้รูปแบบ HH:MM)' };
    }
    const workDays = item.workDays == null ? DEFAULT_WORK_DAYS_ : normalizeWorkDays_(item.workDays);
    if (!workDays) return { success: false, message: 'ทีม ' + team + ' ต้องมีวันทำงานอย่างน้อย 1 วัน' };
    rows.push([safeImportCellText_(team), workStart, workEnd, lateThreshold, safeImportCellText_(String(item.note || '').slice(0, 300)), workDays]);
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    let sheet = ss.getSheetByName('Shift_Settings');
    if (!sheet) sheet = ss.insertSheet('Shift_Settings');
    else sheet.clearContents();
    const output = [['TEAM', 'WORK_START', 'WORK_END', 'LATE_THRESHOLD', 'Note', 'WORK_DAYS']].concat(rows);
    // Keep times as text so they compare correctly with imported HH:mm:ss values.
    sheet.getRange(1, 1, output.length, 6).setNumberFormat('@');
    sheet.getRange(1, 1, output.length, 6).setValues(output);

    logSystemAction_('Admin', authUser.name, 'UPDATE_SHIFT_SETTINGS', clientIp, 'อัปเดตการตั้งค่าเวลางานตามทีม (' + rows.length + ' ทีม)');
    return { success: true, message: 'บันทึกการตั้งค่าทีมและกะเวลาเรียบร้อยแล้ว' };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// Accepts Stage Names, or { stgeName, team, employeeId } objects so people who share
// a Stage Name in different teams are moved individually.
function updateMembersTeamBulk(members, newTeam, currentUser, clientIp) {
  try {
    const authUser = isAuthorizedUser_(currentUser, 'HR');
    if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
    const team = String(newTeam || '').trim();
    if (!team || team.length > 100) return { success: false, message: 'กรุณาเลือกทีมปลายทางที่ถูกต้อง' };
    if (!Array.isArray(members) || !members.length || members.length > 500) return { success: false, message: 'กรุณาเลือกพนักงาน 1–500 คน' };
    const seen = {};
    const identities = [];
    for (let i = 0; i < members.length; i++) {
      const ident = rosterMemberIdentity_(typeof members[i] === 'object' && members[i] ? members[i] : { stgeName: members[i] });
      if (!ident.stgeName || ident.stgeName.length > 150 || ident.employeeId.length > 80 || ident.team.length > 150) return { success: false, message: 'รายชื่อพนักงานไม่ถูกต้อง' };
      const key = (ident.employeeId || (ident.stgeName + '|' + ident.team)).toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      identities.push(ident);
    }

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
    let updatedCount = 0;
    const failed = [];
    try {
      identities.forEach(function(ident) {
        const result = applyRosterMemberChange_(ident, { team: team });
        if (result.success) updatedCount++;
        else failed.push(ident.stgeName + ': ' + result.message);
      });
    } finally {
      lock.releaseLock();
    }

    if (updatedCount) {
      autoSyncTeamsFromSheet(currentUser);
      logSystemAction_('Admin', authUser.name, 'BULK_UPDATE_TEAM', clientIp, 'ย้ายพนักงาน ' + updatedCount + ' คน เข้าทีม: ' + team);
    }
    if (failed.length) return { success: updatedCount > 0, message: 'ย้ายทีมสำเร็จ ' + updatedCount + ' คน ไม่สำเร็จ ' + failed.length + ' คน: ' + failed.slice(0, 5).join(' | ') };
    return { success: true, message: 'ย้ายทีมสำเร็จ ' + updatedCount + ' คน' };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() };
  }
}

function normalizeImportDate_(value) {
  const text = String(value || '').trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? text : '';
}

function normalizeImportTime_(value) {
  if (value === '-' || value === '' || value == null) return '-';
  const match = String(value).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const hour = Number(match[1]), minute = Number(match[2]), second = Number(match[3] || 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0') + ':' + String(second).padStart(2, '0');
}

function safeImportCellText_(value) {
  const text = String(value == null ? '' : value).trim();
  return /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
}

function saveAttendanceLogs(logsArray, adminInfo, clientIp, duplicateMode) {
  const authUser = isAuthorizedUser_(adminInfo, 'Admin');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  if (!Array.isArray(logsArray) || logsArray.length < 1 || logsArray.length > 5000) {
    return { success: false, message: 'จำนวนข้อมูลไม่ถูกต้อง (นำเข้าได้ครั้งละ 1–5,000 รายการ)' };
  }
  if (duplicateMode !== 'skip' && duplicateMode !== 'overwrite') return { success: false, message: 'โหมดจัดการข้อมูลซ้ำไม่ถูกต้อง' };
  const members = getEmployeeNameCandidates(adminInfo);
  const normalizeName = function(value) { return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' '); };
  const normalized = [];
  for (let i = 0; i < logsArray.length; i++) {
    const item = logsArray[i] || {};
    const submittedName = String(item.name || '').trim();
    const inputName = normalizeName(submittedName);
    const nameMatches = members.filter(function(member) { return (member.aliases || [member.canonical]).some(function(alias) { return normalizeName(alias) === inputName; }); });
    const submittedDept = String(item.dept || '').trim();
    let person = nameMatches.length === 1 ? nameMatches[0] : null;
    if (!person && nameMatches.length > 1 && submittedDept) {
      const teamMatches = nameMatches.filter(function(member) { return normalizeName(member.team) === normalizeName(submittedDept); });
      if (teamMatches.length === 1) person = teamMatches[0];
    }
    if (!person) return { success: false, message: 'รายการที่ ' + (i + 1) + ': ชื่อพนักงานไม่ตรงหรือระบุได้หลายคน กรุณาเลือกชื่อและทีมที่ถูกต้องก่อนนำเข้า' };
    const name = safeImportCellText_(person.canonical);
    const dept = safeImportCellText_(person.team || submittedDept);
    const date = normalizeImportDate_(item.date);
    const timeIn = normalizeImportTime_(item.timeIn);
    const timeOut = normalizeImportTime_(item.timeOut);
    if (!name || name.length > 150 || !date || timeIn === null || timeOut === null || timeIn === '-') {
      return { success: false, message: 'ข้อมูลรายการที่ ' + (i + 1) + ' ไม่ถูกต้อง: ตรวจชื่อ (ไม่เกิน 150 ตัวอักษร), วันที่ YYYY-MM-DD และเวลาเข้า/ออกที่ถูกต้อง' };
    }
    if (dept.length > 150) return { success: false, message: 'แผนกของรายการที่ ' + (i + 1) + ' ยาวเกิน 150 ตัวอักษร' };
    normalized.push({ name: name, dept: dept, date: date, timeIn: timeIn, timeOut: timeOut });
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ss.getSheetByName('Attendance_Logs');
    if (!sheet) return { success: false, message: 'ไม่พบชีต Attendance_Logs' };
    const deptColumn = ensureColumnHeader(sheet, 'Dept', '');
    const data = sheet.getDataRange().getValues();
    const importedAt = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
    const importedBy = safeImportCellText_(authUser.name || authUser.username);
    const existingMap = {};
    const makeAttendanceKey = function(name, date, dept) {
      return [name, date, dept].map(function(value) { return String(value || '').trim().toLowerCase().replace(/\s+/g, ' '); }).join('|');
    };
    for (let i = 1; i < data.length; i++) {
      // Sheets turns 'yyyy-MM-dd' text into a Date cell, so compare on the day part only.
      existingMap[makeAttendanceKey(data[i][1], attendanceDateKey_(data[i][2]), data[i][deptColumn])] = i + 1;
    }

    const thresholdCache = {};
    const lateThresholdFor = function(dept) {
      const teamKey = String(dept || 'DEFAULT').toUpperCase();
      if (!(teamKey in thresholdCache)) thresholdCache[teamKey] = getTeamShiftConfig_(ss, dept || 'DEFAULT').lateThreshold || '08:45:00';
      return thresholdCache[teamKey];
    };
    const width = Math.max(sheet.getLastColumn(), deptColumn + 1, 11);
    const ipText = safeImportCellText_(clientIp || '-');
    const newRows = [];
    const updates = {};
    let insertedCount = 0, updatedCount = 0, skippedCount = 0, archivedCount = 0;
    const archivedBefore = archiveCutoff_();
    normalized.forEach(function(item) {
      // Days already moved to the archive are not imported again (they would be counted twice).
      if (archivedBefore && item.date < archivedBefore) { archivedCount++; return; }
      const threshold = lateThresholdFor(item.dept);
      const workHours = calculateImportedWorkHours(item.timeIn, item.timeOut);
      const status = item.timeIn !== '-' && item.timeIn > threshold ? 'สาย' : 'ปกติ';
      const key = makeAttendanceKey(item.name, item.date, item.dept);
      const existingRow = existingMap[key];
      if (typeof existingRow === 'string') {
        // Same person and day appears twice in this file: the later row wins only in overwrite mode.
        if (duplicateMode === 'overwrite') {
          const pending = newRows[Number(existingRow.slice(4))];
          [item.timeIn, item.timeOut, workHours, status].forEach(function(value, index) { pending[3 + index] = value; });
          updatedCount++;
        } else skippedCount++;
      } else if (existingRow) {
        if (duplicateMode === 'overwrite') {
          updates[existingRow] = [item.timeIn, item.timeOut, workHours, status, ipText, importedBy, importedAt, item.dept];
          updatedCount++;
        } else skippedCount++;
      } else {
        const logId = 'ATT-' + Utilities.getUuid().substring(0, 8).toUpperCase();
        const row = new Array(width).fill('');
        [logId, item.name, item.date, item.timeIn, item.timeOut, workHours, status, ipText, importedBy, importedAt].forEach(function(value, index) { row[index] = value; });
        row[deptColumn] = item.dept;
        existingMap[key] = 'new:' + newRows.length;
        newRows.push(row);
        insertedCount++;
      }
    });

    // Write updates back in one pass over the affected block instead of one call per row.
    const updateRows = Object.keys(updates).map(Number).sort(function(a, b) { return a - b; });
    if (updateRows.length) {
      const first = updateRows[0], last = updateRows[updateRows.length - 1];
      const block = sheet.getRange(first, 1, last - first + 1, width).getValues();
      updateRows.forEach(function(rowNumber) {
        const values = updates[rowNumber];
        const target = block[rowNumber - first];
        for (let c = 0; c < 7; c++) target[3 + c] = values[c];
        target[deptColumn] = values[7];
      });
      sheet.getRange(first, 1, block.length, width).setValues(block);
    }
    if (newRows.length) {
      sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, width).setValues(newRows);
    }
    const details = 'เพิ่มใหม่ ' + insertedCount + ' รายการ, อัปเดต ' + updatedCount + ' รายการ, ข้าม ' + skippedCount + ' รายการ' + (archivedCount ? ', ไม่นำเข้า ' + archivedCount + ' รายการที่เก่ากว่า ' + archivedBefore + ' (ย้ายไปเก็บแล้ว)' : '');
    logSystemAction_('Admin', importedBy, 'IMPORT_ATTENDANCE', clientIp, details);
    try {
      const importProps = PropertiesService.getScriptProperties();
      importProps.setProperty('LAST_IMPORT_AT', nowText_());
      importProps.setProperty('LAST_IMPORT_DETAILS', String(importedBy || '') + ': ' + details.slice(0, 250));
    } catch (e) {}
    return { success: true, message: 'นำเข้าสำเร็จ: ' + details };
  } catch (error) {
    return { success: false, message: 'บันทึกข้อมูลล้มเหลว: ' + error.toString() };
  } finally {
    lock.releaseLock();
  }
}

function attendanceDateKey_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, 'Asia/Bangkok', 'yyyy-MM-dd');
  return String(value == null ? '' : value).trim().slice(0, 10);
}

function calculateImportedWorkHours(timeIn, timeOut) {
  if (!timeIn || !timeOut || timeIn === '-' || timeOut === '-') return '0';
  const parse = function(value) {
    const match = String(value).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0) : NaN;
  };
  let seconds = parse(timeOut) - parse(timeIn);
  if (!isFinite(seconds)) return '0';
  if (seconds < 0) seconds += 24 * 60 * 60;
  return seconds > 0 ? (seconds / 3600).toFixed(1) : '0';
}
function manageAdminUsers(action, userData, currentUserInfo, clientIp) {
  try {
    const authUser = isAuthorizedUser_(currentUserInfo, 'Super Admin');
    if (!authUser) return { success: false, message: 'สิทธิ์ไม่ถูกต้อง' };
    if (!currentUserInfo || currentUserInfo.role !== 'Super Admin') {
      return { success: false, message: 'สิทธิ์ไม่ถูกต้อง' };
    }

    const ss = getDatabase();
    const sheet = ss.getSheetByName('Admin_Users');
    const data = sheet.getDataRange().getValues();

    if (action === 'GET_ALL') {
      const users = [];
      for (let i = 1; i < data.length; i++) {
        users.push({
          rowIndex: i + 1,
          username: data[i][0],
          name: data[i][2],
          role: data[i][3],
          createdAt: formatDateString(data[i][4]),
          idTikTok: data[i][5] || ''
        });
      }
      return { success: true, users: users };
    }

    if (action === 'CREATE') {
      if (!userData || !/^[A-Za-z0-9._-]{3,40}$/.test(String(userData.username || '')) || !isValidPasswordLength_(userData.password)) {
        return { success: false, message: 'Username ต้องยาว 3–40 ตัวและใช้เฉพาะ a-z, A-Z, 0-9, จุด, ขีดล่าง หรือขีดกลาง; Password ต้องมี 5–8 ตัวอักษร' };
      }
      const newRole = String(userData.role || 'Admin');
      if (newRole !== 'Admin' && !isHrRole_(newRole)) return { success: false, message: 'กำหนดสิทธิ์บัญชีใหม่ได้เฉพาะ Admin, HR หรือ HR รับสมัคร' };
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).toLowerCase() === String(userData.username).toLowerCase()) {
          return { success: false, message: 'Username นี้มีในระบบแล้ว' };
        }
      }

      sheet.appendRow([userData.username, String(userData.password), safeImportCellText_(String(userData.name || '').slice(0, 150)), newRole, new Date(), safeImportCellText_(String(userData.idTikTok || '').slice(0, 100))]);
      logSystemAction_('Super Admin', authUser.name, 'CREATE_ADMIN', clientIp, 'เพิ่มแอดมิน: ' + userData.username + ' (' + newRole + ')');
      return { success: true, message: 'เพิ่มบัญชีแอดมินเรียบร้อยแล้ว' };
    }

    if (action === 'RESET_PASSWORD') {
      const targetUsername = String(userData && userData.username || '').trim();
      if (!/^[A-Za-z0-9._-]{3,40}$/.test(targetUsername) || !isValidPasswordLength_(userData && userData.password)) {
        return { success: false, message: 'กรุณาเลือกบัญชีและกำหนดรหัสผ่านใหม่ 5–8 ตัวอักษร' };
      }
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim().toLowerCase() === targetUsername.toLowerCase()) {
          sheet.getRange(i + 1, 2).setValue(String(userData.password));
          if (String(data[i][0]).trim() !== authUser.username) revokeUserSessions_('Admin', String(data[i][0]).trim());
          logSystemAction_('Super Admin', authUser.name, 'RESET_ADMIN_PASSWORD', clientIp, 'รีเซ็ตรหัสผ่านบัญชี: ' + targetUsername);
          return { success: true, message: 'ตั้งรหัสผ่านใหม่ให้บัญชี ' + targetUsername + ' แล้ว' };
        }
      }
      return { success: false, message: 'ไม่พบบัญชีแอดมิน' };
    }

    if (action === 'UPDATE') {
      const target = String(userData && userData.username || '').trim();
      const newPassword = String(userData && userData.password || '');
      if (newPassword && !isValidPasswordLength_(newPassword)) return { success: false, message: 'Password ต้องมี 5–8 ตัวอักษร (เว้นว่างถ้าไม่เปลี่ยน)' };
      const newName = String(userData && userData.name || '').trim();
      if (!newName) return { success: false, message: 'กรุณากรอกชื่อแสดงผล' };
      const wantedRole = String(userData && userData.role || '');
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim().toLowerCase() === target.toLowerCase()) {
          const row = i + 1;
          const oldRole = String(data[i][3]).trim();
          const roleChanged = !!wantedRole && wantedRole !== oldRole;
          // Super Admin is neither given nor taken away here.
          if (roleChanged && (oldRole === 'Super Admin' || (wantedRole !== 'Admin' && !isHrRole_(wantedRole)))) return { success: false, message: 'เปลี่ยนบทบาทได้เฉพาะระหว่าง Admin, HR และ HR รับสมัคร' };
          if (roleChanged) sheet.getRange(row, 4).setValue(wantedRole);
          sheet.getRange(row, 3).setValue(safeImportCellText_(newName.slice(0, 150)));
          sheet.getRange(row, 6).setValue(safeImportCellText_(String(userData.idTikTok || '').trim().slice(0, 100)));
          if (newPassword) {
            sheet.getRange(row, 2).setValue(newPassword);
          }
          // Open sessions keep the role they signed in with, so a new role must end them too.
          if ((newPassword || roleChanged) && String(data[i][0]).trim() !== authUser.username) revokeUserSessions_('Admin', String(data[i][0]).trim());
          logSystemAction_('Super Admin', authUser.name, 'UPDATE_ADMIN', clientIp, 'แก้ไขบัญชีแอดมิน: ' + target + (newPassword ? ' (เปลี่ยนรหัสผ่าน)' : '') + (roleChanged ? ' (บทบาท ' + oldRole + ' → ' + wantedRole + ')' : ''));
          return { success: true, message: 'บันทึกการแก้ไขบัญชี ' + target + ' แล้ว' };
        }
      }
      return { success: false, message: 'ไม่พบบัญชีแอดมิน' };
    }

    if (action === 'DELETE') {
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]) === String(userData && userData.username)) {
          if (String(data[i][0]).trim() === authUser.username) return { success: false, message: 'ไม่สามารถลบบัญชีของตัวเองได้' };
          if (String(data[i][3]).trim() === 'Super Admin') return { success: false, message: 'ไม่สามารถลบบัญชี Super Admin ได้' };
          sheet.deleteRow(i + 1);
          revokeUserSessions_('Admin', String(data[i][0]).trim());
          logSystemAction_('Super Admin', authUser.name, 'DELETE_ADMIN', clientIp, 'ลบบัญชีแอดมิน: ' + userData.username);
          return { success: true, message: 'ลบบัญชีแอดมินเรียบร้อยแล้ว' };
        }
      }
      return { success: false, message: 'ไม่พบบัญชีผู้ใช้' };
    }

    return { success: false, message: 'Action ไม่ถูกต้อง' };
  } catch (error) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + error.toString() };
  }
}

/**
 * Bootstrap-only recovery for an Admin_Users account containing an old SHA256 hash.
 * Set ADMIN_BOOTSTRAP_RESET_USERNAME and ADMIN_BOOTSTRAP_RESET_PASSWORD in Script Properties,
 * then run this function manually from the Apps Script editor. Credentials are cleared after use.
 * Trailing underscore keeps this function unavailable to google.script.run callers.
 */
function bootstrapResetAdminPassword_() {
  const properties = PropertiesService.getScriptProperties();
  const accountName = String(properties.getProperty('ADMIN_BOOTSTRAP_RESET_USERNAME') || '').trim();
  const password = String(properties.getProperty('ADMIN_BOOTSTRAP_RESET_PASSWORD') || '');
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(accountName)) return { success: false, message: 'กำหนด ADMIN_BOOTSTRAP_RESET_USERNAME ใน Script Properties ไม่ถูกต้อง' };
  if (!isValidPasswordLength_(password)) return { success: false, message: 'กำหนด ADMIN_BOOTSTRAP_RESET_PASSWORD ความยาว 5–8 ตัวอักษรใน Script Properties' };
  const ss = getDatabase();
  const sheet = ss.getSheetByName('Admin_Users');
  if (!sheet) return { success: false, message: 'ไม่พบชีต Admin_Users' };
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toLowerCase() === accountName.toLowerCase()) {
      sheet.getRange(i + 1, 2).setValue(password);
      properties.deleteProperty('ADMIN_BOOTSTRAP_RESET_USERNAME');
      properties.deleteProperty('ADMIN_BOOTSTRAP_RESET_PASSWORD');
      return { success: true, message: 'รีเซ็ตรหัสผ่านบัญชี ' + accountName + ' แล้ว โดยไม่บันทึกรหัสผ่านลง log' };
    }
  }
  return { success: false, message: 'ไม่พบบัญชีแอดมินที่ระบุ' };
}

function updateAdminTikTokId(username, idTikTok, currentUser, clientIp) {
  try {
    const authUser = isAuthorizedUser_(currentUser, 'Admin');
    if (!authUser || authUser.username !== String(username).trim()) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
    const ss = getDatabase();
    const sheet = ss.getSheetByName('Admin_Users');
    ensureColumnHeader(sheet, 'IDTIKTOK', '');
    const data = sheet.getDataRange().getValues();

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(username).trim()) {
        sheet.getRange(i + 1, 6).setValue(idTikTok);
        logSystemAction_('Admin', authUser.name, 'UPDATE_ADMIN_TIKTOK', clientIp, 'เปลี่ยน TikTok ID แอดมิน ' + username + ' เป็น ' + idTikTok);
        return { success: true, message: 'อัปเดต TikTok ID เรียบร้อยแล้ว', idTikTok: idTikTok };
      }
    }
    return { success: false, message: 'ไม่พบผู้ใช้แอดมิน' };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() };
  }
}

function deleteMember(stgeName, currentUser, clientIp, team, role) {
  try {
    const authUser = isAuthorizedUser_(currentUser, 'Super Admin');
    if (!authUser) return { success: false, message: 'สิทธิ์ไม่ถูกต้อง! เฉพาะ Super Admin เท่านั้นที่ลบได้' };
    const stageName = String(stgeName || '').trim();
    if (!stageName || stageName.length > 150) return { success: false, message: 'ชื่อพนักงานไม่ถูกต้อง' };
    const ss = getDatabase();
    const curSheet = ss.getSheetByName('vj mc all');
    if (!curSheet || findRosterMemberRows_(curSheet.getDataRange().getValues(), { stgeName: stageName, team: team, role: role }).length !== 1) {
      return { success: false, message: 'ไม่พบพนักงาน หรือมีชื่อซ้ำจนระบุทีม/ตำแหน่งไม่ได้ จึงยังไม่ลบข้อมูล' };
    }
    // Delete from the source roster first; otherwise the next sync would bring the member back.
    if (sourceRosterActive_()) {
      let sourceDeleted = false;
      try { sourceDeleted = deleteMemberFromSheet(openSourceRosterSheet_(), stageName, team, role); }
      catch (e) { return { success: false, message: 'ลบจากไฟล์ต้นฉบับไม่สำเร็จ จึงยังไม่ลบข้อมูล: ' + (e && e.message ? e.message : e) }; }
      if (!sourceDeleted) return { success: false, message: 'ไม่พบพนักงานคนนี้ในไฟล์ต้นฉบับ (หรือมีชื่อซ้ำ) จึงยังไม่ลบข้อมูล กรุณาซิงค์รายชื่อแล้วลองใหม่' };
    }
    deleteMemberFromSheet(curSheet, stageName, team, role);
    revokeUserSessions_('Employee', stageName);
    CacheService.getScriptCache().remove('EMPLOYEE_LOGIN_NAME_OPTIONS_V2');

    logSystemAction_('Super Admin', authUser.name, 'DELETE_MEMBER', clientIp, 'ลบพนักงาน: ' + stageName + ' | ' + String(team || '-') + ' | ' + String(role || '-'));
    return { success: true, message: 'ลบพนักงาน ' + stageName + (team ? ' ทีม ' + team : '') + (role ? ' ตำแหน่ง ' + role : '') + ' สำเร็จ' };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาดในการลบ: ' + e.toString() };
  }
}

function deleteMemberFromSheet(sheet, stgeName, team, role) {
  if (!sheet || !String(stgeName || '').trim()) return false;
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return false;

  const headers = data[0].map(h => String(h).trim().toUpperCase());
  const stgeIdx = headers.indexOf('STGE NAME') !== -1 ? headers.indexOf('STGE NAME') : headers.indexOf('NAME');
  const teamIdx = ['TEAM', 'DEPT', 'DEPARTMENT', 'แผนก', 'ทีม'].map(name => headers.indexOf(name)).find(index => index >= 0);
  const roleIdx = ['ROLE', 'POSITION', 'ตำแหน่ง'].map(name => headers.indexOf(name)).find(index => index >= 0);
  if (stgeIdx < 0) return false;
  const targetStge = String(stgeName).trim().toLowerCase();
  const targetTeam = String(team || '').trim().toLowerCase();
  const targetRole = String(role || '').trim().toLowerCase();
  const matches = [];
  for (let i = 1; i < data.length; i++) {
    const curStge = String(data[i][stgeIdx] || '').trim().toLowerCase();
    if (curStge !== targetStge) continue;
    if (targetTeam && teamIdx >= 0 && String(data[i][teamIdx] || '').trim().toLowerCase() !== targetTeam) continue;
    if (targetRole && roleIdx >= 0 && String(data[i][roleIdx] || '').trim().toLowerCase() !== targetRole) continue;
    matches.push(i + 1);
  }
  if (matches.length !== 1) return false;
  sheet.deleteRow(matches[0]);
  return true;
}

function manageAttendanceLogs(action, logData, currentUserInfo, clientIp) {
  try {
    const authUser = isAuthorizedUser_(currentUserInfo, 'Super Admin');
    if (!authUser) return { success: false, message: 'สิทธิ์ไม่ถูกต้อง' };
    if (!currentUserInfo || currentUserInfo.role !== 'Super Admin') {
      return { success: false, message: 'สิทธิ์ไม่ถูกต้อง' };
    }

    if (action !== 'DELETE') return { success: false, message: 'Action ไม่ถูกต้อง' };
    const logId = String(logData && logData.logId || '').trim();
    if (!logId) return { success: false, message: 'ไม่พบรายการ' };

    // Lock so an import running at the same time cannot shift rows between the read and the delete.
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
    try {
      const ss = getDatabase();
      const sheet = ss.getSheetByName('Attendance_Logs');
      const ids = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues() : [];
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === logId) {
          sheet.deleteRow(i + 2);
          logSystemAction_('Super Admin', authUser.name, 'DELETE_ATTENDANCE_LOG', clientIp, 'ลบรายการ LogID: ' + logId);
          return { success: true, message: 'ลบรายการบันทึกเวลาเรียบร้อยแล้ว' };
        }
      }
    } finally {
      lock.releaseLock();
    }
    return { success: false, message: 'ไม่พบรายการ' };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() };
  }
}

function getSystemLogs(currentUserInfo) {
  try {
    const authUser = isAuthorizedUser_(currentUserInfo, 'Super Admin');
    if (!authUser) return { success: false, message: 'สิทธิ์ไม่ถูกต้อง' };
    if (!currentUserInfo || currentUserInfo.role !== 'Super Admin') {
      return { success: false, message: 'สิทธิ์ไม่ถูกต้อง' };
    }

    const ss = getDatabase();
    const sheet = ss.getSheetByName('System_Logs');
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) return { success: true, logs: [] };
    // System_Logs grows forever; send only the newest rows so the page keeps loading.
    // Older entries remain searchable through getAdminAuditSearch.
    const maxRows = 5000;
    const firstRow = Math.max(2, lastRow - maxRows + 1);
    const data = [[]].concat(sheet.getRange(firstRow, 1, lastRow - firstRow + 1, 7).getValues());

    const logs = [];
    for (let i = 1; i < data.length; i++) {
      logs.push({
        logId: data[i][0],
        timestamp: formatDateString(data[i][1]),
        userType: data[i][2],
        username: data[i][3],
        action: data[i][4],
        ipAddress: data[i][5],
        details: data[i][6]
      });
    }

    return { success: true, logs: logs.reverse(), truncated: firstRow > 2, totalCount: lastRow - 1 };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาด: ' + e.toString() };
  }
}

function getAdminAuditSearch(filter, currentUserInfo) {
  try {
    const authUser = isAuthorizedUser_(currentUserInfo, 'Super Admin');
    if (!authUser || !currentUserInfo || currentUserInfo.role !== 'Super Admin') return { success: false, message: 'สิทธิ์ไม่ถูกต้อง' };
    filter = filter || {};
    const query = String(filter.query || '').trim().toLowerCase().slice(0, 100);
    const actionFilter = String(filter.action || 'ALL');
    const dateFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(filter.dateFrom || '')) ? String(filter.dateFrom) : '';
    const dateTo = /^\d{4}-\d{2}-\d{2}$/.test(String(filter.dateTo || '')) ? String(filter.dateTo) : '';
    const ss = getDatabase();
    const adminSheet = ss.getSheetByName('Admin_Users');
    const logSheet = ss.getSheetByName('System_Logs');
    const userRows = adminSheet ? adminSheet.getDataRange().getValues() : [];
    const accounts = [];
    for (let i = 1; i < userRows.length; i++) {
      const username = String(userRows[i][0] || '');
      const name = String(userRows[i][2] || '');
      const role = String(userRows[i][3] || '');
      const saved = String(userRows[i][1] == null ? '' : userRows[i][1]);
      const status = !saved ? 'ยังไม่ตั้งรหัสผ่าน' : /^SHA256\$/i.test(saved) ? 'รหัส hash เดิม — ต้องรีเซ็ต' : 'ตั้งรหัสผ่านแล้ว';
      if (!query || (username + ' ' + name + ' ' + role).toLowerCase().includes(query)) accounts.push({ type: 'Admin', username, name, role, status, rowIndex: i + 1 });
    }
    const employeeSheet = ss.getSheetByName('vj mc all');
    const employeeRows = employeeSheet ? employeeSheet.getDataRange().getValues() : [];
    if (employeeRows.length > 0) {
      const headers = employeeRows[0].map(value => String(value || '').trim().toUpperCase());
      const idx = { name: headers.indexOf('NAME') >= 0 ? headers.indexOf('NAME') : 0, stage: headers.indexOf('STGE NAME') >= 0 ? headers.indexOf('STGE NAME') : 1, team: headers.indexOf('TEAM') >= 0 ? headers.indexOf('TEAM') : 2, role: headers.indexOf('ROLE') >= 0 ? headers.indexOf('ROLE') : 3, password: headers.indexOf('PASSWORD') >= 0 ? headers.indexOf('PASSWORD') : 6 };
      for (let i = 1; i < employeeRows.length; i++) {
        const row = employeeRows[i];
        const username = String(row[idx.stage] || row[idx.name] || '').trim();
        if (!username) continue;
        const name = String(row[idx.name] || username);
        const team = String(row[idx.team] || '');
        const role = String(row[idx.role] || 'Employee');
        const saved = String(row[idx.password] == null ? '' : row[idx.password]);
        const status = !saved ? 'ยังไม่ตั้งรหัสผ่าน' : /^SHA256\$/i.test(saved) ? 'hash เดิม — ดูไม่ได้ ต้องตั้งรหัสใหม่' : 'ตั้งรหัสผ่านแล้ว';
        if (!query || (username + ' ' + name + ' ' + team + ' ' + role).toLowerCase().includes(query)) accounts.push({ type: 'Employee', username, name, team, role, status, rowIndex: i + 1 });
      }
    }
    const rawLogs = logSheet ? logSheet.getDataRange().getValues() : [];
    const actionOptions = new Set();
    const allLogs = [];
    for (let i = 1; i < rawLogs.length; i++) {
      const timestamp = formatDateString(rawLogs[i][1]);
      const date = String(timestamp).slice(0, 10);
      const item = { logId: rawLogs[i][0], timestamp, date, userType: rawLogs[i][2], username: rawLogs[i][3], action: rawLogs[i][4], ipAddress: rawLogs[i][5], details: rawLogs[i][6] };
      actionOptions.add(String(item.action || ''));
      const searchable = [item.username, item.userType, item.action, item.details, item.ipAddress].join(' ').toLowerCase();
      if (query && !searchable.includes(query)) continue;
      if (actionFilter !== 'ALL' && String(item.action) !== actionFilter) continue;
      if (dateFrom && date < dateFrom) continue;
      if (dateTo && date > dateTo) continue;
      allLogs.push(item);
    }
    allLogs.reverse();
    return { success: true, accounts, logs: allLogs.slice(0, 500), actions: Array.from(actionOptions).sort() };
  } catch (e) {
    return { success: false, message: 'ค้นหาประวัติไม่สำเร็จ: ' + e.toString() };
  }
}

function revealAdminPassword(targetUsername, currentPassword, currentUserInfo, clientIp, targetType, targetRowIndex, targetTeam, targetRole) {
  try {
    const authUser = isAuthorizedUser_(currentUserInfo, 'Super Admin');
    if (!authUser || !currentUserInfo || currentUserInfo.role !== 'Super Admin') return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
    const accountName = String(authUser.username || '').trim();
    const attemptedPassword = String(currentPassword == null ? '' : currentPassword);
    const attempt = checkLoginAttempt_('ADMIN_REVEAL', accountName, clientIp);
    if (!attempt.allowed) return { success: false, message: 'ลองยืนยันหลายครั้งเกินไป กรุณารอ 10 นาทีแล้วลองใหม่' };
    if (!attemptedPassword || attemptedPassword.length > 256) {
      recordLoginFailure_(attempt);
      return { success: false, message: 'ยืนยันรหัสผ่านไม่สำเร็จ' };
    }
    const ss = getDatabase();
    const sheet = ss.getSheetByName('Admin_Users');
    if (!sheet) return { success: false, message: 'ไม่พบชีตบัญชีแอดมิน' };
    const rows = sheet.getDataRange().getValues();
    let verified = false;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim().toLowerCase() === accountName.toLowerCase()) {
        verified = adminPasswordMatches_(rows[i][1], attemptedPassword);
        break;
      }
    }
    if (!verified) {
      recordLoginFailure_(attempt);
      return { success: false, message: 'ยืนยันรหัสผ่านไม่สำเร็จ' };
    }
    CacheService.getScriptCache().remove(attempt.key);
    const target = String(targetUsername || '').trim();
    if (targetType === 'Employee') {
      const employeeSheet = ss.getSheetByName('vj mc all');
      const employeeRows = employeeSheet ? employeeSheet.getDataRange().getValues() : [];
      const rowIndex = Number(targetRowIndex);
      if (!employeeSheet || !Number.isInteger(rowIndex) || rowIndex < 2 || rowIndex > employeeRows.length) return { success: false, message: 'ไม่พบบัญชีพนักงานที่เลือก กรุณาค้นหาใหม่' };
      const headers = employeeRows[0].map(value => String(value || '').trim().toUpperCase());
      const idx = { name: headers.indexOf('NAME') >= 0 ? headers.indexOf('NAME') : 0, stage: headers.indexOf('STGE NAME') >= 0 ? headers.indexOf('STGE NAME') : 1, team: headers.indexOf('TEAM') >= 0 ? headers.indexOf('TEAM') : 2, role: headers.indexOf('ROLE') >= 0 ? headers.indexOf('ROLE') : 3, password: headers.indexOf('PASSWORD') >= 0 ? headers.indexOf('PASSWORD') : 6 };
      const row = employeeRows[rowIndex - 1];
      const stageName = String(row[idx.stage] || row[idx.name] || '').trim();
      const team = String(row[idx.team] || '');
      const role = String(row[idx.role] || 'Employee');
      if (stageName !== target || team !== String(targetTeam || '') || role !== String(targetRole || 'Employee')) return { success: false, message: 'ข้อมูลพนักงานเปลี่ยนแปลงแล้ว กรุณาค้นหาใหม่' };
      const savedPassword = String(row[idx.password] == null ? '' : row[idx.password]);
      if (!savedPassword) return { success: false, message: 'บัญชีนี้ยังไม่มีรหัสผ่าน' };
      if (/^SHA256\$/i.test(savedPassword)) return { success: false, message: 'รหัสเดิมเป็นค่า hash จึงแสดงกลับไม่ได้ กรุณาตั้งรหัสใหม่ก่อน' };
      logSystemAction_('Super Admin', accountName, 'REVEAL_EMPLOYEE_PASSWORD', clientIp, 'ดูรหัสผ่านพนักงาน: ' + target + ' / ' + team + ' / ' + role);
      return { success: true, password: savedPassword, username: target, type: 'Employee' };
    }
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim().toLowerCase() !== target.toLowerCase()) continue;
      const savedPassword = String(rows[i][1] == null ? '' : rows[i][1]);
      if (!savedPassword) return { success: false, message: 'บัญชีนี้ยังไม่มีรหัสผ่าน' };
      if (/^SHA256\$/i.test(savedPassword)) return { success: false, message: 'รหัสเดิมเป็นค่า hash จึงแสดงกลับไม่ได้ กรุณารีเซ็ตรหัสผ่านก่อน' };
      logSystemAction_('Super Admin', accountName, 'REVEAL_ADMIN_PASSWORD', clientIp, 'ดูรหัสผ่านบัญชี: ' + target);
      return { success: true, password: savedPassword, username: target, type: 'Admin' };
    }
    return { success: false, message: 'ไม่พบบัญชีแอดมินที่เลือก' };
  } catch (e) {
    return { success: false, message: 'ตรวจสอบรหัสผ่านไม่สำเร็จ' };
  }
}

function setUserPassword(targetType, targetUsername, newPassword, currentUserInfo, clientIp, targetRowIndex, targetTeam, targetRole) {
  try {
    const authUser = isAuthorizedUser_(currentUserInfo, 'Super Admin');
    if (!authUser || authUser.role !== 'Super Admin') return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
    const password = String(newPassword == null ? '' : newPassword);
    if (!isValidPasswordLength_(password)) return { success: false, message: 'รหัสผ่านใหม่ต้องมีความยาว 5–8 ตัวอักษร' };
    const username = String(targetUsername || '').trim();
    if (!username) return { success: false, message: 'ไม่พบบัญชีที่เลือก' };
    const ss = getDatabase();

    if (targetType !== 'Employee') {
      const adminSheet = ss.getSheetByName('Admin_Users');
      if (!adminSheet) return { success: false, message: 'ไม่พบชีตบัญชีแอดมิน' };
      const adminRows = adminSheet.getDataRange().getValues();
      const rowIndex = Number(targetRowIndex);
      if (!Number.isInteger(rowIndex) || rowIndex < 2 || rowIndex > adminRows.length || String(adminRows[rowIndex - 1][0] || '').trim().toLowerCase() !== username.toLowerCase()) return { success: false, message: 'บัญชีเปลี่ยนแปลงแล้ว กรุณาค้นหาใหม่' };
      adminSheet.getRange(rowIndex, 2).setValue(password);
      const targetAdmin = String(adminRows[rowIndex - 1][0] || '').trim();
      if (targetAdmin !== authUser.username) revokeUserSessions_('Admin', targetAdmin);
      logSystemAction_('Super Admin', authUser.username, 'SET_ADMIN_PASSWORD', clientIp, 'ตั้งรหัสผ่านบัญชี: ' + username);
      return { success: true, message: 'ตั้งรหัสผ่านบัญชีแอดมินเรียบร้อยแล้ว' };
    }

    const employeeSheet = ss.getSheetByName('vj mc all');
    if (!employeeSheet) return { success: false, message: 'ไม่พบชีตพนักงาน' };
    const employeeRows = employeeSheet.getDataRange().getValues();
    const rowIndex = Number(targetRowIndex);
    if (!Number.isInteger(rowIndex) || rowIndex < 2 || rowIndex > employeeRows.length) return { success: false, message: 'ไม่พบบัญชีพนักงานที่เลือก กรุณาค้นหาใหม่' };
    const headers = employeeRows[0].map(value => String(value || '').trim().toUpperCase());
    const idx = { name: headers.indexOf('NAME') >= 0 ? headers.indexOf('NAME') : 0, stage: headers.indexOf('STGE NAME') >= 0 ? headers.indexOf('STGE NAME') : 1, team: headers.indexOf('TEAM') >= 0 ? headers.indexOf('TEAM') : 2, role: headers.indexOf('ROLE') >= 0 ? headers.indexOf('ROLE') : 3, password: headers.indexOf('PASSWORD') >= 0 ? headers.indexOf('PASSWORD') : 6 };
    const row = employeeRows[rowIndex - 1];
    const stageName = String(row[idx.stage] || row[idx.name] || '').trim();
    const team = String(row[idx.team] || '');
    const role = String(row[idx.role] || 'Employee');
    if (stageName !== username || team !== String(targetTeam || '') || role !== String(targetRole || 'Employee')) return { success: false, message: 'ข้อมูลพนักงานเปลี่ยนแปลงแล้ว กรุณาค้นหาใหม่' };
    // Source roster first, then the database; a failed source write leaves both unchanged.
    const passwordResult = applyRosterMemberChange_({ stgeName: stageName, team: team, role: role }, { password: password });
    if (!passwordResult.success) return passwordResult;
    revokeUserSessions_('Employee', stageName);
    logSystemAction_('Super Admin', authUser.username, 'SET_EMPLOYEE_PASSWORD', clientIp, 'ตั้งรหัสผ่านพนักงาน: ' + username + ' / ' + team + ' / ' + role);
    return { success: true, message: 'ตั้งรหัสผ่านพนักงานเรียบร้อยแล้ว' };
  } catch (e) {
    return { success: false, message: 'ตั้งรหัสผ่านไม่สำเร็จ: ' + e.toString() };
  }
}

function logSystemAction_(userType, username, action, ip, details) {
  try {
    const ss = getDatabase();
    logSystemAction_Direct_(ss, userType, username, action, ip, details);
  } catch (e) {}
}

function logSystemAction_Direct_(spreadsheetObj, userType, username, action, ip, details) {
  try {
    const sheet = spreadsheetObj.getSheetByName('System_Logs');
    if (sheet) {
      const logId = 'LOG-' + Utilities.getUuid().substring(0, 8).toUpperCase();
      const timestamp = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
      sheet.appendRow([logId, timestamp, userType || 'Unknown', username || 'Anonymous', action, ip || '-', details || ''].map(safeLogCellText_));
    }
    // Every change made through the app is logged, so this keeps cached pages fresh.
    if (!/^(LOGIN|LOGOUT|VIEW_AS|REVEAL_|TEST_EMAIL|BACKUP|REVOKE_SESSION)/.test(String(action || ''))) bumpDataVersion_();
  } catch (e) {}
}

// Log values can come from unauthenticated input (for example a login username).
// Keep them as plain text so Sheets never evaluates them as a formula.
function safeLogCellText_(value) {
  const text = String(value == null ? '' : value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, 1000);
  return /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
}

function formatDateString(val) {
  if (!val) return '-';
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
  }
  return String(val);
}

// Attendance dates are Date cells in Sheets; show only the day (no 00:00:00).
function formatLogDate_(val) {
  if (!val) return '-';
  return attendanceDateKey_(val) || '-';
}

function formatDateOrTime(val) {
  if (!val) return '-';
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Bangkok', 'HH:mm:ss');
  }
  return String(val);
}

/**
 * ดึงรายการตำแหน่ง/บทบาทพนักงานทั้งหมดที่บันทึกไว้ในระบบ
 */
function getPositionsList(currentUser) {
  if (!isAuthorizedUser_(currentUser, 'HR')) return [];
  try {
    const prop = PropertiesService.getScriptProperties();
    let list = [];
    try { list = JSON.parse(prop.getProperty('MASTER_POSITIONS') || '[]'); } catch (e) {}
    const sheet = getDatabase().getSheetByName('Positions');
    if (sheet && sheet.getLastRow() > 1) list = list.concat(sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues().flat());
    const unique = Array.from(new Set(list.map(value => String(value || '').trim()).filter(Boolean)));
    if (unique.length) return unique.sort((a, b) => a.localeCompare(b));
  } catch (e) {}
  return ['VJ', 'MC', 'HR'];
}

function getTeamsList(currentUser) {
  try {
    if (!isAuthorizedUser_(currentUser, 'HR')) return [];
    syncTeamPositionMasters_(getDatabase());
    const sheet = getDatabase().getSheetByName('Teams');
    if (!sheet || sheet.getLastRow() < 2) return [];
    return sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues().flat().map(value => String(value || '').trim()).filter(Boolean);
  } catch (e) { return []; }
}

/**
 * บันทึกรายการตำแหน่ง/บทบาทพนักงานลงฐานข้อมูลถาวร
 */
function savePositionsList(positionsArray, currentUser, clientIp) {
  try {
    const authUser = isAuthorizedUser_(currentUser, 'Admin');
    if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
    if (!Array.isArray(positionsArray)) {
      return { success: false, message: 'รูปแบบข้อมูลตำแหน่งไม่ถูกต้อง' };
    }
    
    const cleanPositions = Array.from(new Set(positionsArray.map(value => String(value || '').trim()).filter(value => value && value.length <= 100)));
    if (cleanPositions.length > 500) return { success: false, message: 'มีตำแหน่งมากเกินไป (สูงสุด 500 รายการ)' };
    syncTeamPositionMasters_(getDatabase(), [], [], true, cleanPositions);
    
    // บันทึก Audit Log
    logSystemAction_('Admin', currentUser ? (currentUser.name || currentUser.username) : 'ADMIN', 'UPDATE_POSITIONS', clientIp, 'บันทึกรายการตำแหน่ง: ' + cleanPositions.join(', '));
    
    return { success: true, message: 'บันทึกรายการตำแหน่งพนักงานลงฐานข้อมูลเรียบร้อยแล้ว' };
  } catch (e) {
    return { success: false, message: 'เกิดข้อผิดพลาดในการบันทึกตำแหน่ง: ' + e.toString() };
  }
}

/**
 * ============================================================================
 * Leave, holidays, work days, attendance exceptions, backups and e-mail alerts
 * ============================================================================
 */
const LEAVE_SHEET_ = 'Leave_Requests';
const LEAVE_HEADERS_ = ['LeaveID', 'EmployeeID', 'StageName', 'Team', 'LeaveType', 'StartDate', 'EndDate', 'Portion', 'Days', 'Reason', 'Status', 'RequestedBy', 'RequestedAt', 'ReviewedBy', 'ReviewedAt', 'ReviewNote'];
const HOLIDAY_SHEET_ = 'Holidays';
const HOLIDAY_HEADERS_ = ['Date', 'Name', 'Team', 'CreatedBy', 'CreatedAt'];
const SCHEDULE_SHEET_ = 'Employee_Schedules';
const SCHEDULE_HEADERS_ = ['EmployeeID', 'StageName', 'Team', 'WorkDays', 'UpdatedBy', 'UpdatedAt'];
const LEAVE_TYPES_ = [
  { code: 'SICK', label: 'ลาป่วย', defaultQuota: 30 },
  { code: 'PERSONAL', label: 'ลากิจ', defaultQuota: 6 },
  { code: 'VACATION', label: 'ลาพักร้อน', defaultQuota: 6 },
  { code: 'OTHER', label: 'ลาอื่น ๆ', defaultQuota: 0 }
];
const DEFAULT_WORK_DAYS_ = '1,2,3,4,5,6'; // ISO weekday numbers: 1 = Monday ... 7 = Sunday
const NOTIFY_SETTINGS_KEY_ = 'NOTIFY_SETTINGS_V1';
const BACKUP_PREFIX_ = 'ACE_Attendance_Backup_';

function nowText_() { return Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss'); }
function todayKey_() { return Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd'); }
function dateFromKey_(key) { const p = String(key).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
function keyFromUtcDate_(date) { return date.getUTCFullYear() + '-' + String(date.getUTCMonth() + 1).padStart(2, '0') + '-' + String(date.getUTCDate()).padStart(2, '0'); }
function addDaysToKey_(key, days) { const d = dateFromKey_(key); d.setUTCDate(d.getUTCDate() + days); return keyFromUtcDate_(d); }
function isoWeekday_(key) { return dateFromKey_(key).getUTCDay() || 7; }
function monthLastDay_(yearMonth) { const p = yearMonth.split('-').map(Number); return keyFromUtcDate_(new Date(Date.UTC(p[0], p[1], 0))); }

function normalizeWorkDays_(value) {
  const days = String(value == null ? '' : value).split(/[^0-9]+/).map(Number).filter(n => n >= 1 && n <= 7);
  return Array.from(new Set(days)).sort().join(',');
}

// Creates the sheet with its header when missing, and adds any missing header columns.
function ensureSheetWithHeaders_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    return sheet;
  }
  headers.forEach(header => ensureColumnHeader(sheet, header));
  return sheet;
}

function appendTextRow_(sheet, values) {
  const row = sheet.getLastRow() + 1;
  const range = sheet.getRange(row, 1, 1, values.length);
  range.setNumberFormat('@');
  range.setValues([values.map(value => (typeof value === 'number' ? String(value) : safeImportCellText_(value)))]);
  bumpDataVersion_();
  return row;
}

function sheetObjects_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getDataRange().getValues();
  const headers = rows[0].map(value => String(value || '').trim());
  return rows.slice(1).map(function(row, index) {
    const item = { _row: index + 2 };
    headers.forEach(function(header, column) { if (header) item[header] = row[column]; });
    return item;
  });
}

function setSheetCell_(sheet, rowNumber, header, value) {
  const column = ensureColumnHeader(sheet, header) + 1;
  const range = sheet.getRange(rowNumber, column);
  range.setNumberFormat('@');
  range.setValue(typeof value === 'number' ? String(value) : safeImportCellText_(value));
  bumpDataVersion_();
}

// --------------------------- Work days and holidays -------------------------

function getTeamWorkDaysMap_(ss) {
  const map = {};
  const sheet = ss.getSheetByName('Shift_Settings');
  if (!sheet || sheet.getLastRow() < 2) return map;
  const rows = sheet.getDataRange().getValues();
  const headers = rows[0].map(value => String(value || '').trim().toUpperCase());
  const workDaysIdx = headers.indexOf('WORK_DAYS');
  for (let i = 1; i < rows.length; i++) {
    const team = String(rows[i][0] || '').trim();
    if (!team) continue;
    map[team.toUpperCase()] = {
      workDays: workDaysIdx >= 0 ? normalizeWorkDays_(rows[i][workDaysIdx]) : '',
      workStart: normalizeImportTime_(formatDateOrTime(rows[i][1])) || '',
      workEnd: normalizeImportTime_(formatDateOrTime(rows[i][2])) || ''
    };
  }
  return map;
}

function getEmployeeScheduleMap_(ss) {
  const map = {};
  sheetObjects_(ss.getSheetByName(SCHEDULE_SHEET_)).forEach(function(item) {
    const key = String(item.EmployeeID || '').trim().toUpperCase();
    const workDays = normalizeWorkDays_(item.WorkDays);
    if (key && workDays) map[key] = workDays;
  });
  return map;
}

function resolveWorkDays_(person, teamMap, scheduleMap) {
  const own = scheduleMap[String(person.employeeId || '').toUpperCase()];
  if (own) return own;
  const team = teamMap[String(person.team || '').toUpperCase()];
  if (team && team.workDays) return team.workDays;
  const fallback = teamMap.DEFAULT;
  return (fallback && fallback.workDays) || DEFAULT_WORK_DAYS_;
}

function saveEmployeeWorkDays_(ss, employeeId, stageName, team, workDays, updatedBy) {
  const id = String(employeeId || '').trim();
  if (!id) return;
  bumpDataVersion_();
  const days = normalizeWorkDays_(workDays);
  const sheet = ensureSheetWithHeaders_(ss, SCHEDULE_SHEET_, SCHEDULE_HEADERS_);
  const existing = sheetObjects_(sheet).filter(item => String(item.EmployeeID || '').trim().toUpperCase() === id.toUpperCase());
  if (!days) {
    existing.reverse().forEach(item => sheet.deleteRow(item._row));
    return;
  }
  if (existing.length) {
    setSheetCell_(sheet, existing[0]._row, 'StageName', stageName);
    setSheetCell_(sheet, existing[0]._row, 'Team', team);
    setSheetCell_(sheet, existing[0]._row, 'WorkDays', days);
    setSheetCell_(sheet, existing[0]._row, 'UpdatedBy', updatedBy);
    setSheetCell_(sheet, existing[0]._row, 'UpdatedAt', nowText_());
  } else {
    appendTextRow_(sheet, [id, stageName, team, days, updatedBy, nowText_()]);
  }
}

function readHolidays_(ss) {
  return sheetObjects_(ss.getSheetByName(HOLIDAY_SHEET_)).map(function(item) {
    return { row: item._row, date: attendanceDateKey_(item.Date), name: String(item.Name || ''), team: String(item.Team || 'ALL').trim() || 'ALL', createdBy: String(item.CreatedBy || '') };
  }).filter(item => /^\d{4}-\d{2}-\d{2}$/.test(item.date));
}

function holidayLookup_(holidays) {
  const map = {};
  holidays.forEach(function(item) {
    if (!map[item.date]) map[item.date] = [];
    map[item.date].push(item);
  });
  return function(dateKey, team) {
    const list = map[dateKey] || [];
    for (let i = 0; i < list.length; i++) {
      if (list[i].team.toUpperCase() === 'ALL' || list[i].team.toUpperCase() === String(team || '').toUpperCase()) return list[i];
    }
    return null;
  };
}

function getHolidays(year, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'HR') && !isAuthorizedUser_(currentUser, 'Employee')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล', holidays: [] };
  const y = String(year || '').trim();
  if (!/^\d{4}$/.test(y)) return { success: false, message: 'ปีไม่ถูกต้อง', holidays: [] };
  const holidays = readHolidays_(getDatabase()).filter(item => item.date.slice(0, 4) === y).sort((a, b) => a.date.localeCompare(b.date));
  return { success: true, holidays: holidays };
}

function saveHoliday(item, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  item = item || {};
  const date = normalizeImportDate_(item.date);
  const name = String(item.name || '').trim();
  const team = String(item.team || 'ALL').trim() || 'ALL';
  if (!date) return { success: false, message: 'กรุณาเลือกวันที่ให้ถูกต้อง' };
  if (!name || name.length > 150 || team.length > 150) return { success: false, message: 'กรุณาระบุชื่อวันหยุด (ไม่เกิน 150 ตัวอักษร)' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ensureSheetWithHeaders_(ss, HOLIDAY_SHEET_, HOLIDAY_HEADERS_);
    if (readHolidays_(ss).some(h => h.date === date && h.team.toUpperCase() === team.toUpperCase())) return { success: false, message: 'มีวันหยุดวันนี้สำหรับกลุ่มนี้อยู่แล้ว' };
    appendTextRow_(sheet, [date, name, team, authUser.name || authUser.username, nowText_()]);
    logSystemAction_('Admin', authUser.name, 'ADD_HOLIDAY', clientIp, date + ' ' + name + ' (' + team + ')');
    return { success: true, message: 'เพิ่มวันหยุด ' + name + ' (' + date + ') แล้ว' };
  } catch (e) {
    return { success: false, message: 'ดำเนินการไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

function deleteHoliday(date, team, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const key = normalizeImportDate_(date);
  const group = String(team || 'ALL').trim() || 'ALL';
  if (!key) return { success: false, message: 'วันที่ไม่ถูกต้อง' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ss.getSheetByName(HOLIDAY_SHEET_);
    const matches = readHolidays_(ss).filter(h => h.date === key && h.team.toUpperCase() === group.toUpperCase());
    if (!sheet || !matches.length) return { success: false, message: 'ไม่พบวันหยุดที่เลือก' };
    matches.sort((a, b) => b.row - a.row).forEach(h => sheet.deleteRow(h.row));
    bumpDataVersion_();
    logSystemAction_('Admin', authUser.name, 'DELETE_HOLIDAY', clientIp, key + ' (' + group + ')');
    return { success: true, message: 'ลบวันหยุดแล้ว' };
  } catch (e) {
    return { success: false, message: 'ดำเนินการไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------- Holidays per team -----------------------------
// Same Holidays sheet as above (one row per date and team), so everything that reads holidays follows.
const TEAM_HOLIDAY_MAX_DAYS_ = 62;

// Teams that can get their own holidays: the shift settings plus any team on the active roster.
function holidayTeams_(ss, roster) {
  const teams = {};
  const add = function(name) {
    const team = String(name || '').trim();
    if (team && ['ALL', 'DEFAULT'].indexOf(team.toUpperCase()) < 0 && !teams[team.toUpperCase()]) teams[team.toUpperCase()] = team;
  };
  const shifts = ss.getSheetByName('Shift_Settings');
  if (shifts && shifts.getLastRow() > 1) shifts.getDataRange().getValues().slice(1).forEach(row => add(row[0]));
  roster.forEach(p => add(p.team));
  return teams;
}

// One entry per team: weekly work days, people, and the year's holidays that apply to that team only.
function getTeamHolidays(year, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'HR')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const y = String(year || '').trim();
  if (!/^\d{4}$/.test(y)) return { success: false, message: 'ปีไม่ถูกต้อง' };
  try {
    const ss = getDatabase();
    const roster = readActiveRoster_(ss);
    const teams = holidayTeams_(ss, roster);
    const holidays = readHolidays_(ss).filter(h => h.date.slice(0, 4) === y).sort((a, b) => a.date.localeCompare(b.date));
    // A team that was renamed or removed still shows its holidays, so they can be deleted.
    holidays.forEach(h => { const key = h.team.toUpperCase(); if (key !== 'ALL' && !teams[key]) teams[key] = h.team; });
    const teamMap = getTeamWorkDaysMap_(ss);
    const people = {};
    roster.forEach(p => { const key = p.team.toUpperCase(); people[key] = (people[key] || 0) + 1; });
    const list = key => holidays.filter(h => h.team.toUpperCase() === key).map(h => ({ date: h.date, name: h.name }));
    return { success: true, year: y, today: todayKey_(), all: list('ALL'),
      teams: Object.keys(teams).sort((a, b) => a.localeCompare(b)).map(key => ({ team: teams[key], people: people[key] || 0,
        workDays: resolveWorkDays_({ team: key }, teamMap, {}), holidays: list(key) })) };
  } catch (e) {
    return { success: false, message: 'โหลดวันหยุดไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  }
}

// Adds one holiday (a day or a range) for several teams at once. item: { from, to, name, teams: ['ALL'] or team names }.
// Days a team already has, on its own or through a holiday for every team, are skipped.
function saveTeamHolidays(item, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  item = item || {};
  const from = normalizeImportDate_(item.from);
  const to = item.to ? normalizeImportDate_(item.to) : from;
  const name = String(item.name || '').trim();
  if (!from || !to) return { success: false, message: 'กรุณาเลือกวันที่ให้ถูกต้อง' };
  if (to < from) return { success: false, message: 'วันสุดท้ายต้องไม่อยู่ก่อนวันแรก' };
  if (!name || name.length > 150) return { success: false, message: 'กรุณาระบุชื่อวันหยุด (ไม่เกิน 150 ตัวอักษร)' };
  const dates = [];
  for (let key = from; key <= to && dates.length <= TEAM_HOLIDAY_MAX_DAYS_; key = addDaysToKey_(key, 1)) dates.push(key);
  if (dates.length > TEAM_HOLIDAY_MAX_DAYS_) return { success: false, message: 'เพิ่มได้ครั้งละไม่เกิน ' + TEAM_HOLIDAY_MAX_DAYS_ + ' วัน' };
  const asked = Array.isArray(item.teams) ? item.teams.map(t => String(t || '').trim()).filter(Boolean) : [];
  if (!asked.length) return { success: false, message: 'กรุณาเลือกทีมอย่างน้อย 1 ทีม' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    let teams = ['ALL'];
    if (!asked.some(t => t.toUpperCase() === 'ALL')) {
      const known = holidayTeams_(ss, readActiveRoster_(ss));
      const unknown = asked.filter(t => !known[t.toUpperCase()]);
      if (unknown.length) return { success: false, message: 'ไม่พบทีม ' + unknown[0].slice(0, 100) };
      teams = Array.from(new Set(asked.map(t => known[t.toUpperCase()])));
    }
    const sheet = ensureSheetWithHeaders_(ss, HOLIDAY_SHEET_, HOLIDAY_HEADERS_);
    const taken = {};
    readHolidays_(ss).forEach(h => { taken[h.date + '|' + h.team.toUpperCase()] = true; });
    const by = authUser.name || authUser.username, at = nowText_();
    const rows = [];
    teams.forEach(team => dates.forEach(function(date) {
      if (!taken[date + '|ALL'] && !taken[date + '|' + team.toUpperCase()]) rows.push([date, name, team, by, at]);
    }));
    const skipped = teams.length * dates.length - rows.length;
    if (!rows.length) return { success: false, message: 'ทีมที่เลือกมีวันหยุดในวันนั้นอยู่แล้ว' };
    const range = sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, HOLIDAY_HEADERS_.length);
    range.setNumberFormat('@');
    range.setValues(rows.map(row => row.map(safeImportCellText_)));
    bumpDataVersion_();
    const days = from === to ? from : from + ' ถึง ' + to;
    logSystemAction_('Admin', authUser.name, 'ADD_HOLIDAY', clientIp, days + ' ' + name + ' (' + teams.join(', ') + ')');
    return { success: true, added: rows.length, skipped: skipped,
      message: 'เพิ่ม ' + name + ' (' + days + ') ให้ ' + (teams[0] === 'ALL' ? 'ทุกทีม' : teams.join(', ')) + ' แล้ว' + (skipped ? ' ข้าม ' + skipped + ' รายการที่เป็นวันหยุดอยู่แล้ว' : '') };
  } catch (e) {
    return { success: false, message: 'ดำเนินการไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

// Removes one named holiday of one team (or 'ALL') between two dates, as listed on the page.
function deleteTeamHolidays(item, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  item = item || {};
  const from = normalizeImportDate_(item.from), to = normalizeImportDate_(item.to || item.from);
  const team = String(item.team || '').trim().toUpperCase(), name = String(item.name || '');
  if (!from || !to || !team) return { success: false, message: 'ไม่พบวันหยุดที่เลือก' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ss.getSheetByName(HOLIDAY_SHEET_);
    const matches = readHolidays_(ss).filter(h => h.date >= from && h.date <= to && h.team.toUpperCase() === team && h.name === name);
    if (!sheet || !matches.length) return { success: false, message: 'ไม่พบวันหยุดที่เลือก' };
    matches.sort((a, b) => b.row - a.row).forEach(h => sheet.deleteRow(h.row));
    bumpDataVersion_();
    logSystemAction_('Admin', authUser.name, 'DELETE_HOLIDAY', clientIp, from + (to === from ? '' : ' ถึง ' + to) + ' ' + name + ' (' + matches[0].team + ')');
    return { success: true, message: 'ลบวันหยุดแล้ว' };
  } catch (e) {
    return { success: false, message: 'ดำเนินการไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

// --------------------------------- Roster -----------------------------------

function readActiveRoster_(ss, includeResigned) {
  const sheet = ss.getSheetByName('vj mc all');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getDataRange().getValues();
  const idx = rosterFieldIndexes_(rows[0]);
  const people = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const stage = String((idx.stgeName >= 0 ? row[idx.stgeName] : '') || (idx.fullName >= 0 ? row[idx.fullName] : '') || '').trim();
    if (!stage) continue;
    const employment = idx.employmentStatus >= 0 ? String(row[idx.employmentStatus] || 'Active').trim() : 'Active';
    if (employment === 'Resigned' && !includeResigned) continue;
    const startRaw = idx.workStart >= 0 ? row[idx.workStart] : '';
    const startKey = startRaw instanceof Date ? attendanceDateKey_(startRaw) : (normalizeImportDate_(String(startRaw || '').slice(0, 10)) || '');
    people.push({
      employeeId: idx.employeeId >= 0 ? String(row[idx.employeeId] || '').trim() : '',
      stgeName: stage,
      fullName: idx.fullName >= 0 ? String(row[idx.fullName] || '').trim() : '',
      team: idx.team >= 0 ? String(row[idx.team] || '').trim() || 'DEFAULT' : 'DEFAULT',
      role: idx.role >= 0 ? String(row[idx.role] || '').trim() || 'Employee' : 'Employee',
      startDate: startKey,
      resigned: employment === 'Resigned'
    });
  }
  return people;
}

function findRosterPersonForSession_(ss, session) {
  const people = readActiveRoster_(ss).filter(p => p.stgeName.toLowerCase() === String(session.stgeName || '').trim().toLowerCase());
  const byId = session.employeeId ? people.filter(p => p.employeeId && p.employeeId === session.employeeId) : [];
  if (byId.length === 1) return byId[0];
  const byTeam = people.filter(p => !session.team || p.team.toLowerCase() === String(session.team).trim().toLowerCase());
  return byTeam.length === 1 ? byTeam[0] : null;
}

// --------------------------------- Leave ------------------------------------

function leaveTypeByCode_(code) { return LEAVE_TYPES_.find(type => type.code === String(code || '').toUpperCase()) || null; }

function getLeaveQuotas_() {
  let saved = {};
  try { saved = JSON.parse(PropertiesService.getScriptProperties().getProperty('LEAVE_QUOTAS_V1') || '{}'); } catch (e) {}
  const quotas = {};
  LEAVE_TYPES_.forEach(type => { const value = Number(saved[type.code]); quotas[type.code] = isFinite(value) && value >= 0 ? value : type.defaultQuota; });
  return quotas;
}

function readLeaves_(ss) {
  return sheetObjects_(ss.getSheetByName(LEAVE_SHEET_)).map(function(item) {
    return {
      row: item._row,
      leaveId: String(item.LeaveID || ''),
      employeeId: String(item.EmployeeID || '').trim(),
      stgeName: String(item.StageName || '').trim(),
      team: String(item.Team || '').trim(),
      type: String(item.LeaveType || '').toUpperCase(),
      typeLabel: (leaveTypeByCode_(item.LeaveType) || { label: String(item.LeaveType || '') }).label,
      startDate: attendanceDateKey_(item.StartDate),
      endDate: attendanceDateKey_(item.EndDate),
      portion: String(item.Portion || 'FULL').toUpperCase(),
      days: Number(item.Days) || 0,
      reason: String(item.Reason || ''),
      status: String(item.Status || 'Pending'),
      requestedBy: String(item.RequestedBy || ''),
      requestedAt: formatDateString(item.RequestedAt),
      reviewedBy: String(item.ReviewedBy || ''),
      reviewedAt: item.ReviewedAt ? formatDateString(item.ReviewedAt) : '',
      reviewNote: String(item.ReviewNote || '')
    };
  }).filter(item => item.leaveId);
}

function leaveBelongsTo_(leave, person) {
  if (leave.employeeId && person.employeeId) return leave.employeeId.toUpperCase() === person.employeeId.toUpperCase();
  return leave.stgeName.toLowerCase() === person.stgeName.toLowerCase() && leave.team.toLowerCase() === person.team.toLowerCase();
}

// Work days (after holidays) a leave covers for this person; half days count 0.5.
function countLeaveDays_(person, startDate, endDate, portion, context) {
  const workDays = resolveWorkDays_(person, context.teamMap, context.scheduleMap).split(',');
  let days = 0;
  for (let key = startDate; key <= endDate; key = addDaysToKey_(key, 1)) {
    if (workDays.indexOf(String(isoWeekday_(key))) < 0) continue;
    if (context.isHoliday(key, person.team)) continue;
    days += 1;
  }
  return portion === 'FULL' ? days : days * 0.5;
}

function leaveContext_(ss) {
  return { teamMap: getTeamWorkDaysMap_(ss), scheduleMap: getEmployeeScheduleMap_(ss), isHoliday: holidayLookup_(readHolidays_(ss)) };
}

function leaveBalances_(person, leaves, year) {
  const quotas = getLeaveQuotas_();
  return LEAVE_TYPES_.map(function(type) {
    let used = 0, pending = 0;
    leaves.forEach(function(leave) {
      if (leave.type !== type.code || leave.startDate.slice(0, 4) !== String(year) || !leaveBelongsTo_(leave, person)) return;
      if (leave.status === 'Approved') used += leave.days;
      else if (leave.status === 'Pending') pending += leave.days;
    });
    const quota = quotas[type.code];
    return { code: type.code, label: type.label, quota: quota, used: used, pending: pending, remaining: quota > 0 ? Math.max(0, quota - used - pending) : null };
  });
}

function getLeaveOptions(currentUser) {
  if (!isAuthorizedUser_(currentUser, 'HR') && !isAuthorizedUser_(currentUser, 'Employee')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const quotas = getLeaveQuotas_();
  return { success: true, types: LEAVE_TYPES_.map(type => ({ code: type.code, label: type.label, quota: quotas[type.code] })) };
}

function saveLeaveQuotas(quotas, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const output = {};
  for (let i = 0; i < LEAVE_TYPES_.length; i++) {
    const code = LEAVE_TYPES_[i].code;
    const value = Number(quotas && quotas[code]);
    if (!isFinite(value) || value < 0 || value > 365 || Math.round(value * 2) !== value * 2) return { success: false, message: 'โควตา ' + LEAVE_TYPES_[i].label + ' ต้องเป็น 0–365 วัน (ทีละครึ่งวัน)' };
    output[code] = value;
  }
  PropertiesService.getScriptProperties().setProperty('LEAVE_QUOTAS_V1', JSON.stringify(output));
  logSystemAction_('Admin', authUser.name, 'UPDATE_LEAVE_QUOTAS', clientIp, JSON.stringify(output));
  return { success: true, message: 'บันทึกโควตาวันลาแล้ว (0 = ไม่จำกัด)' };
}

function submitLeaveRequest(request, currentUser, clientIp) {
  const adminUser = isAuthorizedUser_(currentUser, 'HR');
  const employeeSession = isAuthorizedUser_(currentUser, 'Employee');
  if (!adminUser && !employeeSession) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  request = request || {};
  const type = leaveTypeByCode_(request.type);
  const startDate = normalizeImportDate_(request.startDate);
  const endDate = normalizeImportDate_(request.endDate || request.startDate);
  const portion = ['FULL', 'AM', 'PM'].indexOf(String(request.portion || 'FULL').toUpperCase()) >= 0 ? String(request.portion || 'FULL').toUpperCase() : '';
  const reason = String(request.reason || '').trim();
  if (!type) return { success: false, message: 'กรุณาเลือกประเภทการลา' };
  if (!startDate || !endDate || endDate < startDate) return { success: false, message: 'กรุณาเลือกวันที่เริ่มและสิ้นสุดให้ถูกต้อง' };
  if (!portion || (portion !== 'FULL' && startDate !== endDate)) return { success: false, message: 'ลาครึ่งวันได้เฉพาะการลาวันเดียว' };
  if (reason.length > 500) return { success: false, message: 'เหตุผลยาวเกิน 500 ตัวอักษร' };
  const today = todayKey_();
  if (startDate < addDaysToKey_(today, -60) || endDate > addDaysToKey_(today, 366) || addDaysToKey_(startDate, 60) < endDate) return { success: false, message: 'ช่วงวันลาต้องไม่เกิน 60 วัน และอยู่ในช่วง 60 วันย้อนหลังถึง 1 ปีข้างหน้า' };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  let notify = null;
  try {
    const ss = getDatabase();
    let person = null;
    if (employeeSession) {
      person = findRosterPersonForSession_(ss, employeeSession);
      if (!person) return { success: false, message: 'ไม่สามารถยืนยันข้อมูลพนักงานได้ กรุณาออกจากระบบแล้วเข้าใหม่' };
    } else {
      const roster = readActiveRoster_(ss);
      const ident = rosterMemberIdentity_(request);
      const matches = roster.filter(p => (ident.employeeId ? p.employeeId === ident.employeeId : (p.stgeName.toLowerCase() === ident.stgeName.toLowerCase() && (!ident.team || p.team.toLowerCase() === ident.team.toLowerCase()))));
      if (matches.length !== 1) return { success: false, message: 'กรุณาเลือกพนักงานจากรายชื่อ (ระบุทีมหากชื่อซ้ำ)' };
      person = matches[0];
    }
    const context = leaveContext_(ss);
    const days = countLeaveDays_(person, startDate, endDate, portion, context);
    if (days <= 0) return { success: false, message: 'ช่วงที่เลือกไม่มีวันทำงาน (เป็นวันหยุดทั้งหมด)' };

    const leaves = readLeaves_(ss);
    const overlap = leaves.find(l => leaveBelongsTo_(l, person) && (l.status === 'Pending' || l.status === 'Approved') && l.startDate <= endDate && l.endDate >= startDate &&
      !(startDate === endDate && l.startDate === l.endDate && portion !== 'FULL' && l.portion !== 'FULL' && portion !== l.portion));
    if (overlap) return { success: false, message: 'มีคำขอลาช่วงนี้อยู่แล้ว (' + overlap.startDate + (overlap.endDate !== overlap.startDate ? ' ถึง ' + overlap.endDate : '') + ' ' + overlap.status + ')' };

    const balance = leaveBalances_(person, leaves, startDate.slice(0, 4)).find(b => b.code === type.code);
    if (employeeSession && balance.quota > 0 && balance.used + balance.pending + days > balance.quota) {
      return { success: false, message: type.label + ' เหลือ ' + balance.remaining + ' วัน แต่ขอ ' + days + ' วัน กรุณาติดต่อผู้ดูแล' };
    }

    const sheet = ensureSheetWithHeaders_(ss, LEAVE_SHEET_, LEAVE_HEADERS_);
    const leaveId = 'LV-' + Utilities.getUuid().substring(0, 8).toUpperCase();
    const actor = employeeSession ? person.stgeName : (adminUser.name || adminUser.username);
    const status = adminUser ? 'Approved' : 'Pending';
    appendTextRow_(sheet, [leaveId, person.employeeId, person.stgeName, person.team, type.code, startDate, endDate, portion, days, reason, status, actor, nowText_(),
      adminUser ? actor : '', adminUser ? nowText_() : '', adminUser ? 'บันทึกโดยผู้ดูแล' : '']);
    logSystemAction_(employeeSession ? 'Employee' : 'Admin', actor, 'CREATE_LEAVE', clientIp, leaveId + ' ' + person.stgeName + ' ' + type.label + ' ' + startDate + (endDate !== startDate ? '..' + endDate : '') + ' ' + days + ' วัน');
    if (employeeSession) notify = { person: person, type: type, startDate: startDate, endDate: endDate, days: days, reason: reason, portion: portion };
    const overQuota = balance.quota > 0 && balance.used + balance.pending + days > balance.quota;
    return { success: true, leaveId: leaveId, message: (adminUser ? 'บันทึกการลา (อนุมัติแล้ว) ' : 'ส่งคำขอลาแล้ว รอผู้ดูแลอนุมัติ ') + days + ' วัน' + (overQuota ? ' (เกินโควตา ' + type.label + ')' : '') };
  } catch (e) {
    return { success: false, message: 'บันทึกการลาไม่สำเร็จ: ' + e.toString() };
  } finally {
    lock.releaseLock();
    if (notify) notifyLeaveRequested_(notify);
  }
}

function getMyLeaveRequests(year, currentUser) {
  const session = isAuthorizedUser_(currentUser, 'Employee');
  if (!session) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const y = /^\d{4}$/.test(String(year || '')) ? String(year) : todayKey_().slice(0, 4);
  const ss = getDatabase();
  const person = findRosterPersonForSession_(ss, session);
  if (!person) return { success: false, message: 'ไม่สามารถยืนยันข้อมูลพนักงานได้ กรุณาออกจากระบบแล้วเข้าใหม่' };
  const leaves = readLeaves_(ss);
  const mine = leaves.filter(l => leaveBelongsTo_(l, person) && (l.startDate.slice(0, 4) === y || l.endDate.slice(0, 4) === y))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  return { success: true, year: y, leaves: mine.map(stripRow_), balances: leaveBalances_(person, leaves, y) };
}

function stripRow_(item) { const copy = Object.assign({}, item); delete copy.row; return copy; }

function getLeaveRequests(filter, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'HR')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล', leaves: [] };
  filter = filter || {};
  const period = String(filter.period || '').trim();
  const status = String(filter.status || 'ALL');
  const team = String(filter.team || 'ALL');
  const leaves = readLeaves_(getDatabase()).filter(function(l) {
    if (/^\d{4}-\d{2}$/.test(period) && !(l.startDate.slice(0, 7) <= period && l.endDate.slice(0, 7) >= period)) return false;
    if (/^\d{4}$/.test(period) && !(l.startDate.slice(0, 4) <= period && l.endDate.slice(0, 4) >= period)) return false;
    if (status !== 'ALL' && l.status !== status) return false;
    if (team !== 'ALL' && l.team.toLowerCase() !== team.toLowerCase()) return false;
    return true;
  }).sort((a, b) => (a.status === 'Pending' ? 0 : 1) - (b.status === 'Pending' ? 0 : 1) || b.startDate.localeCompare(a.startDate));
  return { success: true, leaves: leaves.map(stripRow_), pending: leaves.filter(l => l.status === 'Pending').length };
}

function reviewLeaveRequest(leaveId, decision, note, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  if (decision !== 'Approved' && decision !== 'Rejected') return { success: false, message: 'ผลการพิจารณาไม่ถูกต้อง' };
  const reviewNote = String(note || '').trim();
  if (reviewNote.length > 500) return { success: false, message: 'หมายเหตุยาวเกิน 500 ตัวอักษร' };
  let lineNotice = null;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ss.getSheetByName(LEAVE_SHEET_);
    const leave = readLeaves_(ss).find(l => l.leaveId === String(leaveId || ''));
    if (!sheet || !leave) return { success: false, message: 'ไม่พบคำขอลา' };
    if (leave.status !== 'Pending') return { success: false, message: 'คำขอนี้ถูกพิจารณาไปแล้ว (' + leave.status + ')' };
    setSheetCell_(sheet, leave.row, 'Status', decision);
    setSheetCell_(sheet, leave.row, 'ReviewedBy', authUser.name || authUser.username);
    setSheetCell_(sheet, leave.row, 'ReviewedAt', nowText_());
    setSheetCell_(sheet, leave.row, 'ReviewNote', reviewNote);
    logSystemAction_('Admin', authUser.name, decision === 'Approved' ? 'APPROVE_LEAVE' : 'REJECT_LEAVE', clientIp, leave.leaveId + ' ' + leave.stgeName + ' ' + leave.startDate);
    lineNotice = { person: leave, title: 'คำขอลาของคุณ' + (decision === 'Approved' ? 'ได้รับอนุมัติ ✅' : 'ไม่ได้รับอนุมัติ'),
      body: leave.typeLabel + ' ' + leave.startDate + (leave.endDate !== leave.startDate ? ' ถึง ' + leave.endDate : '') + ' (' + leave.days + ' วัน)' + (reviewNote ? '\nหมายเหตุ: ' + reviewNote : '') };
    return { success: true, message: (decision === 'Approved' ? 'อนุมัติ' : 'ไม่อนุมัติ') + 'การลาของ ' + leave.stgeName + ' แล้ว' };
  } catch (e) {
    return { success: false, message: 'ดำเนินการไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
    if (lineNotice && typeof aceLineNotifyPerson_ === 'function') aceLineNotifyPerson_(lineNotice.person, 'LEAVE_DECIDED', lineNotice.title, lineNotice.body);
  }
}

function cancelLeaveRequest(leaveId, currentUser, clientIp) {
  const adminUser = isAuthorizedUser_(currentUser, 'HR');
  const employeeSession = isAuthorizedUser_(currentUser, 'Employee');
  if (!adminUser && !employeeSession) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ss.getSheetByName(LEAVE_SHEET_);
    const leave = readLeaves_(ss).find(l => l.leaveId === String(leaveId || ''));
    if (!sheet || !leave) return { success: false, message: 'ไม่พบคำขอลา' };
    if (employeeSession) {
      const person = findRosterPersonForSession_(ss, employeeSession);
      if (!person || !leaveBelongsTo_(leave, person)) return { success: false, message: 'ไม่พบคำขอลา' };
      if (leave.status !== 'Pending') return { success: false, message: 'ยกเลิกได้เฉพาะคำขอที่รออนุมัติ หากอนุมัติแล้วกรุณาติดต่อผู้ดูแล' };
    } else if (leave.status === 'Cancelled' || leave.status === 'Rejected') {
      return { success: false, message: 'คำขอนี้ไม่ได้อยู่ในสถานะที่ยกเลิกได้' };
    }
    const actor = employeeSession ? employeeSession.stgeName : (adminUser.name || adminUser.username);
    setSheetCell_(sheet, leave.row, 'Status', 'Cancelled');
    setSheetCell_(sheet, leave.row, 'ReviewedBy', actor);
    setSheetCell_(sheet, leave.row, 'ReviewedAt', nowText_());
    logSystemAction_(employeeSession ? 'Employee' : 'Admin', actor, 'CANCEL_LEAVE', clientIp, leave.leaveId + ' ' + leave.stgeName + ' ' + leave.startDate);
    return { success: true, message: 'ยกเลิกการลาแล้ว' };
  } catch (e) {
    return { success: false, message: 'ดำเนินการไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

// --------------------------- Attendance exceptions --------------------------

// For each active person: work days, present, late, early leave, missing clock-out,
// approved leave and absences. Days after the last imported scan date are not judged,
// because the scanner files may not have been imported yet.
function computeAttendanceExceptions_(ss, yearMonth, teamFilter, options) {
  const opts = options || {};
  const monthEnd = monthLastDay_(yearMonth);
  const monthStart = yearMonth + '-01';
  const context = leaveContext_(ss);
  const leaves = readLeaves_(ss).filter(l => l.status === 'Approved' && l.startDate <= monthEnd && l.endDate >= monthStart);
  let people = readActiveRoster_(ss);
  if (teamFilter && teamFilter !== 'ALL') people = people.filter(p => p.team.toLowerCase() === String(teamFilter).toLowerCase());
  if (opts.person) people = [opts.person];

  const logs = readAttendanceRowsForPeriod_(ss, yearMonth);
  const byPerson = {};
  let lastScanDate = '';
  for (let i = 1; i < logs.length; i++) {
    const date = attendanceDateKey_(logs[i][2]);
    if (date.slice(0, 7) !== yearMonth) continue;
    if (date > lastScanDate) lastScanDate = date;
    const key = String(logs[i][1] || '').trim().toLowerCase() + '|' + String(logs[i][10] || '').trim().toLowerCase();
    const record = { timeIn: normalizeImportTime_(formatDateOrTime(logs[i][3])) || '-', timeOut: normalizeImportTime_(formatDateOrTime(logs[i][4])) || '-', status: String(logs[i][6] || ''), hours: parseFloat(logs[i][5]) || 0 };
    // Logs without a team (older imports) are matched on the name alone.
    if (!byPerson[key]) byPerson[key] = {};
    if (!byPerson[key][date]) byPerson[key][date] = record;
  }
  // Approved overtime hours per person for the month (payroll summary).
  const otByPerson = {};
  const otSheet = ss.getSheetByName('Overtime_Logs');
  if (otSheet && otSheet.getLastRow() > 1) {
    const otRows = otSheet.getDataRange().getValues();
    const h = otRows[0].map(value => String(value || '').trim().toUpperCase());
    const col = name => h.indexOf(name);
    const cDate = col('DATE'), cName = col('NAME'), cTeam = col('TEAM'), cHours = col('HOURS'), cStatus = col('STATUS');
    if (cDate >= 0 && cName >= 0 && cHours >= 0 && cStatus >= 0) {
      for (let i = 1; i < otRows.length; i++) {
        if (String(otRows[i][cStatus] || '') !== 'Approved' || attendanceDateKey_(otRows[i][cDate]).slice(0, 7) !== yearMonth) continue;
        const key = String(otRows[i][cName] || '').trim().toLowerCase() + '|' + (cTeam >= 0 ? String(otRows[i][cTeam] || '').trim().toLowerCase() : '');
        otByPerson[key] = (otByPerson[key] || 0) + (parseFloat(otRows[i][cHours]) || 0);
      }
    }
  }
  const minutesOf = t => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

  const today = todayKey_();
  const judgeUntil = opts.judgeUntil || (lastScanDate ? [lastScanDate, monthEnd, today].sort()[0] : '');

  const results = people.map(function(person) {
    const workDays = resolveWorkDays_(person, context.teamMap, context.scheduleMap).split(',');
    const shift = context.teamMap[person.team.toUpperCase()] || context.teamMap.DEFAULT || {};
    const overnight = shift.workStart && shift.workEnd && shift.workEnd <= shift.workStart;
    const nameKey = person.stgeName.toLowerCase();
    const personLogs = byPerson[nameKey + '|' + person.team.toLowerCase()] || byPerson[nameKey + '|'] || {};
    const row = { employeeId: person.employeeId, stgeName: person.stgeName, fullName: person.fullName, team: person.team, workDays: workDays.join(','),
      scheduledDays: 0, presentDays: 0, lateDays: 0, earlyDays: 0, missingOutDays: 0, leaveDays: 0, absentDays: 0, holidayDays: 0, details: [],
      role: person.role || '', lateMinutes: 0, earlyMinutes: 0, workHours: 0, leaveByType: {},
      otHours: otByPerson[nameKey + '|' + person.team.toLowerCase()] || otByPerson[nameKey + '|'] || 0 };
    if (!judgeUntil || judgeUntil < monthStart) return row;
    for (let key = monthStart; key <= judgeUntil; key = addDaysToKey_(key, 1)) {
      if (person.startDate && key < person.startDate) continue;
      const log = personLogs[key];
      const isWorkDay = workDays.indexOf(String(isoWeekday_(key))) >= 0;
      const holiday = context.isHoliday(key, person.team);
      const leave = leaves.find(l => leaveBelongsTo_(l, person) && l.startDate <= key && l.endDate >= key);
      if (log) {
        row.presentDays++;
        row.workHours += log.hours || 0;
        if (log.status === 'สาย') {
          const late = minutesOf(log.timeIn) - minutesOf(shift.workStart);
          if (shift.workStart && late > 0 && late < 720) row.lateMinutes += late;
        }
        if (log.status === 'สาย') { row.lateDays++; row.details.push({ date: key, type: 'LATE', label: 'มาสาย', time: log.timeIn }); }
        if (log.timeOut === '-') { row.missingOutDays++; row.details.push({ date: key, type: 'NO_OUT', label: 'ไม่มีเวลาออก', time: log.timeIn }); }
        else if (!overnight && shift.workEnd && log.timeOut < shift.workEnd && !(leave && leave.portion === 'PM')) { row.earlyMinutes += Math.max(0, minutesOf(shift.workEnd) - minutesOf(log.timeOut)); row.earlyDays++; row.details.push({ date: key, type: 'EARLY', label: 'ออกก่อนเวลา', time: log.timeOut + ' (เลิก ' + shift.workEnd.slice(0, 5) + ')' }); }
      }
      if (!isWorkDay) continue;
      if (holiday) { row.holidayDays++; continue; }
      row.scheduledDays++;
      if (leave) { const portionDays = leave.portion === 'FULL' ? 1 : 0.5; row.leaveByType[leave.type] = (row.leaveByType[leave.type] || 0) + portionDays; row.leaveDays += portionDays; if (!log) row.details.push({ date: key, type: 'LEAVE', label: leave.typeLabel, time: '' }); continue; }
      if (!log) { row.absentDays++; row.details.push({ date: key, type: 'ABSENT', label: 'ขาดงาน', time: '' }); }
    }
    row.details.sort((a, b) => a.date.localeCompare(b.date));
    row.workHours = Math.round(row.workHours * 100) / 100;
    row.otHours = Math.round(row.otHours * 100) / 100;
    return row;
  });
  return { judgeUntil: judgeUntil && judgeUntil >= monthStart ? judgeUntil : '', lastScanDate: lastScanDate, rows: results };
}

function getAttendanceExceptions(yearMonth, team, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'HR')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const month = String(yearMonth || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { success: false, message: 'กรุณาเลือกเดือนในรูปแบบ YYYY-MM' };
  try {
    return cachedResult_('exceptions', [month, String(team || 'ALL'), todayKey_()], function() {
      const result = computeAttendanceExceptions_(getDatabase(), month, String(team || 'ALL'));
      result.success = true;
      return result;
    });
  } catch (e) {
    return { success: false, message: 'คำนวณไม่สำเร็จ: ' + e.toString() };
  }
}

/* ---------- Monthly work schedule grid (ตารางงานรายเดือน) ---------- */
// One row per person and one column per day of the month, built from the fingerprint
// imports: W = scanned that day, L = approved leave, O = no scan, '' = not counted yet
// (after the last imported scan day, or before the person's start date).
// MCs work across several teams, so an MC is one row per stage name with every team
// they belong to; everyone else is one row per stage name + team.
function computeMonthlyWorkGrid_(ss, yearMonth, roleFilter, teamFilter) {
  const role = String(roleFilter || 'ALL').trim().toUpperCase();
  const team = String(teamFilter || 'ALL').trim();
  const teamLower = team.toLowerCase();
  const monthStart = yearMonth + '-01';
  const monthEnd = monthLastDay_(yearMonth);
  const daysInMonth = Number(monthEnd.slice(8, 10));
  const isMc = p => String(p.role || '').toUpperCase() === 'MC' || String(p.team || '').toUpperCase() === 'MC';
  const roleOf = p => (isMc(p) ? 'MC' : String(p.role || 'Employee').trim().toUpperCase());

  let people = readActiveRoster_(ss, true);
  if (role !== 'ALL') people = people.filter(p => roleOf(p) === role);

  const groups = {};
  const order = [];
  const byNameTeam = {};
  const byName = {};
  people.forEach(function(p) {
    const name = p.stgeName.toLowerCase();
    const key = roleOf(p) === 'MC' ? 'MC|' + name : roleOf(p) + '|' + name + '|' + p.team.toLowerCase();
    if (!groups[key]) { groups[key] = { key: key, stgeName: p.stgeName, role: roleOf(p), members: [], rosterTeams: [], logTeams: {}, days: {}, resigned: true, startDate: p.startDate || '' }; order.push(key); }
    const g = groups[key];
    g.members.push(p);
    if (p.team && p.team.toUpperCase() !== 'MC' && g.rosterTeams.indexOf(p.team) < 0) g.rosterTeams.push(p.team);
    if (!p.resigned) g.resigned = false;
    if (p.startDate && (!g.startDate || p.startDate < g.startDate)) g.startDate = p.startDate;
    byNameTeam[name + '|' + p.team.toLowerCase()] = key;
    if (!byName[name]) byName[name] = [];
    if (byName[name].indexOf(key) < 0) byName[name].push(key);
  });

  const logs = readAttendanceRowsForPeriod_(ss, yearMonth);
  let lastScanDate = '';
  for (let i = 1; i < logs.length; i++) {
    const date = attendanceDateKey_(logs[i][2]);
    if (date.slice(0, 7) !== yearMonth) continue;
    if (date > lastScanDate) lastScanDate = date;
    const name = String(logs[i][1] || '').trim().toLowerCase();
    const logTeam = String(logs[i][10] || '').trim();
    const key = byNameTeam[name + '|' + logTeam.toLowerCase()] || (byName[name] && byName[name].length === 1 ? byName[name][0] : '');
    if (!key) continue;
    const g = groups[key];
    g.days[date] = true;
    if (logTeam && logTeam.toUpperCase() !== 'MC') g.logTeams[logTeam] = (g.logTeams[logTeam] || 0) + 1;
  }

  const today = todayKey_();
  const judgeUntil = lastScanDate ? [lastScanDate, monthEnd, today].sort()[0] : '';
  const countedDays = judgeUntil ? Number(judgeUntil.slice(8, 10)) : 0;
  const leaves = readLeaves_(ss).filter(l => l.status === 'Approved' && l.startDate <= monthEnd && l.endDate >= monthStart);

  const rows = [];
  order.forEach(function(key) {
    const g = groups[key];
    const workedTotal = Object.keys(g.days).length;
    if (g.resigned && !workedTotal) return;
    const teams = Object.keys(g.logTeams).sort((a, b) => g.logTeams[b] - g.logTeams[a] || a.localeCompare(b));
    g.rosterTeams.forEach(t => { if (teams.indexOf(t) < 0) teams.push(t); });
    if (team !== 'ALL' && !teams.some(t => t.toLowerCase() === teamLower)) return;
    const myLeaves = leaves.filter(l => g.members.some(m => leaveBelongsTo_(l, m)));
    const cells = [];
    let worked = 0, off = 0, leave = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const date = yearMonth + '-' + String(d).padStart(2, '0');
      let mark = '';
      if (g.days[date]) { mark = 'W'; worked++; }
      else if (judgeUntil && date <= judgeUntil && !(g.startDate && date < g.startDate)) {
        if (myLeaves.some(l => l.startDate <= date && l.endDate >= date)) { mark = 'L'; leave++; }
        else mark = 'O';
        off++;
      }
      cells.push(mark);
    }
    const first = g.members[0];
    rows.push({ stgeName: g.stgeName, fullName: first.fullName || '', employeeId: g.members.length === 1 ? first.employeeId : '', role: g.role,
      teams: teams, workedDays: worked, offDays: off, leaveDays: leave, resigned: g.resigned, days: cells.join(','),
      memberTeams: g.members.map(m => m.team), homeTeams: g.rosterTeams });
  });
  rows.sort((a, b) => b.workedDays - a.workedDays || a.offDays - b.offDays || a.stgeName.localeCompare(b.stgeName));

  const weekdays = [];
  for (let d = 1; d <= daysInMonth; d++) weekdays.push(isoWeekday_(yearMonth + '-' + String(d).padStart(2, '0')));
  return { month: yearMonth, role: role, team: team, daysInMonth: daysInMonth, weekdays: weekdays, countedDays: countedDays,
    judgeUntil: judgeUntil, lastScanDate: lastScanDate, rows: rows };
}

// source: 'SHEET' = MC schedule from the monthly tab of the ACE Content workbook (default for MC),
// 'SCAN' = fingerprint scans (default for everyone else, and the only source for VJ / all roles).
function getMonthlyWorkGrid(yearMonth, role, team, currentUser, source) {
  if (!isAuthorizedUser_(currentUser, 'Admin')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const month = String(yearMonth || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { success: false, message: 'กรุณาเลือกเดือนในรูปแบบ YYYY-MM' };
  return monthlyWorkGridResult_(month, role, team, source);
}

// The grid itself, shared by the admin page and the employee's own schedule (callers check access first).
function monthlyWorkGridResult_(month, role, team, source) {
  const roleText = String(role || 'ALL').trim().toUpperCase().slice(0, 40);
  const teamText = String(team || 'ALL').trim().slice(0, 80);
  const defaultSource = roleText === 'MC' ? 'SHEET' : roleText === 'VJ' ? 'AUTO' : 'SCAN';
  let sourceText = String(source || defaultSource).trim().toUpperCase();
  if (['SHEET', 'SCAN', 'AUTO'].indexOf(sourceText) < 0 || (roleText === 'ALL' && sourceText !== 'SCAN')) sourceText = defaultSource;
  // The workbook is edited outside the portal, so sheet results also turn over every 5 minutes.
  const sheetBucket = Math.floor(Date.now() / 300000);
  if (roleText === 'MC' && sourceText !== 'SCAN') {
    try {
      return cachedResult_('workgrid-sheet', [month, teamText, todayKey_(), sheetBucket], function() {
        const ss = getDatabase();
        return finishWorkGrid_(ss, computeSheetWorkGrid_(ss, month, teamText));
      });
    } catch (e) {
      return { success: false, message: 'อ่านตารางงานจากชีตไม่สำเร็จ: ' + e.toString() };
    }
  }
  if (roleText === 'VJ' && sourceText === 'SHEET') {
    try {
      return cachedResult_('workgrid-vjsheet', [month, teamText, todayKey_(), sheetBucket], function() {
        const ss = getDatabase();
        return finishWorkGrid_(ss, computeSheetVjGrid_(ss, month, teamText));
      });
    } catch (e) {
      return { success: false, message: 'อ่านตารางงาน VJ จากชีตไม่สำเร็จ: ' + e.toString() };
    }
  }
  try {
    return cachedResult_('workgrid', [month, roleText, teamText, todayKey_(), sourceText, sourceText === 'AUTO' ? sheetBucket : 0], function() {
      const ss = getDatabase();
      let result = computeMonthlyWorkGrid_(ss, month, roleText, teamText);
      result.success = true;
      result.source = 'SCAN';
      if (sourceText === 'AUTO') {
        let sheet = null;
        try { sheet = computeSheetVjGrid_(ss, month, teamText); } catch (e) { sheet = { success: false, message: String(e) }; }
        if (sheet && sheet.success) result = mergeScanWithSheetGrid_(result, sheet);
        else result.sheetError = (sheet && sheet.message) || 'อ่านชีตรายเดือนไม่ได้';
      }
      return finishWorkGrid_(ss, result);
    });
  } catch (e) {
    return { success: false, message: 'สร้างตารางงานไม่สำเร็จ: ' + e.toString() };
  }
}

// The signed-in employee's own row of the monthly schedule, same numbers as the admin page.
// Only this person's row leaves the server: no other names, no admin notes, no link to the source workbook.
function getMyWorkGrid(yearMonth, currentUser) {
  const session = isAuthorizedUser_(currentUser, 'Employee');
  if (!session) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const month = String(yearMonth || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { success: false, message: 'กรุณาเลือกเดือน' };
  try {
    const person = findRosterPersonForSession_(getDatabase(), session);
    if (!person) return { success: false, message: 'ไม่สามารถยืนยันข้อมูลพนักงานได้ กรุณาออกจากระบบแล้วเข้าใหม่' };
    const isMc = person.role.toUpperCase() === 'MC' || person.team.toUpperCase() === 'MC';
    const role = isMc ? 'MC' : person.role.toUpperCase();
    let grid = monthlyWorkGridResult_(month, role, 'ALL');
    // No monthly MC tab for this month (or it cannot be read): the scans still tell which days were worked.
    if (isMc && !grid.success) grid = monthlyWorkGridResult_(month, role, 'ALL', 'SCAN');
    if (!grid.success) return grid;
    const nameKey = workGridNameKey_(person.stgeName), teamKey = person.team.toLowerCase();
    const sameName = grid.rows.filter(r => !r.notOnRoster && workGridNameKey_(r.stgeName) === nameKey);
    // An MC is one row per name; everyone else can share a stage name with someone in another team.
    const row = isMc ? sameName[0]
      : sameName.filter(r => person.employeeId && r.employeeId === person.employeeId)[0]
        || sameName.filter(r => !(person.employeeId && r.employeeId) && (r.teams || []).some(t => t.toLowerCase() === teamKey))[0];
    const result = { success: true, month: month, daysInMonth: grid.daysInMonth, weekdays: grid.weekdays, source: grid.source,
      countedDays: grid.countedDays, judgeUntil: grid.judgeUntil, holidays: [], row: null };
    const forRow = row || { teams: [person.team] };
    result.holidays = (grid.holidays || []).filter(h => workGridHolidaysFor_(grid, forRow, h.day).indexOf(h) >= 0)
      .map(h => ({ day: h.day, name: h.fromSheet ? 'วันหยุด' : h.name }));
    if (row) {
      result.row = { stgeName: row.stgeName, teams: row.teams, days: row.days, dayTeams: row.dayTeams || null, ot: row.ot, flags: row.flags, otLogs: row.otLogs || {},
        workedDays: row.workedDays, offDays: row.offDays, leaveDays: row.leaveDays, holidayDays: row.holidayDays, otDays: row.otDays, otHours: row.otHours };
    }
    return result;
  } catch (e) {
    return { success: false, message: 'โหลดตารางงานไม่สำเร็จ: ' + e.toString() };
  }
}

/* ---------- Monthly work schedule from the source sheet (ตารางงาน MC จากชีตรายเดือน) ---------- */
// The ACE Content workbook has one tab per month ("DECEMBER 2026", "November 2026", ...).
// Each team block lists its VJs (team, shift, name, then one column per day) and one row with
// no name whose day cells hold the MC who ran that team's live that day ("Cherlyn",
// "Meen / JyA" for two MCs). This reads that MC row of every team, read-only.
// Script Property WORKGRID_SOURCE_ID overrides the file (else the KPI source file).
const WORKGRID_SOURCE_KEY_ = 'WORKGRID_SOURCE_ID';
const WORKGRID_SOURCE_DEFAULT_ = '1V1RN0Vk9j_cSNVjenbidmY22x8V5SyXGSVvylW0yGic';
const WORKGRID_MONTH_NAMES_ = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

function workGridSourceId_() {
  const props = PropertiesService.getScriptProperties();
  return String(props.getProperty(WORKGRID_SOURCE_KEY_) || props.getProperty('ACE_HUB_KPI_SOURCE_ID') || WORKGRID_SOURCE_DEFAULT_).trim();
}

// Tab name for a month: "DECEMBER 2026", also "December 2026", "DEC 2026", "12/2026", "2026-12".
function workGridMonthSheetMatch_(sheetName, yearMonth) {
  const name = String(sheetName || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const year = yearMonth.slice(0, 4);
  const m = Number(yearMonth.slice(5, 7));
  const full = WORKGRID_MONTH_NAMES_[m - 1];
  const variants = [full + ' ' + year, full.slice(0, 3) + ' ' + year, (full === 'SEPTEMBER' ? 'SEPT ' + year : ''), m + '/' + year, String(m).padStart(2, '0') + '/' + year, yearMonth];
  return variants.indexOf(name) >= 0;
}

// Same person across spellings: "MC_naphat" = "Naphat", "Jya" = "JyA", "Mc Melya" = "Melya".
function workGridNameKey_(name) {
  return String(name || '').trim().toLowerCase().replace(/^mc[\s_.\-]+/, '').replace(/[\s_.\-]+/g, '');
}

function workGridIsDayMark_(text) {
  const t = String(text || '').trim().toUpperCase();
  return !t || t === '-' || t === 'OFF' || /HOLIDAY|HOLIDY|LEAVE|หยุด|ลา/.test(t) || /^[\d,.\s%-]+$/.test(t);
}

// Pure: reads display values of one month tab. Returns the day columns found and the MC
// assignments [{ day, team, name }]. Layouts differ between months, so the day columns are
// found from the header row that holds 1, 2, 3 ... and the name column from its header
// ("Name") or as two columns left of day 1.
function parseMonthlyScheduleSheet_(values, daysInMonth) {
  const rows = Array.isArray(values) ? values : [];
  let dayRow = -1, firstDayCol = -1;
  for (let r = 0; r < Math.min(rows.length, 8) && dayRow < 0; r++) {
    const row = rows[r] || [];
    for (let c = 0; c + 2 < row.length; c++) {
      if (String(row[c]).trim() === '1' && String(row[c + 1]).trim() === '2' && String(row[c + 2]).trim() === '3') { dayRow = r; firstDayCol = c; break; }
    }
  }
  if (dayRow < 0) return { ok: false, reason: 'NO_DAY_HEADER', assignments: [], dayCols: {} };
  const dayCols = {};
  for (let d = 1; d <= daysInMonth; d++) {
    const c = firstDayCol + d - 1;
    if (String((rows[dayRow] || [])[c] || '').trim() === String(d)) dayCols[d] = c;
  }
  let nameCol = -1;
  for (let r = 0; r <= dayRow && nameCol < 0; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < firstDayCol; c++) if (/^\s*name\s*$/i.test(String(row[c] || ''))) { nameCol = c; break; }
  }
  if (nameCol < 0) nameCol = Math.max(0, firstDayCol - 2);
  const assignments = [];
  const vjRows = [];
  let blockTeam = '';
  for (let r = dayRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const teamCell = String(row[0] || '').trim();
    const nameCell = String(row[nameCol] || '').trim();
    if (/^total$/i.test(nameCell)) { blockTeam = ''; continue; }
    if (teamCell && !/^total$/i.test(teamCell)) blockTeam = teamCell;
    if (nameCell) {
      // A VJ row: day cells hold revenue (worked), OFF, HOLIDAY or leave.
      if (!/^name$/i.test(nameCell) && !workGridIsDayMark_(nameCell)) {
        const marks = {};
        Object.keys(dayCols).forEach(function(d) { marks[d] = workGridCellStatus_(row[dayCols[d]]); });
        vjRows.push({ name: nameCell, team: teamCell || blockTeam, marks: marks });
      }
      continue;
    }
    const texts = Object.keys(dayCols).filter(d => !workGridIsDayMark_(row[dayCols[d]]));
    if (!texts.length) continue;
    const team = teamCell || blockTeam;
    texts.forEach(function(d) {
      String(row[dayCols[d]]).split(/\s*(?:\/|,|&|\+|\n)\s*/).map(s => s.trim()).filter(s => s && !workGridIsDayMark_(s)).forEach(function(n) {
        assignments.push({ day: Number(d), team: team, name: n });
      });
    });
  }
  // Days the sheet marks as a holiday for most VJs (the HOLIDAY columns) count as holidays for everyone.
  const holidayDays = [];
  Object.keys(dayCols).forEach(function(d) {
    let marked = 0, hol = 0;
    vjRows.forEach(function(v) { if (v.marks[d]) { marked++; if (v.marks[d] === 'H') hol++; } });
    if (hol >= 3 && hol * 2 >= marked) holidayDays.push(Number(d));
  });
  return { ok: true, assignments: assignments, vjRows: vjRows, holidayDays: holidayDays, dayCols: dayCols, dayRow: dayRow, nameCol: nameCol, firstDayCol: firstDayCol };
}

// One day cell of the monthly sheet → W (worked), O (OFF), H (holiday), L (leave) or '' (empty).
function workGridCellStatus_(text) {
  const t = String(text == null ? '' : text).trim();
  if (!t) return '';
  const u = t.toUpperCase();
  if (/HOLIDAY|HOLIDY|วันหยุด|นักขัต/.test(u)) return 'H';
  if (/LEAVE|SICK|ลา|ป่วย/.test(u)) return 'L';
  if (u === 'OFF' || u === '-' || u === '–' || /หยุด/.test(u)) return 'O';
  if (/^[\d,.\s]+$/.test(u)) return Number(u.replace(/[,\s]/g, '')) > 0 ? 'W' : 'O';
  return 'W';
}

// Opens the month tab of the ACE Content workbook once per server call.
var WORKGRID_TAB_MEMO_ = {};
function readWorkGridMonthTab_(yearMonth) {
  if (WORKGRID_TAB_MEMO_[yearMonth]) return WORKGRID_TAB_MEMO_[yearMonth];
  const daysInMonth = Number(monthLastDay_(yearMonth).slice(8, 10));
  const sourceId = workGridSourceId_();
  let book;
  try { book = SpreadsheetApp.openById(sourceId); } catch (e) {
    return { error: { success: false, message: 'เปิดไฟล์ตารางงานต้นทางไม่ได้ (ตรวจสิทธิ์ของบัญชีที่รันระบบ หรือ Script Property ' + WORKGRID_SOURCE_KEY_ + ')' } };
  }
  const tab = book.getSheets().filter(s => workGridMonthSheetMatch_(s.getName(), yearMonth))[0];
  const tabName = WORKGRID_MONTH_NAMES_[Number(yearMonth.slice(5, 7)) - 1] + ' ' + yearMonth.slice(0, 4);
  if (!tab) return { error: { success: false, notFound: true, message: 'ไม่พบแผ่นงาน "' + tabName + '" ในไฟล์ตารางงาน ACE Content' } };
  const parsed = parseMonthlyScheduleSheet_(tab.getDataRange().getDisplayValues(), daysInMonth);
  if (!parsed.ok) return { error: { success: false, message: 'อ่านแผ่นงาน "' + tab.getName() + '" ไม่ได้: ไม่พบแถวหัวตารางที่มีวันที่ 1, 2, 3 ...' } };
  WORKGRID_TAB_MEMO_[yearMonth] = { sourceId: sourceId, tab: tab, parsed: parsed };
  return WORKGRID_TAB_MEMO_[yearMonth];
}

function computeSheetWorkGrid_(ss, yearMonth, teamFilter) {
  const team = String(teamFilter || 'ALL').trim();
  const teamLower = team.toLowerCase();
  const monthStart = yearMonth + '-01';
  const monthEnd = monthLastDay_(yearMonth);
  const daysInMonth = Number(monthEnd.slice(8, 10));
  const opened = readWorkGridMonthTab_(yearMonth);
  if (opened.error) return opened.error;
  const sourceId = opened.sourceId, tab = opened.tab, parsed = opened.parsed;

  // Match sheet names to the roster's MCs (one row per MC, like the scan-based grid).
  const roster = readActiveRoster_(ss, true).filter(p => String(p.role || '').toUpperCase() === 'MC' || String(p.team || '').toUpperCase() === 'MC');
  const rosterByKey = {};
  roster.forEach(function(p) { const k = workGridNameKey_(p.stgeName); if (k && !rosterByKey[k]) rosterByKey[k] = []; if (k) rosterByKey[k].push(p); });

  const groups = {}, order = [];
  let lastDay = 0;
  parsed.assignments.forEach(function(a) {
    const key = workGridNameKey_(a.name);
    if (!key) return;
    if (!groups[key]) {
      const members = rosterByKey[key] || [];
      groups[key] = { key: key, stgeName: members.length ? members[0].stgeName : a.name.replace(/^mc[\s_.\-]+/i, ''), members: members, days: {}, teamCount: {} };
      order.push(key);
    }
    const g = groups[key];
    if (!g.days[a.day]) g.days[a.day] = [];
    if (a.team && g.days[a.day].indexOf(a.team) < 0) g.days[a.day].push(a.team);
    if (!a.team && !g.days[a.day].length) g.days[a.day].push('');
    if (a.team) g.teamCount[a.team] = (g.teamCount[a.team] || 0) + 1;
    if (a.day > lastDay) lastDay = a.day;
  });
  // MCs on the roster with no assignment this month still get a row (all off).
  roster.forEach(function(p) {
    const key = workGridNameKey_(p.stgeName);
    if (!key || groups[key] || p.resigned) return;
    groups[key] = { key: key, stgeName: p.stgeName, members: rosterByKey[key] || [p], days: {}, teamCount: {} };
    order.push(key);
  });

  const judgeUntil = lastDay ? yearMonth + '-' + String(lastDay).padStart(2, '0') : '';
  const leaves = readLeaves_(ss).filter(l => l.status === 'Approved' && l.startDate <= monthEnd && l.endDate >= monthStart);
  const rows = [];
  order.forEach(function(key) {
    const g = groups[key];
    const teams = Object.keys(g.teamCount).sort((a, b) => g.teamCount[b] - g.teamCount[a] || a.localeCompare(b));
    if (team !== 'ALL' && !teams.some(t => t.toLowerCase() === teamLower)) return;
    const myLeaves = g.members.length ? leaves.filter(l => g.members.some(m => leaveBelongsTo_(l, m))) : [];
    const cells = [], dayTeams = [];
    let worked = 0, off = 0, leave = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const date = yearMonth + '-' + String(d).padStart(2, '0');
      const onDay = (g.days[d] || []).filter(t => team === 'ALL' || t.toLowerCase() === teamLower);
      let mark = '';
      if (onDay.length) { mark = 'W'; worked++; }
      else if (d <= lastDay) {
        if (myLeaves.some(l => l.startDate <= date && l.endDate >= date)) { mark = 'L'; leave++; } else mark = 'O';
        off++;
      }
      cells.push(mark);
      dayTeams.push(onDay.filter(Boolean).join(' + '));
    }
    const first = g.members[0] || {};
    rows.push({ stgeName: g.stgeName, fullName: first.fullName || '', employeeId: g.members.length === 1 ? (first.employeeId || '') : '', role: 'MC',
      teams: teams, workedDays: worked, offDays: off, leaveDays: leave, resigned: g.members.length ? g.members.every(m => m.resigned) : false,
      notOnRoster: !g.members.length, days: cells.join(','), dayTeams: dayTeams,
      memberTeams: g.members.map(m => m.team), homeTeams: g.members.map(m => m.team).filter(t => t.toUpperCase() !== 'MC') });
  });
  rows.sort((a, b) => b.workedDays - a.workedDays || a.offDays - b.offDays || a.stgeName.localeCompare(b.stgeName));
  const weekdays = [];
  for (let d = 1; d <= daysInMonth; d++) weekdays.push(isoWeekday_(yearMonth + '-' + String(d).padStart(2, '0')));
  return { success: true, source: 'SHEET', sheetName: tab.getName(), sourceUrl: 'https:\/\/docs.google.com/spreadsheets/d/' + sourceId + '/edit#gid=' + tab.getSheetId(),
    month: yearMonth, role: 'MC', team: team, daysInMonth: daysInMonth, weekdays: weekdays, countedDays: lastDay, judgeUntil: judgeUntil, lastScanDate: '', rows: rows, sheetHolidayDays: parsed.holidayDays || [],
    readAt: Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') };
}

/* ---------- Diamonds per day and per month from the monthly sheet (ยอดรายวัน / รายเดือน) ---------- */
// Same month tabs as the work schedule: a number in a VJ's day cell is that day's Diamonds.
// Read-only and never copied into the database: every page reads the sheet, through a short cache
// (REVENUE_TTL_ for the running month, REVENUE_OLD_TTL_ for closed months).
const REVENUE_TTL_ = 90;
const REVENUE_OLD_TTL_ = 1800;
const REVENUE_CACHE_PREFIX_ = 'REVENUE_V1_';

function revenueNumber_(value) {
  if (typeof value === 'number') return isFinite(value) ? value : null;
  const t = String(value == null ? '' : value).replace(/[,\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

// "A - ACE", "A-ACE" and "a -ace" are one team.
function revenueTeamKey_(team) { return String(team || '').toUpperCase().replace(/[\s_\-]+/g, ''); }

// Pure: raw values of one month tab → { ok, rows: [{ name, team, days: [number|null] }], notes: [text] }.
// Totals are always added up from the VJ rows. The sheet's own TOTAL rows are only compared with them,
// and a difference is reported in notes.
function parseMonthlyRevenueSheet_(values, daysInMonth) {
  const layout = parseMonthlyScheduleSheet_(values, daysInMonth);
  if (!layout.ok) return { ok: false, rows: [], notes: [] };
  const dayList = Object.keys(layout.dayCols).map(Number).sort((a, b) => a - b);
  const rows = [], notes = [];
  let block = [], blockTeam = '';
  const closeBlock = function(totals, monthTotal) {
    if (totals && block.length) {
      const wrong = dayList.filter(function(d) {
        const own = block.reduce((sum, r) => sum + (r.days[d - 1] || 0), 0);
        return totals[d - 1] !== null && Math.abs(totals[d - 1] - own) > 0.5;
      });
      if (wrong.length) notes.push('ทีม ' + block[0].team + ': แถว TOTAL ในชีตไม่ตรงกับผลรวมรายคน วันที่ ' + wrong.join(', '));
      const own = block.reduce((sum, r) => sum + r.days.reduce((a, v) => a + (v || 0), 0), 0);
      if (monthTotal !== null && Math.abs(monthTotal - own) > 0.5) notes.push('ทีม ' + block[0].team + ': ยอดเดือนในชีต ' + Math.round(monthTotal).toLocaleString('en-US') + ' แต่บวกยอดรายวันได้ ' + Math.round(own).toLocaleString('en-US'));
    }
    block = [];
    blockTeam = '';
  };
  for (let r = Math.max(0, Number(layout.dayRow) + 1); r < values.length; r++) {
    const row = values[r] || [];
    const name = String(row[layout.nameCol] == null ? '' : row[layout.nameCol]).trim();
    const teamCell = String(row[0] || '').trim();
    const days = [];
    for (let d = 1; d <= daysInMonth; d++) days.push(layout.dayCols[d] === undefined ? null : revenueNumber_(row[layout.dayCols[d]]));
    const hasNumber = days.some(v => v !== null);
    if (/^total$/i.test(name)) { closeBlock(days, revenueNumber_(row[layout.nameCol + 1])); continue; }
    if (teamCell) blockTeam = teamCell;
    if (!name) {
      // Old tabs leave the total row unnamed; any other unnamed row with an amount belongs to nobody.
      if (!hasNumber || !days.some(v => v)) continue;
      if (!block.length) continue;
      if (dayList.every(d => Math.abs((days[d - 1] || 0) - block.reduce((sum, x) => sum + (x.days[d - 1] || 0), 0)) <= 0.5)) closeBlock(null, null);
      else notes.push('แถว ' + (r + 1) + (blockTeam ? ' (ทีม ' + blockTeam + ')' : '') + ' มียอดแต่ไม่มีชื่อ จึงไม่ได้นับ');
      continue;
    }
    if (/^(name|mc)$/i.test(name) || !hasNumber) continue;
    const item = { name: name, team: blockTeam, days: days };
    rows.push(item);
    block.push(item);
  }
  return { ok: true, rows: rows, notes: notes };
}

// Month tabs of the workbook, newest first: [{ month: '2026-12', sheet }].
function revenueMonthTabs_(book) {
  const out = [], seen = {};
  book.getSheets().forEach(function(sheet) {
    const year = (String(sheet.getName()).match(/20\d{2}/) || [])[0];
    if (!year) return;
    for (let m = 1; m <= 12; m++) {
      const month = year + '-' + String(m).padStart(2, '0');
      if (!seen[month] && workGridMonthSheetMatch_(sheet.getName(), month)) { seen[month] = true; out.push({ month: month, sheet: sheet }); return; }
    }
  });
  return out.sort((a, b) => b.month.localeCompare(a.month));
}

// Reads several months ('ALL' or a list), from cache where possible, opening the workbook at most once.
// Returns { months: ['2026-12', ...] newest first, byMonth: { month: data } }; throws when the file cannot be opened.
var REVENUE_MEMO_ = {};
function readRevenueMonths_(wanted, force) {
  const sourceId = workGridSourceId_();
  const prefix = REVENUE_CACHE_PREFIX_ + sourceId + '_';
  let tabs = null;
  const openTabs = function() {
    if (!tabs) {
      let book;
      try { book = SpreadsheetApp.openById(sourceId); } catch (e) { throw new Error('เปิดชีตยอดไม่ได้ (ตรวจสิทธิ์ของบัญชีที่รันระบบ หรือ Script Property ' + WORKGRID_SOURCE_KEY_ + ')'); }
      tabs = revenueMonthTabs_(book);
    }
    return tabs;
  };
  let months = REVENUE_MEMO_.months || (force ? null : cacheGetLarge_(prefix + 'LIST'));
  if (!months) {
    months = openTabs().map(t => t.month);
    cachePutLarge_(prefix + 'LIST', months, REVENUE_TTL_);
  }
  REVENUE_MEMO_.months = months;
  const thisMonth = todayKey_().slice(0, 7);
  const byMonth = {};
  (wanted === 'ALL' ? months : wanted).forEach(function(month) {
    if (months.indexOf(month) < 0) return;
    let data = REVENUE_MEMO_[month] || (force ? null : cacheGetLarge_(prefix + month));
    if (!data) {
      const tab = openTabs().filter(t => t.month === month)[0];
      if (!tab) return;
      const parsed = parseMonthlyRevenueSheet_(tab.sheet.getDataRange().getValues(), Number(monthLastDay_(month).slice(8, 10)));
      data = { month: month, ok: parsed.ok, rows: parsed.rows, notes: parsed.notes, sheetName: tab.sheet.getName(),
        sourceUrl: 'https:\/\/docs.google.com/spreadsheets/d/' + sourceId + '/edit#gid=' + tab.sheet.getSheetId(),
        readAt: Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss') };
      cachePutLarge_(prefix + month, data, month >= thisMonth ? REVENUE_TTL_ : REVENUE_OLD_TTL_);
    }
    REVENUE_MEMO_[month] = data;
    byMonth[month] = data;
  });
  return { months: months, byMonth: byMonth };
}

// Adds a month up per team. days: number, or null when nobody has an amount that day.
function revenueTeams_(data) {
  const n = Number(monthLastDay_(data.month).slice(8, 10));
  const byKey = {}, teams = [];
  data.rows.forEach(function(r) {
    const key = revenueTeamKey_(r.team);
    if (!byKey[key]) { byKey[key] = { team: r.team || 'ไม่ระบุทีม', people: 0, total: 0, days: Array(n).fill(null) }; teams.push(byKey[key]); }
    const t = byKey[key];
    t.people++;
    r.days.forEach(function(v, i) { if (v !== null) { t.days[i] = (t.days[i] || 0) + v; t.total += v; } });
  });
  return teams.sort((a, b) => b.total - a.total || a.team.localeCompare(b.team));
}

function revenueDayTotals_(teams, daysInMonth) {
  const out = Array(daysInMonth).fill(null);
  teams.forEach(t => t.days.forEach(function(v, i) { if (v !== null) out[i] = (out[i] || 0) + v; }));
  return out;
}

// One month: per team per day, per VJ per day, and the previous month over the same days (admins only).
function getRevenueMonth(yearMonth, force, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Admin')) return { success: false, message: 'ไม่มีสิทธิ์เข้าถึงหน้านี้' };
  const asked = String(yearMonth || '').trim();
  if (asked && !/^\d{4}-(0[1-9]|1[0-2])$/.test(asked)) return { success: false, message: 'เดือนไม่ถูกต้อง' };
  try {
    const list = readRevenueMonths_([], force === true).months;
    if (!list.length) return { success: false, message: 'ไม่พบแผ่นงานรายเดือนในชีต' };
    const month = asked || (list.indexOf(todayKey_().slice(0, 7)) >= 0 ? todayKey_().slice(0, 7) : list[0]);
    const prevMonth = addDaysToKey_(month + '-01', -1).slice(0, 7);
    const read = readRevenueMonths_([month, prevMonth], force === true);
    const data = read.byMonth[month];
    if (!data) return { success: false, months: list, month: month, message: 'ไม่พบแผ่นงานของเดือน ' + month + ' ในชีต' };
    if (!data.ok) return { success: false, months: list, month: month, message: 'อ่านแผ่นงาน "' + data.sheetName + '" ไม่ได้: ไม่พบแถวหัวตารางที่มีวันที่ 1, 2, 3 ...' };
    const daysInMonth = Number(monthLastDay_(month).slice(8, 10));
    const teams = revenueTeams_(data);
    const before = read.byMonth[prevMonth];
    const weekdays = [];
    for (let d = 1; d <= daysInMonth; d++) weekdays.push(isoWeekday_(month + '-' + String(d).padStart(2, '0')));
    return { success: true, month: month, months: list, unit: 'Diamonds', daysInMonth: daysInMonth, weekdays: weekdays, today: todayKey_(),
      teams: teams, rows: data.rows.map(r => ({ name: r.name, team: r.team || 'ไม่ระบุทีม', days: r.days, total: r.days.reduce((a, v) => a + (v || 0), 0) })),
      previous: before && before.ok ? { month: prevMonth, days: revenueDayTotals_(revenueTeams_(before), Number(monthLastDay_(prevMonth).slice(8, 10))),
        teams: revenueTeams_(before).map(t => ({ team: t.team, days: t.days })) } : null,
      notes: data.notes, sheetName: data.sheetName, sourceUrl: data.sourceUrl, readAt: data.readAt };
  } catch (e) {
    return { success: false, message: 'อ่านยอดจากชีตไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  }
}

// Every month tab in the sheet, added up per team (admins only).
function getRevenueHistory(force, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Admin')) return { success: false, message: 'ไม่มีสิทธิ์เข้าถึงหน้านี้' };
  try {
    const read = readRevenueMonths_('ALL', force === true);
    const months = read.months.map(m => read.byMonth[m]).filter(d => d && d.ok).map(function(d) {
      const teams = revenueTeams_(d);
      const totals = revenueDayTotals_(teams, Number(monthLastDay_(d.month).slice(8, 10)));
      return { month: d.month, total: teams.reduce((a, t) => a + t.total, 0), activeDays: totals.filter(v => v > 0).length, people: d.rows.length,
        teams: teams.map(t => ({ team: t.team, total: t.total })) };
    });
    return { success: true, unit: 'Diamonds', months: months, unreadable: read.months.filter(m => read.byMonth[m] && !read.byMonth[m].ok) };
  } catch (e) {
    return { success: false, message: 'อ่านยอดจากชีตไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  }
}

/* ---------- Several months side by side (เปรียบเทียบ KPI ย้อนหลัง) ---------- */
// Change from the month before, as the ACE LIVE multi-month report counts it: one decimal, and +100
// when the month before had nothing. null for the first month shown.
function revenueMoM_(values) {
  return values.map(function(v, i) {
    if (!i) return null;
    const before = values[i - 1];
    return before > 0 ? Math.round((v - before) / before * 1000) / 10 : v > 0 ? 100 : 0;
  });
}

// Employee behind a name in the monthly sheet, which has no Employee ID column: name + team, then a name
// that only one VJ (or only one employee) has, then an earlier stage name from Employee_History.
// Returns { id, name, resigned } or null.
function revenueIdFinder_(people, renames) {
  const byName = {}, byId = {}, old = {};
  people.forEach(function(p) {
    if (!p.employeeId) return;
    byId[p.employeeId.toUpperCase()] = p;
    const key = workGridNameKey_(p.stgeName);
    if (key) (byName[key] = byName[key] || []).push(p);
  });
  (renames || []).forEach(function(r) {
    const key = workGridNameKey_(r.oldName), p = byId[String(r.employeeId || '').trim().toUpperCase()];
    if (key && p && !byName[key]) (old[key] = old[key] || {})[p.employeeId] = p;
  });
  return function(name, team) {
    const key = workGridNameKey_(name);
    const list = byName[key] || Object.keys(old[key] || {}).map(id => old[key][id]);
    const only = l => l.length === 1 ? { id: l[0].employeeId, name: l[0].stgeName, resigned: l[0].resigned === true } : null;
    return only(list.filter(p => revenueTeamKey_(p.team) === revenueTeamKey_(team))) || only(list.filter(p => /^VJ/i.test(p.role))) || only(list);
  };
}

function readStageRenames_(ss) {
  const sheet = ss.getSheetByName(EMP_HISTORY_SHEET_);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const at = key => EMP_HISTORY_HEADERS_.indexOf(key);
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, EMP_HISTORY_HEADERS_.length).getDisplayValues()
    .filter(r => r[at('Field')] === ROSTER_FIELD_LABELS_.stgeName && r[at('OldValue')])
    .map(r => ({ employeeId: r[at('EmployeeID')], oldName: r[at('OldValue')] }));
}

// Pure: month tabs (oldest first, every readable month) → teams and VJs over months[from..to].
// A VJ is one Employee ID (find: name, team → { id, name, resigned } or null). Without an ID a VJ is one name, and a
// name that is in two teams in the same month is one VJ per team, because nothing shows it is one person.
// A move is a month whose team differs from the last month the VJ was in;
// a new VJ is one whose first month in the whole sheet is the last month shown.
function buildRevenueCompare_(all, from, to, find) {
  const shown = all.filter(d => d.month >= from && d.month <= to);
  const col = {};
  shown.forEach(function(d, i) { col[d.month] = i; });
  const n = shown.length, zeros = () => Array(n).fill(0);
  const teams = {}, people = {}, notes = [], totals = zeros(), split = {};
  const nameKey = r => workGridNameKey_(r.name) || r.name;
  all.forEach(function(d) {
    const teamOf = {};
    d.rows.forEach(function(r) {
      if (find && find(r.name, r.team)) return;
      const key = nameKey(r), team = revenueTeamKey_(r.team);
      if (teamOf[key] === undefined) teamOf[key] = team; else if (teamOf[key] !== team) split[key] = true;
    });
  });
  all.forEach(function(d) {
    const at = col[d.month];
    const inMonth = {};
    d.rows.forEach(function(r) {
      const sum = r.days.reduce((a, v) => a + (v || 0), 0);
      const teamKey = revenueTeamKey_(r.team), teamName = r.team || 'ไม่ระบุทีม';
      const person = find ? find(r.name, r.team) : null;
      const key = person ? 'ID:' + person.id : 'N:' + nameKey(r) + (split[nameKey(r)] ? '|' + teamKey : '');
      const p = people[key] = people[key] || { id: person ? person.id : '', resigned: !!person && person.resigned === true, name: r.name, first: d.month, values: zeros(), months: [] };
      const m = inMonth[key] = inMonth[key] || { month: d.month, teams: [] };
      const same = m.teams.filter(t => t.key === teamKey)[0];
      if (same) same.total += sum; else m.teams.push({ key: teamKey, team: teamName, total: sum });
      if (at === undefined) return;
      p.name = person ? person.name : r.name;
      p.values[at] += sum;
      totals[at] += sum;
      const t = teams[teamKey] = teams[teamKey] || { team: teamName, values: zeros() };
      t.team = teamName;
      t.values[at] += sum;
    });
    if (at === undefined) return;
    Object.keys(inMonth).forEach(function(key) {
      const m = inMonth[key], p = people[key];
      m.teams.sort((a, b) => b.total - a.total);
      p.months.push(m);
      if (m.teams.length > 1) notes.push({ month: d.month, text: p.name + ' (' + p.id + ') อยู่ในหลายทีม (' + m.teams.map(t => t.team).join(', ') + ') รวมยอดเป็นคนเดียวตาม ID' });
    });
  });
  const add = list => list.reduce((a, v) => a + v, 0);
  const byTotal = (a, b) => b.total - a.total || String(a.team + a.name).localeCompare(String(b.team + b.name));
  const vjs = Object.keys(people).filter(key => people[key].months.length).map(function(key) {
    const p = people[key], moves = [];
    p.months.forEach(function(m, i) {
      if (!i) return;
      const last = p.months[i - 1].teams[0];
      if (!m.teams.some(t => t.key === last.key)) moves.push({ month: m.month, from: last.team, to: m.teams[0].team });
    });
    return { id: p.id, name: p.name, team: p.months[p.months.length - 1].teams[0].team, total: add(p.values), values: p.values, mom: revenueMoM_(p.values), moves: moves,
      isNew: n > 0 && p.first === shown[n - 1].month && p.first !== all[0].month, resigned: p.resigned };
  }).sort(byTotal);
  const mom = revenueMoM_(totals);
  return {
    months: shown.map(function(d, i) {
      let lastDay = 0;
      d.rows.forEach(r => r.days.forEach(function(v, x) { if (v > 0 && x + 1 > lastDay) lastDay = x + 1; }));
      return { month: d.month, total: totals[i], mom: mom[i], lastDay: lastDay };
    }),
    teams: Object.keys(teams).map(k => ({ team: teams[k].team, total: add(teams[k].values), values: teams[k].values, mom: revenueMoM_(teams[k].values) })).sort(byTotal),
    people: vjs, total: add(totals), moved: vjs.filter(p => p.moves.length).length, fresh: vjs.filter(p => p.isNew).length,
    noId: vjs.filter(p => !p.id).length, resigned: vjs.filter(p => p.resigned).length, notes: notes
  };
}

// Months fromMonth..toMonth side by side (admins only). Empty months mean: from the first tab to the last one with an amount.
function getRevenueCompare(fromMonth, toMonth, force, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Admin')) return { success: false, message: 'ไม่มีสิทธิ์เข้าถึงหน้านี้' };
  const valid = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
  let from = String(fromMonth || '').trim(), to = String(toMonth || '').trim();
  if ((from && !valid(from)) || (to && !valid(to))) return { success: false, message: 'เดือนไม่ถูกต้อง' };
  try {
    const read = readRevenueMonths_('ALL', force === true);
    const all = read.months.map(m => read.byMonth[m]).filter(d => d && d.ok).sort((a, b) => a.month.localeCompare(b.month));
    if (!all.length) return { success: false, message: 'ไม่พบแผ่นงานรายเดือนในชีต' };
    const filled = all.filter(d => d.rows.some(r => r.days.some(v => v > 0)));
    from = from || all[0].month;
    to = to || (filled.length ? filled[filled.length - 1] : all[all.length - 1]).month;
    if (from > to) { const swap = from; from = to; to = swap; }
    const ss = getDatabase();
    const out = buildRevenueCompare_(all, from, to, revenueIdFinder_(readActiveRoster_(ss, true), readStageRenames_(ss)));
    if (!out.months.length) return { success: false, message: 'ไม่พบแผ่นงานในช่วงเดือนที่เลือก' };
    return Object.assign(out, { success: true, unit: 'Diamonds', from: from, to: to, available: all.map(d => d.month), thisMonth: todayKey_().slice(0, 7),
      unreadable: read.months.filter(m => read.byMonth[m] && !read.byMonth[m].ok),
      readAt: all.map(d => d.readAt).sort().pop() });
  } catch (e) {
    return { success: false, message: 'อ่านยอดจากชีตไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  }
}

/* ---------- Work schedule: VJ from the monthly sheet, holidays, OT and admin edits ---------- */
// VJ rows of the month tab: a revenue number = worked, OFF = off, HOLIDAY = holiday, leave text = leave.
// Days after the last day that has any mark in the sheet are not counted yet.
function computeSheetVjGrid_(ss, yearMonth, teamFilter) {
  const team = String(teamFilter || 'ALL').trim();
  const teamLower = team.toLowerCase();
  const monthStart = yearMonth + '-01';
  const monthEnd = monthLastDay_(yearMonth);
  const daysInMonth = Number(monthEnd.slice(8, 10));
  const opened = readWorkGridMonthTab_(yearMonth);
  if (opened.error) return opened.error;
  const parsed = opened.parsed, tab = opened.tab;
  const isMc = p => String(p.role || '').toUpperCase() === 'MC' || String(p.team || '').toUpperCase() === 'MC';
  const roster = readActiveRoster_(ss, true).filter(p => !isMc(p));
  const byNameTeam = {}, byName = {};
  roster.forEach(function(p) {
    const k = workGridNameKey_(p.stgeName);
    if (!k) return;
    byNameTeam[k + '|' + String(p.team || '').trim().toLowerCase()] = p;
    if (!byName[k]) byName[k] = [];
    byName[k].push(p);
  });
  let lastDay = 0;
  parsed.vjRows.forEach(function(v) { Object.keys(v.marks).forEach(function(d) { if (v.marks[d] && Number(d) > lastDay) lastDay = Number(d); }); });
  const leaves = readLeaves_(ss).filter(l => l.status === 'Approved' && l.startDate <= monthEnd && l.endDate >= monthStart);
  const rows = [];
  const seen = {};
  parsed.vjRows.forEach(function(v) {
    if (team !== 'ALL' && String(v.team || '').toLowerCase() !== teamLower) return;
    const key = workGridNameKey_(v.name);
    const person = byNameTeam[key + '|' + String(v.team || '').trim().toLowerCase()] || (byName[key] && byName[key].length === 1 ? byName[key][0] : null);
    const rowKey = key + '|' + String(v.team || '').toLowerCase();
    if (seen[rowKey]) return; // same VJ listed twice in one team block
    seen[rowKey] = true;
    const myLeaves = person ? leaves.filter(l => leaveBelongsTo_(l, person)) : [];
    const cells = [], emptyDays = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const date = yearMonth + '-' + String(d).padStart(2, '0');
      let mark = v.marks[d] || '';
      if (!mark) emptyDays.push(d);
      if (!mark && d <= lastDay && !(person && person.startDate && date < person.startDate)) mark = 'O';
      if (mark === 'O' && myLeaves.some(l => l.startDate <= date && l.endDate >= date)) mark = 'L';
      cells.push(mark);
    }
    rows.push({ stgeName: person ? person.stgeName : v.name, fullName: person ? (person.fullName || '') : '', employeeId: person ? (person.employeeId || '') : '', role: 'VJ',
      teams: v.team ? [v.team] : (person && person.team ? [person.team] : []), resigned: person ? !!person.resigned : false, notOnRoster: !person, days: cells.join(','), emptyDays: emptyDays });
  });
  const weekdays = [];
  for (let d = 1; d <= daysInMonth; d++) weekdays.push(isoWeekday_(yearMonth + '-' + String(d).padStart(2, '0')));
  return { success: true, source: 'SHEET', sheetName: tab.getName(), sourceUrl: 'https:\/\/docs.google.com/spreadsheets/d/' + opened.sourceId + '/edit#gid=' + tab.getSheetId(),
    month: yearMonth, role: 'VJ', team: team, daysInMonth: daysInMonth, weekdays: weekdays, countedDays: lastDay,
    judgeUntil: lastDay ? yearMonth + '-' + String(lastDay).padStart(2, '0') : '', lastScanDate: '', rows: rows, sheetHolidayDays: parsed.holidayDays || [],
    readAt: Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') };
}

// Fingerprint scans first; days the scans do not cover yet (or the whole month when there is no
// scan file) come from the monthly sheet. Sheet VJs that are not on the roster get their own row.
function mergeScanWithSheetGrid_(scan, sheet) {
  if (!sheet || !sheet.success) return scan;
  const byNameTeam = {}, byName = {};
  sheet.rows.forEach(function(r, i) {
    const k = workGridNameKey_(r.stgeName);
    byNameTeam[k + '|' + String(r.teams[0] || '').toLowerCase()] = i;
    if (!byName[k]) byName[k] = [];
    byName[k].push(i);
  });
  const used = {};
  let filled = 0;
  scan.rows.forEach(function(r) {
    const k = workGridNameKey_(r.stgeName);
    let idx = byNameTeam[k + '|' + String(r.teams[0] || '').toLowerCase()];
    if (idx == null && byName[k] && byName[k].length === 1) idx = byName[k][0];
    if (idx == null) return;
    used[idx] = true;
    const marks = String(r.days || '').split(',');
    const sheetMarks = String(sheet.rows[idx].days || '').split(',');
    for (let d = 0; d < scan.daysInMonth; d++) {
      if (!marks[d] && sheetMarks[d]) { marks[d] = sheetMarks[d]; filled++; }
    }
    r.days = marks.join(',');
  });
  sheet.rows.forEach(function(r, i) { if (!used[i]) { scan.rows.push(r); filled += String(r.days || '').split(',').filter(Boolean).length; } });
  scan.source = scan.lastScanDate ? 'AUTO' : 'SHEET';
  scan.noScan = !scan.lastScanDate;
  scan.sheetName = sheet.sheetName;
  scan.sourceUrl = sheet.sourceUrl;
  scan.readAt = sheet.readAt;
  scan.sheetHolidayDays = sheet.sheetHolidayDays || [];
  scan.sheetFilledCells = filled;
  scan.sheetUntil = sheet.countedDays;
  if (sheet.countedDays > scan.countedDays) { scan.countedDays = sheet.countedDays; scan.judgeUntil = sheet.judgeUntil; }
  return scan;
}

const WORKGRID_EDIT_SHEET_ = 'Workgrid_Edits';
const WORKGRID_EDIT_HEADERS_ = ['PERIOD', 'ROLE', 'NAME_KEY', 'STAGE_NAME', 'DAY', 'STATUS', 'OT_HOURS', 'NOTE', 'UPDATED_BY', 'UPDATED_AT'];
const WORKGRID_EDIT_STATUSES_ = ['W', 'O', 'L', 'H'];

function workGridPeriodText_(value) {
  return value instanceof Date ? Utilities.formatDate(value, 'Asia/Bangkok', 'yyyy-MM') : String(value || '').trim().replace(/^'/, '').slice(0, 7);
}

// Edits of one month: { 'ROLE|namekey|day': { status, ot, note, by, at, row } }. Not tied to a team.
function readWorkGridEdits_(ss, yearMonth) {
  const sheet = ss.getSheetByName(WORKGRID_EDIT_SHEET_);
  const map = {};
  if (!sheet || sheet.getLastRow() < 2) return map;
  sheet.getDataRange().getValues().slice(1).forEach(function(r, i) {
    if (workGridPeriodText_(r[0]) !== yearMonth) return;
    const day = Number(r[4]);
    if (!day) return;
    map[String(r[1] || '').trim().toUpperCase() + '|' + String(r[2] || '').trim() + '|' + day] = {
      status: String(r[5] || '').trim().toUpperCase(), ot: Number(r[6]) || 0, note: String(r[7] || ''), by: String(r[8] || ''),
      at: r[9] instanceof Date ? Utilities.formatDate(r[9], 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') : String(r[9] || '').slice(0, 16), row: i + 2 };
  });
  return map;
}

// OT from the OT page (Overtime_Logs), matched by stage name only: { 'namekey|day': { approved, pending } }.
function readWorkGridOvertime_(ss, yearMonth) {
  const map = {};
  const sheet = ss.getSheetByName('Overtime_Logs');
  if (!sheet || sheet.getLastRow() < 2) return map;
  sheet.getDataRange().getValues().slice(1).forEach(function(r) {
    const date = attendanceDateKey_(r[1]);
    if (date.slice(0, 7) !== yearMonth) return;
    const status = String(r[9] || 'Pending').trim();
    if (status === 'Rejected') return;
    const key = workGridNameKey_(r[2]) + '|' + Number(date.slice(8, 10));
    if (!map[key]) map[key] = { approved: 0, pending: 0 };
    map[key][status === 'Approved' ? 'approved' : 'pending'] += parseFloat(r[7]) || 0;
  });
  return map;
}

// Holidays of a grid that apply to one row on one day. An MC row lists every team worked that month,
// so an MC follows the holidays of their home team, plus the team they are booked with on that day.
function workGridHolidaysFor_(grid, row, day) {
  const booked = String((row.dayTeams || [])[day - 1] || '');
  const base = row.homeTeams && row.homeTeams.length ? row.homeTeams : (booked ? [] : row.teams || []);
  const teams = base.concat(booked ? booked.split(' + ') : [], row.memberTeams || []).map(t => String(t).toLowerCase());
  return grid.holidays.filter(h => h.day === day && (h.team.toUpperCase() === 'ALL' || teams.indexOf(h.team.toLowerCase()) >= 0));
}

// Adds holidays, OT and admin edits to a grid and recounts every row.
// Marks: W worked, O off, L leave, H holiday, '' not counted. Per-day flags: e edited, h worked on a holiday.
function finishWorkGrid_(ss, grid) {
  if (!grid || !grid.rows) return grid;
  const month = grid.month;
  const holidays = readHolidays_(ss).filter(h => h.date.slice(0, 7) === month);
  const sheetHol = {};
  (grid.sheetHolidayDays || []).forEach(d => { sheetHol[d] = true; });
  grid.holidays = holidays.map(h => ({ day: Number(h.date.slice(8, 10)), date: h.date, name: h.name, team: h.team }));
  (grid.sheetHolidayDays || []).forEach(function(d) {
    if (!grid.holidays.some(h => h.day === d && h.team.toUpperCase() === 'ALL')) grid.holidays.push({ day: d, date: month + '-' + String(d).padStart(2, '0'), name: 'HOLIDAY (ชีตรายเดือน)', team: 'ALL', fromSheet: true });
  });
  grid.holidays.sort((a, b) => a.day - b.day || a.team.localeCompare(b.team));
  const edits = readWorkGridEdits_(ss, month);
  const overtime = readWorkGridOvertime_(ss, month);
  grid.rows.forEach(function(r) {
    const key = workGridNameKey_(r.stgeName);
    const role = String(r.role || grid.role || '').toUpperCase();
    const marks = String(r.days || '').split(',');
    const ot = [], flags = [], rowEdits = {}, otLogs = {}, names = {};
    let worked = 0, off = 0, leave = 0, hol = 0, otDays = 0, otHours = 0, holidayWork = 0;
    for (let d = 1; d <= grid.daysInMonth; d++) {
      let m = marks[d - 1] || '';
      const dayHolidays = workGridHolidaysFor_(grid, r, d);
      const holiday = dayHolidays.length > 0;
      if (holiday) names[d] = dayHolidays.map(h => h.name).join(', ');
      if (m === 'O' && holiday) m = 'H';
      const edit = edits[role + '|' + key + '|' + d];
      let flag = '';
      if (edit) {
        rowEdits[d] = { status: edit.status, ot: edit.ot, note: edit.note, by: edit.by, at: edit.at, base: m };
        if (WORKGRID_EDIT_STATUSES_.indexOf(edit.status) >= 0) m = edit.status;
        flag += 'e';
      }
      const log = overtime[key + '|' + d];
      if (log) otLogs[d] = log;
      const hours = (edit ? edit.ot : 0) + (log ? log.approved : 0);
      if (m === 'W' && holiday) { flag += 'h'; holidayWork++; }
      if (hours > 0 || (m === 'W' && holiday)) otDays++;
      otHours += hours;
      if (m === 'W') worked++;
      else if (m === 'O') off++;
      else if (m === 'L') { leave++; off++; }
      else if (m === 'H') hol++;
      marks[d - 1] = m;
      ot.push(hours ? Math.round(hours * 100) / 100 : '');
      flags.push(flag);
    }
    r.days = marks.join(',');
    r.ot = ot.join(',');
    r.flags = flags.join(',');
    r.edits = rowEdits;
    r.otLogs = otLogs;
    r.holidayNames = names;
    r.workedDays = worked; r.offDays = off; r.leaveDays = leave; r.holidayDays = hol;
    r.otDays = otDays; r.otHours = Math.round(otHours * 100) / 100; r.holidayWorkDays = holidayWork;
  });
  grid.rows.sort((a, b) => b.workedDays - a.workedDays || a.offDays - b.offDays || a.stgeName.localeCompare(b.stgeName));
  return grid;
}

// Admin edits one day of one person (any team): status W/O/L/H or '' = as the source says, OT hours, note.
function saveWorkGridCell(yearMonth, role, stgeName, day, change, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'Admin');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const month = String(yearMonth || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { success: false, message: 'เดือนไม่ถูกต้อง' };
  const roleText = String(role || '').trim().toUpperCase().slice(0, 40);
  const name = String(stgeName || '').trim();
  const key = workGridNameKey_(name);
  const d = Number(day);
  const daysInMonth = Number(monthLastDay_(month).slice(8, 10));
  if (!roleText || !key || name.length > 150) return { success: false, message: 'ไม่พบชื่อพนักงาน' };
  if (!Number.isInteger(d) || d < 1 || d > daysInMonth) return { success: false, message: 'วันที่ไม่ถูกต้อง' };
  change = change || {};
  const status = String(change.status || '').trim().toUpperCase();
  if (status && WORKGRID_EDIT_STATUSES_.indexOf(status) < 0) return { success: false, message: 'สถานะไม่ถูกต้อง' };
  const ot = change.otHours === '' || change.otHours == null ? 0 : Number(change.otHours);
  if (!isFinite(ot) || ot < 0 || ot > 24) return { success: false, message: 'ชั่วโมง OT ต้องอยู่ระหว่าง 0 ถึง 24' };
  const note = String(change.note || '').trim();
  if (note.length > 300) return { success: false, message: 'หมายเหตุยาวเกิน 300 ตัวอักษร' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ensureSheetWithHeaders_(ss, WORKGRID_EDIT_SHEET_, WORKGRID_EDIT_HEADERS_);
    const existing = readWorkGridEdits_(ss, month)[roleText + '|' + key + '|' + d];
    const by = authUser.name || authUser.username;
    const otText = String(Math.round(ot * 100) / 100);
    const detail = month + '-' + String(d).padStart(2, '0') + ' ' + name + ' (' + roleText + ') ' + (status || 'ตามข้อมูล') + (ot ? ' OT ' + otText + ' ชม.' : '');
    if (!status && !ot && !note) {
      if (existing) { sheet.deleteRow(existing.row); bumpDataVersion_(); }
      logSystemAction_('Admin', by, 'WORKGRID_EDIT_CLEAR', clientIp, detail);
      return { success: true, message: 'ล้างการแก้ไขแล้ว' };
    }
    const values = [month, roleText, key, name, String(d), status, otText, note, by, nowText_()];
    if (existing) {
      const range = sheet.getRange(existing.row, 1, 1, values.length);
      range.setNumberFormat('@');
      range.setValues([values.map(v => safeImportCellText_(v))]);
      bumpDataVersion_();
    } else {
      appendTextRow_(sheet, values);
    }
    logSystemAction_('Admin', by, 'WORKGRID_EDIT', clientIp, detail);
    return { success: true, message: 'บันทึกแล้ว' };
  } catch (e) {
    return { success: false, message: 'บันทึกไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Working-day calculation with manual overrides ---------- */
const WORKDAY_SHEET_ = 'Workday_Overrides';
const WORKDAY_HEADERS_ = ['PERIOD', 'EMPLOYEE_ID', 'STAGE_NAME', 'TEAM', 'DAYS', 'NOTE', 'UPDATED_BY', 'UPDATED_AT'];

function workdayKey_(employeeId, stgeName, team) {
  return employeeId ? 'ID:' + String(employeeId).trim().toLowerCase() : 'N:' + String(stgeName || '').trim().toLowerCase() + '|' + String(team || '').trim().toLowerCase();
}

function readWorkdayOverrides_(ss, month) {
  const sheet = ss.getSheetByName(WORKDAY_SHEET_);
  const map = {};
  if (!sheet || sheet.getLastRow() < 2) return map;
  sheet.getDataRange().getValues().slice(1).forEach(function(r, i) {
    const period = r[0] instanceof Date ? Utilities.formatDate(r[0], 'Asia/Bangkok', 'yyyy-MM') : String(r[0] || '').trim().replace(/^'/, '').slice(0, 7);
    if (period !== month || r[4] === '' || r[4] == null) return;
    map[workdayKey_(r[1], r[2], r[3])] = { days: Number(r[4]), note: String(r[5] || ''), updatedBy: String(r[6] || ''), updatedAt: r[7] ? Utilities.formatDate(new Date(r[7]), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') : '', row: i + 2 };
  });
  return map;
}

// Working days per person from the monthly sheet (the reference), one entry per roster person:
// { until, untilMin, people: { key: { marks: {day: 'W'|'O'|'L'|'H'}, empty: {day: true} } }, unmatched, errors }.
// Marks are the ones on the schedule page (holidays and admin edits included). Days after today are
// left out: the sheet can hold planned MC days that have not been worked yet.
function readSheetWorkdays_(ss, month) {
  const today = todayKey_();
  const maxDay = month < today.slice(0, 7) ? 31 : month === today.slice(0, 7) ? Number(today.slice(8, 10)) : 0;
  const out = { sheetName: '', readAt: '', until: 0, untilMin: 0, people: {}, unmatched: [], errors: [] };
  const roster = readActiveRoster_(ss);
  const isMc = p => p.role.toUpperCase() === 'MC' || p.team.toUpperCase() === 'MC';
  const keyOf = p => workdayKey_(p.employeeId, p.stgeName, p.team);
  const rank = { W: 4, L: 3, H: 2, O: 1 };
  ['VJ', 'MC'].forEach(function(role) {
    const grid = monthlyWorkGridResult_(month, role, 'ALL', 'SHEET');
    if (!grid.success) { if (out.errors.indexOf(grid.message) < 0) out.errors.push(grid.message); return; }
    out.sheetName = grid.sheetName;
    out.readAt = grid.readAt;
    const until = Math.min(grid.countedDays || 0, maxDay);
    if (!until) return;
    out.until = Math.max(out.until, until);
    out.untilMin = out.untilMin ? Math.min(out.untilMin, until) : until;
    grid.rows.forEach(function(r) {
      const marks = String(r.days || '').split(',');
      const empty = {};
      (r.emptyDays || []).forEach(d => { empty[d] = true; });
      const edited = Object.keys(r.edits || {}).length > 0;
      // A name with nothing filled in tells nothing about the month; that person stays on the scans.
      const filled = role === 'MC' ? (r.teams || []).length > 0 : marks.some((m, i) => m && i < until && !empty[i + 1]);
      if (!filled && !edited) return;
      const label = r.stgeName + (r.teams && r.teams[0] ? ' (' + r.teams[0] + ')' : '');
      if (r.notOnRoster) { out.unmatched.push(label); return; }
      const nameKey = workGridNameKey_(r.stgeName);
      const persons = roster.filter(p => isMc(p) === (role === 'MC') && workGridNameKey_(p.stgeName) === nameKey
        && (role === 'MC' || (r.employeeId ? p.employeeId === r.employeeId : (r.teams || []).some(t => t.toLowerCase() === p.team.toLowerCase()))));
      if (!persons.length) { if (!r.resigned) out.unmatched.push(label); return; }
      persons.forEach(function(p) { const k = keyOf(p); if (!out.people[k]) out.people[k] = { marks: {}, empty: {} }; });
      for (let d = 1; d <= until; d++) {
        const m = marks[d - 1];
        if (!m) continue;
        // An MC listed under several teams: a worked day belongs to one of the entries only, so it is never paid twice.
        const dayTeams = String((r.dayTeams || [])[d - 1] || '').toLowerCase().split(' + ');
        const owner = m === 'W' && persons.length > 1 ? (persons.filter(p => dayTeams.indexOf(p.team.toLowerCase()) >= 0)[0] || persons[0]) : null;
        persons.forEach(function(p) {
          const target = out.people[keyOf(p)];
          const mark = owner && owner !== p ? 'O' : m;
          const had = target.marks[d];
          if (!had || rank[mark] > rank[had]) target.marks[d] = mark;
          // Two sheet rows of the same VJ: empty only when no row says anything about the day.
          const isEmpty = !!empty[d] && mark === 'O' && !(r.edits && r.edits[d]);
          target.empty[d] = isEmpty && (!had || target.empty[d] === true);
        });
      }
    });
  });
  return out;
}

// Working days: the monthly sheet is the reference. Someone the sheet does not cover (or everyone, when
// the month has no tab) is counted from the fingerprint scans, and each row says which source it used.
// Late / early minutes, hours and OT always come from the scans and the OT page.
function getWorkdayCalc(yearMonth, team, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'HR')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const base = getAttendanceExceptions(yearMonth, team, currentUser);
  if (!base || !base.success) return base;
  const month = String(yearMonth).trim();
  const ss = getDatabase();
  let sheet;
  try { sheet = readSheetWorkdays_(ss, month); } catch (e) { sheet = { until: 0, people: {}, unmatched: [], errors: ['อ่านชีตรายเดือนไม่สำเร็จ: ' + (e && e.message ? e.message : e)] }; }
  // Leave and planned days counted up to the last sheet day, also when the scans stop earlier.
  const planned = {};
  if (sheet.until) {
    const untilKey = month + '-' + String(sheet.until).padStart(2, '0');
    cachedResult_('exceptionsUntil', [month, String(team || 'ALL'), untilKey], function() {
      const result = computeAttendanceExceptions_(ss, month, String(team || 'ALL'), { judgeUntil: untilKey });
      result.success = true;
      return result;
    }).rows.forEach(function(r) { planned[workdayKey_(r.employeeId, r.stgeName, r.team)] = r; });
  }
  const overrides = readWorkdayOverrides_(ss, month);
  let scanRows = 0;
  const rows = base.rows.map(function(scan) {
    const key = workdayKey_(scan.employeeId, scan.stgeName, scan.team);
    const person = sheet.people[key];
    const plan = planned[key];
    const r = Object.assign({}, scan, { details: undefined, scanDays: scan.presentDays, calculatedDays: scan.presentDays, daySource: 'SCAN' });
    if (person && plan) {
      const count = { W: 0, O: 0, L: 0, H: 0 };
      Object.keys(person.marks).forEach(d => { count[person.marks[d]]++; });
      const dayOf = x => Number(x.date.slice(8, 10));
      const systemLeave = {};
      plan.details.forEach(x => { if (x.type === 'LEAVE') systemLeave[dayOf(x)] = true; });
      const sheetLeave = Object.keys(person.marks).filter(d => person.marks[d] === 'L' && !systemLeave[d]).length;
      r.daySource = 'SHEET';
      r.calculatedDays = count.W;
      r.holidayDays = count.H;
      r.scheduledDays = plan.scheduledDays;
      r.leaveDays = plan.leaveDays + sheetLeave;
      r.leaveByType = Object.assign({}, plan.leaveByType);
      if (sheetLeave) r.leaveByType.OTHER = (r.leaveByType.OTHER || 0) + sheetLeave;
      // Absent only when neither source knows the day: no scan and an empty cell in the sheet.
      r.absentDays = plan.details.filter(x => x.type === 'ABSENT' && x.date <= base.judgeUntil && person.empty[dayOf(x)]).length;
    } else scanRows++;
    const o = overrides[key] || (r.employeeId ? overrides[workdayKey_('', r.stgeName, r.team)] : null);
    return Object.assign(r, { overrideDays: o ? o.days : null, overrideNote: o ? o.note : '', overrideBy: o ? o.updatedBy : '', overrideAt: o ? o.updatedAt : '', finalDays: o ? o.days : r.calculatedDays });
  });
  const sheetUntil = sheet.until ? month + '-' + String(sheet.untilMin).padStart(2, '0') : '';
  // judgeUntil = the day every row is counted up to (payroll warns when it is before the month end).
  const judgeUntil = scanRows === rows.length ? base.judgeUntil : !scanRows ? sheetUntil : [sheetUntil, base.judgeUntil].sort()[0];
  return { success: true, judgeUntil: judgeUntil, scanUntil: base.judgeUntil, lastScanDate: base.lastScanDate, sheetUntil: sheetUntil, sheetName: sheet.sheetName || '',
    sheetReadAt: sheet.readAt || '', sheetErrors: sheet.errors, unmatched: sheet.unmatched, scanRows: scanRows, rows: rows };
}

function saveWorkdayOverrides(yearMonth, entries, currentUser, clientIp) {
  const session = isAuthorizedUser_(currentUser, 'HR');
  if (!session) return { success: false, message: 'ไม่มีสิทธิ์แก้ไข' };
  const month = String(yearMonth || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { success: false, message: 'กรุณาเลือกเดือน' };
  if (!Array.isArray(entries) || !entries.length) return { success: false, message: 'ไม่มีรายการที่แก้ไข' };
  if (entries.length > 500) return { success: false, message: 'บันทึกได้ครั้งละไม่เกิน 500 คน' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = getDatabase();
    const sheet = ensureSheetWithHeaders_(ss, WORKDAY_SHEET_, WORKDAY_HEADERS_);
    const existing = readWorkdayOverrides_(ss, month);
    const allRows = sheet.getLastRow() >= 2 ? sheet.getDataRange().getValues() : [];
    const findRow = function(key) {
      for (let i = 1; i < allRows.length; i++) {
        const period = allRows[i][0] instanceof Date ? Utilities.formatDate(allRows[i][0], 'Asia/Bangkok', 'yyyy-MM') : String(allRows[i][0] || '').trim().replace(/^'/, '').slice(0, 7);
        if (period === month && workdayKey_(allRows[i][1], allRows[i][2], allRows[i][3]) === key) return i + 1;
      }
      return -1;
    };
    let saved = 0, cleared = 0;
    entries.forEach(function(e) {
      const stge = String(e && e.stgeName || '').trim();
      if (!stge) return;
      const key = workdayKey_(e.employeeId, stge, e.team);
      const raw = e.days === '' || e.days == null ? '' : Number(e.days);
      if (raw !== '' && (!isFinite(raw) || raw < 0 || raw > 31 || Math.round(raw * 2) !== raw * 2)) throw new Error('จำนวนวันของ ' + stge + ' ต้องเป็น 0–31 (ทีละครึ่งวัน)');
      const row = findRow(key);
      const values = ["'" + month, String(e.employeeId || ''), stge, String(e.team || ''), raw === '' ? '' : raw, safeImportCellText_(String(e.note || '').slice(0, 200)), String(session.name || session.username), new Date()];
      if (row > 0) { sheet.getRange(row, 1, 1, values.length).setValues([values]); }
      else if (raw !== '') { sheet.appendRow(values); allRows.push(values); }
      if (raw === '') cleared++; else saved++;
    });
    bumpDataVersion_();
    logSystemAction_('Admin', session.username, 'SAVE_WORKDAYS', clientIp, 'บันทึกวันทำงานเดือน ' + month + ': แก้ ' + saved + ' คน, ล้าง ' + cleared + ' คน');
    return { success: true, message: 'บันทึกวันทำงานแล้ว ' + saved + ' คน' + (cleared ? ' · ใช้ค่าคำนวณ ' + cleared + ' คน' : '') };
  } catch (err) {
    return { success: false, message: String(err && err.message || err) };
  } finally {
    lock.releaseLock();
  }
}

function getMyAttendanceExceptions(yearMonth, currentUser) {
  const session = isAuthorizedUser_(currentUser, 'Employee');
  if (!session) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const month = String(yearMonth || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { success: false, message: 'กรุณาเลือกเดือน' };
  const ss = getDatabase();
  const person = findRosterPersonForSession_(ss, session);
  if (!person) return { success: false, message: 'ไม่สามารถยืนยันข้อมูลพนักงานได้' };
  return cachedResult_('myExceptions', [month, person.employeeId || '', person.stgeName, person.team, todayKey_()], function() {
    const result = computeAttendanceExceptions_(ss, month, 'ALL', { person: person });
    return { success: true, judgeUntil: result.judgeUntil, row: result.rows[0] };
  });
}

// ------------------------------- E-mail alerts -------------------------------

function getNotifySettings_() {
  let saved = {};
  try { saved = JSON.parse(PropertiesService.getScriptProperties().getProperty(NOTIFY_SETTINGS_KEY_) || '{}'); } catch (e) {}
  return {
    emails: Array.isArray(saved.emails) ? saved.emails.filter(isValidEmail_) : [],
    onLeave: saved.onLeave !== false,
    onOvertime: saved.onOvertime !== false,
    dailyDigest: saved.dailyDigest !== false,
    digestHour: Number.isInteger(saved.digestHour) && saved.digestHour >= 0 && saved.digestHour <= 23 ? saved.digestHour : 9
  };
}

function isValidEmail_(value) { return /^[^\s@<>(),;:"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/.test(String(value || '')); }

function sendAdminEmail_(subject, lines) {
  // Admins who linked their LINE (AceLine.gs) get the same alert there, with or without e-mail.
  try { if (typeof aceLineAdminAlert_ === 'function') aceLineAdminAlert_(subject, lines); } catch (e) {}
  const settings = getNotifySettings_();
  if (!settings.emails.length) return { success: false, message: 'ยังไม่ได้ตั้งค่าอีเมลผู้รับ' };
  try {
    if (MailApp.getRemainingDailyQuota() < 1) return { success: false, message: 'โควตาอีเมลของวันนี้หมดแล้ว' };
    MailApp.sendEmail({ to: settings.emails.join(','), subject: '[ACE WORK ATTENDANCE] ' + subject, body: lines.join('\n') + '\n\n-- ส่งอัตโนมัติจากระบบ ACE Work Attendance', name: 'ACE Work Attendance' });
    return { success: true };
  } catch (e) {
    console.warn('E-mail failed: ' + e);
    return { success: false, message: 'ส่งอีเมลไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  }
}

function notifyLeaveRequested_(info) {
  try {
    if (!getNotifySettings_().onLeave) return;
    const portion = info.portion === 'AM' ? ' (ครึ่งเช้า)' : info.portion === 'PM' ? ' (ครึ่งบ่าย)' : '';
    sendAdminEmail_('คำขอลาใหม่: ' + info.person.stgeName + ' (' + info.person.team + ')', [
      'มีคำขอลารออนุมัติ',
      'พนักงาน: ' + info.person.stgeName + ' / ทีม ' + info.person.team + (info.person.employeeId ? ' / ' + info.person.employeeId : ''),
      'ประเภท: ' + info.type.label + portion,
      'วันที่: ' + info.startDate + (info.endDate !== info.startDate ? ' ถึง ' + info.endDate : '') + ' (' + info.days + ' วันทำงาน)',
      'เหตุผล: ' + (info.reason || '-'),
      '',
      'เข้าระบบเพื่ออนุมัติได้ที่เมนู "วันลา & วันหยุด"'
    ]);
  } catch (e) {}
}

function notifyOvertimeRequested_(info) {
  try {
    if (!getNotifySettings_().onOvertime) return;
    sendAdminEmail_('คำขอ OT ใหม่: ' + info.name + ' (' + info.team + ')', [
      'มีรายการ OT รออนุมัติ',
      'พนักงาน: ' + info.name + ' / ทีม ' + info.team,
      'วันที่: ' + info.date + ' เวลา ' + info.startTime.slice(0, 5) + '–' + info.endTime.slice(0, 5) + ' (' + info.hours + ' ชม.)',
      'หมายเหตุ: ' + (info.reason || '-'),
      '',
      'เข้าระบบเพื่ออนุมัติได้ที่เมนู "บันทึก OT รายเดือน"'
    ]);
  } catch (e) {}
}

function buildDailyDigest_(ss, dateKey) {
  const result = computeAttendanceExceptions_(ss, dateKey.slice(0, 7), 'ALL', { judgeUntil: dateKey });
  const lines = ['สรุปการลงเวลาวันที่ ' + dateKey, ''];
  if (result.lastScanDate < dateKey) {
    lines.push('ยังไม่มีข้อมูลสแกนนิ้วของวันที่ ' + dateKey + ' ในระบบ (นำเข้าล่าสุด: ' + (result.lastScanDate || 'ยังไม่มีในเดือนนี้') + ')');
  } else {
    const pick = type => result.rows.map(r => ({ r: r, d: r.details.find(d => d.date === dateKey && d.type === type) })).filter(x => x.d);
    const section = function(title, items, withTime) {
      lines.push(title + ' (' + items.length + ' คน)');
      items.slice(0, 100).forEach(x => lines.push('  - ' + x.r.stgeName + ' / ' + x.r.team + (withTime && x.d.time ? ' : ' + x.d.time : '')));
      if (items.length > 100) lines.push('  ... และอีก ' + (items.length - 100) + ' คน');
      lines.push('');
    };
    section('ขาดงาน', pick('ABSENT'), false);
    section('มาสาย', pick('LATE'), true);
    section('ออกก่อนเวลา', pick('EARLY'), true);
    section('ไม่มีเวลาออก', pick('NO_OUT'), true);
    section('ลา', pick('LEAVE').map(x => ({ r: x.r, d: { time: x.d.label } })), true);
  }
  const pendingLeave = readLeaves_(ss).filter(l => l.status === 'Pending').length;
  let pendingOt = 0;
  const otSheet = ss.getSheetByName('Overtime_Logs');
  if (otSheet && otSheet.getLastRow() > 1) pendingOt = otSheet.getDataRange().getValues().slice(1).filter(r => String(r[9] || '') === 'Pending').length;
  const pendingCorrections = readCorrections_(ss).filter(c => c.status === 'Pending').length;
  lines.push('รออนุมัติ: วันลา ' + pendingLeave + ' รายการ / OT ' + pendingOt + ' รายการ / แก้เวลา ' + pendingCorrections + ' รายการ');
  return lines;
}

// ------------------------------ Backups & triggers ---------------------------

function getBackupHour_() {
  const raw = PropertiesService.getScriptProperties().getProperty('BACKUP_HOUR');
  const hour = raw === null || raw === '' ? NaN : Number(raw);
  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 2;
}

// Accepts a Drive folder link or ID; returns the ID or '' when the text has none.
function driveFolderIdFromText_(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  const m = value.match(/folders\/([A-Za-z0-9_-]{10,})/) || value.match(/[?&]id=([A-Za-z0-9_-]{10,})/) || value.match(/^([A-Za-z0-9_-]{10,})$/);
  return m ? m[1] : '';
}

function isDriveAuthError_(text) { return /auth\/drive|DriveApp|อนุญาต|permission|authoriz/i.test(String(text || '')); }

function getBackupFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('BACKUP_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const folder = DriveApp.createFolder('ACE Attendance Backups');
  props.setProperty('BACKUP_FOLDER_ID', folder.getId());
  return folder;
}

function backupDatabase_() {
  const props = PropertiesService.getScriptProperties();
  try {
    const db = getDatabase();
    const folder = getBackupFolder_();
    const name = BACKUP_PREFIX_ + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd_HHmm');
    DriveApp.getFileById(db.getId()).makeCopy(name, folder);
    const keepDays = Math.max(7, Math.min(Number(props.getProperty('BACKUP_KEEP_DAYS')) || 30, 365));
    const cutoff = Date.now() - keepDays * 86400000;
    const backups = [];
    const files = folder.getFiles();
    while (files.hasNext()) { const file = files.next(); if (String(file.getName()).indexOf(BACKUP_PREFIX_) === 0) backups.push(file); }
    backups.sort((a, b) => b.getDateCreated().getTime() - a.getDateCreated().getTime());
    let removed = 0;
    backups.forEach(function(file, index) { if (index >= 3 && file.getDateCreated().getTime() < cutoff) { file.setTrashed(true); removed++; } });
    props.setProperty('LAST_BACKUP_AT', nowText_());
    props.setProperty('LAST_BACKUP_NAME', name);
    props.deleteProperty('LAST_BACKUP_ERROR');
    return { success: true, name: name, kept: backups.length - removed, removed: removed, folderUrl: folder.getUrl() };
  } catch (e) {
    props.setProperty('LAST_BACKUP_ERROR', nowText_() + ' ' + String(e && e.message ? e.message : e).slice(0, 300));
    const text = String(e && e.message ? e.message : e);
    return { success: false, needsAuthorization: isDriveAuthError_(text), message: isDriveAuthError_(text)
      ? 'สคริปต์ยังไม่ได้รับสิทธิ์ Google Drive: เจ้าของโปรเจกต์ต้องเปิด Apps Script editor เลือกฟังก์ชัน authorizeAutomation กด Run แล้วกดอนุญาต จากนั้นกด "บันทึกและเปิดใช้งาน" อีกครั้ง'
      : 'สำรองข้อมูลไม่สำเร็จ: ' + text };
  }
}

// Trigger handlers are public so time-based triggers can call them; they only run when
// the event comes from one of this project's own triggers, not from the web page.
function isFromProjectTrigger_(e) {
  if (!e || !e.triggerUid) return false;
  return ScriptApp.getProjectTriggers().some(t => String(t.getUniqueId()) === String(e.triggerUid));
}

function nightlyBackupTrigger(e) {
  if (!isFromProjectTrigger_(e)) return;
  let result;
  try { result = backupDatabase_(); } catch (err) { result = { success: false, message: String(err && err.message ? err.message : err) }; }
  if (!result.success) sendAdminEmail_('สำรองข้อมูลไม่สำเร็จ', [result.message, '', 'กรุณาเข้าเมนู "สำรองข้อมูล & แจ้งเตือน" แล้วกด "สำรองตอนนี้" เพื่อลองอีกครั้ง']);
}

function dailyDigestTrigger(e) {
  if (!isFromProjectTrigger_(e)) return;
  if (!getNotifySettings_().dailyDigest) return;
  const yesterday = addDaysToKey_(todayKey_(), -1);
  let lines;
  try { lines = buildDailyDigest_(getDatabase(), yesterday); }
  catch (err) { lines = ['สร้างสรุปรายวันไม่สำเร็จ: ' + (err && err.message ? err.message : err)]; }
  sendAdminEmail_('สรุปการลงเวลา ' + yesterday, lines);
  PropertiesService.getScriptProperties().setProperty('LAST_DIGEST_AT', nowText_());
}

function installAutomationTriggers_() {
  const handlers = ['nightlyBackupTrigger', 'dailyDigestTrigger'];
  ScriptApp.getProjectTriggers().forEach(t => { if (handlers.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('nightlyBackupTrigger').timeBased().everyDays(1).atHour(getBackupHour_()).inTimezone('Asia/Bangkok').create();
  ScriptApp.newTrigger('dailyDigestTrigger').timeBased().everyDays(1).atHour(getNotifySettings_().digestHour).inTimezone('Asia/Bangkok').create();
  PropertiesService.getScriptProperties().setProperty('AUTOMATION_INSTALLED_AT', nowText_());
}

function getAutomationStatus(currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Super Admin')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const props = PropertiesService.getScriptProperties();
  const handlers = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
  let folderUrl = '';
  try { const id = props.getProperty('BACKUP_FOLDER_ID'); if (id) folderUrl = DriveApp.getFolderById(id).getUrl(); } catch (e) {}
  let quota = null;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e) {}
  return {
    success: true,
    backupScheduled: handlers.indexOf('nightlyBackupTrigger') >= 0,
    digestScheduled: handlers.indexOf('dailyDigestTrigger') >= 0,
    lastBackupAt: props.getProperty('LAST_BACKUP_AT') || '',
    lastBackupName: props.getProperty('LAST_BACKUP_NAME') || '',
    lastBackupError: props.getProperty('LAST_BACKUP_ERROR') || '',
    keepDays: Math.max(7, Math.min(Number(props.getProperty('BACKUP_KEEP_DAYS')) || 30, 365)),
    folderUrl: folderUrl,
    folderId: props.getProperty('BACKUP_FOLDER_ID') || '',
    backupHour: getBackupHour_(),
    needsAuthorization: isDriveAuthError_(props.getProperty('LAST_BACKUP_ERROR')),
    lastDigestAt: props.getProperty('LAST_DIGEST_AT') || '',
    notify: getNotifySettings_(),
    mailQuota: quota
  };
}

function runBackupNow(currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'Super Admin');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const result = backupDatabase_();
  logSystemAction_('Super Admin', authUser.name, 'BACKUP_NOW', clientIp, result.success ? result.name : result.message);
  if (result.success) result.message = 'สำรองข้อมูลแล้ว: ' + result.name + (result.removed ? ' (ลบไฟล์เก่า ' + result.removed + ' ไฟล์)' : '');
  return result;
}

function saveAutomationSettings(settings, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'Super Admin');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  settings = settings || {};
  const emails = String(settings.emails || '').split(/[\s,;]+/).map(v => v.trim()).filter(Boolean);
  if (emails.length > 10) return { success: false, message: 'ใส่อีเมลได้ไม่เกิน 10 รายการ' };
  const invalid = emails.filter(v => !isValidEmail_(v));
  if (invalid.length) return { success: false, message: 'อีเมลไม่ถูกต้อง: ' + invalid.slice(0, 3).join(', ') };
  const digestHour = Number(settings.digestHour);
  if (!Number.isInteger(digestHour) || digestHour < 0 || digestHour > 23) return { success: false, message: 'เวลาส่งสรุปรายวันต้องเป็น 0–23 นาฬิกา' };
  const keepDays = Number(settings.keepDays);
  if (!Number.isInteger(keepDays) || keepDays < 7 || keepDays > 365) return { success: false, message: 'เก็บไฟล์สำรองได้ 7–365 วัน' };
  const backupHour = settings.backupHour == null || settings.backupHour === '' ? getBackupHour_() : Number(settings.backupHour);
  if (!Number.isInteger(backupHour) || backupHour < 0 || backupHour > 23) return { success: false, message: 'เวลาสำรองข้อมูลต้องเป็น 0–23 นาฬิกา' };
  const folderText = String(settings.backupFolder || '').trim();
  const folderId = driveFolderIdFromText_(folderText);
  if (folderText && !folderId) return { success: false, message: 'ลิงก์โฟลเดอร์ Google Drive ไม่ถูกต้อง (คัดลอกลิงก์จากแถบที่อยู่ของโฟลเดอร์)' };
  if (folderId) {
    try { DriveApp.getFolderById(folderId).getName(); }
    catch (e) { return { success: false, message: isDriveAuthError_(e && e.message) ? 'สคริปต์ยังไม่ได้รับสิทธิ์ Google Drive: เจ้าของโปรเจกต์ต้องเปิด Apps Script editor เลือกฟังก์ชัน authorizeAutomation แล้วกด Run และกดอนุญาตก่อน' : 'เปิดโฟลเดอร์นี้ไม่ได้ ตรวจว่าบัญชีเจ้าของสคริปต์มีสิทธิ์แก้ไขโฟลเดอร์' }; }
  }
  const value = { emails: Array.from(new Set(emails)), onLeave: !!settings.onLeave, onOvertime: !!settings.onOvertime, dailyDigest: !!settings.dailyDigest, digestHour: digestHour };
  const props = PropertiesService.getScriptProperties();
  props.setProperty('BACKUP_HOUR', String(backupHour));
  if (folderId) props.setProperty('BACKUP_FOLDER_ID', folderId);
  props.setProperty(NOTIFY_SETTINGS_KEY_, JSON.stringify(value));
  props.setProperty('BACKUP_KEEP_DAYS', String(keepDays));
  try {
    installAutomationTriggers_();
  } catch (e) {
    return { success: false, message: 'บันทึกการตั้งค่าแล้ว แต่ตั้งเวลาอัตโนมัติไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  }
  logSystemAction_('Super Admin', authUser.name, 'UPDATE_AUTOMATION', clientIp, 'อีเมล ' + value.emails.length + ' รายการ, สรุปรายวัน ' + (value.dailyDigest ? digestHour + ':00' : 'ปิด') + ', เก็บสำรอง ' + keepDays + ' วัน');
  return { success: true, message: 'บันทึกแล้ว ระบบจะสำรองข้อมูลทุกวันเวลา ' + String(backupHour).padStart(2, '0') + ':00' + (value.dailyDigest ? ' และส่งสรุปรายวันเวลา ' + String(digestHour).padStart(2, '0') + ':00' : '') };
}

function sendTestEmail(currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'Super Admin');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const yesterday = addDaysToKey_(todayKey_(), -1);
  const result = sendAdminEmail_('ทดสอบการแจ้งเตือน (ตัวอย่างสรุปวันที่ ' + yesterday + ')', ['นี่คืออีเมลทดสอบจาก ' + (authUser.name || authUser.username), ''].concat(buildDailyDigest_(getDatabase(), yesterday)));
  logSystemAction_('Super Admin', authUser.name, 'TEST_EMAIL', clientIp, result.success ? 'ส่งสำเร็จ' : result.message);
  return result.success ? { success: true, message: 'ส่งอีเมลทดสอบแล้ว กรุณาตรวจกล่องจดหมาย (รวมถึงสแปม)' } : result;
}

// Run once from the Apps Script editor (select "authorizeAutomation" and press Run) after
// updating the code, so Google asks the owner to allow Drive (backups), Gmail (alerts) and
// triggers. It only reads harmless values, so it is safe to leave public.
function authorizeAutomation() {
  DriveApp.getRootFolder().getName();
  MailApp.getRemainingDailyQuota();
  ScriptApp.getProjectTriggers();
  return 'ok';
}

/**
 * ============================================================================
 * Time corrections: an employee who forgot to scan asks for a fixed time-in /
 * time-out with a reason; an admin approves it and the attendance log is updated.
 * ============================================================================
 */
const CORRECTION_SHEET_ = 'Time_Corrections';
const CORRECTION_HEADERS_ = ['CorrectionID', 'EmployeeID', 'StageName', 'Team', 'Date', 'TimeIn', 'TimeOut', 'Reason', 'Status', 'RequestedBy', 'RequestedAt', 'ReviewedBy', 'ReviewedAt', 'ReviewNote', 'LogID', 'OldTimeIn', 'OldTimeOut'];

function readCorrections_(ss) {
  return sheetObjects_(ss.getSheetByName(CORRECTION_SHEET_)).map(function(item) {
    return {
      row: item._row,
      correctionId: String(item.CorrectionID || ''),
      employeeId: String(item.EmployeeID || '').trim(),
      stgeName: String(item.StageName || '').trim(),
      team: String(item.Team || '').trim(),
      date: attendanceDateKey_(item.Date),
      timeIn: normalizeImportTime_(formatDateOrTime(item.TimeIn)) || '',
      timeOut: normalizeImportTime_(formatDateOrTime(item.TimeOut)) || '',
      reason: String(item.Reason || ''),
      status: String(item.Status || 'Pending'),
      requestedBy: String(item.RequestedBy || ''),
      requestedAt: formatDateString(item.RequestedAt),
      reviewedBy: String(item.ReviewedBy || ''),
      reviewedAt: item.ReviewedAt ? formatDateString(item.ReviewedAt) : '',
      reviewNote: String(item.ReviewNote || ''),
      oldTimeIn: String(item.OldTimeIn || ''),
      oldTimeOut: String(item.OldTimeOut || '')
    };
  }).filter(item => item.correctionId).map(function(item) {
    if (item.timeIn === '-') item.timeIn = '';
    if (item.timeOut === '-') item.timeOut = '';
    return item;
  });
}

// The attendance row for a person and day (name + team, or name only for logs without a team).
function findAttendanceRow_(rows, person, dateKey) {
  const name = person.stgeName.toLowerCase(), team = person.team.toLowerCase();
  let fallback = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || '').trim().toLowerCase() !== name || attendanceDateKey_(rows[i][2]) !== dateKey) continue;
    const recTeam = String(rows[i][10] == null ? '' : rows[i][10]).trim().toLowerCase();
    if (recTeam === team) return i + 1;
    if (!recTeam && fallback < 0) fallback = i + 1;
  }
  return fallback;
}

function submitTimeCorrection(request, currentUser, clientIp) {
  const session = isAuthorizedUser_(currentUser, 'Employee');
  if (!session) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  request = request || {};
  const date = normalizeImportDate_(request.date);
  const timeIn = request.timeIn ? normalizeImportTime_(request.timeIn) : '-';
  const timeOut = request.timeOut ? normalizeImportTime_(request.timeOut) : '-';
  const reason = String(request.reason || '').trim();
  const today = todayKey_();
  if (!date || date > today || date < addDaysToKey_(today, -60)) return { success: false, message: 'เลือกวันที่ได้ตั้งแต่ 60 วันย้อนหลังถึงวันนี้' };
  if (timeIn === null || timeOut === null) return { success: false, message: 'รูปแบบเวลาไม่ถูกต้อง' };
  if (timeIn === '-' && timeOut === '-') return { success: false, message: 'กรุณาระบุเวลาเข้าหรือเวลาออกอย่างน้อย 1 ช่อง' };
  if (!reason || reason.length > 500) return { success: false, message: 'กรุณาระบุเหตุผล (ไม่เกิน 500 ตัวอักษร)' };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  let notify = null;
  try {
    const ss = getDatabase();
    const person = findRosterPersonForSession_(ss, session);
    if (!person) return { success: false, message: 'ไม่สามารถยืนยันข้อมูลพนักงานได้ กรุณาออกจากระบบแล้วเข้าใหม่' };
    const logRows = readAttendanceRows_(ss);
    const logRow = findAttendanceRow_(logRows, person, date);
    const current = logRow > 0 ? logRows[logRow - 1] : null;
    const oldIn = current ? (normalizeImportTime_(formatDateOrTime(current[3])) || '-') : '-';
    const oldOut = current ? (normalizeImportTime_(formatDateOrTime(current[4])) || '-') : '-';
    if (!current && timeIn === '-') return { success: false, message: 'วันนี้ยังไม่มีบันทึกเวลา กรุณาระบุเวลาเข้าด้วย' };
    const finalIn = timeIn !== '-' ? timeIn : oldIn, finalOut = timeOut !== '-' ? timeOut : oldOut;
    if (finalIn === oldIn && finalOut === oldOut) return { success: false, message: 'เวลาที่ขอแก้ตรงกับที่บันทึกไว้แล้ว' };
    const mine = readCorrections_(ss).filter(c => leaveBelongsTo_(c, person));
    if (mine.some(c => c.date === date && c.status === 'Pending')) return { success: false, message: 'มีคำขอแก้เวลาของวันนี้รออนุมัติอยู่แล้ว' };
    if (mine.filter(c => c.status === 'Pending').length >= 10) return { success: false, message: 'มีคำขอรออนุมัติครบ 10 รายการแล้ว กรุณารอผู้ดูแลตรวจสอบ' };

    const sheet = ensureSheetWithHeaders_(ss, CORRECTION_SHEET_, CORRECTION_HEADERS_);
    const correctionId = 'TC-' + Utilities.getUuid().substring(0, 8).toUpperCase();
    const blank = value => (value === '-' ? '' : value);
    appendTextRow_(sheet, [correctionId, person.employeeId, person.stgeName, person.team, date, blank(timeIn), blank(timeOut), reason, 'Pending', person.stgeName, nowText_(), '', '', '', '', blank(oldIn), blank(oldOut)]);
    logSystemAction_('Employee', person.stgeName, 'CREATE_TIME_CORRECTION', clientIp, correctionId + ' ' + date + ' เข้า ' + timeIn + ' ออก ' + timeOut);
    notify = { person: person, date: date, timeIn: timeIn, timeOut: timeOut, oldIn: oldIn, oldOut: oldOut, reason: reason };
    return { success: true, correctionId: correctionId, message: 'ส่งคำขอแก้เวลาวันที่ ' + date + ' แล้ว รอผู้ดูแลอนุมัติ' };
  } catch (e) {
    return { success: false, message: 'ส่งคำขอไม่สำเร็จ: ' + e.toString() };
  } finally {
    lock.releaseLock();
    if (notify) notifyCorrectionRequested_(notify);
  }
}

function getMyTimeCorrections(currentUser) {
  const session = isAuthorizedUser_(currentUser, 'Employee');
  if (!session) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const ss = getDatabase();
  const person = findRosterPersonForSession_(ss, session);
  if (!person) return { success: false, message: 'ไม่สามารถยืนยันข้อมูลพนักงานได้' };
  const items = readCorrections_(ss).filter(c => leaveBelongsTo_(c, person)).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)).slice(0, 50);
  return { success: true, corrections: items.map(stripRow_) };
}

function getTimeCorrections(filter, currentUser) {
  if (!isAuthorizedUser_(currentUser, 'HR')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล', corrections: [] };
  filter = filter || {};
  const period = String(filter.period || '').trim();
  const status = String(filter.status || 'ALL');
  const team = String(filter.team || 'ALL');
  const all = readCorrections_(getDatabase());
  const items = all.filter(function(c) {
    if (/^\d{4}-\d{2}$/.test(period) && c.date.slice(0, 7) !== period && c.status !== 'Pending') return false;
    if (status !== 'ALL' && c.status !== status) return false;
    if (team !== 'ALL' && c.team.toLowerCase() !== team.toLowerCase()) return false;
    return true;
  }).sort((a, b) => (a.status === 'Pending' ? 0 : 1) - (b.status === 'Pending' ? 0 : 1) || b.date.localeCompare(a.date));
  return { success: true, corrections: items.map(stripRow_), pending: all.filter(c => c.status === 'Pending').length };
}

function reviewTimeCorrection(correctionId, decision, note, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  if (decision !== 'Approved' && decision !== 'Rejected') return { success: false, message: 'ผลการพิจารณาไม่ถูกต้อง' };
  const reviewNote = String(note || '').trim();
  if (reviewNote.length > 500) return { success: false, message: 'หมายเหตุยาวเกิน 500 ตัวอักษร' };
  let lineNotice = null;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ss.getSheetByName(CORRECTION_SHEET_);
    const item = readCorrections_(ss).find(c => c.correctionId === String(correctionId || ''));
    if (!sheet || !item) return { success: false, message: 'ไม่พบคำขอแก้เวลา' };
    if (item.status !== 'Pending') return { success: false, message: 'คำขอนี้ถูกพิจารณาไปแล้ว (' + item.status + ')' };
    const reviewer = authUser.name || authUser.username;
    let logId = '';
    if (decision === 'Approved') {
      const logSheet = ss.getSheetByName('Attendance_Logs');
      if (!logSheet) return { success: false, message: 'ไม่พบชีต Attendance_Logs' };
      const deptColumn = ensureColumnHeader(logSheet, 'Dept', '');
      const rows = logSheet.getDataRange().getValues();
      const person = { stgeName: item.stgeName, team: item.team };
      const rowNumber = findAttendanceRow_(rows, person, item.date);
      const current = rowNumber > 0 ? rows[rowNumber - 1] : null;
      const timeIn = item.timeIn || (current ? normalizeImportTime_(formatDateOrTime(current[3])) || '-' : '-');
      const timeOut = item.timeOut || (current ? normalizeImportTime_(formatDateOrTime(current[4])) || '-' : '-');
      if (timeIn === '-') return { success: false, message: 'ไม่มีเวลาเข้าของวันนี้ จึงอนุมัติไม่ได้ กรุณาให้พนักงานส่งคำขอใหม่พร้อมเวลาเข้า' };
      const threshold = getTeamShiftConfig_(ss, item.team || 'DEFAULT').lateThreshold || '08:45:00';
      const status = timeIn > threshold ? 'สาย' : 'ปกติ';
      const hours = calculateImportedWorkHours(timeIn, timeOut);
      const by = safeImportCellText_('แก้เวลา ' + item.correctionId + ' โดย ' + reviewer);
      if (current) {
        logId = String(current[0] || '');
        const range = logSheet.getRange(rowNumber, 4, 1, 7);
        range.setNumberFormat('@');
        range.setValues([[timeIn, timeOut, hours, status, '-', by, nowText_()]]);
      } else {
        logId = 'ATT-' + Utilities.getUuid().substring(0, 8).toUpperCase();
        const width = Math.max(logSheet.getLastColumn(), deptColumn + 1, 11);
        const row = new Array(width).fill('');
        [logId, safeImportCellText_(item.stgeName), item.date, timeIn, timeOut, hours, status, '-', by, nowText_()].forEach((value, index) => { row[index] = value; });
        row[deptColumn] = safeImportCellText_(item.team);
        const target = logSheet.getRange(logSheet.getLastRow() + 1, 1, 1, width);
        target.setNumberFormat('@');
        target.setValues([row]);
      }
    }
    setSheetCell_(sheet, item.row, 'Status', decision);
    setSheetCell_(sheet, item.row, 'ReviewedBy', reviewer);
    setSheetCell_(sheet, item.row, 'ReviewedAt', nowText_());
    setSheetCell_(sheet, item.row, 'ReviewNote', reviewNote);
    if (logId) setSheetCell_(sheet, item.row, 'LogID', logId);
    logSystemAction_('Admin', authUser.name, decision === 'Approved' ? 'APPROVE_TIME_CORRECTION' : 'REJECT_TIME_CORRECTION', clientIp, item.correctionId + ' ' + item.stgeName + ' ' + item.date + (logId ? ' -> ' + logId : ''));
    lineNotice = { person: item, title: 'คำขอแก้เวลาของคุณ' + (decision === 'Approved' ? 'ได้รับอนุมัติ ✅' : 'ไม่ได้รับอนุมัติ'),
      body: 'วันที่ ' + item.date + (item.timeIn ? ' เข้า ' + item.timeIn.slice(0, 5) : '') + (item.timeOut ? ' ออก ' + item.timeOut.slice(0, 5) : '') + (reviewNote ? '\nหมายเหตุ: ' + reviewNote : '') };
    return { success: true, message: (decision === 'Approved' ? 'อนุมัติและแก้เวลาในบันทึกของ ' : 'ไม่อนุมัติคำขอของ ') + item.stgeName + ' วันที่ ' + item.date + ' แล้ว' };
  } catch (e) {
    return { success: false, message: 'ดำเนินการไม่สำเร็จ: ' + e.toString() };
  } finally {
    lock.releaseLock();
    if (lineNotice && typeof aceLineNotifyPerson_ === 'function') aceLineNotifyPerson_(lineNotice.person, 'CORRECTION_DECIDED', lineNotice.title, lineNotice.body);
  }
}

function cancelTimeCorrection(correctionId, currentUser, clientIp) {
  const session = isAuthorizedUser_(currentUser, 'Employee');
  if (!session) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ss.getSheetByName(CORRECTION_SHEET_);
    const person = findRosterPersonForSession_(ss, session);
    const item = readCorrections_(ss).find(c => c.correctionId === String(correctionId || ''));
    if (!sheet || !item || !person || !leaveBelongsTo_(item, person)) return { success: false, message: 'ไม่พบคำขอแก้เวลา' };
    if (item.status !== 'Pending') return { success: false, message: 'ยกเลิกได้เฉพาะคำขอที่รออนุมัติ' };
    setSheetCell_(sheet, item.row, 'Status', 'Cancelled');
    setSheetCell_(sheet, item.row, 'ReviewedBy', person.stgeName);
    setSheetCell_(sheet, item.row, 'ReviewedAt', nowText_());
    logSystemAction_('Employee', person.stgeName, 'CANCEL_TIME_CORRECTION', clientIp, item.correctionId + ' ' + item.date);
    return { success: true, message: 'ยกเลิกคำขอแก้เวลาแล้ว' };
  } catch (e) {
    return { success: false, message: 'ดำเนินการไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

function notifyCorrectionRequested_(info) {
  try {
    if (!getNotifySettings_().onLeave) return;
    const show = value => (value && value !== '-' ? value.slice(0, 5) : '-');
    sendAdminEmail_('คำขอแก้เวลาใหม่: ' + info.person.stgeName + ' (' + info.person.team + ')', [
      'มีคำขอแก้เวลา (ลืมสแกน) รออนุมัติ',
      'พนักงาน: ' + info.person.stgeName + ' / ทีม ' + info.person.team + (info.person.employeeId ? ' / ' + info.person.employeeId : ''),
      'วันที่: ' + info.date,
      'เวลาเข้า: ' + show(info.oldIn) + ' -> ' + (info.timeIn !== '-' ? show(info.timeIn) : 'ไม่เปลี่ยน'),
      'เวลาออก: ' + show(info.oldOut) + ' -> ' + (info.timeOut !== '-' ? show(info.timeOut) : 'ไม่เปลี่ยน'),
      'เหตุผล: ' + info.reason,
      '',
      'เข้าระบบเพื่ออนุมัติได้ที่เมนู "วันลา & วันหยุด"'
    ]);
  } catch (e) {}
}

/**
 * ============================================================================
 * Admin "to do today": pending requests in one list, import freshness,
 * missing clock-outs on the last imported day, backup health, and approving
 * several requests at once.
 * ============================================================================
 */
function getAdminTodo(currentUser) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  try {
    return cachedResult_('adminTodo', [todayKey_()], function() {
      const ss = getDatabase();
      const items = [];
      readLeaves_(ss).filter(l => l.status === 'Pending').forEach(function(l) {
        items.push({ kind: 'LEAVE', id: l.leaveId, stgeName: l.stgeName, team: l.team, date: l.startDate,
          title: l.typeLabel + ' ' + l.days + ' วัน', detail: l.startDate + (l.endDate !== l.startDate ? ' ถึง ' + l.endDate : '') + (l.reason ? ' · ' + l.reason : ''), requestedAt: l.requestedAt });
      });
      readCorrections_(ss).filter(c => c.status === 'Pending').forEach(function(c) {
        const show = v => (v ? v.slice(0, 5) : 'ไม่เปลี่ยน');
        items.push({ kind: 'CORRECTION', id: c.correctionId, stgeName: c.stgeName, team: c.team, date: c.date,
          title: 'ขอแก้เวลา', detail: c.date + ' · เข้า ' + show(c.timeIn) + ' · ออก ' + show(c.timeOut) + (c.reason ? ' · ' + c.reason : ''), requestedAt: c.requestedAt });
      });
      const otSheet = ss.getSheetByName('Overtime_Logs');
      if (otSheet && otSheet.getLastRow() > 1) {
        otSheet.getDataRange().getValues().slice(1).forEach(function(r) {
          if (String(r[9] || '') !== 'Pending') return;
          const date = attendanceDateKey_(r[1]);
          items.push({ kind: 'OT', id: String(r[0] || ''), stgeName: String(r[2] || ''), team: String(r[3] || ''), date: date,
            title: 'OT ' + (parseFloat(r[7]) || 0) + ' ชม.', detail: date + ' · ' + formatDateOrTime(r[4]).slice(0, 5) + '–' + formatDateOrTime(r[5]).slice(0, 5) + (r[8] ? ' · ' + r[8] : ''), requestedAt: formatDateString(r[11]) });
        });
      }
      items.sort((a, b) => String(a.requestedAt).localeCompare(String(b.requestedAt)));

      const logs = readAttendanceRows_(ss);
      let lastScanDate = '';
      for (let i = 1; i < logs.length; i++) { const d = attendanceDateKey_(logs[i][2]); if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d > lastScanDate) lastScanDate = d; }
      const missingOut = [];
      if (lastScanDate) {
        for (let i = 1; i < logs.length; i++) {
          if (attendanceDateKey_(logs[i][2]) !== lastScanDate) continue;
          const out = normalizeImportTime_(formatDateOrTime(logs[i][4])) || '-';
          if (out === '-') missingOut.push({ stgeName: String(logs[i][1] || ''), team: String(logs[i][10] || ''), timeIn: formatDateOrTime(logs[i][3]).slice(0, 5) });
        }
      }
      const props = PropertiesService.getScriptProperties();
      const today = todayKey_();
      const daysSinceScan = lastScanDate ? Math.round((dateFromKey_(today) - dateFromKey_(lastScanDate)) / 86400000) : null;
      return {
        success: true,
        items: items.slice(0, 200),
        counts: { leave: items.filter(i => i.kind === 'LEAVE').length, correction: items.filter(i => i.kind === 'CORRECTION').length, ot: items.filter(i => i.kind === 'OT').length },
        lastScanDate: lastScanDate, daysSinceScan: daysSinceScan,
        missingOut: missingOut.slice(0, 100),
        lastBackupAt: props.getProperty('LAST_BACKUP_AT') || '', lastBackupError: props.getProperty('LAST_BACKUP_ERROR') || ''
      };
    });
  } catch (e) {
    return { success: false, message: 'โหลดรายการไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  }
}

// items: [{ kind: 'LEAVE' | 'CORRECTION' | 'OT', id }]; at most 50 per call.
function reviewRequestsBulk(items, decision, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  if (decision !== 'Approved' && decision !== 'Rejected') return { success: false, message: 'ผลการพิจารณาไม่ถูกต้อง' };
  if (!Array.isArray(items) || !items.length || items.length > 50) return { success: false, message: 'เลือกได้ครั้งละ 1–50 รายการ' };
  const results = items.map(function(item) {
    const kind = String(item && item.kind || ''), id = String(item && item.id || '');
    let res;
    try {
      if (kind === 'LEAVE') res = reviewLeaveRequest(id, decision, '', currentUser, clientIp);
      else if (kind === 'CORRECTION') res = reviewTimeCorrection(id, decision, '', currentUser, clientIp);
      else if (kind === 'OT') res = updateOvertimeStatus(id, decision, currentUser, clientIp);
      else res = { success: false, message: 'ประเภทไม่ถูกต้อง' };
    } catch (e) { res = { success: false, message: String(e && e.message ? e.message : e) }; }
    return { kind: kind, id: id, success: !!(res && res.success), message: res && res.message };
  });
  const ok = results.filter(r => r.success).length;
  const failed = results.filter(r => !r.success);
  return { success: ok > 0, done: ok, failed: failed,
    message: (decision === 'Approved' ? 'อนุมัติ' : 'ไม่อนุมัติ') + 'แล้ว ' + ok + ' รายการ' + (failed.length ? ' · ไม่สำเร็จ ' + failed.length + ' รายการ: ' + failed.slice(0, 3).map(f => f.id + ' (' + f.message + ')').join(', ') : '') };
}

/**
 * ============================================================================
 * Archive: move attendance rows older than N months from Attendance_Logs to
 * Attendance_Archive (same spreadsheet), so every page reads a smaller sheet.
 * A backup is taken first; if it fails nothing is moved. Reports for an
 * archived month or year read the archive as well.
 * ============================================================================
 */
const ARCHIVE_SHEET_ = 'Attendance_Archive';

function archiveCutoff_() { return PropertiesService.getScriptProperties().getProperty('ARCHIVE_CUTOFF') || ''; }

// Rows from Attendance_Archive in the Attendance_Logs layout (header row first), or [] if none.
function readArchiveRows_(ss) {
  const sheet = (ss || getDatabase()).getSheetByName(ARCHIVE_SHEET_);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getRange(1, 1, sheet.getLastRow(), 11).getValues();
  return rows;
}

// Attendance rows, adding the archive when the period asked for is before the cutoff.
// period: 'YYYY-MM', 'YYYY', or '' (live sheet only).
function readAttendanceRowsForPeriod_(ss, period) {
  const live = readAttendanceRows_(ss);
  const cutoff = archiveCutoff_();
  const p = String(period || '');
  if (!cutoff || !p) return live;
  const needsArchive = p.length === 4 ? p <= cutoff.slice(0, 4) : p < cutoff.slice(0, 7);
  if (!needsArchive) return live;
  const archive = readArchiveRows_(ss);
  return archive.length > 1 ? live.concat(archive.slice(1)) : live;
}

function getArchiveStatus(currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Super Admin')) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  const ss = getDatabase();
  const live = ss.getSheetByName('Attendance_Logs');
  const archive = ss.getSheetByName(ARCHIVE_SHEET_);
  const props = PropertiesService.getScriptProperties();
  return { success: true, liveRows: live ? Math.max(0, live.getLastRow() - 1) : 0, archiveRows: archive ? Math.max(0, archive.getLastRow() - 1) : 0,
    cutoff: archiveCutoff_(), lastArchiveAt: props.getProperty('LAST_ARCHIVE_AT') || '' };
}

function archiveOldAttendance(keepMonths, currentUser, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'Super Admin');
  if (!authUser) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  const months = Number(keepMonths);
  if (!Number.isInteger(months) || months < 3 || months > 60) return { success: false, message: 'เลือกเก็บข้อมูลล่าสุด 3–60 เดือน' };
  const today = todayKey_();
  const t = today.split('-').map(Number);
  const cutoffDate = new Date(Date.UTC(t[0], t[1] - 1 - months, 1));
  const cutoff = keyFromUtcDate_(cutoffDate); // rows dated before this day are moved

  const backup = backupDatabase_();
  if (!backup.success) return { success: false, message: 'สำรองข้อมูลก่อนย้ายไม่สำเร็จ จึงยังไม่ย้ายข้อมูล: ' + backup.message };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const sheet = ss.getSheetByName('Attendance_Logs');
    if (!sheet || sheet.getLastRow() < 2) return { success: true, moved: 0, message: 'ไม่มีข้อมูลให้ย้าย' };
    const width = Math.max(sheet.getLastColumn(), 11);
    const rows = sheet.getRange(1, 1, sheet.getLastRow(), width).getValues();
    const moveIdx = [];
    for (let i = 1; i < rows.length; i++) {
      const key = attendanceDateKey_(rows[i][2]);
      if (/^\d{4}-\d{2}-\d{2}$/.test(key) && key < cutoff) moveIdx.push(i);
    }
    if (!moveIdx.length) return { success: true, moved: 0, message: 'ไม่มีข้อมูลเก่ากว่า ' + cutoff };

    let archive = ss.getSheetByName(ARCHIVE_SHEET_);
    if (!archive) archive = ss.insertSheet(ARCHIVE_SHEET_);
    if (archive.getLastRow() === 0) archive.getRange(1, 1, 1, width).setValues([rows[0].slice(0, width)]);
    const archiveWidth = Math.max(archive.getLastColumn(), width);
    const out = moveIdx.map(i => { const r = rows[i].slice(0, width); while (r.length < archiveWidth) r.push(''); return r; });
    archive.getRange(archive.getLastRow() + 1, 1, out.length, archiveWidth).setValues(out);
    SpreadsheetApp.flush();

    // Delete moved rows bottom-up in contiguous runs (row number = index + 1).
    let end = moveIdx.length - 1;
    while (end >= 0) {
      let start = end;
      while (start > 0 && moveIdx[start - 1] === moveIdx[start] - 1) start--;
      sheet.deleteRows(moveIdx[start] + 1, end - start + 1);
      end = start - 1;
    }
    const props = PropertiesService.getScriptProperties();
    const previous = archiveCutoff_();
    if (!previous || cutoff > previous) props.setProperty('ARCHIVE_CUTOFF', cutoff);
    props.setProperty('LAST_ARCHIVE_AT', nowText_());
    bumpDataVersion_();
    logSystemAction_('Super Admin', authUser.name, 'ARCHIVE_ATTENDANCE', clientIp, 'ย้าย ' + moveIdx.length + ' รายการที่เก่ากว่า ' + cutoff + ' ไป ' + ARCHIVE_SHEET_ + ' (สำรองไว้ที่ ' + backup.name + ')');
    return { success: true, moved: moveIdx.length, cutoff: cutoff, message: 'ย้ายข้อมูลเก่ากว่า ' + cutoff + ' จำนวน ' + moveIdx.length + ' รายการไปชีต ' + ARCHIVE_SHEET_ + ' แล้ว (สำรองก่อนย้าย: ' + backup.name + ')' };
  } catch (e) {
    return { success: false, message: 'ย้ายข้อมูลไม่สำเร็จ: ' + (e && e.message ? e.message : e) + ' · ไฟล์สำรองก่อนย้าย: ' + backup.name };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ============================================================================
 * System status: one Super Admin page that checks every part of the system
 * (database, roster sync, backups, e-mail, triggers, cache, permissions) and
 * shows the update status (deployed version, history, latest release, and when
 * each area of data last changed).
 * ============================================================================
 */
const UPDATE_CHECK_DEFAULT_URL_ = 'https://raw.githubusercontent.com/ameen2547/ACE-ATD_PORTRAL/main/version.json';
const ROSTER_TRIGGER_HANDLERS_ = ['rosterSourceEditTrigger', 'rosterScheduledSyncTrigger', 'sourceRosterChanged_', 'scheduledSourceRosterSync_', 'sourceRosterChanged', 'scheduledSourceRosterSync'];

// 'yyyy-MM-dd HH:mm:ss' in Bangkok time -> epoch ms (0 when the text is not a time).
function bangkokTextToMs_(text) {
  const m = String(text || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return 0;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 7, Number(m[5]), Number(m[6] || 0));
}

function ageText_(ms) {
  if (!ms) return '';
  const minutes = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (minutes < 1) return 'เมื่อสักครู่';
  if (minutes < 60) return minutes + ' นาทีที่แล้ว';
  const hours = Math.round(minutes / 60);
  if (hours < 48) return hours + ' ชั่วโมงที่แล้ว';
  return Math.round(hours / 24) + ' วันที่แล้ว';
}

function compareVersions_(a, b) {
  const pa = String(a || '0').split('.').map(Number), pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function readJsonProp_(props, key, fallback) {
  try { const v = props.getProperty(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
}

// Remembers when each version was first served, so the status page can show the update history.
function recordAppVersion_() {
  try {
    const props = PropertiesService.getScriptProperties();
    const seen = props.getProperty('APP_VERSION_SEEN');
    if (seen === APP_VERSION) return;
    const history = readJsonProp_(props, 'APP_VERSION_HISTORY', []);
    history.unshift({ version: APP_VERSION, at: nowText_(), from: seen || '' });
    props.setProperties({ APP_VERSION_SEEN: APP_VERSION, APP_VERSION_HISTORY: JSON.stringify(history.slice(0, 15)) });
  } catch (e) {}
}

// Latest release published on GitHub (version.json on the main branch). Needs the
// script.external_request scope; without it the page says how to add it.
function fetchLatestRelease_(force) {
  const cache = CacheService.getScriptCache();
  const key = 'ACE_LATEST_RELEASE_V1';
  if (!force) { try { const hit = cache.get(key); if (hit) return JSON.parse(hit); } catch (e) {} }
  const url = PropertiesService.getScriptProperties().getProperty('UPDATE_CHECK_URL') || UPDATE_CHECK_DEFAULT_URL_;
  let out;
  try {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
    const code = res.getResponseCode();
    if (code === 200) {
      const data = JSON.parse(res.getContentText());
      const version = String(data.version || '');
      if (!/^\d+(\.\d+){0,3}$/.test(version)) throw new Error('ไฟล์ version.json ไม่มีเลขเวอร์ชันที่ถูกต้อง');
      const desktopVersion = data.desktop && /^\d+(\.\d+){0,3}$/.test(String(data.desktop.version || '')) ? String(data.desktop.version) : '';
      out = { ok: true, version: version, date: String(data.date || '').slice(0, 20), desktopVersion: desktopVersion,
        notes: (Array.isArray(data.notes) ? data.notes : []).slice(0, 10).map(n => String(n).slice(0, 200)) };
    } else {
      out = { ok: false, message: code === 404 ? 'ยังไม่พบข้อมูลเวอร์ชันล่าสุดบน GitHub (ไฟล์ version.json จะมีหลังรวมการอัปเดตเข้า main)' : 'GitHub ตอบกลับรหัส ' + code };
    }
  } catch (e) {
    const text = String(e && e.message ? e.message : e);
    const needsScope = /permission|external_request|UrlFetchApp|อนุญาต|authoriz/i.test(text);
    out = { ok: false, needsScope: needsScope, message: needsScope
      ? 'สคริปต์ยังไม่มีสิทธิ์เชื่อมต่ออินเทอร์เน็ต: เพิ่ม scope https:\/\/www.googleapis.com/auth/script.external_request ใน appsscript.json แล้วกดอนุญาตอีกครั้ง'
      : 'ตรวจเวอร์ชันล่าสุดไม่สำเร็จ: ' + text.slice(0, 200) };
  }
  out.checkedAt = nowText_();
  try { cache.put(key, JSON.stringify(out), out.ok ? 21600 : 1800); } catch (e) {}
  return out;
}

function systemCheck_(list, group, key, label, fn) {
  const started = Date.now();
  let item;
  try { item = fn() || {}; }
  catch (e) { item = { status: 'error', detail: String(e && e.message ? e.message : e).slice(0, 300) }; }
  list.push({ group: group, key: key, label: label, status: item.status || 'ok', detail: item.detail || '', hint: item.hint || '',
    at: item.at || '', ago: item.at ? ageText_(bangkokTextToMs_(item.at)) : '', action: item.action || '', fix: item.fix || '', ms: Date.now() - started });
}

function getSystemStatus(currentUser, clientVersion, options) {
  if (!isAuthorizedUser_(currentUser, 'Super Admin')) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  options = options || {};
  const started = Date.now();
  recordAppVersion_();
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  const checks = [];
  let ss = null;
  let triggers = [];
  try { triggers = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction()); } catch (e) {}
  const hasTrigger = name => triggers.indexOf(name) >= 0;
  const authHint = 'เจ้าของโปรเจกต์เปิด Apps Script editor เลือกฟังก์ชัน authorizeAutomation กด Run แล้วกดอนุญาต';

  // ---------- Core ----------
  systemCheck_(checks, 'core', 'database', 'ฐานข้อมูล (Google Sheets)', function() {
    ss = getDatabase();
    const names = ss.getSheets().map(s => s.getName());
    const required = ['Attendance_Logs', 'vj mc all', 'Admin_Users', 'System_Logs', 'Shift_Settings', 'Teams'];
    const missing = required.filter(n => names.indexOf(n) < 0);
    if (missing.length) return { status: missing.some(n => n === 'Attendance_Logs' || n === 'Admin_Users') ? 'error' : 'warn', detail: 'ไม่พบชีต: ' + missing.join(', ') };
    return { detail: ss.getName() + ' · ' + names.length + ' ชีต' };
  });
  systemCheck_(checks, 'core', 'drive', 'สิทธิ์ Google Drive', function() {
    if (!ss) return { status: 'warn', detail: 'ข้ามเพราะเปิดฐานข้อมูลไม่ได้' };
    try {
      const updated = Utilities.formatDate(DriveApp.getFileById(ss.getId()).getLastUpdated(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
      return { detail: 'ไฟล์ฐานข้อมูลแก้ไขล่าสุด ' + updated, at: updated };
    } catch (e) {
      return { status: 'error', detail: 'ใช้ Google Drive ไม่ได้ (การสำรองข้อมูลจะไม่ทำงาน)', hint: authHint };
    }
  });
  systemCheck_(checks, 'core', 'cache', 'แคชความเร็ว', function() {
    const cache = CacheService.getScriptCache();
    const probe = String(Date.now());
    cache.put('ACE_HEALTH_PROBE', probe, 60);
    if (cache.get('ACE_HEALTH_PROBE') !== probe) return { status: 'warn', detail: 'แคชอ่านค่ากลับไม่ได้ ระบบยังใช้งานได้แต่ช้าลง' };
    const version = getDataVersion_();
    const ms = Number(String(version).slice(0, 13));
    const at = ms ? Utilities.formatDate(new Date(ms), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss') : '';
    return { detail: 'ทำงานปกติ' + (at ? ' · ข้อมูลในแอปเปลี่ยนล่าสุด ' + at : ''), at: at };
  });
  systemCheck_(checks, 'core', 'attendanceSize', 'ขนาดข้อมูลบันทึกเวลา', function() {
    if (!ss) return { status: 'warn', detail: 'ข้ามเพราะเปิดฐานข้อมูลไม่ได้' };
    const live = ss.getSheetByName('Attendance_Logs');
    const archive = ss.getSheetByName(ARCHIVE_SHEET_);
    const liveRows = live ? Math.max(0, live.getLastRow() - 1) : 0;
    const archiveRows = archive ? Math.max(0, archive.getLastRow() - 1) : 0;
    const detail = 'ชีตหลัก ' + liveRows.toLocaleString() + ' รายการ · เก็บแล้ว ' + archiveRows.toLocaleString() + ' รายการ' + (all.ARCHIVE_CUTOFF ? ' (ก่อน ' + all.ARCHIVE_CUTOFF + ')' : '');
    if (liveRows > 40000) return { status: 'warn', detail: detail, hint: 'ข้อมูลเยอะจนหน้าเว็บช้าลง ควรย้ายข้อมูลเก่าไปเก็บที่หน้า "สำรองข้อมูล & แจ้งเตือน"', action: 'super-automation' };
    return { detail: detail, at: all.LAST_ARCHIVE_AT || '' };
  });
  systemCheck_(checks, 'core', 'logSize', 'ประวัติการใช้งาน (Logs)', function() {
    if (!ss) return { status: 'warn', detail: 'ข้ามเพราะเปิดฐานข้อมูลไม่ได้' };
    const sheet = ss.getSheetByName('System_Logs');
    const rows = sheet ? Math.max(0, sheet.getLastRow() - 1) : 0;
    if (rows > 150000) return { status: 'warn', detail: rows.toLocaleString() + ' รายการ', hint: 'ชีต System_Logs ใหญ่มาก ควรคัดลอกเก็บแล้วลบแถวเก่าออก' };
    return { detail: rows.toLocaleString() + ' รายการ' };
  });

  // ---------- Roster sync ----------
  const portalPrimary = isPortalRosterPrimary_();
  systemCheck_(checks, 'sync', 'rosterMode', 'ฐานข้อมูลพนักงานหลัก', function() {
    const changed = all.ROSTER_MODE_CHANGED_AT ? ' · เปลี่ยนเมื่อ ' + all.ROSTER_MODE_CHANGED_AT + (all.ROSTER_MODE_CHANGED_BY ? ' โดย ' + all.ROSTER_MODE_CHANGED_BY : '') : '';
    if (portalPrimary) return { detail: 'พอร์ทัล (เพิ่ม/แก้ไขพนักงานในแอปได้โดยตรง ไม่ซิงค์จากไฟล์ต้นฉบับ)' + changed, at: all.ROSTER_MODE_CHANGED_AT || '', action: 'admin-hr' };
    return { detail: 'ไฟล์ต้นฉบับ (ระบบซิงค์เขียนทับรายชื่อจากไฟล์ต้นฉบับ)' + changed, action: 'admin-hr' };
  });
  if (portalPrimary) {
    systemCheck_(checks, 'sync', 'rosterSync', 'ซิงค์รายชื่อจากไฟล์ต้นฉบับ', function() {
      return { status: 'off', detail: 'ปิดอยู่ เพราะใช้พอร์ทัลเป็นฐานข้อมูลหลัก' + (hasTrigger('rosterScheduledSyncTrigger') ? ' (ยังมี trigger ซิงค์ค้างอยู่แต่ไม่ทำงาน)' : '') };
    });
  }
  if (!portalPrimary) systemCheck_(checks, 'sync', 'source', 'ไฟล์รายชื่อต้นฉบับ', function() {
    if (!SOURCE_SPREADSHEET_ID) return { status: 'error', detail: 'ยังไม่ได้ตั้งค่า Script Property SOURCE_SPREADSHEET_ID', hint: 'ตั้งค่าใน Apps Script editor > Project Settings > Script Properties' };
    const source = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
    const sheet = source.getSheetByName('vj mc all') || source.getSheets()[0];
    return { detail: source.getName() + ' · ' + Math.max(0, sheet.getLastRow() - 1).toLocaleString() + ' แถว' };
  });
  if (!portalPrimary) systemCheck_(checks, 'sync', 'rosterSync', 'ซิงค์รายชื่อพนักงานล่าสุด', function() {
    const last = readJsonProp_(props, 'ROSTER_LAST_SYNC', null);
    const cachedMs = Number(CacheService.getScriptCache().get(ROSTER_SYNC_KEY_) || 0);
    if (!last) {
      if (cachedMs) { const at = Utilities.formatDate(new Date(cachedMs), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss'); return { detail: 'สำเร็จ', at: at }; }
      return { status: 'warn', detail: 'ยังไม่มีบันทึกการซิงค์ (เริ่มบันทึกตั้งแต่เวอร์ชันนี้)', fix: 'sync-roster' };
    }
    if (!last.ok) return { status: 'error', detail: last.message || 'ซิงค์ไม่สำเร็จ', at: last.at, fix: 'sync-roster' };
    const age = Date.now() - bangkokTextToMs_(last.at);
    const detail = (last.count != null ? last.count + ' คน · ' : '') + (last.message || 'สำเร็จ');
    if (age > 6 * 3600000) return { status: 'warn', detail: detail, at: last.at, hint: 'ไม่ได้ซิงค์นานกว่า 6 ชั่วโมง ตรวจว่าการซิงค์อัตโนมัติยังติดตั้งอยู่', fix: 'sync-roster' };
    const lastError = readJsonProp_(props, 'ROSTER_LAST_SYNC_ERROR', null);
    return { detail: detail + (lastError ? ' · ผิดพลาดครั้งล่าสุด ' + lastError.at : ''), at: last.at };
  });
  if (!portalPrimary) systemCheck_(checks, 'sync', 'rosterTriggers', 'ซิงค์อัตโนมัติ (เมื่อไฟล์ต้นฉบับเปลี่ยน + ทุก 15 นาที)', function() {
    const onEdit = hasTrigger('rosterSourceEditTrigger') || hasTrigger('sourceRosterChanged_') || hasTrigger('sourceRosterChanged');
    const timed = hasTrigger('rosterScheduledSyncTrigger') || hasTrigger('scheduledSourceRosterSync_') || hasTrigger('scheduledSourceRosterSync');
    if (onEdit && timed) return { detail: 'ติดตั้งแล้ว' + (hasTrigger('rosterScheduledSyncTrigger') ? '' : ' (แบบเก่า กดติดตั้งใหม่เพื่อให้ทำงานแน่นอน)'), status: hasTrigger('rosterScheduledSyncTrigger') ? 'ok' : 'warn', fix: hasTrigger('rosterScheduledSyncTrigger') ? '' : 'install-roster-triggers' };
    return { status: 'warn', detail: !onEdit && !timed ? 'ยังไม่ได้ติดตั้ง (รายชื่ออัปเดตเฉพาะตอนเปิดหน้าเว็บ)' : 'ติดตั้งไม่ครบ', fix: 'install-roster-triggers' };
  });
  systemCheck_(checks, 'sync', 'import', 'นำเข้าไฟล์สแกนนิ้วล่าสุด', function() {
    if (!all.LAST_IMPORT_AT) return { status: 'off', detail: 'ยังไม่มีบันทึก (เริ่มบันทึกตั้งแต่เวอร์ชันนี้)', action: 'admin-upload' };
    const days = (Date.now() - bangkokTextToMs_(all.LAST_IMPORT_AT)) / 86400000;
    return { status: days > 3 ? 'warn' : 'ok', detail: all.LAST_IMPORT_DETAILS || '', at: all.LAST_IMPORT_AT, hint: days > 3 ? 'ไม่ได้นำเข้าไฟล์สแกนเกิน 3 วัน' : '', action: days > 3 ? 'admin-upload' : '' };
  });

  // ---------- Automation ----------
  systemCheck_(checks, 'auto', 'backup', 'สำรองข้อมูลอัตโนมัติ', function() {
    const scheduled = hasTrigger('nightlyBackupTrigger');
    const lastAt = all.LAST_BACKUP_AT || '';
    const errText = all.LAST_BACKUP_ERROR || '';
    const errAt = errText.slice(0, 19);
    if (errText && (!lastAt || errAt > lastAt)) return { status: 'error', detail: errText, at: errAt, hint: isDriveAuthError_(errText) ? authHint : '', fix: isDriveAuthError_(errText) ? '' : 'backup-now', action: isDriveAuthError_(errText) ? 'super-automation' : '' };
    if (!scheduled) return { status: 'warn', detail: 'ยังไม่ได้ตั้งเวลาสำรองอัตโนมัติ' + (lastAt ? ' · สำรองล่าสุด ' + lastAt : ''), at: lastAt, fix: 'install-automation' };
    if (!lastAt) return { status: 'warn', detail: 'ตั้งเวลาไว้ ' + String(getBackupHour_()).padStart(2, '0') + ':00 แต่ยังไม่เคยสำรอง', fix: 'backup-now' };
    const stale = Date.now() - bangkokTextToMs_(lastAt) > 26 * 3600000;
    return { status: stale ? 'warn' : 'ok', detail: (all.LAST_BACKUP_NAME || 'สำรองแล้ว') + ' · ทุกวัน ' + String(getBackupHour_()).padStart(2, '0') + ':00', at: lastAt, hint: stale ? 'ไม่ได้สำรองเกิน 1 วัน' : '', fix: stale ? 'backup-now' : '' };
  });
  systemCheck_(checks, 'auto', 'email', 'แจ้งเตือนทางอีเมล', function() {
    const notify = getNotifySettings_();
    let quota = null;
    try { quota = MailApp.getRemainingDailyQuota(); }
    catch (e) { return { status: 'error', detail: 'สคริปต์ยังไม่มีสิทธิ์ส่งอีเมล', hint: authHint }; }
    if (!notify.emails.length) return { status: 'off', detail: 'ยังไม่ได้ตั้งค่าอีเมลผู้รับ · โควตาวันนี้เหลือ ' + quota + ' ฉบับ', action: 'super-automation' };
    return { status: quota < 5 ? 'warn' : 'ok', detail: 'ผู้รับ ' + notify.emails.length + ' คน · โควตาวันนี้เหลือ ' + quota + ' ฉบับ', hint: quota < 5 ? 'โควตาอีเมลใกล้หมด' : '' };
  });
  systemCheck_(checks, 'auto', 'digest', 'สรุปรายวันทางอีเมล', function() {
    const notify = getNotifySettings_();
    if (!notify.dailyDigest || !notify.emails.length) return { status: 'off', detail: 'ปิดอยู่', action: 'super-automation' };
    if (!hasTrigger('dailyDigestTrigger')) return { status: 'warn', detail: 'เปิดไว้แต่ยังไม่ได้ตั้งเวลาส่ง', fix: 'install-automation' };
    const lastAt = all.LAST_DIGEST_AT || '';
    const stale = lastAt && Date.now() - bangkokTextToMs_(lastAt) > 26 * 3600000;
    return { status: stale ? 'warn' : 'ok', detail: 'ทุกวัน ' + String(notify.digestHour).padStart(2, '0') + ':00' + (lastAt ? '' : ' · ยังไม่เคยส่ง'), at: lastAt };
  });
  systemCheck_(checks, 'auto', 'triggers', 'งานตั้งเวลาทั้งหมด (Triggers)', function() {
    const counts = {};
    triggers.forEach(h => { counts[h] = (counts[h] || 0) + 1; });
    const text = Object.keys(counts).map(h => h + (counts[h] > 1 ? ' ×' + counts[h] : '')).join(', ');
    return { status: triggers.length >= 18 ? 'warn' : 'ok', detail: triggers.length + ' รายการ' + (text ? ': ' + text : ''), hint: triggers.length >= 18 ? 'ใกล้ขีดจำกัด 20 triggers ต่อโปรเจกต์' : '' };
  });

  // ---------- Settings ----------
  systemCheck_(checks, 'config', 'props', 'การตั้งค่า Script Properties', function() {
    const missing = (portalPrimary ? ['SPREADSHEET_ID'] : ['SPREADSHEET_ID', 'SOURCE_SPREADSHEET_ID']).filter(k => !all[k]);
    const optional = ['DESKTOP_DOWNLOAD_URL', 'BACKUP_FOLDER_ID'].filter(k => all[k]);
    if (missing.length) return { status: 'error', detail: 'ขาด: ' + missing.join(', ') };
    return { detail: 'ค่าที่จำเป็นครบ' + (optional.length ? ' · ตั้งค่าเพิ่มเติม: ' + optional.join(', ') : '') };
  });
  systemCheck_(checks, 'config', 'admins', 'บัญชีผู้ดูแลระบบ', function() {
    if (!ss) return { status: 'warn', detail: 'ข้ามเพราะเปิดฐานข้อมูลไม่ได้' };
    const sheet = ss.getSheetByName('Admin_Users');
    if (!sheet || sheet.getLastRow() < 2) return { status: 'error', detail: 'ไม่มีบัญชีผู้ดูแล' };
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.min(sheet.getLastColumn(), 8)).getDisplayValues();
    const supers = rows.filter(r => r.some(v => String(v).trim() === 'Super Admin')).length;
    return { status: supers ? 'ok' : 'warn', detail: rows.length + ' บัญชี · Super Admin ' + supers + ' บัญชี' };
  });

  // ---------- Update status ----------
  const history = readJsonProp_(props, 'APP_VERSION_HISTORY', []);
  const currentEntry = history.find(h => h.version === APP_VERSION) || null;
  const client = String(clientVersion || '');
  let latest = null;
  if (options.checkUpdates !== false) latest = fetchLatestRelease_(!!options.force);
  const update = {
    serverVersion: APP_VERSION, releaseDate: APP_RELEASE_DATE, clientVersion: client,
    filesMatch: !client || client === APP_VERSION,
    deployedAt: currentEntry ? currentEntry.at : '',
    history: history.slice(0, 10), changelog: APP_CHANGELOG_, latest: latest,
    behind: !!(latest && latest.ok && compareVersions_(latest.version, APP_VERSION) > 0)
  };
  systemCheck_(checks, 'update', 'files', 'ไฟล์ Code.gs และ Index.html ตรงกัน', function() {
    if (!client) return { status: 'warn', detail: 'หน้าเว็บนี้ไม่ได้ส่งเลขเวอร์ชันมา (Index.html อาจเป็นไฟล์เก่า)' };
    if (client !== APP_VERSION) return { status: 'error', detail: 'Code.gs = ' + APP_VERSION + ' แต่ Index.html = ' + client, hint: 'คัดลอกไฟล์ที่ยังไม่ได้อัปเดตไปวางให้ครบทั้ง 2 ไฟล์ แล้ว Deploy > Manage deployments > แก้ไข > New version' };
    return { detail: 'ทั้ง 2 ไฟล์เป็นเวอร์ชัน ' + APP_VERSION };
  });
  systemCheck_(checks, 'update', 'latest', 'เวอร์ชันล่าสุด', function() {
    if (!latest) return { status: 'off', detail: 'ไม่ได้ตรวจ' };
    if (!latest.ok) return { status: latest.needsScope ? 'warn' : 'off', detail: latest.message, at: latest.checkedAt };
    if (update.behind) return { status: 'warn', detail: 'มีเวอร์ชันใหม่ ' + latest.version + (latest.date ? ' (' + latest.date + ')' : '') + ' · ตอนนี้ใช้ ' + APP_VERSION, at: latest.checkedAt, hint: 'ดาวน์โหลด Code.gs และ Index.html ล่าสุดแล้ววางทับใน Apps Script editor' };
    return { detail: 'เป็นเวอร์ชันล่าสุดแล้ว (' + APP_VERSION + ')', at: latest.checkedAt };
  });

  checks.forEach(c => { if (c.status === 'ok' || c.status === 'off') c.fix = ''; });
  const summary = { ok: 0, warn: 0, error: 0, off: 0 };
  checks.forEach(c => { summary[c.status] = (summary[c.status] || 0) + 1; });
  return {
    success: true, checkedAt: nowText_(), elapsedMs: Date.now() - started,
    overall: summary.error ? 'error' : summary.warn ? 'warn' : 'ok',
    summary: summary, checks: checks, update: update, areas: dataAreaActivity_(ss, all)
  };
}

// When each area of data last changed and by whom, from the newest System_Logs rows
// plus the automatic jobs that do not write a log row.
function dataAreaActivity_(ss, all) {
  const areas = [
    { key: 'attendance', label: 'บันทึกเวลาเข้า-ออก', re: /IMPORT_ATTENDANCE|ATTENDANCE_LOG|TIME_CORRECTION|CORRECTION/ },
    { key: 'members', label: 'ข้อมูลพนักงาน', re: /MEMBER|EMPLOYMENT|ACCOUNT_LOCK|SYNC_SOURCE_ROSTER|BULK_UPDATE_TEAM|EMPLOYEE_PASSWORD/ },
    { key: 'leave', label: 'วันลา & วันหยุด', re: /LEAVE|HOLIDAY/ },
    { key: 'overtime', label: 'OT', re: /OVERTIME|CONSOLIDATE/ },
    { key: 'settings', label: 'กะเวลา ตำแหน่ง วันทำงาน', re: /SHIFT|POSITION|WORKDAY/ },
    { key: 'admins', label: 'ผู้ดูแลระบบ', re: /ADMIN/ },
    { key: 'system', label: 'สำรอง/ย้ายข้อมูล/แจ้งเตือน', re: /BACKUP|ARCHIVE|AUTOMATION|TEST_EMAIL|ROSTER_TRIGGERS/ },
    { key: 'login', label: 'การเข้าใช้งาน', re: /^LOGIN_SUCCESS$/ }
  ];
  const found = {};
  try {
    const sheet = ss && ss.getSheetByName('System_Logs');
    const lastRow = sheet ? sheet.getLastRow() : 0;
    if (lastRow > 1) {
      const first = Math.max(2, lastRow - 3000 + 1);
      const rows = sheet.getRange(first, 1, lastRow - first + 1, 7).getValues();
      for (let i = rows.length - 1; i >= 0 && Object.keys(found).length < areas.length; i--) {
        const action = String(rows[i][4] || '');
        for (let a = 0; a < areas.length; a++) {
          const area = areas[a];
          if (found[area.key] || !area.re.test(action)) continue;
          if (area.key === 'admins' && /LOGIN/.test(action)) continue;
          found[area.key] = { at: formatDateString(rows[i][1]), by: String(rows[i][3] || ''), action: action, details: String(rows[i][6] || '').slice(0, 160) };
          break;
        }
      }
    }
  } catch (e) {}
  const roster = readJsonProp_(PropertiesService.getScriptProperties(), 'ROSTER_LAST_SYNC', null);
  if (roster && roster.ok && (!found.members || roster.at > found.members.at)) found.members = { at: roster.at, by: 'ซิงค์อัตโนมัติ', action: 'ROSTER_SYNC', details: roster.message };
  if (all.LAST_BACKUP_AT && (!found.system || all.LAST_BACKUP_AT > found.system.at)) found.system = { at: all.LAST_BACKUP_AT, by: 'อัตโนมัติ', action: 'BACKUP', details: all.LAST_BACKUP_NAME || '' };
  return areas.map(area => {
    const f = found[area.key];
    return { key: area.key, label: area.label, at: f ? f.at : '', ago: f ? ageText_(bangkokTextToMs_(f.at)) : '', by: f ? f.by : '', action: f ? f.action : '', details: f ? f.details : '' };
  });
}

// (Re)installs the roster sync triggers with public handlers that only run when called
// by one of this project's own triggers. Used by the System status auto-fix.
function installRosterSyncTriggers_() {
  if (!SOURCE_SPREADSHEET_ID) return { success: false, message: 'ยังไม่ได้ตั้งค่า Script Property SOURCE_SPREADSHEET_ID (ต้องตั้งเอง)' };
  const sourceSs = SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID);
  ScriptApp.getProjectTriggers().forEach(t => { if (ROSTER_TRIGGER_HANDLERS_.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('rosterSourceEditTrigger').forSpreadsheet(sourceSs).onEdit().create();
  ScriptApp.newTrigger('rosterSourceEditTrigger').forSpreadsheet(sourceSs).onChange().create();
  ScriptApp.newTrigger('rosterScheduledSyncTrigger').timeBased().everyMinutes(15).create();
  return { success: true, message: 'ซิงค์ทันทีเมื่อไฟล์ต้นฉบับเปลี่ยน และตรวจซ้ำทุก 15 นาที' };
}

function rosterSourceEditTrigger(e) { if (isFromProjectTrigger_(e)) syncEmployeeRosterFromSource_(); }
function rosterScheduledSyncTrigger(e) { if (isFromProjectTrigger_(e)) syncEmployeeRosterFromSource_(); }

// Fixes only the problems the system can solve by itself. Problems that need a person
// (permissions, Script Properties, pasting files, choosing settings) have no fix key.
const SYSTEM_FIXES_ = {
  'install-roster-triggers': { label: 'ติดตั้งซิงค์รายชื่ออัตโนมัติ', run: function() {
    if (isPortalRosterPrimary_()) return { success: true, message: 'ใช้พอร์ทัลเป็นฐานข้อมูลหลัก ไม่ต้องติดตั้งซิงค์' };
    return installRosterSyncTriggers_(); } },
  'sync-roster': { label: 'ซิงค์รายชื่อพนักงาน', run: function() {
    const r = syncEmployeeRosterFromSource_(); return { success: !!r.success, message: r.message + (r.count != null ? ' (' + r.count + ' คน)' : '') }; } },
  'install-automation': { label: 'ตั้งเวลาสำรองข้อมูลและสรุปรายวัน', run: function() {
    installAutomationTriggers_(); return { success: true, message: 'ตั้งเวลาสำรองทุกวัน ' + String(getBackupHour_()).padStart(2, '0') + ':00 แล้ว' }; } },
  'backup-now': { label: 'สำรองข้อมูลตอนนี้', run: function() {
    const r = backupDatabase_(); return { success: !!r.success, message: r.success ? 'สำรองแล้ว: ' + r.name : r.message }; } }
};
const SYSTEM_FIX_ORDER_ = ['install-roster-triggers', 'sync-roster', 'install-automation', 'backup-now'];

function fixSystemIssues(currentUser, fixKeys, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'Super Admin');
  if (!authUser) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  const wanted = (Array.isArray(fixKeys) ? fixKeys : [fixKeys]).map(String);
  const keys = SYSTEM_FIX_ORDER_.filter(k => wanted.indexOf(k) >= 0);
  if (!keys.length) return { success: false, message: 'ไม่มีรายการที่ระบบแก้ให้อัตโนมัติได้' };
  const results = keys.map(function(key) {
    let r;
    try { r = SYSTEM_FIXES_[key].run(authUser, clientIp) || {}; }
    catch (e) { r = { success: false, message: String(e && e.message ? e.message : e).slice(0, 300) }; }
    return { key: key, label: SYSTEM_FIXES_[key].label, success: !!r.success, message: String(r.message || '') };
  });
  const okCount = results.filter(r => r.success).length;
  logSystemAction_('Super Admin', authUser.name, 'SYSTEM_AUTO_FIX', clientIp, results.map(r => (r.success ? '✓ ' : '✗ ') + r.label).join(', '));
  return { success: okCount === results.length, fixed: okCount, total: results.length, results: results,
    message: okCount === results.length ? 'แก้ไขเรียบร้อย ' + okCount + ' รายการ' : 'แก้ได้ ' + okCount + ' จาก ' + results.length + ' รายการ' };
}

/**
 * ============================================================================
 * Employee management (the core of the portal)
 * - Employee_Profiles: HR details per Employee ID (contact, emergency contact,
 *   contract, probation, resignation, pay and bank details, notes).
 * - Employee_History: every change to a member's record (who, when, old -> new).
 * - Employee registry page data (getEmployeeHub) and one employee's full record.
 * - setRosterMode: makes the portal the employee database (final import from the
 *   source spreadsheet, then the sync is switched off), or switches back.
 * Pay and bank details are shown and changed by Super Admins only.
 * ============================================================================
 */
const EMP_PROFILE_SHEET_ = 'Employee_Profiles';
const EMP_HISTORY_SHEET_ = 'Employee_History';
const EMP_HISTORY_HEADERS_ = ['At', 'EmployeeID', 'StageName', 'Field', 'OldValue', 'NewValue', 'By'];
const EMP_PROFILE_FIELDS_ = [
  { key: 'phone', header: 'Phone', label: 'เบอร์โทร', max: 40, kind: 'phone' },
  { key: 'email', header: 'Email', label: 'อีเมล', max: 120, kind: 'email' },
  { key: 'lineId', header: 'LineID', label: 'LINE ID', max: 80 },
  { key: 'birthday', header: 'Birthday', label: 'วันเกิด', kind: 'date' },
  { key: 'address', header: 'Address', label: 'ที่อยู่', max: 500 },
  { key: 'emergencyName', header: 'EmergencyName', label: 'ผู้ติดต่อฉุกเฉิน', max: 120 },
  { key: 'emergencyRelation', header: 'EmergencyRelation', label: 'ความสัมพันธ์', max: 60 },
  { key: 'emergencyPhone', header: 'EmergencyPhone', label: 'เบอร์ติดต่อฉุกเฉิน', max: 40, kind: 'phone' },
  { key: 'contractType', header: 'ContractType', label: 'ประเภทการจ้าง', max: 60 },
  { key: 'probationEnd', header: 'ProbationEnd', label: 'วันครบทดลองงาน', kind: 'date' },
  { key: 'endDate', header: 'EndDate', label: 'วันที่พ้นสภาพ', kind: 'date' },
  { key: 'endReason', header: 'EndReason', label: 'เหตุผลที่พ้นสภาพ', max: 300 },
  { key: 'payType', header: 'PayType', label: 'รูปแบบค่าจ้าง', max: 40, sensitive: true },
  { key: 'payRate', header: 'PayRate', label: 'อัตราค่าจ้าง', kind: 'number', sensitive: true },
  { key: 'bankName', header: 'BankName', label: 'ธนาคาร', max: 80, sensitive: true },
  { key: 'bankAccount', header: 'BankAccount', label: 'เลขบัญชี', max: 40, sensitive: true },
  { key: 'note', header: 'Note', label: 'บันทึกเพิ่มเติม', max: 1000 }
];
const EMP_PROFILE_HEADERS_ = ['EmployeeID', 'StageName', 'Team'].concat(EMP_PROFILE_FIELDS_.map(f => f.header)).concat(['UpdatedBy', 'UpdatedAt']);
const EMP_CONTRACT_TYPES_ = ['พนักงานประจำ', 'ทดลองงาน', 'สัญญาจ้าง', 'พาร์ทไทม์', 'ฟรีแลนซ์'];
const EMP_PAY_TYPES_ = ['รายเดือน', 'รายวัน', 'รายชั่วโมง', 'รายชิ้นงาน/คอมมิชชัน'];
const ROSTER_FIELD_LABELS_ = { fullName: 'ชื่อ-นามสกุล', stgeName: 'Stage Name', team: 'ทีม', role: 'ตำแหน่ง', workStart: 'วันเริ่มงาน', password: 'รหัสผ่าน', idTikTok: 'TikTok ID', shift: 'กะ', status: 'สถานะบัญชี', employmentStatus: 'สถานะการทำงาน', employeeId: 'รหัสพนักงาน' };

function hrText_(value) { return String(value == null ? '' : value).trim(); }
function hrDateText_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, 'Asia/Bangkok', 'yyyy-MM-dd');
  const text = hrText_(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

// Columns of the existing roster ('vj mc all', copied from the source spreadsheet) that
// already hold employee-file data. Their values fill the employee file wherever the
// file itself has nothing saved yet, so existing data shows up without re-typing.
const EMP_PROFILE_ROSTER_ALIASES_ = {
  phone: ['PHONE', 'TEL', 'TELEPHONE', 'MOBILE', 'MOBILE PHONE', 'PHONE NUMBER', 'CONTACT NUMBER', 'เบอร์โทร', 'เบอร์โทรศัพท์', 'โทรศัพท์', 'เบอร์', 'มือถือ'],
  email: ['EMAIL', 'E-MAIL', 'MAIL', 'อีเมล', 'อีเมล์'],
  lineId: ['LINE', 'LINE ID', 'LINEID', 'ไลน์', 'ไอดีไลน์'],
  birthday: ['BIRTHDAY', 'BIRTH DATE', 'BIRTHDATE', 'DATE OF BIRTH', 'DOB', 'วันเกิด', 'วันเดือนปีเกิด'],
  address: ['ADDRESS', 'ที่อยู่'],
  emergencyName: ['EMERGENCY CONTACT', 'EMERGENCY NAME', 'ผู้ติดต่อฉุกเฉิน', 'บุคคลติดต่อฉุกเฉิน'],
  emergencyRelation: ['EMERGENCY RELATION', 'RELATIONSHIP', 'ความสัมพันธ์'],
  emergencyPhone: ['EMERGENCY PHONE', 'EMERGENCY TEL', 'เบอร์ฉุกเฉิน', 'เบอร์ติดต่อฉุกเฉิน'],
  contractType: ['CONTRACT', 'CONTRACT TYPE', 'EMPLOYMENT TYPE', 'EMPLOYEE TYPE', 'ประเภทการจ้าง', 'ประเภทพนักงาน', 'ประเภทสัญญา'],
  probationEnd: ['PROBATION END', 'PROBATION', 'วันครบทดลองงาน', 'ครบทดลองงาน'],
  endDate: ['END DATE', 'RESIGN DATE', 'RESIGNATION DATE', 'LAST DAY', 'วันที่ลาออก', 'วันลาออก', 'วันที่พ้นสภาพ'],
  endReason: ['RESIGN REASON', 'REASON FOR LEAVING', 'เหตุผลที่ลาออก', 'สาเหตุที่ลาออก'],
  payType: ['PAY TYPE', 'WAGE TYPE', 'รูปแบบค่าจ้าง', 'ประเภทค่าจ้าง'],
  payRate: ['SALARY', 'WAGE', 'PAY', 'PAY RATE', 'RATE', 'เงินเดือน', 'ค่าจ้าง', 'อัตราค่าจ้าง'],
  bankName: ['BANK', 'BANK NAME', 'ธนาคาร'],
  bankAccount: ['BANK ACCOUNT', 'ACCOUNT NO', 'ACCOUNT NUMBER', 'BANK ACC', 'เลขบัญชี', 'เลขที่บัญชี', 'บัญชีธนาคาร'],
  note: ['NOTE', 'NOTES', 'REMARK', 'REMARKS', 'หมายเหตุ']
};
const EMP_ROSTER_HIDDEN_COLUMNS_ = ['PASSWORD', 'PASS', 'รหัสผ่าน'];

// Reads the roster once: per Employee ID, the employee-file values found in existing
// columns, and every other non-empty column (shown as "other data from the database").
function readRosterProfileData_(ss) {
  const out = {};
  const sheet = ss.getSheetByName('vj mc all');
  if (!sheet || sheet.getLastRow() < 2) return out;
  const rows = sheet.getDataRange().getValues();
  const headers = rows[0].map(h => hrText_(h));
  const norm = h => normalizeRosterHeader_(h);
  const idIdx = rosterFieldIndexes_(rows[0]).employeeId;
  if (idIdx < 0) return out;
  const used = {};
  Object.keys(ROSTER_FIELD_ALIASES_).forEach(k => ROSTER_FIELD_ALIASES_[k].forEach(a => { used[norm(a)] = true; }));
  EMP_ROSTER_HIDDEN_COLUMNS_.forEach(a => { used[norm(a)] = true; });
  const fieldCols = {};
  Object.keys(EMP_PROFILE_ROSTER_ALIASES_).forEach(function(key) {
    const c = findRosterHeaderIndex_(headers, EMP_PROFILE_ROSTER_ALIASES_[key]);
    if (c >= 0) { fieldCols[key] = c; used[norm(headers[c])] = true; }
  });
  const cellText = v => v instanceof Date ? (Utilities.formatDate(v, 'Asia/Bangkok', 'HH:mm:ss') === '00:00:00' || v.getFullYear() > 1900 ? hrDateText_(v) : Utilities.formatDate(v, 'Asia/Bangkok', 'HH:mm')) : hrText_(v);
  for (let i = 1; i < rows.length; i++) {
    const id = hrText_(rows[i][idIdx]).toUpperCase();
    if (!id) continue;
    const fields = {};
    Object.keys(fieldCols).forEach(function(key) {
      const raw = rows[i][fieldCols[key]];
      const field = EMP_PROFILE_FIELDS_.find(f => f.key === key);
      let value = field && field.kind === 'date' ? hrDateText_(raw) : cellText(raw);
      if (field && field.kind === 'number' && value) { const n = Number(String(value).replace(/[, ]/g, '')); value = isFinite(n) ? String(n) : value; }
      if (value) fields[key] = value;
    });
    const extra = [];
    headers.forEach(function(h, c) {
      if (!h || used[norm(h)] || /^SOURCE_COLUMN_\d+$/.test(h)) return;
      const value = cellText(rows[i][c]);
      if (value) extra.push({ label: h, value: value.slice(0, 300) });
    });
    out[id] = { fields: fields, extra: extra };
  }
  return out;
}

function readEmployeeProfiles_(ss) {
  const sheet = ss.getSheetByName(EMP_PROFILE_SHEET_);
  const map = {};
  if (!sheet || sheet.getLastRow() < 2) return map;
  const rows = sheet.getDataRange().getDisplayValues();
  const headers = rows[0].map(h => hrText_(h));
  const col = name => headers.indexOf(name);
  for (let i = 1; i < rows.length; i++) {
    const id = hrText_(rows[i][col('EmployeeID')]).toUpperCase();
    if (!id) continue;
    const profile = { _row: i + 1, employeeId: id, updatedBy: col('UpdatedBy') >= 0 ? rows[i][col('UpdatedBy')] : '', updatedAt: col('UpdatedAt') >= 0 ? rows[i][col('UpdatedAt')] : '' };
    EMP_PROFILE_FIELDS_.forEach(function(f) { const c = col(f.header); profile[f.key] = c >= 0 ? hrText_(rows[i][c]) : ''; });
    map[id] = profile;
  }
  return map;
}

function publicProfile_(profile, canSeePay) {
  const out = {};
  EMP_PROFILE_FIELDS_.forEach(function(f) { if (!f.sensitive || canSeePay) out[f.key] = profile ? profile[f.key] || '' : ''; });
  out.updatedBy = profile ? profile.updatedBy || '' : '';
  out.updatedAt = profile ? profile.updatedAt || '' : '';
  return out;
}

// Employee-file values: what was saved in the app, else what the existing roster holds.
function mergedProfile_(saved, rosterData) {
  const fields = rosterData ? rosterData.fields : {};
  if (!saved && !rosterData) return null;
  const merged = Object.assign({}, saved || {});
  const fromRoster = [];
  EMP_PROFILE_FIELDS_.forEach(function(f) {
    if (!merged[f.key] && fields[f.key]) { merged[f.key] = fields[f.key]; fromRoster.push(f.key); }
  });
  merged._fromRoster = fromRoster;
  return merged;
}

// Share of the non-pay profile fields that are filled in (0-100).
function profileCompleteness_(profile) {
  const keys = ['phone', 'email', 'lineId', 'birthday', 'address', 'emergencyName', 'emergencyPhone', 'contractType'];
  if (!profile) return 0;
  return Math.round(keys.filter(k => profile[k]).length * 100 / keys.length);
}

function appendEmployeeHistory_(ss, entries) {
  if (!entries || !entries.length) return;
  const sheet = ensureSheetWithHeaders_(ss, EMP_HISTORY_SHEET_, EMP_HISTORY_HEADERS_);
  const at = nowText_();
  const values = entries.map(e => [at, e.employeeId || '', e.stgeName || '', e.field || '', e.oldValue == null ? '' : e.oldValue, e.newValue == null ? '' : e.newValue, e.by || CURRENT_ACTOR_ || 'System']
    .map(v => safeImportCellText_(String(v).slice(0, 500))));
  const range = sheet.getRange(sheet.getLastRow() + 1, 1, values.length, EMP_HISTORY_HEADERS_.length);
  range.setNumberFormat('@');
  range.setValues(values);
}

// Called after every roster write made through the app (add, edit, status, team move).
function recordRosterChangeHistory_(ss, dbRows, rowNumber, changes, isNew) {
  const idx = rosterFieldIndexes_(dbRows[0] || []);
  const oldRow = rowNumber ? dbRows[rowNumber - 1] || [] : [];
  const old = key => (idx[key] >= 0 && oldRow[idx[key]] != null ? (oldRow[idx[key]] instanceof Date ? hrDateText_(oldRow[idx[key]]) : hrText_(oldRow[idx[key]])) : '');
  const employeeId = hrText_(changes.employeeId) || old('employeeId');
  const stage = hrText_(changes.stgeName) || old('stgeName') || old('fullName');
  if (isNew) { appendEmployeeHistory_(ss, [{ employeeId: employeeId, stgeName: stage, field: 'สร้างพนักงาน', newValue: [changes.team, changes.role].filter(Boolean).join(' / ') }]); return; }
  const entries = [];
  Object.keys(changes).forEach(function(key) {
    if (!ROSTER_FIELD_LABELS_[key]) return;
    const before = old(key), after = hrText_(changes[key]);
    const same = key === 'workStart' ? before.slice(0, 10) === after.slice(0, 10) : before === after;
    if (same) return;
    if (key === 'password') entries.push({ employeeId: employeeId, stgeName: stage, field: 'รหัสผ่าน', oldValue: '', newValue: 'เปลี่ยนรหัสผ่าน' });
    else entries.push({ employeeId: employeeId, stgeName: stage, field: ROSTER_FIELD_LABELS_[key], oldValue: before, newValue: after });
  });
  appendEmployeeHistory_(ss, entries);
}

// Keeps a member's profile and history attached when their Employee ID is changed.
function renameEmployeeProfileId_(ss, oldId, newId) {
  const from = hrText_(oldId).toUpperCase(), to = hrText_(newId);
  if (!from || !to || from === to.toUpperCase()) return;
  [[EMP_PROFILE_SHEET_, 1], [EMP_HISTORY_SHEET_, 2]].concat(typeof ACE_HR_DOCS_ !== 'undefined' ? [[ACE_HR_DOCS_, 2], [ACE_HR_CHECKS_, 2]] : []).forEach(function(spec) {
    const sheet = ss.getSheetByName(spec[0]);
    if (!sheet || sheet.getLastRow() < 2) return;
    const range = sheet.getRange(2, spec[1], sheet.getLastRow() - 1, 1);
    const ids = range.getDisplayValues();
    let changed = false;
    ids.forEach(function(row) { if (hrText_(row[0]).toUpperCase() === from) { row[0] = to; changed = true; } });
    if (changed) { range.setNumberFormat('@'); range.setValues(ids); }
  });
}

function validateProfileValue_(field, value) {
  const text = hrText_(value);
  if (!text) return { ok: true, value: '' };
  if (field.kind === 'date') {
    const d = hrDateText_(text);
    return d && normalizeImportDate_(d) ? { ok: true, value: d } : { ok: false, message: field.label + ' ต้องเป็นวันที่ (ปี-เดือน-วัน)' };
  }
  if (field.kind === 'number') {
    const n = Number(text.replace(/,/g, ''));
    return isFinite(n) && n >= 0 && n < 100000000 ? { ok: true, value: String(n) } : { ok: false, message: field.label + ' ต้องเป็นตัวเลข' };
  }
  if (text.length > (field.max || 300)) return { ok: false, message: field.label + ' ยาวเกิน ' + field.max + ' ตัวอักษร' };
  if (field.kind === 'phone' && !/^[0-9+\-() ,]{3,40}$/.test(text)) return { ok: false, message: field.label + ' ใส่ได้เฉพาะตัวเลข + - ( ) และเว้นวรรค' };
  if (field.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return { ok: false, message: 'รูปแบบอีเมลไม่ถูกต้อง' };
  return { ok: true, value: text };
}

function findRosterMemberById_(ss, employeeId) {
  const people = [];
  const sheet = ss.getSheetByName('vj mc all');
  if (!sheet || sheet.getLastRow() < 2) return null;
  const rows = sheet.getDataRange().getValues();
  const idx = rosterFieldIndexes_(rows[0]);
  if (idx.employeeId < 0) return null;
  const want = hrText_(employeeId).toUpperCase();
  for (let i = 1; i < rows.length; i++) {
    if (hrText_(rows[i][idx.employeeId]).toUpperCase() !== want) continue;
    people.push({
      employeeId: hrText_(rows[i][idx.employeeId]),
      stgeName: hrText_((idx.stgeName >= 0 ? rows[i][idx.stgeName] : '') || (idx.fullName >= 0 ? rows[i][idx.fullName] : '')),
      fullName: idx.fullName >= 0 ? hrText_(rows[i][idx.fullName]) : '',
      team: idx.team >= 0 ? hrText_(rows[i][idx.team]) || 'DEFAULT' : 'DEFAULT',
      role: idx.role >= 0 ? hrText_(rows[i][idx.role]) || 'Employee' : 'Employee'
    });
  }
  return people.length === 1 ? people[0] : null;
}

function rosterModeInfo_() {
  const props = PropertiesService.getScriptProperties().getProperties();
  let lastSync = null;
  try { lastSync = props.ROSTER_LAST_SYNC ? JSON.parse(props.ROSTER_LAST_SYNC) : null; } catch (e) {}
  return {
    mode: isPortalRosterPrimary_() ? 'portal' : 'source',
    sourceConfigured: !!SOURCE_SPREADSHEET_ID,
    changedAt: props.ROSTER_MODE_CHANGED_AT || '',
    changedBy: props.ROSTER_MODE_CHANGED_BY || '',
    lastSync: lastSync
  };
}

/** Employee registry page: everyone, HR summary per person, headline numbers and alerts. */
function getEmployeeHub(currentUser) {
  try {
    const authUser = isAuthorizedUser_(currentUser, 'HR');
    if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูลพนักงาน' };
    const list = getAllMembersWithTeams(currentUser, false);
    if (!list || list.success === false) return { success: false, message: (list && list.message) || 'โหลดรายชื่อพนักงานไม่สำเร็จ' };
    const ss = getDatabase();
    const profiles = readEmployeeProfiles_(ss);
    const rosterData = readRosterProfileData_(ss);
    const today = todayKey_();
    const month = today.slice(0, 7);
    const in30 = addDaysToKey_(today, 30);

    const presentNames = {};
    readAttendanceRows_(ss).forEach(function(row, i) {
      if (i === 0 || attendanceDateKey_(row[2]) !== today) return;
      presentNames[(hrText_(row[1]) + '|' + hrText_(row[10])).toLowerCase()] = true;
      presentNames[hrText_(row[1]).toLowerCase()] = true;
    });
    const leaves = readLeaves_(ss);
    const leaveToday = leaves.filter(l => l.status === 'Approved' && l.startDate <= today && l.endDate >= today);
    const pendingLeaves = leaves.filter(l => l.status === 'Pending').length;

    const stats = { total: 0, active: 0, resigned: 0, locked: 0, newThisMonth: 0, presentToday: 0, onLeaveToday: 0, pendingLeaves: pendingLeaves, incompleteProfiles: 0, teams: 0 };
    const alerts = { probation: [], birthdays: [], incomplete: [] };
    const teamCounts = {};
    const members = list.members.map(function(m) {
      const idKey = hrText_(m.employeeId).toUpperCase();
      const profile = mergedProfile_(profiles[idKey] || null, rosterData[idKey] || null);
      const active = m.employmentStatus !== 'Resigned';
      const startDate = hrDateText_(String(m.workStart || '').slice(0, 10));
      const person = { employeeId: m.employeeId, stgeName: String(m.stgeName), team: String(m.team || 'DEFAULT') };
      const onLeave = active && leaveToday.some(l => leaveBelongsTo_(l, person));
      const present = active && !!(presentNames[(person.stgeName + '|' + person.team).toLowerCase()] || presentNames[person.stgeName.toLowerCase()]);
      const complete = profileCompleteness_(profile);
      stats.total++;
      if (active) { stats.active++; teamCounts[person.team] = (teamCounts[person.team] || 0) + 1; } else stats.resigned++;
      if (m.status === 'Locked') stats.locked++;
      if (active && startDate && startDate.slice(0, 7) === month) stats.newThisMonth++;
      if (present) stats.presentToday++;
      if (onLeave) stats.onLeaveToday++;
      if (active && complete < 50) { stats.incompleteProfiles++; if (alerts.incomplete.length < 50) alerts.incomplete.push(person); }
      if (active && profile && profile.probationEnd && profile.probationEnd >= today && profile.probationEnd <= in30) alerts.probation.push({ employeeId: person.employeeId, stgeName: person.stgeName, team: person.team, date: profile.probationEnd });
      if (active && profile && profile.birthday && profile.birthday.slice(5, 7) === month.slice(5, 7)) alerts.birthdays.push({ employeeId: person.employeeId, stgeName: person.stgeName, team: person.team, date: profile.birthday.slice(5) });
      return {
        employeeId: m.employeeId, stgeName: m.stgeName, fullName: m.fullName, team: m.team, role: m.role, idTikTok: m.idTikTok,
        workStart: startDate, status: m.status, employmentStatus: m.employmentStatus, workDays: m.workDays, shift: m.shift,
        phone: profile ? profile.phone : '', contractType: profile ? profile.contractType : '', probationEnd: profile ? profile.probationEnd : '',
        completeness: complete, presentToday: present, onLeaveToday: onLeave
      };
    });
    stats.teams = Object.keys(teamCounts).length;
    alerts.probation.sort((a, b) => a.date.localeCompare(b.date));
    alerts.birthdays.sort((a, b) => a.date.localeCompare(b.date));
    return {
      success: true, members: members, stats: stats, alerts: alerts,
      teamCounts: Object.keys(teamCounts).sort().map(t => ({ team: t, count: teamCounts[t] })),
      roster: rosterModeInfo_(), syncMessage: list.syncSuccess === false ? list.message : '',
      canSeePay: authUser.role === 'Super Admin', isSuperAdmin: authUser.role === 'Super Admin',
      contractTypes: EMP_CONTRACT_TYPES_, payTypes: EMP_PAY_TYPES_, today: today
    };
  } catch (e) {
    return { success: false, message: 'โหลดทะเบียนพนักงานไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  }
}

/** One employee's full record: details, HR profile, attendance stats, leave and change history. */
function getEmployeeRecord(currentUser, employeeId, stgeName, team) {
  try {
    const authUser = isAuthorizedUser_(currentUser, 'HR');
    if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูลพนักงาน' };
    const details = getMemberProfileDetails(stgeName, currentUser, team, employeeId);
    if (!details || !details.success) return details || { success: false, message: 'ไม่พบข้อมูลพนักงาน' };
    const ss = getDatabase();
    const id = hrText_(employeeId).toUpperCase();
    const canSeePay = authUser.role === 'Super Admin';
    const rosterData = id ? readRosterProfileData_(ss)[id] || null : null;
    const profile = id ? mergedProfile_(readEmployeeProfiles_(ss)[id] || null, rosterData) : null;
    const sensitiveFromRoster = !canSeePay ? EMP_PROFILE_FIELDS_.filter(f => f.sensitive).map(f => f.key) : [];
    const person = { employeeId: hrText_(employeeId), stgeName: details.member.stgeName, team: details.member.team };
    const year = todayKey_().slice(0, 4);
    const leaves = readLeaves_(ss).filter(l => leaveBelongsTo_(l, person)).sort((a, b) => b.startDate.localeCompare(a.startDate));
    const history = [];
    const hSheet = ss.getSheetByName(EMP_HISTORY_SHEET_);
    if (hSheet && hSheet.getLastRow() > 1 && id) {
      const rows = hSheet.getRange(2, 1, hSheet.getLastRow() - 1, EMP_HISTORY_HEADERS_.length).getDisplayValues();
      for (let i = rows.length - 1; i >= 0 && history.length < 60; i--) {
        if (hrText_(rows[i][1]).toUpperCase() !== id) continue;
        history.push({ at: rows[i][0], field: rows[i][3], oldValue: rows[i][4], newValue: rows[i][5], by: rows[i][6] });
      }
    }
    return {
      success: true, member: Object.assign({ employeeId: hrText_(employeeId) }, details.member), stats: details.stats, recentLogs: details.recentLogs,
      profile: publicProfile_(profile, canSeePay), completeness: profileCompleteness_(profile), canSeePay: canSeePay,
      fromRoster: profile && profile._fromRoster ? profile._fromRoster.filter(k => sensitiveFromRoster.indexOf(k) < 0) : [],
      extraFields: rosterData ? rosterData.extra.filter(e => canSeePay || !/SALARY|WAGE|เงินเดือน|ค่าจ้าง|BANK|บัญชี|ธนาคาร/i.test(e.label)) : [],
      leaveBalances: leaveBalances_(person, leaves, year), leaves: leaves.slice(0, 20).map(l => ({ typeLabel: l.typeLabel, startDate: l.startDate, endDate: l.endDate, days: l.days, status: l.status, reason: l.reason })),
      history: history, year: year
    };
  } catch (e) {
    return { success: false, message: 'โหลดข้อมูลพนักงานไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  }
}

/** Saves the HR profile of one employee. Pay and bank fields are applied for Super Admins only. */
function saveEmployeeProfile(currentUser, employeeId, profileInput, clientIp) {
  const authUser = isAuthorizedUser_(currentUser, 'HR');
  if (!authUser) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  if (!profileInput || typeof profileInput !== 'object') return { success: false, message: 'ข้อมูลไม่ถูกต้อง' };
  const id = hrText_(employeeId);
  if (!id || id.length > 80) return { success: false, message: 'ไม่พบรหัสพนักงาน กรุณาโหลดรายชื่อใหม่' };
  const canSeePay = authUser.role === 'Super Admin';
  const clean = {};
  for (let i = 0; i < EMP_PROFILE_FIELDS_.length; i++) {
    const f = EMP_PROFILE_FIELDS_[i];
    if (f.sensitive && !canSeePay) continue;
    if (!Object.prototype.hasOwnProperty.call(profileInput, f.key)) continue;
    const checked = validateProfileValue_(f, profileInput[f.key]);
    if (!checked.ok) return { success: false, message: checked.message };
    clean[f.key] = checked.value;
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    const ss = getDatabase();
    const member = findRosterMemberById_(ss, id);
    if (!member) return { success: false, message: 'ไม่พบพนักงานรหัส ' + id + ' (หรือรหัสซ้ำ) กรุณาโหลดรายชื่อใหม่' };
    const sheet = ensureSheetWithHeaders_(ss, EMP_PROFILE_SHEET_, EMP_PROFILE_HEADERS_);
    const existing = readEmployeeProfiles_(ss)[id.toUpperCase()] || null;
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(h => hrText_(h));
    const rowNumber = existing ? existing._row : sheet.getLastRow() + 1;
    const rowValues = existing ? sheet.getRange(rowNumber, 1, 1, headers.length).getDisplayValues()[0] : headers.map(() => '');
    const set = (header, value) => { const c = headers.indexOf(header); if (c >= 0) rowValues[c] = safeImportCellText_(value); };
    const rosterFields = (readRosterProfileData_(ss)[id.toUpperCase()] || { fields: {} }).fields;
    const history = [];
    EMP_PROFILE_FIELDS_.forEach(function(f) {
      if (!Object.prototype.hasOwnProperty.call(clean, f.key)) return;
      const saved = existing ? existing[f.key] || '' : '';
      const before = saved || rosterFields[f.key] || '';
      // A value that only repeats the existing database column is not copied, so the
      // employee file keeps following that column until someone changes it here.
      if (!saved && clean[f.key] === (rosterFields[f.key] || '')) return;
      if (saved === clean[f.key]) return;
      history.push({ employeeId: member.employeeId, stgeName: member.stgeName, field: f.label, oldValue: f.sensitive ? (before ? '•••' : '') : before, newValue: f.sensitive ? (clean[f.key] ? 'แก้ไขแล้ว' : 'ลบออก') : clean[f.key] });
      set(f.header, clean[f.key]);
    });
    if (!history.length && existing) return { success: true, message: 'ไม่มีข้อมูลที่เปลี่ยนแปลง', unchanged: true };
    set('EmployeeID', member.employeeId); set('StageName', member.stgeName); set('Team', member.team);
    set('UpdatedBy', authUser.name || authUser.username); set('UpdatedAt', nowText_());
    const range = sheet.getRange(rowNumber, 1, 1, headers.length);
    range.setNumberFormat('@');
    range.setValues([rowValues]);
    appendEmployeeHistory_(ss, history);
    bumpDataVersion_();
    logSystemAction_('Admin', authUser.name || authUser.username, 'UPDATE_MEMBER_PROFILE', clientIp, 'แก้ไขประวัติพนักงาน: ' + member.stgeName + ' (' + member.employeeId + ') · ' + history.map(h => h.field).join(', '));
    return { success: true, message: 'บันทึกประวัติพนักงาน ' + member.stgeName + ' เรียบร้อยแล้ว', changed: history.length };
  } catch (e) {
    return { success: false, message: 'บันทึกไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Super Admin: choose where the employee roster lives.
 * 'portal': imports the source spreadsheet one last time (unless skipImport), then stops
 *   the sync and removes its triggers. Nothing is deleted; the source file is left as is.
 * 'source': backs up the database, turns the sync back on and syncs now. The source file
 *   then overwrites roster columns it has, so edits made only in the portal can be replaced.
 */
function setRosterMode(currentUser, mode, clientIp, options) {
  const authUser = isAuthorizedUser_(currentUser, 'Super Admin');
  if (!authUser) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  const target = mode === 'portal' ? 'portal' : mode === 'source' ? 'source' : '';
  if (!target) return { success: false, message: 'โหมดไม่ถูกต้อง' };
  const opts = options || {};
  const props = PropertiesService.getScriptProperties();
  const notes = [];
  if (target === 'portal') {
    if (SOURCE_SPREADSHEET_ID && !opts.skipImport) {
      const imported = syncEmployeeRosterFromSource_({ force: true });
      if (!imported.success) return { success: false, needsSkip: true, message: 'ดึงข้อมูลจากไฟล์ต้นฉบับรอบสุดท้ายไม่สำเร็จ จึงยังไม่เปลี่ยน: ' + imported.message + ' · ถ้าต้องการใช้ข้อมูลที่อยู่ในพอร์ทัลตอนนี้เลย ให้กดยืนยันแบบ "ไม่ดึงข้อมูล"' };
      notes.push('ดึงข้อมูลรอบสุดท้าย ' + (imported.count != null ? imported.count + ' คน' : 'สำเร็จ'));
    }
    props.setProperty(ROSTER_MODE_KEY_, 'portal');
    let removed = 0;
    try { ScriptApp.getProjectTriggers().forEach(t => { if (ROSTER_TRIGGER_HANDLERS_.indexOf(t.getHandlerFunction()) >= 0) { ScriptApp.deleteTrigger(t); removed++; } }); }
    catch (e) { notes.push('ลบ trigger ซิงค์ไม่ได้ (ไม่เป็นไร เพราะซิงค์ถูกปิดแล้ว)'); }
    if (removed) notes.push('ปิดซิงค์อัตโนมัติ ' + removed + ' รายการ');
  } else {
    if (!SOURCE_SPREADSHEET_ID) return { success: false, message: 'ยังไม่ได้ตั้งค่า Script Property SOURCE_SPREADSHEET_ID จึงกลับไปใช้ไฟล์ต้นฉบับไม่ได้' };
    const backup = backupDatabase_();
    if (!backup.success && !opts.skipBackup) return { success: false, needsSkip: true, message: 'สำรองข้อมูลก่อนเปลี่ยนไม่สำเร็จ จึงยังไม่เปลี่ยน: ' + backup.message };
    if (backup.success) notes.push('สำรองข้อมูลไว้ที่ ' + backup.name);
    props.setProperty(ROSTER_MODE_KEY_, 'source');
    try { installRosterSyncTriggers_(); notes.push('เปิดซิงค์อัตโนมัติแล้ว'); } catch (e) { notes.push('ติดตั้งซิงค์อัตโนมัติไม่สำเร็จ: ' + (e && e.message ? e.message : e)); }
    const synced = syncEmployeeRosterFromSource_();
    notes.push(synced.success ? 'ซิงค์แล้ว' + (synced.count != null ? ' ' + synced.count + ' คน' : '') : 'ซิงค์ไม่สำเร็จ: ' + synced.message);
  }
  props.setProperties({ ROSTER_MODE_CHANGED_AT: nowText_(), ROSTER_MODE_CHANGED_BY: String(authUser.name || authUser.username || '') });
  CacheService.getScriptCache().remove('EMPLOYEE_LOGIN_NAME_OPTIONS_V2');
  bumpDataVersion_();
  logSystemAction_('Super Admin', authUser.name || authUser.username, 'SET_ROSTER_MODE_MEMBER', clientIp, (target === 'portal' ? 'ใช้พอร์ทัลเป็นฐานข้อมูลพนักงานหลัก' : 'กลับไปใช้ไฟล์ต้นฉบับเป็นหลัก') + (notes.length ? ' · ' + notes.join(' · ') : ''));
  return { success: true, mode: target, roster: rosterModeInfo_(), message: (target === 'portal' ? 'ตอนนี้พอร์ทัลเป็นฐานข้อมูลพนักงานหลักแล้ว เพิ่ม/แก้ไขพนักงานในแอปได้เลย' : 'กลับไปใช้ไฟล์ต้นฉบับเป็นหลักแล้ว') + (notes.length ? ' (' + notes.join(' · ') + ')' : '') };
}

/** Super Admin: pay and bank details by Employee ID, added to the payroll export. */
function getPayrollProfileMap(currentUser) {
  if (!isAuthorizedUser_(currentUser, 'Super Admin')) return { success: false, map: {} };
  try {
    const ss = getDatabase();
    const saved = readEmployeeProfiles_(ss);
    const rosterData = readRosterProfileData_(ss);
    const map = {};
    Object.keys(rosterData).concat(Object.keys(saved)).forEach(function(id) {
      if (map[id]) return;
      const p = mergedProfile_(saved[id] || null, rosterData[id] || null) || {};
      map[id] = { contractType: p.contractType, payType: p.payType, payRate: p.payRate, bankName: p.bankName, bankAccount: p.bankAccount };
    });
    return { success: true, map: map };
  } catch (e) {
    return { success: false, map: {}, message: String(e && e.message ? e.message : e) };
  }
}
