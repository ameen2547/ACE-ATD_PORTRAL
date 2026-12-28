# ACE Operations Hub · Phase 5: PK, Recruitment, Uniforms & Assets, Purchasing

Files: `AceOps.gs` (server, also holds an embedded copy of the page), `AceOpsUI.html` (page).
After any change to `AceOpsUI.html` run `node tools/embed-ops-ui.js`, so the Apps Script project works with or without the HTML file.

The module is **off** until the owner turns it on. With the flag off, the web page is byte-for-byte the old one.

## Turn on / off (owner, Apps Script editor)

| Action | How |
| --- | --- |
| Turn on for everyone | Run `aceSetupOps` (creates only the missing `ACE_PK_*`, `ACE_RC_*`, `ACE_AS_*`, `ACE_BUY_*` sheets) |
| Pilot | Run `aceSetupOps(['Meen'])`, or set `"ops":["Meen"]` in Script Property `ACE_HUB_FLAGS` (keep the other keys) |
| Turn off | Run `aceDisableOps` (data stays) |
| Check the rules | Run `aceOpsSelfTest` → must print `PASS` |
| Clear old applicant contacts now | Run `aceOpsPurgeNow` (also a button in the settings tab) |

Super Admin can also change the flag in the page's settings tab.

## Who sees what

| Role | Access |
| --- | --- |
| Super Admin | Everything, including settings, budgets and the flag |
| Admin | Only the parts a Super Admin ticks in Settings: จัด PK, อนุมัติคะแนน PK, สรรหา, ตัดสินผลสรรหา, ชุด & ทรัพย์สิน, ขอซื้อ, อนุมัติการซื้อ. An Admin with none of them does not see the menu |
| Employee | PK scoreboard of events that are live or announced, and their own borrowed uniforms / equipment |

## PK & events (Master Prompt 11, QA33)

* Flow: ร่าง → ยืนยันกติกาแล้ว → กำลังแข่ง → ปิดคะแนนแล้ว → ประกาศผลแล้ว. Cancel and reopen need a reason.
* The organiser types every rule: rounds, ranking (total points or round wins), score unit, tie-break order (highest single round, most round wins, total points, seed), prize places and prizes. Nothing is guessed. Rules can only be edited as a draft; after "ยืนยันกติกา" (needs อนุมัติคะแนน PK) they are locked.
* Scores: typed in a grid, or pasted CSV / TSV `round, name, points`. One score per entrant per round; a new value replaces the old one and the old line stays as VOID. The same value twice does nothing.
* Bonus points and adjustments wait as PENDING until someone **other than the requester** approves them.
* A tie inside the prize places that the rules cannot break is flagged. "ปิดคะแนน" is refused until an approver sets a manual order with a reason (audited). The manual order only orders tied entrants; it never changes points.
* "ประกาศผล" stores a snapshot of the ranking as the official result.
* "จอ LED" opens a full-screen scoreboard that refreshes every 15 seconds.

## Recruitment (Master Prompt 12)

* Candidates need the applicant's consent before they are saved. Stages: สมัครแล้ว → คัดกรอง → นัดออดิชัน → ประเมินแล้ว → เสนอรับเข้า → รับเข้าทำงาน, or ไม่ผ่าน / ถอนตัว.
* Judges score each criterion 1–10 on the rubric a Super Admin sets (weights). Total is a weighted score out of 100. One score sheet per judge; saving again updates it. Changing the rubric bumps its version and old scores are marked.
* Offer / hire / reject are decisions by a person with a written reason (needs ตัดสินผลสรรหา). The list is sorted by average score only to help; nothing is decided automatically.
* Hiring does **not** add the person to the roster. Add them to the source employee sheet as before.
* Contact details (phone, contact, note, referrer) of rejected / withdrawn candidates are cleared after the retention period (default 180 days, 30–3650) when a Super Admin presses the purge button or the owner runs `aceOpsPurgeNow`. Only initials and scores stay.

## Uniforms & assets (Master Prompt 13, QA31)

* Two kinds: uniforms / stock (counted quantity, size) and single assets (quantity 1).
* Booking for an employee and a date range is refused when, on any day of the range, the units already booked or out plus the new ones would exceed the stock. Assets in repair or lost cannot be booked. Each booking from the page carries an idempotency key, so a double click never makes two bookings.
* Flow: จองแล้ว → ยืมออก → คืนแล้ว (with condition), or ยกเลิก, or สูญหาย (lowers uniform stock / marks the asset lost).
* Stock count sets the counted quantity with a reason; it can never be negative or below what is out now. Every change is in the item's history (`ACE_AS_MOVES`).

## Purchasing & budget

* A Super Admin sets a budget per department and month. It cannot be lowered below what is already approved or spent.
* Requests list items, quantity and unit price; amounts are stored in satang (integers). Flow: รออนุมัติ → อนุมัติแล้ว (PO number `PO-YYYYMM-0001`) → สั่งซื้อแล้ว → รับของแล้ว (actual amount), or ไม่อนุมัติ / ยกเลิก (reason required).
* The requester cannot approve their own request. Approval is refused when the request is larger than the remaining budget (budget − approved − spent). Receiving with an actual amount above the request is refused if it would overspend.
* The system never pays or orders anything by itself.

## Sheets (new, created on first use)

`ACE_PK_EVENTS`, `ACE_PK_ENTRIES`, `ACE_PK_SCORES`, `ACE_RC_CANDIDATES`, `ACE_RC_SCORES`, `ACE_AS_ITEMS`, `ACE_AS_BOOKINGS`, `ACE_AS_MOVES`, `ACE_BUY_BUDGETS`, `ACE_BUY_REQUESTS`. Settings are in Script Property `ACE_OPS_SETTINGS`. Every change is also written to `ACE_AUDIT_LOG` with a correlation id. No existing sheet, column, function or trigger is changed.

## Tests

```
node tests/ace-ops.test.js          # ranking, tie-breaks, booking overlap, budget, rubric, CSV
node tests/ace-ops.integration.js   # real Code.gs + modules on the in-memory mock
```

## รับเข้าทำงานแล้วเพิ่มเป็นพนักงาน (v1.43.0)

ผู้สมัครที่ผลเป็น "รับเข้าทำงาน" มีปุ่ม "เพิ่มเป็นพนักงาน" (`aceOpsHireToRoster` ต้องมีสิทธิ์ตัดสินผลและเป็น HR, Admin หรือ Super Admin) ระบบเรียก `addNewMemberToTeam` ตัวเดียวกับการเพิ่มเอง จึงเขียนชีตต้นฉบับก่อนเหมือนเดิม ชื่อที่มีอยู่แล้วในทีมจะถูกปฏิเสธ ไม่เขียนทับ จากนั้นบันทึกเบอร์และสัญญาในแฟ้มพนักงาน และเปิดเช็กลิสต์เข้างาน
