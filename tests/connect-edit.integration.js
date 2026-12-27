/* Integration tests: signed schedule commands from ACE Connect, on the real .gs files. Run: node tests/connect-edit.integration.js */
const crypto = require('crypto');
const { makeEnv, adminSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
function check(name, cond, detail) { (cond ? pass++ : fail++); console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (cond || !detail ? '' : '  [' + detail + ']')); }
const J = v => JSON.stringify(v);
const env = makeEnv({ repo: REPO }), s = env.ctx;
seed(env);
const sheet = n => env.db.getSheetByName(n), admins = sheet('Admin_Users').data;
admins.push(['staff', 'x', 'Staff One', 'Admin', '', ''], ['viewer', 'x', 'Viewer', 'Viewer', '', '']);
sheet('vj mc all').data.push(['Full Aom', 'Aom', 'T-ACE', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'EMP0101']);
const today = s.todayKey_(), day = n => s.addDaysToKey_(today, n);
sheet('Holidays').data.push([day(3), 'วันหยุดทีม', 'T-STAR', 'admin', '']);
// Every day is a work day, so the day the tests run on does not matter.
sheet('Shift_Settings').data.slice(1).forEach(r => { r[5] = '1,2,3,4,5,6,7'; });

const secret = 'x'.repeat(40), hex = () => crypto.randomBytes(16).toString('hex');
const command = (action, args, over, key, prefix) => {
  const body = Buffer.from(J(Object.assign({ v: 1, iss: 'connect', aud: 'work', sub: 'A:staff', action, args: args || {}, exp: Date.now() + 120000, jti: hex() }, over))).toString('base64url');
  return body + '.' + crypto.createHmac('sha256', key || secret).update((prefix === undefined ? 'connect.' : prefix) + body).digest('base64url');
};
const post = text => JSON.parse(s.doPost({ parameter: { connect: '1' }, postData: { contents: text } }).text);
const run = (action, args, over) => post(command(action, args, over));
const code = r => r.ok ? 'ok' : r.error.code;

check('No shared code: refused', code(run('board', { from: today })) === 'BAD_COMMAND');
env.props.ACE_SSO_SECRET = secret;
check('Data sending is off: refused', code(run('board', { from: today })) === 'SYNC_OFF');
env.props.ACE_DATA_SYNC = J({ on: true });
check('Schedule page is off: refused', code(run('board', { from: today })) === 'FEATURE_DISABLED');
s.aceSetupSchedule();
const sa = adminSession(env, 'admin', 'Super Admin');
const room = s.aceSaveRoom(sa, { name: 'Room A', team: 'T-ACE', capacity: 1, defaultStart: '20:00', defaultEnd: '23:00' }).data.roomId;

const good = command('board', { from: today });
check('A genuine command works', code(post(good)) === 'ok');
check('... once', code(post(good)) === 'BAD_COMMAND');
const bad = {
  'other secret': command('board', {}, {}, 'y'.repeat(40)), 'signed as a sign-in ticket': command('board', {}, {}, secret, ''), expired: command('board', {}, { exp: Date.now() - 1 }), 'too long': command('board', {}, { exp: Date.now() + 3600000 }),
  'other issuer': command('board', {}, { iss: 'work' }), 'other system': command('board', {}, { aud: 'portal' }), 'an employee': command('board', {}, { sub: 'E:EMP0001' }), 'no id': command('board', {}, { jti: '' }), empty: '', unsigned: good.split('.')[0], 'too big': 'a'.repeat(50000) + '.x'
};
Object.keys(bad).forEach(k => check('Refused: ' + k, code(post(bad[k])) === 'BAD_COMMAND', code(post(bad[k]))));
check('Unknown or inherited action refused', ['drop', 'constructor', 'toString'].every(a => code(run(a)) === 'BAD_COMMAND'));
check('Not an administrator (any more): refused', code(run('board', { from: today }, { sub: 'A:viewer' })) === 'NO_ACCOUNT' && code(run('board', { from: today }, { sub: 'A:gone' })) === 'NO_ACCOUNT');
check('No session is left behind', Object.keys(env.cache).filter(k => k.startsWith('AUTH_SESSION_')).length === 1);
check('The LINE webhook still answers', s.doPost({ parameter: {}, postData: { contents: '{}' } }).text === 'OK');

