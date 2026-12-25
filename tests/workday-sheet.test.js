/* Working-day calculation from the monthly sheet (real Code.gs on the in-memory mock).
   Run: node tests/workday-sheet.test.js */
const { makeEnv, adminSession, employeeSession, Sheet } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }

const env = makeEnv({ repo: REPO, props: { WORKGRID_SOURCE_ID: 'KPI' } });
const s = env.ctx;
s.todayKey_ = () => '2026-12-25'; // the sheet below holds planned MC days after this date
seed(env);
const person = (name, team, role, id) => ['Full ' + name, name, team, role, '2026-01-01', '', '1', '', '', 'Active', 'Active', id];
env.db.getSheetByName('vj mc all').data.push(person('Cherlyn', 'MC', 'MC', 'MC-01'), person('Cee', 'T-ACE', 'MC', 'MC-02'), person('Cee', 'T-STAR', 'MC', 'MC-03'));
const sa = adminSession(env, 'admin', 'Super Admin');

const days = Array.from({ length: 31 }, (_, i) => String(i + 1));
const vj = (team, name, cells) => { const r = [team, '', '', '', name, '1'].concat(Array(31).fill('')); for (let d = 1; d <= 20; d++) r[5 + d] = '1000'; Object.keys(cells || {}).forEach(d => { r[5 + Number(d)] = cells[d]; }); return r; };
const mc = (team, cells) => { const r = [team, '', '', '', '', ''].concat(Array(31).fill('')); Object.keys(cells).forEach(d => { r[5 + Number(d)] = cells[d]; }); return r; };
const head = [['Group LIVE', 'SHIFT', '', '', '', ''].concat(Array(31).fill('')), ['', '', '', '', '', ''].concat(days)];
env.addBook('KPI').sheets.push(new Sheet('DECEMBER 2026', head.concat([
  // Mint: 3 OFF, 6 empty (Sunday), 7 leave text → 17 worked. Scans say 17 too (Mon–Sat 1–19), so make day 8 OFF as well → 16.
  vj('T-ACE', 'Mint', { 3: 'OFF', 6: '', 7: 'ลาป่วย', 8: 'OFF' }),
  vj('T-ACE', 'Fah', { 10: '', 11: '' }),
  mc('T-ACE', { 1: 'Cherlyn', 2: 'Cherlyn', 3: 'Cee', 4: 'Cee', 24: 'Cherlyn', 28: 'Cherlyn', 29: 'Cherlyn' }),
  ['', '', '', '', 'TOTAL', '1'].concat(Array(31).fill('')),
  vj('T-STAR', 'Mint', { 1: 'OFF' }),
  vj('T-STAR', 'Ghost', {}),
  mc('T-STAR', { 3: 'Cee', 5: 'Cee' })
])));
// Fah has no scan on the 11th, and the sheet cell is empty too.
const logs = env.db.getSheetByName('Attendance_Logs');
logs.data = logs.data.filter(l => !(l[1] === 'Fah' && l[2] === '2026-12-11') && !(l[1] === 'Mint' && l[10] === 'T-ACE' && l[2] === '2026-12-03'));
s.bumpDataVersion_();

let r = s.getWorkdayCalc('2026-12', 'ALL', sa);
const row = id => r.rows.find(x => x.employeeId === id);
check('CALC', 'Loads with the monthly tab named', r.success && r.sheetName === 'DECEMBER 2026' && r.sheetErrors.length === 0, r.message);
let mint = row('EMP0001');
check('CALC', 'VJ worked days from the sheet, scans kept beside them', mint.daySource === 'SHEET' && mint.calculatedDays === 16 && mint.finalDays === 16 && mint.scanDays === 16, JSON.stringify([mint.calculatedDays, mint.scanDays]));
check('CALC', 'OFF in the sheet without a scan is not an absence', mint.absentDays === 0);
check('CALC', 'Leave written in the sheet counts as leave', mint.leaveDays === 1 && mint.leaveByType.OTHER === 1);
check('CALC', 'Same stage name in another team keeps its own row', row('EMP0004').calculatedDays === 19);
const fah = row('EMP0003');
check('CALC', 'Approved leave counted once', fah.leaveDays === 1 && fah.leaveByType.SICK === 1 && !fah.leaveByType.OTHER, JSON.stringify(fah.leaveByType));
check('CALC', 'No scan and empty cell = absent', fah.absentDays === 1 && fah.calculatedDays === 18, JSON.stringify([fah.absentDays, fah.calculatedDays]));
check('CALC', 'Planned MC days after today are not counted', row('MC-01').calculatedDays === 3, String(row('MC-01').calculatedDays));
check('CALC', 'MC in two teams: each worked day counted in one entry only', row('MC-02').calculatedDays === 2 && row('MC-03').calculatedDays === 1, JSON.stringify([row('MC-02').calculatedDays, row('MC-03').calculatedDays]));
const bow = row('EMP0002');
check('FALLBACK', 'Not in the sheet → scans, marked', bow.daySource === 'SCAN' && bow.calculatedDays === bow.scanDays && bow.calculatedDays === 17 && r.scanRows > 0);
check('INFO', 'Sheet name missing from the roster is reported', r.unmatched.join() === 'Ghost (T-STAR)', r.unmatched.join());
check('INFO', 'Counted-until day is the earlier of sheet and scans', r.sheetUntil === '2026-12-20' && r.scanUntil === '2026-12-19' && r.judgeUntil === '2026-12-19', [r.sheetUntil, r.scanUntil, r.judgeUntil].join());

s.saveWorkGridCell('2026-12', 'VJ', 'Bow', 1, { status: 'O' }, sa);
s.saveWorkGridCell('2026-12', 'VJ', 'Fah', 11, { status: 'W' }, sa);
r = s.getWorkdayCalc('2026-12', 'ALL', sa);
check('EDIT', 'A correction on the schedule page counts here too', row('EMP0003').calculatedDays === 19 && row('EMP0003').absentDays === 0);
check('EDIT', 'Correcting someone outside the sheet leaves them on scans', row('EMP0002').daySource === 'SCAN' && row('EMP0002').calculatedDays === 17);
s.saveWorkdayOverrides('2026-12', [{ employeeId: 'EMP0001', stgeName: 'Mint', team: 'T-ACE', days: 12.5, note: 'x' }], sa);
r = s.getWorkdayCalc('2026-12', 'T-ACE', sa);
check('OVERRIDE', 'Typed-in days still win, team filter works', row('EMP0001').finalDays === 12.5 && row('EMP0001').calculatedDays === 16 && r.rows.every(x => x.team === 'T-ACE'));
r = s.getWorkdayCalc('2026-11', 'ALL', sa);
check('FALLBACK', 'Month without a tab → scans, with the reason', r.success && r.sheetUntil === '' && r.rows.every(x => x.daySource === 'SCAN') && /NOVEMBER 2026/.test(r.sheetErrors[0]), r.message);
check('AUTH', 'Employee refused', !s.getWorkdayCalc('2026-12', 'ALL', employeeSession(env, 'Mint', 'T-ACE', 'EMP0001')).success);

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
