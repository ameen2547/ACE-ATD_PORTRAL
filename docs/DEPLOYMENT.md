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

ทำทุกครั้งที่มีการ merge โค้ดใหม่เข้า `main` บน GitHub

1. บน GitHub เปิดไฟล์ `Code.gs` แล้วกดปุ่ม **Copy raw file** (ไอคอนคัดลอกมุมขวาบนของไฟล์)
2. ใน Apps Script Editor เปิดไฟล์ `Code.gs` กด `Ctrl+A` (Mac: `Cmd+A`) แล้ววางทับทั้งหมด จากนั้นกด **Save** (`Ctrl+S`)
3. ทำซ้ำข้อ 1–2 กับ `Index.html` (ชื่อไฟล์ใน Editor คือ `Index`) และถ้า `appsscript.json` เปลี่ยน ให้เปิด **Project Settings → Show "appsscript.json" manifest file in editor** แล้ววางทับเช่นกัน
4. ตรวจว่าไม่มีไฟล์ไหนขึ้นจุดแดงหรือ error ตอนบันทึก
5. ไปที่ **Deploy → Manage deployments** กดไอคอนดินสอของ Web app ที่ใช้อยู่ เลือก **Version: New version** ใส่คำอธิบายสั้นๆ แล้วกด **Deploy** วิธีนี้ URL `/exec` เดิมจะใช้โค้ดใหม่ทันทีโดยไม่ต้องแจก URL ใหม่ (อย่าเลือก **New deployment** เพราะจะได้ URL ใหม่)
6. เปิด URL `/exec` ใหม่ (หรือกด refresh) แล้วทดสอบล็อกอินแอดมิน/พนักงานบนเดสก์ท็อปและมือถือ

### เปิดใช้สำรองข้อมูลและแจ้งเตือนอีเมล (ครั้งแรกหลังอัปเดตเวอร์ชันที่มีเมนูนี้)

1. ใน Apps Script Editor เลือกฟังก์ชัน `authorizeAutomation` ในแถบด้านบน แล้วกด **Run** ครั้งเดียว และกดอนุญาตสิทธิ์ Google Drive (สำรองข้อมูล), Gmail (ส่งอีเมล) และการตั้งเวลา (triggers)
   - ถ้า `appsscript.json` ของโปรเจกต์มี `oauthScopes` กำหนดไว้เอง ต้องเพิ่ม `https://www.googleapis.com/auth/drive` (และมี `script.send_mail`, `script.scriptapp`) ก่อน ไม่อย่างนั้นจะขึ้น error สิทธิ์ไม่เพียงพอที่ `DriveApp.getRootFolder`
   - ต้องตั้ง Script Property `SOURCE_SPREADSHEET_ID` เป็นรหัสไฟล์ต้นฉบับรายชื่อพนักงาน ไม่อย่างนั้นปุ่มดึงข้อมูลจะขึ้น "ยังไม่ได้ตั้งค่าไฟล์ต้นฉบับ"
2. เข้าเว็บด้วยบัญชี Super Admin ไปที่เมนู **สำรองข้อมูล & แจ้งเตือน** ใส่อีเมลผู้รับ แล้วกด **บันทึกและเปิดใช้งาน** ระบบจะสำรองฐานข้อมูลเป็นไฟล์ใน Google Drive (โฟลเดอร์ `ACE Attendance Backups`) ทุกคืนเวลา 02:00 และเก็บย้อนหลังตามจำนวนวันที่ตั้ง
3. กด **ส่งอีเมลทดสอบ** เพื่อตรวจว่าได้รับอีเมล (ดูในโฟลเดอร์สแปมด้วย)
4. ตั้งวันทำงานของแต่ละทีมที่เมนู **ตั้งค่ากะเวลา** (ค่าเริ่มต้นจันทร์–เสาร์) และเพิ่มวันหยุดที่เมนู **วันลา & วันหยุด** ก่อนดูรายงานขาดงาน

> ถ้าโค้ดใหม่มีปัญหา กลับไปที่ **Manage deployments** แก้ Version ให้เป็นเวอร์ชันก่อนหน้าแล้วกด **Deploy** เพื่อย้อนกลับได้ทันที

### ความเร็วและแคช

- ผลรายงาน กราฟ และหน้าขาดงานถูกเก็บในแคชของสคริปต์ และล้างทันทีเมื่อมีการเปลี่ยนข้อมูลผ่านระบบ (นำเข้า อนุมัติ แก้ไข ฯลฯ)
- ถ้าแก้ข้อมูลในชีตด้วยมือ หน้าเว็บจะเห็นค่าใหม่ภายใน 10 นาที หรือกดปุ่มรีเฟรชในหน้านั้น
- รายชื่อพนักงานซิงค์จากไฟล์ต้นฉบับเมื่อแก้ไฟล์ต้นฉบับ ทุก 15 นาที และเมื่อเปิดหน้าพนักงาน (ไม่เกินทุก 3 นาที) ถ้าไม่มีอะไรเปลี่ยนจะไม่เขียนทับชีต

