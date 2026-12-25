/* Integration tests: the profile window takes its totals from one shared index of Attendance_Logs
   (real Code.gs on the in-memory Sheets mock). Run: node tests/profile-speed.integration.js */
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(name, cond) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + name); }
const env = makeEnv({ repo: REPO }), s = env.ctx;
seed(env);
const admin = adminSession(env, 'admin', 'Super Admin');
const logs = env.db.getSheetByName('Attendance_Logs'), roster = env.db.getSheetByName('vj mc all');
const add = (id, name, date, hours, status, team) => logs.data.push([id, name, date, '18:00:00', '23:00:00', hours, status, '-', 'seed', '', team]);
// The same stage name in two teams, a row without a team, a row under the full name and hours that are not a number.
for (let d = 1; d <= 14; d++) add('X' + d, 'Mint', '2026-11-' + String(d).padStart(2, '0'), '4.5', d % 3 ? 'ปกติ' : 'สาย', d % 2 ? 'T-ACE' : 'T-STAR');
add('X20', 'Mint', '2026-11-20', '-', 'ปกติ', '');
add('X21', 'Full Mint', '2026-11-21', '3', 'สาย', 'T-ACE');

const h = roster.data[0], col = n => h.indexOf(n);
let same = true, people = 0;
roster.data.slice(1).forEach(function(row) {
  const who = { stage: row[col('STGE NAME')], team: row[col('TEAM')], id: row[col('EMPLOYEE ID')], full: row[col('NAME')] };
  const got = s.getMemberProfileDetails(who.stage, admin, who.team, who.id);
  const rows = s.getEmployeeAttendance(who.full, who.stage, null, admin, who.team);
  const late = rows.filter(l => l.status === 'สาย').length, hours = rows.reduce((sum, l) => sum + (parseFloat(l.workHours) || 0), 0);
  const pick = l => [l.date, l.timeIn, l.timeOut, l.workHours, l.status];
  people++;
  if (!got.success || JSON.stringify(got.stats) !== JSON.stringify({ totalDays: rows.length, normalDays: rows.length - late, lateDays: late, totalHours: hours.toFixed(1) }) ||
    JSON.stringify(got.recentLogs.map(pick)) !== JSON.stringify(rows.slice(0, 10).map(pick))) same = false;
});
check('Totals and last 10 scans equal the full attendance list for all ' + people + ' people', same && people > 5);

let reads = 0;
const range = logs.getRange;
logs.getRange = function() { reads++; return range.apply(logs, arguments); };
vmReset();
s.getMemberProfileDetails('Bow', admin, 'T-ACE', 'EMP0002');
check('The next profile does not read Attendance_Logs again', reads === 0);
const before = s.getMemberProfileDetails('Mint', admin, 'T-ACE', 'EMP0001').stats.totalDays;
add('X30', 'Mint', '2026-11-30', '5', 'ปกติ', 'T-ACE'); s.bumpDataVersion_();
check('A change made through the app shows at once', s.getMemberProfileDetails('Mint', admin, 'T-ACE', 'EMP0001').stats.totalDays === before + 1);
check('Employees cannot open it', s.getMemberProfileDetails('Mint', employeeSession(env, 'Mint', 'T-ACE', 'EMP0001'), 'T-ACE', 'EMP0001').success === false);

// Every server call is a new execution: forget what the last one kept in variables.
function vmReset() { s.ATTENDANCE_ROWS_MEMO_ = null; s.DATA_VERSION_MEMO_ = null; }
console.log(out.join('\n') + '\n\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
