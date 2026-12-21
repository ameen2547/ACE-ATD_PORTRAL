/* Integration tests: auto queues by home team (จัดคิวอัตโนมัติตามทีมประจำ) and fixing queues after a leave.
   Real Code.gs + AceHub.gs + AceSchedule.gs on the in-memory Sheets mock. Run: node tests/ace-schedule-home.integration.js */
const { makeEnv, adminSession, Sheet } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }

const env = makeEnv({ repo: REPO, props: { WORKGRID_SOURCE_ID: 'KPI' } });
const s = env.ctx;
seed(env);
const roster = env.db.getSheetByName('vj mc all');
roster.data.push(['Full Aom', 'Aom', 'T-ACE', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'EMP0101']);
roster.data.push(['Full Bee', 'Bee', 'T-STAR', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'EMP0102']);
roster.data.push(['Full Cee', 'Cee', 'T-ACE', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'EMP0103']);
roster.data.push(['Full Cee', 'Cee', 'T-STAR', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'EMP0104']);
env.db.getSheetByName('Leave_Requests').data.push(['LV9', 'EMP0102', 'Bee', 'T-STAR', 'SICK', '2027-01-05', '2027-01-05', 'FULL', '1', 'ป่วย', 'Approved', 'Bee', '2027-01-01', 'admin', '2027-01-01', '']);
env.db.getSheetByName('Holidays').data.push(['2027-01-01', 'ปีใหม่', 'ALL', 'admin', '']);
const sa = adminSession(env, 'owner', 'Super Admin');
s.aceSetupSchedule();
const mcs = s.aceSchedBootstrap(sa).data.mcs;
const P = n => mcs.find(m => m.stgeName === n).personId;
const range = { from: '2027-01-01', to: '2027-01-09', team: 'ALL', source: 'ROSTER' };

// Preview (Jan 1 holiday, Jan 3 Sunday off; Mon–Sat work days from Shift_Settings)
let r = s.acePreviewHomeSchedule(sa, range);
check('HOME', 'Preview works', r.ok, r.ok ? '' : r.error.message);
const d = r.data;
const ace = d.plans.filter(p => p.team === 'T-ACE'), star = d.plans.filter(p => p.team === 'T-STAR');
check('HOME', 'One queue per team per work day (7 days × 2 teams)', ace.length === 7 && star.length === 7 && d.toCreate === 14, ace.map(p => p.date).join(','));
check('HOME', 'Holiday and day off skipped', !d.plans.some(p => p.date === '2027-01-01' || p.date === '2027-01-03'));
check('HOME', 'Team times from Shift_Settings', ace[0].start === '18:00' && ace[0].end === '23:59', ace[0].start + '-' + ace[0].end);
check('HOME', 'Home team MCs on their team (Aom + Cee on T-ACE)', ace.every(p => p.people.map(x => x.stgeName).sort().join(',') === 'Aom,Cee'));
check('HOME', 'MC in two teams is not double booked at the same time', star.every(p => !p.people.some(x => x.stgeName === 'Cee')) && d.dropped.length === 7);
const jan5 = star.find(p => p.date === '2027-01-05');
check('LEAVE', 'Leave day keeps an open seat with the reason', jan5.people.length === 0 && jan5.leave.length === 1 && jan5.leave[0].stgeName === 'Bee' && jan5.needed === 1);
check('HOME', 'MC without a home team reported', d.noHomeTeam.indexOf('Nok') >= 0);
check('HOME', 'New rooms announced for teams without a room', d.newRooms.sort().join(',') === 'T-ACE,T-STAR');
check('HOME', 'Preview writes nothing', env.db.getSheetByName('ACE_QUEUES').getLastRow() === 1);

// Apply
r = s.aceApplyHomeSchedule(sa, range);
check('HOME', 'Apply creates draft queues', r.ok && r.data.created === 14 && r.data.assigned === 20 && r.data.leaveSeatsOpen === 1, r.ok ? JSON.stringify([r.data.created, r.data.assigned, r.data.leaveSeatsOpen]) : r.error.message);
check('HOME', 'Rooms created once per team', r.ok && r.data.roomsCreated.sort().join(',') === 'T-ACE,T-STAR' && env.db.getSheetByName('ACE_ROOMS').getLastRow() === 3);
r = s.acePreviewHomeSchedule(sa, range);
check('HOME', 'Running again touches nothing (existing days skipped)', r.ok && r.data.toCreate === 0 && r.data.skipped === 14);
r = s.acePreviewHomeSchedule(sa, Object.assign({}, range, { to: '2027-01-11', team: 'T-ACE' }));
check('HOME', 'Extending the range only adds the new days, team filter works', r.ok && r.data.toCreate === 1 && r.data.plans.every(p => p.team === 'T-ACE'), r.ok ? String(r.data.toCreate) : r.error.message);

// Calendar shows the open seat; fill it with a replacement
let cal = s.aceGetSchedule(sa, "2027-01-04", "2027-01-09", "ALL", "ALL").data;
const q5 = cal.queues.find(q => q.team === 'T-STAR' && q.businessDate === '2027-01-05');
check('LEAVE', 'Open seat visible with leave note', q5.open === 1 && /ลา: Bee/.test(q5.note) && q5.status === 'DRAFT');
r = s.aceFillOpenSeat(sa, q5.queueId, P('Nok'), '');
check('LEAVE', 'Filling a seat needs a reason', !r.ok);
r = s.aceFillOpenSeat(sa, q5.queueId, P('Bee'), 'แทน');
check('LEAVE', 'Person on leave cannot fill the seat', !r.ok && /ลา/.test(r.error.message));
r = s.aceFillOpenSeat(sa, q5.queueId, P('Nok'), 'แทน Bee ที่ลาป่วย');
check('LEAVE', 'Replacement fills the open seat', r.ok, r.ok ? '' : r.error.message);
r = s.aceFillOpenSeat(sa, q5.queueId, P('Aom'), 'เพิ่ม');
check('LEAVE', 'Full queue refuses another person', !r.ok && r.error.code === 'FULL');

