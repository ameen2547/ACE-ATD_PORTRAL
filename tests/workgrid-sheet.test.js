/* Monthly MC work schedule read from the ACE Content monthly tab (real Code.gs on the in-memory mock).
   Run: node tests/workgrid-sheet.test.js */
const { makeEnv, adminSession, employeeSession, Sheet } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }

const env = makeEnv({ repo: REPO, props: { WORKGRID_SOURCE_ID: 'KPI' } });
const s = env.ctx;
seed(env);
const roster = env.db.getSheetByName('vj mc all').data;
roster.push(['Full Cherlyn', 'Cherlyn', 'MC', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'MC-01'],
  ['Full Naphat', 'Naphat', 'MC', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'MC-02'],
  ['Full JyA', 'JyA', 'MC', 'MC', '2026-01-01', '', '1', '', '', 'Active', 'Active', 'MC-03']);
const sa = adminSession(env, 'admin', 'Super Admin');
const emp = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');

// December layout: A team, B shift, C days, D leave, E name, F total, G.. day 1..31
const days = n => Array.from({ length: n }, (_, i) => String(i + 1));
const dec = [[' 团播账号/Group LIVE Account', 'SHIFT', '', '', '', ''].concat(Array(31).fill('')),
  ['', '', '', '', '', ''].concat(days(31))];
const blank = () => Array(31).fill('');
const vjRow = (team, name) => [team, '23:00-08:00', '16', '1', name, '344,522'].concat(blank().map((x, i) => (i === 5 ? 'HOLIDAY' : i === 7 ? 'OFF' : i < 19 ? String(1000 + i) : '')));
const mcRow = (team, cells) => { const r = [team, '23:00-08:00', '0', '0', '', '0'].concat(blank()); Object.keys(cells).forEach(d => { r[5 + Number(d)] = cells[d]; }); return r; };
dec.push(vjRow('A - ACE', 'Kim'), vjRow('A - ACE', 'Bica'),
  mcRow('A - ACE', { 1: 'Cherlyn', 2: 'Cherlyn', 3: 'Cherlyn', 12: 'JyA', 19: 'Cherlyn' }),
  ['', '-', '30', '', 'TOTAL', '833,618'].concat(blank().map(() => '75,810')),
  vjRow('Z-ACE', 'Achi'),
  mcRow('', { 1: 'MC_naphat', 2: 'Meen / Jya', 3: 'Holiday', 6: '', 12: 'Cherlyn' }),
  ['', '-', '30', '', 'TOTAL', '1'].concat(blank()));
const book = env.addBook('KPI');
book.sheets.push(new Sheet('November 2026', [['x']]), new Sheet('DECEMBER 2026', dec));
// May layout: A team, B -, C shift, D -, E leave, F Name, G total, H.. days
const may = [['Team', '', 'SHIFT', '', 'วันลา', 'Name', ''].concat(Array(31).fill('')), ['', '', '', '', '', '', ''].concat(days(31)),
  ['101 - ACE', '', '', '3', '', 'Mina', '20125'].concat(blank()), ['101 - ACE', '', '', '', '', '', ''].concat(['Naphat', 'Naphat', 'OFF'].concat(Array(28).fill('')))];
book.sheets.push(new Sheet('MAY 2026', may));

