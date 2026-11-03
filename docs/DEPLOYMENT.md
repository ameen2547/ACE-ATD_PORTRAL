# คู่มือติดตั้งและเผยแพร่ / Setup and Deployment

## ภาษาไทย

### ข้อกำหนด

- บัญชี Google ที่เข้าถึง Google Apps Script และ Google Sheets ได้
- Spreadsheet ฐานข้อมูลของระบบ
- Spreadsheet ต้นทาง roster ที่มีชีต `vj mc all` (หากใช้การซิงก์ roster)

### ติดตั้งโปรเจกต์

1. สร้างโปรเจกต์ที่ [script.google.com](https://script.google.com/) หรือใช้ Apps Script project ที่มีอยู่
2. คัดลอก `Code.gs` และ `Index.html` เข้าโปรเจกต์
3. เปิด **Project Settings → Script Properties** แล้วเพิ่ม:
   - `SOURCE_SPREADSHEET_ID` = ID ของ Spreadsheet ต้นทาง roster
   - `SPREADSHEET_ID` = ID ของ Spreadsheet ฐานข้อมูล (หากระบบยังไม่ได้ตั้งค่าให้อัตโนมัติ)
4. กำหนดค่า `ADMIN_BOOTSTRAP_RESET_USERNAME` และ `ADMIN_BOOTSTRAP_RESET_PASSWORD` เฉพาะเมื่อจำเป็นต้องรีเซ็ต bootstrap; รหัสนี้ต้องยาว 5–8 ตัวและควรลบ/เปลี่ยนค่าหลังใช้งาน
5. ตรวจ manifest ใน `appsscript.json` ให้สอดคล้องกับนโยบายการเข้าถึงขององค์กร
6. เรียกฟังก์ชัน `createNewSpreadsheetDatabase_()` จาก Editor หนึ่งครั้ง หากยังไม่มีฐานข้อมูล แล้วอนุญาตสิทธิ์ตามที่ Google แสดง
7. Deploy → **New deployment → Web app**. เลือกผู้ใช้ที่เหมาะสมใน **Execute as** และ **Who has access** ตามนโยบายองค์กร
8. ทดสอบล็อกอิน การซิงก์ roster การนำเข้าเวลา และการบันทึกลงชีตด้วยข้อมูลทดสอบก่อนใช้งานจริง

### อัปเดตเวอร์ชัน

บันทึก source ใน Apps Script แล้วสร้าง deployment version ใหม่ หรือแก้ไข deployment ที่ใช้งานอยู่ ตรวจ URL `/exec` และทดสอบบนมือถือ/เดสก์ท็อปอีกครั้ง

## English

### Requirements

- A Google account with access to Apps Script and Google Sheets
- A database spreadsheet for the application
- A source roster spreadsheet containing the `vj mc all` sheet (when roster synchronization is used)

### Set up the project

1. Create a project at [script.google.com](https://script.google.com/) or use an existing Apps Script project.
2. Copy `Code.gs` and `Index.html` into the project.
3. Open **Project Settings → Script Properties** and add:
   - `SOURCE_SPREADSHEET_ID` = ID of the source roster spreadsheet
   - `SPREADSHEET_ID` = ID of the application database spreadsheet (if it is not initialized automatically)
4. Set `ADMIN_BOOTSTRAP_RESET_USERNAME` and `ADMIN_BOOTSTRAP_RESET_PASSWORD` only when a bootstrap reset is required. The reset password must be 5–8 characters; remove or rotate it after use.
5. Review `appsscript.json` and align access settings with your organization's policy.
6. Run `createNewSpreadsheetDatabase_()` once from the editor if no database exists, and grant the permissions requested by Google.
7. Deploy → **New deployment → Web app**. Choose **Execute as** and **Who has access** according to your organization's access policy.
8. Test login, roster synchronization, attendance import, and sheet writes with test data before production use.

### Updating the deployment

Save the source in Apps Script and create a new deployment version or update the active deployment. Verify the `/exec` URL and test on desktop and mobile.