### ย้ายข้อมูลเก่าไปเก็บ

- เมนู "สำรองข้อมูล & แจ้งเตือน" (Super Admin) > "ย้ายข้อมูลเก่าไปเก็บ" ย้ายบันทึกเวลาที่เก่ากว่า N เดือนไปชีต `Attendance_Archive` หลังสำรองทั้งไฟล์แล้ว
- รายงาน กราฟรายปี และหน้าขาดงานของช่วงที่ย้ายไปแล้วยังอ่านจากชีตเก็บได้ ส่วนไฟล์สแกนของวันที่ย้ายแล้วจะไม่นำเข้าซ้ำ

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

Do this each time new code is merged into `main` on GitHub.

1. On GitHub, open `Code.gs` and click **Copy raw file** (the copy icon at the top right of the file).
2. In the Apps Script editor, open `Code.gs`, press `Ctrl+A` (Mac: `Cmd+A`), paste over everything, and **Save** (`Ctrl+S`).
3. Repeat steps 1–2 for `Index.html` (shown as `Index` in the editor). If `appsscript.json` changed, enable **Project Settings → Show "appsscript.json" manifest file in editor** and paste over it too.
4. Check that no file shows an error when saving.
5. Open **Deploy → Manage deployments**, click the pencil icon on the active web app, choose **Version: New version**, add a short description, and click **Deploy**. The existing `/exec` URL now serves the new code. (Do not choose **New deployment**, which creates a new URL.)
6. Reload the `/exec` URL and test admin and employee login on desktop and mobile.

### Enable backups and e-mail alerts (first update that includes this menu)

1. In the Apps Script editor, select `authorizeAutomation` in the toolbar and click **Run** once, then allow Google Drive (backups), Gmail (alerts) and triggers.
   - If the project's `appsscript.json` lists `oauthScopes` explicitly, add `https://www.googleapis.com/auth/drive` (plus `script.send_mail` and `script.scriptapp`) first, or the run fails with an insufficient-permission error at `DriveApp.getRootFolder`.
   - Set the Script Property `SOURCE_SPREADSHEET_ID` to the source roster spreadsheet ID, or roster sync reports "ยังไม่ได้ตั้งค่าไฟล์ต้นฉบับ" (source file not configured).
2. Sign in to the web app as a Super Admin, open **สำรองข้อมูล & แจ้งเตือน** (Backup & notifications), enter recipient e-mails and click **บันทึกและเปิดใช้งาน** (Save and enable). The database is copied to the Google Drive folder `ACE Attendance Backups` every night at 02:00 and old copies are removed after the configured number of days.
3. Click **ส่งอีเมลทดสอบ** (Send test e-mail) and check the inbox, including spam.
4. Set each team's work days in the shift settings page (default Monday–Saturday) and add holidays under **วันลา & วันหยุด** (Leave & holidays) before using the absence report.

> To roll back, open **Manage deployments**, set the version back to the previous one, and click **Deploy**.

### Speed and caching

- Report, chart and absence results are cached by the script and cleared as soon as data changes through the app (imports, approvals, edits).
- Hand edits in the spreadsheet show up within 10 minutes, or straight away with the page's refresh button.
- The roster syncs from the source file on source edits, every 15 minutes, and when the members page opens (at most every 3 minutes); a sync that finds no change does not rewrite the sheet.

### Archiving old attendance

- Super Admin > "สำรองข้อมูล & แจ้งเตือน" > "ย้ายข้อมูลเก่าไปเก็บ" moves attendance rows older than N months to the `Attendance_Archive` sheet, after a full backup.
- Reports, yearly charts and the absence report still read the archive for archived periods; scanner rows for archived days are not imported again.

## System status & updates (v1.5.0+)

Super Admin > **สถานะระบบ & อัปเดต** checks every part of the system (database, Drive permission, cache, roster sync and its triggers, scanner imports, backups, e-mail, triggers, Script Properties, admin accounts) and shows the update status.

Releasing a new version:

1. Raise `APP_VERSION` / `APP_RELEASE_DATE` and add a line to `APP_CHANGELOG_` in `Code.gs`.
2. Set `CLIENT_APP_VERSION` in `Index.html` to the same number (the page flags a mismatch when only one file was pasted).
3. Update `version.json` on `main`; deployed copies compare themselves with it.
4. Deploy > Manage deployments > edit > **New version**. Pages already open show a "รีโหลด" banner within a minute.

Checking for the latest release from GitHub needs the scope `https://www.googleapis.com/auth/script.external_request` in `appsscript.json` (the live project has an explicit `oauthScopes` list). Without it everything else works and the page explains how to add it. `UPDATE_CHECK_URL` (Script Property) can point to another `version.json`.

The "ติดตั้งซิงค์อัตโนมัติ" button reinstalls the roster sync triggers with the public, guarded handlers `rosterSourceEditTrigger` and `rosterScheduledSyncTrigger`, replacing the older `sourceRosterChanged_` / `scheduledSourceRosterSync_` triggers.
