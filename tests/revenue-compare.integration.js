/* Several months side by side (เปรียบเทียบ KPI ย้อนหลัง): real Code.gs on the in-memory mock.
   Run: node tests/revenue-compare.integration.js */
const { makeEnv, adminSession, employeeSession, Sheet } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
function check(name, cond, detail) { (cond ? pass++ : fail++); console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (cond || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }

const env = makeEnv({ repo: REPO, props: { WORKGRID_SOURCE_ID: 'KPI' } });
const s = env.ctx;
seed(env);
const sa = adminSession(env, 'admin', 'Super Admin');
const emp = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');

const cells = o => Array.from({ length: 31 }, (_, i) => (o[i + 1] === undefined ? '' : o[i + 1]));
const vj = (team, name, o) => [team, '', '', '', name, ''].concat(cells(o));
const tab = (name, rows) => new Sheet(name, [['', '', '', '', '', ''].concat(Array.from({ length: 31 }, (_, i) => i + 1))].concat(rows));
env.addBook('KPI').sheets.push(
  tab('MARCH 2026', [vj('T-ACE', 'Mint', { 1: 200, 9: 100 }), vj('Z-ACE', 'Achi', { 1: 50 }), vj('Z-ACE', 'Late', { 2: 5 })]),
  tab('JANUARY 2026', [vj('B - ACE', 'Mint', { 1: 100, 2: 100 }), vj('B - ACE', 'Achi', { 1: 40 }), vj('X-ACE', 'Twin', { 1: 7 }), vj('B-ACE', 'Twin', { 1: 3 })]),
  tab('FEBRUARY 2026', [vj('B-ACE', 'mint ', { 1: 100 }), vj('B-ACE', 'Achi', { 1: 0 }), vj('X-ACE', 'Twin', { 1: 10 })]),
  tab('APRIL 2026', [vj('T-ACE', 'Mint', { 1: 'OFF' })]));

const r = s.getRevenueCompare('', '', false, sa);
const who = n => r.people.filter(p => p.name.trim().toLowerCase() === n)[0];
check('Oldest month first, stops at the last month with an amount', r.success && r.months.map(m => m.month).join() === '2026-01,2026-02,2026-03', r.message || r.months);
check('Every month can be picked', r.available.join() === '2026-01,2026-02,2026-03,2026-04', r.available);
check('Month totals', r.months.map(m => m.total).join() === '250,110,355' && r.total === 715, r.months);
check('Teams and VJs both add up to the same total', r.teams.reduce((a, t) => a + t.total, 0) === 715 && r.people.reduce((a, p) => a + p.total, 0) === 715);
check('Team spelled in two ways is one team', r.teams.filter(t => /^B/.test(t.team)).length === 1 && r.teams.filter(t => /^B/.test(t.team))[0].values.join() === '243,100,0', r.teams);
check('Change from the month before', JSON.stringify(who('mint').mom) === '[null,-50,200]', who('mint'));
check('+100 after a month with nothing', JSON.stringify(who('achi').mom) === '[null,-100,100]', who('achi'));
check('Move found, a new spelling of the team is no move', who('mint').moves.length === 1 && who('mint').moves[0].from === 'B-ACE' && who('mint').moves[0].to === 'T-ACE' && who('mint').moves[0].month === '2026-03', who('mint').moves);
check('Same name in two teams of one month: added up, reported, no move', who('twin').values.join() === '10,10,0' && !who('twin').moves.length && r.notes.length === 1 && r.notes[0].month === '2026-01', [who('twin'), r.notes]);
check('Cards count moves and new VJs', r.moved === 2 && r.fresh === 1 && who('late').isNew, [r.moved, r.fresh]);
check('Last day with an amount', r.months[2].lastDay === 9, r.months);

const part = s.getRevenueCompare('2026-03', '2026-02', false, sa);
check('Range typed the wrong way round is turned', part.success && part.from === '2026-02' && part.months.length === 2 && part.total === 465, part);
check('New VJ is judged over the whole sheet, not the range', part.fresh === 1);
const first = s.getRevenueCompare('2026-01', '2026-01', false, sa);
check('First month of the sheet: nobody is called new', first.success && first.fresh === 0 && first.moved === 0, first);
check('Employees, signed-out callers and bad months refused', !s.getRevenueCompare('', '', false, emp).success && !s.getRevenueCompare('', '', false, null).success && !s.getRevenueCompare('2026-13', '', false, sa).success);
check('Range without a tab', !s.getRevenueCompare('2020-01', '2020-02', false, sa).success);

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
