/* Integration tests: real Code.gs + AceHub.gs + AceSchedule.gs on the in-memory Sheets mock.
   Run: node tests/ace-schedule.integration.js */
const { makeEnv, adminSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }

const env = makeEnv({ repo: REPO });
const s = env.ctx;
seed(env);
const roster = env.db.getSheetByName('vj mc all');
roster.data.push(['Full Aom', 'Aom', 'T-ACE', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'EMP0101']);
roster.data.push(['Full Bee', 'Bee', 'T-STAR', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'EMP0102']);
env.db.getSheetByName('Leave_Requests').data.push(['LV2', 'EMP0102', 'Bee', 'T-STAR', 'SICK', '2026-12-23', '2026-12-23', 'FULL', '1', 'ป่วย', 'Approved', 'Bee', '2026-12-20', 'admin', '2026-12-20', '']);
const sa = adminSession(env, 'owner', 'Super Admin');
const ad = adminSession(env, 'staff', 'Admin');
let r;

// QA01: flag off
r = s.aceSchedBootstrap(sa);
check('QA01', 'Schedule flag off → FEATURE_DISABLED', !r.ok && r.error.code === 'FEATURE_DISABLED');
check('QA01', 'Schedule flag off → no page include', s.aceSchedClientInclude_() === '' && s.aceHubClientInclude_() === '');
const before = env.db.sheets.filter(x => !/^ACE_/.test(x.name)).map(x => x.name + JSON.stringify(x.data)).join('|');
s.aceSetupSchedule();
s.aceSetupSchedule();
const after = env.db.sheets.filter(x => !/^ACE_/.test(x.name) && x.name !== 'System_Logs').map(x => x.name + JSON.stringify(x.data)).join('|');
check('SETUP', 'Setup idempotent, existing sheets untouched', ['ACE_ROOMS', 'ACE_QUEUES', 'ACE_QUEUE_ASSIGNMENTS', 'ACE_QUEUE_CONFIRMATIONS', 'ACE_PERIOD_LOCKS'].every(n => env.db.getSheetByName(n)) &&
  before.split('|').filter(x => !x.startsWith('System_Logs')).join('|') === after);
check('SETUP', 'Include has schedule page, KPI page stays off', s.aceHubClientInclude_().indexOf('view-ace-sched') >= 0 && s.aceHubClientInclude_().indexOf('view-ace-kpi') < 0);
r = s.aceSchedBootstrap(sa);
const mcs = r.ok ? r.data.mcs : [];
check('MAP', 'MC list from roster (role/team MC)', mcs.map(m => m.stgeName).join(',') === 'Aom,Bee,Nok', mcs.map(m => m.stgeName).join(','));
const P = n => mcs.find(m => m.stgeName === n).personId;

// Rooms
const R1 = s.aceSaveRoom(sa, { name: 'Room A', team: 'T-ACE', capacity: 1, defaultStart: '20:00', defaultEnd: '23:00' }).data.roomId;
const R2 = s.aceSaveRoom(sa, { name: 'Room B', team: 'T-STAR', capacity: 1 }).data.roomId;
r = s.aceSaveRoom(sa, { name: 'room a', capacity: 1 });
check('ROOM', 'Duplicate room name rejected', !r.ok && r.error.code === 'DUPLICATE');

// Queues + conflicts
const q1 = s.aceSaveQueue(sa, { businessDate: '2026-12-21', roomId: R1, start: '20:00', end: '23:00', needed: 1, people: [{ personId: P('Nok'), type: 'FIXED' }] });
check('Q', 'Create queue with MC', q1.ok, q1.ok ? '' : q1.error.message);
r = s.aceSaveQueue(sa, { businessDate: '2026-12-21', roomId: R1, start: '21:00', end: '22:00', needed: 1, people: [] });
check('QA19', 'Room over capacity rejected', !r.ok && r.error.code === 'SCHEDULE_CONFLICT' && /ความจุ/.test(r.error.message));
r = s.aceSaveQueue(sa, { businessDate: '2026-12-21', roomId: R2, start: '22:00', end: '01:00', needed: 1, people: [{ personId: P('Nok') }] });
check('QA19', 'MC overlap in another room rejected', !r.ok && r.error.code === 'SCHEDULE_CONFLICT' && /ซ้อน/.test(r.error.message));
r = s.acePreviewAssignment(sa, { businessDate: '2026-12-21', roomId: R2, start: '22:00', end: '01:00', personIds: [P('Nok'), P('Aom')] });
check('QA19', 'Preview shows conflict and alternative is free', r.ok && !r.data.ok && r.data.people[0].conflicts.length > 0 && r.data.people[1].conflicts.length === 0);
const q2 = s.aceSaveQueue(sa, { businessDate: '2026-12-21', roomId: R2, start: '23:00', end: '01:00', needed: 1, people: [{ personId: P('Nok') }] });
check('QA20', 'Back-to-back overnight queue accepted', q2.ok, q2.ok ? '' : q2.error.message);
s.aceSaveSchedSettings(sa, { minBreakMinutes: 30 });
r = s.aceSaveQueue(sa, { businessDate: '2026-12-22', roomId: R1, start: '01:00', end: '03:00', startNextDay: false, needed: 1, people: [{ personId: P('Nok') }] });
check('QA20', 'With 30 min break rule, queue right after overnight one is rejected', !r.ok && /พัก/.test(r.error.message), r.ok ? 'saved' : r.error.message);
s.aceSaveSchedSettings(sa, { minBreakMinutes: 0 });
r = s.aceSaveQueue(sa, { businessDate: '2026-12-23', roomId: R2, start: '20:00', end: '22:00', people: [{ personId: P('Bee') }] });
check('QA19', 'MC on approved leave rejected', !r.ok && /ลา/.test(r.error.message));
r = s.aceSaveQueue(sa, { businessDate: '2026-12-24', roomId: R2, start: '20:00', end: '22:00', people: [{ personId: 'MC:EVIL' }] });
check('QA28', 'Unknown person id rejected by server', !r.ok && r.error.code === 'BAD_INPUT');

