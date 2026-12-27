/* Integration tests: employees and attendance per person to ACE Connect, on the real .gs files with a fake API that applies the same
   limits as PUT /systems/records and /systems/metrics. Run: node tests/data-sync.integration.js */
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const fs = require('fs'); const path = require('path');
const REPO = process.argv[2] || path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function check(name, cond, detail) { (cond ? pass++ : fail++); console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (cond || !detail ? '' : '  [' + detail + ']')); }
const J = v => JSON.stringify(v);
const env = makeEnv({ repo: REPO }), s = env.ctx;
seed(env);
env.db.getSheetByName('Admin_Users').data.push(['staff', 'x', 'Staff One', 'Admin', '', '']);
const sa = adminSession(env, 'admin', 'Super Admin'), staff = adminSession(env, 'staff', 'Admin'), mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');

let triggers = [], made = 0;
s.ScriptApp = {
  getProjectTriggers: () => triggers.slice(), deleteTrigger: t => { triggers = triggers.filter(x => x !== t); },
  newTrigger: h => ({ timeBased: () => ({ everyHours: n => ({ create() { triggers.push({ hours: n, getHandlerFunction: () => h, getUniqueId: () => 'T' + (++made, h) }); } }) }) })
};
const store = {}; let list = null, calls = [], answer = null, metrics = null;
const KEY = /^[a-z][a-z0-9_]{0,39}$/;
s.UrlFetchApp = { fetch(url, o) {
  const b = JSON.parse(o.payload), p = url.replace('https://go.acecn.workers.dev/api/v1', '');
  calls.push({ p, b, o });
  const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => J(body) });
  const refused = answer && answer(p, b);
  if (refused) return reply(refused[0], { success: false, error: { code: refused[1] } });
  let ok = o.method === 'put' && o.headers.Authorization === 'Bearer ' + env.props.ACE_CONNECT_API_KEY;
  if (p === '/systems/records') {
    const keys = b.columns.map(c => c.key);
    const current = b.period === 'current';
    ok = ok && J(Object.keys(b).sort()) === J(['columns', 'dataset', current ? null : 'date', 'label', 'period', 'records'].filter(Boolean)) && keys.every(k => KEY.test(k)) && (current || /^\d{4}-\d\d-\d\d$/.test(b.date)) && b.records.length <= 1000 &&
      new Set(b.records.map(r => r.person_id)).size === b.records.length &&
      b.records.every(r => r.person_id && r.person_id.length <= 120 && r.person_name && Object.keys(r.values).every(k => keys.includes(k)) && Object.values(r.values).every(v => v === null || typeof v === 'number' || (typeof v === 'string' && v.length <= 200)));
    if (ok && current) list = b.records; else if (ok) store[b.date] = b.records;
  } else if (p === '/systems/metrics') { ok = ok && b.metrics.every(m => KEY.test(m.key) && typeof m.value === 'number'); metrics = b.metrics; } else ok = false;
  return ok ? reply(200, { success: true, data: {} }) : reply(422, { success: false, error: { code: 'VALIDATION_ERROR' } });
} };

const today = s.todayKey_(), day = n => s.addDaysToKey_(today, n), sheet = env.db.getSheetByName('Attendance_Logs');
const row = (name, date, tin, tout, hours, status, team) => ['L', name, date, tin, tout, hours, status, '203.0.113.9', 'admin', '', team];
sheet.data = [sheet.data[0],
  row('Mint', today, '10:05:00', '-', '0', 'สาย', 'T-ACE'), row('Fah', today, '09:00:00', '18:00:00', '8.5', 'ปกติ', ''),
  row('Mint', day(-1), '09:00:00', '18:00:00', '9', 'ปกติ', 'T-ACE'), row('Mint', day(-1), '11:11:11', '-', '0', 'สาย', 'T-ACE'), row('Mint', day(-1), '08:00:00', '17:00:00', '9', 'ปกติ', 'T-B'),
  row('Mint', day(-30), '09:00:00', '18:00:00', '9', 'ปกติ', 'T-ACE'), row('Mint', day(-31), '09:00:00', '18:00:00', '9', 'ปกติ', 'T-ACE')];
// Every server call of the real app starts with an empty memo.
const edit = fn => { fn(sheet.data); require('vm').runInContext('ATTENDANCE_ROWS_MEMO_ = null;', s); calls = []; };
const run = () => { calls = []; return s.runDataSyncNow(sa, ''); };
edit(() => {});
let r;

