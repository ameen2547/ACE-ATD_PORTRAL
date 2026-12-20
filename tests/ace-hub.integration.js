/* Integration test: runs the real Code.gs + AceHub.gs against an in-memory Apps Script mock (tests/gas-mock.js). Run: node tests/ace-hub.integration.js */
const { makeEnv, adminSession } = require('./gas-mock');
const { seed, kpiRows } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }

const env = makeEnv({ repo: REPO });
const s = env.ctx;
const data = seed(env);
const sa = adminSession(env, 'owner', 'Super Admin');
const ad = adminSession(env, 'staff', 'Admin');

// QA01 flag off
check('QA01', 'Flag off: include prints nothing', s.aceHubClientInclude_() === '');
let r = s.aceGetDashboard(sa, { type: 'ORG' }, '2026-12', 'COINS');
check('QA01', 'Flag off: RPC refused FEATURE_DISABLED', !r.ok && r.error.code === 'FEATURE_DISABLED');
check('QA01', 'Flag off: no ACE_ sheet created by reads', !env.db.sheets.some(x => /^ACE_/.test(x.name)));
const oldGrid = s.getMonthlyWorkGrid('2026-12', 'ALL', 'ALL', sa);
check('QA01', 'Existing RPC (work grid) still works', oldGrid.success === true && oldGrid.rows.length === 7, 'rows ' + (oldGrid.rows || []).length);
const exc = s.getAttendanceExceptions('2026-12', 'ALL', sa);
check('QA01', 'Existing RPC (exceptions) still works', exc.success === true);

// Unauthenticated / employee
r = s.aceGetBootstrap({ sessionToken: 'x' });
check('SEC', 'Bad token refused', !r.ok && r.error.code === 'UNAUTHENTICATED');

// Setup (pilot only for owner)
s.aceSetupHub(['owner']);
check('SETUP', 'aceSetupHub creates 5 ACE_ sheets', env.db.sheets.filter(x => /^ACE_/.test(x.name)).length === 5);
const before = env.db.sheets.map(x => x.name + ':' + JSON.stringify(x.data[0] || [])).filter(n => !/^ACE_/.test(n)).join('|');
s.aceSetupHub(['owner']);
const after = env.db.sheets.map(x => x.name + ':' + JSON.stringify(x.data[0] || [])).filter(n => !/^ACE_/.test(n)).join('|');
check('SETUP', 'Setup is idempotent and does not touch existing sheets', before === after && env.db.sheets.filter(x => /^ACE_/.test(x.name)).length === 5);
check('FLAG', 'Pilot flag: include is served', s.aceHubClientInclude_().indexOf('view-ace-kpi') > 0);
r = s.aceGetDashboard(ad, { type: 'ORG' }, '2026-12', 'COINS');
check('FLAG', 'Pilot flag: other admin still refused', !r.ok && r.error.code === 'FEATURE_DISABLED');
r = s.aceGetBootstrap(sa);
check('BOOT', 'Bootstrap for pilot admin', r.ok && r.data.enabled && r.data.people.length === 7 && r.data.teams.length === 3, JSON.stringify(r.error || ''));

