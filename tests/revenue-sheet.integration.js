/* Diamonds per day / month read from the ACE Content monthly tabs, and the KPI pages fed by them
   (real Code.gs + AceHub.gs + AceLine.gs on the in-memory mock). Run: node tests/revenue-sheet.integration.js */
const { makeEnv, adminSession, employeeSession, Sheet } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (cond || detail === undefined ? '' : '  [' + JSON.stringify(detail) + ']')); }

const env = makeEnv({ repo: REPO, props: { WORKGRID_SOURCE_ID: 'KPI' } });
const s = env.ctx;
seed(env);
s.aceSetupHub();
const sa = adminSession(env, 'admin', 'Super Admin');
const emp = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');

const month = s.todayKey_().slice(0, 7);
const prev = s.addDaysToKey_(month + '-01', -1).slice(0, 7);
const NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const tabName = m => NAMES[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4);
const cells = o => Array.from({ length: 31 }, (_, i) => (o[i + 1] === undefined ? '' : o[i + 1]));
const vj = (team, name, total, o) => [team, '10:30-19:30', '', '', name, total].concat(cells(o));
const head = [['团播账号', 'SHIFT', 'DAY', '', '', '月度流水'].concat(Array(31).fill('')), ['', '', '', '', '', ''].concat(Array.from({ length: 31 }, (_, i) => i + 1))];
const cur = head.concat([
  vj('T - ACE', 'Mint', 300, { 1: 100, 2: 'HOLIDAY', 3: 200, 4: 0 }),
  vj('T - ACE', 'Newcomer', '', { 1: '1,050', 2: 'OFF' }),
  vj('', '', 0, { 1: 'Jane', 3: 'Meen / JyA' }),
  ['', '', 30, '', 'TOTAL', 300].concat(cells({ 1: 1150, 2: 0, 3: 999 })),
  vj('', '', '', { 5: 150 }), // stray number under a closed block
  vj('Z-ACE', 'Achi', 70, { 1: 70 }),
  vj('', '', '', { 2: 40 }), // amount without a name inside a block
  ['', '', 30, '', 'TOTAL', 70].concat(cells({ 1: 70 }))
]);
const before = head.concat([vj('T-ACE', 'Mint', 80, { 1: 50, 2: 30 }), vj('', '', '', { 1: 50, 2: 30 }), vj('Z-ACE', 'Achi', 5, { 1: 5 })]);
const book = env.addBook('KPI');
const curSheet = new Sheet(tabName(month), cur);
book.sheets.push(new Sheet('Revenue_Daily_Log', [['x']]), new Sheet(tabName(prev), before), curSheet);

const p = s.parseMonthlyRevenueSheet_(cur, 31);
check('PARSE', 'VJ rows only, MC and TOTAL rows left out', p.ok && p.rows.map(r => r.name).join() === 'Mint,Newcomer,Achi', p.rows.map(r => r.name));
check('PARSE', 'OFF / HOLIDAY / empty are no amount, a typed 0 is 0, "1,050" is a number', p.rows[0].days[1] === null && p.rows[0].days[3] === 0 && p.rows[0].days[4] === null && p.rows[1].days[0] === 1050);
check('PARSE', 'Wrong TOTAL day reported', p.notes.some(n => /T - ACE.*TOTAL.*วันที่ 3$/.test(n)), p.notes);
check('PARSE', 'Month total that leaves a person out reported', p.notes.some(n => /300 แต่บวกยอดรายวันได้ 1,350/.test(n)), p.notes);
check('PARSE', 'Unnamed amount inside a team reported and not counted; stray number outside ignored', p.notes.filter(n => /ไม่มีชื่อ/.test(n)).length === 1 && p.notes.length === 3, p.notes);
const old = s.parseMonthlyRevenueSheet_(before, 31);
check('PARSE', 'Unnamed total row (old tabs) not counted as a person or an error', old.rows.length === 2 && !old.notes.length, old);

let r = s.getRevenueMonth('', false, sa);
check('MONTH', 'Opens on this month, tabs that are not months ignored', r.success && r.month === month && r.months.join() === month + ',' + prev, r.message || r.months);
check('MONTH', 'Team totals added from the days', r.teams[0].team === 'T - ACE' && r.teams[0].total === 1350 && r.teams[0].days[0] === 1150 && r.teams[1].total === 70, r.teams);
check('MONTH', 'Previous month per day', r.previous && r.previous.month === prev && r.previous.days[0] === 55 && r.previous.days[1] === 30, r.previous);
check('AUTH', 'Employees and signed-out callers refused', !s.getRevenueMonth('', false, emp).success && !s.getRevenueHistory(false, emp).success && !s.getRevenueMonth('', false, null).success);
check('INPUT', 'Bad month and missing month refused', !s.getRevenueMonth('2026-13', false, sa).success && !s.getRevenueMonth('2020-01', false, sa).success);
const h = s.getRevenueHistory(false, sa);
check('HISTORY', 'Every month tab added up', h.success && h.months.map(m => m.total).join() === '1420,85', h);

