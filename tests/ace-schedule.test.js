/* Pure tests for AceSchedule.gs (QA19, QA20, QA22-QA24). Run: node tests/ace-schedule.test.js */
const S = require('../AceSchedule.gs');
let pass = 0, fail = 0;
function check(id, name, cond, detail) { (cond ? pass++ : fail++); console.log((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }

const a = S.aceSchedQueueTimes_('2026-12-01', '20:00', '02:00', false);
check('QA20', 'Overnight end goes to next day', a.startAt === '2026-12-01 20:00' && a.endAt === '2026-12-02 02:00');
const n = S.aceSchedQueueTimes_('2026-12-01', '01:00', '03:00', true);
check('QA20', 'Start after midnight keeps business date', n.startAt === '2026-12-02 01:00' && n.endAt === '2026-12-02 03:00');
check('QA19', 'Overlap detected across midnight', S.aceSchedOverlaps_(a.startAt, a.endAt, n.startAt, n.endAt, 0));
const c = S.aceSchedQueueTimes_('2026-12-02', '02:00', '04:00', false);
check('QA20', 'Back to back is not overlap', !S.aceSchedOverlaps_(a.startAt, a.endAt, c.startAt, c.endAt, 0));
check('QA20', 'Back to back blocked by 30 min break rule', S.aceSchedOverlaps_(a.startAt, a.endAt, c.startAt, c.endAt, 30));
check('QA19', 'Duration overnight 6h', S.aceSchedDuration_(a.startAt, a.endAt) === 360);

const room = { roomId: 'R1', name: 'Room 1', capacity: 1, status: 'ACTIVE' };
const queues = [{ queueId: 'Q1', roomId: 'R1', startAt: '2026-12-01 20:00', endAt: '2026-12-02 00:00', status: 'PUBLISHED' }];
const asg = [{ assignmentId: 'A1', queueId: 'Q1', personId: 'P1', startAt: '2026-12-01 20:00', endAt: '2026-12-02 00:00', roomName: 'Room 1' }];
let r = S.aceSchedConflicts_({ queueId: 'Q2', roomId: 'R1', startAt: '2026-12-01 22:00', endAt: '2026-12-02 01:00', personId: 'P2' }, { assignments: asg, queues, room });
check('QA19', 'Room over capacity rejected', r.some(x => x.code === 'ROOM_FULL' && x.severity === 'ERROR'));
r = S.aceSchedConflicts_({ queueId: 'Q2', roomId: 'R2', startAt: '2026-12-01 22:00', endAt: '2026-12-02 01:00', personId: 'P1' }, { assignments: asg, queues, room: { roomId: 'R2', name: 'Room 2', capacity: 1 } });
check('QA19', 'Person overlap in another room rejected', r.some(x => x.code === 'PERSON_OVERLAP'));
r = S.aceSchedConflicts_({ queueId: 'Q2', roomId: 'R2', startAt: '2026-12-02 00:00', endAt: '2026-12-02 02:00', personId: 'P1' }, { assignments: asg, queues, room: { roomId: 'R2', name: 'Room 2', capacity: 1 } });
check('QA20', 'Person back to back accepted', !S.aceSchedHasError_(r));
r = S.aceSchedConflicts_({ queueId: 'Q2', roomId: 'R2', startAt: '2026-12-02 00:00', endAt: '2026-12-02 02:00', personId: 'P1' }, { assignments: asg, queues, room: { roomId: 'R2', name: 'Room 2', capacity: 1 }, availability: { state: 'LEAVE', reason: 'ลาป่วย' } });
check('QA19', 'Leave rejected', r.some(x => x.code === 'ON_LEAVE'));
r = S.aceSchedConflicts_({ queueId: 'Q2', roomId: 'R2', startAt: '2026-12-02 00:00', endAt: '2026-12-02 02:00' }, { queues, room: { roomId: 'R2', name: 'Room 2', capacity: 1 }, locked: true });
check('QA26', 'Locked period rejected', r.some(x => x.code === 'PERIOD_LOCKED'));
r = S.aceSchedConflicts_({ queueId: 'Q2', roomId: 'R2', startAt: '2026-12-02 00:00', endAt: '2026-12-02 02:00', personId: 'P3' }, { assignments: asg, queues, room: { roomId: 'R2', name: 'Room 2', capacity: 1 }, availability: { state: 'DAY_OFF' } });
check('QA19', 'Day off is a warning only', r.length === 1 && r[0].severity === 'WARN');

const people = [
  { personId: 'P1', stgeName: 'Aom', teams: ['T1'], availability: {} },
  { personId: 'P2', stgeName: 'Bee', teams: ['T1'], availability: { '2026-12-01': { state: 'LEAVE' } } },
  { personId: 'P3', stgeName: 'Cee', teams: ['T2'], availability: {} }
];
const slots = [
  { queueId: 'S1', businessDate: '2026-12-01', startAt: '2026-12-01 10:00', endAt: '2026-12-01 14:00', roomId: 'R1', roomName: 'Room 1', team: 'T1', missing: 1 },
  { queueId: 'S2', businessDate: '2026-12-01', startAt: '2026-12-01 12:00', endAt: '2026-12-01 16:00', roomId: 'R2', roomName: 'Room 2', team: 'T1', missing: 1 },
  { queueId: 'S3', businessDate: '2026-12-01', startAt: '2026-12-01 13:00', endAt: '2026-12-01 15:00', roomId: 'R3', roomName: 'Room 3', team: 'T1', missing: 1 }
];
let sg = S.aceSchedSuggest_(slots, people, [], {}, { allowCrossTeam: true, breakMin: 0 });
check('QA23', 'Suggestion never double books and skips leave', sg.assignments.length === 2 && sg.assignments[0].personId === 'P1' && sg.assignments[1].personId === 'P3' && !sg.assignments.some(x => x.personId === 'P2'));
check('QA23', 'Third slot unassigned with reasons', sg.unassigned.length === 1 && sg.unassigned[0].queueId === 'S3' && sg.unassigned[0].reasons.length > 0, JSON.stringify(sg.unassigned[0] && sg.unassigned[0].reasons));
check('QA23', 'Each pick explains why', sg.assignments.every(x => x.reasons.length >= 3));
sg = S.aceSchedSuggest_(slots.slice(0, 2), people, [], {}, { allowCrossTeam: false });
check('QA23', 'No cross team when not allowed', sg.assignments.length === 1 && sg.unassigned.length === 1);
sg = S.aceSchedSuggest_([slots[0]], [people[0], { personId: 'P4', stgeName: 'Dee', teams: ['T1'], availability: {} }], [{ personId: 'P1', queueId: 'X', businessDate: '2026-12-01', startAt: '2026-12-01 06:00', endAt: '2026-12-01 09:00' }], {}, {});
check('QA23', 'Lower workload preferred', sg.assignments[0].personId === 'P4');

check('QA24', 'Missing scan needs reason', S.aceSchedConfirmState_({ businessDate: '2026-12-01', scanState: 'MISSING', kpiState: 'OK' }, { today: '2026-12-20', requireScan: true }) === 'NEEDS_REASON');
check('QA24', 'Complete row ready', S.aceSchedConfirmState_({ businessDate: '2026-12-01', scanState: 'OK', kpiState: 'MISSING' }, { today: '2026-12-20', requireScan: true, requireKpi: false }) === 'READY');
check('QA24', 'Future row not confirmable', S.aceSchedConfirmState_({ businessDate: '2026-12-30', scanState: 'OK' }, { today: '2026-12-20', requireScan: true }) === 'FUTURE');

/* Auto queues by home team */
const setup = { t1: { team: 'T1', roomId: 'R1', roomName: 'Room 1', start: '20:00', end: '02:00' }, t2: { team: 'T2', roomId: '', roomName: 'T2', start: '21:00', end: '23:00' }, t3: { team: 'T3', skipReason: 'no times' } };
const ents = [
  { date: '2026-12-02', team: 'T1', personId: 'A', stgeName: 'A', state: 'AVAILABLE' },
  { date: '2026-12-02', team: 'T2', personId: 'A', stgeName: 'A', state: 'AVAILABLE' },
  { date: '2026-12-02', team: 'T2', personId: 'B', stgeName: 'B', state: 'LEAVE', reason: 'ลาป่วย' },
  { date: '2026-12-01', team: 'T1', personId: 'C', stgeName: 'C', state: 'HALF_LEAVE' },
  { date: '2026-12-03', team: 'T1', personId: 'A', stgeName: 'A', state: 'AVAILABLE' },
  { date: '2026-12-03', team: 'T3', personId: 'D', stgeName: 'D', state: 'AVAILABLE' }
];
const plan = S.aceSchedPlanHome_(ents, setup, [{ businessDate: '2026-12-03', team: 'T1', status: 'DRAFT' }], [], { breakMin: 0 });
const pk = (d, t) => plan.plans.find(p => p.date === d && p.team === t);
check('HOME', 'Plans sorted by date and overnight end kept', plan.plans[0].date === '2026-12-01' && pk('2026-12-02', 'T1').endAt === '2026-12-03 02:00');
check('HOME', 'Main team first, overlapping second team dropped', pk('2026-12-02', 'T1').people[0].personId === 'A' && pk('2026-12-02', 'T2').people.length === 0 && plan.dropped.length === 1);
check('HOME', 'Leave keeps open seat', pk('2026-12-02', 'T2').leave[0].personId === 'B' && pk('2026-12-02', 'T2').needed === 1 && pk('2026-12-02', 'T2').newRoom);
check('HOME', 'Half-day leave still assigned and flagged', pk('2026-12-01', 'T1').people[0].half === true);
check('HOME', 'Existing queue day skipped', pk('2026-12-03', 'T1').action === 'SKIP');
check('HOME', 'Team without times skipped with reason', pk('2026-12-03', 'T3').action === 'SKIP' && pk('2026-12-03', 'T3').reason === 'no times');
const locked = S.aceSchedPlanHome_(ents.slice(0, 1), setup, [], [], { isLocked: () => true });
check('HOME', 'Locked period skipped', locked.plans[0].action === 'SKIP');
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
