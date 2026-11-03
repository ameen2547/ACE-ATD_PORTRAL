# ความปลอดภัย / Security

## ภาษาไทย

- Repository นี้เก็บเฉพาะ source code และเอกสาร ห้ามเพิ่มข้อมูลพนักงาน ไฟล์ export, Spreadsheet ID จริง, OAuth credentials, API keys, session tokens หรือรหัสผ่าน
- ตั้งค่า `SOURCE_SPREADSHEET_ID` และ `SPREADSHEET_ID` ใน Script Properties ของ Apps Script เท่านั้น
- ระบบเดิมจัดเก็บรหัสผ่านบางบัญชีเป็นข้อความธรรมดาในชีตตามข้อกำหนดการทำงาน ผู้ที่มีสิทธิ์อ่านชีตดังกล่าวอาจเห็นรหัสผ่านได้ จำกัดสิทธิ์ชีตให้เฉพาะผู้ดูแลที่จำเป็น และใช้รหัสผ่านเฉพาะระบบ
- ผู้ดูแลระบบอาจตรวจดูหรือกำหนดรหัสผ่านของบัญชีได้ จึงควรจำกัดสิทธิ์ Super Admin, ปกป้องบัญชีผู้ดูแล และตรวจ Audit Logs เป็นประจำ
- Manifest ปัจจุบันกำหนด Web app ให้เข้าถึงได้กว้าง (`ANYONE`) และทำงานในนามผู้ deploy ให้ปรับ **Who has access** ให้แคบที่สุดเท่าที่งานอนุญาตก่อนเผยแพร่
- ห้ามเปิดเผยข้อมูลส่วนบุคคลหรือข้อมูลการเข้างานใน issue, pull request, screenshot หรือ log สาธารณะ
- หากพบข้อมูลลับหลุด ให้หมุนเวียนรหัส/credential ที่เกี่ยวข้องทันที และลบออกจาก Git history ไม่ใช่เพียงลบจากไฟล์ล่าสุด

## English

- This repository is for source code and documentation only. Do not commit employee data, exports, real spreadsheet IDs, OAuth credentials, API keys, session tokens, or passwords.
- Configure `SOURCE_SPREADSHEET_ID` and `SPREADSHEET_ID` only in Apps Script Script Properties.
- The existing system stores some account passwords as plain text in Sheets to meet its operational requirement. Anyone with read access to those sheets may see those passwords. Restrict sheet access to essential administrators and use system-specific passwords.
- Administrators may inspect or set account passwords. Limit Super Admin privileges, protect administrator accounts, and review Audit Logs regularly.
- The current manifest allows broad web-app access (`ANYONE`) and runs as the deployer. Set **Who has access** to the narrowest scope permitted by the workflow before deployment.
- Never expose personal or attendance data in public issues, pull requests, screenshots, or logs.
- If a secret is exposed, rotate the affected credential immediately and remove it from Git history, not only from the latest file.