const freshCall = () => { Object.keys(s.REVENUE_MEMO_).forEach(k => delete s.REVENUE_MEMO_[k]); }; // a new server call
curSheet.data[2][6] = 500;
freshCall();
check('CACHE', 'Repeat read inside the short cache', s.getRevenueMonth(month, false, sa).teams[0].total === 1350);
freshCall();
check('CACHE', 'Refresh reads the sheet again', s.getRevenueMonth(month, true, sa).teams[0].total === 1750);

// KPI pages
freshCall();
s.aceHubAppendRows_('ACE_KPI_DAILY', [
  { FactID: 'F1', ImportKey: 'K1', BusinessDate: month + '-01', PersonID: 'EMP0001', StageName: 'Mint', Team: 'T-ACE', Unit: 'DIAMONDS', Value: 7777, RowStatus: 'ACTIVE' },
  { FactID: 'F2', ImportKey: 'K2', BusinessDate: month + '-01', PersonID: 'EMP0001', StageName: 'Mint', Team: 'T-ACE', Unit: 'COINS', Value: 11, RowStatus: 'ACTIVE' }]);
const facts = s.aceHubActiveFacts_([month]);
const mint = facts.filter(f => f.personId === 'EMP0001' && f.unit === 'DIAMONDS');
check('KPI', 'Sheet replaces imported Diamonds of the same month (no double count)', mint.reduce((a, f) => a + f.value, 0) === 700 && !mint.some(f => f.value === 7777), mint);
check('KPI', 'Other units keep the imported figures', facts.some(f => f.unit === 'COINS' && f.value === 11));
check('KPI', 'Team spelled as on the roster', mint.every(f => f.team === 'T-ACE'), mint[0]);
check('KPI', 'Name not on the roster still counts for the team', facts.some(f => f.stgeName === 'Newcomer' && f.team === 'T-ACE' && f.value === 1050));
const trend = s.aceGetHistoricalTrend(sa, { type: 'ORG' }, 'DIAMONDS', 3);
check('KPI', 'Trend page follows the sheet without an import', trend.ok && trend.data.monthly.slice(-1)[0].actual === 1820 && trend.data.monthly.slice(-2)[0].actual === 85, trend.data ? trend.data.monthly : trend);
check('KPI', 'Import comparison still uses stored rows only', Object.keys(s.aceHubExistingKeyMap_()).sort().join() === 'K1,K2');
if (typeof s.aceLineKpiText_ === 'function') {
  const db = s.getDatabase();
  const person = s.readActiveRoster_(db, true).filter(x => x.stgeName === 'Mint')[0];
  const own = s.aceHubShared_(db, month, true).facts;
  check('LINE', 'An employee asking in LINE is not shown sheet figures', !own.some(f => /^SHEET/.test(f.source)) && !/700/.test(s.aceLineKpiText_(db, person)), s.aceLineKpiText_(db, person));
}

// Targets from the KPI_Targets tab
const full = NAMES[Number(month.slice(5)) - 1] + ' ' + month.slice(0, 4);
const targetSheet = new Sheet('KPI_Targets', [['VJ_Name', 'Target_Diamond', 'UpdatedBy', 'UpdatedAt', 'month'],
  ['Mint', 100, 'Meen', '', full], ['mint ', '4,000', 'Meen', '', full.toLowerCase()], ['Achi', 0, 'Meen', '', full], ['Newcomer', ' ', 'Meen', '', full],
  ['Ghost', 900, 'Meen', '', full], ['Mint', 55, 'Meen', '', tabName(prev)]]);