// QA21 stale version
const g = s.aceGetSchedule(sa, '2026-12-21', '2026-12-21', 'ALL', 'ALL').data;
const Q1 = g.queues.find(q => q.queueId === q1.data.queueId);
r = s.aceSaveQueue(sa, { queueId: Q1.queueId, version: Q1.version, businessDate: '2026-12-21', roomId: R1, start: '20:00', end: '22:30', people: [{ personId: P('Nok') }] });
check('QA21', 'Update with current version ok', r.ok, r.ok ? '' : r.error.message);
r = s.aceSaveQueue(sa, { queueId: Q1.queueId, version: Q1.version, businessDate: '2026-12-21', roomId: R1, start: '20:00', end: '22:00', people: [{ personId: P('Nok') }] });
check('QA21', 'Second write with old version rejected', !r.ok && r.error.code === 'STALE_VERSION');
r = s.aceSaveQueue(sa, { queueId: Q1.queueId, version: Q1.version + 1, businessDate: '2026-12-21', roomId: R1, start: '20:00', end: '23:30', people: [{ personId: P('Nok') }] });
check('QA19', 'Extending into the next queue of the same MC is rejected', !r.ok && /ซ้อน/.test(r.error.message));

// QA22 replacement
const asgId = s.aceGetSchedule(sa, '2026-12-21', '2026-12-21', 'ALL', R1).data.queues[0].assignments[0].assignmentId;
r = s.aceReplaceAssignment(sa, asgId, P('Aom'), '');
check('QA22', 'Replacement needs a reason', !r.ok && r.error.code === 'BAD_INPUT');
r = s.aceReplaceAssignment(sa, asgId, P('Aom'), 'ป่วยกะทันหัน');
const rows = env.db.getSheetByName('ACE_QUEUE_ASSIGNMENTS').data;
const h = rows[0];
const old = rows.find(x => x[h.indexOf('AssignmentID')] === asgId);
const neu = rows.find(x => x[h.indexOf('ReplacesID')] === asgId);
check('QA22', 'Original kept as REPLACED, new one links to it', r.ok && old[h.indexOf('Status')] === 'REPLACED' && !!neu && neu[h.indexOf('Type')] === 'REPLACEMENT' && neu[h.indexOf('Status')] === 'ACTIVE');
r = s.aceGetSchedule(sa, '2026-12-21', '2026-12-21', 'ALL', R1);
check('QA22', 'Schedule shows replacement history', r.ok && r.data.queues[0].history.length === 1 && r.data.queues[0].assignments[0].stgeName === 'Aom');

// Suggestion (QA23, QA37)
const q3 = s.aceSaveQueue(sa, { businessDate: '2026-12-22', roomId: R1, start: '19:00', end: '22:00', needed: 2, people: [] });
const q4 = s.aceSaveQueue(sa, { businessDate: '2026-12-22', roomId: R2, start: '20:00', end: '21:00', needed: 2, people: [] });
const asgCount = () => env.db.getSheetByName('ACE_QUEUE_ASSIGNMENTS').getLastRow();
const n0 = asgCount();
r = s.aceSuggestSchedule(sa, '2026-12-22', '2026-12-22', 'ALL');
check('QA37', 'Suggestion writes nothing', r.ok && asgCount() === n0);
check('QA23', '3 MCs for 4 overlapping seats: 3 assigned, 1 unassigned with reasons', r.ok && r.data.assignments.length === 3 && r.data.unassigned.length === 1 && r.data.unassigned[0].reasons.length > 0,
  r.ok ? JSON.stringify(r.data.unassigned) : r.error.message);
const ap = s.aceApplySuggestion(sa, r.data.proposalId, r.data.assignments.slice(0, 2).map(a => a.queueId + '|' + a.personId));
check('QA37', 'Apply only the accepted picks', ap.ok && ap.data.applied === 2 && asgCount() === n0 + 2);
r = s.aceApplySuggestion(ad, r.data.proposalId, null);
check('SEC', 'Proposal of another account cannot be applied', !r.ok && r.error.code === 'FORBIDDEN');

