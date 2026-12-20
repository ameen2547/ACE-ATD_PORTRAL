# ACE Operations Hub V2.1 — Phase 1: KPI & Intelligence

โมดูลใหม่สำหรับวิเคราะห์ยอด (Master Prompt ข้อ 21 — P0) แยกเป็นไฟล์ใหม่ทั้งหมด และ **ปิดไว้เป็นค่าเริ่มต้น**
เมื่อปิด หน้าเว็บที่ส่งให้ผู้ใช้เหมือนเวอร์ชันก่อนทุกไบต์ ยกเว้นบรรทัด comment 1 บรรทัดและเลขเวอร์ชัน (ตรวจแล้ว, QA01)

ภาพหน้าจอ: `docs/screenshots/ace-hub/`

## ติดตั้ง (copy-paste ใน Apps Script editor ของโปรเจกต์ "Attendance")

1. **สำรองก่อน**: เมนู "สำรองข้อมูล & แจ้งเตือน" → "สำรองตอนนี้" และ File → Make a copy ของโปรเจกต์ (หรือจด version ปัจจุบันใน Manage deployments)
2. แทนที่ `Code.gs` และ `Index.html` ด้วยไฟล์ใหม่ (เปลี่ยนแค่เลขเวอร์ชัน 1.9.0 + 1 บรรทัด include)
3. กด **+ → Script** ตั้งชื่อ `AceHub` วางเนื้อหา `AceHub.gs`
4. กด **+ → HTML** ตั้งชื่อ `AceHubUI` (ห้ามใช้ชื่อซ้ำกับไฟล์ Script — Apps Script ไม่ยอมให้ชื่อซ้ำกัน) วางเนื้อหา `AceHubUI.html`
5. Ctrl+S → Deploy → Manage deployments → ✏️ → New version → Deploy
   ตอนนี้ยังไม่มีอะไรเปลี่ยนบนหน้าเว็บ (Flag ปิด)
6. เปิดใช้: ในเมนูเลือกฟังก์ชัน `aceSetupHub` → Run
   - เปิดเฉพาะบางบัญชีเพื่อทดลอง: แก้บรรทัดสุดท้ายเป็น `aceSetupHub(['admin'])` ชั่วคราว หรือใช้หน้า ตั้งค่า → การเปิดใช้งาน
   - ฟังก์ชันนี้สร้างเฉพาะชีต `ACE_*` ที่ยังไม่มี (รันซ้ำได้ ไม่แตะชีตเดิม)
7. (ทางเลือก) รัน `aceHubSelfTest` ใน editor → ต้องได้ `PASS QA11 …`

ไม่ต้องเพิ่ม OAuth scope ใหม่ (ใช้ Spreadsheet, Cache, Properties, Lock เหมือนเดิม)

## ปิด / Rollback
- เร็วที่สุด: รัน `aceDisableHub` ใน editor หรือ หน้า ตั้งค่า → การเปิดใช้งาน → ปิด → รีเฟรช
  เมนูหายทันที ข้อมูลในชีต `ACE_*` อยู่ครบ
- ถอยเวอร์ชัน: Manage deployments → เลือก version ก่อนหน้า (เช่น 23/24) → Deploy
- ลบโมดูลทั้งหมด: ลบไฟล์ `AceHub` และ `AceHubUI` — Index.html ยังทำงานได้เพราะ include ตรวจ `typeof aceHubClientInclude_` ก่อน
- ชีต `ACE_*` ลบได้ด้วยมือถ้าต้องการ (ไม่มีโค้ดเดิมอ้างถึง)

## วิธีใช้
1. แท็บ **นำเข้ายอด**: เลือกไฟล์ CSV/Excel หรือชีตในไฟล์ต้นฉบับ (อ่านอย่างเดียว) → จับคู่คอลัมน์ → ตรวจสอบก่อนบันทึก → บันทึก
   - แบบ "หนึ่งแถวต่อหนึ่งยอด": วันที่, รหัสพนักงาน หรือ ชื่อ+ทีม, ยอด, หน่วย (หรือกำหนดหน่วยเดียวทั้งไฟล์), ช่อง, Session, นาที LIVE
   - แบบ "ตารางรายเดือน": หนึ่งคนต่อแถว คอลัมน์วันที่ 1…31 (เช่นชีต DECEMBER 2026) แถว "รวม/Total" ถูกข้าม
   - ช่องว่าง = ยังไม่มีข้อมูล (ไม่ใช่ 0); ตัวเลข 0 = TRUE_ZERO
   - นำเข้าซ้ำไม่นับซ้ำ; ค่าที่เปลี่ยน = แทนค่าเดิม (ค่าเดิมเก็บเป็น SUPERSEDED) หรือเลือก "ข้าม"
2. แท็บ **เป้าหมาย**: ตั้งเป้าเดือนของ องค์กร / ทีม / บุคคล ต่อหน่วย (บันทึกซ้ำ = เวอร์ชันใหม่)
3. แท็บ **ภาพรวม / อันดับ / สัดส่วน / แนวโน้ม / คุณภาพข้อมูล**: เลือกเดือน หน่วย และขอบเขตด้านบน

