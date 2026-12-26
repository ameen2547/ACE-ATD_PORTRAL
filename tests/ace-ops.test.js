/* Pure unit tests for Phase 5 rules (no Apps Script needed). Run: node tests/ace-ops.test.js */
const m = require('../AceOps.gs');
let pass = 0, fail = 0;
function check(name, cond, detail) { (cond ? pass++ : fail++); console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  [' + detail + ']' : '')); }
const E = ids => ids.map((id, i) => ({ entryId: id, name: id, status: 'ACTIVE', seed: i + 1 }));
const S = (id, round, points, status) => ({ entryId: id, round, points, status: status || 'ACTIVE' });

// QA33: total, tie broken by the highest single round
let rules = { rounds: 2, ranking: 'TOTAL', tieBreak: ['HIGHEST_ROUND'], topN: 3 };
let r = m.aceOpsRank_(rules, E(['A', 'B', 'C']), [S('A', 1, 10), S('A', 2, 10), S('B', 1, 15), S('B', 2, 5), S('C', 1, 5)], []);
check('QA33 total + highest-round tie-break', r.rows.map(x => x.entryId).join() === 'B,A,C' && r.rows[0].rank === 1 && r.rows[1].rank === 2 && !r.unresolvedTop);
// Unresolved tie with no tie-break rule
rules = { rounds: 1, ranking: 'TOTAL', tieBreak: [], topN: 3 };
r = m.aceOpsRank_(rules, E(['A', 'B', 'C']), [S('A', 1, 10), S('B', 1, 10), S('C', 1, 3)], []);
check('QA33 unbreakable tie → same rank + unresolved', r.rows[0].rank === 1 && r.rows[1].rank === 1 && r.unresolvedTop && r.rows[2].rank === 3);
r = m.aceOpsRank_(rules, E(['A', 'B', 'C']), [S('A', 1, 10), S('B', 1, 10), S('C', 1, 3)], ['B', 'A']);
check('Manual order settles the tie', r.rows.map(x => x.entryId).join() === 'B,A,C' && r.rows[1].rank === 2 && !r.unresolvedTop);
// Tie outside the prize places is not blocking
rules = { rounds: 1, ranking: 'TOTAL', tieBreak: [], topN: 1 };
r = m.aceOpsRank_(rules, E(['A', 'B', 'C']), [S('A', 1, 10), S('B', 1, 3), S('C', 1, 3)], []);
check('Tie below the prize places does not block', !r.unresolvedTop && r.rows[1].unresolved);
// Seed tie-break
rules = { rounds: 1, ranking: 'TOTAL', tieBreak: ['LOWER_SEED'], topN: 3 };
r = m.aceOpsRank_(rules, E(['A', 'B']), [S('A', 1, 5), S('B', 1, 5)], []);
check('Seed tie-break (lower seed wins)', r.rows[0].entryId === 'A' && r.rows[1].rank === 2);
// Round wins
rules = { rounds: 3, ranking: 'ROUND_WINS', tieBreak: ['TOTAL_POINTS'], topN: 3 };
r = m.aceOpsRank_(rules, E(['A', 'B']), [S('A', 1, 100), S('B', 1, 1), S('A', 2, 1), S('B', 2, 2), S('A', 3, 1), S('B', 3, 2)], []);
check('Round-wins ranking', r.rows[0].entryId === 'B' && r.rows[0].score === 2 && r.rows[1].score === 1);
// Pending / void ignored, bonus (round 0) counted in total
rules = { rounds: 1, ranking: 'TOTAL', tieBreak: [], topN: 3 };
r = m.aceOpsRank_(rules, E(['A', 'B']), [S('A', 1, 5), S('B', 1, 4), S('A', 1, 100, 'VOID'), S('B', 0, 50, 'PENDING'), S('B', 0, 2)], []);
check('Only ACTIVE lines count; bonus adds to total', r.rows[0].entryId === 'B' && r.rows[0].total === 6 && r.rows[0].bonus === 2);
// Withdrawn entry not ranked
r = m.aceOpsRank_(rules, [{ entryId: 'A', name: 'A', status: 'WITHDRAWN' }, { entryId: 'B', name: 'B', status: 'ACTIVE' }], [S('A', 1, 9), S('B', 1, 1)], []);
check('Withdrawn entry not ranked', r.rows.length === 1 && r.rows[0].entryId === 'B');

// QA31 booking clash
const bk = [{ bookingId: '1', itemId: 'X', qty: 2, startDate: '2026-12-01', endDate: '2026-12-03', status: 'BOOKED' },
  { bookingId: '2', itemId: 'X', qty: 1, startDate: '2026-12-05', endDate: '2026-12-05', status: 'CHECKED_OUT' },
  { bookingId: '3', itemId: 'X', qty: 9, startDate: '2026-12-01', endDate: '2026-12-31', status: 'RETURNED' },
  { bookingId: '4', itemId: 'Y', qty: 9, startDate: '2026-12-01', endDate: '2026-12-31', status: 'BOOKED' }];
check('QA31 peak overlap, not sum of separate days', m.aceOpsBookedQty_(bk, 'X', '2026-12-02', '2026-12-05', '') === 2);
check('QA31 returned / other items ignored', m.aceOpsBookedQty_(bk, 'X', '2026-12-04', '2026-12-04', '') === 0);
check('QA31 ignore own booking', m.aceOpsBookedQty_(bk, 'X', '2026-12-01', '2026-12-01', '1') === 0);

// Budget
const u = m.aceOpsBudgetUse_(100000, [{ requestId: 'a', status: 'APPROVED', totalMinor: 30000 }, { requestId: 'b', status: 'ORDERED', totalMinor: 10000 },
  { requestId: 'c', status: 'RECEIVED', totalMinor: 20000, actualMinor: 25000 }, { requestId: 'd', status: 'SUBMITTED', totalMinor: 99999 }, { requestId: 'e', status: 'REJECTED', totalMinor: 99999 }], '');
check('Budget: reserved + spent (actual) only', u.reservedMinor === 40000 && u.spentMinor === 25000 && u.availableMinor === 35000);

// Rubric
check('Rubric weighted total 0..100', m.aceOpsRubricTotal_([{ key: 'c1', weight: 2 }, { key: 'c2', weight: 1 }], { c1: 8, c2: 5 }) === 70);
check('Rubric missing / out of range → null', m.aceOpsRubricTotal_([{ key: 'c1', weight: 1 }], { c1: 11 }) === null && m.aceOpsRubricTotal_([], {}) === null);
check('Rubric clean rejects bad weight', m.aceOpsCleanRubric_([{ label: 'a', weight: 0 }]) === null && m.aceOpsCleanRubric_([{ label: 'a', weight: 5 }])[0].key === 'c1');

// Items / money in minor units
const it = m.aceOpsCleanItems_([{ name: 'ไฟ', qty: 3, unit: '0.1' }, { name: 'ขาตั้ง', qty: 1, unit: '1,250.50' }]);
check('Purchase items to satang without float drift', it && it.totalMinor === 30 + 125050);
check('Negative price refused', m.aceOpsCleanItems_([{ name: 'x', qty: 1, unit: '-1' }]) === null);

// Rules cleaning / transitions / CSV
check('PK rules need rounds, ranking and unit', m.aceOpsCleanPkRules_({ rounds: 3, ranking: 'TOTAL' }) === null && m.aceOpsCleanPkRules_({ rounds: 3, ranking: 'TOTAL', scoreUnit: 'เพชร' }).rounds === 3);
check('PK transitions', m.aceOpsCanPk_('DRAFT', 'CONFIRM') && !m.aceOpsCanPk_('DRAFT', 'START') && !m.aceOpsCanPk_('ANNOUNCED', 'CANCEL') && m.aceOpsCanPk_('FINAL', 'REOPEN'));
const p = m.aceOpsParseScoreLines_('รอบ,ชื่อ,คะแนน\n1,Mint,1200\n2\tBow\t3,400\n9,X,1\nabc', 2);
check('CSV/TSV score lines parsed, bad lines reported', p.ok.length === 2 && p.ok[1].points === 3400 && p.bad.length === 2, JSON.stringify(p));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