let b = run('board', { from: today }).data;
check('Board: rooms, MCs, rights', b.to === day(6) && b.rooms[0].start === '20:00' && b.people.map(p => p.name).join() === 'Aom,Nok' && b.can_edit && b.can_publish, J(b));
const aom = b.people[0].id, nok = b.people[1].id;
const save = q => run('save_queue', { queue: Object.assign({ date: day(1), room_id: room, start: '20:00', end: '23:00', needed: 1, people: [{ id: aom, type: 'FIXED' }], note: '' }, q) });
let r = save({ note: 'n' });
check('A new queue is a draft, so nothing for the copy', r.ok && r.updates.length === 0, J(r));
let q = run('board', { from: today }).data.queues[0];
check('It is in the sheet and on the board', q.status === 'DRAFT' && q.team === 'T-ACE' && q.people[0].name === 'Aom' && q.note === 'n' && sheet('ACE_QUEUES').data.length === 2, J(q));
check('The sheet names who did it', sheet('ACE_QUEUES').data[1].indexOf('staff') >= 0);
r = save({ start: '21:00', end: '22:00', people: [] });
check('Full room refused with the reason', code(r) === 'SCHEDULE_CONFLICT' && /ความจุ/.test(r.error.message));
r = run('publish', { from: today });
check('Publish: the copy gets the seven days', r.ok && r.data.published === 1 && r.updates.length === 7 && r.updates[1].date === day(1) && r.updates[1].records[0].person_name === 'Aom' && r.updates[1].records[0].values.start === '20:00', J(r));
check('Old version refused', code(save({ id: q.id, version: q.version })) === 'STALE_VERSION');
q = run('board', { from: today }).data.queues[0];
r = save({ id: q.id, version: q.version, date: day(2), people: [{ id: nok, type: 'FIXED' }] });
check('Moved to another day: both days are sent', r.ok && J(r.updates.map(u => [u.date, u.records.length])) === J([[day(2), 1], [day(1), 0]]), J(r));
q = run('board', { from: today }).data.queues[0];
check('Still published, other person', q.status === 'PUBLISHED' && q.date === day(2) && q.people.map(p => p.name).join() === 'Nok');
check('Cancel needs the current version', code(run('cancel_queue', { id: q.id })) === 'CONFLICT' && code(run('cancel_queue', { id: q.id, version: 1 })) === 'CONFLICT' && code(run('cancel_queue', { id: 'x', version: 1 })) === 'NOT_FOUND');
r = run('cancel_queue', { id: q.id, version: q.version });
check('Cancelled: gone from the board and the copy, kept in the sheet', r.ok && r.updates[0].records.length === 0 && run('board', { from: today }).data.queues.length === 0 && sheet('ACE_QUEUES').data.length === 2);
r = save({ date: day(40) }); run('publish', { from: day(40) });
check('Days the hourly run does not send are left out', run('publish', { from: day(40) }).updates.length === 0 && s.aceConnectQueueDays_(day(12), day(18)).length === 3);

r = run('work_days', { employee_id: 'emp0001', work_days: [5, 1, 1] });
const emp = id => r.updates[0].records.find(p => p.person_id === id).values;
check('Work days of one employee', r.ok && emp('EMP0001').work_days === '1,5' && emp('EMP0002').work_days === '1,2,3,4,5,6,7' && emp('EMP0001').work_time === '18:00-23:59', J(r).slice(0, 400));
check('... in the sheet, and in the log', sheet('Employee_Schedules').data[1].slice(0, 5).join('|') === 'EMP0001|Mint|T-ACE|1,5|Staff One' && sheet('System_Logs').data.some(x => x[4] === 'UPDATE_WORK_DAYS'), J(sheet('Employee_Schedules').data));
r = run('work_days', { employee_id: 'EMP0001', work_days: [] });
check('Empty: back to the team', r.ok && emp('EMP0001').work_days === '1,2,3,4,5,6,7' && sheet('Employee_Schedules').data.length === 1);
check('Bad work days and unknown people refused', [[8], ['1'], null, [1.5]].every(d => code(run('work_days', { employee_id: 'EMP0001', work_days: d })) === 'BAD_INPUT') && code(run('work_days', { employee_id: 'NOPE', work_days: [1] })) === 'NOT_FOUND');
const h = s.aceSyncHolidays_(s.getDatabase(), today, day(6));
check('Holidays: the team and the name', J(h[day(3)]) === J([{ person_id: 'T-STAR', person_name: 'วันหยุดทีม', team: 'T-STAR', values: { holiday: 'วันหยุดทีม' } }]), J(h));
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