// Pure parser
const p = s.parseMonthlyScheduleSheet_(dec, 31);
check('PARSE', 'Day columns found from the 1,2,3 header (day 1 = column G)', p.ok && p.dayCols[1] === 6 && p.dayCols[31] === 36 && p.nameCol === 4);
check('PARSE', 'Only MC rows read, VJ revenue / OFF / HOLIDAY ignored', p.assignments.every(a => !/^\d|OFF|HOLIDAY/i.test(a.name)) && !p.assignments.some(a => a.name === 'Kim'));
check('PARSE', 'Two MCs in one cell split ("Meen / Jya")', p.assignments.filter(a => a.day === 2 && a.team === 'Z-ACE').map(a => a.name).join(',') === 'Meen,Jya');
check('PARSE', 'MC row with empty team cell takes the block team', p.assignments.some(a => a.name === 'MC_naphat' && a.team === 'Z-ACE'));
const pm = s.parseMonthlyScheduleSheet_(may, 31);
check('PARSE', 'Older layout (Name header in F, days from H)', pm.ok && pm.nameCol === 5 && pm.dayCols[1] === 7 && pm.assignments.length === 2 && pm.assignments[0].team === '101 - ACE');
check('PARSE', 'No day header → not ok', !s.parseMonthlyScheduleSheet_([['a', 'b'], ['c', 'd']], 31).ok);
check('NAME', 'Spellings merge (MC_naphat = Naphat, Jya = JyA)', s.workGridNameKey_('MC_naphat') === s.workGridNameKey_('Naphat') && s.workGridNameKey_('Jya') === s.workGridNameKey_('JyA'));
check('TAB', 'Tab name variants', s.workGridMonthSheetMatch_('DECEMBER 2026', '2026-12') && s.workGridMonthSheetMatch_('November  2026 ', '2026-11') && s.workGridMonthSheetMatch_('Dec 2026', '2026-12') && !s.workGridMonthSheetMatch_('DECEMBER 2025', '2026-12'));

// RPC
let r = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', sa);
const row = n => r.rows.find(x => x.stgeName === n);
check('RPC', 'MC defaults to the sheet source', r.success && r.source === 'SHEET' && r.sheetName === 'DECEMBER 2026', r.message);
check('RPC', 'Cherlyn: worked days 1,2,3,12(Z),19 → 5, off until last filled day (2 of them holidays)', row('Cherlyn') && row('Cherlyn').workedDays === 5 && row('Cherlyn').offDays === 12 && row('Cherlyn').holidayDays === 2, JSON.stringify(row('Cherlyn')));
check('HOL', 'Holiday from the Holidays sheet (5th) and from the sheet HOLIDAY column (6th) shown as H', row('Cherlyn').days.split(',')[4] === 'H' && row('Cherlyn').days.split(',')[5] === 'H' && r.holidays.some(h => h.day === 6 && h.fromSheet) && r.holidays.some(h => h.day === 5 && h.name === 'วันพ่อ'));
check('RPC', 'Days after the last filled day are blank (not off)', row('Cherlyn') && row('Cherlyn').days.split(',')[19] === '' && r.countedDays === 19 && r.judgeUntil === '2026-12-19');
check('RPC', 'Per-day team shown', row('Cherlyn') && row('Cherlyn').dayTeams[0] === 'A - ACE' && row('Cherlyn').dayTeams[11] === 'Z-ACE');
check('RPC', 'Roster name used for MC_naphat, JyA merged across both spellings', row('Naphat') && row('Naphat').workedDays === 1 && row('JyA') && row('JyA').workedDays === 2 && !r.rows.some(x => /mc_/i.test(x.stgeName)));
check('RPC', 'Name not on roster still shown and flagged', row('Meen') && row('Meen').notOnRoster === true);
check('RPC', 'Roster MC with no assignment gets an all-off row', row('Nok') && row('Nok').workedDays === 0 && row('Nok').offDays + row('Nok').holidayDays === 19);
r = s.getMonthlyWorkGrid('2026-12', 'MC', 'Z-ACE', sa);
check('RPC', 'Team filter counts only that team\'s days', r.success && r.rows.find(x => x.stgeName === 'Cherlyn').workedDays === 1 && !r.rows.some(x => x.stgeName === 'Nok'));
r = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', sa, 'SCAN');
check('RPC', 'Scan source still available for MC', r.success && r.source === 'SCAN');
r = s.getMonthlyWorkGrid('2026-12', 'VJ', 'ALL', sa);
check('VJ', 'VJ defaults to scans + monthly sheet (AUTO)', r.success && r.source === 'AUTO' && r.rows.length > 0 && r.sheetName === 'DECEMBER 2026', r.message || r.source);
check('VJ', 'Sheet VJs not on the roster still listed (Kim, Achi)', r.rows.some(x => x.stgeName === 'Kim' && x.notOnRoster) && r.rows.some(x => x.stgeName === 'Achi'));
const kim = r.rows.find(x => x.stgeName === 'Kim');
check('VJ', 'Sheet VJ marks: revenue = W, OFF = O, HOLIDAY = H', kim && kim.days.split(',')[0] === 'W' && kim.days.split(',')[7] === 'O' && kim.days.split(',')[5] === 'H' && kim.days.split(',')[19] === '', kim && kim.days);
r = s.getMonthlyWorkGrid('2026-12', 'VJ', 'ALL', sa, 'SCAN');
check('VJ', 'Scan-only source still available', r.success && r.source === 'SCAN' && !r.rows.some(x => x.stgeName === 'Kim'));
r = s.getMonthlyWorkGrid('2026-12', 'VJ', 'A - ACE', sa, 'SHEET');
check('VJ', 'Sheet-only VJ with team filter', r.success && r.source === 'SHEET' && r.rows.length === 2 && r.rows.every(x => x.teams[0] === 'A - ACE'), r.message);
// No scan file for the month → everything from the sheet
const logsSheet = env.db.getSheetByName('Attendance_Logs');
const savedLogs = logsSheet.data.slice();
logsSheet.data = logsSheet.data.slice(0, 1);
s.bumpDataVersion_();
r = s.getMonthlyWorkGrid('2026-12', 'VJ', 'ALL', sa);
check('VJ', 'No scans this month → falls back to the monthly sheet', r.success && r.source === 'SHEET' && r.noScan && r.rows.find(x => x.stgeName === 'Kim').workedDays > 0, r.source);
logsSheet.data = savedLogs;
s.bumpDataVersion_();