## นำเข้าจากไฟล์ KPI (1.9.1)

- แท็บ **นำเข้ายอด** เปิดมาที่ "ชีตใน Google Sheets" และแสดงชีตของไฟล์ KPI *ACE Content 月度总结* (id `1V1RN0Vk9j_cSNVjenbidmY22x8V5SyXGSVvylW0yGic`) เป็นกลุ่มแรก ระบบอ่านอย่างเดียว
- เลือกชีต → **อ่านชีตนี้** → จับคู่คอลัมน์ครั้งแรก → ตรวจสอบ → บันทึก หลังบันทึกสำเร็จ ระบบจำการจับคู่ของชีตนั้นไว้ (Script Property `ACE_HUB_SHEET_MAPPINGS`) ครั้งต่อไปกดอ่านชีต ตรวจสอบ บันทึก ได้เลย ยอดที่นำเข้าแล้วไม่ถูกนับซ้ำ
- Super Admin กด **เปลี่ยนไฟล์** แล้ววางลิงก์ Google Sheets เพื่อใช้ไฟล์อื่น (Script Property `ACE_HUB_KPI_SOURCE_ID`) ปล่อยว่างเพื่อกลับไปใช้ไฟล์เดิม บัญชีเจ้าของสคริปต์ต้องมีสิทธิ์ดูไฟล์
- RPC ใหม่: `aceSetKpiSource(clientUser, linkOrId)` (kpi.settings) และ `aceListImportSources` คืน `kpiSource`, `savedMappings` เพิ่ม

## สูตร (ตาม Master Prompt 21 — ตรวจด้วยตัวอย่าง 420k/1M/15 จาก 25 วัน)
- วันทำงานตามแผน: วันทำงานของทีม (Shift_Settings.WORK_DAYS) หรือรายคน (Employee_Schedules) หักวันหยุด (Holidays) และวันลาที่อนุมัติ (ลาครึ่งวัน = น้ำหนัก 0.5)
- Cutoff = วันที่ปิดแล้วล่าสุด (เมื่อวาน) วันนี้ไม่นับเพื่อไม่ให้นับซ้ำ
- Expected to Date = Target × น้ำหนักวันที่ผ่าน ÷ น้ำหนักทั้งเดือน; Gap = Actual − Expected; Daily Required = max(Target − Actual, 0) ÷ น้ำหนักวันที่เหลือ
- Forecast: Linear (เฉลี่ยวันทำงานที่มีข้อมูล), Moving Avg (7 วันทำงานล่าสุด), Weighted (14 วัน ถ่วงเชิงเส้น); Conservative/Optimistic = P25/P75 ของยอดรายวัน (ไม่ใช่ confidence interval)
- ข้อมูลน้อยกว่า 3 วัน = INSUFFICIENT (ไม่แสดงคาดการณ์); ข้อมูลครบ < 80% = PROVISIONAL
- Risk: ≥110 เกินเป้า, ≥100 ตามเป้า, ≥80 เฝ้าระวัง, ≥60 เสี่ยงสูง, <60 วิกฤต, ไม่มีเป้า/ข้อมูลไม่พอ = ข้อมูลไม่พอ (ปรับได้ในหน้า ตั้งค่า)
- อันดับประสิทธิภาพ = ยอด ÷ วันทำงานจริง (วันที่มีสแกน) เข้าอันดับเมื่อ ≥ 3 วัน และมียอด ≥ 80% ของวันทำงาน; อันดับเท่ากันแบบ 1,2,2,4 (ปรับได้)
- ทีม/องค์กร: ความครบของข้อมูลวัดแบบ คน-วัน; ยอดของทีมใช้ทีมที่บันทึกกับยอด ณ วันที่นำเข้า

## RPC (เรียกผ่าน google.script.run, ทุกตัวตอบ `{ok, data|error, meta:{correlationId, asOf, calcVersion}}`)

| ฟังก์ชัน | สิทธิ์ | หน้าที่ |
|---|---|---|
| `aceGetBootstrap(user)` | แอดมิน | Flag, สิทธิ์, หน่วย, ทีม, รายชื่อ |
| `aceGetDashboard(user, scope, period, unit, asOf)` | kpi.view | Smart KPI + Team risk matrix + freshness |
| `aceGetSmartKpi` / `aceGetForecast` | kpi.view | KPI หรือคาดการณ์ของขอบเขตเดียว |
| `aceGetRiskAlerts(user, period, unit)` | kpi.view | แจ้งเตือนผลงาน แยกจากปัญหาข้อมูล |
| `aceGetProductivity(user, period, unit, team)` | kpi.view | อันดับประสิทธิภาพ |
| `aceGetContribution(user, period, unit)` | kpi.view | สัดส่วนทีม/บุคคล, Pareto, Unallocated |
| `aceGetHistoricalTrend(user, scope, unit, months)` | kpi.view | รายเดือน (MoM เทียบวันที่เท่ากัน) + รายวัน 60 วัน |
| `aceGetDataQuality(user, period, unit, team)` | kpi.view | วันที่ขาดยอด, true zero, ยอดในวันไม่มีสแกน/วันลา, ปัญหาการนำเข้า |
| `aceListImportSources`, `aceReadSourceHead` | kpi.import | รายชื่อชีต / แถวแรกของชีต (อ่านอย่างเดียว) |
| `acePreviewImport(user, request)` | kpi.import | ตรวจไฟล์ ไม่เขียนข้อมูล |
| `aceCommitImport(user, previewId, idempotencyKey)` | kpi.import | บันทึก (lock + idempotent) |
| `aceListImportJobs` | kpi.view | ประวัติการนำเข้า |
| `aceListTargets`, `aceSaveTarget`, `aceRetireTarget` | kpi.view / kpi.target | เป้าหมาย (versioned, stale check) |
| `aceGetHubSettings`, `aceSaveHubSettings` | kpi.settings | เกณฑ์คำนวณ |
| `aceSetHubFlag(user, true \| [usernames] \| false)` | hub.flags | เปิด/ปิด/ทดลองเฉพาะบัญชี |
| `aceGetAuditLog` | audit.view | ประวัติการเปลี่ยนแปลง |

