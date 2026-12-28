/* Integration tests: HR accounts, the HR page and the separate HR website, on the real .gs files.
   Run: node tests/hr-app.integration.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function check(name, cond, detail) { (cond ? pass++ : fail++); console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (cond || detail === undefined ? '' : '  [' + detail + ']')); }
const J = v => JSON.stringify(v);
const env = makeEnv({ repo: REPO }), s = env.ctx;
seed(env);
const admins = env.db.getSheetByName('Admin_Users').data;
const sa = adminSession(env, 'admin', 'Super Admin'), ad = adminSession(env, 'staff', 'Admin');
const hr = adminSession(env, 'hana', 'HR'), rc = adminSession(env, 'rec', 'Recruiter'), other = adminSession(env, 'viewer', 'Viewer');
const emp = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');
const M = s.todayKey_().slice(0, 7);
const refused = r => r === null || r === undefined || (Array.isArray(r) ? r.length === 0 : r.success === false || r.ok === false);
const call = (fn, args) => { try { return s[fn].apply(null, args); } catch (e) { return { success: false, thrown: String(e) }; } };

/* ---- Accounts ---- */
const make = (username, role) => s.manageAdminUsers('CREATE', { username, password: '12345', name: username, role }, sa, '');
check('Super Admin makes HR and recruitment-only accounts', make('hana', 'HR').success && make('rec', 'Recruiter').success && make('staff', 'Admin').success);
check('... stored under their own role', admins.find(r => r[0] === 'hana')[3] === 'HR' && admins.find(r => r[0] === 'rec')[3] === 'Recruiter');
check('Super Admin or an unknown role cannot be made here', !make('boss2', 'Super Admin').success && !make('odd', 'Viewer').success && !admins.some(r => r[0] === 'boss2' || r[0] === 'odd'));
check('Only a Super Admin makes accounts', [ad, hr, rc, emp, null].every(u => !s.manageAdminUsers('CREATE', { username: 'zed', password: '12345', name: 'z', role: 'HR' }, u, '').success));
const login = s.loginAdmin('hana', '12345', '');
check('An HR account signs in', login.success && login.user.role === 'HR' && login.user.userType === 'Admin');
const update = (username, role) => s.manageAdminUsers('UPDATE', { username, name: username, role }, sa, '');
check('A role can be changed, and open sessions end with it', !!s.getAuthenticatedSession_(login.user) && update('hana', 'Recruiter').success && admins.find(r => r[0] === 'hana')[3] === 'Recruiter' && !s.getAuthenticatedSession_(login.user));
check('Saving without a role keeps it', s.manageAdminUsers('UPDATE', { username: 'hana', name: 'Hana' }, sa, '').success && admins.find(r => r[0] === 'hana')[3] === 'Recruiter');
check('Super Admin is neither given nor taken away', !update('hana', 'Super Admin').success && !update('admin', 'HR').success && admins.find(r => r[0] === 'admin')[3] === 'Super Admin');
update('hana', 'HR');
// The revocation marker also covers the test session above.
Object.keys(env.cache).filter(k => k.startsWith('AUTH_REVOKED_')).forEach(k => delete env.cache[k]);

/* ---- What HR may read and do ---- */
const hrReads = { getEmployeeHub: u => [u], getAllMembersWithTeams: u => [u, true], getEmployeeRecord: u => [u, 'EMP0001', 'Mint', 'T-ACE'], getMemberProfileDetails: u => ['Mint', u, 'T-ACE', 'EMP0001'],
  getShiftSettings: u => [u], getPositionsList: u => [u], getTeamsList: u => [u], getEmployeeList: u => [u], getEmployeeNameCandidates: u => [u], getHolidays: u => [M.slice(0, 4), u], getTeamHolidays: u => [M.slice(0, 4), u],
  getLeaveOptions: u => [u], getLeaveRequests: u => [{}, u], getTimeCorrections: u => [{}, u], getAttendanceExceptions: u => [M, 'ALL', u], getWorkdayCalc: u => [M, 'ALL', u], getAdminTodo: u => [u] };
Object.keys(hrReads).forEach(fn => {
  const as = u => call(fn, hrReads[fn](u));
  check(fn + ': HR gets what an Admin gets', !refused(as(hr)) && J(as(hr)) === J(as(ad)), J(as(hr)).slice(0, 160));
  check(fn + ': refused for recruitment-only and unknown roles', refused(as(rc)) && refused(as(other)), J(as(rc)).slice(0, 120));
});
const leave = s.submitLeaveRequest({ stgeName: 'Mint', team: 'T-ACE', employeeId: 'EMP0001', type: 'SICK', startDate: s.addDaysToKey_(s.todayKey_(), 2), endDate: s.addDaysToKey_(s.todayKey_(), 2), reason: 'x' }, emp, '');
const leaveId = s.getLeaveRequests({ status: 'Pending' }, hr).leaves[0];
check('HR approves leave; recruitment-only cannot', !!leaveId && !s.reviewLeaveRequest(leaveId.leaveId, 'Approved', '', rc, '').success && s.reviewLeaveRequest(leaveId.leaveId, 'Approved', '', hr, '').success, J(leave));