const freshTargets = () => { freshCall(); s.ACE_HUB_TAB_MEMO = {}; ['KPI_Targets', 'ACEB_Export_Metadata'].forEach(t => s.CacheService.getScriptCache().remove('CONTENT_TAB_V1_' + t + '_KPI')); };
freshTargets();
let list = s.aceListTargets(sa, month);
check('TARGET', 'No KPI_Targets tab: reason given, page still works', list.ok && list.data.targets.length === 0 && /KPI_Targets/.test(list.data.sheet.error), list);
book.sheets.push(targetSheet);
freshTargets();
list = s.aceListTargets(sa, month).data;
const tg = (l, type) => l.targets.filter(t => t.scopeType === type);
check('TARGET', 'Last row of a name wins, text number read, name matched to the employee', tg(list, 'PERSON').length === 1 && tg(list, 'PERSON')[0].scopeId === 'EMP0001' && tg(list, 'PERSON')[0].targetValue === 4000, list.targets);
check('TARGET', 'Team and company are the sum of VJ targets', tg(list, 'TEAM').length === 1 && tg(list, 'TEAM')[0].scopeId === 'T-ACE' && tg(list, 'TEAM')[0].targetValue === 4000 && tg(list, 'ORG')[0].targetValue === 4000, list.targets);
check('TARGET', '0 and blank mean no target; a name outside the month tab is listed, not counted', list.sheet.withoutTarget.length === 2 && list.sheet.unmatched.join() === 'Ghost', list.sheet);
let dash = s.aceGetDashboard(sa, { type: 'TEAM', id: 'T-ACE' }, month, 'DIAMONDS', '');
check('TARGET', 'Dashboard measures against the sheet target', dash.ok && dash.data.kpi.target === 4000 && dash.data.kpi.targetRef.source === 'SHEET', dash.data ? dash.data.kpi.targetRef : dash);
check('TARGET', 'Other units and other months do not take it', s.aceGetSmartKpi(sa, { type: 'ORG' }, month, 'COINS', '').data.target === null && s.aceListTargets(sa, prev).data.targets.filter(t => t.scopeType === 'ORG')[0].targetValue === 55);
const saved = s.aceSaveTarget(sa, { scopeType: 'PERSON', scopeId: 'EMP0001', period: month, unit: 'DIAMONDS', targetValue: 6000 });
list = s.aceListTargets(sa, month).data;
check('TARGET', 'A target set in the system wins and feeds the sums', saved.ok && saved.data.version === 1 && tg(list, 'PERSON').length === 1 && tg(list, 'PERSON')[0].targetValue === 6000 && tg(list, 'TEAM')[0].targetValue === 6000, list.targets);
s.aceRetireTarget(sa, saved.data.targetId);
check('TARGET', 'Retiring it returns to the sheet', tg(s.aceListTargets(sa, month).data, 'PERSON')[0].targetValue === 4000);
check('TARGET', 'Employees: refused on the page, no sheet targets in LINE', !s.aceListTargets(emp, month).ok && !s.aceHubShared_(s.getDatabase(), month, true).targets.some(t => t.source === 'SHEET'));

// LIVE hours from ACEB_Export_Metadata, on the closed previous month
const mins = v => { const x = s.aceHubLiveMinutes_(v); return x && x.minutes + (x.unclear ? '?' : ''); };
check('HOURS', 'Hours.minutes: 5.3 = 5:30, 5.12 = 5:12, 5.05 = 5:05, 6 = 6:00', [5.3, 5.12, 5.05, 6, '4.45', 5.59].map(mins).join() === '330,312,305,360,285,359', [5.3, 5.12, 5.05, 6, '4.45', 5.59].map(mins));
check('HOURS', '5.8 = 5:08 and marked unclear; blank or text is nothing', mins(5.8) === '308?' && mins('') === null && mins('x') === null);
const hourSheet = new Sheet('ACEB_Export_Metadata', [['Month_Sheet', 'Day', 'Team', 'Live_Studio', 'Live_Breaks', 'Total_Hours'],
  [tabName(prev), 1, 'T - ACE', 1, 1, 9], [tabName(prev), 1, 'T-ACE', 1, 1, 0.3], // the last row of the day wins
  [tabName(prev), 2, 'T-ACE', 1, 1, 0], [tabName(prev), 3, 'T-ACE', 1, 1, 2], [tabName(prev), 1, 'Z-ACE', 1, 1, 1.8], [full, 1, 'T-ACE', 1, 1, 7]]);
freshTargets();
s.cachedResult_ = (name, parts, fn) => fn();
let live = s.aceGetDashboard(sa, { type: 'ORG' }, prev, 'DIAMONDS', '').data.live;
check('HOURS', 'No hours tab: reason given, dashboard still works', live && !live.ok && /ACEB_Export_Metadata/.test(live.error), live);
book.sheets.push(hourSheet);
freshTargets();
live = s.aceGetDashboard(sa, { type: 'ORG' }, prev, 'DIAMONDS', '').data.live;
const lt = live.teams.filter(t => t.team === 'T-ACE')[0];
check('HOURS', 'Hours add up per team; per hour uses only days with hours and an amount', lt.minutes === 150 && lt.days === 2 && lt.pairedDays === 1 && lt.amountDays === 2 && lt.perHour === 100, lt);
check('HOURS', 'Company row and unclear value listed', live.org.minutes === 218 && live.checks.length === 1 && /Z-ACE วันที่ 1 \(1\.8\)/.test(live.checks[0]), live);
check('HOURS', 'Not shown for other units', s.aceGetDashboard(sa, { type: 'ORG' }, prev, 'COINS', '').data.live === null);

// The sheet cannot be opened
env.props && (env.props.WORKGRID_SOURCE_ID = 'NOPE');
s.PropertiesService.getScriptProperties().setProperty('WORKGRID_SOURCE_ID', 'NOPE');
freshCall();
r = s.getRevenueMonth('', false, sa);
check('ERROR', 'Clear message when the sheet cannot be opened', !r.success && /เปิดชีตยอดไม่ได้/.test(r.message), r);
check('ERROR', 'KPI pages fall back to imported figures', s.aceHubActiveFacts_([month]).some(f => f.value === 7777));

s.ACE_HUB_TAB_MEMO = {};
list = s.aceListTargets(sa, month);
check('ERROR', 'Targets fall back to the ones set in the system', list.ok && list.data.targets.length === 0 && !!list.data.sheet.error, list);

console.log(out.join('\n'));
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