// Edits and OT (not tied to a team)
let e = s.saveWorkGridCell('2026-12', 'MC', 'Cherlyn', 4, { status: 'W', otHours: 3, note: 'ช่วยทีม C' }, sa, '1.1.1.1');
check('EDIT', 'Admin saves a cell edit', e.success, e.message);
r = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', sa);
let ch = r.rows.find(x => x.stgeName === 'Cherlyn');
check('EDIT', 'Edit applied: day 4 worked, OT 3 h counted, flagged edited', ch.days.split(',')[3] === 'W' && ch.workedDays === 6 && ch.otHours === 3 && ch.otDays === 1 && ch.flags.split(',')[3] === 'e' && ch.edits[4].note === 'ช่วยทีม C' && ch.edits[4].base === 'O');
e = s.saveWorkGridCell('2026-12', 'MC', 'cherlyn', 4, { status: 'H', otHours: 0, note: '' }, sa, '1.1.1.1');
r = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', sa);
ch = r.rows.find(x => x.stgeName === 'Cherlyn');
check('EDIT', 'Same person/day updated in place (one row in the sheet)', env.db.getSheetByName('Workgrid_Edits').data.length === 2 && ch.days.split(',')[3] === 'H' && ch.otHours === 0);
e = s.saveWorkGridCell('2026-12', 'MC', 'Cherlyn', 4, { status: '', otHours: 0, note: '' }, sa, '1.1.1.1');
r = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', sa);
check('EDIT', 'Clearing removes the edit', env.db.getSheetByName('Workgrid_Edits').data.length === 1 && r.rows.find(x => x.stgeName === 'Cherlyn').days.split(',')[3] === 'O');
check('EDIT', 'Bad input refused', !s.saveWorkGridCell('2026-12', 'MC', 'Cherlyn', 40, {}, sa).success && !s.saveWorkGridCell('2026-12', 'MC', 'Cherlyn', 4, { status: 'X' }, sa).success && !s.saveWorkGridCell('2026-12', 'MC', 'Cherlyn', 4, { otHours: 30 }, sa).success);
check('EDIT', 'Employee cannot edit', !s.saveWorkGridCell('2026-12', 'MC', 'Cherlyn', 4, { status: 'W' }, emp).success);
// OT from the OT page counts by name in any team
env.db.sheets.push(new Sheet('Overtime_Logs', [['OTID', 'Date', 'Name', 'Team', 'StartTime', 'EndTime', 'BreakMinutes', 'Hours', 'Reason', 'Status', 'RecordedBy', 'RecordedAt', 'Role', 'CoverTeam'],
  ['OT-1', '2026-12-02', 'Cherlyn', 'MC', '08:00:00', '10:00:00', 0, '2.00', '', 'Approved', 'a', '', 'MC', ''],
  ['OT-2', '2026-12-03', 'Cherlyn', 'Other', '08:00:00', '09:00:00', 0, '1.00', '', 'Pending', 'a', '', 'MC', '']]));