/* ---- Employees: no pay data, no login codes of people already here ---- */
s.saveEmployeeProfile(sa, 'EMP0001', { payRate: '30000', bankAccount: '1112223334' }, '');
s.saveEmployeeProfile(hr, 'EMP0001', { payRate: '1', phone: '0812345678' }, '');
const saved = s.readEmployeeProfiles_(env.db).EMP0001;
check('Pay and bank fields are not writable', saved.phone === '0812345678' && String(saved.payRate) === '30000', J(saved));
const record = s.getEmployeeRecord(hr, 'EMP0001', 'Mint', 'T-ACE');
check('... nor readable', J(s.getEmployeeRecord(sa, 'EMP0001', 'Mint', 'T-ACE')).includes('1112223334') && record.success && record.canSeePay === false && !/30000|1112223334/.test(J(record)));
const edit = (u, extra) => s.addNewMemberToTeam(Object.assign({ stgeName: 'Mint', team: 'T-ACE', originalEmployeeId: 'EMP0001', originalTeam: 'T-ACE', idTikTok: 'mint1' }, extra), u, '');
const passOf = name => { const d = env.db.getSheetByName('vj mc all').data, h = d[0]; return String(d.find(r => r[h.indexOf('STGE NAME')] === name)[h.indexOf('PASSWORD')]); };
const before = passOf('Mint');
check('HR cannot set the login code of an existing employee', !edit(hr, { password: '99999' }).success && passOf('Mint') === before);
const added = s.addNewMemberToTeam({ stgeName: 'Newbie', fullName: 'New Bie', team: 'T-ACE', role: 'VJ' }, hr, '');
check('HR adds a new employee and gets their first code', added.success && /^\d{5}$/.test(added.password) && passOf('Newbie') === added.password, J(added));

/* ---- Closed to both roles ---- */
const closed = { manageAdminUsers: u => ['GET_ALL', null, u, ''], getSystemLogs: u => [u], getAdminAuditSearch: u => [{}, u], revealAdminPassword: u => ['admin', '12345', u, ''], setUserPassword: u => ['Employee', 'Mint', '99999', u, ''],
  getPayrollProfileMap: u => [u], getRevenueMonth: u => [M, u], getRevenueHistory: u => [false, u], getRevenueCompare: u => [M, M, u], getHistoricalAnalyticsData: u => ['2026', 'ALL', u], getComprehensiveSummaries: u => [{}, u],
  getAllAttendanceLogs: u => [{}, u], saveShiftSettings: u => [[], u, ''], savePositionsList: u => [['x'], u, ''], deleteMember: u => ['Mint', u, '', 'T-ACE'], deleteOvertimeLog: u => ['OT-AAAA', u, ''], setRosterMode: u => [u, 'portal', ''],
  saveAttendanceLogs: u => [[], u, ''], saveSystemLinks: u => [u, {}, ''], createSsoSecret: u => [u, ''], manageLoginQrs: u => [u, 'REVOKE', [], ''], getDevMode: u => [u], startViewAs: u => [u, { stgeName: 'Mint' }, ''], getSystemStatus: u => [u],
  getShortLinks: u => [u], saveShortLinkKey: u => [u, 'x', ''], setDataSync: u => [u, true, ''], getHrSiteInfo: u => [u], createHrSiteKey: u => [u, ''], removeHrSiteKey: u => [u, ''], saveAutomationSettings: u => [{}, u, ''], runBackupNow: u => [u, ''],
  aceGetBootstrap: u => [u], acePayBootstrap: u => [u], aceWorkBootstrap: u => [u], aceSchedBootstrap: u => [u], aceLineAdminSummary: u => [u], aceOpsSaveSettings: u => [u, {}], aceOpsSetFlag: u => [u, true] };
s.aceSetupHub(); s.aceSetupSchedule(); s.aceSetupWork(); s.aceSetupPay(); s.aceSetupLine(); s.aceSetupOps(['somebody']);
Object.keys(closed).forEach(fn => {
  check(fn + ': exists and is refused for HR and recruitment-only', typeof s[fn] === 'function' && [hr, rc].every(u => { const r = call(fn, closed[fn](u)); return refused(r) && !r.thrown; }), J(call(fn, closed[fn](hr))).slice(0, 160));
});
check('Nothing changed: no key, no shared code', !env.props.ACE_HR_SITE_KEY_HASH && !env.props.ACE_SSO_SECRET);
env.props.ACE_SSO_SECRET = 'x'.repeat(40);
check('No administrator ticket for other systems', s.ssoIdentity_({ userType: 'Admin', username: 'hana' }) === null && s.ssoIdentity_({ userType: 'Admin', username: 'staff' }).sub === 'A:staff');