// Leave approved after the queues were made → warning with the assignment, then replace / remove
env.db.getSheetByName('Leave_Requests').data.push(['LV10', 'EMP0101', 'Aom', 'T-ACE', 'PERSONAL', '2027-01-06', '2027-01-06', 'FULL', '1', 'ธุระ', 'Approved', 'Aom', '2027-01-02', 'admin', '2027-01-02', '']);
s.bumpDataVersion_ && s.bumpDataVersion_();
cal = s.aceGetSchedule(sa, '2027-01-04', '2027-01-09', 'ALL', 'ALL').data;
const q6 = cal.queues.find(q => q.team === 'T-ACE' && q.businessDate === '2027-01-06');
const w = q6.warnings.find(x => x.code === 'ON_LEAVE');
check('LEAVE', 'Later leave shows on the queue with its assignment', !!w && !!w.assignmentId && w.person === 'Aom');
r = s.aceReplaceAssignment(sa, w.assignmentId, P('Nok'), 'Aom ลา');
check('LEAVE', 'Replace the MC on leave', r.ok, r.ok ? '' : r.error.message);
const q7 = cal.queues.find(q => q.team === 'T-ACE' && q.businessDate === '2027-01-07');
const cee7 = q7.assignments.find(a => a.stgeName === 'Cee');
r = s.aceRemoveAssignment(sa, cee7.assignmentId, 'ลากะทันหัน');
check('LEAVE', 'Remove an MC leaves the seat open', r.ok && s.aceGetSchedule(sa, '2027-01-07', '2027-01-07', 'T-ACE', 'ALL').data.queues[0].open === 1);
check('LEAVE', 'Removed row kept with reason', env.db.getSheetByName('ACE_QUEUE_ASSIGNMENTS').data.some(x => x.indexOf('REMOVED') >= 0 && x.indexOf('ลากะทันหัน') >= 0));

// SHEET source: the MC row of each team in the monthly tab
const days = n => Array.from({ length: n }, (_, i) => String(i + 1));
const blank = () => Array(31).fill('');
const mcRow = (team, cells) => { const x = [team, '20:00-23:00', '0', '0', '', '0'].concat(blank()); Object.keys(cells).forEach(k => { x[5 + Number(k)] = cells[k]; }); return x; };
const feb = [['Team', 'SHIFT', '', '', 'Name', ''].concat(blank()), ['', '', '', '', '', ''].concat(days(28)),
  ['T-ACE', '', '', '', 'Kim', '1'].concat(blank()), mcRow('T-ACE', { 1: 'Aom', 2: 'Aom / Nok', 3: 'OFF' }), ['', '', '', '', 'TOTAL', ''].concat(blank()),
  ['T-NEW', '', '', '', 'Zed', '1'].concat(blank()), mcRow('T-NEW', { 1: 'MC_Bee', 2: 'Ghost' }), ['', '', '', '', 'TOTAL', ''].concat(blank())];
env.addBook('KPI').sheets.push(new Sheet('FEBRUARY 2027', feb));
r = s.acePreviewHomeSchedule(sa, { from: '2027-02-01', to: '2027-02-03', team: 'ALL', source: 'SHEET', defaultStart: '10:00', defaultEnd: '12:00' });
check('SHEET', 'Sheet source reads MC per team per day', r.ok && r.data.plans.length === 3, r.ok ? JSON.stringify(r.data.plans.map(p => p.date + p.team + p.people.map(x => x.stgeName))) : r.error.message);
const p2 = r.ok && r.data.plans.find(p => p.date === '2027-02-02' && p.team === 'T-ACE');
check('SHEET', 'Two MCs in one cell share the queue', p2 && p2.people.map(x => x.stgeName).join(',') === 'Aom,Nok' && p2.needed === 2);
check('SHEET', 'Unknown names reported, shift column of the tab used for a team without a room', r.ok && r.data.unmatched.indexOf('Ghost') >= 0 && r.data.plans.find(p => p.team === 'T-NEW').start === '20:00');
check('SHEET', 'Existing room times win over the tab', r.ok && r.data.plans.find(p => p.team === 'T-ACE').start === '18:00');
r = s.acePreviewHomeSchedule(sa, { from: '2027-03-01', to: '2027-03-02', team: 'ALL', source: 'SHEET' });
check('SHEET', 'Missing month tab reported', r.ok && r.data.notes.length === 1 && r.data.plans.length === 0);

// Security
const ad = adminSession(env, 'viewer', 'Viewer');
r = s.aceApplyHomeSchedule(ad, range);
check('SEC', 'Role without sched.edit cannot apply', !r.ok);
r = s.acePreviewHomeSchedule(sa, { from: '2027-01-01', to: '2027-04-30' });
check('SEC', 'Range limited to 62 days', !r.ok && r.error.code === 'BAD_INPUT');
const audit = env.db.getSheetByName('ACE_AUDIT_LOG').data;
check('AUDIT', 'Auto schedule, fill and remove audited', ['SCHEDULE_AUTO_HOME', 'QUEUE_FILL_SEAT', 'QUEUE_REMOVE_PERSON'].every(a => audit.some(x => x[4] === a)));

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (require.main === module) process.exit(fail ? 1 : 0);
