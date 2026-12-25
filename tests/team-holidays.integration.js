/* Integration tests: holidays per team and where they show up (real .gs files on the in-memory Sheets mock).
   Run: node tests/team-holidays.integration.js */
const { makeEnv, adminSession, employeeSession, Sheet } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }

const env = makeEnv({ repo: REPO, props: { WORKGRID_SOURCE_ID: 'KPI' } });
const s = env.ctx;
s.todayKey_ = () => '2026-12-25';
seed(env);
env.db.getSheetByName('Holidays').data.length = 1; // without the seeded company holiday
const person = (name, team, role, id) => ['Full ' + name, name, team, role, '2026-01-01', '', '1', '', '', 'Active', 'Active', id];
env.db.getSheetByName('vj mc all').data.push(person('Cherlyn', 'MC', 'MC', 'MC-01'), person('Cee', 'T-ACE', 'MC', 'MC-02'));
const sa = adminSession(env, 'admin', 'Super Admin');
const mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');
const days = Array.from({ length: 31 }, (_, i) => String(i + 1));
const vj = (team, name, cells) => { const r = [team, '', '', '', name, '1'].concat(Array(31).fill('')); for (let d = 1; d <= 20; d++) r[5 + d] = '1000'; Object.keys(cells).forEach(d => { r[5 + Number(d)] = cells[d]; }); return r; };
const mc = (team, cells) => { const r = [team, '', '', '', '', ''].concat(Array(31).fill('')); Object.keys(cells).forEach(d => { r[5 + Number(d)] = cells[d]; }); return r; };
env.addBook('KPI').sheets.push(new Sheet('DECEMBER 2026', [
  ['Group LIVE', 'SHIFT', '', '', '', ''].concat(Array(31).fill('')), ['', '', '', '', '', ''].concat(days),
  vj('T-ACE', 'Mint', { 8: 'OFF' }),
  mc('T-ACE', { 1: 'Cherlyn', 9: 'Cee', 12: 'Cherlyn' }),
  ['', '', '', '', 'TOTAL', '1'].concat(Array(31).fill('')),
  vj('T-STAR', 'Mint', { 8: 'OFF' }),
  mc('T-STAR', { 2: 'Cherlyn', 3: 'Cee', 10: 'Cee', 20: 'Cee' })
]));
s.bumpDataVersion_();
const rowsOf = () => env.db.getSheetByName('Holidays') ? env.db.getSheetByName('Holidays').data.length - 1 : 0;
const team = name => s.getTeamHolidays('2026', sa).teams.find(t => t.team === name);

// Page data and saving
const first = s.getTeamHolidays('2026', sa);
check('PAGE', 'Every team listed with people and weekly work days', first.success && ['T-ACE', 'T-STAR'].every(n => first.teams.some(t => t.team === n && t.people > 0 && t.workDays)) && !first.teams.some(t => /^(ALL|DEFAULT)$/i.test(t.team)), JSON.stringify(first.teams.map(t => t.team)));
check('AUTH', 'Employees and visitors refused', [mint, null].every(u => !s.getTeamHolidays('2026', u).success && !s.saveTeamHolidays({ teams: ['T-ACE'], from: '2026-12-08', name: 'x' }, u, '').success && !s.deleteTeamHolidays({ team: 'T-ACE', from: '2026-12-08', name: 'x' }, u, '').success));
const bad = i => !s.saveTeamHolidays(Object.assign({ teams: ['T-ACE'], from: '2026-12-08', name: 'x' }, i), sa, '').success;
check('CHECK', 'No team, unknown team, no date, reversed range, long range, no name: nothing saved', bad({ teams: [] }) && bad({ teams: ['Nope'] }) && bad({ from: '' }) && bad({ to: '2026-12-07' }) && bad({ to: '2027-06-01' }) && bad({ name: ' ' }) && rowsOf() === 0);
const before = s.getMonthlyWorkGrid('2026-12', 'VJ', 'ALL', sa, 'SHEET');
let r = s.saveTeamHolidays({ teams: ['t-ace'], from: '2026-12-08', to: '2026-12-10', name: 'หยุดทีม' }, sa, '');
check('SAVE', 'Range saved for one team, with the team name as written in the settings', r.success && r.added === 3 && team('T-ACE').holidays.length === 3 && team('T-STAR').holidays.length === 0, r.message);
r = s.saveTeamHolidays({ teams: ['T-ACE', 'T-STAR'], from: '2026-12-10', to: '2026-12-11', name: 'สองทีม' }, sa, '');
check('SAVE', 'Several teams at once; days already set are skipped', r.success && r.added === 3 && r.skipped === 1, r.message);
s.deleteTeamHolidays({ team: 'T-ACE', from: '2026-12-10', to: '2026-12-11', name: 'สองทีม' }, sa, '');
check('DELETE', 'Only the named holiday of that team goes', team('T-ACE').holidays.map(h => h.date).join() === '2026-12-08,2026-12-09,2026-12-10' && team('T-STAR').holidays.length === 2);
s.deleteTeamHolidays({ team: 'T-STAR', from: '2026-12-10', to: '2026-12-11', name: 'สองทีม' }, sa, '');
check('OLD', 'The older holiday lists show the same rows', s.getHolidays('2026', sa).holidays.length === 3);