/* ---- Recruitment ---- */
const bootHr = s.aceOpsBootstrap(hr), bootRc = s.aceOpsBootstrap(rc);
check('Both open recruitment without being on the pilot list; an Admin still has to be', bootHr.ok && bootRc.ok && !s.aceOpsBootstrap(ad).ok, J(bootRc.error));
check('Rights: HR decides, recruitment-only does not', J(bootHr.data.me.perms) === J(['ops.view', 'ops.recruit', 'ops.recruit.decide']) && J(bootRc.data.me.perms) === J(['ops.view', 'ops.recruit']));
check('Settings are not sent to either', !bootHr.data.settings && !bootHr.data.admins && !bootRc.data.settings);
const cand = s.aceOpsSaveCandidate(rc, { name: 'Applicant One', position: 'VJ', phone: '0812345678', source: 'WALK_IN', consent: true });
check('Recruitment-only adds and reads applicants', cand.ok && s.aceOpsListCandidates(rc).ok && s.aceOpsGetCandidate(rc, cand.data.candidateId).ok, J(cand));
const decide = u => s.aceOpsDecideCandidate(u, cand.data.candidateId, 'SCREENING', '', 1);
check('Only HR moves an applicant on', decide(rc).error.code === 'FORBIDDEN' && (!decide(hr).error || decide(hr).error.code !== 'FORBIDDEN'));
check('No PK, assets, purchases or settings for either', [hr, rc].every(u => ['aceOpsSaveEvent', 'aceOpsListItems', 'aceOpsListBuy', 'aceOpsPurgeCandidates'].every(fn => s[fn](u, {}).error.code === 'FORBIDDEN')));
s.aceOpsSaveSettings(sa, { staff: { rec: ['buyApprove'] } });
check('A name left in the staff list gives a recruitment-only account nothing more', J(s.aceOpsBootstrap(rc).data.me.perms) === J(['ops.view', 'ops.recruit']));
s.aceDisableOps();
check('Module off for everybody: off for HR too', !s.aceOpsBootstrap(hr).ok);
s.aceSetupOps(['somebody']);

/* ---- The HR page ---- */
const app = html => JSON.parse(html.match(/window\.ACE_APP = (\{.*?\});<\/script>/)[1]);
const portal = s.doGet({ parameter: {} }).getContent(), hrPage = s.doGet({ parameter: { app: 'hr' } }).getContent();
check('The portal page is told nothing', J(app(portal)) === '{}' && J(app(s.doGet().getContent())) === '{}' && J(app(s.doGet({ parameter: { app: 'x' } }).getContent())) === '{}');
check('…?app=hr is the HR page', J(app(hrPage)) === J({ app: 'hr' }));
check('... with the recruitment part only', hrPage.includes('id="view-ace-ops"') && !hrPage.includes('id="view-ace-pay"') && !hrPage.includes('id="view-ace-kpi"') && portal.length > hrPage.length && portal.includes('view-ace-pay'));
check('Links to share', s.aceShareTarget_('hr').url.endsWith('/exec?app=hr') && s.aceShareTarget_('hr:admin-leave').url.endsWith('?app=hr&page=admin-leave') && [ 'hr:super-users', 'hr:constructor', 'hr:'].every(k => s.aceShareTarget_(k) === null));

/* ---- The separate website: hr-site/HrSite.gs, with UrlFetchApp wired to this doPost ---- */
const siteProps = {}, siteLog = [];
let online = true, status = 200, lastSize = 0;
const site = vm.createContext({ console: { error: m => siteLog.push(String(m)) }, JSON, String, Array, Utilities: s.Utilities,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => siteProps[k] || null, setProperty: (k, v) => { siteProps[k] = v; } }) }, HtmlService: s.HtmlService,
  UrlFetchApp: { fetch: (url, o) => { if (!online) throw new Error('offline'); const q = new URL(url); const t = s.doPost({ parameter: Object.fromEntries(q.searchParams), postData: { contents: o.payload } }).text; lastSize = t.length; return { getResponseCode: () => status, getContentText: () => t }; } } });
