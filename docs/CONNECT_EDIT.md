# จัดตารางงานจาก ACE Connect (v1.40.0)

ไฟล์: `AceConnectEdit.gs` เรียกจาก `doPost` ใน `AceLine.gs` เมื่อที่อยู่มี `?connect=1`

แอดมินจัดคิว MC และตั้งวันทำงานของพนักงานได้จากหน้า **ตารางงาน** ของ ACE Connect ชีตเดิมยังเป็นที่เก็บข้อมูลที่เดียว ทุกคำสั่งใช้ฟังก์ชันเดียวกับหน้าจัดคิวของระบบนี้ จึงตรวจคิวซ้อน ความจุห้อง วันลา งวดที่ปิด และการแก้ชนกันเหมือนเดิม และบันทึกชื่อคนแก้ใน log

## ต้องมีก่อนใช้
1. ใส่ `ACE_SSO_SECRET` ค่าเดียวกันทั้งสองระบบ (ดู [SSO.md](SSO.md))
2. Super Admin เปิดการส่งข้อมูลไป ACE Connect ในเมนู **ย่อลิงก์** (ดู [DATA_SYNC.md](DATA_SYNC.md)) การปิดที่นี่หยุดการแก้จาก ACE Connect ด้วย
3. เปิดหน้าจัดคิว (`aceSetupSchedule`)
4. แอดมินคนนั้นเปิด ACE Connect จากเมนู **QR & ระบบ ACE** หนึ่งครั้งเพื่อเชื่อมบัญชี
5. Web app ต้องเปิดให้เรียกได้โดยไม่ลงชื่อเข้า Google เหมือนที่ webhook ของ LINE ต้องใช้

## คำสั่ง
`POST …/exec?connect=1` เนื้อหาเป็น `<payload>.<signature>` (base64url) signature = HMAC-SHA256(`connect.` + payload, `ACE_SSO_SECRET`)

payload: `v` 1, `iss` `connect`, `aud` `work`, `sub` `A:<username ผู้ดูแล>`, `action`, `args`, `exp` (ไม่เกิน 5 นาที), `jti` (ใช้ครั้งเดียว)

| action | args | ทำอะไร |
|---|---|---|
| `board` | `from` | ห้อง รายชื่อ MC และคิว 7 วันรวมฉบับร่าง |
| `save_queue` | `queue` | เพิ่มหรือแก้คิว (`aceSaveQueue`) |
| `cancel_queue` | `id`, `version` | ยกเลิกคิว แถวเดิมยังอยู่ในชีต |
| `publish` | `from` | ประกาศคิวร่างที่ผ่านการตรวจของ 7 วันนั้น และแจ้ง MC |
| `work_days` | `employee_id`, `work_days` | วันทำงานรายบุคคล 1 = จันทร์ รายการว่าง = ตามทีม |

คำตอบเป็น `{ ok, data, updates }` หรือ `{ ok: false, error: { code, message } }` ส่วน `updates` คือข้อมูลของวันที่เปลี่ยนในรูปแบบเดียวกับ `PUT /systems/records` ให้ ACE Connect แสดงผลใหม่ได้ทันที

## ความปลอดภัย
- อ่าน `Admin_Users` ใหม่ทุกคำสั่ง คนที่ถูกลบหรือลดสิทธิ์ใช้ไม่ได้ทันที
- ลายเซ็นของคำสั่งกับของตั๋วเข้าสู่ระบบต่างกัน จึงใช้แทนกันไม่ได้
- ใครมี `ACE_SSO_SECRET` สั่งแก้ตารางในชื่อแอดมินได้ เช่นเดียวกับที่ปลอมตั๋วเข้าสู่ระบบได้ ถ้าหลุดให้สร้างใหม่ทุกระบบ

ทดสอบ: `node tests/connect-edit.integration.js`