// Work schedule (T-ACE is off on 8, 9 and 10)
const vjGrid = s.getMonthlyWorkGrid('2026-12', 'VJ', 'ALL', sa, 'SHEET');
const mark = (row, d) => row.days.split(',')[d - 1], flag = (row, d) => row.flags.split(',')[d - 1];
const ace = vjGrid.rows.find(x => x.stgeName === 'Mint' && x.teams[0] === 'T-ACE'), star = vjGrid.rows.find(x => x.stgeName === 'Mint' && x.teams[0] === 'T-STAR');
check('GRID', 'OFF on the team holiday becomes H for that team only, at once', mark(before.rows.find(x => x.teams[0] === 'T-ACE' && x.stgeName === 'Mint'), 8) === 'O' && mark(ace, 8) === 'H' && mark(star, 8) === 'O');
check('GRID', 'Work on the team holiday is an OT day for that team only', flag(ace, 9) === 'h' && ace.otDays === 2 && star.otDays === 0 && ace.holidayNames[9] === 'หยุดทีม' && !star.holidayNames[9]);
let mcGrid = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', sa, 'SHEET');
const cee = () => mcGrid.rows.find(x => x.stgeName === 'Cee'), cher = () => mcGrid.rows.find(x => x.stgeName === 'Cherlyn');
check('MC', 'Home-team holiday: off = H, work (own or other team) = OT day', mark(cee(), 8) === 'H' && flag(cee(), 9) === 'h' && flag(cee(), 10) === 'h', cee().days);
check('MC', 'MC without a home team follows the teams of the month', mark(cher(), 8) === 'H');
s.saveTeamHolidays({ teams: ['T-STAR'], from: '2026-12-09', name: 'STAR' }, sa, '');
s.saveTeamHolidays({ teams: ['T-STAR'], from: '2026-12-12', name: 'STAR' }, sa, '');
s.saveTeamHolidays({ teams: ['T-STAR'], from: '2026-12-20', name: 'STAR' }, sa, '');
mcGrid = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', sa, 'SHEET');
check('MC', 'A team helped on another day does not give its holiday', mark(cee(), 12) === 'O' && flag(cher(), 12) === '' && cee().holidayNames[9] === 'หยุดทีม', JSON.stringify([cee().holidayNames, flag(cher(), 12)]));
check('MC', 'Work for a team on that team\'s holiday is an OT day', flag(cee(), 20) === 'h');

s.saveTeamHolidays({ teams: ['MC'], from: '2026-12-15', name: 'MC' }, sa, '');
const mcMark = src => { const g = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', sa, src); return n => g.rows.find(x => x.stgeName === n).holidayNames[15] || ''; };
check('MC', 'A holiday for team MC reaches the people on it, in both sources', ['SHEET', 'SCAN'].every(src => mcMark(src)('Cherlyn') === 'MC' && mcMark(src)('Cee') === ''));

// Employee page, absences, working days, leave
const mine = s.getMyWorkGrid('2026-12', mint);
check('EMP', 'Employee sees the holidays of their own team only; scanned work that day is an OT day', mine.holidays.map(h => h.day).join() === '8,9,10' && mine.row.flags.split(',')[7] === 'h', JSON.stringify(mine.holidays));
const calc = s.getWorkdayCalc('2026-12', 'ALL', sa).rows;
check('CALC', 'Working-day page counts the holiday for the team', calc.find(x => x.employeeId === 'EMP0001').holidayDays === 1 && calc.find(x => x.employeeId === 'EMP0001').absentDays === 0, JSON.stringify(calc.find(x => x.employeeId === 'EMP0001').holidayDays));
const ctx = s.leaveContext_(env.db);
const leave = t => s.countLeaveDays_({ employeeId: '', team: t }, '2026-12-08', '2026-12-08', 'FULL', ctx);
check('LEAVE', 'Leave on the team holiday uses no leave day', leave('T-ACE') === 0 && leave('T-STAR') === 1);

// MC queues
const avail = (members, teams, date) => s.aceSchedAvailability_(env.db, [{ personId: 'p', members: members, teams: teams, startDate: '' }], [date]).p[date];
const m = t => ({ employeeId: '', stgeName: 'Z', team: t });
check('QUEUE', 'Holiday of the only home team, with its name', avail([m('MC'), m('T-ACE')], ['T-ACE'], '2026-12-08').state === 'HOLIDAY' && avail([m('T-ACE')], ['T-ACE'], '2026-12-08').reason === 'หยุดทีม');
check('QUEUE', 'Two home teams: off only when both are', avail([m('T-ACE'), m('T-STAR')], ['T-ACE', 'T-STAR'], '2026-12-08').state === 'AVAILABLE' && avail([m('T-ACE'), m('T-STAR')], ['T-ACE', 'T-STAR'], '2026-12-09').state === 'HOLIDAY');

// All teams
r = s.saveTeamHolidays({ teams: ['ALL', 'T-ACE'], from: '2026-12-31', name: 'สิ้นปี' }, sa, '');
check('ALL', 'All teams = one row, and a team is not added on top', r.success && r.added === 1 && !s.saveTeamHolidays({ teams: ['T-ACE'], from: '2026-12-31', name: 'ซ้ำ' }, sa, '').success && s.getTeamHolidays('2026', sa).all.length === 1);
env.db.getSheetByName('Holidays').data.push(['2026-12-15', 'ทีมเก่า', 'T-OLD', '', '']);
check('PAGE', 'Holidays of a team that no longer exists still show', team('T-OLD').holidays.length === 1 && team('T-OLD').people === 0);

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