// Import preview + commit
const rows = kpiRows(data.ppl, data.workdays);
const mapping = { layout: 'LONG', headerRow: 1, columns: { date: 0, employeeId: 1, stageName: 2, team: 3, unit: 4, value: 5, channel: 6, sessions: 7, liveMinutes: 8 } };
r = s.acePreviewImport(sa, { sourceType: 'FILE', fileName: 'dec.csv', rows, mapping, mode: 'replace' });
check('IMPORT', 'Preview ok', r.ok, JSON.stringify(r.error || ''));
const pv = r.data;
check('QA03', 'Total row skipped', pv.issues.some(i => /Total|รวม/.test(i.reason)) && !pv.add.some(a => a.value === 99999999));
check('IMPORT', 'In-file duplicate (Fah 10 Dec) reported', pv.inFileDuplicates.length === 1);
const c1 = s.aceCommitImport(sa, pv.previewId, 'KEYAAAA0001');
check('IMPORT', 'Commit ok', c1.ok && c1.data.counts.add === pv.counts.add, JSON.stringify(c1.error || c1.data.counts));
const c1b = s.aceCommitImport(sa, pv.previewId, 'KEYAAAA0001');
check('QA02', 'Same idempotency key = no second write', c1b.ok && c1b.data.idempotent === true);
const factsAfter1 = env.db.getSheetByName('ACE_KPI_DAILY').getLastRow();
r = s.acePreviewImport(sa, { sourceType: 'FILE', fileName: 'dec.csv', rows, mapping, mode: 'replace' });
check('QA02', 'Re-preview of same file: all duplicate', r.ok && r.data.counts.add === 0 && r.data.counts.replace === 0 && !!r.data.alreadyImportedJob);
const c2 = s.aceCommitImport(sa, r.data.previewId, 'KEYAAAA0002');
check('QA02', 'Committing same file again adds nothing', c2.ok && env.db.getSheetByName('ACE_KPI_DAILY').getLastRow() === factsAfter1, 'rows ' + env.db.getSheetByName('ACE_KPI_DAILY').getLastRow());

// Correction: change one value → superseded row kept
const corr = [rows[0], ['2026-12-01', 'EMP0001', 'Mint', 'T-ACE', 'COINS', '31234', '@mint', '1', '240']];
r = s.acePreviewImport(sa, { sourceType: 'FILE', fileName: 'fix.csv', rows: corr, mapping, mode: 'replace' });
const c3 = s.aceCommitImport(sa, r.data.previewId, 'KEYAAAA0003');
const sheetVals = env.db.getSheetByName('ACE_KPI_DAILY').data;
const sup = sheetVals.filter(x => x[14] === 'SUPERSEDED');
check('CORR', 'Corrected value supersedes old row (raw kept)', c3.ok && c3.data.counts.replace === 1 && sup.length === 1);

// Session swap on preview
r = s.acePreviewImport(sa, { sourceType: 'FILE', fileName: 'x.csv', rows: corr, mapping });
const steal = s.aceCommitImport(adminSession(env, 'owner2', 'Super Admin'), r.data.previewId, 'KEYAAAA0004');
check('QA28', 'Other account cannot commit someone else\'s preview / flag refused', !steal.ok);

// Targets
let t = s.aceSaveTarget(sa, { scopeType: 'TEAM', scopeId: 'T-ACE', period: '2026-12', unit: 'COINS', targetValue: 2000000 });
check('TARGET', 'Save team target v1', t.ok && t.data.version === 1);
t = s.aceSaveTarget(sa, { scopeType: 'TEAM', scopeId: 'T-ACE', period: '2026-12', unit: 'COINS', targetValue: 2100000, expectedVersion: 0 });
check('QA27', 'Stale version rejected', !t.ok && t.error.code === 'STALE_VERSION');
t = s.aceSaveTarget(sa, { scopeType: 'TEAM', scopeId: 'T-ACE', period: '2026-12', unit: 'COINS', targetValue: 2100000, expectedVersion: 1 });
check('TARGET', 'New version v2 retires v1', t.ok && t.data.version === 2 && env.db.getSheetByName('ACE_KPI_TARGETS').data.filter(x => x[7] === 'RETIRED').length === 1);
s.aceSaveTarget(sa, { scopeType: 'ORG', scopeId: 'ORG', period: '2026-12', unit: 'COINS', targetValue: 4000000 });
s.aceSaveTarget(sa, { scopeType: 'TEAM', scopeId: 'T-STAR', period: '2026-12', unit: 'COINS', targetValue: 1500000 });
s.aceSaveTarget(sa, { scopeType: 'PERSON', scopeId: 'EMP0001', period: '2026-12', unit: 'COINS', targetValue: 800000 });
t = s.aceSaveTarget(sa, { scopeType: 'PERSON', scopeId: 'NOPE', period: '2026-12', unit: 'COINS', targetValue: 1 });
check('QA28', 'Target for unknown person refused', !t.ok);