// Copy / recurring
r = s.aceCopySchedule(sa, { from: '2026-12-21', to: '2026-12-22', toStart: '2026-12-28', repeat: 2, withPeople: true });
check('COPY', 'Copy 2 days, 2 weeks → drafts', r.ok && r.data.queues === 8, r.ok ? JSON.stringify(r.data).slice(0, 200) : r.error.message);

// Confirmation and lock (past dates: scans exist for Nok, none for Aom)
const past1 = s.aceSaveQueue(sa, { businessDate: '2026-12-10', roomId: R1, start: '18:00', end: '22:00', needed: 2, people: [{ personId: P('Nok') }, { personId: P('Aom') }] });
check('CF', 'Past queue created', past1.ok, past1.ok ? '' : past1.error.message);
r = s.aceGetQueueConfirmations(sa, '2026-12', 'ALL');
check('CF', 'Draft queues are not up for confirmation', r.ok && r.data.rows.length === 0 && r.data.drafts > 0);
r = s.aceLockPeriod(sa, '2026-12', 'ALL');
check('QA25', 'Lock refused while drafts exist', !r.ok && r.error.code === 'UNRESOLVED');
s.aceSetQueueStatus(sa, [{ queueId: past1.data.queueId }], 'PUBLISHED');
// Cancel future drafts so only December past queue is open
const all = s.aceGetSchedule(sa, '2026-12-01', '2026-12-31', 'ALL', 'ALL').data.queues;
s.aceSetQueueStatus(sa, all.filter(q => q.businessDate > '2026-12-20').map(q => ({ queueId: q.queueId })), 'CANCELLED');
r = s.aceGetQueueConfirmations(sa, '2026-12', 'ALL');
const nokRow = r.data.rows.find(x => x.stgeName === 'Nok'), aomRow = r.data.rows.find(x => x.stgeName === 'Aom');
check('QA24', 'Scan present → READY, missing → NEEDS_REASON', nokRow.state === 'READY' && nokRow.scanState === 'OK' && aomRow.state === 'NEEDS_REASON' && aomRow.scanState === 'MISSING');
r = s.aceConfirmQueues(ad, [{ assignmentId: nokRow.assignmentId }, { assignmentId: aomRow.assignmentId }]);
check('QA24', 'Missing data without reason is skipped', r.ok && r.data.confirmed === 1 && r.data.skipped.length === 1);
r = s.aceConfirmQueues(ad, [{ assignmentId: nokRow.assignmentId }]);
check('QA27', 'Double confirm does nothing', r.ok && r.data.confirmed === 0);
r = s.aceLockPeriod(sa, '2026-12', 'ALL');
check('QA25', 'Lock refused with unresolved day', !r.ok && r.error.code === 'UNRESOLVED');
r = s.aceLockPeriod(ad, '2026-12', 'ALL');
check('SEC', 'Admin cannot lock period', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceConfirmQueues(ad, [{ assignmentId: aomRow.assignmentId, reason: 'สแกนเสีย หัวหน้าทีมยืนยัน', evidenceRef: 'LINE 2026-12-10' }]);
check('QA24', 'Exception with reason accepted', r.ok && r.data.confirmed === 1);
r = s.aceLockPeriod(sa, '2026-12', 'ALL');
check('QA25', 'Lock when everything resolved', r.ok, r.ok ? '' : r.error.message);
r = s.aceSaveQueue(sa, { businessDate: '2026-12-11', roomId: R2, start: '18:00', end: '20:00', people: [] });
check('QA26', 'No new queue in locked month', !r.ok && /ปิด/.test(r.error.message));
r = s.aceUndoConfirmation(ad, aomRow.assignmentId, 'ผิด');
check('QA26', 'Undo after lock refused', !r.ok && r.error.code === 'PERIOD_LOCKED');
r = s.aceReopenPeriod(sa, '2026-12', 'ALL', '');
check('QA26', 'Reopen needs a reason', !r.ok);
r = s.aceReopenPeriod(sa, '2026-12', 'ALL', 'HR ขอแก้');
check('QA26', 'Reopen with reason', r.ok);
r = s.aceUndoConfirmation(ad, aomRow.assignmentId, 'ใส่เหตุผลผิด');
check('QA26', 'Undo before lock with reason, row kept as UNDONE', r.ok && env.db.getSheetByName('ACE_QUEUE_CONFIRMATIONS').data.some(x => x.indexOf('UNDONE') >= 0));
r = s.aceGetAuditLog(sa);

// Audit + rollback
const audit = env.db.getSheetByName('ACE_AUDIT_LOG').data;
check('QA38', 'Every schedule write audited with correlation id', ['QUEUE_CREATE', 'QUEUE_REPLACE', 'PERIOD_LOCK', 'PERIOD_REOPEN', 'QUEUE_CONFIRM_UNDO'].every(a => audit.some(x => x[4] === a && /^C[0-9A-F]{15}$/.test(x[8]))));
s.aceDisableSchedule();
check('QA39', 'Disable → page gone, data kept', s.aceSchedClientInclude_() === '' && env.db.getSheetByName('ACE_QUEUES').getLastRow() > 5);

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
module.exports = { env, sa };
if (require.main === module) process.exit(fail ? 1 : 0);
