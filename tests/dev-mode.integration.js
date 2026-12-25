/* Integration tests: developer mode, an admin views an employee's pages read-only (real Code.gs on the in-memory Sheets mock).
   Run: node tests/dev-mode.integration.js */
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }
const env = makeEnv({ repo: REPO });
const s = env.ctx;
seed(env);
env.db.getSheetByName('Admin_Users').data.push(['staff', 'x', 'Staff One', 'Admin', '', '']);
const sa = adminSession(env, 'admin', 'Super Admin');
const ad = adminSession(env, 'staff', 'Admin');
const mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');
const MINT = { employeeId: 'EMP0001', stgeName: 'Mint', team: 'T-ACE' };
const roster = env.db.getSheetByName('vj mc all');
const cell = (id, col, v) => { const h = roster.data[0]; roster.data.find(r => r[h.indexOf('EMPLOYEE ID')] === id)[h.indexOf(col)] = v; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lastLog = () => env.db.getSheetByName('System_Logs').data.slice(-1)[0];

// Switch
check('MODE', 'Off by default, and nothing can be viewed', s.getDevMode(sa).on === false && s.getDevMode(sa).people.length === 0 && !s.startViewAs(sa, MINT, '').success);
check('MODE', 'Only a Super Admin can switch it', [ad, mint, null].every(u => !s.setDevMode(u, true, '').success) && s.getDevMode(ad).on === false);
check('MODE', 'Super Admin turns it on, and it is logged', s.setDevMode(sa, true, '').on === true && lastLog().includes('DEV_MODE_ON'));
check('MODE', 'Admin sees the list without passwords; employees and visitors do not', s.getDevMode(ad).people.length > 0 && !s.getDevMode(ad).canManage && !JSON.stringify(s.getDevMode(ad)).includes('12345') && [mint, null].every(u => !s.getDevMode(u).success));

// Start
check('START', 'Employee and visitor refused', [mint, null].every(u => !s.startViewAs(u, MINT, '').success));
const sessionsBefore = Object.keys(env.cache).filter(k => k.startsWith('AUTH_SESSION_')).length;
const v = s.startViewAs(ad, MINT, '1.2.3.4');
check('START', 'Opens the right person (same Stage Name in two teams)', v.success && v.user.employeeId === 'EMP0001' && v.user.team === 'T-ACE');
check('START', 'Same page data as the employee gets at sign-in', (() => { const u = Object.assign({}, s.loginEmployee('Mint', '12345', '', 'T-ACE').user); delete u.sessionToken; delete u.sessionId; return same(u, v.user); })());
check('START', 'No sign-in is created for the employee', !v.user.sessionToken && Object.keys(env.cache).filter(k => k.startsWith('AUTH_SESSION_')).length === sessionsBefore + 1 /* the loginEmployee above */);
s.startViewAs(ad, MINT, '');
check('START', 'Log says who viewed whom', lastLog().includes('VIEW_AS_START') && lastLog().includes('staff') && /Mint \/ T-ACE \(EMP0001\)/.test(lastLog().join('|')));
check('START', 'Unknown person refused', !s.startViewAs(ad, { stgeName: 'Ghost', team: 'X' }, '').success && !s.startViewAs(ad, null, '').success);

// Reads give exactly what the employee sees
const M = '2026-12';
const reads = [['getEmployeeAttendance', ['x', 'Mint', M, null]], ['getMyWorkGrid', [M, null]], ['getMyOvertimeLogs', [M, null]], ['getMyLeaveRequests', ['2026', null]],
  ['getMyAttendanceExceptions', [M, null]], ['getMyTimeCorrections', [null]], ['getLeaveOptions', [null]], ['getHolidays', ['2026', null]], ['getOvertimeTeamOptions', [null]], ['getQrAccess', [null]]];
reads.forEach(([m, args]) => {
  const own = s[m].apply(null, args.slice(0, -1).concat([mint]));
  check('READ', m + ' matches the employee\'s own', same(s.viewAsCall(ad, v.viewId, m, args), own) && !(own && own.success === false));
});
check('READ', 'Another person\'s attendance is not reachable through the view', s.viewAsCall(ad, v.viewId, 'getEmployeeAttendance', ['Bow', 'Bow', M, null]).length === 0);

// Everything else is refused, whatever the page sends
const before = JSON.stringify(env.db.sheets.map(x => x.data)), props = JSON.stringify(env.props);
['submitLeaveRequest', 'submitTimeCorrection', 'saveOvertimeLog', 'createMyLoginQr', 'cancelMyLoginQr', 'openLinkedSystem', 'signOutAccountSession', 'listAccountSessions', 'logoutUser', 'registerSessionDevice',
  'aceWorkSubmitRequest', 'aceWorkCancelRequest', 'aceWorkMarkNotificationsRead', 'aceLineCreateLinkCode', 'aceLineUnlinkMe', 'acePayBootstrap', 'acePayMySlips', 'acePayGetMySlip',
  'setDevMode', 'getDatabase', 'eval', 'constructor', '', null].forEach(m => {
  const r = s.viewAsCall(ad, v.viewId, m, [{}, {}, {}]);
  check('WRITE', 'Refused: ' + m, r.success === false && r.ok === false && r.error.code === 'VIEW_ONLY');
});
check('WRITE', 'Nothing changed in the sheets or settings', before === JSON.stringify(env.db.sheets.map(x => x.data)) && props === JSON.stringify(env.props));
check('WRITE', 'The view id is not a sign-in', !s.getMyLeaveRequests('2026', { sessionToken: v.viewId }).success && !s.getMyLeaveRequests('2026', { sessionToken: 'view-only' }).success);
check('WRITE', 'The admin is still the admin after a view call', s.getDevMode(ad).success && !s.getMyLeaveRequests('2026', ad).success);
check('WRITE', 'Also after a call that throws', (() => { const f = s.getMyWorkGrid; s.getMyWorkGrid = () => { throw new Error('x'); }; try { s.viewAsCall(ad, v.viewId, 'getMyWorkGrid', []); } catch (e) {} s.getMyWorkGrid = f; return !s.getMyLeaveRequests('2026', ad).success; })());

// The view ends with the admin's session or the mode
const ended = (u, id) => s.viewAsCall(u, id, 'getLeaveOptions', [null]).viewAsEnded === true;
check('END', 'Another admin, an employee or a visitor cannot use the view', [sa, mint, null].every(u => ended(u, v.viewId)));
check('END', 'Unknown view refused', ended(ad, 'nope') && ended(ad, null) && ended(ad, '0'.repeat(36)));
s.setDevMode(sa, false, '');
check('END', 'Turning the mode off ends open views', ended(ad, v.viewId));
s.setDevMode(sa, true, '');
s.revokeUserSessions_('Admin', 'staff');
check('END', 'Ending the admin\'s session ends the view', ended(ad, v.viewId));
cell('EMP0002', 'EMPLOYMENT_STATUS', 'Resigned');
check('START', 'Resigned employee refused', !s.startViewAs(sa, { employeeId: 'EMP0002', stgeName: 'Bow', team: 'T-ACE' }, '').success);

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