Editor only: `aceSetupHub`, `aceDisableHub`, `aceHubSelfTest`

### สิทธิ์ (deny by default)
| สิทธิ์ | Super Admin | Admin | Employee |
|---|---|---|---|
| kpi.view, kpi.import, kpi.target | ✓ | ✓ | — |
| kpi.settings, hub.flags, audit.view | ✓ | — | — |

## ชีตใหม่ (สร้างโดย `aceSetupHub`)
- `ACE_KPI_DAILY`: FactID, ImportKey, BusinessDate, PersonID, StageName, Team, Channel, Unit, Value, DataStatus, Sessions, LiveMinutes, Source, ImportJobID, RowStatus (ACTIVE/SUPERSEDED), SupersededBy, CreatedAt, CreatedBy
- `ACE_IMPORT_JOBS`, `ACE_KPI_TARGETS`, `ACE_AUDIT_LOG`, `ACE_DATA_QUALITY_LOG`

## ผลทดสอบ (2026-12-20)
- `node tests/ace-hub.test.js` — สูตรล้วน **24/24 ผ่าน**: QA02, QA03, QA04, QA05, QA06, QA07, QA08, QA09, QA10, QA11, QA12, QA13, QA14, QA15, QA17, QA18, QA35 + วิธีคาดการณ์, ช่วงความเสี่ยง, การแก้ยอด, ตารางรายเดือน, วันที่ พ.ศ.
- `node tests/ace-hub.integration.js` — Code.gs จริง + AceHub.gs บนชีตจำลอง **41/41 ผ่าน**: QA01 (Flag ปิด: include ว่าง, RPC ปฏิเสธ, หน้าเดิมทำงาน), setup idempotent ไม่แตะชีตเดิม, pilot flag, QA02 นำเข้าซ้ำไม่เพิ่ม, แก้ยอดเก็บค่าเดิม, QA27 stale version, QA28 scope/สิทธิ์, QA38 correlation ID, QA39 ปิดแล้วข้อมูลยังอยู่
- เบราว์เซอร์ (Playwright, desktop 1440 + มือถือ 390): ไม่มี JS error, เปิดเมนูเดิมต่อได้, Flag ปิด = ไม่มีเมนูใหม่

ยังไม่ได้ทดสอบ (ต้องทำก่อนเรียกว่า Production Ready): ทดสอบบน Apps Script จริง, Data parity กับรายงานยอดเดิม (ต้องได้ตัวอย่างจากเจ้าของ), UAT, ข้อมูลจริงหลายพันแถว (ความเร็ว)

## Security checklist
- [x] ทุก RPC ตรวจ session + flag + permission ฝั่ง server
- [x] ข้อผิดพลาดตอบแค่รหัสอ้างอิง ไม่ส่ง stack trace
- [x] เขียนชีตเป็นข้อความ + กัน formula injection; ค่าที่ขึ้นต้น `=` ไม่ถูกอ่านเป็นตัวเลข
- [x] ไม่มี secret/API key ในหน้าเว็บ; ไม่มีการเรียกบริการภายนอก
- [x] อ่านไฟล์ต้นฉบับอย่างเดียว; ไม่ลบ/ทับยอดดิบ; audit ทุกการเขียน
- [x] Preview ผูกกับบัญชีที่สร้าง; commit ใช้ lock + idempotency key
- [ ] บทบาท HR/Finance/Team Leader และ scope ระดับทีม (Phase 3)

## ข้อจำกัดที่ทราบ
- ยังไม่มี snapshot ปิดงวด / backtest MAE (21.2, 21.11) — ต้องมีข้อมูลหลายเดือนก่อน
- LIVE hours/sessions มีเมื่อไฟล์นำเข้ามีคอลัมน์ ถ้าไม่มีแสดง N/A
- พนักงานที่ไม่มี Employee ID ใช้ "ชื่อ + ทีม" เป็นตัวระบุ (แสดงคำเตือนตอนนำเข้า)
- ยังไม่มีหน้า KPI ของพนักงานเอง (Own scope) — server ปฏิเสธพนักงานทั้งหมดไว้ก่อน
