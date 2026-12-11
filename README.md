# ACE – Work Attendance

ระบบเว็บบันทึกเวลาเข้า–ออกงานของ ACE พัฒนาด้วย Google Apps Script และ Google Sheets

ACE attendance tracking web application built with Google Apps Script and Google Sheets.

## ภาษาไทย

### ความสามารถหลัก

- นำเข้าข้อมูลสแกนนิ้วจาก `.xlsx`, `.xls` และ `.csv` รองรับตาราง Matrix รายเดือนและตาราง Flat
- ตรวจสอบและแก้ไขชื่อพนักงาน ทีม และตำแหน่งก่อนบันทึก พร้อมตรวจรายการซ้ำ
- บันทึกเวลาเข้า–ออก ชั่วโมงทำงาน และ OT พร้อมรายงาน กราฟ และการส่งออกข้อมูล
- จัดการบัญชีและสิทธิ์ผู้ใช้ รวมถึงประวัติการใช้งานและ Audit Logs
- รองรับการใช้งานบนมือถือและเพิ่มทางลัดบนหน้าจอหลัก

### โครงสร้างไฟล์

- `Code.gs` — Backend และการเชื่อมต่อ Google Sheets
- `Index.html` — หน้าเว็บและส่วนติดต่อผู้ใช้
- `appsscript.json` — การตั้งค่าโปรเจกต์ Apps Script
- `docs/DEPLOYMENT.md` — คู่มือติดตั้งและเผยแพร่ (ไทย/English)
- `docs/SECURITY.md` — ข้อกำหนดด้านความปลอดภัย (ไทย/English)
- `docs/MOBILE_INSTALLATION.md` — วิธีเพิ่มระบบลงมือถือ

### เริ่มใช้งาน

1. สร้าง Google Apps Script project และเพิ่มไฟล์ `Code.gs` กับ `Index.html` จาก repository นี้
2. ตรวจ manifest ใน `appsscript.json` และตั้งค่า Script Properties ตาม `docs/DEPLOYMENT.md`
3. เรียกฟังก์ชันตั้งค่าฐานข้อมูลตามคู่มือ แล้วตรวจสิทธิ์ของ Google Sheets
4. Deploy เป็น Web app และทดสอบด้วยบัญชีผู้ดูแลก่อนเปิดใช้จริง

> **สำคัญ:** ห้ามเก็บ Spreadsheet ID, รหัสผ่าน, session token หรือข้อมูลส่วนบุคคลไว้ใน source control กำหนด `SOURCE_SPREADSHEET_ID` ผ่าน Script Properties เท่านั้น อ่านข้อควรระวังเรื่องการจัดเก็บรหัสผ่านและสิทธิ์ Web app ที่ `docs/SECURITY.md` ก่อน Deploy

## English

### Main features

- Imports fingerprint attendance from `.xlsx`, `.xls`, and `.csv`, including monthly Matrix and Flat layouts
- Reviews and corrects employee, team, and position matching before saving; detects duplicate records
- Stores clock-in/out, work hours, and overtime, with reports, charts, and exports
- Manages accounts and permissions, including activity history and audit logs
- Supports mobile layouts and adding a home-screen shortcut

### Files

- `Code.gs` — Apps Script backend and Google Sheets integration
- `Index.html` — Web interface
- `appsscript.json` — Apps Script project configuration
- `docs/DEPLOYMENT.md` — Bilingual setup and deployment guide
- `docs/SECURITY.md` — Bilingual security notes
- `docs/MOBILE_INSTALLATION.md` — Mobile installation instructions

### Getting started

1. Create a Google Apps Script project and add `Code.gs` and `Index.html` from this repository.
2. Review `appsscript.json` and configure Script Properties as described in `docs/DEPLOYMENT.md`.
3. Initialize the database using the documented setup function and verify Google Sheets permissions.
4. Deploy as a web app and verify the application with an administrator account before production use.

> **Important:** Never commit spreadsheet IDs, passwords, session tokens, or personal data. Configure `SOURCE_SPREADSHEET_ID` through Script Properties only. Review `docs/SECURITY.md` for password-storage and web-app access considerations before deployment.


## Desktop app (PC / Mac)

- **Quickest:** open the web app in Chrome or Edge and use "Install page as app" (guide inside the portal: menu "ติดตั้งบน PC / Mac").
- **Installer files:** GitHub → Actions → "Build desktop app" → Run workflow, paste the web app `/exec` URL. Download `ACE-Windows` (.exe) and `ACE-Mac` (.dmg) from the run's artifacts, upload them to e.g. Google Drive, and put that share link in Script Property `DESKTOP_DOWNLOAD_URL` so the in-app guide shows a download button. Installers are unsigned: Windows shows "More info → Run anyway", Mac needs right-click → Open the first time.
