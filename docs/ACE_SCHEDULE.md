# ACE Operations Hub — Phase 2: ตารางคิว MC & ยืนยันคิว (v1.10.0)

ไฟล์ใหม่ `AceSchedule.gs` (Script) + `AceScheduleUI.html` (HTML) แยกจาก Code.gs ระบบเดิมไม่ถูกแก้ ยกเว้น Index.html ได้ลายน้ำ และ `AceHub.gs` ได้ flag ต่อโมดูล

## ติดตั้ง (copy-paste ใน Apps Script editor ของโปรเจกต์ "Attendance")
1. แทนที่ `Code.gs`, `Index.html`, `AceHub.gs`, `AceHubUI.html`
2. **+ → Script** ชื่อ `AceSchedule` วาง `AceSchedule.gs`
3. **+ → HTML** ชื่อ `AceScheduleUI` วาง `AceScheduleUI.html`
4. บันทึก แล้ว Deploy เวอร์ชันใหม่
5. เลือกฟังก์ชัน `aceSetupSchedule` แล้วกด Run (สร้างชีต ACE_ROOMS, ACE_QUEUES, ACE_QUEUE_ASSIGNMENTS, ACE_QUEUE_CONFIRMATIONS, ACE_PERIOD_LOCKS และเปิดเมนู) ทดลองเฉพาะบางคน: `aceSetupSchedule(['admin'])`
6. ปิด/rollback: `aceDisableSchedule` (เมนูหาย ข้อมูลอยู่ครบ) หรือ Super Admin ปิดได้ในแท็บตั้งค่า

## ข้อมูลที่ใช้ (อ่านอย่างเดียว)
- รายชื่อ MC: ชีต `vj mc all` (ROLE = MC หรือ TEAM = MC) รวมเป็นคนเดียวตาม Stage Name ข้ามทีม เหมือนตารางงานรายเดือน
- วันลา (Leave_Requests ที่อนุมัติ), วันหยุด (Holidays), วันทำงาน (Shift_Settings / Employee_Schedules)
- สแกนนิ้ว (Attendance_Logs) และยอด KPI ที่นำเข้า (ACE_KPI_DAILY) สำหรับการยืนยันคิว

## กฎ
- คิวซ้อน: `startA < endB AND startB < endA` คิวต่อกันพอดีไม่ซ้อน เว้นแต่ตั้งเวลาพักขั้นต่ำ
- เวลาสิ้นสุด ≤ เวลาเริ่ม = ข้ามเที่ยงคืน; "เริ่มหลังเที่ยงคืน" เลื่อนเวลาเป็นวันถัดไปแต่คงวันทำงาน (business date) เดิม
- ห้องรับคิวพร้อมกันได้ไม่เกินความจุ, ห้องปิดลงคิวไม่ได้
- ลาเต็มวัน/ยังไม่เริ่มงาน = ห้าม; ลาครึ่งวัน/วันหยุด/ไม่ใช่วันทำงาน = เตือน
- ทุกการบันทึกตรวจซ้ำบนเซิร์ฟเวอร์ใต้ script lock + ตรวจ version (กันสองคนแก้พร้อมกัน)
- เปลี่ยนตัว: ต้องมีเหตุผล คนเดิมเก็บเป็น REPLACED คนใหม่เป็น REPLACEMENT อ้างอิงคนเดิม
- เสนอการจัดคิว: ผ่านกฎบังคับก่อน แล้วเลือกคนภาระงานน้อย ทีมตรง เคยทำห้องนั้น แสดงเหตุผล/Unassigned; ไม่บันทึกจนกว่าจะกดใช้
- สถานะคิว: ฉบับร่าง → เผยแพร่ → ทำงานแล้ว/ต้องตรวจ → ยืนยันแล้ว → ปิดงวด
- ยืนยันคิว: คิวที่เผยแพร่แล้วและถึงวันแล้ว; ข้อมูลครบ (สแกน และ KPI ถ้าตั้งให้บังคับ) ยืนยันได้ทันที ไม่ครบต้องใส่เหตุผล; ยืนยันซ้ำไม่มีผล; ยกเลิกการยืนยันต้องมีเหตุผลและทำได้ก่อนปิดงวด
- ปิดงวด: Super Admin, ทำไม่ได้ถ้ามีรายการยังไม่ยืนยันหรือคิวฉบับร่าง; หลังปิดแก้ไม่ได้จนกว่าจะเปิดงวดพร้อมเหตุผล

## สิทธิ์
- Super Admin: ทุกอย่าง + ปิด/เปิดงวด + ตั้งค่า + เปิด/ปิดเมนู
- Admin: ดู แก้ไข เผยแพร่ ยืนยันคิว

## ตั้งค่า (Script Property `ACE_SCHED_SETTINGS`)
minBreakMinutes 0, allowCrossTeam true, maxMinutesPerDay 0 (ไม่จำกัด), requireScan true, requireKpi false, defaultNeeded 1

## ทดสอบ
- `node tests/ace-schedule.test.js` — 20/20 (QA19, QA20, QA23, QA24)
- `node tests/ace-schedule.integration.js` — 42/42 (QA01, QA19–QA28, QA37–QA39) บน Code.gs + AceHub.gs + AceSchedule.gs จริง
- เดิมยังผ่าน: `tests/ace-hub.test.js` 24/24, `tests/ace-hub.integration.js` 51/51

## ยังต้องการจากเจ้าของระบบ
- รายชื่อห้องจริง ความจุ และเวลาปกติ (เพิ่มเองได้ในแท็บ "ห้อง")
- กฎเวลาพักขั้นต่ำ ชั่วโมงสูงสุดต่อวัน และการยืนยันคิวต้องใช้ยอด KPI หรือไม่