s.bumpDataVersion_();
r = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', sa);
ch = r.rows.find(x => x.stgeName === 'Cherlyn');
check('OT', 'Approved OT log counted, pending shown but not counted', ch.otHours === 2 && ch.ot.split(',')[1] === '2' && ch.otLogs[3].pending === 1 && ch.otLogs[3].approved === 0);
r = s.getMonthlyWorkGrid('2026-12', 'VJ', 'ALL', sa, 'SCAN');
const bow = r.rows.find(x => x.stgeName === 'Bow');
check('OT', 'Work on a holiday counts as an OT day', bow && bow.flags.split(',')[4] === 'h' && bow.holidayWorkDays === 1 && bow.otDays >= 1);
r = s.getMonthlyWorkGrid('2026-05', 'MC', 'ALL', sa);
check('RPC', 'May layout works through the RPC', r.success && r.rows.find(x => x.stgeName === 'Naphat').workedDays === 2);
r = s.getMonthlyWorkGrid('2026-07', 'MC', 'ALL', sa);
check('RPC', 'Missing month tab → clear message', !r.success && /JULY 2026/.test(r.message));
r = s.getMonthlyWorkGrid('2026-12', 'MC', 'ALL', emp);
check('AUTH', 'Employee refused', !r.success);

// The employee's own schedule: only their row, same numbers as the admin page
const mine = (name, team, id, role, month) => s.getMyWorkGrid(month || '2026-12', employeeSession(env, name, team, id, role));
const adminRow = (role, pick) => s.getMonthlyWorkGrid('2026-12', role, 'ALL', sa).rows.find(pick);
s.saveWorkGridCell('2026-12', 'MC', 'Cherlyn', 4, { status: 'W', otHours: 0, note: 'บันทึกภายใน' }, sa, '1.1.1.1');
let my = mine('Cherlyn', 'MC', 'MC-01', 'MC');
let same = adminRow('MC', x => x.stgeName === 'Cherlyn');
check('MINE', 'MC sees own days, teams and OT as on the admin page', my.success && my.source === 'SHEET' && my.row.days === same.days && my.row.dayTeams[11] === 'Z-ACE' && my.row.otHours === same.otHours && my.row.workedDays === same.workedDays, my.message);
check('MINE', 'No other person, admin note, editor or workbook link in the answer', !/Naphat|JyA|Meen|บันทึกภายใน|spreadsheets/.test(JSON.stringify(my)) && !my.rows && !my.row.edits && !my.sourceUrl);
my = mine('Mint', 'T-STAR', 'EMP0004');
same = adminRow('VJ', x => x.employeeId === 'EMP0004');
check('MINE', 'Same stage name in two teams: own row by employee ID', my.success && my.row.teams.join() === same.teams.join() && my.row.teams.indexOf('T-ACE') < 0 && my.row.days === same.days);
my = mine('Fah', 'T-ACE', 'EMP0003');
check('MINE', 'Approved leave shown', my.success && my.row.days.split(',')[9] === 'L' && my.row.leaveDays === 1);
my = mine('Cherlyn', 'MC', 'MC-01', 'MC', '2026-07');
check('MINE', 'MC month without a sheet tab falls back to scans', my.success && my.source === 'SCAN', my.message);
check('MINE', 'Bad month, admin session and no session refused', !mine('Mint', 'T-ACE', 'EMP0001', 'VJ', '2026-13').success && !s.getMyWorkGrid('2026-12', sa).success && !s.getMyWorkGrid('2026-12', null).success);
check('MINE', 'Forged name in the request is ignored (server session decides)', s.getMyWorkGrid('2026-12', Object.assign({}, emp, { stgeName: 'Bow', employeeId: 'EMP0002' })).row.stgeName === 'Mint');
const srcBefore = JSON.stringify(book.sheets.map(x => x.data));
s.getMonthlyWorkGrid('2026-12', 'MC', 'T-ACE', sa);
check('SAFE', 'Source workbook is read-only', JSON.stringify(book.sheets.map(x => x.data)) === srcBefore);

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
