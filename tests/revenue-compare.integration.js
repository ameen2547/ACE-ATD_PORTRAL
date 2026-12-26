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
  tab('MARCH 2026', [vj('T-ACE', 'Fah', { 1: 200, 9: 100 }), vj('Z-ACE', 'Achi', { 1: 50 }), vj('Z-ACE', 'Late', { 2: 5 })]),
  tab('JANUARY 2026', [vj('B - ACE', 'Fah', { 1: 100, 2: 100 }), vj('B - ACE', 'Achi', { 1: 40 }), vj('X-ACE', 'Twin', { 1: 7 }), vj('B-ACE', 'Twin', { 1: 3 })]),
  tab('FEBRUARY 2026', [vj('B-ACE', 'fah ', { 1: 100 }), vj('B-ACE', 'Achi', { 1: 0 }), vj('X-ACE', 'Twin', { 1: 10 })]),
  tab('APRIL 2026', [vj('T-ACE', 'Fah', { 1: 'OFF' })]));

const r = s.getRevenueCompare('', '', false, sa);
const who = n => r.people.filter(p => p.name.trim().toLowerCase() === n)[0];
check('Oldest month first, stops at the last month with an amount', r.success && r.months.map(m => m.month).join() === '2026-01,2026-02,2026-03', r.message || r.months);
check('Every month can be picked', r.available.join() === '2026-01,2026-02,2026-03,2026-04', r.available);
check('Month totals', r.months.map(m => m.total).join() === '250,110,355' && r.total === 715, r.months);
check('Teams and VJs both add up to the same total', r.teams.reduce((a, t) => a + t.total, 0) === 715 && r.people.reduce((a, p) => a + p.total, 0) === 715);
check('Team spelled in two ways is one team', r.teams.filter(t => /^B/.test(t.team)).length === 1 && r.teams.filter(t => /^B/.test(t.team))[0].values.join() === '243,100,0', r.teams);
check('Change from the month before', JSON.stringify(who('fah').mom) === '[null,-50,200]', who('fah'));
check('+100 after a month with nothing', JSON.stringify(who('achi').mom) === '[null,-100,100]', who('achi'));
check('Move found, a new spelling of the team is no move', who('fah').moves.length === 1 && who('fah').moves[0].from === 'B-ACE' && who('fah').moves[0].to === 'T-ACE' && who('fah').moves[0].month === '2026-03', who('fah').moves);
const twins = r.people.filter(p => p.name === 'Twin');
check('No ID and one name in two teams of a month: one VJ per team, no move', twins.length === 2 && twins.map(p => p.team + ' ' + p.values.join()).sort().join('|') === 'B-ACE 3,0,0|X-ACE 7,10,0' && !twins.some(p => p.moves.length || p.id), twins);
check('VJ carries the Employee ID of the roster', who('fah').id === 'EMP0003' && r.noId === r.people.filter(p => !p.id).length, [who('fah'), r.noId]);

const find = s.revenueIdFinder_([
  { employeeId: 'V1', stgeName: 'Neo', team: 'A-ACE', role: 'VJ' }, { employeeId: 'V2', stgeName: 'Same', team: 'A-ACE', role: 'VJ' }, { employeeId: 'V3', stgeName: 'Same', team: 'B-ACE', role: 'VJ', resigned: true },
  { employeeId: 'V4', stgeName: 'Kay', team: 'C-ACE', role: 'VJ' }, { employeeId: 'M1', stgeName: 'Kay', team: 'MC', role: 'MC' }], [{ employeeId: 'V1', oldName: 'Old' }, { employeeId: 'V2', oldName: 'Kay' }]);
const idOf = (n, t) => (find(n, t) || {}).id;
check('ID by name + team, then the only VJ of that name', idOf('same', 'B - ACE') === 'V3' && idOf('Kay', 'Z-ACE') === 'V4' && idOf('Kay', 'MC') === 'M1');
check('Two VJs of one name and an unknown team: no guess', idOf('Same', 'Z-ACE') === undefined && idOf('Nobody', 'A-ACE') === undefined);
const month = (m, rows) => ({ month: m, rows: rows.map(x => ({ name: x[0], team: x[1], days: [x[2]] })) });
const byId = s.buildRevenueCompare_([month('2026-01', [['Old', 'A-ACE', 5]]), month('2026-02', [['Neo', 'A-ACE', 6], ['Same', 'A-ACE', 1], ['Same', 'B-ACE', 2]]), month('2026-03', [['Neo', 'A-ACE', 1], ['Neo', 'B-ACE', 2]])], '2026-01', '2026-03', find);
const neo = byId.people.filter(p => p.id === 'V1');
check('Renamed VJ stays one person', neo.length === 1 && neo[0].name === 'Neo' && neo[0].values.join() === '5,6,3' && !neo[0].isNew, byId.people);
check('Two IDs of one name are two people', byId.people.filter(p => p.name === 'Same').length === 2);
check('Resigned in the roster is marked on that person only', byId.resigned === 1 && byId.people.filter(p => p.resigned).map(p => p.id).join() === 'V3', byId.people);
check('One ID in two teams of a month is reported', byId.notes.length === 1 && byId.notes[0].month === '2026-03' && !neo[0].moves.length, byId.notes);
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
