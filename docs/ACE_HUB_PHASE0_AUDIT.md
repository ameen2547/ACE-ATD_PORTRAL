# ACE Operations Hub V2.1 — Phase 0: Existing System Audit

วันที่ตรวจ: 2026-12-20 · ฐานโค้ดที่ตรวจ: branch `claude/project-thread-h1vwgn` (PR #13, v1.8.0 = main 1.7.4 + ตารางงานรายเดือน)
ขอบเขต: Repository `ameen2547/ACE-ATD_PORTRAL` ทั้งหมด, ไฟล์ copy-paste ใน project files, และโครงสร้างไฟล์ Google Sheets ใน Drive ของเจ้าของ (อ่านอย่างเดียว ไม่แก้ไขอะไร)

> สรุปสั้น: พอร์ทัลปัจจุบันเป็น **ระบบลงเวลา/HR** (สแกนนิ้ว วันลา OT ทะเบียนพนักงาน) ไม่มีข้อมูลยอด Coins/Diamonds, LIVE session หรือ Leaderboard อยู่ในโค้ดนี้เลย ยอดและ KPI อยู่ในไฟล์ต้นฉบับ **"ACE Content 月度总结"** (ชีต `Revenue_Daily_Log`, `KPI_Targets`, ชีตรายเดือน ฯลฯ) ซึ่งดูเหมือนถูกเขียนโดยระบบ Apps Script อีกตัว ("ACE LIVE") ที่ **ไม่อยู่ใน repository นี้** จึงยังยืนยันหัวคอลัมน์และสูตรจริงไม่ได้ ตาม Master Prompt ข้อ 0 จึงไม่เดาคอลัมน์ แต่ทำตัวนำเข้าที่ให้ผู้ดูแลจับคู่คอลัมน์เอง

---

## 1. รายการไฟล์และส่วนประกอบ

| ไฟล์ | ขนาด | หน้าที่ |
|---|---|---|
| `Code.gs` | 352 KB, 238 ฟังก์ชัน (95 เรียกจากหน้าเว็บได้) | Backend ทั้งหมด: login, ซิงค์ทะเบียน, นำเข้าสแกน, รายงาน, วันลา, OT, แก้เวลา, สำรองข้อมูล, แจ้งเตือนอีเมล, สถานะระบบ, ทะเบียนพนักงาน, ตารางงานรายเดือน |
| `Index.html` | 707 KB | หน้าเว็บ SPA (Bootstrap 5, jQuery, select2, Chart.js, SheetJS, html2pdf) 19 views |
| `appsscript.json` | — | V8, Asia/Bangkok, web app executeAs USER_DEPLOYING, access ANYONE (บนโปรเจกต์จริงมี oauthScopes ตั้งด้วยมือ) |
| `desktop/` + `.github/workflows/desktop.yml` | — | แอป Electron (Windows/Mac) + auto-update จาก GitHub Releases |
| `version.json`, `docs/*` | — | ระบบแจ้งเวอร์ชันใหม่ และคู่มือ |

Entry points: `doGet` (หน้าเว็บ), trigger handlers, ฟังก์ชันที่เจ้าของรันใน editor (`authorizeAutomation`, `createNewSpreadsheetDatabase_`)

### Triggers ที่มีอยู่ (ห้ามซ้ำ / ห้ามแก้)
| Handler | ชนิด | ติดตั้งโดย |
|---|---|---|
| `sourceRosterChanged_` | onEdit + onChange ของไฟล์ต้นฉบับ | การตั้งค่าซิงค์ทะเบียน |
| `scheduledSourceRosterSync_` | ทุก 15 นาที | การตั้งค่าซิงค์ทะเบียน |
| `nightlyBackupTrigger` | รายวัน (BACKUP_HOUR) | หน้า "สำรองข้อมูล & แจ้งเตือน" |
| `dailyDigestTrigger` | รายวัน | หน้า "สำรองข้อมูล & แจ้งเตือน" |

โมดูลใหม่ **ไม่เพิ่ม trigger** (คำนวณตอนเปิดหน้า + cache ตามเวอร์ชันข้อมูล)

### Script Properties ที่ใช้อยู่
`SPREADSHEET_ID`, `SOURCE_SPREADSHEET_ID`, `ROSTER_MODE`, `ARCHIVE_CUTOFF`, `BACKUP_FOLDER_ID`, `BACKUP_HOUR`, `BACKUP_KEEP_DAYS`, `LAST_BACKUP_*`, `LAST_DIGEST_AT`, `LAST_ARCHIVE_AT`, `MASTER_POSITIONS`, `LEAVE_QUOTAS_V1`, `NOTIFY_SETTINGS_V1`, `DESKTOP_DOWNLOAD_URL`, `UPDATE_CHECK_URL`, `APP_VERSION_SEEN`, `ADMIN_BOOTSTRAP_RESET_*`
โมดูลใหม่เพิ่มเพียง `ACE_HUB_FLAGS` และ `ACE_HUB_SETTINGS`

## 2. ฐานข้อมูลพอร์ทัล (Spreadsheet `SPREADSHEET_ID`)

| ชีต | หัวคอลัมน์ (จากโค้ด) | หมายเหตุ |
|---|---|---|
| `vj mc all` | NAME, STGE NAME, TEAM, ROLE, WORK START, WORK TIME, PASSWORD, IDTIKTOK, SHIFT, STATUS, EMPLOYMENT_STATUS, EMPLOYEE ID | ถูกเขียนทับจากไฟล์ต้นฉบับทุกครั้งที่ซิงค์ (ต้นฉบับเป็นตัวจริง). คอลัมน์ C = TEAM, D = ROLE (ตรงกับ Master Prompt 4.1 ที่ใช้ D กรอง MC) โค้ดหาคอลัมน์ด้วยชื่อหัว ไม่ใช่ตำแหน่ง |
| `Admin_Users` | Username, Password, Name, Role, CreatedAt, IDTIKTOK | Role = Super Admin / Admin. รหัสผ่านเก็บแบบข้อความตามการตัดสินใจของเจ้าของ (docs/SECURITY.md) — ไม่แก้ |
| `Attendance_Logs` | LogID, Name, Date, TimeIn, TimeOut, WorkHours, Status, IPAddress, ImportedBy, ImportedAt, Dept | ข้อมูลสแกนนิ้ว (ไม่มี biometric template) จับคู่คนด้วย Name + Dept(ทีม) |
| `Attendance_Archive` | เหมือน Attendance_Logs | ข้อมูลเก่ากว่า ARCHIVE_CUTOFF |
| `Shift_Settings` | TEAM, WORK_START, WORK_END, LATE_THRESHOLD, Note, WORK_DAYS | กะเวลาและวันทำงานรายทีม (DEFAULT = จ–ส) |
| `Employee_Schedules` | EmployeeID, StageName, Team, WorkDays, UpdatedBy, UpdatedAt | วันทำงานรายคน |
| `Holidays` | Date, Name, Team, CreatedBy, CreatedAt | Team = ALL หรือชื่อทีม |
| `Leave_Requests` | LeaveID, EmployeeID, StageName, Team, LeaveType, StartDate, EndDate, Portion, Days, Reason, Status, … | อนุมัติแล้ว = Approved |
| `Overtime_Logs` | OTID, Date, Name, Team, StartTime, EndTime, BreakMinutes, Hours, Reason, Status, RecordedBy, RecordedAt, Role, CoverTeam | |
| `Time_Corrections` | CorrectionID … OldTimeIn, OldTimeOut | คำขอแก้เวลา |
| `Workday_Overrides` | PERIOD, EMPLOYEE_ID, STAGE_NAME, TEAM, DAYS, NOTE, UPDATED_BY, UPDATED_AT | ใช้ใน payroll export |
| `Monthly_Summaries` | SummaryID, YearMonth, Name, Team, TotalDays, NormalDays, LateDays, TotalHours, ConsolidatedAt | |
| `Employee_Profiles` / `Employee_History` | ข้อมูล HR (เงินเดือน/ธนาคารเห็นเฉพาะ Super Admin) / ประวัติการแก้ | |
| `Teams`, `Positions` | ล้างและเขียนใหม่ทุกครั้งที่ซิงค์ | |
| `System_Logs`, `Auth_Sessions` | log การใช้งาน / อุปกรณ์ที่เข้าสู่ระบบ | |

## 3. ไฟล์ต้นฉบับและระบบอื่นใน Drive (อ่านชื่อชีตเท่านั้น)

ไฟล์ **"ACE Content 月度总结"** (ไฟล์ต้นฉบับของทะเบียน) มีชีตที่เกี่ยวกับ KPI/LIVE ดังนี้ (ช่วงข้อมูลตามที่ Drive รายงาน):

- ชีตรายเดือน `MAY 2026` … `DECEMBER 2026` (A:AK ≈ 37 คอลัมน์ = ข้อมูลรายวันของเดือน, มีแถวสรุปทีม)
- `Revenue_Daily_Log` (A:Y, ~2,075 แถว), `KPI_Targets` (A:E, ~216 แถว), `KPI_Data`, `Daily_Adjustments` (A:H), `Daily_Scores`, `Revenue_Config`
- `Bonus MC/VJ`, `Bonus_Commission_Config`, `Official_Bonus_Reports`, `MC_Bonus_Logs`, `MC_Weekly_Bonus_Logs`
- `MC_Schedule`, `MC_Schedules`, `MC_Weekly_Schedules`, `MC Data`, `MC_Access_Config`, `Studio_Settings`, `Team_MC_Studio_Settings`
- `OP_Access_Config`, `OP_Team_Config`, `Team_Status`, `Team Data`, `VJ_List`, `VJs`, `TikTok_Users`, `Profiles`
- `Announcements`, `Announcement_Reads`, `App_Config`, `App_Notifications`, `Chat_Outbox`, `Edit_History`, `Submission_Logs`, `Audit_Logs`, `System_Logs`, `Ops_Review`, `ACEB_Export_Metadata`, `Job_*`
- ชีตของระบบลงเวลารุ่นเก่า: `Attendance_Data`, `Attendance_Logs`, `Shift_Settings`, `Monthly_Summaries`, `Admin_Users`

ไฟล์อื่นที่เกี่ยวข้อง: "ACE Content 月度总结 Coppy For VJ" (~9 MB), "ACE LIVE Monitoring Database", "calculation ACE", และสำรองรายวัน "ACE LIVE Backup …" → แสดงว่ามีระบบ **ACE LIVE / Tracking & Leaderboard** อีกตัวที่เขียนไฟล์นี้อยู่ แต่ source code ไม่อยู่ใน repo นี้

**ข้อจำกัด:** ตัวเชื่อม Drive ให้ชื่อชีตและช่วงข้อมูล แต่ไม่ให้หัวคอลัมน์ จึงยังไม่ทราบความหมายคอลัมน์ของ `Revenue_Daily_Log`, `KPI_Targets` และชีตรายเดือน — ไม่เดา (ตาม Master Prompt) ตัวนำเข้าในระบบใหม่จึงแสดงแถวแรกของชีตให้ผู้ดูแลจับคู่คอลัมน์เองก่อนนำเข้าแบบอ่านอย่างเดียว

## 4. ความปลอดภัยและสิทธิ์ (ที่มีอยู่)
- ทุก RPC ตรวจ session ฝั่ง server (`isAuthorizedUser_` → token 72 ตัวอักษรใน CacheService อายุ 6 ชม., revoke ได้)
- บทบาทมีแค่ Super Admin / Admin / Employee; ยังไม่มี HR, Finance, Team Leader ฯลฯ ตาม Master Prompt ข้อ 16
- ป้องกัน formula injection ตอนเขียนชีต (`safeImportCellText_`, `safeLogCellText_`)
- รหัสผ่านแอดมินเก็บข้อความธรรมดา (การตัดสินใจเดิมของเจ้าของ) — ขัดกับข้อ 16 แต่ไม่แก้โดยพลการ (ดูข้อขัดแย้งด้านล่าง)
- ไม่พบระบบ Subscription / Billing / Payment gateway ใน source code (ข้อ 0: ไม่มีอะไรต้องถอด)

## 5. Feature Gap Matrix

| หัวข้อ Master Prompt | สถานะเดิม | การจัดการ | สถานะหลัง PR นี้ |
|---|---|---|---|
| 2 Centralized Dashboard | มีแดชบอร์ดลงเวลา | Extend | ✅ แดชบอร์ด KPI ใหม่ (ปิดด้วย Flag) |
| 3 People Management | มีทะเบียน/แฟ้มพนักงาน (PR #6) | Extend | ใช้ทะเบียนเดิม (Employee ID เป็นตัวระบุ) ไม่แตะ |
| 4 MC Scheduling & Queue | มีตารางงานรายเดือนจากสแกน (PR #13) ไม่มีคิว/ห้อง | New | ⏳ Phase 2 — รอกฎคิว/ห้อง และชีต MC_Schedule* |
| 5 TikTok LIVE Data | ไม่มีในพอร์ทัล (อยู่ระบบ ACE LIVE) | New (Adapter) | ✅ นำเข้า CSV/Excel/ชีตแบบอ่านอย่างเดียว; ไม่เดา API |
| 6 KPI & Leaderboard | ไม่มีในพอร์ทัล | New | ✅ KPI/อันดับประสิทธิภาพ; ⏳ Mission, LED display |
| 7 Attendance & Queue Confirmation | มีลงเวลา/ขาด/สาย/แก้เวลา | Extend | ใช้ข้อมูลเดิมในการคำนวณ; ⏳ Queue confirmation (Phase 2) |
| 8 HR | มีวันลา, OT, ทะเบียน | Extend | ⏳ Phase 3 |
| 9 Workflow & Approval | มีอนุมัติลา/แก้เวลา/OT แบบขั้นเดียว | Extend | ⏳ Phase 3 |
| 10 Payroll/Bonus | มี payroll export | Extend | ⏳ Phase 4 — ต้องได้สูตรจริงจาก HR/Finance |
| 11–13 Recruitment, Resource, PK | ไม่มี | New | ⏳ Phase 5 |
| 14 AI Assistant | ไม่มี | New | ⏳ Phase 6 |
| 15 Notification Center | มีอีเมลสรุปรายวัน | Extend | ⏳ Phase 3 |
| 16 Roles & Security | 3 บทบาท | Extend | ✅ Permission key + deny by default + audit + correlation ID สำหรับโมดูลใหม่ |
| 17 UI/UX | ธีมเรียบหรูเดิม | Extend | ✅ หน้าใหม่ใช้ธีมเดิม, responsive, keyboard tabs |
| 18 Architecture | Code.gs ไฟล์เดียว | Extend | ✅ โมดูลแยกไฟล์ AceHub.gs / AceHub.html, envelope มาตรฐาน |
| 21 Smart KPI & Predictive | ไม่มี | New (P0) | ✅ ครบ 21.0–21.10 ยกเว้น snapshot ปิดงวด (21.11 บางส่วน) |
| Subscription/Billing | ไม่มี | N/A | — |

## 6. Architecture (Phase 1)

```
Index.html ──(1 บรรทัด include เมื่อ Flag เปิด)──► AceHubUI.html (เมนู KPI & Intelligence)
      │ google.script.run (envelope {ok,data,meta})
      ▼
AceHub.gs  aceGet*/acePreview*/aceCommit*/aceSave*  ── aceHubRun_: session → flag → permission → correlationId
      │                                   │
      │ อ่านอย่างเดียว                      │ เขียนเฉพาะชีตใหม่
      ▼                                   ▼
vj mc all, Attendance_Logs,          ACE_KPI_DAILY (ยอดดิบ + สถานะ, ไม่ลบ/ไม่ทับ)
Shift_Settings, Employee_Schedules,  ACE_IMPORT_JOBS, ACE_KPI_TARGETS (versioned)
Holidays, Leave_Requests             ACE_AUDIT_LOG, ACE_DATA_QUALITY_LOG
ไฟล์ต้นฉบับ (ชีตใดก็ได้, อ่านเท่านั้น)
```

## 7. Data Mapping (actual vs proposed ในข้อ 18.2)

| ข้อเสนอใน Master Prompt | ใช้ของเดิม / สร้างใหม่ |
|---|---|
| ACE_PEOPLE, ACE_TEAMS, ACE_TEAM_MEMBERSHIPS | ใช้ `vj mc all` (Employee ID; ถ้าไม่มีใช้ Stage Name + ทีม) — ไม่สร้างซ้ำ |
| ACE_USERS, ACE_ROLES, ACE_USER_ROLES | ใช้ `Admin_Users` + permission map ในโค้ด (Phase 1) |
| ACE_KPI_DAILY, ACE_IMPORT_JOBS, ACE_KPI_TARGETS, ACE_AUDIT_LOG, ACE_DATA_QUALITY_LOG | **สร้างใหม่** |
| ACE_KPI_FORECAST, ACE_PRODUCTIVITY, ACE_CONTRIBUTION, ACE_RISK_ALERTS, ACE_KPI_HISTORY | คำนวณสดจากข้อมูลจริง + cache (ข้อ 21.11 อนุญาต virtual aggregate) |
| ACE_ATTENDANCE_EVENTS/DAILY, ACE_AVAILABILITY | ใช้ `Attendance_Logs`, `Leave_Requests`, `Holidays`, `Shift_Settings` |
| ACE_MONTHLY_SNAPSHOT, ACE_QUEUES… ACE_PAY_* | ยังไม่สร้าง (Phase ถัดไป) |

## 8. ข้อมูลที่ยังขาด — ต้องให้เจ้าของระบบยืนยัน
1. Source code ของระบบ ACE LIVE / Tracking & Leaderboard / MC Scheduling (โปรเจกต์ Apps Script ที่เขียน "ACE Content 月度总结") — เพื่อทำ Adapter และ parity test กับสูตรเดิม
2. ความหมายคอลัมน์ของ `Revenue_Daily_Log`, `KPI_Targets`, `KPI_Data`, `Daily_Adjustments` และแถว total ในชีตรายเดือน
3. หน่วยหลักของ KPI (Coins / Diamonds / คะแนน / บาท) และ conversion rule ถ้ามี
4. กฎวันทำงานสำหรับ KPI: ใช้วันทำงานตามกะ (ค่าเริ่มต้นตอนนี้) หรือชั่วโมง LIVE ตามแผน
5. ตัวอย่างรายงานยอดเดิมของ 1 เดือน สำหรับ Data Parity test
6. กฎ Bonus/Commission, MC queue, ห้อง/ความจุ, และสิทธิ์ HR/Finance/Team Leader สำหรับ Phase 2–4

## 9. ข้อขัดแย้งที่ต้องรายงาน
- Master Prompt ข้อ 1 ให้ขออนุมัติก่อนแก้ไฟล์เดิม: PR นี้แก้ `Index.html` 1 บรรทัด (include) + เลขเวอร์ชันใน Code.gs/Index.html/version.json — เสนอเป็น PR ยังไม่ deploy การ merge = อนุมัติ
- ข้อ 16 ต้องการรหัสผ่านแบบปลอดภัย แต่เจ้าของเลือกเก็บรหัสแอดมินแบบข้อความไว้ก่อนหน้า — ไม่แก้จนกว่าเจ้าของสั่ง
- ข้อ 1 ให้ใช้ staging deployment แยก: Apps Script ใช้ Script Properties ร่วมกันระหว่าง /dev กับ /exec จึงใช้ Flag แบบ "เฉพาะบัญชีที่ระบุ" (pilot) แทน staging