// Dashboard
r = s.aceGetDashboard(sa, { type: 'ORG' }, '2026-12', 'COINS', '2026-12-19');
check('DASH', 'Org dashboard', r.ok, JSON.stringify(r.error || ''));
const k = r.data.kpi;
check('DASH', 'Holiday 5 Dec not planned; 26 planned days in Dec', k.plannedDays === 26 && k.elapsedDays === 16, k.plannedDays + '/' + k.elapsedDays);
check('DASH', 'Team matrix has 3 teams', r.data.teamMatrix.length === 3);
check('QA05', 'Diamonds dashboard is empty (units not mixed)', s.aceGetDashboard(sa, { type: 'ORG' }, '2026-12', 'DIAMONDS', '2026-12-19').data.kpi.actual === 0);
const pk = s.aceGetDashboard(sa, { type: 'PERSON', id: 'EMP0003' }, '2026-12', 'COINS', '2026-12-19').data.kpi;
check('QA06', 'Leave day removed from Fah planned days', pk.plannedDays === 25 && pk.actualOnOffDays === 4000, pk.plannedDays + ' / off ' + pk.actualOnOffDays);
const pim = s.aceGetDashboard(sa, { type: 'PERSON', id: 'EMP0006' }, '2026-12', 'COINS', '2026-12-19').data.kpi;
check('QA12', 'Pim (missing days) coverage < 100%', pim.coverage < 1 && pim.coverage > 0.5, String(pim.coverage));

// Other views
r = s.aceGetProductivity(sa, '2026-12', 'COINS', 'ALL', '2026-12-19');
check('RANK', 'Productivity ok with ranks', r.ok && r.data.rows.some(x => x.rank === 1), JSON.stringify(r.error || ''));
const nok = r.data.rows.find(x => x.stgeName === 'Nok');
check('QA09', 'MC with no sales: not ranked', !nok || nok.rank === null);
r = s.aceGetContribution(sa, '2026-12', 'COINS', '2026-12-19');
check('QA15', 'Contribution reconciles', r.ok && Math.abs(r.data.reconciliation.teamSum - r.data.orgActual) < 1e-6);
r = s.aceGetHistoricalTrend(sa, { type: 'ORG' }, 'COINS', 6);
check('TREND', 'Trend ok, prev month 0 → N/A/new', r.ok && r.data.monthly.length === 6 && r.data.monthly[5].mom.pct === null, JSON.stringify(r.data && r.data.monthly[5].mom));
r = s.aceGetDataQuality(sa, '2026-12', 'COINS', 'ALL', '2026-12-19');
check('QA06', 'Data quality: missing, true zero, sale on leave', r.ok && r.data.missing.count > 0 && r.data.trueZero.count === 1 && r.data.salesOnLeave.count === 1, r.ok ? [r.data.missing.count, r.data.trueZero.count, r.data.salesOnLeave.count].join(',') : '');
r = s.aceGetRiskAlerts(sa, '2026-12', 'COINS', '2026-12-19');
check('RISK', 'Risk alerts ok', r.ok);

