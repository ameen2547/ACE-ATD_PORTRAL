/*
 * Unit tests for the pure calculation part of AceHub.gs (Master Prompt section 22).
 * Run: node tests/ace-hub.test.js   (no dependencies; exits 1 when a test fails)
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'AceHub.gs'), 'utf8');
const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'AceHub.gs' });
const H = sandbox.module.exports;
const S = JSON.parse(JSON.stringify(H.ACE_HUB_DEFAULT_SETTINGS));

let passed = 0, failed = 0;
const results = [];
function test(id, name, fn) {
  try { fn(); passed++; results.push(['PASS', id, name]); }
  catch (e) { failed++; results.push(['FAIL', id, name + ' -> ' + e.message]); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function near(a, b, msg) { if (Math.abs(a - b) > 1e-6) throw new Error((msg || '') + ' expected ' + b + ' got ' + a); }

function calendar(period, plannedDays) {
  return H.aceHubMonthDays_(period).map((d, i) => ({ date: d, planned: plannedDays.includes(i + 1), weight: plannedDays.includes(i + 1) ? 1 : 0 }));
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const day = n => '2026-12-' + String(n).padStart(2, '0');

const people = [
  { personId: 'E001', employeeId: 'E001', stgeName: 'Mint', team: 'T-ACE' },
  { personId: 'E002', employeeId: 'E002', stgeName: 'Mint', team: 'T-STAR' },
  { personId: 'E003', employeeId: 'E003', stgeName: 'Bow', team: 'T-ACE' }
];
const longMap = { layout: 'LONG', headerRow: 1, columns: { date: 0, employeeId: 1, stageName: 2, team: 3, unit: 4, value: 5 } };
const plainKey = r => H.aceHubImportKeySource_(r);

// QA11: the worked example in 21.1 / 21.3 / 21.4
test('QA11', 'Actual 420k / target 1M / 15 of 25 days', () => {
  const daily = {}; range(1, 15).forEach(d => { daily[day(d)] = 28000; });
  const k = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(15), unit: 'COINS', target: 1000000, calendar: calendar('2026-12', range(1, 25)), daily, settings: S });
  near(k.expectedToDate, 600000, 'expected'); near(k.achievementPct, 42, 'achievement'); near(k.timeProgressPct, 60, 'time');
  near(k.gap, -180000, 'gap'); near(k.targetRemaining, 580000, 'remaining'); near(k.dailyRequired, 58000, 'required');
  near(k.avgDaily, 28000, 'avg'); near(k.forecast, 700000, 'forecast'); near(k.forecastAchievementPct, 70, 'forecast %'); eq(k.risk, 'HIGH_RISK');
});

test('QA07', 'Target 0 or missing gives N/A, no division error', () => {
  const daily = { [day(1)]: 100, [day(2)]: 100, [day(3)]: 100 };
  [null, 0].forEach(target => {
    const k = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(3), unit: 'COINS', target, calendar: calendar('2026-12', range(1, 25)), daily, settings: S });
    eq(k.achievementPct, null); eq(k.expectedToDate, null); eq(k.dailyRequired, null); eq(k.risk, 'INSUFFICIENT_DATA');
    if (!k.reasons.length) throw new Error('reason missing');
  });
});

test('QA08', 'Remaining working days = 0 shows closing/gap, no divide by zero', () => {
  const daily = {}; range(1, 25).forEach(d => { daily[day(d)] = 30000; });
  const k = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(31), unit: 'COINS', target: 1000000, calendar: calendar('2026-12', range(1, 25)), daily, settings: S });
  eq(k.remainingWeight, 0); eq(k.dailyRequired, null); eq(k.requiredState, 'CLOSING'); near(k.forecast, 750000); near(k.targetRemaining, 250000); eq(k.periodState, 'FINAL');
});

test('QA08b', 'Target already achieved: required 0 and ACHIEVED', () => {
  const daily = {}; range(1, 10).forEach(d => { daily[day(d)] = 120000; });
  const k = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(10), unit: 'COINS', target: 1000000, calendar: calendar('2026-12', range(1, 25)), daily, settings: S });
  eq(k.dailyRequired, 0); eq(k.requiredState, 'ACHIEVED'); eq(k.risk, 'EXCEEDED');
});

test('QA12', 'Short history is INSUFFICIENT, low coverage is PROVISIONAL', () => {
  const k1 = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(10), unit: 'COINS', target: 1000000, calendar: calendar('2026-12', range(1, 25)), daily: { [day(1)]: 5, [day(2)]: 5 }, settings: S });
  eq(k1.dataState, 'INSUFFICIENT'); eq(k1.forecast, null); eq(k1.risk, 'INSUFFICIENT_DATA');
  const daily = {}; [1, 2, 3, 4, 5].forEach(d => { daily[day(d)] = 40000; });
  const k2 = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(10), unit: 'COINS', target: 1000000, calendar: calendar('2026-12', range(1, 25)), daily, settings: S });
  eq(k2.dataState, 'PROVISIONAL'); near(k2.coverage, 0.5); if (k2.forecast === null) throw new Error('provisional forecast should still show');
});

test('QA06/QA13', 'Missing day is not zero; a true zero counts in the average', () => {
  const base = {}; range(1, 9).forEach(d => { base[day(d)] = 10000; });
  const withMissing = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(10), unit: 'COINS', target: 500000, calendar: calendar('2026-12', range(1, 25)), daily: base, settings: S });
  near(withMissing.avgDaily, 10000, 'missing day must not pull the average down'); eq(withMissing.observedDays, 9);
  const withZero = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(10), unit: 'COINS', target: 500000, calendar: calendar('2026-12', range(1, 25)), daily: Object.assign({}, base, { [day(10)]: 0 }), settings: S });
  near(withZero.avgDaily, 9000, 'true zero must be included'); eq(withZero.observedDays, 10);
});

test('QA10', 'Today is not counted (cutoff = last closed day); sales on a day off stay in actual only', () => {
  const daily = { [day(1)]: 100, [day(2)]: 100, [day(3)]: 100, [day(4)]: 999, [day(7)]: 50 };
  const cal = calendar('2026-12', [1, 2, 3, 4, 5, 6, 8, 9, 10]);
  const k = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(3), unit: 'COINS', target: 1000, calendar: cal, daily, settings: S });
  eq(k.actual, 300, 'day 4 (today) must not count'); eq(k.elapsedDays, 3);
  const k2 = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(7), unit: 'COINS', target: 10000, calendar: cal, daily, settings: S });
  eq(k2.actual, 1349); eq(k2.actualOnOffDays, 50); near(k2.avgDaily, 1299 / 4, 'avg only over planned days that have data'); eq(k2.observedDays, 4); eq(k2.elapsedDays, 6);
});

test('QA-METHODS', 'Moving average and weighted forecast use the latest working days', () => {
  const daily = {}; range(1, 14).forEach(d => { daily[day(d)] = d <= 7 ? 1000 : 3000; });
  const k = H.aceHubComputeKpi_({ period: '2026-12', cutoff: day(14), unit: 'COINS', target: 100000, calendar: calendar('2026-12', range(1, 28)), daily, settings: S });
  near(k.avgDaily, 2000); near(k.movingAvg, 3000); if (!(k.weightedAvg > 2000 && k.weightedAvg < 3000)) throw new Error('weighted between ' + k.weightedAvg);
  near(k.forecasts.LINEAR, 28000 + 2000 * 14); near(k.forecasts.MOVING_AVG, 28000 + 3000 * 14);
  if (!(k.scenarios.conservative <= k.scenarios.expected && k.scenarios.expected <= k.scenarios.optimistic)) throw new Error('scenario order');
});

test('QA-RISK', 'Risk bands', () => {
  const b = S.riskBands;
  eq(H.aceHubRiskLevel_(110, true, 'OK', b), 'EXCEEDED'); eq(H.aceHubRiskLevel_(109.9, true, 'OK', b), 'ON_TRACK');
  eq(H.aceHubRiskLevel_(100, true, 'OK', b), 'ON_TRACK'); eq(H.aceHubRiskLevel_(80, true, 'OK', b), 'WARNING');
  eq(H.aceHubRiskLevel_(60, true, 'OK', b), 'HIGH_RISK'); eq(H.aceHubRiskLevel_(59.9, true, 'OK', b), 'CRITICAL');
  eq(H.aceHubRiskLevel_(90, false, 'OK', b), 'INSUFFICIENT_DATA'); eq(H.aceHubRiskLevel_(90, true, 'INSUFFICIENT', b), 'INSUFFICIENT_DATA');
});

test('QA09', 'Worked days = 0 gives productivity N/A and no rank', () => {
  const rows = H.aceHubProductivity_([{ personId: 'A', stgeName: 'A', actual: 5000, workedDays: 0, workedDaysWithData: 0, sessions: 0, liveMinutes: 0, prevActualSameDays: null, target: null }], S);
  eq(rows[0].perDay, null); eq(rows[0].rank, null); eq(rows[0].eligible, false);
});

test('QA14', 'Missing sales on worked days excludes from ranking instead of using only selling days', () => {
  const rows = H.aceHubProductivity_([
    { personId: 'A', stgeName: 'A', actual: 10000, workedDays: 10, workedDaysWithData: 4, sessions: 0, liveMinutes: 0, prevActualSameDays: null, target: null },
    { personId: 'B', stgeName: 'B', actual: 9000, workedDays: 10, workedDaysWithData: 10, sessions: 0, liveMinutes: 0, prevActualSameDays: null, target: null }
  ], S);
  const a = rows.find(r => r.personId === 'A'), b = rows.find(r => r.personId === 'B');
  eq(a.eligible, false); eq(a.rank, null); near(a.perDay, 1000, 'per day uses all worked days'); eq(b.rank, 1);
});

test('QA18', 'Ties: shared rank 1,2,2,4 and dense 1,2,2,3', () => {
  const mk = (id, v) => ({ personId: id, stgeName: id, perDay: v });
  const shared = H.aceHubRank_([mk('A', 9), mk('B', 7), mk('C', 7), mk('D', 5)], 'perDay', 'SHARED').map(r => r.rank).join(',');
  const dense = H.aceHubRank_([mk('A', 9), mk('B', 7), mk('C', 7), mk('D', 5)], 'perDay', 'DENSE').map(r => r.rank).join(',');
  eq(shared, '1,2,2,4'); eq(dense, '1,2,2,3');
});

test('QA17', 'Growth with previous = 0 is N/A or NEW PERFORMANCE, never infinity', () => {
  eq(H.aceHubGrowth_(500, 0).state, 'NEW_PERFORMANCE'); eq(H.aceHubGrowth_(500, 0).pct, null);
  eq(H.aceHubGrowth_(0, 0).state, 'NA'); near(H.aceHubGrowth_(150, 100).pct, 50);
});

test('QA15', 'Contribution reconciles, shows unallocated and rounds to ~100%', () => {
  const c = H.aceHubContribution_([
    { personId: 'E001', stgeName: 'Mint', team: 'T-ACE', value: 333 }, { personId: 'E003', stgeName: 'Bow', team: 'T-ACE', value: 333 },
    { personId: 'E002', stgeName: 'Mint', team: 'T-STAR', value: 333 }, { personId: 'X', stgeName: 'Unknown', team: '', value: 1 }
  ]);
  eq(c.orgActual, 1000); eq(c.unallocated, 1); eq(c.reconciliation.teamSum, 1000);
  if (Math.abs(c.reconciliation.roundedShareSum - 100) > 0.05) throw new Error('share sum ' + c.reconciliation.roundedShareSum);
  near(c.persons.find(p => p.personId === 'E001').teamSharePct, 50);
  const z = H.aceHubContribution_([]); eq(z.orgActual, 0); eq(z.unallocatedPct, null);
});

test('QA03', 'Total rows and blank rows are skipped, never added', () => {
  const rows = [['date', 'id', 'name', 'team', 'unit', 'value'],
    ['2026-12-01', 'E001', 'Mint', 'T-ACE', 'coins', '1,000'],
    ['2026-12-01', '', 'รวม', 'T-ACE', 'coins', '5000'],
    ['', '', 'Total', '', '', '99999'],
    ['', '', '', '', '', ''],
    ['2026-12-01', 'E003', 'Bow', 'T-ACE', 'coins', 'abc']];
  const out = H.aceHubNormalizeRows_(rows, longMap, people);
  eq(out.records.length, 1); eq(out.records[0].value, 1000);
  eq(out.issues.filter(i => /Total|รวม/.test(i.reason)).length, 2);
  eq(out.issues.filter(i => i.severity === 'ERROR').length, 1, 'invalid number reported');
});

test('QA04', 'Same stage name in two teams resolves by employee ID or team, never by name alone', () => {
  const rows = [['date', 'id', 'name', 'team', 'unit', 'value'],
    ['2026-12-01', '', 'Mint', 'T-STAR', 'coins', '10'],
    ['2026-12-01', '', 'Mint', '', 'coins', '10'],
    ['2026-12-01', 'E001', 'Mint', '', 'coins', '10']];
  const out = H.aceHubNormalizeRows_(rows, longMap, people);
  eq(out.records.length, 2); eq(out.records[0].personId, 'E002'); eq(out.records[1].personId, 'E001');
  if (!out.issues.some(i => /ซ้ำหลายทีม/.test(i.reason))) throw new Error('ambiguous name must be an error');
});

test('QA05', 'Coins / Diamonds / THB are separate units; unknown unit rejected', () => {
  const rows = [['date', 'id', 'name', 'team', 'unit', 'value'],
    ['2026-12-01', 'E001', '', '', 'Coins', '10'], ['2026-12-01', 'E001', '', '', 'เพชร', '10'],
    ['2026-12-01', 'E001', '', '', 'บาท', '10'], ['2026-12-01', 'E001', '', '', 'gold', '10']];
  const out = H.aceHubNormalizeRows_(rows, longMap, people);
  eq(out.records.map(r => r.unit).join(','), 'COINS,DIAMONDS,THB');
  if (!out.issues.some(i => /หน่วยไม่รู้จัก/.test(i.reason))) throw new Error('unknown unit must be rejected');
  const keys = new Set(out.records.map(plainKey)); eq(keys.size, 3, 'different units never share a key');
});

test('QA06b', 'Blank value is NOT_RECORDED (skipped), 0 is TRUE_ZERO', () => {
  const rows = [['date', 'id', 'name', 'team', 'unit', 'value'], ['2026-12-01', 'E001', '', '', 'coins', ''], ['2026-12-02', 'E001', '', '', 'coins', '0']];
  const out = H.aceHubNormalizeRows_(rows, longMap, people);
  eq(out.records.length, 1); eq(out.records[0].dataStatus, 'TRUE_ZERO');
  if (!out.issues.some(i => /ไม่ใช่ 0/.test(i.reason))) throw new Error('blank must be reported as not recorded');
});

test('QA02', 'Importing the same file twice adds nothing the second time', () => {
  const rows = [['date', 'id', 'name', 'team', 'unit', 'value'], ['2026-12-01', 'E001', '', '', 'coins', '10'], ['2026-12-02', 'E001', '', '', 'coins', '20']];
  const first = H.aceHubPlanImport_(H.aceHubNormalizeRows_(rows, longMap, people).records, {}, 'replace', plainKey);
  eq(first.add.length, 2);
  const existing = {}; first.add.forEach((r, i) => { existing[r.importKey] = { factId: 'F' + i, value: r.value }; });
  const second = H.aceHubPlanImport_(H.aceHubNormalizeRows_(rows, longMap, people).records, existing, 'replace', plainKey);
  eq(second.add.length, 0); eq(second.replace.length, 0); eq(second.duplicate.length, 2);
});

test('QA-CORR', 'A corrected value supersedes (replace) or is skipped (skip mode); in-file duplicates reported', () => {
  const rows = [['date', 'id', 'name', 'team', 'unit', 'value'], ['2026-12-01', 'E001', '', '', 'coins', '15'], ['2026-12-01', 'E001', '', '', 'coins', '16']];
  const recs = H.aceHubNormalizeRows_(rows, longMap, people).records;
  const key = plainKey(recs[0]);
  const rep = H.aceHubPlanImport_(recs, { [key]: { factId: 'F0', value: 10 } }, 'replace', plainKey);
  eq(rep.replace.length, 1); eq(rep.replace[0].replacesFactId, 'F0'); eq(rep.replace[0].value, 16); eq(rep.inFileDuplicates.length, 1);
  const skip = H.aceHubPlanImport_(H.aceHubNormalizeRows_(rows, longMap, people).records, { [key]: { factId: 'F0', value: 10 } }, 'skip', plainKey);
  eq(skip.replace.length, 0); eq(skip.skippedChanged.length, 1);
});

test('QA02b', 'Same day with and without a channel column never counts twice; channels of one day are added', () => {
  const m2 = { layout: 'LONG', headerRow: 1, columns: { date: 0, employeeId: 1, unit: 2, value: 3, channel: 4 } };
  const withCh = H.aceHubNormalizeRows_([['d', 'id', 'u', 'v', 'ch'], ['2026-12-01', 'E001', 'coins', '100', '@a'], ['2026-12-01', 'E001', 'coins', '50', '@b']], m2, people).records;
  const p1 = H.aceHubPlanImport_(withCh, {}, 'replace', plainKey);
  eq(p1.add.length, 1); eq(p1.add[0].value, 150, 'two channels summed');
  const existing = { [p1.add[0].importKey]: { factId: 'F1', value: 150 } };
  const noCh = H.aceHubNormalizeRows_([['d', 'id', 'u', 'v'], ['2026-12-01', 'E001', 'coins', '150']], longMap2(), people).records;
  const p2 = H.aceHubPlanImport_(noCh, existing, 'replace', plainKey);
  eq(p2.add.length, 0); eq(p2.duplicate.length, 1);
});
function longMap2() { return { layout: 'LONG', headerRow: 1, columns: { date: 0, employeeId: 1, unit: 2, value: 3 } }; }

test('QA-WIDE', 'Monthly matrix sheet (one column per day) is read with a fixed unit', () => {
  const rows = [['Name', 'Team', 'D1', 'D2', 'D3'], ['Bow', 'T-ACE', '100', '', '0'], ['รวมทีม T-ACE', '', '100', '', '0']];
  const out = H.aceHubNormalizeRows_(rows, { layout: 'WIDE', headerRow: 1, period: '2026-12', fixedUnit: 'COINS', columns: { stageName: 0, team: 1, firstDay: 2 } }, people);
  eq(out.records.length, 2); eq(out.records[0].date, '2026-12-01'); eq(out.records[1].date, '2026-12-03'); eq(out.records[1].dataStatus, 'TRUE_ZERO');
});

test('QA35', 'Formula-looking text is not evaluated (values parsed as numbers only)', () => {
  eq(H.aceHubParseValue_('=1+1').invalid, true); eq(H.aceHubParseValue_('฿1,250.50').value, 1250.5); eq(H.aceHubParseValue_('-').empty, true);
});

test('DATES', 'Date formats incl. Buddhist year and invalid dates', () => {
  eq(H.aceHubNormalizeDate_('2026-12-05'), '2026-12-05'); eq(H.aceHubNormalizeDate_('05/12/2569'), '2026-12-05');
  eq(H.aceHubNormalizeDate_('2026-02-30'), ''); eq(H.aceHubNormalizeDate_('hello'), '');
});

results.forEach(r => console.log(r.join('  ')));
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