check('Only a Super Admin can turn it on or send', [staff, mint, null].every(u => !s.setDataSync(u, true, '').success && !s.runDataSyncNow(u, '').success) && calls.length === 0);
check('Needs an API key first', !s.setDataSync(sa, true, '').success && calls.length === 0);
env.props.ACE_CONNECT_API_KEY = 'ace_test_0123456789abcdef';
check('Off: nothing is sent', !s.runDataSyncNow(sa, '').success && calls.length === 0 && s.aceSyncStatus_().on === false);
answer = () => [403, 'FORBIDDEN'];
r = s.setDataSync(sa, true, '');
check('Key without a system: says what to do, stays off, one request', !r.success && /ระบบ ACE/.test(r.message) && triggers.length === 0 && !s.aceSyncStatus_().on && calls.length === 1, J(r));
answer = () => [404, 'NOT_FOUND'];
check('Older ACE Connect is explained', /อัปเดต ACE Connect/.test(s.setDataSync(sa, true, '').message));
answer = null; calls = [];
r = s.setDataSync(sa, true, '');
check('Turned on, with one hourly trigger', r.success && triggers.length === 1 && triggers[0].hours === 1 && s.aceSyncStatus_().on, J(r));
check('31 days, not older', J(Object.keys(store).sort()) === J([day(-30), day(-1), today]), J(Object.keys(store)));
const t = store[today];
check('Employee list: who, and only the fields it needs', list.length === 7 && J(list[0]) === J({ person_id: 'EMP0001', person_name: 'Full Mint', team: 'T-ACE', values: { stage_name: 'Mint', role: 'VJ', work_start: '2026-01-01', shift: null } }), J(list && list[0]));
check('No password in it', !/12345/.test(J(list)));
check('Values of one person', J(t.find(x => x.person_name === 'Mint')) === J({ person_id: 't-ace|mint', person_name: 'Mint', team: 'T-ACE', values: { time_in: '10:05:00', time_out: null, work_hours: 0, status: 'สาย' } }), J(t));
check('Missing team comes from the roster', t.find(x => x.person_name === 'Fah').team === 'T-ACE', J(t));
check('Same name in two teams stays two people, a repeated row does not', store[day(-1)].length === 2 && store[day(-1)][0].values.time_in === '09:00:00');
check('No IP address or importer leaves the system', !/203\.0\.113|admin/.test(calls.map(c => c.o.payload).join()));
check('Totals of today', J(metrics.map(m => [m.key, m.value])) === J([['employees', 7], ['present_today', 2], ['late_today', 1]]));
r = run();
check('Nothing changed: only the totals are sent', r.success && calls.length === 1 && calls[0].p === '/systems/metrics', J(calls.map(c => c.p)));
edit(d => { d.push(row('New', day(-5), '09:00:00', '18:00:00', '9', 'ปกติ', 'T-ACE')); });
run();
check('A late import sends only that day', calls.filter(c => c.b.date).map(c => c.b.date).join() === day(-5));
edit(d => { d.splice(d.findIndex(x => x[1] === 'New'), 1); });
run();
check('A day that lost everybody is emptied', store[day(-5)].length === 0 && calls.length === 2);
run();
check('... once', calls.length === 1);
edit(d => { d[1][4] = '19:00:00'; d[3][4] = '19:00:00'; });
answer = (p, b) => b.date === day(-1) ? [503, 'QUOTA_PROTECTED'] : null;
r = run();
check('Refused half way: reported and stopped', !r.success && /โควตา/.test(r.message) && !s.aceSyncStatus_().ok && calls.filter(c => c.b.date === day(-1)).length === 2 && !calls.some(c => c.p === '/systems/metrics'), J(r));
answer = null; r = run();
check('The next run sends only what was missing', r.success && calls.filter(c => c.b.date).map(c => c.b.date).join() === day(-1) && store[day(-1)][0].values.time_out === '19:00:00');
env.props.ACE_CONNECT_API_KEY = 'ace_other_0123456789abcdef';
run();
check('Another key gets all days again', calls.filter(c => c.b.date).length === 3, String(calls.length));
calls = [];
s.aceDataSyncTrigger(); s.aceDataSyncTrigger({ triggerUid: 'x' });
check('The timer function does nothing when a page calls it', calls.length === 0);
s.aceDataSyncTrigger({ triggerUid: 'TaceDataSyncTrigger' });
check('The timer sends', calls.length === 1);
s.setDataSync(sa, true, '');
check('Turning it on twice keeps one trigger', triggers.length === 1);
check('Page data: Super Admin sees the state, Admin does not, nobody sees the key', s.getShortLinks(sa).sync.on === true && s.getShortLinks(staff).sync === null && !/ace_other/.test(J(s.getShortLinks(sa))));
r = s.setDataSync(sa, false, ''); calls = [];
s.aceDataSyncTrigger({ triggerUid: 'TaceDataSyncTrigger' });
check('Off again: trigger gone, nothing sent', r.success && triggers.length === 0 && calls.length === 0);
edit(d => { for (let i = 0; i < 1001; i++) d.push(row('P' + i, today, '09:00:00', '18:00:00', '9', 'ปกติ', 'T')); });
check('More people than ACE Connect takes: refused here with the date', new RegExp(today).test(s.setDataSync(sa, true, '').message) && calls.every(c => c.b.date !== today));

const roster = env.db.getSheetByName('vj mc all').data;
edit(d => { d.splice(d.length - 1001, 1001); });
env.props.ACE_CONNECT_API_KEY = 'ace_test_0123456789abcdef';
s.setDataSync(sa, true, '');
roster[1][10] = 'Resigned'; roster[2][3] = 'Team lead'; r = run();
check('A change in the roster sends the list alone, without who resigned', r.success && calls.length === 2 && calls[0].b.dataset === 'employees' && list.length === 6 && !list.some(x => x.person_id === 'EMP0001') && list[0].values.role === 'Team lead', J(r));
const kept = roster.splice(1); r = run();
check('An empty roster sends nothing and is reported', !r.success && calls.length === 0 && list.length === 6, J(r));
roster.push(...kept); answer = (p, b) => b.period === 'current' ? [422, 'VALIDATION_ERROR'] : null; roster[2][3] = 'VJ'; r = run();
check('ACE Connect that does not know the list yet is explained', !r.success && /อัปเดต/.test(r.message) && calls.length === 1, J(r));
answer = null; r = run();
check('... and it is sent later', r.success && list[0].values.role === 'VJ');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