// Permissions: Admin cannot change settings; settings validation
s.aceSetHubFlag(sa, true);
r = s.aceSaveHubSettings(ad, { minHistoryDays: 5 });
check('SEC', 'Admin cannot save settings (Super Admin only)', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceSaveHubSettings(sa, { riskBands: { exceeded: 50, onTrack: 100, warning: 80, highRisk: 60 } });
check('SEC', 'Invalid risk bands rejected', !r.ok);
r = s.aceGetAuditLog(sa);
check('QA38', 'Audit log has correlation ids', r.ok && r.data.rows.length > 3 && r.data.rows.every(x => /^C[0-9A-F]{15}$/.test(x.correlationId)));
r = s.aceGetDashboard(sa, { type: 'ORG' }, 'bad', 'COINS');
check('QA38', 'Bad input → clear error with correlation id, no stack', !r.ok && r.error.code === 'BAD_INPUT' && !!r.meta.correlationId);

// KPI spreadsheet as an import source (link in the Import tab) + remembered column mapping
const kpiId = s.ACE_HUB_KPI_SOURCE_DEFAULT;
const kpiBook = env.addBook(kpiId);
const rdl = kpiBook.insertSheet('Revenue_Daily_Log');
rdl.data = [['Date', 'Employee ID', 'Stage', 'Team', 'Unit', 'Coins', 'Channel', 'Sessions', 'Minutes'], ['2026-12-02', 'EMP0001', 'Mint', 'T-ACE', 'COINS', '777', '@mint', '1', '60']];
r = s.aceListImportSources(sa);
check('SRC', 'KPI file listed first as book KPI', r.ok && r.data.sheets[0].book === 'KPI' && r.data.sheets[0].sheet === 'Revenue_Daily_Log' && r.data.kpiSource.id === kpiId && !r.data.kpiSource.error);
r = s.aceReadSourceHead(sa, 'KPI', 'Revenue_Daily_Log', 5);
check('SRC', 'Read head of KPI sheet', r.ok && r.data.rows[0][5] === 'Coins');
r = s.acePreviewImport(sa, { sourceType: 'SHEET', book: 'KPI', sheetName: 'Revenue_Daily_Log', mapping: mapping, mode: 'replace' });
const kc = r.ok && s.aceCommitImport(sa, r.data.previewId, 'KEYKPI00001');
check('SRC', 'Import from KPI sheet commits', !!kc && kc.ok && kc.data.status === 'COMMITTED', kc && JSON.stringify(kc.data && kc.data.counts));
r = s.aceListImportSources(sa);
const savedMap = r.ok && r.data.savedMappings['KPI|Revenue_Daily_Log'];
check('SRC', 'Mapping remembered for the sheet after import', !!savedMap && savedMap.mapping.columns.value === 5 && savedMap.mode === 'replace');
check('SRC', 'KPI sheet unchanged (read only)', rdl.data.length === 2 && rdl.data[1][5] === '777');
r = s.aceSetKpiSource(ad, 'https://docs.google.com/spreadsheets/d/' + kpiId + '/edit');
check('SEC', 'Admin cannot change KPI file', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceSetKpiSource(sa, 'https://docs.google.com/spreadsheets/d/NOPE_NOPE_NOPE_NOPE_NOPE_1/edit');
check('SRC', 'Unreadable KPI file rejected, setting unchanged', !r.ok && s.aceHubKpiSourceId_() === kpiId);
env.addBook('OTHER_KPI_FILE_0123456789').insertSheet('Sheet1');
r = s.aceSetKpiSource(sa, 'https://docs.google.com/spreadsheets/d/OTHER_KPI_FILE_0123456789/edit?usp=drivesdk');
check('SRC', 'Super Admin can point to another KPI file by link', r.ok && s.aceListImportSources(sa).data.sheets[0].sheet === 'Sheet1');
r = s.aceSetKpiSource(sa, '');
check('SRC', 'Empty link restores default KPI file', r.ok && s.aceHubKpiSourceId_() === kpiId);
r = s.aceSetKpiSource(sa, 'not a link');
check('SRC', 'Non-sheet text rejected', !r.ok && r.error.code === 'BAD_INPUT');

// Rollback
s.aceDisableHub();
check('QA39', 'Disable → include empty again; ACE data kept', s.aceHubClientInclude_() === '' && env.db.getSheetByName('ACE_KPI_DAILY').getLastRow() > 50);
s.aceSetHubFlag(sa, true);

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
module.exports = { env, sa };
if (require.main === module) process.exit(fail ? 1 : 0);
