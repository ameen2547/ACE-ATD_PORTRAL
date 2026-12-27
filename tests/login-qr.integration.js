/* Integration tests: QR sign-in and system links (real Code.gs on the in-memory Sheets mock).
   Run: node tests/login-qr.integration.js */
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
const tok = r => r.cards[0].url.split('?qr=')[1];
const roster = env.db.getSheetByName('vj mc all');
const cell = (id, col, v) => { const h = roster.data[0]; roster.data.find(r => r[h.indexOf('EMPLOYEE ID')] === id)[h.indexOf(col)] = v; };

// Password sign-in is unchanged by the shared last step
let r = s.loginEmployee('Mint', '12345', '', 'T-STAR');
check('PW', 'Password sign-in still picks the right team', r.success && r.user.employeeId === 'EMP0004');
check('PW', 'Wrong password refused', !s.loginEmployee('Mint', '00000', '', 'T-ACE').success);

// Employee QR
r = s.createMyLoginQr(mint, '');
check('EMP', 'Employee creates a QR to the web app', r.success && /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec\?qr=p[0-9a-f]{32}$/.test(r.cards[0].url));
const t1 = tok(r);
check('EMP', 'Code is not stored in any sheet or log', !JSON.stringify(env.db.sheets.map(x => x.data)).includes(t1));
let l = s.loginWithQr(t1, '');
check('EMP', 'QR signs in as the same person (same Stage Name in two teams)', l.success && l.user.employeeId === 'EMP0001' && l.user.team === 'T-ACE');
check('EMP', 'Session from QR is valid', s.resumeAuthSession(l.user).success);
check('EMP', 'Employee card gets the start date at sign-in and after an app update', l.user.startDate === '2026-01-01' && s.resumeAuthSession(l.user).startDate === '2026-01-01');
{
  const idx = { workStart: 0 };
  check('EMP', 'Start date: date cell read, time-only, text and empty cells give none', s.employeeStartDate_([new Date('2025-03-09T17:00:00Z')], idx) === '2025-03-10' && [new Date('1899-12-30T07:30:00Z'), '14:30:00', '', null].every(v => s.employeeStartDate_([v], idx) === '') && s.employeeStartDate_([''], { workStart: -1 }) === '');
}
check('EMP', 'QR works again', s.loginWithQr(t1, '').success);
check('EMP', 'Page shows own QR and no staff list', s.getQrAccess(mint).mine && !s.getQrAccess(mint).people && !s.getQrAccess(mint).canManage);
const t2 = tok(s.createMyLoginQr(mint, ''));
check('EMP', 'New QR replaces the old one', !s.loginWithQr(t1, '').success && s.loginWithQr(t2, '').success);
cell('EMP0001', 'STATUS', 'Locked');
check('EMP', 'Locked account refused', s.loginWithQr(t2, '').code === 'LOCKED');
cell('EMP0001', 'STATUS', 'Active'); cell('EMP0001', 'EMPLOYMENT_STATUS', 'Resigned');
check('EMP', 'Resigned account refused', s.loginWithQr(t2, '').code === 'RESIGNED');
cell('EMP0001', 'EMPLOYMENT_STATUS', 'Active');
s.revokeUserSessions_('Employee', 'Mint');
check('EMP', 'Password reset / lock cancels the QR', !s.loginWithQr(t2, '').success);
check('EMP', 'Password reset also ends the open session', !s.getQrAccess(mint).success);
Object.keys(env.cache).filter(k => k.startsWith('AUTH_REVOKED_')).forEach(k => delete env.cache[k]); // later sign-in
Object.assign(mint, employeeSession(env, 'Mint', 'T-ACE', 'EMP0001'));
const t3 = tok(s.createMyLoginQr(mint, ''));
check('EMP', 'Employee can cancel', s.cancelMyLoginQr(mint, '').success && !s.loginWithQr(t3, '').success && !s.getQrAccess(mint).mine);

// Bad codes and register poster
['', null, 'register', 'p123', 'p' + '0'.repeat(32), 'a' + '0'.repeat(32), { x: 1 }].forEach(c => check('BAD', 'Refused: ' + JSON.stringify(c), !s.loginWithQr(c, '').success));

// Admin QR: one use, 3 minutes
r = s.createMyLoginQr(ad, '');
const a1 = tok(r);
check('ADM', 'Admin QR is one-time', r.once === true && a1[0] === 'a');
l = s.loginWithQr(a1, '');
check('ADM', 'Signs in with the current role', l.success && l.user.userType === 'Admin' && l.user.role === 'Admin' && l.user.username === 'staff');
check('ADM', 'Second use refused', !s.loginWithQr(a1, '').success);
const a2 = tok(s.createMyLoginQr(ad, ''));
const key = Object.keys(env.cache).find(k => k.startsWith('LOGIN_QR_ADMIN_'));
env.cache[key] = JSON.stringify({ username: 'staff', issuedAt: Date.now() - 181000 });
check('ADM', 'Expired refused', !s.loginWithQr(a2, '').success);
const a3 = tok(s.createMyLoginQr(ad, ''));
s.revokeUserSessions_('Admin', 'staff');
check('ADM', 'Password reset cancels it', !s.loginWithQr(a3, '').success);

// Super Admin cards
const ad2 = adminSession(env, 'staff2', 'Admin');
check('RBAC', 'Admin and employee cannot issue cards or set links', [ad2, mint, null].every(u => !s.manageLoginQrs(u, 'ISSUE', [{ employeeId: 'EMP0002' }], '').success && !s.saveSystemLinks(u, {}, '').success));
r = s.manageLoginQrs(sa, 'ISSUE', [{ employeeId: 'EMP0002', stgeName: 'Bow', team: 'T-ACE' }, { employeeId: 'EMP0005', stgeName: 'Ice', team: 'T-STAR' }, { employeeId: 'NOPE', stgeName: 'Ghost', team: 'X' }], '');
check('CARD', 'Cards only for people in the roster', r.success && r.cards.map(c => c.stgeName).join() === 'Bow,Ice');
const ice = r.cards[1].url.split('?qr=')[1], bow = r.cards[0].url.split('?qr=')[1];
check('CARD', 'Each card opens its own account', s.loginWithQr(ice, '').user.employeeId === 'EMP0005' && s.loginWithQr(bow, '').user.employeeId === 'EMP0002');
const people = s.getQrAccess(sa).people;
check('CARD', 'List shows who has a QR', people.filter(p => p.hasQr).map(p => p.stgeName).join() === 'Bow,Ice' && !JSON.stringify(people).includes('12345'));
check('CARD', 'Revoke one, keep the other', s.manageLoginQrs(sa, 'REVOKE', [{ employeeId: 'EMP0005', stgeName: 'Ice', team: 'T-STAR' }], '').success && !s.loginWithQr(ice, '').success && s.loginWithQr(bow, '').success);
check('CARD', 'More than 100 refused', !s.manageLoginQrs(sa, 'ISSUE', Array(101).fill({ employeeId: 'EMP0002' }), '').success);

// System links
check('LINK', 'Unsafe links refused', ['http://x.com', 'javascript:alert(1)', 'https://x.com/"onclick=', 'https://localhost'].every(u => !s.saveSystemLinks(sa, { portal: u }, '').success));
r = s.saveSystemLinks(sa, { portal: 'https://portal.example.com/a?b=1', live: '' }, '');
check('LINK', 'Links saved and shown to employees', r.success && s.getQrAccess(mint).links.map(x => x.url).join('|') === 'https://portal.example.com/a?b=1|||||');
check('LINK', 'Signed-out visitor gets nothing', !s.getQrAccess(null).success);

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