vm.runInContext(fs.readFileSync(REPO + '/hr-site/HrSite.gs', 'utf8'), site);
check('Before setup: the setup page, and no calls', site.doGet().getContent().includes('id="k"') && site.hrCall('loginAdmin', ['hana', '12345', '']).code === 'BAD_KEY');
check('A made-up key is refused, also before one exists', !site.saveHrSiteKey('a'.repeat(96)).ok && !site.saveHrSiteKey('short').ok && !siteProps.HR_SITE_KEY);
const key = s.createHrSiteKey(sa, '').key;
check('The main system keeps only a hash of the key, and logs without it', /^[a-f0-9]{96}$/.test(key) && !J(env.props).includes(key) && !J(env.db.getSheetByName('System_Logs').data).includes(key));
check('The right key connects the site', site.saveHrSiteKey(key).ok && siteProps.HR_SITE_KEY === key);
check('A connected site cannot be re-pointed from its own page', !site.saveHrSiteKey(key).ok);
const page = site.doGet().getContent(), told = app(page), packed = lastSize;
const plain = s.aceHrRun_(J({ key, action: 'page' }));
check('The page travels packed and arrives whole; an older site still gets it as text', page === plain.value && packed < page.length / 2 && page.includes('สรรหา'), packed + ' / ' + page.length);
status = 500; siteLog.length = 0;
const broken = site.doGet().getContent();
check('A failed load shows and logs the status and size, never the key', /HTTP 500 SIZE \d+/.test(broken) && /HTTP 500/.test(siteLog.join()) && !(broken + siteLog.join()).includes(key) && !siteLog.join().includes('"ok"'), broken);
status = 200;
check('The site shows the HR page in remote mode', told.app === 'hr' && told.remote === true && told.methods.includes('getEmployeeHub') && page.includes('view-ace-ops') && !page.includes(key));
const inn = site.hrCall('loginAdmin', ['hana', '12345', '']);
check('Signing in through the site', inn.ok && inn.value.success && inn.value.user.role === 'HR', J(inn));
const u = inn.value.user;
const viaSite = site.hrCall('getEmployeeHub', [u]);
check('Same answer as the main system', viaSite.ok && viaSite.value.success && J(viaSite.value) === J(s.getEmployeeHub(u)));
check('Functions outside the list are refused, whoever asks', ['getSystemLogs', 'manageAdminUsers', 'createHrSiteKey', 'acePayBootstrap', 'loginEmployee', 'getDatabase', 'constructor', 'aceHrRun_', ''].every(f => site.hrCall(f, [sa]).code === 'NOT_ALLOWED'));
check('Every listed function exists', s.ACE_HR_SITE_METHODS_.every(f => typeof s[f] === 'function'), s.ACE_HR_SITE_METHODS_.filter(f => typeof s[f] !== 'function').join());
const raw = t => JSON.parse(s.doPost({ parameter: { hr: '1' }, postData: { contents: t } }).text).code;
check('Broken, keyless and oversized requests are refused', raw('{') === 'BAD_KEY' && raw('null') === 'BAD_KEY' && raw(J({ action: 'page' })) === 'BAD_KEY' && raw(J({ action: 'call', fn: 'getServerClockTime', args: ['x'.repeat(300001)], key })) === 'BAD_KEY' && raw(J({ key: 'a'.repeat(96), action: 'call', fn: 'getServerClockTime', args: ['x'.repeat(300001)] })) === 'BAD_KEY' && raw(J({ key, action: 'call', fn: 'getServerClockTime', args: ['x'.repeat(8000001)] })) === 'BAD_KEY');
check('The LINE webhook still answers', s.doPost({ parameter: {}, postData: { contents: '{}' } }).text === 'OK');
const key2 = s.createHrSiteKey(sa, '').key;
check('A new key stops the old site, which then asks for it', site.hrCall('getServerClockTime', []).code === 'BAD_KEY' && site.doGet().getContent().includes('id="k"') && site.saveHrSiteKey(key2).ok && site.hrCall('getServerClockTime', []).ok);
online = false;
check('Main system unreachable: a message, no setup page, no key change', site.hrCall('getServerClockTime', []).code === 'UNREACHABLE' && !site.doGet().getContent().includes('id="k"') && !site.saveHrSiteKey('b'.repeat(96)).ok && siteProps.HR_SITE_KEY === key2);
online = true;
check('Removing the key closes the site', s.removeHrSiteKey(sa, '').success && site.hrCall('getServerClockTime', []).code === 'BAD_KEY');

/* ---- The page code calls nothing the site cannot reach ---- */
const ui = fs.readFileSync(REPO + '/AceOpsUI.html', 'utf8');
const recruit = ui.slice(ui.indexOf('function loadCandidates'), ui.indexOf('function loadItems'));
const used = [...new Set([...recruit.matchAll(/rpc\('(\w+)'/g)].map(m => m[1]))];
check('Recruitment page functions are all listed', used.length > 5 && used.every(f => s.ACE_HR_SITE_METHODS_.includes(f)), used.filter(f => !s.ACE_HR_SITE_METHODS_.includes(f)).join());

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
