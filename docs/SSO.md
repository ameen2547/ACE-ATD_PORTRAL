# ACE CENTRAL: ล็อกอินครั้งเดียวไปทุกระบบ ACE

ACE WORK ATTENDANCE เป็นทางเข้าเดียว (ACE CENTRAL) ของ ACE Portal, ACE Live Tracking, ACE Tracking (KPI & Bonus), TikTok User Management และ ACE Connect แต่ละระบบยังเป็นเว็บของตัวเองและอัปเดตแยกกันได้

ACE System Monitoring อยู่ในรายการด้วย แต่เข้าด้วยบัญชี Google ขององค์กร จึงเปิดเป็นลิงก์ธรรมดาและไม่ได้รับตั๋ว

กดเปิดระบบจากเมนู **QR & ระบบ ACE** หรือหลังสแกน QR แล้วเข้าอีกระบบได้โดยไม่ต้องใส่รหัสซ้ำ

## ตั้งค่าครั้งเดียว (Super Admin)

1. ใส่ลิงก์ `/exec` ของแต่ละระบบในหน้า QR & ระบบ ACE (Portal และ Live มีค่าเริ่มต้นแล้ว Tracking และ TikTok ต้องใส่เอง)
2. กด **สร้างรหัสเชื่อม** แล้วคัดลอก (แสดงครั้งเดียว)
3. ในโปรเจกต์ Apps Script ของทุกระบบปลายทาง: การตั้งค่าโปรเจ็กต์ > Script Properties > เพิ่ม `ACE_SSO_SECRET` เป็นรหัสนั้น
4. ACE Connect ไม่ใช่ Apps Script: ช่อง ACE Connect มีที่อยู่เริ่มต้นแล้ว (ถ้าเปลี่ยน ระบบเติม `/login` ให้) เพิ่มรหัสเดียวกันเป็น repository secret `STAGING_ACE_SSO_SECRET` ของ ace-shortlink จากนั้น Deploy ACE Connect ใหม่

ถ้าเคยสร้างรหัสไว้แล้ว ไม่ต้องสร้างใหม่ เปิดดูได้ที่ Script Properties ของโปรเจกต์ ACE WORK

ใครมีรหัสนี้ปลอมเป็นผู้ใช้คนอื่นได้ ถ้าหลุดให้สร้างใหม่แล้วใส่ใหม่ทุกระบบ ถ้ายังไม่ตั้งค่า ปุ่มจะเป็นลิงก์ธรรมดา

## รูปแบบตั๋ว

`?sso=<payload>.<signature>` ทั้งสองส่วนเป็น base64url, signature = HMAC-SHA256(payload, `ACE_SSO_SECRET`)

| ช่อง | ความหมาย |
| --- | --- |
| `v`, `iss` | `1`, `work` |
| `aud` | `portal`, `live`, `tracking`, `tiktok` หรือ `shortlink` ระบบปลายทางรับเฉพาะของตัวเอง |
| `sub` | `E:<Employee ID>` หรือ `A:<username ผู้ดูแล>` |
| `name`, `employeeId`, `stageName` | ชื่อที่แสดง และข้อมูลจับคู่ของพนักงาน |
| `exp`, `jti` | หมดอายุใน 2 นาที และรหัสกันใช้ซ้ำ |

- ส่งตั๋วเฉพาะลิงก์ `https://script.google.com/…/exec` และหน้า `/login` ของ ACE Connect ที่ Super Admin ตั้งไว้ ตั๋วของ ACE Connect อยู่หลัง `#sso=` จึงไม่ติดไปใน log ของเซิร์ฟเวอร์
- ตรวจบัญชีจากชีตก่อนออกตั๋วทุกครั้ง: ถูกล็อก ลาออก หรือถูกลบ จะไม่ได้ตั๋ว
- การจับคู่บัญชี การเชื่อมครั้งแรก และ 2FA อยู่ฝั่งปลายทาง: `docs/WORK_SSO.md` ใน ACE_Portarl, `docs/work-sso.md` ใน ace-live-tracking-mc และ `docs/WORK_SSO.md` ใน ace-tracking-system, tiktok-user-management กับ tiktok-vj-management (รุ่นก่อนของ tiktok-user-management ใช้ช่อง TikTok ช่องเดียวกัน) และ `docs/PORTAL_SSO.md` ใน ace-shortlink

ทดสอบ: `node tests/sso.integration.js`
