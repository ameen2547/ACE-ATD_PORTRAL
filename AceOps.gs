/**
 * =====================================================================================
 * ACE OPERATIONS HUB V2.1 — Phase 5 module: PK & Events, Recruitment, Assets & Uniforms,
 * Procurement & Budget
 * Backend Script: AceOps.gs (a separate file next to Code.gs and the other Ace*.gs modules)
 * =====================================================================================
 *
 * Rules this module follows (Master Prompt sections 11, 12, 13, 16 and QA27/QA31/QA33/QA35):
 * - It never renames, rewrites or deletes an existing sheet, column, function or trigger.
 *   It adds its own ACE_PK_*, ACE_RC_*, ACE_AS_* and ACE_BUY_* sheets only, created on first use.
 * - Everything is behind its own feature flag (ACE_HUB_FLAGS.ops), off until the owner turns it on.
 * - PK rules, prizes, scoring rubrics, budgets and prices are never guessed: the organiser types
 *   them and confirms them before they are used. Bonus points and score adjustments wait for a
 *   second person to approve them.
 * - Hiring decisions are made by a person with a written reason. Nothing here decides who is hired.
 *   A hired candidate becomes an employee only when HR presses the button for it; that goes through the
 *   same function as adding an employee by hand, so the source spreadsheet stays the master list.
 * - A uniform or asset can never be booked twice for the same days, stock never goes below zero,
 *   and a budget can never be approved past what is left (QA31).
 * - Every change is written to ACE_AUDIT_LOG with a correlation id.
 *
 * Setup (owner, once, in the Apps Script editor): choose aceSetupOps and press Run.
 * Pilot: set ACE_HUB_FLAGS.ops to a list of usernames / stage names in Script Properties.
 * Rollback: run aceDisableOps (the menu disappears after a reload; data stays).
 */

var ACE_OPS_VERSION = '1.0.0';
var ACE_OPS_SETTINGS_KEY = 'ACE_OPS_SETTINGS';
var ACE_OPS_SHEETS = {
  PK_EVENTS: 'ACE_PK_EVENTS', PK_ENTRIES: 'ACE_PK_ENTRIES', PK_SCORES: 'ACE_PK_SCORES',
  RC_CANDIDATES: 'ACE_RC_CANDIDATES', RC_SCORES: 'ACE_RC_SCORES',
  AS_ITEMS: 'ACE_AS_ITEMS', AS_BOOKINGS: 'ACE_AS_BOOKINGS', AS_MOVES: 'ACE_AS_MOVES',
  BUY_BUDGETS: 'ACE_BUY_BUDGETS', BUY_REQUESTS: 'ACE_BUY_REQUESTS'
};
var ACE_OPS_HEADERS = {
  ACE_PK_EVENTS: ['EventID', 'Name', 'Format', 'Status', 'Rules', 'Prizes', 'StartDate', 'EndDate', 'Version', 'ManualOrder', 'Results',
    'ConfirmedBy', 'ConfirmedAt', 'AnnouncedBy', 'AnnouncedAt', 'Note', 'CreatedAt', 'CreatedBy', 'UpdatedAt'],
  ACE_PK_ENTRIES: ['EntryID', 'EventID', 'Kind', 'PersonKey', 'Name', 'Team', 'Seed', 'Status', 'CreatedAt', 'CreatedBy'],
  ACE_PK_SCORES: ['ScoreID', 'EventID', 'Round', 'EntryID', 'Points', 'Source', 'Status', 'Reason', 'CreatedAt', 'CreatedBy',
    'DecidedAt', 'DecidedBy', 'DecisionNote'],
  ACE_RC_CANDIDATES: ['CandidateID', 'Name', 'StageName', 'Phone', 'Contact', 'Position', 'Source', 'ReferredBy', 'Stage', 'AuditionAt',
    'Note', 'Consent', 'Version', 'CreatedAt', 'CreatedBy', 'UpdatedAt', 'DecisionBy', 'DecisionAt', 'DecisionReason', 'PurgedAt',
    'ApplyCode', 'LineUserId', 'LineName', 'LineAt', 'Details', 'Files', 'Audition', 'Channel', 'EmployeeID'],
  ACE_RC_SCORES: ['ScoreID', 'CandidateID', 'Judge', 'Scores', 'Total', 'Comment', 'RubricVersion', 'CreatedAt', 'UpdatedAt'],
  ACE_AS_ITEMS: ['ItemID', 'Code', 'Kind', 'Name', 'Category', 'Size', 'Qty', 'Condition', 'Location', 'Status', 'Note', 'CreatedAt', 'CreatedBy', 'UpdatedAt'],
  ACE_AS_BOOKINGS: ['BookingID', 'ItemID', 'Qty', 'PersonKey', 'PersonName', 'Team', 'StartDate', 'EndDate', 'Status', 'Purpose',
    'CreatedAt', 'CreatedBy', 'CheckoutAt', 'CheckoutBy', 'ReturnAt', 'ReturnBy', 'ReturnCondition', 'Note', 'IdemKey'],
  ACE_AS_MOVES: ['MoveID', 'ItemID', 'Action', 'QtyDelta', 'Detail', 'At', 'By'],
  ACE_BUY_BUDGETS: ['BudgetID', 'Department', 'Month', 'AmountMinor', 'Note', 'Status', 'CreatedAt', 'CreatedBy', 'UpdatedAt'],
  ACE_BUY_REQUESTS: ['RequestID', 'Department', 'Month', 'Title', 'Items', 'TotalMinor', 'Vendor', 'Status', 'PoNumber', 'Version',
    'RequestedBy', 'RequestedAt', 'DecidedBy', 'DecidedAt', 'Reason', 'ReceivedBy', 'ReceivedAt', 'ReceivedNote', 'ActualMinor', 'IdemKey', 'UpdatedAt']
};

// Deny by default. Admins get rights only when a Super Admin names them in the settings.
var ACE_OPS_SUPER_PERMS = ['ops.view', 'ops.pk', 'ops.pk.approve', 'ops.recruit', 'ops.recruit.decide', 'ops.assets', 'ops.buy', 'ops.buy.approve',
  'ops.budget', 'ops.settings', 'hub.flags'];
var ACE_OPS_STAFF_ROLES = {
  pk: ['ops.view', 'ops.pk'],
  pkApprove: ['ops.view', 'ops.pk', 'ops.pk.approve'],
  recruit: ['ops.view', 'ops.recruit'],
  recruitDecide: ['ops.view', 'ops.recruit', 'ops.recruit.decide'],
  assets: ['ops.view', 'ops.assets'],
  buy: ['ops.view', 'ops.buy'],
  buyApprove: ['ops.view', 'ops.buy', 'ops.buy.approve']
};
var ACE_OPS_STAFF_LABELS = { pk: 'จัด PK', pkApprove: 'อนุมัติคะแนน PK', recruit: 'สรรหา', recruitDecide: 'ตัดสินผลสรรหา', assets: 'ชุด & ทรัพย์สิน',
  buy: 'ขอซื้อ', buyApprove: 'อนุมัติการซื้อ' };
var ACE_OPS_DEFAULT_SETTINGS = {
  staff: {},            // { adminUsername: ['pk' | 'recruit' | ...] }
  retentionDays: 180,   // candidate contact details are cleared this many days after a rejection
  staleDays: 30,        // an undecided application untouched for this long is pointed out to recruiters
  rubric: [],           // [{ key, label, weight }] typed by the recruitment team, never guessed
  rubricVersion: 0,
  // Public application form (AceApply.gs). Closed until a Super Admin opens it.
  applyForm: { open: false, positions: ['VJ', 'MC'], intro: '', nextSteps: '', questions: [] },
  departments: [],      // names used for budgets and purchase requests
  currency: 'THB'
};

var ACE_PK_STATUS = { DRAFT: 'ร่าง', CONFIRMED: 'ยืนยันกติกาแล้ว', LIVE: 'กำลังแข่ง', FINAL: 'ปิดคะแนนแล้ว', ANNOUNCED: 'ประกาศผลแล้ว', CANCELLED: 'ยกเลิก' };
var ACE_PK_TRANSITIONS = {
  CONFIRM: { from: ['DRAFT'], to: 'CONFIRMED', perm: 'ops.pk.approve' },
  START: { from: ['CONFIRMED'], to: 'LIVE', perm: 'ops.pk' },
  FINALIZE: { from: ['LIVE'], to: 'FINAL', perm: 'ops.pk' },
  REOPEN: { from: ['FINAL'], to: 'LIVE', perm: 'ops.pk.approve', reason: true },
  ANNOUNCE: { from: ['FINAL'], to: 'ANNOUNCED', perm: 'ops.pk.approve' },
  CANCEL: { from: ['DRAFT', 'CONFIRMED', 'LIVE', 'FINAL'], to: 'CANCELLED', perm: 'ops.pk.approve', reason: true }
};
var ACE_PK_RANKINGS = { TOTAL: 'รวมคะแนนทุกรอบ', ROUND_WINS: 'นับรอบที่ชนะ (คะแนนสูงสุดของรอบ)' };
var ACE_PK_TIEBREAKS = { HIGHEST_ROUND: 'คะแนนรอบเดียวสูงสุด', MOST_ROUND_WINS: 'ชนะหลายรอบกว่า', TOTAL_POINTS: 'คะแนนรวมมากกว่า', LOWER_SEED: 'ลำดับ seed ดีกว่า' };
var ACE_RC_STAGES = { APPLIED: 'สมัครแล้ว', SCREENING: 'คัดกรอง', AUDITION: 'นัดออดิชัน', EVALUATED: 'ประเมินแล้ว', OFFER: 'เสนอรับเข้า',
  HIRED: 'รับเข้าทำงาน', REJECTED: 'ไม่ผ่าน', WITHDRAWN: 'ถอนตัว' };
var ACE_RC_DECISIONS = ['OFFER', 'HIRED', 'REJECTED'];
var ACE_AS_CONDITIONS = { GOOD: 'ดี', FAIR: 'พอใช้', DAMAGED: 'ชำรุด', IN_REPAIR: 'ส่งซ่อม', LAUNDRY: 'ส่งซัก', LOST: 'สูญหาย' };
var ACE_AS_UNAVAILABLE = ['IN_REPAIR', 'LOST'];
var ACE_BUY_STATUS = { SUBMITTED: 'รออนุมัติ', APPROVED: 'อนุมัติแล้ว', ORDERED: 'สั่งซื้อแล้ว', RECEIVED: 'รับของแล้ว', REJECTED: 'ไม่อนุมัติ', CANCELLED: 'ยกเลิก' };

/* ============================== PURE (unit tested) ============================== */

function aceOpsNum_(v) { var n = Number(String(v == null ? '' : v).replace(/,/g, '').trim()); return String(v == null ? '' : v).trim() === '' || !isFinite(n) ? null : n; }
function aceOpsToMinor_(v) { var n = aceOpsNum_(v); return n === null ? null : Math.round(n * 100); }
function aceOpsDateOk_(d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')); }
function aceOpsMonthOk_(m) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || '')); }
function aceOpsOverlap_(aStart, aEnd, bStart, bEnd) { return aStart <= bEnd && bStart <= aEnd; }

// Rules typed by the organiser, cleaned. Returns null when something needed is missing.
function aceOpsCleanPkRules_(r) {
  var x = r || {};
  var rounds = Math.round(Number(x.rounds));
  if (!(rounds >= 1 && rounds <= 50)) return null;
  var ranking = ACE_PK_RANKINGS[x.ranking] ? x.ranking : null;
  if (!ranking) return null;
  var tie = (Array.isArray(x.tieBreak) ? x.tieBreak : []).filter(function(t, i, a) { return ACE_PK_TIEBREAKS[t] && a.indexOf(t) === i; });
  var topN = Math.round(Number(x.topN) || 0);
  var unit = String(x.scoreUnit || '').trim().slice(0, 30);
  if (!unit) return null;
  return { rounds: rounds, ranking: ranking, tieBreak: tie, topN: topN > 0 && topN <= 100 ? topN : 3, scoreUnit: unit,
    bonusNote: String(x.bonusNote || '').slice(0, 300) };
}

// Ranks the entries of one event from its ACTIVE score lines (QA33).
// Returns rows in order with rank (ties share a rank only when every tie-break is equal) and
// unresolved = true for ties that the organiser must settle with a manual order.
function aceOpsRank_(rules, entries, scores, manualOrder) {
  var active = entries.filter(function(e) { return e.status !== 'WITHDRAWN'; });
  var byId = {};
  active.forEach(function(e) { byId[e.entryId] = { entryId: e.entryId, name: e.name, team: e.team, seed: Number(e.seed) || 9999, total: 0, rounds: {}, best: 0, wins: 0, bonus: 0 }; });
  scores.forEach(function(s) {
    if (s.status !== 'ACTIVE' || !byId[s.entryId]) return;
    var row = byId[s.entryId];
    row.total += s.points;
    var r = Number(s.round) || 0;
    if (r > 0) row.rounds[r] = (row.rounds[r] || 0) + s.points;
    else row.bonus += s.points;
  });
  var rows = Object.keys(byId).map(function(k) { return byId[k]; });
  for (var r = 1; r <= rules.rounds; r++) {
    var top = null;
    rows.forEach(function(x) { if (x.rounds[r] !== undefined && (top === null || x.rounds[r] > top)) top = x.rounds[r]; });
    if (top !== null) rows.forEach(function(x) { if (x.rounds[r] === top) x.wins++; });
  }
  rows.forEach(function(x) {
    Object.keys(x.rounds).forEach(function(k) { if (x.rounds[k] > x.best) x.best = x.rounds[k]; });
    x.total = Math.round(x.total * 100) / 100;
    x.score = rules.ranking === 'ROUND_WINS' ? x.wins : x.total;
  });
  var keyFor = function(x, t) {
    if (t === 'HIGHEST_ROUND') return x.best;
    if (t === 'MOST_ROUND_WINS') return x.wins;
    if (t === 'TOTAL_POINTS') return x.total;
    if (t === 'LOWER_SEED') return -x.seed;
    return 0;
  };
  var cmp = function(a, b) {
    if (b.score !== a.score) return b.score - a.score;
    for (var i = 0; i < rules.tieBreak.length; i++) {
      var d = keyFor(b, rules.tieBreak[i]) - keyFor(a, rules.tieBreak[i]);
      if (d) return d;
    }
    return 0;
  };
  var manual = Array.isArray(manualOrder) ? manualOrder : [];
  rows.sort(function(a, b) {
    var c = cmp(a, b);
    if (c) return c;
    var ia = manual.indexOf(a.entryId), ib = manual.indexOf(b.entryId);
    if (ia >= 0 && ib >= 0) return ia - ib;
    return String(a.name).localeCompare(String(b.name));
  });
  for (var i = 0; i < rows.length; i++) {
    var prev = rows[i - 1];
    var tiedWithPrev = prev && cmp(prev, rows[i]) === 0;
    var settled = tiedWithPrev && manual.indexOf(prev.entryId) >= 0 && manual.indexOf(rows[i].entryId) >= 0;
    rows[i].rank = tiedWithPrev && !settled ? prev.rank : i + 1;
    rows[i].unresolved = false;
    if (tiedWithPrev && !settled) { rows[i].unresolved = true; prev.unresolved = true; }
  }
  var unresolvedTop = rows.some(function(x) { return x.unresolved && x.rank <= rules.topN; });
  return { rows: rows, unresolvedTop: unresolvedTop };
}

// Units of an item already promised on any of the days start..end (QA31).
function aceOpsBookedQty_(bookings, itemId, start, end, ignoreId) {
  // The peak over the range matters, not the sum: two one-day bookings on different days do not clash.
  var relevant = bookings.filter(function(b) {
    return b.itemId === itemId && b.bookingId !== ignoreId && (b.status === 'BOOKED' || b.status === 'CHECKED_OUT') && aceOpsOverlap_(b.startDate, b.endDate, start, end);
  });
  var days = {};
  relevant.forEach(function(b) {
    var a = b.startDate > start ? b.startDate : start, z = b.endDate < end ? b.endDate : end;
    var d = new Date(a + 'T00:00:00Z'), stop = new Date(z + 'T00:00:00Z');
    var guard = 0;
    while (d <= stop && guard++ < 400) {
      var k = d.toISOString().slice(0, 10);
      days[k] = (days[k] || 0) + b.qty;
      d.setUTCDate(d.getUTCDate() + 1);
    }
  });
  var peak = 0;
  Object.keys(days).forEach(function(k) { if (days[k] > peak) peak = days[k]; });
  return peak;
}

// Budget use of one department-month: reserved (approved / ordered) and spent (received).
function aceOpsBudgetUse_(amountMinor, requests, ignoreId) {
  var reserved = 0, spent = 0;
  requests.forEach(function(r) {
    if (r.requestId === ignoreId) return;
    if (r.status === 'APPROVED' || r.status === 'ORDERED') reserved += r.totalMinor;
    if (r.status === 'RECEIVED') spent += (r.actualMinor || r.totalMinor);
  });
  return { amountMinor: amountMinor, reservedMinor: reserved, spentMinor: spent, availableMinor: amountMinor - reserved - spent };
}

// Weighted rubric total on a 0..100 scale. Each criterion is scored 1..10.
function aceOpsRubricTotal_(rubric, scores) {
  if (!rubric || !rubric.length) return null;
  var wsum = 0, acc = 0;
  for (var i = 0; i < rubric.length; i++) {
    var c = rubric[i];
    var v = Number((scores || {})[c.key]);
    if (!(v >= 1 && v <= 10)) return null;
    wsum += c.weight; acc += v * c.weight;
  }
  return wsum ? Math.round(acc / wsum * 10 * 10) / 10 : null;
}

function aceOpsCleanRubric_(list) {
  if (!Array.isArray(list) || !list.length || list.length > 20) return null;
  var out = [], keys = {};
  for (var i = 0; i < list.length; i++) {
    var label = String(list[i].label || '').trim().slice(0, 60);
    var weight = Number(list[i].weight);
    if (!label || !(weight > 0 && weight <= 100)) return null;
    var key = 'c' + (i + 1);
    if (keys[key]) return null;
    keys[key] = 1;
    out.push({ key: key, label: label, weight: weight });
  }
  return out;
}

function aceOpsCleanItems_(items) {
  if (!Array.isArray(items) || !items.length || items.length > 50) return null;
  var out = [], total = 0;
  for (var i = 0; i < items.length; i++) {
    var name = String(items[i].name || '').trim().slice(0, 120);
    var qty = Number(items[i].qty), unit = aceOpsToMinor_(items[i].unit);
    if (!name || !(qty > 0 && qty <= 100000) || unit === null || unit < 0 || unit > 100000000) return null;
    var line = Math.round(qty * unit);
    out.push({ name: name, qty: qty, unitMinor: unit, lineMinor: line });
    total += line;
  }
  return { items: out, totalMinor: total };
}

function aceOpsCanPk_(status, action) { var t = ACE_PK_TRANSITIONS[action]; return !!t && t.from.indexOf(status) >= 0; }

// Turns pasted CSV / TSV lines "round, name, points" into rows. Bad lines are returned separately.
function aceOpsParseScoreLines_(text, rounds) {
  var ok = [], bad = [];
  String(text || '').split(/\r?\n/).forEach(function(line, i) {
    var t = line.trim();
    if (!t) return;
    var parts = (t.indexOf('\t') >= 0 ? t.split('\t') : t.split(',')).map(function(x) { return x.trim(); });
    if (i === 0 && !/^\d+$/.test(parts[0])) return; // header line
    var round = Number(parts[0]), points = aceOpsNum_(parts[2]);
    if (parts.length < 3 || !(round >= 1 && round <= rounds) || !parts[1] || points === null) { bad.push({ line: i + 1, text: t.slice(0, 80) }); return; }
    ok.push({ line: i + 1, round: round, name: parts[1], points: points });
  });
  return { ok: ok, bad: bad };
}

/* ============================== SERVER HELPERS ============================== */

function aceOpsInit_() { aceHubRegisterHeaders_(ACE_OPS_HEADERS); }
function aceOpsText_(v) { return String(v == null ? '' : v).replace(/^'/, ''); }
function aceOpsJson_(v, fb) { try { var x = JSON.parse(aceOpsText_(v)); return x === null || x === undefined ? fb : x; } catch (e) { return fb; } }
function aceOpsLower_(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
function aceOpsNewId_(p) { return p + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase(); }
function aceOpsToday_() { return Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd'); }

function aceOpsSettings_() {
  var saved = aceHubReadJsonProp_(ACE_OPS_SETTINGS_KEY, {});
  var s = JSON.parse(JSON.stringify(ACE_OPS_DEFAULT_SETTINGS));
  if (saved.staff && typeof saved.staff === 'object') {
    Object.keys(saved.staff).forEach(function(u) {
      var roles = (Array.isArray(saved.staff[u]) ? saved.staff[u] : []).filter(function(r) { return ACE_OPS_STAFF_ROLES[r]; });
      if (roles.length) s.staff[aceOpsLower_(u)] = roles;
    });
  }
  var days = Math.round(Number(saved.retentionDays));
  if (days >= 30 && days <= 3650) s.retentionDays = days;
  var stale = Math.round(Number(saved.staleDays));
  if (stale >= 7 && stale <= 365) s.staleDays = stale;
  if (Array.isArray(saved.rubric)) s.rubric = aceOpsCleanRubric_(saved.rubric) || [];
  s.rubricVersion = Number(saved.rubricVersion) || 0;
  if (Array.isArray(saved.departments)) s.departments = saved.departments.map(String).filter(Boolean).slice(0, 50);
  if (/^[A-Z]{3}$/.test(String(saved.currency || ''))) s.currency = saved.currency;
  s.applyForm = aceOpsCleanApplyForm_(saved.applyForm) || s.applyForm;
  return s;
}

function aceOpsCleanApplyForm_(f) {
  if (!f || typeof f !== 'object') return null;
  var positions = ['VJ', 'MC', 'OTHER'].filter(function(p) { return Array.isArray(f.positions) && f.positions.indexOf(p) >= 0; });
  if (!positions.length) return null;
  var questions = [];
  (Array.isArray(f.questions) ? f.questions : []).forEach(function(q) { var t = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (t && questions.indexOf(t) < 0 && questions.length < 8) questions.push(t); });
  return { open: f.open === true, questions: questions, positions: positions, intro: String(f.intro || '').trim().slice(0, 600), nextSteps: String(f.nextSteps || '').trim().slice(0, 600) };
}

function aceOpsFlagOn_(session) {
  var f = aceHubFlags_().ops;
  if (f === true) return true;
  // HR accounts are made for recruitment, so they do not also have to be named in a pilot list.
  if (session && session.userType === 'Admin' && isHrRole_(session.role)) return aceHubFlagAnyOn_('ops');
  if (!Array.isArray(f) || !session) return false;
  var names = [session.username, session.stgeName, session.employeeId].map(aceOpsLower_).filter(Boolean);
  return f.some(function(u) { return names.indexOf(aceOpsLower_(u)) >= 0; });
}

function aceOpsPermsFor_(session) {
  if (!session) return [];
  if (session.userType !== 'Admin') return ['ops.self'];
  if (session.role === 'Super Admin') return ACE_OPS_SUPER_PERMS.slice();
  var perms = session.role === HR_ROLE_ ? ACE_OPS_STAFF_ROLES.recruitDecide.slice() : session.role === RECRUITER_ROLE_ ? ACE_OPS_STAFF_ROLES.recruit.slice() : [];
  // Extra staff rights belong to Admin accounts; a name left in that list gives HR accounts nothing more.
  if (session.role !== 'Admin') return perms;
  (aceOpsSettings_().staff[aceOpsLower_(session.username)] || []).forEach(function(r) {
    (ACE_OPS_STAFF_ROLES[r] || []).forEach(function(p) { if (perms.indexOf(p) < 0) perms.push(p); });
  });
  return perms;
}

function aceOpsRun_(clientUser, permission, fn, options) {
  aceOpsInit_();
  var opts = options || {};
  var cid = aceHubCorrelationId_();
  var session = getAuthenticatedSession_(clientUser);
  if (!session || (session.userType === 'Admin' && session.role !== 'Admin' && session.role !== 'Super Admin' && !isHrRole_(session.role)) || (session.userType !== 'Admin' && session.userType !== 'Employee')) {
    return aceHubErr_('UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบอีกครั้ง', cid);
  }
  CURRENT_ACTOR_ = String(session.name || session.username || session.stgeName || '');
  if (!opts.ignoreFlag && !aceOpsFlagOn_(session)) return aceHubErr_('FEATURE_DISABLED', 'ระบบนี้ยังไม่เปิดใช้งานสำหรับบัญชีนี้', cid);
  var perms = aceOpsPermsFor_(session);
  if (permission && perms.indexOf(permission) < 0) return aceHubErr_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้', cid);
  try {
    var ss = getDatabase();
    var actor = { type: session.userType === 'Admin' ? 'ADMIN' : 'EMPLOYEE', username: String(session.username || ''), role: session.userType === 'Admin' ? session.role : 'Employee',
      name: String(session.name || session.username || ''), perms: perms };
    if (actor.type === 'EMPLOYEE') {
      var person = findRosterPersonForSession_(ss, session);
      if (!person) return aceHubErr_('UNAUTHENTICATED', 'ไม่สามารถยืนยันข้อมูลพนักงานได้ กรุณาออกจากระบบแล้วเข้าใหม่', cid);
      actor.personKey = aceHubPersonId_(person);
      actor.name = person.stgeName;
      actor.username = person.stgeName;
    }
    var out = fn(actor, cid, ss);
    if (out && out.__aceError) return aceHubErr_(out.code, out.message, cid);
    return aceHubOk_(out, cid, { opsVersion: ACE_OPS_VERSION });
  } catch (e) {
    try { console.error('[ACE OPS ' + cid + '] ' + (e && e.stack ? e.stack : e)); } catch (ignore) {}
    return aceHubErr_('INTERNAL', 'ระบบขัดข้อง (รหัสอ้างอิง ' + cid + ')', cid);
  }
}

function aceOpsWithLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return aceHubFail_('BUSY', 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่');
  try { return fn(); } finally { lock.releaseLock(); }
}
function aceOpsAudit_(actor, action, type, id, diff, cid) { aceHubAudit_({ username: actor.username || actor.name, role: actor.role }, action, type, id, diff, cid); }
function aceOpsHas_(actor, p) { return actor.perms.indexOf(p) >= 0; }

/* ------------------------------ Reading data ------------------------------ */

function aceOpsEvents_() {
  return aceHubReadObjects_(ACE_OPS_SHEETS.PK_EVENTS).map(function(r) {
    return { eventId: aceOpsText_(r.EventID), name: aceOpsText_(r.Name), format: aceOpsText_(r.Format), status: aceOpsText_(r.Status), rules: aceOpsJson_(r.Rules, null),
      prizes: aceOpsJson_(r.Prizes, []), startDate: aceHubDateKey_(r.StartDate), endDate: aceHubDateKey_(r.EndDate), version: Number(r.Version) || 1,
      manualOrder: aceOpsJson_(r.ManualOrder, []), results: aceOpsJson_(r.Results, null), confirmedBy: aceOpsText_(r.ConfirmedBy), confirmedAt: aceOpsText_(r.ConfirmedAt),
      announcedBy: aceOpsText_(r.AnnouncedBy), announcedAt: aceOpsText_(r.AnnouncedAt), note: aceOpsText_(r.Note), createdBy: aceOpsText_(r.CreatedBy), createdAt: aceOpsText_(r.CreatedAt) };
  }).filter(function(e) { return e.eventId; });
}
function aceOpsEntries_(eventId) {
  return aceHubReadObjects_(ACE_OPS_SHEETS.PK_ENTRIES).filter(function(r) { return aceOpsText_(r.EventID) === eventId; }).map(function(r) {
    return { entryId: aceOpsText_(r.EntryID), eventId: eventId, kind: aceOpsText_(r.Kind), personKey: aceOpsText_(r.PersonKey), name: aceOpsText_(r.Name),
      team: aceOpsText_(r.Team), seed: Number(aceOpsText_(r.Seed)) || 0, status: aceOpsText_(r.Status) };
  }).filter(function(e) { return e.entryId; });
}
function aceOpsScores_(eventId) {
  return aceHubReadObjects_(ACE_OPS_SHEETS.PK_SCORES).filter(function(r) { return aceOpsText_(r.EventID) === eventId; }).map(function(r) {
    return { scoreId: aceOpsText_(r.ScoreID), round: Number(aceOpsText_(r.Round)) || 0, entryId: aceOpsText_(r.EntryID), points: Number(aceOpsText_(r.Points)) || 0,
      source: aceOpsText_(r.Source), status: aceOpsText_(r.Status), reason: aceOpsText_(r.Reason), createdAt: aceOpsText_(r.CreatedAt), createdBy: aceOpsText_(r.CreatedBy),
      decidedAt: aceOpsText_(r.DecidedAt), decidedBy: aceOpsText_(r.DecidedBy), decisionNote: aceOpsText_(r.DecisionNote) };
  }).filter(function(s) { return s.scoreId; });
}
function aceOpsFindEvent_(id) { return aceOpsEvents_().filter(function(e) { return e.eventId === String(id || ''); })[0] || null; }
function aceOpsCandidates_() {
  return aceHubReadObjects_(ACE_OPS_SHEETS.RC_CANDIDATES).map(function(r) {
    return { candidateId: aceOpsText_(r.CandidateID), name: aceOpsText_(r.Name), stageName: aceOpsText_(r.StageName), phone: aceOpsText_(r.Phone), contact: aceOpsText_(r.Contact),
      position: aceOpsText_(r.Position), source: aceOpsText_(r.Source), referredBy: aceOpsText_(r.ReferredBy), stage: aceOpsText_(r.Stage), auditionAt: aceOpsText_(r.AuditionAt),
      note: aceOpsText_(r.Note), consent: aceOpsText_(r.Consent) === 'YES', version: Number(r.Version) || 1, createdAt: aceOpsText_(r.CreatedAt), createdBy: aceOpsText_(r.CreatedBy),
      updatedAt: aceOpsText_(r.UpdatedAt), decisionBy: aceOpsText_(r.DecisionBy), decisionAt: aceOpsText_(r.DecisionAt), decisionReason: aceOpsText_(r.DecisionReason), purgedAt: aceOpsText_(r.PurgedAt),
      applyCode: aceOpsText_(r.ApplyCode), lineUserId: aceOpsText_(r.LineUserId), lineName: aceOpsText_(r.LineName), lineAt: aceOpsText_(r.LineAt),
      details: aceOpsJson_(r.Details, {}), files: aceOpsJson_(r.Files, []), audition: aceOpsJson_(r.Audition, {}), channel: aceOpsText_(r.Channel), employeeId: aceOpsText_(r.EmployeeID) };
  }).filter(function(c) { return c.candidateId; });
}
function aceOpsRcScores_() {
  return aceHubReadObjects_(ACE_OPS_SHEETS.RC_SCORES).map(function(r) {
    return { scoreId: aceOpsText_(r.ScoreID), candidateId: aceOpsText_(r.CandidateID), judge: aceOpsText_(r.Judge), scores: aceOpsJson_(r.Scores, {}),
      total: Number(aceOpsText_(r.Total)) || 0, comment: aceOpsText_(r.Comment), rubricVersion: Number(aceOpsText_(r.RubricVersion)) || 0, updatedAt: aceOpsText_(r.UpdatedAt) };
  }).filter(function(s) { return s.scoreId; });
}
function aceOpsItems_() {
  return aceHubReadObjects_(ACE_OPS_SHEETS.AS_ITEMS).map(function(r) {
    return { itemId: aceOpsText_(r.ItemID), code: aceOpsText_(r.Code), kind: aceOpsText_(r.Kind), name: aceOpsText_(r.Name), category: aceOpsText_(r.Category),
      size: aceOpsText_(r.Size), qty: Number(aceOpsText_(r.Qty)) || 0, condition: aceOpsText_(r.Condition) || 'GOOD', location: aceOpsText_(r.Location),
      status: aceOpsText_(r.Status) || 'ACTIVE', note: aceOpsText_(r.Note), updatedAt: aceOpsText_(r.UpdatedAt) };
  }).filter(function(i) { return i.itemId; });
}
function aceOpsBookings_() {
  return aceHubReadObjects_(ACE_OPS_SHEETS.AS_BOOKINGS).map(function(r) {
    return { bookingId: aceOpsText_(r.BookingID), itemId: aceOpsText_(r.ItemID), qty: Number(aceOpsText_(r.Qty)) || 0, personKey: aceOpsText_(r.PersonKey),
      personName: aceOpsText_(r.PersonName), team: aceOpsText_(r.Team), startDate: aceHubDateKey_(r.StartDate), endDate: aceHubDateKey_(r.EndDate), status: aceOpsText_(r.Status),
      purpose: aceOpsText_(r.Purpose), createdAt: aceOpsText_(r.CreatedAt), createdBy: aceOpsText_(r.CreatedBy), checkoutAt: aceOpsText_(r.CheckoutAt),
      returnAt: aceOpsText_(r.ReturnAt), returnCondition: aceOpsText_(r.ReturnCondition), note: aceOpsText_(r.Note), idemKey: aceOpsText_(r.IdemKey) };
  }).filter(function(b) { return b.bookingId; });
}
function aceOpsBudgets_() {
  return aceHubReadObjects_(ACE_OPS_SHEETS.BUY_BUDGETS).map(function(r) {
    return { budgetId: aceOpsText_(r.BudgetID), department: aceOpsText_(r.Department), month: aceOpsText_(r.Month).slice(0, 7), amountMinor: Number(aceOpsText_(r.AmountMinor)) || 0,
      note: aceOpsText_(r.Note), status: aceOpsText_(r.Status) || 'ACTIVE' };
  }).filter(function(b) { return b.budgetId; });
}
function aceOpsBuyRequests_() {
  return aceHubReadObjects_(ACE_OPS_SHEETS.BUY_REQUESTS).map(function(r) {
    return { requestId: aceOpsText_(r.RequestID), department: aceOpsText_(r.Department), month: aceOpsText_(r.Month).slice(0, 7), title: aceOpsText_(r.Title),
      items: aceOpsJson_(r.Items, []), totalMinor: Number(aceOpsText_(r.TotalMinor)) || 0, vendor: aceOpsText_(r.Vendor), status: aceOpsText_(r.Status),
      poNumber: aceOpsText_(r.PoNumber), version: Number(r.Version) || 1, requestedBy: aceOpsText_(r.RequestedBy), requestedAt: aceOpsText_(r.RequestedAt),
      decidedBy: aceOpsText_(r.DecidedBy), decidedAt: aceOpsText_(r.DecidedAt), reason: aceOpsText_(r.Reason), receivedBy: aceOpsText_(r.ReceivedBy),
      receivedAt: aceOpsText_(r.ReceivedAt), receivedNote: aceOpsText_(r.ReceivedNote), actualMinor: Number(aceOpsText_(r.ActualMinor)) || 0, idemKey: aceOpsText_(r.IdemKey) };
  }).filter(function(x) { return x.requestId; });
}

function aceOpsRoster_(ss) {
  return readActiveRoster_(ss, false).map(function(p) { return { personKey: aceHubPersonId_(p), stgeName: p.stgeName, team: p.team, role: p.role }; });
}

/* ------------------------------ RPC: bootstrap ------------------------------ */

function aceOpsBootstrap(clientUser) {
  return aceOpsRun_(clientUser, '', function(actor, cid, ss) {
    if (!actor.perms.length) return aceHubFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ในระบบนี้');
    var s = aceOpsSettings_();
    var out = { me: { type: actor.type, name: actor.name, role: actor.role, perms: actor.perms }, version: ACE_OPS_VERSION, currency: s.currency,
      pkStatus: ACE_PK_STATUS, pkRankings: ACE_PK_RANKINGS, pkTieBreaks: ACE_PK_TIEBREAKS, rcStages: ACE_RC_STAGES, conditions: ACE_AS_CONDITIONS, buyStatus: ACE_BUY_STATUS,
      rubric: s.rubric, rubricVersion: s.rubricVersion, departments: s.departments, retentionDays: s.retentionDays };
    if (aceOpsHas_(actor, 'ops.recruit') && typeof aceApplyUrl_ === 'function') out.apply = { url: aceApplyUrl_(), open: s.applyForm.open, line: aceLineReady_('') && !!aceLineSettings_().basicId };
    if (out.apply) out.apply.channels = ACE_APPLY_CHANNELS;
    if (out.apply && typeof aceShortUrlFor_ === 'function') { out.apply.shortUrl = aceShortUrlFor_(out.apply.url); }
    if (actor.type === 'ADMIN') {
      out.people = aceOpsRoster_(ss);
      out.teams = [];
      out.people.forEach(function(p) { if (p.team && out.teams.indexOf(p.team) < 0) out.teams.push(p.team); });
      if (aceOpsHas_(actor, 'ops.settings')) {
        out.settings = s;
        out.staffLabels = ACE_OPS_STAFF_LABELS;
        out.flag = aceHubFlags_().ops;
        out.admins = [];
        var sheet = ss.getSheetByName('Admin_Users');
        if (sheet && sheet.getLastRow() >= 2) sheet.getDataRange().getValues().slice(1).forEach(function(r) {
          if (String(r[3]).trim() === 'Admin') out.admins.push({ username: aceOpsLower_(r[0]), name: String(r[2] || r[0]) });
        });
      }
    }
    return out;
  });
}

/* ================================ PK & EVENTS ================================ */

function aceOpsEventView_(ev, actor) {
  var entries = aceOpsEntries_(ev.eventId);
  var scores = aceOpsScores_(ev.eventId);
  var rank = ev.rules ? aceOpsRank_(ev.rules, entries, scores, ev.manualOrder) : { rows: [], unresolvedTop: false };
  var isStaff = aceOpsHas_(actor, 'ops.pk');
  var actions = isStaff ? Object.keys(ACE_PK_TRANSITIONS).filter(function(a) { return aceOpsCanPk_(ev.status, a) && aceOpsHas_(actor, ACE_PK_TRANSITIONS[a].perm); }) : [];
  var view = { event: ev, statusLabel: ACE_PK_STATUS[ev.status] || ev.status, entries: entries, ranking: ev.status === 'ANNOUNCED' && ev.results ? ev.results : rank,
    pending: scores.filter(function(s) { return s.status === 'PENDING'; }).length, actions: actions,
    canEditRules: isStaff && ev.status === 'DRAFT', canEditEntries: isStaff && (ev.status === 'DRAFT' || ev.status === 'CONFIRMED'),
    canScore: isStaff && ev.status === 'LIVE', canApprove: aceOpsHas_(actor, 'ops.pk.approve') };
  if (isStaff) view.scores = scores;
  return view;
}

function aceOpsListEvents(clientUser) {
  return aceOpsRun_(clientUser, '', function(actor) {
    var staff = aceOpsHas_(actor, 'ops.pk');
    if (!staff && !aceOpsHas_(actor, 'ops.self') && !aceOpsHas_(actor, 'ops.view')) return aceHubFail_('FORBIDDEN', 'ไม่มีสิทธิ์');
    return { events: aceOpsEvents_().filter(function(e) { return staff || e.status === 'LIVE' || e.status === 'ANNOUNCED'; })
      .sort(function(a, b) { return String(b.startDate).localeCompare(String(a.startDate)); })
      .map(function(e) { return { eventId: e.eventId, name: e.name, format: e.format, status: e.status, statusLabel: ACE_PK_STATUS[e.status] || e.status, startDate: e.startDate, endDate: e.endDate }; }) };
  });
}

function aceOpsGetEvent(clientUser, eventId) {
  return aceOpsRun_(clientUser, '', function(actor) {
    var ev = aceOpsFindEvent_(eventId);
    if (!ev) return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
    if (!aceOpsHas_(actor, 'ops.pk') && ev.status !== 'LIVE' && ev.status !== 'ANNOUNCED') return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
    return aceOpsEventView_(ev, actor);
  });
}

function aceOpsSaveEvent(clientUser, input) {
  return aceOpsRun_(clientUser, 'ops.pk', function(actor, cid) {
    var x = input || {};
    var name = String(x.name || '').trim().slice(0, 120);
    if (!name) return aceHubFail_('BAD_INPUT', 'กรุณาตั้งชื่อกิจกรรม');
    var format = x.format === 'TEAM' ? 'TEAM' : 'INDIVIDUAL';
    if (!aceOpsDateOk_(x.startDate) || (x.endDate && (!aceOpsDateOk_(x.endDate) || x.endDate < x.startDate))) return aceHubFail_('BAD_INPUT', 'กรุณาระบุวันที่ให้ถูกต้อง');
    var rules = aceOpsCleanPkRules_(x.rules);
    if (!rules) return aceHubFail_('BAD_INPUT', 'กรุณาระบุกติกาให้ครบ: จำนวนรอบ วิธีจัดอันดับ และหน่วยคะแนน');
    var prizes = (Array.isArray(x.prizes) ? x.prizes : []).map(function(p) { return { place: String(p.place || '').slice(0, 30), prize: String(p.prize || '').slice(0, 120) }; })
      .filter(function(p) { return p.place && p.prize; }).slice(0, 20);
    return aceOpsWithLock_(function() {
      var row = { Name: name, Format: format, Rules: JSON.stringify(rules), Prizes: JSON.stringify(prizes), StartDate: x.startDate, EndDate: x.endDate || x.startDate,
        Note: String(x.note || '').slice(0, 500), UpdatedAt: nowText_() };
      if (x.eventId) {
        var ev = aceOpsFindEvent_(x.eventId);
        if (!ev) return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
        if (ev.status !== 'DRAFT') return aceHubFail_('LOCKED', 'ยืนยันกติกาแล้ว แก้ไขไม่ได้');
        if (Number(x.version) !== ev.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
        row.Version = ev.version + 1;
        aceHubUpdateById_(ACE_OPS_SHEETS.PK_EVENTS, 'EventID', ev.eventId, row);
        aceOpsAudit_(actor, 'PK_EVENT_EDIT', 'PkEvent', ev.eventId, { name: name, rules: rules }, cid);
        return { eventId: ev.eventId };
      }
      var id = aceOpsNewId_('PK');
      row.EventID = id; row.Status = 'DRAFT'; row.Version = 1; row.ManualOrder = '[]'; row.CreatedAt = nowText_(); row.CreatedBy = actor.username;
      aceHubAppendRows_(ACE_OPS_SHEETS.PK_EVENTS, [row]);
      aceOpsAudit_(actor, 'PK_EVENT_CREATE', 'PkEvent', id, { name: name, rules: rules }, cid);
      return { eventId: id };
    });
  });
}

// Entries: people from the roster (INDIVIDUAL) or team names (TEAM). Only before the event starts.
function aceOpsSaveEntries(clientUser, eventId, list, version) {
  return aceOpsRun_(clientUser, 'ops.pk', function(actor, cid, ss) {
    return aceOpsWithLock_(function() {
      var ev = aceOpsFindEvent_(eventId);
      if (!ev) return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
      if (ev.status !== 'DRAFT' && ev.status !== 'CONFIRMED') return aceHubFail_('LOCKED', 'เริ่มแข่งแล้ว เปลี่ยนรายชื่อไม่ได้');
      if (Number(version) !== ev.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
      var roster = {};
      aceOpsRoster_(ss).forEach(function(p) { roster[p.personKey] = p; });
      var seen = {}, rows = [];
      (Array.isArray(list) ? list : []).slice(0, 200).forEach(function(x, i) {
        var e;
        if (ev.format === 'INDIVIDUAL') {
          var p = roster[String(x.personKey || '')];
          if (!p || seen[p.personKey]) return;
          seen[p.personKey] = 1;
          e = { Kind: 'PERSON', PersonKey: p.personKey, Name: p.stgeName, Team: p.team };
        } else {
          var team = String(x.name || '').trim().slice(0, 60);
          if (!team || seen[team.toLowerCase()]) return;
          seen[team.toLowerCase()] = 1;
          e = { Kind: 'TEAM', PersonKey: '', Name: team, Team: team };
        }
        e.Seed = Math.round(Number(x.seed)) > 0 ? Math.round(Number(x.seed)) : i + 1;
        rows.push(e);
      });
      if (rows.length < 2) return aceHubFail_('BAD_INPUT', 'ต้องมีผู้แข่งขันอย่างน้อย 2 ราย');
      var old = aceOpsEntries_(ev.eventId);
      var byName = {}; old.forEach(function(o) { byName[o.kind + '|' + (o.personKey || o.name.toLowerCase())] = o; });
      var keep = {};
      var add = [];
      rows.forEach(function(e) {
        var k = e.Kind + '|' + (e.PersonKey || e.Name.toLowerCase());
        var o = byName[k];
        if (o) { keep[o.entryId] = 1; aceHubUpdateById_(ACE_OPS_SHEETS.PK_ENTRIES, 'EntryID', o.entryId, { Seed: e.Seed, Status: 'ACTIVE' }); }
        else { e.EntryID = aceOpsNewId_('PE'); e.EventID = ev.eventId; e.Status = 'ACTIVE'; e.CreatedAt = nowText_(); e.CreatedBy = actor.username; add.push(e); }
      });
      old.forEach(function(o) { if (!keep[o.entryId] && o.status !== 'WITHDRAWN') aceHubUpdateById_(ACE_OPS_SHEETS.PK_ENTRIES, 'EntryID', o.entryId, { Status: 'WITHDRAWN' }); });
      aceHubAppendRows_(ACE_OPS_SHEETS.PK_ENTRIES, add);
      aceHubUpdateById_(ACE_OPS_SHEETS.PK_EVENTS, 'EventID', ev.eventId, { Version: ev.version + 1, UpdatedAt: nowText_() });
      aceOpsAudit_(actor, 'PK_ENTRIES_SAVE', 'PkEvent', ev.eventId, { count: rows.length }, cid);
      return aceOpsEventView_(aceOpsFindEvent_(ev.eventId), actor);
    });
  });
}

function aceOpsPkTransition(clientUser, eventId, action, reason, version) {
  return aceOpsRun_(clientUser, 'ops.pk', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var ev = aceOpsFindEvent_(eventId);
      if (!ev) return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
      var t = ACE_PK_TRANSITIONS[String(action || '')];
      if (!t) return aceHubFail_('BAD_INPUT', 'คำสั่งไม่ถูกต้อง');
      if (!aceOpsHas_(actor, t.perm)) return aceHubFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ทำขั้นตอนนี้');
      if (Number(version) !== ev.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
      if (!aceOpsCanPk_(ev.status, action)) return aceHubFail_('INVALID_TRANSITION', 'ทำขั้นตอนนี้ไม่ได้ในสถานะ "' + (ACE_PK_STATUS[ev.status] || ev.status) + '"');
      var why = String(reason || '').trim().slice(0, 300);
      if (t.reason && !why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผล');
      var entries = aceOpsEntries_(ev.eventId).filter(function(e) { return e.status === 'ACTIVE'; });
      if (action === 'CONFIRM' && entries.length < 2) return aceHubFail_('BAD_INPUT', 'เพิ่มผู้แข่งขันอย่างน้อย 2 รายก่อนยืนยันกติกา');
      var patch = { Status: t.to, Version: ev.version + 1, UpdatedAt: nowText_() };
      if (action === 'CONFIRM') { patch.ConfirmedBy = actor.username; patch.ConfirmedAt = nowText_(); }
      if (action === 'FINALIZE' || action === 'ANNOUNCE') {
        var scores = aceOpsScores_(ev.eventId);
        if (scores.some(function(s) { return s.status === 'PENDING'; })) return aceHubFail_('BLOCKED', 'ยังมีคะแนนพิเศษ / การปรับคะแนนที่รออนุมัติ');
        var rank = aceOpsRank_(ev.rules, aceOpsEntries_(ev.eventId), scores, ev.manualOrder);
        if (rank.unresolvedTop) return aceHubFail_('TIE_UNRESOLVED', 'มีคะแนนเสมอในอันดับที่ได้รางวัลที่กติกาตัดสินไม่ได้ ให้ผู้จัดกำหนดลำดับก่อน');
        if (action === 'ANNOUNCE') { patch.Results = JSON.stringify(rank).slice(0, 45000); patch.AnnouncedBy = actor.username; patch.AnnouncedAt = nowText_(); }
      }
      if (action === 'REOPEN') patch.Results = '';
      aceHubUpdateById_(ACE_OPS_SHEETS.PK_EVENTS, 'EventID', ev.eventId, patch);
      aceOpsAudit_(actor, 'PK_' + action, 'PkEvent', ev.eventId, { from: ev.status, to: t.to, reason: why }, cid);
      return aceOpsEventView_(aceOpsFindEvent_(ev.eventId), actor);
    });
  });
}

// One score per entry and round from manual typing or import; a new value replaces the old one
// (the old line stays as VOID). Bonus / adjustment lines wait for a second person.
function aceOpsSaveScores(clientUser, eventId, rows, version) {
  return aceOpsRun_(clientUser, 'ops.pk', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var ev = aceOpsFindEvent_(eventId);
      if (!ev) return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
      if (ev.status !== 'LIVE') return aceHubFail_('LOCKED', 'บันทึกคะแนนได้เฉพาะตอนกำลังแข่ง');
      if (Number(version) !== ev.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
      var entries = {}; aceOpsEntries_(ev.eventId).forEach(function(e) { if (e.status === 'ACTIVE') entries[e.entryId] = e; });
      var current = aceOpsScores_(ev.eventId);
      var add = [], voided = 0, skipped = 0, now = nowText_();
      (Array.isArray(rows) ? rows : []).slice(0, 2000).forEach(function(x) {
        var round = Math.round(Number(x.round)), pts = aceOpsNum_(x.points);
        if (!entries[x.entryId] || !(round >= 1 && round <= ev.rules.rounds) || pts === null || Math.abs(pts) > 1e12) { skipped++; return; }
        var source = x.source === 'IMPORT' ? 'IMPORT' : 'MANUAL';
        var old = current.filter(function(s) { return s.entryId === x.entryId && s.round === round && s.status === 'ACTIVE' && (s.source === 'MANUAL' || s.source === 'IMPORT'); });
        if (old.length === 1 && old[0].points === pts) return; // same value again: nothing to do, never a duplicate
        old.forEach(function(s) { aceHubUpdateById_(ACE_OPS_SHEETS.PK_SCORES, 'ScoreID', s.scoreId, { Status: 'VOID', DecidedAt: now, DecidedBy: actor.username, DecisionNote: 'แทนที่ด้วยค่าใหม่' }); voided++; });
        add.push({ ScoreID: aceOpsNewId_('PS'), EventID: ev.eventId, Round: round, EntryID: x.entryId, Points: pts, Source: source, Status: 'ACTIVE', Reason: '', CreatedAt: now, CreatedBy: actor.username });
      });
      aceHubAppendRows_(ACE_OPS_SHEETS.PK_SCORES, add);
      aceHubUpdateById_(ACE_OPS_SHEETS.PK_EVENTS, 'EventID', ev.eventId, { Version: ev.version + 1, UpdatedAt: now });
      aceOpsAudit_(actor, 'PK_SCORES_SAVE', 'PkEvent', ev.eventId, { added: add.length, replaced: voided, skipped: skipped }, cid);
      var view = aceOpsEventView_(aceOpsFindEvent_(ev.eventId), actor);
      view.saved = { added: add.length, replaced: voided, skipped: skipped };
      return view;
    });
  });
}

// Pasted CSV / TSV "round, name, points" matched to entries by name (QA35: text is stored as text).
function aceOpsImportScores(clientUser, eventId, text, version) {
  return aceOpsRun_(clientUser, 'ops.pk', function(actor) {
    var ev = aceOpsFindEvent_(eventId);
    if (!ev) return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
    if (!ev.rules) return aceHubFail_('BAD_INPUT', 'ยังไม่มีกติกา');
    var parsed = aceOpsParseScoreLines_(String(text || '').slice(0, 200000), ev.rules.rounds);
    var byName = {};
    aceOpsEntries_(ev.eventId).forEach(function(e) { if (e.status === 'ACTIVE') byName[aceOpsLower_(e.name)] = e.entryId; });
    var rows = [], unknown = [];
    parsed.ok.forEach(function(r) {
      var id = byName[aceOpsLower_(r.name)];
      if (!id) unknown.push({ line: r.line, text: r.name });
      else rows.push({ entryId: id, round: r.round, points: r.points, source: 'IMPORT' });
    });
    return { rows: rows, bad: parsed.bad, unknown: unknown };
  });
}

function aceOpsAddAdjustment(clientUser, eventId, input, version) {
  return aceOpsRun_(clientUser, 'ops.pk', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var ev = aceOpsFindEvent_(eventId);
      if (!ev) return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
      if (ev.status !== 'LIVE') return aceHubFail_('LOCKED', 'เพิ่มคะแนนพิเศษได้เฉพาะตอนกำลังแข่ง');
      if (Number(version) !== ev.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
      var x = input || {};
      var entry = aceOpsEntries_(ev.eventId).filter(function(e) { return e.entryId === x.entryId && e.status === 'ACTIVE'; })[0];
      var pts = aceOpsNum_(x.points);
      var why = String(x.reason || '').trim().slice(0, 300);
      if (!entry || pts === null || pts === 0 || Math.abs(pts) > 1e12) return aceHubFail_('BAD_INPUT', 'กรุณาเลือกผู้แข่งขันและใส่คะแนน (บวกหรือลบ)');
      if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผลตามกติกา');
      var round = Math.round(Number(x.round)) || 0;
      if (round < 0 || round > ev.rules.rounds) return aceHubFail_('BAD_INPUT', 'รอบไม่ถูกต้อง');
      var id = aceOpsNewId_('PS');
      aceHubAppendRows_(ACE_OPS_SHEETS.PK_SCORES, [{ ScoreID: id, EventID: ev.eventId, Round: round, EntryID: entry.entryId, Points: pts, Source: x.kind === 'BONUS' ? 'BONUS' : 'ADJUSTMENT',
        Status: 'PENDING', Reason: why, CreatedAt: nowText_(), CreatedBy: actor.username }]);
      aceHubUpdateById_(ACE_OPS_SHEETS.PK_EVENTS, 'EventID', ev.eventId, { Version: ev.version + 1, UpdatedAt: nowText_() });
      aceOpsAudit_(actor, 'PK_ADJUST_REQUEST', 'PkScore', id, { eventId: ev.eventId, entry: entry.name, points: pts, reason: why }, cid);
      return aceOpsEventView_(aceOpsFindEvent_(ev.eventId), actor);
    });
  });
}

// A second person approves or rejects a bonus / adjustment (never the one who asked, QA27).
function aceOpsDecideAdjustment(clientUser, eventId, scoreId, approve, note) {
  return aceOpsRun_(clientUser, 'ops.pk.approve', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var ev = aceOpsFindEvent_(eventId);
      if (!ev) return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
      if (ev.status !== 'LIVE') return aceHubFail_('LOCKED', 'อนุมัติได้เฉพาะตอนกำลังแข่ง');
      var s = aceOpsScores_(ev.eventId).filter(function(x) { return x.scoreId === String(scoreId || ''); })[0];
      if (!s || s.status !== 'PENDING') return aceHubFail_('ALREADY_DECIDED', 'รายการนี้ถูกตัดสินไปแล้ว');
      if (aceOpsLower_(s.createdBy) === aceOpsLower_(actor.username)) return aceHubFail_('SAME_PERSON', 'ผู้ขอปรับคะแนนอนุมัติรายการของตัวเองไม่ได้');
      var why = String(note || '').trim().slice(0, 300);
      if (!approve && !why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผลที่ไม่อนุมัติ');
      aceHubUpdateById_(ACE_OPS_SHEETS.PK_SCORES, 'ScoreID', s.scoreId, { Status: approve ? 'ACTIVE' : 'REJECTED', DecidedAt: nowText_(), DecidedBy: actor.username, DecisionNote: why });
      aceHubUpdateById_(ACE_OPS_SHEETS.PK_EVENTS, 'EventID', ev.eventId, { Version: ev.version + 1, UpdatedAt: nowText_() });
      aceOpsAudit_(actor, approve ? 'PK_ADJUST_APPROVE' : 'PK_ADJUST_REJECT', 'PkScore', s.scoreId, { eventId: ev.eventId, points: s.points, note: why }, cid);
      return aceOpsEventView_(aceOpsFindEvent_(ev.eventId), actor);
    });
  });
}

// The organiser settles a tie that the rules cannot break, with a reason (audited).
function aceOpsSetManualOrder(clientUser, eventId, order, reason, version) {
  return aceOpsRun_(clientUser, 'ops.pk.approve', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var ev = aceOpsFindEvent_(eventId);
      if (!ev) return aceHubFail_('NOT_FOUND', 'ไม่พบกิจกรรม');
      if (ev.status !== 'LIVE' && ev.status !== 'FINAL') return aceHubFail_('LOCKED', 'กำหนดลำดับได้ระหว่างแข่งหรือหลังปิดคะแนน');
      if (Number(version) !== ev.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
      var why = String(reason || '').trim().slice(0, 300);
      if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผล');
      var ids = {}; aceOpsEntries_(ev.eventId).forEach(function(e) { ids[e.entryId] = 1; });
      var list = (Array.isArray(order) ? order : []).map(String).filter(function(id, i, a) { return ids[id] && a.indexOf(id) === i; });
      aceHubUpdateById_(ACE_OPS_SHEETS.PK_EVENTS, 'EventID', ev.eventId, { ManualOrder: JSON.stringify(list), Version: ev.version + 1, UpdatedAt: nowText_() });
      aceOpsAudit_(actor, 'PK_MANUAL_ORDER', 'PkEvent', ev.eventId, { order: list, reason: why }, cid);
      return aceOpsEventView_(aceOpsFindEvent_(ev.eventId), actor);
    });
  });
}

/* ================================ RECRUITMENT ================================ */

// Days since anything last happened to an undecided application (0 for decided or cleared ones, and before an audition).
function aceOpsIdleDays_(c) {
  if (c.purgedAt || ['HIRED', 'REJECTED', 'WITHDRAWN'].indexOf(c.stage) >= 0) return 0;
  var last = [c.createdAt, c.updatedAt, c.decisionAt, c.lineAt, c.auditionAt].concat(c.files.map(function(f) { return f.at; }))
    .map(function(v) { return String(v || '').slice(0, 10); }).filter(function(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v); }).sort().pop();
  return last ? Math.max(0, Math.round((new Date(aceOpsToday_() + 'T00:00:00Z') - new Date(last + 'T00:00:00Z')) / 86400000)) : 0;
}

function aceOpsCandidateView_(c, scores, rubric) {
  var mine = scores.filter(function(s) { return s.candidateId === c.candidateId; });
  var avg = mine.length ? Math.round(mine.reduce(function(a, s) { return a + s.total; }, 0) / mine.length * 10) / 10 : null;
  // The LINE user id stays on the server; the page only needs to know that the applicant is in the chat.
  var safe = Object.assign({}, c, { lineLinked: !!c.lineUserId });
  delete safe.lineUserId;
  safe.files = typeof aceApplySafeFiles_ === 'function' ? aceApplySafeFiles_(c) : [];
  safe.details = typeof aceApplyDetailRows_ === 'function' ? aceApplyDetailRows_(c) : [];
  safe.slotsOpen = typeof aceApplySlotsOpen_ === 'function' ? aceApplySlotsOpen_(c) : [];
  safe.channelLabel = typeof ACE_APPLY_CHANNELS !== 'undefined' ? ACE_APPLY_CHANNELS[c.channel] || '' : '';
  return { candidate: safe, stageLabel: ACE_RC_STAGES[c.stage] || c.stage, judges: mine.length, average: avg, scores: mine,
    idleDays: aceOpsIdleDays_(c), follow: typeof aceApplyFollow_ === 'function' ? aceApplyFollow_(c) : '',
    missing: typeof aceApplyMissing_ === 'function' ? aceApplyMissing_(c).map(function(k) { return ACE_APPLY_KINDS[k]; }) : [] };
}

function aceOpsListCandidates(clientUser) {
  return aceOpsRun_(clientUser, 'ops.recruit', function() {
    var s = aceOpsSettings_();
    var scores = aceOpsRcScores_();
    var all = aceOpsCandidates_();
    var phones = {};
    all.forEach(function(c) { var p = c.phone.replace(/\D/g, ''); if (p) phones[p] = (phones[p] || 0) + 1; });
    var list = all.map(function(c) { var v = aceOpsCandidateView_(c, scores, s.rubric); delete v.scores; v.samePhone = phones[c.phone.replace(/\D/g, '')] > 1; return v; });
    list.sort(function(a, b) { return (b.average === null ? -1 : b.average) - (a.average === null ? -1 : a.average) || String(b.candidate.createdAt).localeCompare(String(a.candidate.createdAt)); });
    return { candidates: list, rubric: s.rubric, rubricVersion: s.rubricVersion, staleDays: s.staleDays };
  });
}

function aceOpsGetCandidate(clientUser, candidateId) {
  return aceOpsRun_(clientUser, 'ops.recruit', function(actor, cid, ss) {
    var c = aceOpsCandidates_().filter(function(x) { return x.candidateId === String(candidateId || ''); })[0];
    if (!c) return aceHubFail_('NOT_FOUND', 'ไม่พบผู้สมัคร');
    var s = aceOpsSettings_();
    var out = Object.assign(aceOpsCandidateView_(c, aceOpsRcScores_(), s.rubric), { rubric: s.rubric, rubricVersion: s.rubricVersion, chat: typeof aceApplyChat_ === 'function' ? aceApplyChat_(c) : [] });
    // Choices of the "add as employee" form, only for someone who may use it.
    if (c.stage === 'HIRED' && !c.employeeId && !c.purgedAt && aceOpsHas_(actor, 'ops.recruit.decide') && isAuthorizedUser_(clientUser, 'HR')) {
      // Read as they are: getTeamsList would also write the team master, which opening a page should not do.
      var sheet = ss.getSheetByName('Teams');
      var teams = (sheet && sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues().map(function(r) { return String(r[0] || '').trim(); }) : []).concat(aceOpsRoster_(ss).map(function(p) { return p.team; }));
      out.hire = { teams: teams.filter(function(t, i) { return t && teams.indexOf(t) === i; }).sort(), roles: getPositionsList(clientUser), contractTypes: EMP_CONTRACT_TYPES_ };
    }
    return out;
  });
}

function aceOpsSaveCandidate(clientUser, input) {
  return aceOpsRun_(clientUser, 'ops.recruit', function(actor, cid) {
    var x = input || {};
    var name = String(x.name || '').trim().slice(0, 120);
    if (!name) return aceHubFail_('BAD_INPUT', 'กรุณาระบุชื่อผู้สมัคร');
    if (!x.candidateId && x.consent !== true) return aceHubFail_('BAD_INPUT', 'ต้องได้รับความยินยอมจากผู้สมัครให้เก็บข้อมูลก่อน');
    var stage = ACE_RC_STAGES[x.stage] && ACE_RC_DECISIONS.indexOf(x.stage) < 0 ? x.stage : 'APPLIED';
    var row = { Name: name, StageName: String(x.stageName || '').slice(0, 80), Phone: String(x.phone || '').replace(/[^\d+ -]/g, '').slice(0, 30),
      Contact: String(x.contact || '').slice(0, 120), Position: ['VJ', 'MC', 'OTHER'].indexOf(x.position) >= 0 ? x.position : 'VJ',
      Source: ['WALK_IN', 'REFERRAL', 'ONLINE', 'AGENCY', 'OTHER'].indexOf(x.source) >= 0 ? x.source : 'OTHER', ReferredBy: String(x.referredBy || '').slice(0, 80),
      AuditionAt: String(x.auditionAt || '').slice(0, 16), Note: String(x.note || '').slice(0, 1000), UpdatedAt: nowText_() };
    return aceOpsWithLock_(function() {
      if (x.candidateId) {
        var c = aceOpsCandidates_().filter(function(y) { return y.candidateId === x.candidateId; })[0];
        if (!c) return aceHubFail_('NOT_FOUND', 'ไม่พบผู้สมัคร');
        if (c.purgedAt) return aceHubFail_('LOCKED', 'ข้อมูลผู้สมัครนี้ถูกล้างตามระยะเวลาเก็บข้อมูลแล้ว');
        if (Number(x.version) !== c.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
        if (ACE_RC_DECISIONS.indexOf(c.stage) >= 0 || c.stage === 'WITHDRAWN') row.Stage = c.stage; else row.Stage = x.stage === 'WITHDRAWN' ? 'WITHDRAWN' : stage;
        row.Version = c.version + 1;
        aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, row);
        aceOpsAudit_(actor, 'RC_CANDIDATE_EDIT', 'Candidate', c.candidateId, { stage: row.Stage }, cid);
        return { candidateId: c.candidateId };
      }
      var id = aceOpsNewId_('RC');
      row.CandidateID = id; row.Stage = stage; row.Consent = 'YES'; row.Version = 1; row.CreatedAt = nowText_(); row.CreatedBy = actor.username;
      aceHubAppendRows_(ACE_OPS_SHEETS.RC_CANDIDATES, [row]);
      aceOpsAudit_(actor, 'RC_CANDIDATE_CREATE', 'Candidate', id, { position: row.Position, source: row.Source }, cid);
      return { candidateId: id };
    });
  });
}

// One score sheet per judge and candidate; saving again updates it.
function aceOpsScoreCandidate(clientUser, candidateId, scores, comment) {
  return aceOpsRun_(clientUser, 'ops.recruit', function(actor, cid) {
    var s = aceOpsSettings_();
    if (!s.rubric.length) return aceHubFail_('NO_RUBRIC', 'ยังไม่มีเกณฑ์ให้คะแนน ให้ Super Admin ตั้งเกณฑ์ในแท็บตั้งค่าก่อน');
    var total = aceOpsRubricTotal_(s.rubric, scores);
    if (total === null) return aceHubFail_('BAD_INPUT', 'ให้คะแนน 1–10 ครบทุกหัวข้อ');
    return aceOpsWithLock_(function() {
      var c = aceOpsCandidates_().filter(function(x) { return x.candidateId === String(candidateId || ''); })[0];
      if (!c || c.purgedAt) return aceHubFail_('NOT_FOUND', 'ไม่พบผู้สมัคร');
      if (ACE_RC_DECISIONS.indexOf(c.stage) >= 0 || c.stage === 'WITHDRAWN') return aceHubFail_('LOCKED', 'ผู้สมัครนี้มีผลการตัดสินแล้ว');
      var clean = {}; s.rubric.forEach(function(k) { clean[k.key] = Number(scores[k.key]); });
      var mine = aceOpsRcScores_().filter(function(x) { return x.candidateId === c.candidateId && aceOpsLower_(x.judge) === aceOpsLower_(actor.username); })[0];
      var row = { Scores: JSON.stringify(clean), Total: total, Comment: String(comment || '').slice(0, 500), RubricVersion: s.rubricVersion, UpdatedAt: nowText_() };
      if (mine) aceHubUpdateById_(ACE_OPS_SHEETS.RC_SCORES, 'ScoreID', mine.scoreId, row);
      else { row.ScoreID = aceOpsNewId_('RS'); row.CandidateID = c.candidateId; row.Judge = actor.username; row.CreatedAt = nowText_(); aceHubAppendRows_(ACE_OPS_SHEETS.RC_SCORES, [row]); }
      if (c.stage === 'APPLIED' || c.stage === 'SCREENING' || c.stage === 'AUDITION') aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { Stage: 'EVALUATED', Version: c.version + 1, UpdatedAt: nowText_() });
      aceOpsAudit_(actor, 'RC_SCORE', 'Candidate', c.candidateId, { total: total }, cid);
      return { total: total };
    });
  });
}

// Offer / hire / reject: a person decides, always with a reason. Nothing is decided automatically.
function aceOpsDecideCandidate(clientUser, candidateId, decision, reason, version) {
  return aceOpsRun_(clientUser, 'ops.recruit.decide', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var c = aceOpsCandidates_().filter(function(x) { return x.candidateId === String(candidateId || ''); })[0];
      if (!c || c.purgedAt) return aceHubFail_('NOT_FOUND', 'ไม่พบผู้สมัคร');
      if (Number(version) !== c.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
      if (ACE_RC_DECISIONS.indexOf(decision) < 0) return aceHubFail_('BAD_INPUT', 'ผลการตัดสินไม่ถูกต้อง');
      if (c.stage === 'HIRED' || c.stage === 'REJECTED' || c.stage === 'WITHDRAWN') return aceHubFail_('ALREADY_DECIDED', 'ผู้สมัครนี้มีผลการตัดสินแล้ว');
      if (decision === 'HIRED' && c.stage !== 'OFFER') return aceHubFail_('INVALID_TRANSITION', 'ต้องเสนอรับเข้าก่อน จึงบันทึกว่ารับเข้าทำงาน');
      var why = String(reason || '').trim().slice(0, 500);
      if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผลของการตัดสิน');
      aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { Stage: decision, DecisionBy: actor.username, DecisionAt: nowText_(), DecisionReason: why,
        Version: c.version + 1, UpdatedAt: nowText_() });
      aceOpsAudit_(actor, 'RC_DECIDE_' + decision, 'Candidate', c.candidateId, { from: c.stage, reason: why }, cid);
      return { stage: decision };
    });
  });
}

// HR presses "เพิ่มเป็นพนักงาน" on a hired candidate: adds them to the roster (addNewMemberToTeam writes the source
// spreadsheet first, as always), keeps their phone and contract details in the employee file and starts the onboarding
// checklist. input: { stgeName, fullName, team, role, workStart, contractType, probationEnd }.
function aceOpsHireToRoster(clientUser, candidateId, input, clientIp) {
  return aceOpsRun_(clientUser, 'ops.recruit.decide', function(actor, cid) {
    if (!isAuthorizedUser_(clientUser, 'HR')) return aceHubFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์เพิ่มพนักงาน');
    var x = input || {}, text = function(v, max) { return String(v || '').trim().slice(0, max); };
    var stage = text(x.stgeName, 150), team = text(x.team, 100), role = text(x.role, 60), start = text(x.workStart, 10), probation = text(x.probationEnd, 10);
    if (!stage || !team || !role) return aceHubFail_('BAD_INPUT', 'กรุณากรอก Stage Name ทีม และตำแหน่ง');
    if (!aceOpsDateOk_(start)) return aceHubFail_('BAD_INPUT', 'กรุณาเลือกวันเริ่มงาน');
    if (probation && (!aceOpsDateOk_(probation) || probation <= start)) return aceHubFail_('BAD_INPUT', 'วันครบทดลองงานต้องอยู่หลังวันเริ่มงาน');
    // addNewMemberToTeam takes the same script lock, so a short marker (not the lock) keeps a double tap out.
    var cache = CacheService.getScriptCache(), mark = 'RC_HIRE_' + String(candidateId || '');
    var c = aceOpsWithLock_(function() {
      var y = aceOpsCandidates_().filter(function(z) { return z.candidateId === String(candidateId || ''); })[0];
      if (!y || y.purgedAt) return aceHubFail_('NOT_FOUND', 'ไม่พบผู้สมัคร');
      if (y.stage !== 'HIRED') return aceHubFail_('INVALID_TRANSITION', 'ต้องบันทึกผลว่ารับเข้าทำงานก่อน');
      if (y.employeeId) return aceHubFail_('ALREADY_DONE', 'เพิ่มเป็นพนักงานแล้ว รหัส ' + y.employeeId);
      if (cache.get(mark)) return aceHubFail_('BUSY', 'กำลังเพิ่มพนักงานคนนี้อยู่');
      cache.put(mark, '1', 120);
      return y;
    });
    if (c.__aceError) return c;
    var made;
    try {
      made = addNewMemberToTeam({ mustBeNew: true, stgeName: stage, fullName: text(x.fullName, 150) || c.name, team: team, role: role, workStart: start, idTikTok: (c.details || {}).tiktok || '' }, clientUser, clientIp);
      if (made && made.success) aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { EmployeeID: made.employeeId, Version: c.version + 1, UpdatedAt: nowText_() });
    } finally { cache.remove(mark); }
    if (!made || !made.success) return aceHubFail_('NOT_ADDED', (made && made.message) || 'เพิ่มพนักงานไม่สำเร็จ');
    var notes = [];
    var file = saveEmployeeProfile(clientUser, made.employeeId, { phone: c.phone, contractType: text(x.contractType, 60), probationEnd: probation }, clientIp);
    if (!file.success) notes.push('ยังไม่ได้บันทึกแฟ้มพนักงาน: ' + file.message);
    try { if (typeof aceHrStartList_ === 'function') aceHrStartList_({ employeeId: made.employeeId, stgeName: stage }, 'ON', actor.name); } catch (e) { notes.push('ยังไม่ได้เปิดเช็กลิสต์เข้างาน'); console.warn('ACE HR checklist: ' + e); }
    aceOpsAudit_(actor, 'RC_HIRE_TO_ROSTER', 'Candidate', c.candidateId, { employeeId: made.employeeId, team: team, role: role }, cid);
    return { employeeId: made.employeeId, password: made.password, stgeName: stage, team: team, notes: notes };
  });
}

// Clears the contact details of candidates rejected / withdrawn longer ago than the retention period.
function aceOpsPurgeCandidates_(actorName) {
  var days = aceOpsSettings_().retentionDays;
  var cutoff = new Date(Date.now() - days * 86400000);
  var cut = Utilities.formatDate(cutoff, 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
  var n = 0;
  aceOpsCandidates_().forEach(function(c) {
    if (c.purgedAt || (c.stage !== 'REJECTED' && c.stage !== 'WITHDRAWN')) return;
    var when = c.decisionAt || c.updatedAt;
    if (!when || when > cut) return;
    var initials = String(c.name).split(/\s+/).map(function(w) { return w.charAt(0); }).join('').slice(0, 4) + '.';
    aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { Name: initials, Phone: '', Contact: '', Note: '', ReferredBy: '', PurgedAt: nowText_(),
      ApplyCode: '', LineUserId: '', LineName: '', Details: '', Files: '', Audition: '' });
    if (c.files.length && typeof aceApplyTrashFiles_ === 'function') aceApplyTrashFiles_(c);
    if (c.lineUserId && typeof aceApplyPurgeLog_ === 'function') aceApplyPurgeLog_(c.candidateId, initials);
    n++;
  });
  try { logSystemAction_('Super Admin', actorName || 'owner', 'ACE_OPS_PURGE', '', 'ล้างข้อมูลติดต่อผู้สมัครที่ไม่ผ่าน/ถอนตัวเกิน ' + days + ' วัน: ' + n + ' ราย'); } catch (e) {}
  return n;
}

function aceOpsPurgeCandidates(clientUser) {
  return aceOpsRun_(clientUser, 'ops.settings', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var n = aceOpsPurgeCandidates_(actor.username);
      aceOpsAudit_(actor, 'RC_PURGE', 'Candidate', '*', { purged: n }, cid);
      return { purged: n };
    });
  });
}

/* ============================ ASSETS & UNIFORMS ============================ */

function aceOpsItemView_(item, bookings, today) {
  var active = bookings.filter(function(b) { return b.itemId === item.itemId && (b.status === 'BOOKED' || b.status === 'CHECKED_OUT'); });
  var out = active.filter(function(b) { return b.status === 'CHECKED_OUT'; }).reduce(function(a, b) { return a + b.qty; }, 0);
  var todayBooked = aceOpsBookedQty_(bookings, item.itemId, today, today, '');
  return { item: item, conditionLabel: ACE_AS_CONDITIONS[item.condition] || item.condition, checkedOut: out, bookedToday: todayBooked,
    availableToday: ACE_AS_UNAVAILABLE.indexOf(item.condition) >= 0 || item.status !== 'ACTIVE' ? 0 : Math.max(0, item.qty - todayBooked), upcoming: active.length };
}

function aceOpsListItems(clientUser) {
  return aceOpsRun_(clientUser, 'ops.assets', function() {
    var bookings = aceOpsBookings_(), today = aceOpsToday_();
    return { items: aceOpsItems_().map(function(i) { return aceOpsItemView_(i, bookings, today); }), today: today };
  });
}

function aceOpsGetItem(clientUser, itemId) {
  return aceOpsRun_(clientUser, 'ops.assets', function() {
    var item = aceOpsItems_().filter(function(i) { return i.itemId === String(itemId || ''); })[0];
    if (!item) return aceHubFail_('NOT_FOUND', 'ไม่พบรายการ');
    var bookings = aceOpsBookings_();
    var moves = aceHubReadObjects_(ACE_OPS_SHEETS.AS_MOVES).filter(function(m) { return aceOpsText_(m.ItemID) === item.itemId; }).map(function(m) {
      return { action: aceOpsText_(m.Action), qtyDelta: Number(aceOpsText_(m.QtyDelta)) || 0, detail: aceOpsText_(m.Detail), at: aceOpsText_(m.At), by: aceOpsText_(m.By) };
    }).reverse().slice(0, 100);
    var view = aceOpsItemView_(item, bookings, aceOpsToday_());
    view.bookings = bookings.filter(function(b) { return b.itemId === item.itemId; }).sort(function(a, b) { return String(b.startDate).localeCompare(String(a.startDate)); }).slice(0, 100);
    view.moves = moves;
    return view;
  });
}

function aceOpsMove_(itemId, action, delta, detail, by) {
  aceHubAppendRows_(ACE_OPS_SHEETS.AS_MOVES, [{ MoveID: aceOpsNewId_('MV'), ItemID: itemId, Action: action, QtyDelta: delta, Detail: String(detail || '').slice(0, 300), At: nowText_(), By: by }]);
}

function aceOpsSaveItem(clientUser, input) {
  return aceOpsRun_(clientUser, 'ops.assets', function(actor, cid) {
    var x = input || {};
    var name = String(x.name || '').trim().slice(0, 120);
    if (!name) return aceHubFail_('BAD_INPUT', 'กรุณาระบุชื่อรายการ');
    var kind = x.kind === 'UNIFORM' ? 'UNIFORM' : 'ASSET';
    var condition = ACE_AS_CONDITIONS[x.condition] ? x.condition : 'GOOD';
    return aceOpsWithLock_(function() {
      var items = aceOpsItems_();
      var code = String(x.code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 30);
      var row = { Kind: kind, Name: name, Category: String(x.category || '').slice(0, 60), Size: String(x.size || '').slice(0, 20), Condition: condition,
        Location: String(x.location || '').slice(0, 80), Note: String(x.note || '').slice(0, 500), UpdatedAt: nowText_() };
      if (x.itemId) {
        var cur = items.filter(function(i) { return i.itemId === x.itemId; })[0];
        if (!cur) return aceHubFail_('NOT_FOUND', 'ไม่พบรายการ');
        if (code && items.some(function(i) { return i.code === code && i.itemId !== cur.itemId; })) return aceHubFail_('DUPLICATE', 'รหัสนี้มีอยู่แล้ว');
        if (code) row.Code = code;
        row.Status = x.status === 'RETIRED' ? 'RETIRED' : 'ACTIVE';
        aceHubUpdateById_(ACE_OPS_SHEETS.AS_ITEMS, 'ItemID', cur.itemId, row);
        if (cur.condition !== condition) aceOpsMove_(cur.itemId, 'CONDITION', 0, (ACE_AS_CONDITIONS[cur.condition] || cur.condition) + ' → ' + ACE_AS_CONDITIONS[condition], actor.username);
        aceOpsAudit_(actor, 'AS_ITEM_EDIT', 'Item', cur.itemId, { condition: condition, status: row.Status }, cid);
        return { itemId: cur.itemId };
      }
      var qty = kind === 'ASSET' ? 1 : Math.round(Number(x.qty));
      if (!(qty >= 1 && qty <= 100000)) return aceHubFail_('BAD_INPUT', 'จำนวนต้องมากกว่า 0');
      if (!code) code = (kind === 'ASSET' ? 'AS-' : 'UN-') + Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
      if (items.some(function(i) { return i.code === code; })) return aceHubFail_('DUPLICATE', 'รหัสนี้มีอยู่แล้ว');
      var id = aceOpsNewId_('IT');
      row.ItemID = id; row.Code = code; row.Qty = qty; row.Status = 'ACTIVE'; row.CreatedAt = nowText_(); row.CreatedBy = actor.username;
      aceHubAppendRows_(ACE_OPS_SHEETS.AS_ITEMS, [row]);
      aceOpsMove_(id, 'CREATE', qty, 'ลงทะเบียน ' + name, actor.username);
      aceOpsAudit_(actor, 'AS_ITEM_CREATE', 'Item', id, { code: code, qty: qty }, cid);
      return { itemId: id };
    });
  });
}

// Inventory count: the counted stock replaces the system number, never below the units out now.
function aceOpsCountItem(clientUser, itemId, counted, reason) {
  return aceOpsRun_(clientUser, 'ops.assets', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var item = aceOpsItems_().filter(function(i) { return i.itemId === String(itemId || ''); })[0];
      if (!item) return aceHubFail_('NOT_FOUND', 'ไม่พบรายการ');
      var n = Math.round(Number(counted));
      var why = String(reason || '').trim().slice(0, 300);
      if (!(n >= 0 && n <= 100000) || String(counted).trim() === '') return aceHubFail_('BAD_INPUT', 'จำนวนที่นับได้ไม่ถูกต้อง');
      if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผล / รอบการนับ');
      if (item.kind === 'ASSET' && n > 1) return aceHubFail_('BAD_INPUT', 'ทรัพย์สินหนึ่งรายการมีจำนวน 1 ชิ้น');
      var out = aceOpsBookings_().filter(function(b) { return b.itemId === item.itemId && b.status === 'CHECKED_OUT'; }).reduce(function(a, b) { return a + b.qty; }, 0);
      if (n < out) return aceHubFail_('NEGATIVE_STOCK', 'มีของถูกยืมออกไป ' + out + ' ชิ้น จำนวนต้องไม่น้อยกว่านี้');
      aceHubUpdateById_(ACE_OPS_SHEETS.AS_ITEMS, 'ItemID', item.itemId, { Qty: n, UpdatedAt: nowText_() });
      aceOpsMove_(item.itemId, 'COUNT', n - item.qty, 'นับได้ ' + n + ' (เดิม ' + item.qty + ') · ' + why, actor.username);
      aceOpsAudit_(actor, 'AS_COUNT', 'Item', item.itemId, { from: item.qty, to: n, reason: why }, cid);
      return { qty: n };
    });
  });
}

// Booking for a person and a date range. Refused when the units are not free on every day (QA31).
function aceOpsBookItem(clientUser, input) {
  return aceOpsRun_(clientUser, 'ops.assets', function(actor, cid, ss) {
    var x = input || {};
    if (!aceOpsDateOk_(x.startDate) || !aceOpsDateOk_(x.endDate) || x.endDate < x.startDate) return aceHubFail_('BAD_INPUT', 'กรุณาระบุวันที่ยืมและวันที่คืน');
    var qty = Math.round(Number(x.qty) || 1);
    if (!(qty >= 1 && qty <= 10000)) return aceHubFail_('BAD_INPUT', 'จำนวนไม่ถูกต้อง');
    var person = aceOpsRoster_(ss).filter(function(p) { return p.personKey === String(x.personKey || ''); })[0];
    if (!person) return aceHubFail_('BAD_INPUT', 'กรุณาเลือกพนักงานจากรายชื่อ');
    var idem = String(x.idemKey || '').slice(0, 60);
    return aceOpsWithLock_(function() {
      var item = aceOpsItems_().filter(function(i) { return i.itemId === String(x.itemId || ''); })[0];
      if (!item || item.status !== 'ACTIVE') return aceHubFail_('NOT_FOUND', 'ไม่พบรายการ หรือเลิกใช้แล้ว');
      if (ACE_AS_UNAVAILABLE.indexOf(item.condition) >= 0) return aceHubFail_('UNAVAILABLE', 'รายการนี้อยู่ในสถานะ "' + ACE_AS_CONDITIONS[item.condition] + '" ยืมไม่ได้');
      var bookings = aceOpsBookings_();
      if (idem) { var dup = bookings.filter(function(b) { return b.idemKey === idem; })[0]; if (dup) return { bookingId: dup.bookingId, duplicate: true }; }
      var used = aceOpsBookedQty_(bookings, item.itemId, x.startDate, x.endDate, '');
      if (used + qty > item.qty) return aceHubFail_('CONFLICT', 'ช่วงวันที่นี้เหลือว่าง ' + Math.max(0, item.qty - used) + ' ชิ้น (มีการจองอยู่แล้ว ' + used + ' ชิ้น)');
      var id = aceOpsNewId_('BK');
      aceHubAppendRows_(ACE_OPS_SHEETS.AS_BOOKINGS, [{ BookingID: id, ItemID: item.itemId, Qty: qty, PersonKey: person.personKey, PersonName: person.stgeName, Team: person.team,
        StartDate: x.startDate, EndDate: x.endDate, Status: 'BOOKED', Purpose: String(x.purpose || '').slice(0, 200), CreatedAt: nowText_(), CreatedBy: actor.username, IdemKey: idem }]);
      aceOpsMove_(item.itemId, 'BOOK', 0, 'จองให้ ' + person.stgeName + ' ' + qty + ' ชิ้น ' + x.startDate + ' ถึง ' + x.endDate, actor.username);
      aceOpsAudit_(actor, 'AS_BOOK', 'Booking', id, { item: item.code, qty: qty, person: person.stgeName, from: x.startDate, to: x.endDate }, cid);
      return { bookingId: id };
    });
  });
}

// BOOKED → CHECKED_OUT → RETURNED, or BOOKED → CANCELLED, or CHECKED_OUT → LOST.
function aceOpsBookingAction(clientUser, bookingId, action, input) {
  return aceOpsRun_(clientUser, 'ops.assets', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var b = aceOpsBookings_().filter(function(x) { return x.bookingId === String(bookingId || ''); })[0];
      if (!b) return aceHubFail_('NOT_FOUND', 'ไม่พบการจอง');
      var item = aceOpsItems_().filter(function(i) { return i.itemId === b.itemId; })[0];
      var x = input || {}, now = nowText_(), patch = {};
      if (action === 'CHECKOUT' && b.status === 'BOOKED') { patch = { Status: 'CHECKED_OUT', CheckoutAt: now, CheckoutBy: actor.username }; }
      else if (action === 'CANCEL' && b.status === 'BOOKED') { patch = { Status: 'CANCELLED', Note: String(x.note || '').slice(0, 300) }; }
      else if (action === 'RETURN' && b.status === 'CHECKED_OUT') {
        var cond = ACE_AS_CONDITIONS[x.condition] ? x.condition : 'GOOD';
        patch = { Status: 'RETURNED', ReturnAt: now, ReturnBy: actor.username, ReturnCondition: cond, Note: String(x.note || '').slice(0, 300) };
        if (item && cond !== 'GOOD' && item.kind === 'ASSET') aceHubUpdateById_(ACE_OPS_SHEETS.AS_ITEMS, 'ItemID', item.itemId, { Condition: cond, UpdatedAt: now });
      } else if (action === 'LOST' && b.status === 'CHECKED_OUT') {
        var why = String(x.note || '').trim().slice(0, 300);
        if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุรายละเอียดการสูญหาย');
        patch = { Status: 'LOST', ReturnAt: now, ReturnBy: actor.username, ReturnCondition: 'LOST', Note: why };
        if (item) {
          if (item.kind === 'ASSET') aceHubUpdateById_(ACE_OPS_SHEETS.AS_ITEMS, 'ItemID', item.itemId, { Condition: 'LOST', UpdatedAt: now });
          else aceHubUpdateById_(ACE_OPS_SHEETS.AS_ITEMS, 'ItemID', item.itemId, { Qty: Math.max(0, item.qty - b.qty), UpdatedAt: now });
        }
      } else return aceHubFail_('INVALID_TRANSITION', 'ทำรายการนี้ไม่ได้ในสถานะปัจจุบัน');
      aceHubUpdateById_(ACE_OPS_SHEETS.AS_BOOKINGS, 'BookingID', b.bookingId, patch);
      aceOpsMove_(b.itemId, action, action === 'LOST' && item && item.kind === 'UNIFORM' ? -b.qty : 0, b.personName + ' ' + b.qty + ' ชิ้น' + (patch.Note ? ' · ' + patch.Note : ''), actor.username);
      aceOpsAudit_(actor, 'AS_' + action, 'Booking', b.bookingId, { item: b.itemId, person: b.personName }, cid);
      return { status: patch.Status };
    });
  });
}

/* =========================== PROCUREMENT & BUDGET =========================== */

function aceOpsBudgetFor_(department, month, budgets, requests, ignoreId) {
  var b = budgets.filter(function(x) { return x.department === department && x.month === month && x.status === 'ACTIVE'; })[0];
  if (!b) return null;
  var reqs = requests.filter(function(r) { return r.department === department && r.month === month; });
  var use = aceOpsBudgetUse_(b.amountMinor, reqs, ignoreId);
  use.budgetId = b.budgetId; use.department = department; use.month = month; use.note = b.note;
  return use;
}

function aceOpsListBuy(clientUser, month) {
  return aceOpsRun_(clientUser, 'ops.buy', function(actor) {
    var m = aceOpsMonthOk_(month) ? month : aceOpsToday_().slice(0, 7);
    var budgets = aceOpsBudgets_(), requests = aceOpsBuyRequests_();
    var depts = {};
    budgets.forEach(function(b) { if (b.month === m && b.status === 'ACTIVE') depts[b.department] = 1; });
    return { month: m, budgets: Object.keys(depts).map(function(d) { return aceOpsBudgetFor_(d, m, budgets, requests, ''); }),
      requests: requests.filter(function(r) { return r.month === m; }).sort(function(a, b) { return String(b.requestedAt).localeCompare(String(a.requestedAt)); }),
      canApprove: aceOpsHas_(actor, 'ops.buy.approve'), canBudget: aceOpsHas_(actor, 'ops.budget') };
  });
}

function aceOpsSaveBudget(clientUser, input) {
  return aceOpsRun_(clientUser, 'ops.budget', function(actor, cid) {
    var x = input || {};
    var dept = String(x.department || '').trim().slice(0, 60);
    var amount = aceOpsToMinor_(x.amount);
    if (!dept || !aceOpsMonthOk_(x.month)) return aceHubFail_('BAD_INPUT', 'กรุณาระบุแผนกและเดือน');
    if (amount === null || amount < 0 || amount > 1e12) return aceHubFail_('BAD_INPUT', 'กรุณาระบุงบประมาณ');
    return aceOpsWithLock_(function() {
      var budgets = aceOpsBudgets_(), requests = aceOpsBuyRequests_();
      var cur = budgets.filter(function(b) { return b.department === dept && b.month === x.month && b.status === 'ACTIVE'; })[0];
      if (cur) {
        var use = aceOpsBudgetUse_(amount, requests.filter(function(r) { return r.department === dept && r.month === x.month; }), '');
        if (use.availableMinor < 0) return aceHubFail_('NEGATIVE_BUDGET', 'งบใหม่น้อยกว่ายอดที่อนุมัติ/ใช้ไปแล้ว');
        aceHubUpdateById_(ACE_OPS_SHEETS.BUY_BUDGETS, 'BudgetID', cur.budgetId, { AmountMinor: amount, Note: String(x.note || '').slice(0, 300), UpdatedAt: nowText_() });
        aceOpsAudit_(actor, 'BUY_BUDGET_EDIT', 'Budget', cur.budgetId, { from: cur.amountMinor, to: amount }, cid);
        return { budgetId: cur.budgetId };
      }
      var id = aceOpsNewId_('BG');
      aceHubAppendRows_(ACE_OPS_SHEETS.BUY_BUDGETS, [{ BudgetID: id, Department: dept, Month: x.month, AmountMinor: amount, Note: String(x.note || '').slice(0, 300), Status: 'ACTIVE',
        CreatedAt: nowText_(), CreatedBy: actor.username, UpdatedAt: nowText_() }]);
      var s = aceHubReadJsonProp_(ACE_OPS_SETTINGS_KEY, {});
      var d = Array.isArray(s.departments) ? s.departments : [];
      if (d.indexOf(dept) < 0) { d.push(dept); s.departments = d.slice(0, 50); PropertiesService.getScriptProperties().setProperty(ACE_OPS_SETTINGS_KEY, JSON.stringify(s)); }
      aceOpsAudit_(actor, 'BUY_BUDGET_CREATE', 'Budget', id, { department: dept, month: x.month, amount: amount }, cid);
      return { budgetId: id };
    });
  });
}

function aceOpsSubmitBuy(clientUser, input) {
  return aceOpsRun_(clientUser, 'ops.buy', function(actor, cid) {
    var x = input || {};
    var dept = String(x.department || '').trim().slice(0, 60);
    var title = String(x.title || '').trim().slice(0, 160);
    if (!dept || !aceOpsMonthOk_(x.month) || !title) return aceHubFail_('BAD_INPUT', 'กรุณาระบุแผนก เดือน และหัวข้อ');
    var items = aceOpsCleanItems_(x.items);
    if (!items) return aceHubFail_('BAD_INPUT', 'กรุณาระบุรายการ จำนวน และราคาต่อหน่วยให้ครบ');
    var idem = String(x.idemKey || '').slice(0, 60);
    return aceOpsWithLock_(function() {
      var requests = aceOpsBuyRequests_();
      if (idem) { var dup = requests.filter(function(r) { return r.idemKey === idem; })[0]; if (dup) return { requestId: dup.requestId, duplicate: true }; }
      if (!aceOpsBudgetFor_(dept, x.month, aceOpsBudgets_(), requests, '')) return aceHubFail_('NO_BUDGET', 'แผนกนี้ยังไม่มีงบของเดือนนี้');
      var id = aceOpsNewId_('PR');
      aceHubAppendRows_(ACE_OPS_SHEETS.BUY_REQUESTS, [{ RequestID: id, Department: dept, Month: x.month, Title: title, Items: JSON.stringify(items.items), TotalMinor: items.totalMinor,
        Vendor: String(x.vendor || '').slice(0, 120), Status: 'SUBMITTED', Version: 1, RequestedBy: actor.username, RequestedAt: nowText_(), IdemKey: idem, UpdatedAt: nowText_() }]);
      aceOpsAudit_(actor, 'BUY_SUBMIT', 'PurchaseRequest', id, { department: dept, totalMinor: items.totalMinor }, cid);
      return { requestId: id };
    });
  });
}

// APPROVE (reserves budget, never past what is left) / REJECT / ORDER / RECEIVE / CANCEL.
function aceOpsBuyAction(clientUser, requestId, action, input) {
  return aceOpsRun_(clientUser, 'ops.buy', function(actor, cid) {
    return aceOpsWithLock_(function() {
      var requests = aceOpsBuyRequests_();
      var r = requests.filter(function(x) { return x.requestId === String(requestId || ''); })[0];
      if (!r) return aceHubFail_('NOT_FOUND', 'ไม่พบคำขอซื้อ');
      var x = input || {};
      if (Number(x.version) !== r.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
      var now = nowText_(), patch = { Version: r.version + 1, UpdatedAt: now };
      var why = String(x.reason || '').trim().slice(0, 300);
      if (action === 'APPROVE' || action === 'REJECT') {
        if (!aceOpsHas_(actor, 'ops.buy.approve')) return aceHubFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์อนุมัติการซื้อ');
        if (r.status !== 'SUBMITTED') return aceHubFail_('ALREADY_DECIDED', 'คำขอนี้ถูกตัดสินไปแล้ว');
        if (aceOpsLower_(r.requestedBy) === aceOpsLower_(actor.username)) return aceHubFail_('SAME_PERSON', 'ผู้ขอซื้ออนุมัติคำขอของตัวเองไม่ได้');
        if (action === 'REJECT' && !why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผลที่ไม่อนุมัติ');
        if (action === 'APPROVE') {
          var use = aceOpsBudgetFor_(r.department, r.month, aceOpsBudgets_(), requests, r.requestId);
          if (!use) return aceHubFail_('NO_BUDGET', 'แผนกนี้ยังไม่มีงบของเดือนนี้');
          if (r.totalMinor > use.availableMinor) return aceHubFail_('OVER_BUDGET', 'งบคงเหลือไม่พอ (เหลือ ' + (use.availableMinor / 100).toFixed(2) + ')');
          var seq = requests.filter(function(y) { return y.poNumber && y.poNumber.indexOf('PO-' + r.month.replace('-', '')) === 0; }).length + 1;
          patch.PoNumber = 'PO-' + r.month.replace('-', '') + '-' + ('000' + seq).slice(-4);
        }
        patch.Status = action === 'APPROVE' ? 'APPROVED' : 'REJECTED'; patch.DecidedBy = actor.username; patch.DecidedAt = now; patch.Reason = why;
      } else if (action === 'ORDER') {
        if (r.status !== 'APPROVED') return aceHubFail_('INVALID_TRANSITION', 'ต้องอนุมัติก่อนสั่งซื้อ');
        patch.Status = 'ORDERED';
      } else if (action === 'RECEIVE') {
        if (r.status !== 'ORDERED' && r.status !== 'APPROVED') return aceHubFail_('INVALID_TRANSITION', 'รับของได้หลังอนุมัติ/สั่งซื้อแล้ว');
        var actual = x.actual === undefined || String(x.actual).trim() === '' ? r.totalMinor : aceOpsToMinor_(x.actual);
        if (actual === null || actual < 0) return aceHubFail_('BAD_INPUT', 'ยอดจริงไม่ถูกต้อง');
        if (actual > r.totalMinor) {
          var use2 = aceOpsBudgetFor_(r.department, r.month, aceOpsBudgets_(), requests, r.requestId);
          if (!use2 || actual > use2.availableMinor) return aceHubFail_('OVER_BUDGET', 'ยอดจริงเกินงบคงเหลือ ต้องเพิ่มงบก่อน');
        }
        patch.Status = 'RECEIVED'; patch.ReceivedBy = actor.username; patch.ReceivedAt = now; patch.ReceivedNote = String(x.note || '').slice(0, 300); patch.ActualMinor = actual;
      } else if (action === 'CANCEL') {
        if (r.status === 'RECEIVED' || r.status === 'REJECTED' || r.status === 'CANCELLED') return aceHubFail_('INVALID_TRANSITION', 'ยกเลิกไม่ได้ในสถานะนี้');
        if (aceOpsLower_(r.requestedBy) !== aceOpsLower_(actor.username) && !aceOpsHas_(actor, 'ops.buy.approve')) return aceHubFail_('FORBIDDEN', 'ยกเลิกได้เฉพาะผู้ขอหรือผู้อนุมัติ');
        if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผล');
        patch.Status = 'CANCELLED'; patch.Reason = why;
      } else return aceHubFail_('BAD_INPUT', 'คำสั่งไม่ถูกต้อง');
      aceHubUpdateById_(ACE_OPS_SHEETS.BUY_REQUESTS, 'RequestID', r.requestId, patch);
      aceOpsAudit_(actor, 'BUY_' + action, 'PurchaseRequest', r.requestId, { from: r.status, to: patch.Status, reason: why }, cid);
      return { status: patch.Status, poNumber: patch.PoNumber || r.poNumber };
    });
  });
}

/* ------------------------------ Employee view ------------------------------ */

function aceOpsMyItems(clientUser) {
  return aceOpsRun_(clientUser, 'ops.self', function(actor) {
    var items = {}; aceOpsItems_().forEach(function(i) { items[i.itemId] = i; });
    return { bookings: aceOpsBookings_().filter(function(b) { return b.personKey === actor.personKey && (b.status === 'BOOKED' || b.status === 'CHECKED_OUT'); })
      .map(function(b) { var i = items[b.itemId] || {}; return { name: i.name || '', code: i.code || '', size: i.size || '', qty: b.qty, startDate: b.startDate, endDate: b.endDate, status: b.status }; }) };
  });
}

/* ------------------------------ Settings ------------------------------ */

function aceOpsSaveSettings(clientUser, input) {
  return aceOpsRun_(clientUser, 'ops.settings', function(actor, cid) {
    var x = input || {};
    var cur = aceHubReadJsonProp_(ACE_OPS_SETTINGS_KEY, {});
    var next = Object.assign({}, cur);
    if (x.staff && typeof x.staff === 'object') {
      var staff = {};
      Object.keys(x.staff).slice(0, 50).forEach(function(u) {
        var roles = (Array.isArray(x.staff[u]) ? x.staff[u] : []).filter(function(r) { return ACE_OPS_STAFF_ROLES[r]; });
        if (roles.length) staff[aceOpsLower_(u)] = roles;
      });
      next.staff = staff;
    }
    if (x.retentionDays !== undefined) {
      var d = Math.round(Number(x.retentionDays));
      if (!(d >= 30 && d <= 3650)) return aceHubFail_('BAD_INPUT', 'ระยะเวลาเก็บข้อมูลผู้สมัครต้องอยู่ระหว่าง 30–3650 วัน');
      next.retentionDays = d;
    }
    if (x.staleDays !== undefined) {
      var sd = Math.round(Number(x.staleDays));
      if (!(sd >= 7 && sd <= 365)) return aceHubFail_('BAD_INPUT', 'จำนวนวันที่ถือว่าใบสมัครค้างต้องอยู่ระหว่าง 7–365 วัน');
      next.staleDays = sd;
    }
    if (x.rubric !== undefined) {
      var rubric = aceOpsCleanRubric_(x.rubric);
      if (!rubric) return aceHubFail_('BAD_INPUT', 'เกณฑ์ให้คะแนนต้องมีชื่อหัวข้อและน้ำหนัก (1–100) ครบทุกข้อ');
      if (JSON.stringify(rubric) !== JSON.stringify(cur.rubric || [])) { next.rubric = rubric; next.rubricVersion = (Number(cur.rubricVersion) || 0) + 1; }
    }
    if (Array.isArray(x.departments)) next.departments = x.departments.map(function(v) { return String(v).trim().slice(0, 60); }).filter(Boolean).slice(0, 50);
    if (x.applyForm !== undefined) {
      var form = aceOpsCleanApplyForm_(x.applyForm);
      if (!form) return aceHubFail_('BAD_INPUT', 'เลือกตำแหน่งที่เปิดรับอย่างน้อย 1 ตำแหน่ง');
      next.applyForm = form;
    }
    PropertiesService.getScriptProperties().setProperty(ACE_OPS_SETTINGS_KEY, JSON.stringify(next));
    bumpDataVersion_();
    aceOpsAudit_(actor, 'OPS_SETTINGS_SAVE', 'Settings', ACE_OPS_SETTINGS_KEY, { before: cur, after: next }, cid);
    return { settings: aceOpsSettings_() };
  });
}

function aceOpsSetFlag(clientUser, value) {
  return aceOpsRun_(clientUser, 'hub.flags', function(actor, cid) {
    var v = value === true ? true : (Array.isArray(value) ? value.map(function(x) { return String(x).trim(); }).filter(Boolean).slice(0, 100) : false);
    var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
    var before = flags.ops;
    flags.ops = v;
    PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
    bumpDataVersion_();
    aceOpsAudit_(actor, 'HUB_FLAG_SET', 'FeatureFlag', 'ops', { before: before, after: v }, cid);
    return { flag: aceHubFlags_().ops };
  }, { ignoreFlag: true });
}

/* ------------------------------ Page include ------------------------------ */

function aceOpsClientInclude_() {
  try {
    if (!aceHubFlagAnyOn_('ops')) return '';
    try { return HtmlService.createHtmlOutputFromFile('AceOpsUI').getContent(); } catch (missing) {}
    // The HTML file is optional: the same page is embedded below (tools/embed-ops-ui.js).
    return typeof aceOpsEmbeddedUi_ === 'function' ? aceOpsEmbeddedUi_() : '';
  } catch (e) {
    return '';
  }
}

/* --------------------- Owner functions (run in the editor) --------------------- */

// Non-destructive, idempotent: creates only missing sheets of this module and turns it on for everyone.
function aceSetupOps(pilotNames) {
  aceOpsInit_();
  var ss = getDatabase();
  var created = [];
  Object.keys(ACE_OPS_HEADERS).forEach(function(name) {
    var existed = !!ss.getSheetByName(name);
    ensureSheetWithHeaders_(ss, name, ACE_OPS_HEADERS[name]);
    if (!existed) created.push(name);
  });
  ensureSheetWithHeaders_(ss, ACE_HUB_SHEETS.AUDIT, ACE_HUB_HEADERS[ACE_HUB_SHEETS.AUDIT]);
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.ops = Array.isArray(pilotNames) && pilotNames.length ? pilotNames.map(String) : true;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_OPS_SETUP', '', 'เปิดระบบ PK / สรรหา / ทรัพย์สิน / จัดซื้อ ' + ACE_OPS_VERSION + ' สร้างชีต: ' + (created.join(', ') || 'มีครบแล้ว'));
  var msg = 'ACE PK / สรรหา / ทรัพย์สิน / จัดซื้อ ' + ACE_OPS_VERSION + ' เปิดใช้งานแล้ว (' + (flags.ops === true ? 'ทุกคน' : 'เฉพาะ ' + flags.ops.join(', ')) + '). ชีตใหม่: ' + (created.join(', ') || 'ไม่มี (มีครบแล้ว)');
  console.log(msg);
  return msg;
}

function aceDisableOps() {
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.ops = false;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_OPS_DISABLE', '', 'ปิดระบบ PK / สรรหา / ทรัพย์สิน / จัดซื้อ (ข้อมูลในชีตยังอยู่ครบ)');
  console.log('ระบบ PK / สรรหา / ทรัพย์สิน / จัดซื้อ ปิดแล้ว หน้าเว็บกลับเป็นแบบเดิมหลังรีเฟรช');
  return 'disabled';
}

// Owner: clears contact details of old rejected / withdrawn candidates (also a button in settings).
function aceOpsPurgeNow() { var n = aceOpsPurgeCandidates_('owner'); console.log('ล้างข้อมูลติดต่อผู้สมัคร ' + n + ' ราย'); return n; }

// Checks the core rules in the editor: PK ranking + tie-break, booking clash, budget, rubric.
function aceOpsSelfTest() {
  var rules = { rounds: 2, ranking: 'TOTAL', tieBreak: ['HIGHEST_ROUND'], topN: 3, scoreUnit: 'pt' };
  var e = [{ entryId: 'A', name: 'A', status: 'ACTIVE', seed: 1 }, { entryId: 'B', name: 'B', status: 'ACTIVE', seed: 2 }, { entryId: 'C', name: 'C', status: 'ACTIVE', seed: 3 }];
  var s = [{ entryId: 'A', round: 1, points: 10, status: 'ACTIVE' }, { entryId: 'A', round: 2, points: 10, status: 'ACTIVE' },
    { entryId: 'B', round: 1, points: 15, status: 'ACTIVE' }, { entryId: 'B', round: 2, points: 5, status: 'ACTIVE' }, { entryId: 'C', round: 1, points: 5, status: 'ACTIVE' }];
  var r = aceOpsRank_(rules, e, s, []);
  var b = [{ bookingId: '1', itemId: 'X', qty: 2, startDate: '2026-12-01', endDate: '2026-12-03', status: 'BOOKED' }, { bookingId: '2', itemId: 'X', qty: 1, startDate: '2026-12-05', endDate: '2026-12-05', status: 'BOOKED' }];
  var used = aceOpsBookedQty_(b, 'X', '2026-12-02', '2026-12-05', '');
  var bud = aceOpsBudgetUse_(100000, [{ requestId: 'r1', status: 'APPROVED', totalMinor: 30000 }, { requestId: 'r2', status: 'RECEIVED', totalMinor: 20000, actualMinor: 25000 }], '');
  var rt = aceOpsRubricTotal_([{ key: 'c1', weight: 2 }, { key: 'c2', weight: 1 }], { c1: 8, c2: 5 });
  var ok = r.rows[0].entryId === 'B' && r.rows[1].entryId === 'A' && r.rows[2].entryId === 'C' && used === 2 && bud.availableMinor === 45000 && rt === 70;
  var msg = (ok ? 'PASS' : 'FAIL') + ' ops: PK เสมอ 20 คะแนน ตัดสินด้วยรอบสูงสุด → ' + r.rows.map(function(x) { return x.entryId; }).join(',') + ', จองซ้อนสูงสุด ' + used + ' ชิ้น, งบคงเหลือ ' + (bud.availableMinor / 100) + ', คะแนนเกณฑ์ ' + rt;
  console.log(msg);
  return msg;
}

/* ---- BEGIN EMBEDDED AceOpsUI.html (generated by tools/embed-ops-ui.js, do not edit by hand) ---- */
function aceOpsEmbeddedUi_() {
  return "<!-- ACE OPERATIONS HUB V2.1 · Phase 5 page module (PK & events, recruitment, uniforms & assets, purchasing & budget).\nIncluded through aceHubClientInclude_ only while the feature flag ACE_HUB_FLAGS.ops is on.\nNote for editors: Apps Script strips line comments from served pages with a parser that\nis confused by tags inside script strings, so the script below uses only block comments,\nnever writes a double slash, and writes tags in strings with \\x3C. -->\n<style>\n#view-ace-ops { --op-ink: var(--lx-ink, #1b1b1a); --op-line: var(--lx-line-soft, #ebe9f2); --op-accent: #7254cc; --op-muted: #77748a; }\n#aceOpModal { --op-ink: #1b1b1a; --op-line: #ebe9f2; --op-accent: #7254cc; --op-muted: #77748a; }\n#view-ace-ops .op-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: .75rem; margin-bottom: 1rem; }\n#view-ace-ops .op-head h2 { font-size: 1.35rem; margin: 0; font-weight: 600; }\n#view-ace-ops .op-sub { color: var(--op-muted); font-size: .85rem; }\n#view-ace-ops .op-tabs { display: flex; gap: .35rem; flex-wrap: wrap; border-bottom: 1px solid var(--op-line); margin-bottom: 1rem; }\n#view-ace-ops .op-tabs button { border: 0; background: transparent; padding: .55rem .85rem; border-bottom: 2px solid transparent; color: var(--op-muted); font-weight: 500; }\n#view-ace-ops .op-tabs button.active { color: var(--op-ink); border-bottom-color: var(--op-accent); }\n#view-ace-ops .op-tabs button:focus-visible, #view-ace-ops .op-item:focus-visible { outline: 2px solid var(--op-accent); outline-offset: 2px; }\n#view-ace-ops .op-panel { background: #fff; border: 1px solid var(--op-line); border-radius: 14px; padding: 1rem; margin-bottom: 1rem; }\n#view-ace-ops .op-panel h3 { font-size: 1rem; font-weight: 600; margin-bottom: .75rem; }\n#view-ace-ops .op-toolbar { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin-bottom: .75rem; }\n#view-ace-ops .op-toolbar .form-control, #view-ace-ops .op-toolbar .form-select { width: auto; min-width: 9rem; }\n#view-ace-ops .op-list { display: flex; flex-direction: column; gap: .5rem; }\n#view-ace-ops .op-item { display: flex; align-items: center; gap: .75rem; background: #fff; border: 1px solid var(--op-line); border-radius: 12px; padding: .7rem .9rem; cursor: pointer; }\n#view-ace-ops .op-item:hover { border-color: #cfc8ea; }\n#view-ace-ops .op-ico { width: 2.1rem; height: 2.1rem; border-radius: 10px; background: #f1edfb; color: var(--op-accent); display: flex; align-items: center; justify-content: center; flex: 0 0 auto; }\n#view-ace-ops .op-main { flex: 1 1 auto; min-width: 0; }\n#view-ace-ops .op-title { font-weight: 600; }\n#view-ace-ops .op-meta { font-size: .78rem; color: var(--op-muted); }\n#view-ace-ops .op-amt { font-weight: 600; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }\n#view-ace-ops .op-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .75rem; margin-bottom: 1rem; }\n#view-ace-ops .op-card { background: #fff; border: 1px solid var(--op-line); border-radius: 12px; padding: .75rem .9rem; }\n#view-ace-ops .op-card b { display: block; font-size: 1.2rem; font-variant-numeric: tabular-nums; }\n#view-ace-ops .op-card span { font-size: .78rem; color: var(--op-muted); }\n#view-ace-ops .op-bar { height: 6px; border-radius: 999px; background: #efeef3; overflow: hidden; margin-top: .4rem; }\n#view-ace-ops .op-bar i { display: block; height: 100%; background: var(--op-accent); }\n#view-ace-ops .op-bar i.over { background: #c0392b; }\n#view-ace-ops .op-steps, #aceOpModal .op-steps { display: flex; flex-wrap: wrap; gap: .4rem; margin-bottom: 1rem; }\n#view-ace-ops .op-step, #aceOpModal .op-step { border: 1px solid var(--op-line); border-radius: 10px; padding: .35rem .6rem; font-size: .8rem; background: #fff; }\n#view-ace-ops .op-step.done, #aceOpModal .op-step.done { background: #e2f4e8; border-color: #bfe5cc; }\n#view-ace-ops .op-step.now, #aceOpModal .op-step.now { background: #e3ebfb; border-color: #c4d3f3; font-weight: 600; }\n#view-ace-ops .op-warn, #aceOpModal .op-warn { font-size: .84rem; padding: .45rem .65rem; border-radius: 8px; margin-bottom: .5rem; background: #fdf3dc; color: #6b5000; }\n#view-ace-ops table.op-table { width: 100%; font-size: .85rem; }\n#view-ace-ops table.op-table th { color: var(--op-muted); font-weight: 500; border-bottom: 1px solid var(--op-line); padding: .4rem; white-space: nowrap; }\n#view-ace-ops table.op-table td { border-bottom: 1px solid var(--op-line); padding: .45rem .4rem; vertical-align: top; }\n#view-ace-ops table.op-table td.n, #view-ace-ops table.op-table th.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }\n#view-ace-ops table.op-table input.form-control { min-width: 4.5rem; text-align: right; }\n#view-ace-ops tr.op-tie td { background: #fff7e0; }\n#view-ace-ops .op-rank { display: inline-flex; width: 1.8rem; height: 1.8rem; border-radius: 50%; align-items: center; justify-content: center; font-weight: 700; background: #efeef3; }\n#view-ace-ops .op-rank.r1 { background: #f7d774; } #view-ace-ops .op-rank.r2 { background: #d9dde4; } #view-ace-ops .op-rank.r3 { background: #e9bd8f; }\n#view-ace-ops .op-void { text-decoration: line-through; color: #9a97a8; }\n#view-ace-ops .op-note, #aceOpModal .op-note { font-size: .8rem; color: #77748a; }\n#view-ace-ops .op-form, #aceOpModal .op-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem .9rem; }\n#view-ace-ops .op-form label, #aceOpModal .op-form label { font-size: .78rem; color: #77748a; margin-bottom: .15rem; display: block; }\n#view-ace-ops .op-form .op-wide, #aceOpModal .op-form .op-wide { grid-column: 1 / -1; }\n#aceOpModal .op-checks { display: flex; flex-wrap: wrap; gap: .25rem .9rem; font-size: .85rem; max-height: 14rem; overflow: auto; border: 1px solid #ebe9f2; border-radius: 8px; padding: .5rem; }\n#aceOpModal .op-row { display: flex; gap: .4rem; margin-bottom: .35rem; align-items: center; }\n#aceOpModal table.op-table { width: 100%; font-size: .85rem; }\n#aceOpModal table.op-table td, #aceOpModal table.op-table th { padding: .35rem .3rem; border-bottom: 1px solid #f0eef5; }\n#aceOpModal table.op-table td.n, #aceOpModal table.op-table th.n { text-align: right; white-space: nowrap; }\n#aceOpModal .op-chat { display: flex; flex-direction: column; gap: .4rem; max-height: 16rem; overflow: auto; border: 1px solid #ebe9f2; border-radius: 10px; padding: .6rem; margin-bottom: .5rem; }\n#aceOpModal .op-msg { max-width: 85%; padding: .45rem .65rem; border-radius: 12px; background: #f1f3f7; font-size: .86rem; white-space: pre-line; overflow-wrap: anywhere; align-self: flex-start; }\n#aceOpModal .op-msg.out { align-self: flex-end; background: #def5e6; }\n#aceOpModal .op-msg small { display: block; color: #5d5a6e; }\n#aceOpModal .op-file img, #aceOpModal .op-file video { display: block; max-width: 100%; max-height: 26rem; border-radius: 10px; margin-top: .6rem; }\n#aceOpModal .op-file audio { width: 100%; margin-top: .6rem; }\n@media (max-width: 575.98px) {\n#view-ace-ops .op-cand { flex-wrap: wrap; }\n#view-ace-ops .op-cand .op-main { flex-basis: calc(100% - 3rem); }\n#view-ace-ops .op-cand .op-amt { margin: 0 auto 0 2.85rem; text-align: left; }\n}\n.op-line { color: #0a7a38; font-weight: 600; }\n.op-badge { display: inline-block; padding: .12rem .5rem; border-radius: 999px; font-size: .72rem; font-weight: 600; white-space: nowrap; background: #efeef3; color: #5d5a6e; }\n.op-badge.s-CONFIRMED, .op-badge.s-SUBMITTED, .op-badge.s-BOOKED, .op-badge.s-SCREENING, .op-badge.s-AUDITION { background: #e3ebfb; color: #1d3f8f; }\n.op-badge.s-LIVE, .op-badge.s-CHECKED_OUT, .op-badge.s-EVALUATED, .op-badge.s-ORDERED, .op-badge.s-PENDING { background: #fdf3dc; color: #6b5000; }\n.op-badge.s-FINAL, .op-badge.s-APPROVED, .op-badge.s-OFFER { background: #ece6fb; color: #4b2fa0; }\n.op-badge.s-ANNOUNCED, .op-badge.s-RETURNED, .op-badge.s-HIRED, .op-badge.s-RECEIVED, .op-badge.s-ACTIVE, .op-badge.s-GOOD { background: #e2f4e8; color: #17663a; }\n.op-badge.s-CANCELLED, .op-badge.s-REJECTED, .op-badge.s-LOST, .op-badge.s-WITHDRAWN, .op-badge.s-DAMAGED, .op-badge.s-VOID, .op-badge.s-RETIRED { background: #f3e9e9; color: #7a3434; }\n#aceOpLed { position: fixed; inset: 0; z-index: 2000; background: radial-gradient(circle at 20% 0%, #2a1d52, #0b0a14 60%); color: #fff; display: none; flex-direction: column; padding: 3vh 4vw; font-family: inherit; }\n#aceOpLed.on { display: flex; }\n#aceOpLed .led-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 2vh; }\n#aceOpLed h1 { font-size: 4.2vh; font-weight: 700; margin: 0; background: linear-gradient(90deg, #e255e6, #8b6fd6, #4ba3e3); -webkit-background-clip: text; background-clip: text; color: transparent; }\n#aceOpLed .led-sub { font-size: 2vh; color: #b9b3d6; }\n#aceOpLed .led-list { flex: 1 1 auto; display: flex; flex-direction: column; gap: 1.2vh; overflow: hidden; }\n#aceOpLed .led-row { display: grid; grid-template-columns: 8vh 1fr auto; align-items: center; gap: 2vw; background: rgba(255,255,255,.06); border-radius: 1.6vh; padding: 1.4vh 2vw; font-size: 3.4vh; }\n#aceOpLed .led-row.top { background: linear-gradient(90deg, rgba(226,85,230,.35), rgba(75,163,227,.2)); font-size: 4vh; }\n#aceOpLed .led-pos { font-weight: 800; text-align: center; }\n#aceOpLed .led-score { font-weight: 800; font-variant-numeric: tabular-nums; }\n#aceOpLed .led-team { font-size: 2vh; color: #b9b3d6; }\n#aceOpLed .led-close { background: rgba(255,255,255,.12); border: 0; color: #fff; border-radius: 10px; padding: .4rem .9rem; }\n@media (max-width: 768px) {\n#view-ace-ops .op-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n#view-ace-ops .op-form, #aceOpModal .op-form { grid-template-columns: 1fr; }\n#view-ace-ops .op-tabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }\n#view-ace-ops .op-tabs button { white-space: nowrap; flex: 0 0 auto; }\n#view-ace-ops .op-toolbar .form-control, #view-ace-ops .op-toolbar .form-select { min-width: 0; flex: 1 1 45%; }\n#view-ace-ops .op-hide-sm { display: none; }\n#view-ace-ops .op-scroll { overflow-x: auto; }\n}\n</style>\n<section id=\"view-ace-ops\" class=\"d-none\" aria-labelledby=\"aceOpTitle\">\n<div class=\"op-head\">\n<div>\n<h2 id=\"aceOpTitle\">PK · สรรหา · ทรัพย์สิน</h2>\n<div class=\"op-sub\" id=\"aceOpSub\">ACE Operations Hub · กิจกรรม PK สรรหา VJ/MC ชุดและอุปกรณ์ และการขอซื้อตามงบ</div>\n</div>\n</div>\n<div class=\"op-tabs\" id=\"aceOpTabs\" role=\"tablist\"></div>\n<div data-op-pane=\"pk\" class=\"d-none\"><div id=\"aceOpPk\"></div></div>\n<div data-op-pane=\"recruit\" class=\"d-none\"><div id=\"aceOpRecruit\"></div></div>\n<div data-op-pane=\"assets\" class=\"d-none\"><div id=\"aceOpAssets\"></div></div>\n<div data-op-pane=\"buy\" class=\"d-none\"><div id=\"aceOpBuy\"></div></div>\n<div data-op-pane=\"mine\" class=\"d-none\"><div id=\"aceOpMine\"></div></div>\n<div data-op-pane=\"settings\" class=\"d-none\"><div id=\"aceOpSettings\"></div></div>\n</section>\n<div class=\"modal fade\" id=\"aceOpModal\" tabindex=\"-1\" aria-labelledby=\"aceOpModalTitle\" aria-hidden=\"true\">\n<div class=\"modal-dialog modal-lg modal-dialog-scrollable modal-fullscreen-sm-down\">\n<div class=\"modal-content\">\n<div class=\"modal-header\"><h5 class=\"modal-title\" id=\"aceOpModalTitle\"></h5><button type=\"button\" class=\"btn-close\" data-bs-dismiss=\"modal\" aria-label=\"ปิด\"></button></div>\n<div class=\"modal-body\" id=\"aceOpModalBody\"></div>\n<div class=\"modal-footer\" id=\"aceOpModalFoot\"></div>\n</div>\n</div>\n</div>\n<div id=\"aceOpLed\" role=\"dialog\" aria-label=\"กระดานคะแนน PK\">\n<div class=\"led-top\"><div><h1 id=\"aceOpLedTitle\"></h1><div class=\"led-sub\" id=\"aceOpLedSub\"></div></div><button type=\"button\" class=\"led-close\" id=\"aceOpLedClose\">ปิด (Esc)</button></div>\n<div class=\"led-list\" id=\"aceOpLedList\"></div>\n</div>\n<script>\n(function aceOpsModule() {\n'use strict';\nif (window.aceOpsLoaded) return;\nwindow.aceOpsLoaded = true;\nvar st = { boot: null, tab: '', events: [], ev: null, cands: null, items: null, buy: null, month: '', ledTimer: null, ledId: '' };\nvar PK_FLOW = ['DRAFT', 'CONFIRMED', 'LIVE', 'FINAL', 'ANNOUNCED'];\nvar PK_ACTION = {\nCONFIRM: ['ยืนยันกติกา', 'btn-dark', 'เมื่อยืนยันแล้วจะแก้กติกาไม่ได้ ผู้แข่งขันทุกคนจะใช้กติกาชุดนี้'],\nSTART: ['เริ่มแข่ง (เปิดบันทึกคะแนน)', 'btn-dark', 'เริ่มแข่งแล้วจะเปลี่ยนรายชื่อผู้แข่งขันไม่ได้'],\nFINALIZE: ['ปิดคะแนน', 'btn-dark', 'ปิดคะแนนแล้วจะบันทึกคะแนนเพิ่มไม่ได้ ตรวจว่าไม่มีรายการรออนุมัติ'],\nANNOUNCE: ['ประกาศผล', 'btn-success', 'ระบบจะเก็บผลอันดับ ณ ตอนนี้ไว้เป็นผลทางการ และพนักงานจะเห็นผลนี้'],\nREOPEN: ['เปิดคะแนนใหม่', 'btn-outline-danger', 'กลับไปสถานะกำลังแข่ง เพื่อแก้คะแนน'],\nCANCEL: ['ยกเลิกกิจกรรม', 'btn-outline-danger', 'ยกเลิกกิจกรรมนี้']\n};\nvar RC_FLOW = ['APPLIED', 'SCREENING', 'AUDITION', 'EVALUATED', 'OFFER', 'HIRED'];\nvar SOURCES = { WALK_IN: 'มาสมัครเอง', REFERRAL: 'มีคนแนะนำ', ONLINE: 'ออนไลน์', AGENCY: 'เอเจนซี', OTHER: 'อื่น ๆ' };\nvar BUY_FLOW = ['SUBMITTED', 'APPROVED', 'ORDERED', 'RECEIVED'];\nfunction T(tag, attrs, inner) { return '\\x3C' + tag + (attrs ? ' ' + attrs : '') + '>' + (inner == null ? '' : inner) + '\\x3C/' + tag + '>'; }\nfunction esc(v) { return String(v == null ? '' : v).replace(/[&\\x3C>\"']/g, function(c) { return { '&': '&amp;', '\\x3C': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]; }); }\nfunction el(id) { return document.getElementById(id); }\nfunction val(id) { var n = el(id); return n ? String(n.value || '').trim() : ''; }\nfunction toast(title, msg, type) { if (typeof showModalAlert === 'function') showModalAlert(title, msg, type || 'info'); }\nfunction isAdmin() { return !!(st.boot && st.boot.me.type === 'ADMIN'); }\nfunction can(p) { return !!(st.boot && st.boot.me.perms.indexOf(p) >= 0); }\nfunction money(minor) { return (Number(minor || 0) / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }\nfunction num(n) { return Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 }); }\nfunction badge(s, label) { return T('span', 'class=\"op-badge s-' + esc(s) + '\"', esc(label || s)); }\nfunction empty(text) { return T('div', 'class=\"text-center text-muted py-4\"', esc(text)); }\nfunction thisMonth() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }\nfunction today() { var d = new Date(); return thisMonth() + '-' + ('0' + d.getDate()).slice(-2); }\nfunction idem() { return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }\nfunction opt(v, label, sel) { return T('option', 'value=\"' + esc(v) + '\"' + (sel ? ' selected' : ''), esc(label)); }\nfunction field(label, inner, wide) { return T('div', wide ? 'class=\"op-wide\"' : '', T('label', '', esc(label)) + inner); }\nfunction steps(flow, labels, now) {\nvar idx = flow.indexOf(now);\nreturn T('div', 'class=\"op-steps\"', flow.map(function(s, i) { return T('span', 'class=\"op-step' + (i < idx ? ' done' : (i === idx ? ' now' : '')) + '\"', esc(labels[s] || s)); }).join(''));\n}\nfunction rpc(method, args, onOk, onErr) {\nvar runner = google.script.run\n.withSuccessHandler(function(res) {\nif (res && res.ok) { onOk(res.data, res.meta); return; }\nvar e = res && res.error ? res.error : { code: 'UNKNOWN', message: 'ไม่ได้รับข้อมูลจากเซิร์ฟเวอร์' };\nif (onErr) onErr(e); else toast('ทำรายการไม่สำเร็จ', e.message + (res && res.meta && res.meta.correlationId ? ' (รหัส ' + res.meta.correlationId + ')' : ''), 'error');\nif (e.code === 'STALE_VERSION' && st.ev && st.tab === 'pk') loadEvent(st.ev.event.eventId);\n})\n.withFailureHandler(function(err) {\nvar e = { code: 'NETWORK', message: (err && err.message) || 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้' };\nif (onErr) onErr(e); else toast('ระบบขัดข้อง', e.message, 'error');\n});\nrunner[method].apply(runner, [currentUser].concat(args || []));\n}\n/* ---------- Modal ---------- */\nfunction modal(title, body, foot) {\nel('aceOpModalTitle').textContent = title;\nel('aceOpModalBody').innerHTML = body;\nel('aceOpModalFoot').innerHTML = foot || closeBtn();\nvar m = bootstrap.Modal.getOrCreateInstance(el('aceOpModal'));\nm.show();\nreturn m;\n}\nfunction closeModal() { var m = bootstrap.Modal.getInstance(el('aceOpModal')); if (m) m.hide(); }\nfunction busy(btn, on) { if (btn) btn.disabled = !!on; }\nfunction closeBtn(extra) { return T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary' + (extra ? ' ' + extra : '') + '\" data-bs-dismiss=\"modal\"', 'ปิด'); }\nfunction okBtn(id, label, cls) { return closeBtn('me-auto') + T('button', 'type=\"button\" class=\"btn btn-sm ' + (cls || 'btn-dark') + '\" id=\"' + id + '\"', esc(label)); }\nfunction onOk(id, fn) { var b = el(id); if (b) b.addEventListener('click', function() { fn(b); }); }\n/* Ask for confirmation (and a reason when needed) in the module modal, never with window.confirm. */\nfunction ask(title, text, needReason, okLabel, done) {\nvar body = T('p', 'class=\"mb-2\"', esc(text)) + (needReason ? T('label', 'class=\"op-note\" for=\"aceOpAskReason\"', 'เหตุผล (บังคับ)') + T('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpAskReason\" rows=\"2\" maxlength=\"300\"', '') : '');\nmodal(title, body, okBtn('aceOpAskOk', okLabel || 'ยืนยัน'));\nonOk('aceOpAskOk', function(b) {\nvar reason = needReason ? val('aceOpAskReason') : '';\nif (needReason && !reason) { toast('ข้อมูลไม่ครบ', 'กรุณาระบุเหตุผล', 'warning'); return; }\ndone(reason, b);\n});\n}\n/* ---------- Navigation (no change to existing tabs) ---------- */\nfunction installNav() {\nif (el('aceOpNavLink')) return;\nvar view = el('view-ace-ops');\nvar login = el('view-login');\nvar host = login ? login.parentNode : el('main-content');\nif (!view || !host) return;\nhost.appendChild(view);\n['aceOpModal', 'aceOpLed'].forEach(function(id) { var n = el(id); if (n && n.parentNode !== document.body) document.body.appendChild(n); });\nvar link = document.createElement('a');\nlink.className = 'nav-link';\nlink.id = 'aceOpNavLink';\nlink.setAttribute('role', 'button');\nlink.setAttribute('tabindex', '0');\nif (isAdmin()) {\nvar nav = el('navAdmin');\nif (!nav) return;\nvar title = el('aceNavTitle') || el('aceSchNavTitle') || el('aceWkNavTitle') || el('acePyNavTitle') || el('aceLnNavTitle');\nif (!title) {\ntitle = document.createElement('div');\ntitle.className = 'nav-section-title';\ntitle.id = 'aceOpNavTitle';\ntitle.textContent = 'ACE Operations Hub';\nnav.insertBefore(title, nav.firstChild);\n}\nlink.innerHTML = T('i', 'class=\"fa-solid fa-trophy\"', '') + ' ' + T('span', '', 'PK · สรรหา · ทรัพย์สิน');\nvar after = el('aceLnNavLink') || el('acePyNavLink') || el('aceWkNavLink') || el('aceSchNavLink') || el('aceNavLink') || title;\nnav.insertBefore(link, after.nextSibling);\n} else {\nvar navE = el('navEmployee');\nif (!navE) return;\nlink.innerHTML = T('i', 'class=\"fa-solid fa-trophy\"', '') + ' ' + T('span', '', 'PK & ชุดที่ยืม');\nnavE.appendChild(link);\n}\nvar open = function() {\ndocument.querySelectorAll('.nav-link[data-tab], .mobile-nav-item').forEach(function(n) { n.classList.remove('active'); });\nif (window.innerWidth <= 768 && window.$) { $('#sidebar').removeClass('active'); $('#sidebarOverlay').removeClass('active'); $('body').removeClass('sidebar-open'); }\nopenPage();\n};\nlink.addEventListener('click', open);\nlink.addEventListener('keydown', function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });\nif (!window.aceOpsShowViewWrapped) {\nwindow.aceOpsShowViewWrapped = true;\nvar originalShowView = window.showView;\nwindow.showView = function() {\nvar v = el('view-ace-ops'); if (v) v.classList.add('d-none');\nvar l = el('aceOpNavLink'); if (l) l.classList.remove('active');\nreturn originalShowView.apply(this, arguments);\n};\n}\n}\nfunction removeUi() {\n['aceOpNavLink', 'aceOpNavTitle'].forEach(function(id) { var n = el(id); if (n) n.parentNode.removeChild(n); });\nvar v = el('view-ace-ops'); if (v) v.classList.add('d-none');\ncloseLed();\n}\n/* The HR page and HR accounts (hrView_ in Index.html) use only the recruitment part of this module. */\nfunction hrOnly() { return isAdmin() && typeof hrView_ === 'function' && hrView_(); }\nfunction tabsFor() {\nif (hrOnly()) return can('ops.recruit') ? [['recruit', 'สรรหา']] : [];\nif (!isAdmin()) return [['pk', 'กระดานคะแนน PK'], ['mine', 'ชุด / อุปกรณ์ที่ยืม']];\nvar t = [['pk', 'PK & กิจกรรม']];\nif (can('ops.recruit')) t.push(['recruit', 'สรรหา']);\nif (can('ops.assets')) t.push(['assets', 'ชุด & ทรัพย์สิน']);\nif (can('ops.buy')) t.push(['buy', 'ขอซื้อ & งบ']);\nif (can('ops.settings')) t.push(['settings', 'ตั้งค่า']);\nreturn t;\n}\nfunction openPage(tab) {\nwindow.showView('view-login');\nel('view-login').classList.add('d-none');\nel('view-ace-ops').classList.remove('d-none');\nel('aceOpNavLink').classList.add('active');\nwindow.aceCurrentTab = 'ace-ops';\nwindow.scrollTo({ top: 0 });\nsetTab(tab || st.tab || tabsFor()[0][0]);\n}\n/* The HR menu opens recruitment through this. False until the module is ready for the signed-in account. */\nwindow.aceOpsOpenRecruit = function(want) {\nif (!st.boot || !currentUser || st.bootFor !== currentUser.sessionToken || !el('aceOpNavLink')) return false;\nif (!can('ops.recruit')) return false;\nst.want = want || null;\nopenPage('recruit');\nif (want && want.candidateId) openCandidate(want.candidateId);\nreturn true;\n};\nfunction setTab(tab) {\nst.tab = tab;\ndocument.querySelectorAll('#aceOpTabs button').forEach(function(b) { var on = b.getAttribute('data-op-tab') === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });\ndocument.querySelectorAll('#view-ace-ops [data-op-pane]').forEach(function(p) { p.classList.toggle('d-none', p.getAttribute('data-op-pane') !== tab); });\nif (tab === 'pk') loadEvents();\nif (tab === 'recruit') loadCandidates();\nif (tab === 'assets') loadItems();\nif (tab === 'buy') loadBuy();\nif (tab === 'mine') loadMine();\nif (tab === 'settings') renderSettings();\n}\nfunction setup() {\nvar hr = hrOnly();\nel('aceOpTitle').textContent = hr ? 'สรรหา' : 'PK · สรรหา · ทรัพย์สิน';\nel('aceOpSub').textContent = hr ? 'ผู้สมัคร VJ / MC ใบสมัครออนไลน์ และแชท LINE' : 'ACE Operations Hub · กิจกรรม PK สรรหา VJ/MC ชุดและอุปกรณ์ และการขอซื้อตามงบ';\nel('aceOpTabs').classList.toggle('d-none', hr);\nel('aceOpTabs').innerHTML = tabsFor().map(function(t) { return T('button', 'type=\"button\" role=\"tab\" data-op-tab=\"' + t[0] + '\"', esc(t[1])); }).join('');\n}\n/* ================================ PK ================================ */\nfunction loadEvents() {\nst.ev = null;\nel('aceOpPk').innerHTML = empty('กำลังโหลด…');\nrpc('aceOpsListEvents', [], function(d) { st.events = d.events; renderEvents(); });\n}\nfunction renderEvents() {\nvar tools = can('ops.pk') ? T('div', 'class=\"op-toolbar\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" data-op-do=\"pk-new\"', '+ กิจกรรม PK ใหม่') +\nT('span', 'class=\"op-note\"', 'ระบบไม่ตั้งกติกาหรือรางวัลเอง ผู้จัดกรอกเองและต้องให้ผู้มีสิทธิ์อนุมัติยืนยันก่อนเริ่มแข่ง')) : '';\nvar list = st.events.length ? st.events.map(function(e) {\nreturn T('div', 'class=\"op-item\" tabindex=\"0\" data-op-event=\"' + esc(e.eventId) + '\"',\nT('div', 'class=\"op-ico\"', T('i', 'class=\"fa-solid fa-trophy\"', '')) +\nT('div', 'class=\"op-main\"', T('div', 'class=\"op-title\"', esc(e.name)) + T('div', 'class=\"op-meta\"', esc(e.startDate + (e.endDate && e.endDate !== e.startDate ? ' ถึง ' + e.endDate : '')) + ' · ' + (e.format === 'TEAM' ? 'แข่งแบบทีม' : 'แข่งรายบุคคล'))) +\nbadge(e.status, e.statusLabel));\n}).join('') : empty(can('ops.pk') ? 'ยังไม่มีกิจกรรม' : 'ยังไม่มีกิจกรรมที่กำลังแข่งหรือประกาศผล');\nel('aceOpPk').innerHTML = tools + T('div', 'class=\"op-list\"', list);\n}\nfunction loadEvent(id) {\nel('aceOpPk').innerHTML = empty('กำลังโหลด…');\nrpc('aceOpsGetEvent', [id], function(v) { st.ev = v; renderEvent(); });\n}\nfunction rulesText(r) {\nif (!r) return '';\nvar ties = (r.tieBreak || []).map(function(t) { return st.boot.pkTieBreaks[t] || t; }).join(' → ') || 'ไม่มี (ผู้จัดกำหนดลำดับเอง)';\nreturn r.rounds + ' รอบ · ' + (st.boot.pkRankings[r.ranking] || r.ranking) + ' · หน่วย ' + r.scoreUnit + ' · ตัดสินเสมอ: ' + ties + ' · รางวัล ' + r.topN + ' อันดับแรก';\n}\nfunction rankingTable(v, compact) {\nvar rk = v.ranking || { rows: [] };\nif (!rk.rows.length) return empty('ยังไม่มีผู้แข่งขัน');\nvar r = v.event.rules || { rounds: 0 };\nvar head = T('tr', '', T('th', '', 'อันดับ') + T('th', '', 'ผู้แข่งขัน') + (compact ? '' : Array.apply(null, Array(r.rounds)).map(function(x, i) { return T('th', 'class=\"n op-hide-sm\"', 'R' + (i + 1)); }).join('') + T('th', 'class=\"n op-hide-sm\"', 'พิเศษ') + T('th', 'class=\"n op-hide-sm\"', 'ชนะรอบ')) + T('th', 'class=\"n\"', r.ranking === 'ROUND_WINS' ? 'รอบที่ชนะ' : 'คะแนนรวม'));\nvar rows = rk.rows.map(function(x) {\nvar cells = compact ? '' : Array.apply(null, Array(r.rounds)).map(function(y, i) { var s = x.rounds[i + 1]; return T('td', 'class=\"n op-hide-sm\"', s === undefined ? '–' : num(s)); }).join('') +\nT('td', 'class=\"n op-hide-sm\"', x.bonus ? num(x.bonus) : '–') + T('td', 'class=\"n op-hide-sm\"', num(x.wins));\nreturn T('tr', x.unresolved ? 'class=\"op-tie\"' : '', T('td', '', T('span', 'class=\"op-rank r' + x.rank + '\"', esc(x.rank))) +\nT('td', '', T('div', 'class=\"op-title\"', esc(x.name)) + (x.team && x.team !== x.name ? T('div', 'class=\"op-meta\"', esc(x.team)) : '') + (x.unresolved ? T('div', 'class=\"op-meta text-warning\"', 'เสมอ ต้องกำหนดลำดับ') : '')) +\ncells + T('td', 'class=\"n\"', T('b', '', num(x.score))));\n}).join('');\nreturn T('div', 'class=\"op-scroll\"', T('table', 'class=\"op-table\"', T('thead', '', head) + T('tbody', '', rows)));\n}\nfunction renderEvent() {\nvar v = st.ev, e = v.event, staff = can('ops.pk');\nvar html = T('div', 'class=\"op-toolbar\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-op-do=\"pk-back\"', '← กิจกรรมทั้งหมด') +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"pk-led\"', T('i', 'class=\"fa-solid fa-tv\"', '') + ' จอ LED') +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-op-do=\"pk-reload\"', 'โหลดใหม่'));\nhtml += T('div', 'class=\"op-panel\"', T('div', 'class=\"d-flex flex-wrap justify-content-between gap-2\"', T('div', '', T('h3', 'class=\"mb-1\"', esc(e.name)) + T('div', 'class=\"op-note\"', esc(rulesText(e.rules)))) + T('div', '', badge(e.status, v.statusLabel))) +\n(e.status === 'CANCELLED' ? '' : T('div', 'class=\"mt-2\"', steps(PK_FLOW, st.boot.pkStatus, e.status))) +\n((e.prizes || []).length ? T('div', 'class=\"op-note\"', 'รางวัล: ' + e.prizes.map(function(p) { return esc(p.place + ' ' + p.prize); }).join(' · ')) : '') +\n(e.confirmedBy ? T('div', 'class=\"op-note\"', 'ยืนยันกติกาโดย ' + esc(e.confirmedBy) + ' ' + esc(e.confirmedAt)) : '') +\n(e.announcedBy ? T('div', 'class=\"op-note\"', 'ประกาศผลโดย ' + esc(e.announcedBy) + ' ' + esc(e.announcedAt)) : '') +\n(staff && v.actions.length ? T('div', 'class=\"op-toolbar mt-3 mb-0\"', v.actions.map(function(a) { var x = PK_ACTION[a]; return T('button', 'type=\"button\" class=\"btn btn-sm ' + x[1] + '\" data-op-pkact=\"' + a + '\"', esc(x[0])); }).join('')) : ''));\nif (v.ranking && v.ranking.unresolvedTop && staff) html += T('div', 'class=\"op-warn\"', 'มีคะแนนเสมอในอันดับที่ได้รางวัลที่กติกาตัดสินไม่ได้ ผู้มีสิทธิ์อนุมัติต้องกำหนดลำดับก่อนปิดคะแนน ' + (v.canApprove ? T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark ms-2\" data-op-do=\"pk-order\"', 'กำหนดลำดับ') : ''));\nif (staff && v.pending) html += T('div', 'class=\"op-warn\"', 'มีคะแนนพิเศษ / การปรับคะแนนรออนุมัติ ' + v.pending + ' รายการ');\nvar tools = '';\nif (v.canEditRules) tools += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"pk-edit\"', 'แก้กติกา');\nif (v.canEditEntries) tools += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"pk-entries\"', 'ผู้แข่งขัน (' + v.entries.filter(function(x) { return x.status === 'ACTIVE'; }).length + ')');\nif (v.canScore) tools += T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" data-op-do=\"pk-score\"', 'บันทึกคะแนน') +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"pk-import\"', 'นำเข้าคะแนน (CSV)') +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"pk-adjust\"', 'คะแนนพิเศษ / ปรับคะแนน');\nif (tools) html += T('div', 'class=\"op-toolbar\"', tools);\nhtml += T('div', 'class=\"op-panel\"', T('h3', '', e.status === 'ANNOUNCED' ? 'ผลอย่างเป็นทางการ' : 'อันดับตอนนี้') + rankingTable(v, false));\nif (staff && v.scores) {\nvar names = {}; v.entries.forEach(function(x) { names[x.entryId] = x.name; });\nvar extra = v.scores.filter(function(s) { return s.source === 'BONUS' || s.source === 'ADJUSTMENT'; });\nif (extra.length) html += T('div', 'class=\"op-panel\"', T('h3', '', 'คะแนนพิเศษ / การปรับคะแนน') + T('div', 'class=\"op-scroll\"', T('table', 'class=\"op-table\"',\nT('thead', '', T('tr', '', T('th', '', 'ผู้แข่งขัน') + T('th', 'class=\"n\"', 'คะแนน') + T('th', '', 'เหตุผล') + T('th', '', 'ผู้ขอ') + T('th', '', 'สถานะ') + T('th', '', ''))) +\nT('tbody', '', extra.map(function(s) {\nvar acts = s.status === 'PENDING' && v.canApprove && e.status === 'LIVE' ? T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-success me-1\" data-op-adj=\"' + esc(s.scoreId) + '\" data-ok=\"1\"', 'อนุมัติ') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" data-op-adj=\"' + esc(s.scoreId) + '\" data-ok=\"0\"', 'ไม่อนุมัติ') : '';\nreturn T('tr', '', T('td', '', esc(names[s.entryId] || '')) + T('td', 'class=\"n\"', (s.points > 0 ? '+' : '') + num(s.points)) + T('td', '', esc(s.reason) + (s.decisionNote ? T('div', 'class=\"op-meta\"', esc(s.decisionNote)) : '')) +\nT('td', '', esc(s.createdBy)) + T('td', '', badge(s.status, { PENDING: 'รออนุมัติ', ACTIVE: 'อนุมัติแล้ว', REJECTED: 'ไม่อนุมัติ', VOID: 'ยกเลิก' }[s.status])) + T('td', '', acts));\n}).join('')))));\n}\nel('aceOpPk').innerHTML = html;\n}\nfunction eventForm(e) {\nvar r = (e && e.rules) || { rounds: '', ranking: 'TOTAL', tieBreak: [], topN: 3, scoreUnit: '', bonusNote: '' };\nvar ties = Object.keys(st.boot.pkTieBreaks);\nvar tieSel = function(i) { return T('select', 'class=\"form-select form-select-sm\" data-op-tie=\"' + i + '\"', opt('', '— ไม่ใช้ —', !r.tieBreak[i]) + ties.map(function(t) { return opt(t, st.boot.pkTieBreaks[t], r.tieBreak[i] === t); }).join('')); };\nvar prizes = (e && e.prizes && e.prizes.length ? e.prizes : [{ place: '', prize: '' }, { place: '', prize: '' }, { place: '', prize: '' }]);\nvar body = T('div', 'class=\"op-form\"',\nfield('ชื่อกิจกรรม', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpEvName\" maxlength=\"120\" value=\"' + esc(e ? e.name : '') + '\"'), true) +\nfield('รูปแบบ', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpEvFormat\"', opt('INDIVIDUAL', 'รายบุคคล (เลือกจากรายชื่อพนักงาน)', !e || e.format !== 'TEAM') + opt('TEAM', 'แบบทีม', e && e.format === 'TEAM'))) +\nfield('หน่วยคะแนน (เช่น เพชร, คะแนน)', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpEvUnit\" maxlength=\"30\" value=\"' + esc(r.scoreUnit) + '\"')) +\nfield('วันเริ่ม', T('input', 'type=\"date\" class=\"form-control form-control-sm\" id=\"aceOpEvStart\" value=\"' + esc(e ? e.startDate : today()) + '\"')) +\nfield('วันสิ้นสุด', T('input', 'type=\"date\" class=\"form-control form-control-sm\" id=\"aceOpEvEnd\" value=\"' + esc(e ? e.endDate : today()) + '\"')) +\nfield('จำนวนรอบ', T('input', 'type=\"number\" min=\"1\" max=\"50\" class=\"form-control form-control-sm\" id=\"aceOpEvRounds\" value=\"' + esc(r.rounds) + '\"')) +\nfield('จำนวนอันดับที่ได้รางวัล', T('input', 'type=\"number\" min=\"1\" max=\"100\" class=\"form-control form-control-sm\" id=\"aceOpEvTop\" value=\"' + esc(r.topN) + '\"')) +\nfield('วิธีจัดอันดับ', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpEvRank\"', Object.keys(st.boot.pkRankings).map(function(k) { return opt(k, st.boot.pkRankings[k], r.ranking === k); }).join('')), true) +\nfield('ลำดับการตัดสินเมื่อเสมอ (ตามกติกาที่ประกาศ)', T('div', 'class=\"op-row\"', tieSel(0) + tieSel(1) + tieSel(2)), true) +\nfield('กติกาคะแนนพิเศษ / หมายเหตุกติกา', T('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpEvBonus\" rows=\"2\" maxlength=\"300\"', esc(r.bonusNote)), true) +\nfield('รางวัล (อันดับ / รางวัล)', T('div', 'id=\"aceOpEvPrizes\"', prizes.map(function(p) { return T('div', 'class=\"op-row\"', T('input', 'class=\"form-control form-control-sm\" style=\"max-width:8rem\" data-op-place maxlength=\"30\" placeholder=\"อันดับ 1\" value=\"' + esc(p.place) + '\"') + T('input', 'class=\"form-control form-control-sm\" data-op-prize maxlength=\"120\" placeholder=\"รางวัล\" value=\"' + esc(p.prize) + '\"')); }).join('')), true) +\nfield('หมายเหตุ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpEvNote\" maxlength=\"500\" value=\"' + esc(e ? e.note : '') + '\"'), true));\nmodal(e ? 'แก้กติกากิจกรรม' : 'กิจกรรม PK ใหม่', body + T('div', 'class=\"op-note mt-2\"', 'ระบบใช้กติกาที่กรอกตรงนี้เท่านั้น ถ้าคะแนนเสมอแล้วกติกาตัดสินไม่ได้ ผู้มีสิทธิ์อนุมัติจะต้องกำหนดลำดับเองพร้อมเหตุผล'), okBtn('aceOpEvSave', 'บันทึก (ร่าง)'));\nonOk('aceOpEvSave', function(b) {\nvar tie = []; document.querySelectorAll('#aceOpModal [data-op-tie]').forEach(function(s) { if (s.value) tie.push(s.value); });\nvar places = document.querySelectorAll('#aceOpModal [data-op-place]'), pz = document.querySelectorAll('#aceOpModal [data-op-prize]'), prizesOut = [];\nfor (var i = 0; i < places.length; i++) prizesOut.push({ place: places[i].value.trim(), prize: pz[i].value.trim() });\nvar input = { eventId: e ? e.eventId : '', version: e ? e.version : 0, name: val('aceOpEvName'), format: val('aceOpEvFormat'), startDate: val('aceOpEvStart'), endDate: val('aceOpEvEnd'), note: val('aceOpEvNote'),\nprizes: prizesOut, rules: { rounds: Number(val('aceOpEvRounds')), ranking: val('aceOpEvRank'), tieBreak: tie, topN: Number(val('aceOpEvTop')), scoreUnit: val('aceOpEvUnit'), bonusNote: val('aceOpEvBonus') } };\nbusy(b, true);\nrpc('aceOpsSaveEvent', [input], function(d) { closeModal(); loadEvent(d.eventId); }, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction entriesForm() {\nvar v = st.ev, e = v.event;\nvar active = {}; v.entries.forEach(function(x) { if (x.status === 'ACTIVE') active[x.personKey || x.name] = x; });\nvar body;\nif (e.format === 'INDIVIDUAL') {\nbody = T('input', 'class=\"form-control form-control-sm mb-2\" id=\"aceOpEnQ\" placeholder=\"ค้นหาชื่อ / ทีม\"') +\nT('div', 'class=\"op-checks\" id=\"aceOpEnList\"', (st.boot.people || []).map(function(p) {\nreturn T('label', 'class=\"d-flex align-items-center gap-1\" data-q=\"' + esc((p.stgeName + ' ' + p.team).toLowerCase()) + '\"', T('input', 'type=\"checkbox\" value=\"' + esc(p.personKey) + '\"' + (active[p.personKey] ? ' checked' : '')) + esc(p.stgeName) + T('span', 'class=\"op-meta\"', esc(p.team)));\n}).join(''));\n} else {\nvar names = v.entries.filter(function(x) { return x.status === 'ACTIVE'; }).map(function(x) { return x.name; });\nbody = T('label', 'class=\"op-note\"', 'ชื่อทีม บรรทัดละหนึ่งทีม (เรียงตาม seed)') + T('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpEnTeams\" rows=\"8\"', esc((names.length ? names : (st.boot.teams || [])).join('\\n')));\n}\nmodal('ผู้แข่งขัน', body + T('div', 'class=\"op-note mt-2\"', 'ลำดับในรายการใช้เป็น seed เมื่อกติกาใช้ seed ตัดสินเสมอ'), okBtn('aceOpEnSave', 'บันทึกรายชื่อ'));\nvar q = el('aceOpEnQ');\nif (q) q.addEventListener('input', function() { var s = q.value.trim().toLowerCase(); document.querySelectorAll('#aceOpEnList label').forEach(function(l) { l.classList.toggle('d-none', !!s && l.getAttribute('data-q').indexOf(s) < 0); }); });\nonOk('aceOpEnSave', function(b) {\nvar list = [];\nif (e.format === 'INDIVIDUAL') document.querySelectorAll('#aceOpEnList input:checked').forEach(function(c, i) { list.push({ personKey: c.value, seed: i + 1 }); });\nelse val('aceOpEnTeams').split('\\n').forEach(function(n, i) { if (n.trim()) list.push({ name: n.trim(), seed: i + 1 }); });\nbusy(b, true);\nrpc('aceOpsSaveEntries', [e.eventId, list, e.version], function(view) { st.ev = view; closeModal(); renderEvent(); }, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction scoreForm() {\nvar v = st.ev, e = v.event, r = e.rules;\nvar cur = {};\n(v.scores || []).forEach(function(s) { if (s.status === 'ACTIVE' && (s.source === 'MANUAL' || s.source === 'IMPORT')) cur[s.entryId + '|' + s.round] = s.points; });\nvar entries = v.entries.filter(function(x) { return x.status === 'ACTIVE'; });\nvar head = T('tr', '', T('th', '', 'ผู้แข่งขัน') + Array.apply(null, Array(r.rounds)).map(function(x, i) { return T('th', 'class=\"n\"', 'R' + (i + 1)); }).join(''));\nvar rows = entries.map(function(x) {\nreturn T('tr', '', T('td', '', esc(x.name)) + Array.apply(null, Array(r.rounds)).map(function(y, i) {\nvar k = x.entryId + '|' + (i + 1);\nreturn T('td', 'class=\"n\"', T('input', 'type=\"number\" step=\"any\" class=\"form-control form-control-sm\" data-op-sc=\"' + esc(k) + '\" value=\"' + (cur[k] === undefined ? '' : esc(cur[k])) + '\"'));\n}).join(''));\n}).join('');\nmodal('บันทึกคะแนน (' + r.scoreUnit + ')', T('div', 'class=\"op-scroll\"', T('table', 'class=\"op-table\"', T('thead', '', head) + T('tbody', '', rows))) +\nT('div', 'class=\"op-note mt-2\"', 'ช่องว่างคือยังไม่มีคะแนน ค่าที่เปลี่ยนจะแทนค่าเดิม (ค่าเดิมเก็บไว้เป็นประวัติ) กรอกค่าเดิมซ้ำระบบจะไม่บันทึกซ้ำ'), okBtn('aceOpScSave', 'บันทึกคะแนน'));\nonOk('aceOpScSave', function(b) {\nvar rowsOut = [];\ndocument.querySelectorAll('#aceOpModal [data-op-sc]').forEach(function(i) {\nif (i.value.trim() === '') return;\nvar p = i.getAttribute('data-op-sc').split('|');\nif (cur[i.getAttribute('data-op-sc')] === Number(i.value)) return;\nrowsOut.push({ entryId: p[0], round: Number(p[1]), points: Number(i.value) });\n});\nif (!rowsOut.length) { closeModal(); return; }\nbusy(b, true);\nrpc('aceOpsSaveScores', [e.eventId, rowsOut, e.version], function(view) { st.ev = view; closeModal(); renderEvent(); toast('บันทึกแล้ว', 'เพิ่ม ' + view.saved.added + ' · แทนค่าเดิม ' + view.saved.replaced + (view.saved.skipped ? ' · ข้าม ' + view.saved.skipped : ''), 'success'); },\nfunction(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction importForm() {\nvar e = st.ev.event;\nmodal('นำเข้าคะแนนจาก CSV / ตาราง', T('div', 'class=\"op-note mb-2\"', 'วางข้อมูล 3 คอลัมน์: รอบ, ชื่อผู้แข่งขัน, คะแนน (คั่นด้วย , หรือแท็บ คัดลอกจาก Google Sheets ได้) บรรทัดแรกเป็นหัวตารางได้') +\nT('textarea', 'class=\"form-control form-control-sm font-monospace\" id=\"aceOpImText\" rows=\"9\" placeholder=\"รอบ,ชื่อ,คะแนน\"', '') + T('div', 'id=\"aceOpImPreview\" class=\"mt-2\"', ''),\ncloseBtn('me-auto') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceOpImCheck\"', 'ตรวจข้อมูล') + T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceOpImSave\" disabled', 'บันทึกคะแนน'));\nvar parsed = null;\nonOk('aceOpImCheck', function(b) {\nbusy(b, true);\nrpc('aceOpsImportScores', [e.eventId, el('aceOpImText').value, e.version], function(d) {\nbusy(b, false); parsed = d;\nel('aceOpImPreview').innerHTML = T('div', 'class=\"op-note\"', 'พร้อมบันทึก ' + d.rows.length + ' แถว' + (d.unknown.length ? ' · ไม่พบชื่อ ' + d.unknown.length + ' แถว: ' + d.unknown.slice(0, 8).map(function(u) { return esc(u.text) + ' (บรรทัด ' + u.line + ')'; }).join(', ') : '') +\n(d.bad.length ? ' · รูปแบบไม่ถูก ' + d.bad.length + ' แถว: บรรทัด ' + d.bad.slice(0, 10).map(function(x) { return x.line; }).join(', ') : ''));\nel('aceOpImSave').disabled = !d.rows.length;\n}, function(err) { busy(b, false); toast('ตรวจไม่สำเร็จ', err.message, 'error'); });\n});\nonOk('aceOpImSave', function(b) {\nif (!parsed || !parsed.rows.length) return;\nbusy(b, true);\nrpc('aceOpsSaveScores', [e.eventId, parsed.rows, st.ev.event.version], function(view) { st.ev = view; closeModal(); renderEvent(); toast('นำเข้าแล้ว', 'เพิ่ม ' + view.saved.added + ' · แทนค่าเดิม ' + view.saved.replaced, 'success'); },\nfunction(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction adjustForm() {\nvar v = st.ev, e = v.event;\nvar entries = v.entries.filter(function(x) { return x.status === 'ACTIVE'; });\nvar body = T('div', 'class=\"op-form\"',\nfield('ผู้แข่งขัน', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpAdEntry\"', entries.map(function(x) { return opt(x.entryId, x.name); }).join('')), true) +\nfield('ประเภท', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpAdKind\"', opt('BONUS', 'คะแนนพิเศษตามกติกา') + opt('ADJUSTMENT', 'ปรับคะแนน (แก้ไข / หักคะแนน)'))) +\nfield('รอบ (0 = ไม่ผูกกับรอบ)', T('input', 'type=\"number\" min=\"0\" max=\"' + e.rules.rounds + '\" class=\"form-control form-control-sm\" id=\"aceOpAdRound\" value=\"0\"')) +\nfield('คะแนน (ติดลบ = หัก)', T('input', 'type=\"number\" step=\"any\" class=\"form-control form-control-sm\" id=\"aceOpAdPts\"')) +\nfield('เหตุผล / ข้อกติกาที่อ้างอิง', T('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpAdWhy\" rows=\"2\" maxlength=\"300\"', ''), true));\nmodal('คะแนนพิเศษ / ปรับคะแนน', body + T('div', 'class=\"op-note mt-2\"', 'รายการนี้จะยังไม่นับจนกว่าผู้มีสิทธิ์อนุมัติอีกคน (ไม่ใช่ผู้ขอ) จะอนุมัติ' + (e.rules.bonusNote ? ' · กติกา: ' + esc(e.rules.bonusNote) : '')), okBtn('aceOpAdSave', 'ส่งขออนุมัติ'));\nonOk('aceOpAdSave', function(b) {\nbusy(b, true);\nrpc('aceOpsAddAdjustment', [e.eventId, { entryId: val('aceOpAdEntry'), kind: val('aceOpAdKind'), round: Number(val('aceOpAdRound')), points: val('aceOpAdPts'), reason: val('aceOpAdWhy') }, e.version],\nfunction(view) { st.ev = view; closeModal(); renderEvent(); }, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction orderForm() {\nvar v = st.ev, e = v.event;\nvar rows = v.ranking.rows.slice();\nvar draw = function() {\nreturn rows.map(function(x, i) {\nreturn T('div', 'class=\"op-row\"', T('span', 'class=\"op-rank\"', i + 1) + T('span', 'class=\"flex-grow-1\"', esc(x.name) + ' ' + T('span', 'class=\"op-meta\"', num(x.score) + (x.unresolved ? ' · เสมอ' : ''))) +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-op-up=\"' + i + '\" aria-label=\"เลื่อนขึ้น\"', '▲') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-op-down=\"' + i + '\" aria-label=\"เลื่อนลง\"', '▼'));\n}).join('');\n};\nmodal('กำหนดลำดับเมื่อเสมอ', T('div', 'class=\"op-note mb-2\"', 'ระบบใช้ลำดับนี้เฉพาะคู่ที่คะแนนและกติกาตัดสินเสมอเท่านั้น ไม่เปลี่ยนคะแนนของใคร') + T('div', 'id=\"aceOpOrd\"', draw()) +\nT('label', 'class=\"op-note mt-2\" for=\"aceOpOrdWhy\"', 'เหตุผล (บังคับ)') + T('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpOrdWhy\" rows=\"2\" maxlength=\"300\"', ''), okBtn('aceOpOrdSave', 'บันทึกลำดับ'));\nel('aceOpOrd').addEventListener('click', function(ev) {\nvar u = ev.target.closest('[data-op-up]'), d = ev.target.closest('[data-op-down]');\nvar i = u ? Number(u.getAttribute('data-op-up')) : (d ? Number(d.getAttribute('data-op-down')) : -1);\nvar j = u ? i - 1 : i + 1;\nif (i < 0 || j < 0 || j >= rows.length) return;\nvar t = rows[i]; rows[i] = rows[j]; rows[j] = t;\nel('aceOpOrd').innerHTML = draw();\n});\nonOk('aceOpOrdSave', function(b) {\nif (!val('aceOpOrdWhy')) { toast('ข้อมูลไม่ครบ', 'กรุณาระบุเหตุผล', 'warning'); return; }\nbusy(b, true);\nrpc('aceOpsSetManualOrder', [e.eventId, rows.map(function(x) { return x.entryId; }), val('aceOpOrdWhy'), e.version], function(view) { st.ev = view; closeModal(); renderEvent(); },\nfunction(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction pkAction(a) {\nvar x = PK_ACTION[a], e = st.ev.event;\nask(x[0], x[2], a === 'REOPEN' || a === 'CANCEL', x[0], function(reason, b) {\nbusy(b, true);\nrpc('aceOpsPkTransition', [e.eventId, a, reason, e.version], function(view) { st.ev = view; closeModal(); renderEvent(); }, function(err) { busy(b, false); toast('ทำรายการไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction decideAdj(id, okv) {\nvar e = st.ev.event;\nask(okv ? 'อนุมัติคะแนน' : 'ไม่อนุมัติคะแนน', okv ? 'คะแนนนี้จะถูกนับในอันดับทันที' : 'รายการนี้จะไม่ถูกนับ', !okv, okv ? 'อนุมัติ' : 'ไม่อนุมัติ', function(reason, b) {\nbusy(b, true);\nrpc('aceOpsDecideAdjustment', [e.eventId, id, okv, reason], function(view) { st.ev = view; closeModal(); renderEvent(); }, function(err) { busy(b, false); toast('ทำรายการไม่สำเร็จ', err.message, 'error'); });\n});\n}\n/* ---------- LED scoreboard ---------- */\nfunction renderLed(v) {\nel('aceOpLedTitle').textContent = v.event.name;\nel('aceOpLedSub').textContent = (v.statusLabel || '') + ' · อัปเดต ' + new Date().toLocaleTimeString('th-TH') + (v.event.rules ? ' · ' + v.event.rules.scoreUnit : '');\nvar rows = (v.ranking && v.ranking.rows) || [];\nel('aceOpLedList').innerHTML = rows.slice(0, 10).map(function(x) {\nreturn T('div', 'class=\"led-row' + (x.rank <= 3 ? ' top' : '') + '\"', T('div', 'class=\"led-pos\"', x.rank) + T('div', '', esc(x.name) + (x.team && x.team !== x.name ? T('div', 'class=\"led-team\"', esc(x.team)) : '')) + T('div', 'class=\"led-score\"', num(x.score)));\n}).join('') || T('div', 'class=\"led-sub\"', 'ยังไม่มีคะแนน');\n}\nfunction openLed() {\nif (!st.ev) return;\nst.ledId = st.ev.event.eventId;\nrenderLed(st.ev);\nel('aceOpLed').classList.add('on');\ntry { if (el('aceOpLed').requestFullscreen) el('aceOpLed').requestFullscreen(); } catch (e) {}\nclearInterval(st.ledTimer);\nst.ledTimer = setInterval(function() { rpc('aceOpsGetEvent', [st.ledId], function(v) { renderLed(v); }, function() {}); }, 15000);\n}\nfunction closeLed() {\nclearInterval(st.ledTimer); st.ledTimer = null;\nvar n = el('aceOpLed'); if (n) n.classList.remove('on');\ntry { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}\n}\n/* ============================ RECRUITMENT ============================ */\nfunction loadCandidates() {\nel('aceOpRecruit').innerHTML = empty('กำลังโหลด…');\nrpc('aceOpsListCandidates', [], function(d) { st.cands = d; renderCandidates(); });\n}\nfunction telLink(phone, cls) {\nvar n = String(phone || '').replace(/[^\\d+]/g, '');\nreturn n ? T('a', 'class=\"' + cls + '\" target=\"_top\" href=\"tel:' + esc(n) + '\" aria-label=\"โทร ' + esc(phone) + '\"', T('i', 'class=\"fa-solid fa-phone me-1\" aria-hidden=\"true\"', '') + esc(phone)) : '';\n}\nfunction followTag(c) {\nvar x = c.candidate, tag = function(cls, t) { return ' ' + T('span', 'class=\"op-badge ' + cls + '\"', esc(t)); };\nif (x.stage === 'AUDITION') return x.auditionAt ? tag('s-GOOD', 'นัด ' + slotText(x.auditionAt)) : (!x.audition.offerId ? '' : (x.audition.declinedAt ? tag('s-LOST', 'ไม่สะดวกทุกเวลา') : (x.slotsOpen.length ? tag('s-PENDING', 'รอเลือกเวลา') : tag('s-LOST', 'เวลาที่เสนอผ่านไปแล้ว'))));\nif (x.stage === 'HIRED' && !x.purgedAt) return x.employeeId ? tag('s-GOOD', 'พนักงาน ' + x.employeeId) : tag('s-PENDING', 'ยังไม่เพิ่มเป็นพนักงาน');\nreturn (c.follow === 'NOCHAT' ? tag('s-PENDING', 'ยังไม่เข้าแชท LINE') : (c.follow === 'FILES' ? tag('s-PENDING', 'ยังขาด' + c.missing.join(' และ')) :\n(x.applyCode && (x.stage === 'APPLIED' || x.stage === 'SCREENING') && x.position !== 'OTHER' ? tag('s-GOOD', 'ไฟล์ครบ') : ''))) + (isStale(c) ? tag('s-LOST', 'ค้าง ' + c.idleDays + ' วัน') : '');\n}\nfunction slotText(s) { var m = String(s || '').match(/^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}:\\d{2})/); return m ? Number(m[3]) + '/' + Number(m[2]) + ' ' + m[4] + ' น.' : String(s || ''); }\nfunction isStale(c) { return c.idleDays >= st.cands.staleDays; }\nfunction renderCandidates() {\nvar d = st.cands, q = (val('aceOpRcQ') || '').toLowerCase(), stage = val('aceOpRcStage'), follow = val('aceOpRcFollow');\nif (st.want) { q = ''; stage = ''; follow = st.want.follow || ''; st.want = null; }\nvar waiting = function(c) { return c.candidate.stage === 'APPLIED' || c.candidate.stage === 'SCREENING'; };\nvar chase = { READY: function(c) { return waiting(c) && !c.follow; }, NOCHAT: function(c) { return c.follow === 'NOCHAT'; }, FILES: function(c) { return c.follow === 'FILES'; },\nRENEW: function(c) { var x = c.candidate; return x.stage === 'AUDITION' && !x.auditionAt && !!x.audition.offerId && (!!x.audition.declinedAt || !x.slotsOpen.length); },\nROSTER: function(c) { return c.candidate.stage === 'HIRED' && !c.candidate.employeeId && !c.candidate.purgedAt; }, STALE: isStale };\nvar chaseLabel = { READY: 'พร้อมตรวจ', RENEW: 'ต้องเสนอเวลาออดิชันใหม่', ROSTER: 'รับแล้ว ยังไม่เพิ่มเป็นพนักงาน', NOCHAT: 'ยังไม่เข้าแชท LINE', FILES: 'ไฟล์ยังไม่ครบ', STALE: 'ค้างเกิน ' + d.staleDays + ' วัน' };\nvar due = {}; Object.keys(chase).forEach(function(k) { due[k] = d.candidates.filter(chase[k]).length; });\nvar counts = {}; d.candidates.forEach(function(c) { counts[c.candidate.stage] = (counts[c.candidate.stage] || 0) + 1; });\nvar tools = T('div', 'class=\"op-toolbar\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" data-op-do=\"rc-new\"', '+ ผู้สมัคร') +\n(st.boot.apply ? T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"rc-link\"', 'ลิงก์ & QR รับสมัคร') : '') +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"rc-channels\"', 'สรุปช่องทาง') +\nT('input', 'class=\"form-control form-control-sm\" id=\"aceOpRcQ\" placeholder=\"ค้นหาชื่อ\" value=\"' + esc(q) + '\"') +\nT('select', 'class=\"form-select form-select-sm\" id=\"aceOpRcStage\"', opt('', 'ทุกขั้น', !stage) + Object.keys(st.boot.rcStages).map(function(k) { return opt(k, st.boot.rcStages[k] + ' (' + (counts[k] || 0) + ')', stage === k); }).join('')) +\nT('select', 'class=\"form-select form-select-sm\" id=\"aceOpRcFollow\" aria-label=\"คนที่ต้องตาม\"', opt('', 'กรองคนที่ต้องตาม', !follow) + Object.keys(chase).map(function(k) { return opt(k, chaseLabel[k] + ' (' + due[k] + ')', follow === k); }).join('')));\nvar warn = d.rubric.length ? '' : T('div', 'class=\"op-warn\"', 'ยังไม่มีเกณฑ์ให้คะแนนออดิชัน Super Admin ตั้งได้ในแท็บตั้งค่า (ระบบไม่ตั้งเกณฑ์เอง)');\nif (due.STALE && follow !== 'STALE') warn += T('div', 'class=\"op-warn d-flex flex-wrap align-items-center gap-2\"', T('span', '', 'มีใบสมัคร ' + due.STALE + ' ใบที่ยังไม่ตัดสินและไม่มีความเคลื่อนไหวตั้งแต่ ' + d.staleDays + ' วันขึ้นไป ข้อมูลส่วนตัวจะยังไม่ถูกล้างจนกว่าจะมีผล') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"rc-stale\"', 'ดูรายชื่อ'));\nvar list = d.candidates.filter(function(c) { return (!stage || c.candidate.stage === stage) && (!follow || chase[follow](c)) && (!q || (c.candidate.name + ' ' + c.candidate.stageName).toLowerCase().indexOf(q) >= 0); }).map(function(c) {\nvar x = c.candidate;\nreturn T('div', 'class=\"op-item op-cand\" tabindex=\"0\" data-op-cand=\"' + esc(x.candidateId) + '\"', T('div', 'class=\"op-ico\"', T('i', 'class=\"fa-solid fa-user-plus\"', '')) +\nT('div', 'class=\"op-main\"', T('div', 'class=\"op-title\"', esc(x.name) + (x.stageName ? ' · ' + esc(x.stageName) : '')) + T('div', 'class=\"op-meta\"', esc(x.position) + ' · ' + esc(x.channelLabel || SOURCES[x.source] || x.source) + ' · ' + esc(String(x.createdAt).slice(0, 10)) + (x.purgedAt ? ' · ล้างข้อมูลติดต่อแล้ว' : '') + (x.lineLinked ? ' · ' + T('span', 'class=\"op-line\"', 'อยู่ในแชท LINE') : '') + (x.files.length ? ' · รูป/วิดีโอ ' + x.files.length : '') + (c.samePhone ? ' · เบอร์ซ้ำกับใบสมัครอื่น' : '')) + T('div', 'class=\"d-flex flex-wrap align-items-center gap-2 mt-1\"', followTag(c) + (c.follow || isStale(c) ? telLink(x.phone, 'btn btn-sm btn-outline-dark d-inline-flex align-items-center') : ''))) +\nT('div', 'class=\"op-amt\"', c.average === null ? T('span', 'class=\"op-meta\"', 'ยังไม่มีคะแนน') : num(c.average) + T('div', 'class=\"op-meta\"', c.judges + ' กรรมการ')) + badge(x.stage, c.stageLabel));\n}).join('') || empty('ไม่มีผู้สมัคร');\nel('aceOpRecruit').innerHTML = tools + warn + T('div', 'class=\"op-list\"', list) + T('div', 'class=\"op-note mt-2\"', 'ระบบเรียงตามคะแนนเฉลี่ยเพื่อช่วยดูเท่านั้น การรับหรือไม่รับเป็นการตัดสินของผู้มีสิทธิ์พร้อมเหตุผล ข้อมูลติดต่อของผู้ไม่ผ่าน/ถอนตัวจะถูกล้างหลัง ' + st.boot.retentionDays + ' วัน');\n}\n/* Public application form: link and QR to put in posts or on a poster. */\nfunction applyLink() {\nvar a = st.boot.apply;\nvar warn = (a.open ? '' : T('div', 'class=\"op-warn\"', 'ฟอร์มยังปิดอยู่ คนที่เปิดลิงก์นี้จะเห็นว่ายังไม่เปิดรับสมัคร Super Admin เปิดได้ในแท็บตั้งค่า')) +\n(a.line ? '' : T('div', 'class=\"op-warn\"', 'ยังไม่ได้ตั้งค่า LINE OA ผู้สมัครกรอกฟอร์มได้ แต่จะไม่ถูกพาเข้าแชท'));\nvar list = [['', 'ลิงก์กลาง (ไม่แยกช่องทาง)']].concat(Object.keys(a.channels || {}).map(function(k) { return [k, a.channels[k]]; }));\nmodal('ลิงก์ & QR รับสมัคร', warn + T('p', 'class=\"op-note\"', 'ใช้ลิงก์คนละอันกับแต่ละช่องทาง แล้วดูได้ใน \"สรุปช่องทาง\" ว่าผู้สมัครมาจากที่ไหน') +\nT('div', 'class=\"d-grid gap-2\"', list.map(function(c) { return T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark text-start\" data-op-ch=\"' + esc(c[0]) + '\"', esc(c[1])); }).join('')));\ndocument.querySelectorAll('#aceOpModal [data-op-ch]').forEach(function(b) {\nb.addEventListener('click', function() {\nvar k = b.getAttribute('data-op-ch');\n/* The share dialog opens only after this one has finished closing. */\nel('aceOpModal').addEventListener('hidden.bs.modal', function() { shareLink_(k ? 'apply:' + k : 'apply', { title: 'ลิงก์รับสมัคร' + (k ? ' · ' + a.channels[k] : ''), url: a.url + (k ? '&from=' + k : ''), warnHtml: warn }); }, { once: true });\ncloseModal();\n});\n});\n}\n/* Where applicants come from, and how many of them pass. */\nfunction channelSummary(days) {\nvar from = days ? new Date(Date.now() - days * 86400000 + 7 * 3600000).toISOString().slice(0, 10) : '', rows = {};\nst.cands.candidates.forEach(function(c) {\nvar x = c.candidate;\nif (from && String(x.createdAt).slice(0, 10) < from) return;\nvar k = x.channelLabel || (x.applyCode ? 'ลิงก์กลาง' : 'เพิ่มเอง · ' + (SOURCES[x.source] || x.source));\nvar r = rows[k] || (rows[k] = { name: k, all: 0, chat: 0, pass: 0, hired: 0 });\nr.all++;\nif (x.lineAt) r.chat++;\nif (x.stage === 'OFFER' || x.stage === 'HIRED') r.pass++;\nif (x.stage === 'HIRED') r.hired++;\n});\nvar list = Object.keys(rows).map(function(k) { return rows[k]; }).sort(function(a, b) { return b.pass - a.pass || b.all - a.all; });\nmodal('สรุปช่องทาง', T('div', 'class=\"d-flex flex-wrap gap-2 mb-3\"', [[30, '30 วัน'], [90, '90 วัน'], [0, 'ทั้งหมด']].map(function(d) { return T('button', 'type=\"button\" class=\"btn btn-sm ' + (d[0] === days ? 'btn-dark' : 'btn-outline-dark') + '\" data-op-days=\"' + d[0] + '\"', d[1]); }).join('')) +\n(list.length ? T('div', 'style=\"overflow-x:auto\"', T('table', 'class=\"op-table\"', T('thead', '', T('tr', '', T('th', '', 'ช่องทาง') + ['สมัคร', 'เข้าแชท', 'ผ่าน', 'รับแล้ว', '% ผ่าน'].map(function(h) { return T('th', 'class=\"n\"', h); }).join(''))) +\nT('tbody', '', list.map(function(r) { return T('tr', '', T('td', '', esc(r.name)) + [r.all, r.chat, r.pass, r.hired].map(function(n) { return T('td', 'class=\"n\"', num(n)); }).join('') + T('td', 'class=\"n\"', Math.round(r.pass * 100 / r.all) + '%')); }).join('')))) : empty('ไม่มีผู้สมัครในช่วงนี้')) +\nT('div', 'class=\"op-note mt-2\"', 'ผ่าน = เสนอรับเข้าหรือรับเข้าทำงานแล้ว นับตามวันที่สมัคร'));\ndocument.querySelectorAll('#aceOpModal [data-op-days]').forEach(function(b) { b.addEventListener('click', function() { channelSummary(Number(b.getAttribute('data-op-days'))); }); });\n}\n/* Audition times the applicant can tap in the LINE chat. */\nfunction offerForm(x) {\nvar a = x.audition || {}, row = function(v) { return T('input', 'type=\"datetime-local\" class=\"form-control form-control-sm mb-2\" data-op-slot aria-label=\"วันและเวลา\" value=\"' + esc(v || '') + '\"'); };\nvar old = x.slotsOpen.length ? x.slotsOpen : ['', '', ''];\nmodal('นัดออดิชันทาง LINE', T('p', '', 'ส่งให้ ' + esc(x.name) + ' แตะเลือกเวลาในแชท แล้วระบบบันทึกนัดและเตือนก่อนถึงวันให้') +\n(a.declinedAt ? T('div', 'class=\"op-warn\"', 'ผู้สมัครแจ้งว่าไม่สะดวกทุกเวลาที่เสนอครั้งก่อน ดูข้อความในแชทก่อนเสนอใหม่') : '') +\n(x.auditionAt || x.slotsOpen.length ? T('div', 'class=\"op-warn\"', 'ส่งชุดใหม่แล้ว นัดและตัวเลือกเดิมจะถูกยกเลิก') : '') +\nT('label', 'class=\"op-note\"', 'วันและเวลาที่ให้เลือก (ไม่เกิน 6)') + T('div', 'id=\"aceOpSlots\"', old.map(row).join('')) + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary mb-3\" id=\"aceOpSlotAdd\"', '+ เพิ่มเวลา') +\nT('div', 'class=\"op-form\"', field('รับกี่คนต่อเวลา', T('input', 'type=\"number\" min=\"1\" max=\"50\" class=\"form-control form-control-sm\" id=\"aceOpSeats\" value=\"' + esc(a.seats || 1) + '\"')) +\nfield('สถานที่หรือลิงก์', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpPlace\" maxlength=\"200\" value=\"' + esc(a.place) + '\"')) +\nfield('ข้อความเพิ่ม (ถ้ามี)', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpSlotNote\" maxlength=\"300\" value=\"' + esc(a.note) + '\"'), true)) +\nT('div', 'class=\"op-note mt-2\"', 'ใช้โควตา LINE 1 ข้อความ และอีก 1 ข้อความตอนเตือนก่อนนัด'), okBtn('aceOpSlotSend', 'ส่งทาง LINE', 'btn-success'));\nonOk('aceOpSlotAdd', function(b) { var box = el('aceOpSlots'); if (box.children.length < 6) box.insertAdjacentHTML('beforeend', row('')); if (box.children.length >= 6) busy(b, true); });\nonOk('aceOpSlotSend', function(b) {\nvar slots = Array.prototype.map.call(document.querySelectorAll('#aceOpModal [data-op-slot]'), function(i) { return i.value.slice(0, 16); }).filter(Boolean);\nif (!slots.length) { toast('ข้อมูลไม่ครบ', 'ใส่วันและเวลาอย่างน้อย 1 ตัวเลือก', 'warning'); return; }\nbusy(b, true);\nrpc('aceApplyOfferSlots', [x.candidateId, { slots: slots, seats: Number(val('aceOpSeats')), place: val('aceOpPlace'), note: val('aceOpSlotNote') }], function(d) {\ntoast('ส่งแล้ว', d.reminders ? 'เมื่อผู้สมัครเลือกเวลา นัดจะขึ้นในหน้านี้' : 'ส่งตัวเลือกแล้ว แต่เปิดการเตือนก่อนนัดไม่สำเร็จ ให้ Super Admin ลองส่งนัดอีกครั้งเพื่ออนุญาตสิทธิ์', d.reminders ? 'success' : 'warning');\nopenCandidate(x.candidateId); loadCandidates();\n}, function(err) { busy(b, false); toast('ส่งไม่สำเร็จ', err.message, 'error'); });\n});\n}\n/* Hired: put the person on the roster with what the application already holds. */\nfunction hireForm(x, h) {\nvar pick = function(id, list, sel, blank) { return T('select', 'class=\"form-select form-select-sm\" id=\"' + id + '\"', (blank ? opt('', blank, !sel) : '') + list.map(function(v) { return opt(v, v, v === sel); }).join('')); };\nmodal('เพิ่มเป็นพนักงาน', T('p', '', 'ระบบจะเพิ่ม ' + esc(x.name) + ' ในทะเบียนพนักงาน สร้างรหัสเข้าระบบ และเปิดเช็กลิสต์เข้างานให้') + T('div', 'class=\"op-form\"',\nfield('Stage Name', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpHiStage\" maxlength=\"150\" value=\"' + esc(x.stageName) + '\"')) +\nfield('ชื่อ-นามสกุล', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpHiName\" maxlength=\"150\" value=\"' + esc(x.name) + '\"')) +\nfield('ทีม', pick('aceOpHiTeam', h.teams, '', 'เลือกทีม')) + field('ตำแหน่ง', pick('aceOpHiRole', h.roles, h.roles.indexOf(x.position) >= 0 ? x.position : '', 'เลือกตำแหน่ง')) +\nfield('วันเริ่มงาน', T('input', 'type=\"date\" class=\"form-control form-control-sm\" id=\"aceOpHiStart\" value=\"' + today() + '\"')) + field('ประเภทการจ้าง', pick('aceOpHiType', h.contractTypes, '', 'ไม่ระบุ')) +\nfield('วันครบทดลองงาน (ถ้ามี)', T('input', 'type=\"date\" class=\"form-control form-control-sm\" id=\"aceOpHiProb\"'))), okBtn('aceOpHiSave', 'เพิ่มเป็นพนักงาน', 'btn-success'));\nonOk('aceOpHiSave', function(b) {\nvar input = { stgeName: val('aceOpHiStage'), fullName: val('aceOpHiName'), team: val('aceOpHiTeam'), role: val('aceOpHiRole'), workStart: val('aceOpHiStart'), contractType: val('aceOpHiType'), probationEnd: val('aceOpHiProb') };\nif (!input.stgeName || !input.team || !input.role || !input.workStart) { toast('ข้อมูลไม่ครบ', 'กรอก Stage Name ทีม ตำแหน่ง และวันเริ่มงาน', 'warning'); return; }\nbusy(b, true); b.textContent = 'กำลังเพิ่ม…';\nrpc('aceOpsHireToRoster', [x.candidateId, input], function(d) {\nmodal('เพิ่มเป็นพนักงานแล้ว', T('table', 'class=\"op-table\"', T('tbody', '', [['Stage Name', d.stgeName], ['ทีม', d.team], ['รหัสพนักงาน', d.employeeId], ['รหัสเข้าระบบ', d.password]].map(function(r) { return T('tr', '', T('td', 'class=\"op-note\"', esc(r[0])) + T('td', '', T('b', '', esc(r[1])))); }).join(''))) +\nT('div', 'class=\"op-note mt-2\"', 'แจ้งทีม Stage Name และรหัสเข้าระบบให้พนักงาน เอกสารและเช็กลิสต์อยู่ในแฟ้มพนักงาน') + d.notes.map(function(n) { return T('div', 'class=\"op-warn mt-2\"', esc(n)); }).join(''));\nloadCandidates();\n}, function(err) { busy(b, false); b.textContent = 'เพิ่มเป็นพนักงาน'; toast('เพิ่มไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction chatHtml(list) {\nreturn list.length ? list.map(function(m) { return T('div', 'class=\"op-msg' + (m.direction === 'OUT' ? ' out' : '') + '\"', esc(m.text) + T('small', '', esc(String(m.at).slice(0, 16)) + (m.direction === 'OUT' && m.by ? ' · ' + esc(m.by === 'system' ? 'ระบบ' : m.by) : '') + (m.status === 'FAILED' ? ' · ส่งไม่สำเร็จ' : ''))); }).join('') : T('div', 'class=\"op-note\"', 'ยังไม่มีข้อความ');\n}\n/* Ready-made texts only fill the box; a person always reads and sends them. */\nfunction chatTemplates(x) {\nvar when = String(x.auditionAt || '').match(/^(\\d{4})-(\\d{2})-(\\d{2})T?\\s?(\\d{2}:\\d{2})?/);\nreturn [['นัดออดิชัน', 'สวัสดีคุณ ' + x.name + '\\nทีมงาน ACE ขอนัดออดิชัน' + (when ? 'วันที่ ' + when[3] + '/' + when[2] + '/' + when[1] + (when[4] ? ' เวลา ' + when[4] + ' น.' : '') : 'วันที่ … เวลา …') + '\\nสถานที่: …\\nสะดวกหรือไม่ ตอบกลับในแชทนี้ได้เลย'],\n['ขอข้อมูลเพิ่ม', 'สวัสดีคุณ ' + x.name + '\\nทีมงาน ACE ขอข้อมูลเพิ่ม: …']];\n}\nfunction chatBox(x, chat) {\nif (!x.lineLinked) return x.applyCode ? T('h6', 'class=\"mt-3\"', 'แชท LINE') + T('div', 'class=\"op-note\"', 'ผู้สมัครยังไม่ได้ส่งข้อความเข้าแชท LINE โทรบอกให้พิมพ์รหัส ACE-' + esc(x.applyCode) + ' ในแชท LINE OA') : '';\nreturn T('h6', 'class=\"mt-3\"', 'แชท LINE' + (x.lineName ? ' · ' + esc(x.lineName) : '')) + T('div', 'class=\"op-chat\" id=\"aceOpChat\"', chatHtml(chat)) +\nT('div', 'class=\"d-flex flex-wrap gap-2 mb-2\"', chatTemplates(x).map(function(t, i) { return T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-op-tpl=\"' + i + '\"', esc(t[0])); }).join('')) +\nT('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpChatText\" rows=\"3\" maxlength=\"2000\" aria-label=\"ข้อความถึงผู้สมัคร\" placeholder=\"พิมพ์ข้อความถึงผู้สมัคร\"', '') +\nT('div', 'class=\"d-flex justify-content-between align-items-center gap-2 mt-2\"', T('span', 'class=\"op-note\"', 'ใช้โควตา LINE 1 ข้อความต่อการส่ง 1 ครั้ง') + T('button', 'type=\"button\" class=\"btn btn-sm btn-success\" id=\"aceOpChatSend\"', 'ส่งทาง LINE'));\n}\n/* Pictures and videos the applicant sent in the LINE chat. */\nfunction filesHtml(files) {\nreturn T('div', 'class=\"d-flex flex-wrap gap-2\"', files.map(function(f, i) {\nvar ok = f.status === 'SAVED';\nreturn T('button', 'type=\"button\" class=\"btn btn-sm ' + (ok ? 'btn-outline-dark' : 'btn-outline-danger') + '\" data-op-file=\"' + i + '\"', esc(ok ? 'ดู' + f.label + ' ' + (i + 1) + (f.size ? ' (' + num(Math.max(.1, Math.round(f.size / 104857.6) / 10)) + ' MB)' : '') : f.label + ' ' + (i + 1) + ': ' + (f.status === 'WAIT' ? 'กำลังโหลดจาก LINE' : f.error) + ' · ลองอีกครั้ง'));\n}).join('')) + T('div', 'id=\"aceOpFileView\" class=\"op-file\"', '');\n}\nfunction filesBox(v) {\nvar x = v.candidate, miss = v.follow === 'FILES' ? T('div', 'class=\"op-warn\"', 'ยังขาด' + esc(v.missing.join(' และ')) + ' ถ้าส่งเป็นลิงก์ ให้ดูในแชทด้านล่าง') : '';\nreturn x.files.length || miss ? T('h6', 'class=\"mt-3\"', 'รูปและวิดีโอ') + miss + T('div', 'id=\"aceOpFiles\"', filesHtml(x.files)) : '';\n}\nfunction bindFiles(x) {\ndocument.querySelectorAll('#aceOpFiles [data-op-file]').forEach(function(b) {\nb.addEventListener('click', function() {\nvar f = x.files[Number(b.getAttribute('data-op-file'))], old = b.textContent;\nvar fail = function(err) { busy(b, false); b.textContent = old; toast('เปิดไฟล์ไม่ได้', err.message, 'error'); };\nbusy(b, true); b.textContent = 'กำลังโหลด…';\nif (f.status !== 'SAVED') { rpc('aceApplyRetryFile', [x.candidateId, f.id], function(d) { x.files = d.files; if (el('aceOpFiles')) { el('aceOpFiles').innerHTML = filesHtml(x.files); bindFiles(x); } }, fail); return; }\nvar chunks = [];\nvar next = function(n) {\nrpc('aceApplyFilePart', [x.candidateId, f.id, n], function(d) {\nvar view = el('aceOpFileView');\nif (!view || !document.body.contains(b)) return;\nif (d.driveUrl) { busy(b, false); b.textContent = old; view.innerHTML = T('a', 'target=\"_blank\" rel=\"noopener\" href=\"' + esc(d.driveUrl) + '\"', 'ไฟล์ใหญ่ เปิดใน Google Drive'); return; }\nvar bin = atob(d.data), bytes = new Uint8Array(bin.length);\nfor (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);\nchunks.push(bytes);\nif (n + 1 < d.parts) { b.textContent = 'กำลังโหลด ' + Math.round((n + 1) / d.parts * 100) + '%'; next(n + 1); return; }\nbusy(b, false); b.textContent = old;\nif (st.fileUrl) URL.revokeObjectURL(st.fileUrl);\nst.fileUrl = URL.createObjectURL(new Blob(chunks, { type: d.type }));\nvar node = document.createElement(d.type.indexOf('image/') === 0 ? 'img' : (d.type.indexOf('audio/') === 0 ? 'audio' : 'video'));\nif (node.tagName === 'IMG') node.alt = f.label + 'จากผู้สมัคร'; else { node.controls = true; node.setAttribute('playsinline', ''); }\nnode.src = st.fileUrl;\nview.innerHTML = ''; view.appendChild(node);\n}, fail);\n};\nnext(0);\n});\n});\n}\nfunction candidateForm(c) {\nvar x = c || {};\nvar body = T('div', 'class=\"op-form\"',\nfield('ชื่อ-นามสกุล', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpCaName\" maxlength=\"120\" value=\"' + esc(x.name) + '\"')) +\nfield('ชื่อในวงการ (ถ้ามี)', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpCaStage\" maxlength=\"80\" value=\"' + esc(x.stageName) + '\"')) +\nfield('เบอร์โทร', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpCaPhone\" maxlength=\"30\" value=\"' + esc(x.phone) + '\"')) +\nfield('ช่องทางติดต่ออื่น (LINE / TikTok)', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpCaContact\" maxlength=\"120\" value=\"' + esc(x.contact) + '\"')) +\nfield('ตำแหน่ง', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpCaPos\"', ['VJ', 'MC', 'OTHER'].map(function(p) { return opt(p, p === 'OTHER' ? 'อื่น ๆ' : p, x.position === p); }).join(''))) +\nfield('มาจาก', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpCaSrc\"', Object.keys(SOURCES).map(function(k) { return opt(k, SOURCES[k], x.source === k); }).join(''))) +\nfield('ผู้แนะนำ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpCaRef\" maxlength=\"80\" value=\"' + esc(x.referredBy) + '\"')) +\nfield('นัดออดิชัน', T('input', 'type=\"datetime-local\" class=\"form-control form-control-sm\" id=\"aceOpCaAud\" value=\"' + esc(x.auditionAt) + '\"')) +\n(c ? field('ขั้นตอน', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpCaStageSel\"', ['APPLIED', 'SCREENING', 'AUDITION', 'EVALUATED', 'WITHDRAWN'].map(function(k) { return opt(k, st.boot.rcStages[k], x.stage === k); }).join('')), true) : '') +\nfield('บันทึก', T('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpCaNote\" rows=\"2\" maxlength=\"1000\"', esc(x.note)), true) +\n(c ? '' : T('label', 'class=\"op-wide d-flex gap-2 align-items-start\"', T('input', 'type=\"checkbox\" id=\"aceOpCaConsent\" class=\"mt-1\"') + T('span', '', 'ผู้สมัครยินยอมให้บริษัทเก็บข้อมูลนี้เพื่อการสรรหา และรับทราบว่าข้อมูลติดต่อจะถูกล้างเมื่อไม่ผ่านหรือถอนตัวเกิน ' + st.boot.retentionDays + ' วัน'))));\nmodal(c ? 'แก้ข้อมูลผู้สมัคร' : 'ผู้สมัครใหม่', body, okBtn('aceOpCaSave', 'บันทึก'));\nonOk('aceOpCaSave', function(b) {\nvar input = { candidateId: x.candidateId || '', version: x.version || 0, name: val('aceOpCaName'), stageName: val('aceOpCaStage'), phone: val('aceOpCaPhone'), contact: val('aceOpCaContact'),\nposition: val('aceOpCaPos'), source: val('aceOpCaSrc'), referredBy: val('aceOpCaRef'), auditionAt: val('aceOpCaAud'), note: val('aceOpCaNote'),\nstage: c ? val('aceOpCaStageSel') : 'APPLIED', consent: c ? true : !!(el('aceOpCaConsent') && el('aceOpCaConsent').checked) };\nbusy(b, true);\nrpc('aceOpsSaveCandidate', [input], function(d) { closeModal(); openCandidate(d.candidateId); loadCandidates(); }, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction openCandidate(id) {\nrpc('aceOpsGetCandidate', [id], function(v) {\nvar x = v.candidate, me = String(currentUser.username || '').toLowerCase();\nvar mine = v.scores.filter(function(s) { return s.judge.toLowerCase() === me; })[0];\nvar decided = ['HIRED', 'REJECTED', 'WITHDRAWN'].indexOf(x.stage) >= 0;\nvar info = T('table', 'class=\"op-table\"', T('tbody', '', [['ชื่อเล่น / ชื่อในวงการ', x.stageName], ['ตำแหน่ง', x.position], ['เบอร์โทร', x.phone], ['ติดต่อ', x.contact], ['มาจาก', x.channelLabel || SOURCES[x.source] || x.source], ['ผู้แนะนำ', x.referredBy],\n['นัดออดิชัน', x.auditionAt ? String(x.auditionAt).replace('T', ' ') + (x.audition.picked === x.auditionAt ? ' (ผู้สมัครเลือกเอง)' : '') : (x.stage !== 'AUDITION' || !x.audition.offerId ? '' : (x.audition.declinedAt ? 'ไม่สะดวกทุกเวลาที่เสนอ' : (x.slotsOpen.length ? 'รอผู้สมัครเลือก: ' + x.slotsOpen.map(slotText).join(', ') : 'เวลาที่เสนอผ่านไปแล้ว')))], ['รหัสพนักงาน', x.employeeId]].concat(x.details || []).concat([['บันทึก', x.note], ['ผลการตัดสิน', x.decisionReason ? x.decisionReason + ' (' + x.decisionBy + ' ' + x.decisionAt + ')' : '']]).filter(function(r) { return r[1]; }).map(function(r) {\nvar web = r[0] === 'ลิงก์ผลงาน' && /^https?:\\/\\//i.test(r[1]);\nreturn T('tr', '', T('td', 'class=\"op-note\"', esc(r[0])) + T('td', 'style=\"white-space:pre-line;overflow-wrap:anywhere\"', web ? T('a', 'target=\"_blank\" rel=\"noopener noreferrer\" href=\"' + esc(r[1]) + '\"', esc(r[1])) : (r[0] === 'เบอร์โทร' ? telLink(r[1], '') : esc(r[1]))));\n}).join('')));\nvar scoreRows = v.scores.map(function(s) { return T('tr', '', T('td', '', esc(s.judge)) + T('td', 'class=\"n\"', num(s.total)) + T('td', '', esc(s.comment) + (s.rubricVersion !== v.rubricVersion ? T('div', 'class=\"op-meta\"', 'ใช้เกณฑ์ชุดเก่า') : ''))); }).join('');\nvar rubric = !decided && x.stage !== 'OFFER' && v.rubric.length && !x.purgedAt ? T('h6', 'class=\"mt-3\"', mine ? 'คะแนนของฉัน (แก้ได้)' : 'ให้คะแนนออดิชัน (1–10)') + T('div', 'class=\"op-form\"', v.rubric.map(function(k) {\nreturn field(k.label + ' · น้ำหนัก ' + k.weight, T('input', 'type=\"number\" min=\"1\" max=\"10\" class=\"form-control form-control-sm\" data-op-rub=\"' + esc(k.key) + '\" value=\"' + esc(mine && mine.scores[k.key] !== undefined ? mine.scores[k.key] : '') + '\"'));\n}).join('') + field('ความเห็น', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpRbCmt\" maxlength=\"500\" value=\"' + esc(mine ? mine.comment : '') + '\"'), true)) : '';\nvar foot = closeBtn('me-auto');\nif (!x.purgedAt && !decided) foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceOpCaEdit\"', 'แก้ข้อมูล');\nif (x.lineLinked && !x.purgedAt && ['APPLIED', 'SCREENING', 'AUDITION'].indexOf(x.stage) >= 0) foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-success\" id=\"aceOpCaOffer\"', 'นัดออดิชันทาง LINE');\nif (v.hire) foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-success\" id=\"aceOpCaHire\"', 'เพิ่มเป็นพนักงาน');\nif (rubric) foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceOpRbSave\"', 'บันทึกคะแนน');\nif (can('ops.recruit.decide') && !decided && !x.purgedAt) {\nif (x.stage !== 'OFFER') foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-success\" data-op-dec=\"OFFER\"', 'เสนอรับเข้า');\nelse foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-success\" data-op-dec=\"HIRED\"', 'รับเข้าทำงาน');\nfoot += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" data-op-dec=\"REJECTED\"', 'ไม่ผ่าน');\n}\nmodal(x.name, steps(RC_FLOW, st.boot.rcStages, x.stage) + (x.stage === 'REJECTED' || x.stage === 'WITHDRAWN' ? T('div', 'class=\"mb-2\"', badge(x.stage, v.stageLabel)) : '') + info +\nfilesBox(v) + T('h6', 'class=\"mt-3\"', 'คะแนนจากกรรมการ' + (v.average !== null ? ' · เฉลี่ย ' + num(v.average) + ' / 100' : '')) + (scoreRows ? T('table', 'class=\"op-table\"', T('tbody', '', scoreRows)) : T('div', 'class=\"op-note\"', 'ยังไม่มี')) + rubric +\nchatBox(x, v.chat || []) + (x.stage === 'HIRED' && !x.employeeId && !x.purgedAt ? T('div', 'class=\"op-warn mt-2\"', v.hire ? 'ยังไม่อยู่ในทะเบียนพนักงาน กดเพิ่มเป็นพนักงานได้เลย' : 'ยังไม่อยู่ในทะเบียนพนักงาน ให้บัญชี HR เพิ่มจากหน้านี้') : ''), foot);\nonOk('aceOpCaEdit', function() { candidateForm(x); });\nonOk('aceOpCaOffer', function() { offerForm(x); });\nonOk('aceOpCaHire', function() { hireForm(x, v.hire); });\nbindFiles(x);\nvar log = el('aceOpChat'); if (log) log.scrollTop = log.scrollHeight;\ndocument.querySelectorAll('#aceOpModal [data-op-tpl]').forEach(function(b) { b.addEventListener('click', function() { var t = el('aceOpChatText'); t.value = chatTemplates(x)[Number(b.getAttribute('data-op-tpl'))][1]; t.focus(); }); });\nonOk('aceOpChatSend', function(b) {\nvar text = val('aceOpChatText');\nif (!text) { el('aceOpChatText').focus(); return; }\nif (text.indexOf('…') >= 0) { toast('ข้อความยังไม่ครบ', 'เติมส่วนที่เป็น … ก่อนส่ง', 'warning'); return; }\nbusy(b, true);\nrpc('aceApplyMessage', [x.candidateId, text], function(d) { busy(b, false); el('aceOpChatText').value = ''; el('aceOpChat').innerHTML = chatHtml(d.chat); el('aceOpChat').scrollTop = 1e6; }, function(err) { busy(b, false); toast('ส่งไม่สำเร็จ', err.message, 'error'); });\n});\nonOk('aceOpRbSave', function(b) {\nvar sc = {}; document.querySelectorAll('#aceOpModal [data-op-rub]').forEach(function(i) { sc[i.getAttribute('data-op-rub')] = Number(i.value); });\nbusy(b, true);\nrpc('aceOpsScoreCandidate', [x.candidateId, sc, val('aceOpRbCmt')], function(d) { toast('บันทึกแล้ว', 'คะแนนรวม ' + num(d.total) + ' / 100', 'success'); openCandidate(x.candidateId); loadCandidates(); }, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\ndocument.querySelectorAll('#aceOpModal [data-op-dec]').forEach(function(btn) {\nbtn.addEventListener('click', function() {\nvar dec = btn.getAttribute('data-op-dec');\nvar label = { OFFER: 'เสนอรับเข้า', HIRED: 'รับเข้าทำงาน', REJECTED: 'ไม่ผ่าน' }[dec];\nask(label, 'บันทึกผล \"' + label + '\" ให้ ' + x.name + ' การตัดสินนี้บันทึกชื่อคุณและเหตุผลไว้ในประวัติ', true, label, function(reason, b) {\nbusy(b, true);\nrpc('aceOpsDecideCandidate', [x.candidateId, dec, reason, x.version], function() { loadCandidates(); if (dec === 'HIRED') { openCandidate(x.candidateId); return; } closeModal(); toast('บันทึกแล้ว', label, 'success'); }, function(err) { busy(b, false); toast('ทำรายการไม่สำเร็จ', err.message, 'error'); });\n});\n});\n});\n});\n}\n/* ========================= ASSETS & UNIFORMS ========================= */\nfunction loadItems() {\nel('aceOpAssets').innerHTML = empty('กำลังโหลด…');\nrpc('aceOpsListItems', [], function(d) { st.items = d; renderItems(); });\n}\nfunction renderItems() {\nvar d = st.items, q = (val('aceOpAsQ') || '').toLowerCase(), kind = val('aceOpAsKind');\nvar total = d.items.length, out = d.items.reduce(function(a, x) { return a + x.checkedOut; }, 0), broken = d.items.filter(function(x) { return ['DAMAGED', 'IN_REPAIR', 'LOST'].indexOf(x.item.condition) >= 0; }).length;\nvar cards = T('div', 'class=\"op-cards\"', [[total, 'รายการทั้งหมด'], [out, 'ชิ้นที่ยืมออกอยู่'], [d.items.reduce(function(a, x) { return a + x.upcoming; }, 0), 'การจองที่ยังไม่คืน'], [broken, 'ชำรุด / ซ่อม / หาย']].map(function(c) { return T('div', 'class=\"op-card\"', T('b', '', num(c[0])) + T('span', '', c[1])); }).join(''));\nvar tools = T('div', 'class=\"op-toolbar\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" data-op-do=\"as-new\"', '+ ลงทะเบียนชุด / อุปกรณ์') +\nT('input', 'class=\"form-control form-control-sm\" id=\"aceOpAsQ\" placeholder=\"ค้นหาชื่อ / รหัส / ไซซ์\" value=\"' + esc(q) + '\"') +\nT('select', 'class=\"form-select form-select-sm\" id=\"aceOpAsKind\"', opt('', 'ทุกประเภท', !kind) + opt('UNIFORM', 'ชุด / ของที่มีหลายชิ้น', kind === 'UNIFORM') + opt('ASSET', 'ทรัพย์สินรายชิ้น', kind === 'ASSET')));\nvar list = d.items.filter(function(x) { var i = x.item; return (!kind || i.kind === kind) && (!q || (i.name + ' ' + i.code + ' ' + i.size + ' ' + i.category).toLowerCase().indexOf(q) >= 0); }).map(function(x) {\nvar i = x.item;\nreturn T('div', 'class=\"op-item\" tabindex=\"0\" data-op-item=\"' + esc(i.itemId) + '\"', T('div', 'class=\"op-ico\"', T('i', 'class=\"fa-solid ' + (i.kind === 'UNIFORM' ? 'fa-shirt' : 'fa-box') + '\"', '')) +\nT('div', 'class=\"op-main\"', T('div', 'class=\"op-title\"', esc(i.name) + (i.size ? ' · ไซซ์ ' + esc(i.size) : '')) + T('div', 'class=\"op-meta\"', esc(i.code) + (i.category ? ' · ' + esc(i.category) : '') + (i.location ? ' · ' + esc(i.location) : ''))) +\nT('div', 'class=\"op-amt\"', 'ว่างวันนี้ ' + num(x.availableToday) + ' / ' + num(i.qty) + (x.checkedOut ? T('div', 'class=\"op-meta\"', 'ยืมอยู่ ' + num(x.checkedOut)) : '')) +\n(i.status === 'RETIRED' ? badge('RETIRED', 'เลิกใช้') : badge(i.condition, x.conditionLabel)));\n}).join('') || empty('ยังไม่มีรายการ');\nel('aceOpAssets').innerHTML = cards + tools + T('div', 'class=\"op-list\"', list);\n}\nfunction itemForm(i) {\nvar x = i || { kind: 'UNIFORM', condition: 'GOOD' };\nvar body = T('div', 'class=\"op-form\"',\nfield('ชื่อรายการ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpItName\" maxlength=\"120\" value=\"' + esc(x.name) + '\"'), true) +\nfield('ประเภท', i ? T('input', 'class=\"form-control form-control-sm\" disabled value=\"' + (x.kind === 'ASSET' ? 'ทรัพย์สินรายชิ้น' : 'ชุด / หลายชิ้น') + '\"') : T('select', 'class=\"form-select form-select-sm\" id=\"aceOpItKind\"', opt('UNIFORM', 'ชุด / ของที่มีหลายชิ้น (นับจำนวน)', true) + opt('ASSET', 'ทรัพย์สินรายชิ้น (เช่น ไมค์ ไฟ กล้อง)'))) +\nfield('รหัส (เว้นว่างให้ระบบตั้ง)', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpItCode\" maxlength=\"30\" value=\"' + esc(x.code) + '\"')) +\nfield('หมวด', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpItCat\" maxlength=\"60\" value=\"' + esc(x.category) + '\"')) +\nfield('ไซซ์', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpItSize\" maxlength=\"20\" value=\"' + esc(x.size) + '\"')) +\n(i ? '' : field('จำนวน (ชุด)', T('input', 'type=\"number\" min=\"1\" class=\"form-control form-control-sm\" id=\"aceOpItQty\" value=\"1\"'))) +\nfield('สภาพ', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpItCond\"', Object.keys(st.boot.conditions).map(function(k) { return opt(k, st.boot.conditions[k], x.condition === k); }).join(''))) +\nfield('เก็บที่', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpItLoc\" maxlength=\"80\" value=\"' + esc(x.location) + '\"')) +\n(i ? field('สถานะ', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpItStatus\"', opt('ACTIVE', 'ใช้งาน', x.status !== 'RETIRED') + opt('RETIRED', 'เลิกใช้', x.status === 'RETIRED'))) : '') +\nfield('หมายเหตุ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpItNote\" maxlength=\"500\" value=\"' + esc(x.note) + '\"'), true));\nmodal(i ? 'แก้ข้อมูลรายการ' : 'ลงทะเบียนชุด / อุปกรณ์', body + (i ? T('div', 'class=\"op-note mt-2\"', 'เปลี่ยนจำนวนได้ที่ปุ่ม \"นับสต็อก\" เพื่อให้มีเหตุผลกำกับทุกครั้ง') : ''), okBtn('aceOpItSave', 'บันทึก'));\nonOk('aceOpItSave', function(b) {\nvar input = { itemId: x.itemId || '', name: val('aceOpItName'), kind: i ? x.kind : val('aceOpItKind'), code: val('aceOpItCode'), category: val('aceOpItCat'), size: val('aceOpItSize'), qty: val('aceOpItQty'),\ncondition: val('aceOpItCond'), location: val('aceOpItLoc'), status: val('aceOpItStatus') || 'ACTIVE', note: val('aceOpItNote') };\nbusy(b, true);\nrpc('aceOpsSaveItem', [input], function(d) { closeModal(); loadItems(); openItem(d.itemId); }, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nvar BK_LABEL = { BOOKED: 'จองแล้ว', CHECKED_OUT: 'ยืมออก', RETURNED: 'คืนแล้ว', CANCELLED: 'ยกเลิก', LOST: 'สูญหาย' };\nfunction openItem(id) {\nrpc('aceOpsGetItem', [id], function(v) {\nvar i = v.item;\nvar bk = v.bookings.map(function(b) {\nvar acts = '';\nif (b.status === 'BOOKED') acts = T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark me-1\" data-op-bk=\"CHECKOUT\" data-id=\"' + esc(b.bookingId) + '\"', 'ส่งมอบ') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-op-bk=\"CANCEL\" data-id=\"' + esc(b.bookingId) + '\"', 'ยกเลิก');\nif (b.status === 'CHECKED_OUT') acts = T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-success me-1\" data-op-bk=\"RETURN\" data-id=\"' + esc(b.bookingId) + '\"', 'รับคืน') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" data-op-bk=\"LOST\" data-id=\"' + esc(b.bookingId) + '\"', 'แจ้งหาย');\nreturn T('tr', '', T('td', '', esc(b.personName) + T('div', 'class=\"op-meta\"', esc(b.team) + (b.purpose ? ' · ' + esc(b.purpose) : ''))) + T('td', '', esc(b.startDate) + T('div', 'class=\"op-meta\"', 'ถึง ' + esc(b.endDate))) + T('td', 'class=\"n\"', num(b.qty)) +\nT('td', '', badge(b.status, BK_LABEL[b.status]) + (b.returnCondition && b.returnCondition !== 'GOOD' ? T('div', 'class=\"op-meta\"', esc(st.boot.conditions[b.returnCondition] || b.returnCondition)) : '')) + T('td', 'class=\"text-nowrap\"', acts));\n}).join('');\nvar mv = v.moves.slice(0, 30).map(function(m) { return T('tr', '', T('td', 'class=\"op-meta\"', esc(m.at)) + T('td', '', esc(m.action)) + T('td', 'class=\"n\"', m.qtyDelta ? (m.qtyDelta > 0 ? '+' : '') + num(m.qtyDelta) : '') + T('td', '', esc(m.detail) + T('div', 'class=\"op-meta\"', esc(m.by)))); }).join('');\nmodal(i.name + (i.size ? ' · ' + i.size : ''), T('div', 'class=\"op-note mb-2\"', esc(i.code) + ' · ' + esc(v.conditionLabel) + ' · ทั้งหมด ' + num(i.qty) + ' · ว่างวันนี้ ' + num(v.availableToday) + ' · ยืมอยู่ ' + num(v.checkedOut)) +\nT('h6', '', 'การจอง / ยืม') + (bk ? T('div', 'class=\"op-scroll\"', T('table', 'class=\"op-table\"', T('thead', '', T('tr', '', T('th', '', 'ผู้ยืม') + T('th', '', 'วันที่') + T('th', 'class=\"n\"', 'จำนวน') + T('th', '', 'สถานะ') + T('th', '', ''))) + T('tbody', '', bk))) : T('div', 'class=\"op-note\"', 'ยังไม่มี')) +\nT('h6', 'class=\"mt-3\"', 'ประวัติ') + (mv ? T('div', 'class=\"op-scroll\"', T('table', 'class=\"op-table\"', T('tbody', '', mv))) : T('div', 'class=\"op-note\"', 'ยังไม่มี')),\ncloseBtn('me-auto') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceOpItEdit\"', 'แก้ข้อมูล') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceOpItCount\"', 'นับสต็อก') +\n(i.status === 'ACTIVE' ? T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceOpItBook\"', 'จอง / ยืม') : ''));\nonOk('aceOpItEdit', function() { itemForm(i); });\nonOk('aceOpItCount', function() { countForm(i, v.checkedOut); });\nonOk('aceOpItBook', function() { bookForm(i); });\ndocument.querySelectorAll('#aceOpModal [data-op-bk]').forEach(function(btn) { btn.addEventListener('click', function() { bookingAction(i, btn.getAttribute('data-id'), btn.getAttribute('data-op-bk')); }); });\n});\n}\nfunction countForm(i, out) {\nmodal('นับสต็อก · ' + i.name, T('div', 'class=\"op-form\"', field('จำนวนที่นับได้ (รวมที่ยืมออกอยู่ ' + num(out) + ')', T('input', 'type=\"number\" min=\"' + out + '\" class=\"form-control form-control-sm\" id=\"aceOpCnN\" value=\"' + esc(i.qty) + '\"')) +\nfield('เหตุผล / รอบการนับ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpCnWhy\" maxlength=\"300\"'))) + T('div', 'class=\"op-note mt-2\"', 'จำนวนต้องไม่ติดลบ และไม่น้อยกว่าของที่ยืมออกไปอยู่'), okBtn('aceOpCnSave', 'บันทึก'));\nonOk('aceOpCnSave', function(b) {\nbusy(b, true);\nrpc('aceOpsCountItem', [i.itemId, val('aceOpCnN'), val('aceOpCnWhy')], function() { loadItems(); openItem(i.itemId); }, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction bookForm(i) {\nvar key = idem();\nvar body = T('div', 'class=\"op-form\"',\nfield('พนักงาน', T('input', 'class=\"form-control form-control-sm mb-1\" id=\"aceOpBkQ\" placeholder=\"พิมพ์ค้นหา\"') + T('select', 'class=\"form-select form-select-sm\" id=\"aceOpBkWho\" size=\"5\"', (st.boot.people || []).map(function(p) { return opt(p.personKey, p.stgeName + ' · ' + p.team); }).join('')), true) +\nfield('วันที่ยืม', T('input', 'type=\"date\" class=\"form-control form-control-sm\" id=\"aceOpBkStart\" value=\"' + today() + '\"')) +\nfield('วันที่คืน', T('input', 'type=\"date\" class=\"form-control form-control-sm\" id=\"aceOpBkEnd\" value=\"' + today() + '\"')) +\n(i.kind === 'UNIFORM' ? field('จำนวน', T('input', 'type=\"number\" min=\"1\" class=\"form-control form-control-sm\" id=\"aceOpBkQty\" value=\"1\"')) : '') +\nfield('ใช้สำหรับ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpBkWhy\" maxlength=\"200\"'), i.kind !== 'UNIFORM'));\nmodal('จอง / ยืม · ' + i.name, body + T('div', 'class=\"op-note mt-2\"', 'ระบบไม่ให้จองเกินจำนวนที่ว่างในวันใดวันหนึ่งของช่วงนี้'), okBtn('aceOpBkSave', 'จอง'));\nvar q = el('aceOpBkQ');\nq.addEventListener('input', function() { var s = q.value.trim().toLowerCase(); Array.prototype.forEach.call(el('aceOpBkWho').options, function(o) { o.hidden = !!s && o.text.toLowerCase().indexOf(s) < 0; }); });\nonOk('aceOpBkSave', function(b) {\nif (!val('aceOpBkWho')) { toast('ข้อมูลไม่ครบ', 'กรุณาเลือกพนักงาน', 'warning'); return; }\nbusy(b, true);\nrpc('aceOpsBookItem', [{ itemId: i.itemId, personKey: val('aceOpBkWho'), startDate: val('aceOpBkStart'), endDate: val('aceOpBkEnd'), qty: val('aceOpBkQty') || 1, purpose: val('aceOpBkWhy'), idemKey: key }],\nfunction() { loadItems(); openItem(i.itemId); }, function(err) { busy(b, false); toast('จองไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction bookingAction(i, id, action) {\nif (action === 'RETURN') {\nmodal('รับคืน', T('div', 'class=\"op-form\"', field('สภาพตอนคืน', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpRtCond\"', ['GOOD', 'FAIR', 'DAMAGED', 'LAUNDRY'].map(function(k) { return opt(k, st.boot.conditions[k]); }).join(''))) +\nfield('หมายเหตุ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpRtNote\" maxlength=\"300\"'))), okBtn('aceOpRtSave', 'รับคืน'));\nonOk('aceOpRtSave', function(b) { busy(b, true); rpc('aceOpsBookingAction', [id, 'RETURN', { condition: val('aceOpRtCond'), note: val('aceOpRtNote') }], function() { loadItems(); openItem(i.itemId); }, function(err) { busy(b, false); toast('ทำรายการไม่สำเร็จ', err.message, 'error'); }); });\nreturn;\n}\nvar label = { CHECKOUT: 'ส่งมอบของให้ผู้ยืม', CANCEL: 'ยกเลิกการจอง', LOST: 'แจ้งของหาย' }[action];\nask(label, action === 'LOST' ? 'ระบบจะลดจำนวนสต็อก (ชุด) หรือเปลี่ยนสถานะเป็นสูญหาย (ทรัพย์สิน)' : 'ยืนยันรายการนี้', action === 'LOST', label, function(reason, b) {\nbusy(b, true);\nrpc('aceOpsBookingAction', [id, action, { note: reason }], function() { loadItems(); openItem(i.itemId); }, function(err) { busy(b, false); toast('ทำรายการไม่สำเร็จ', err.message, 'error'); });\n});\n}\n/* ======================== PURCHASING & BUDGET ======================== */\nfunction loadBuy() {\nel('aceOpBuy').innerHTML = empty('กำลังโหลด…');\nrpc('aceOpsListBuy', [st.month || thisMonth()], function(d) { st.buy = d; st.month = d.month; renderBuy(); });\n}\nfunction renderBuy() {\nvar d = st.buy;\nvar tools = T('div', 'class=\"op-toolbar\"', T('input', 'type=\"month\" class=\"form-control form-control-sm\" id=\"aceOpBuyMonth\" value=\"' + esc(d.month) + '\"') +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" data-op-do=\"buy-new\"' + (d.budgets.length ? '' : ' disabled'), '+ ขอซื้อ') +\n(d.canBudget ? T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"buy-budget\"', 'ตั้งงบแผนก') : ''));\nvar budgets = d.budgets.length ? T('div', 'class=\"op-cards\"', d.budgets.map(function(b) {\nvar used = b.reservedMinor + b.spentMinor, pct = b.amountMinor ? Math.min(100, Math.round(used / b.amountMinor * 100)) : 100;\nreturn T('div', 'class=\"op-card\"', T('span', '', esc(b.department)) + T('b', '', money(b.availableMinor)) + T('span', '', 'คงเหลือจาก ' + money(b.amountMinor) + ' · อนุมัติแล้ว ' + money(b.reservedMinor) + ' · จ่ายจริง ' + money(b.spentMinor)) +\nT('div', 'class=\"op-bar\"', T('i', 'class=\"' + (pct >= 100 ? 'over' : '') + '\" style=\"width:' + pct + '%\"', '')));\n}).join('')) : T('div', 'class=\"op-warn\"', 'ยังไม่มีงบของเดือนนี้ ' + (d.canBudget ? 'กด \"ตั้งงบแผนก\" ก่อน' : 'ให้ Super Admin ตั้งงบก่อน') + ' (ระบบไม่ตั้งงบเอง)');\nvar list = d.requests.map(function(r) {\nreturn T('div', 'class=\"op-item\" tabindex=\"0\" data-op-req=\"' + esc(r.requestId) + '\"', T('div', 'class=\"op-ico\"', T('i', 'class=\"fa-solid fa-cart-shopping\"', '')) +\nT('div', 'class=\"op-main\"', T('div', 'class=\"op-title\"', esc(r.title)) + T('div', 'class=\"op-meta\"', esc(r.department) + ' · ' + esc(r.requestedBy) + ' · ' + esc(String(r.requestedAt).slice(0, 10)) + (r.poNumber ? ' · ' + esc(r.poNumber) : ''))) +\nT('div', 'class=\"op-amt\"', money(r.status === 'RECEIVED' && r.actualMinor ? r.actualMinor : r.totalMinor)) + badge(r.status, st.boot.buyStatus[r.status]));\n}).join('') || empty('ยังไม่มีคำขอซื้อในเดือนนี้');\nel('aceOpBuy').innerHTML = tools + budgets + T('div', 'class=\"op-list\"', list) + T('div', 'class=\"op-note mt-2\"', 'ผู้ขอซื้ออนุมัติคำขอของตัวเองไม่ได้ และระบบไม่ให้อนุมัติเกินงบคงเหลือ ระบบไม่จ่ายเงินหรือสั่งซื้อให้เอง');\n}\nfunction budgetForm() {\nvar depts = st.boot.departments || [];\nmodal('ตั้งงบแผนก · ' + st.month, T('div', 'class=\"op-form\"', field('แผนก', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpBgDept\" list=\"aceOpBgList\" maxlength=\"60\"') + T('datalist', 'id=\"aceOpBgList\"', depts.map(function(x) { return opt(x, x); }).join(''))) +\nfield('งบประมาณ (' + esc(st.boot.currency) + ')', T('input', 'type=\"number\" min=\"0\" step=\"0.01\" class=\"form-control form-control-sm\" id=\"aceOpBgAmt\"')) + field('หมายเหตุ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpBgNote\" maxlength=\"300\"'), true)) +\nT('div', 'class=\"op-note mt-2\"', 'ตั้งซ้ำแผนกเดิมในเดือนเดิมคือแก้ยอด และต้องไม่น้อยกว่ายอดที่อนุมัติหรือจ่ายไปแล้ว'), okBtn('aceOpBgSave', 'บันทึกงบ'));\nonOk('aceOpBgSave', function(b) {\nbusy(b, true);\nrpc('aceOpsSaveBudget', [{ department: val('aceOpBgDept'), month: st.month, amount: val('aceOpBgAmt'), note: val('aceOpBgNote') }], function() {\nvar dept = val('aceOpBgDept'); if (st.boot.departments.indexOf(dept) < 0) st.boot.departments.push(dept);\ncloseModal(); loadBuy();\n}, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction buyForm() {\nvar key = idem();\nvar line = function() { return T('div', 'class=\"op-row\" data-op-line', T('input', 'class=\"form-control form-control-sm\" data-k=\"name\" placeholder=\"รายการ\" maxlength=\"120\"') + T('input', 'type=\"number\" min=\"0\" step=\"any\" class=\"form-control form-control-sm\" style=\"max-width:6rem\" data-k=\"qty\" placeholder=\"จำนวน\"') +\nT('input', 'type=\"number\" min=\"0\" step=\"0.01\" class=\"form-control form-control-sm\" style=\"max-width:8rem\" data-k=\"unit\" placeholder=\"ราคา/หน่วย\"')); };\nvar body = T('div', 'class=\"op-form\"', field('แผนก', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpPrDept\"', st.buy.budgets.map(function(b) { return opt(b.department, b.department + ' (เหลือ ' + money(b.availableMinor) + ')'); }).join(''))) +\nfield('หัวข้อ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpPrTitle\" maxlength=\"160\"')) + field('ร้าน / ผู้ขาย', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpPrVendor\" maxlength=\"120\"'), true) +\nfield('รายการ', T('div', 'id=\"aceOpPrLines\"', line() + line()) + T('button', 'type=\"button\" class=\"btn btn-sm btn-link px-0\" id=\"aceOpPrAdd\"', '+ เพิ่มรายการ'), true)) + T('div', 'class=\"fw-semibold mt-2\"', 'รวม ' + T('span', 'id=\"aceOpPrTotal\"', '0.00'));\nmodal('ขอซื้อ · ' + st.month, body, okBtn('aceOpPrSave', 'ส่งคำขอ'));\nvar calc = function() {\nvar t = 0; document.querySelectorAll('#aceOpPrLines [data-op-line]').forEach(function(r) { t += Math.round((Number(r.querySelector('[data-k=\"qty\"]').value) || 0) * Math.round((Number(r.querySelector('[data-k=\"unit\"]').value) || 0) * 100)); });\nel('aceOpPrTotal').textContent = money(t);\n};\nel('aceOpPrLines').addEventListener('input', calc);\nonOk('aceOpPrAdd', function() { el('aceOpPrLines').insertAdjacentHTML('beforeend', line()); });\nonOk('aceOpPrSave', function(b) {\nvar items = [];\ndocument.querySelectorAll('#aceOpPrLines [data-op-line]').forEach(function(r) { var n = r.querySelector('[data-k=\"name\"]').value.trim(); if (n) items.push({ name: n, qty: r.querySelector('[data-k=\"qty\"]').value, unit: r.querySelector('[data-k=\"unit\"]').value }); });\nbusy(b, true);\nrpc('aceOpsSubmitBuy', [{ department: val('aceOpPrDept'), month: st.month, title: val('aceOpPrTitle'), vendor: val('aceOpPrVendor'), items: items, idemKey: key }], function() { closeModal(); loadBuy(); },\nfunction(err) { busy(b, false); toast('ส่งไม่สำเร็จ', err.message, 'error'); });\n});\n}\nfunction openRequest(id) {\nvar r = st.buy.requests.filter(function(x) { return x.requestId === id; })[0];\nif (!r) return;\nvar me = String(currentUser.username || '').toLowerCase();\nvar rows = (r.items || []).map(function(it) { return T('tr', '', T('td', '', esc(it.name)) + T('td', 'class=\"n\"', num(it.qty)) + T('td', 'class=\"n\"', money(it.unitMinor)) + T('td', 'class=\"n\"', money(it.lineMinor))); }).join('');\nvar info = [['แผนก', r.department], ['ผู้ขาย', r.vendor], ['ผู้ขอ', r.requestedBy + ' ' + r.requestedAt], ['เลขที่ PO', r.poNumber], ['ผู้ตัดสิน', r.decidedBy ? r.decidedBy + ' ' + r.decidedAt : ''], ['เหตุผล', r.reason],\n['รับของ', r.receivedBy ? r.receivedBy + ' ' + r.receivedAt + ' · ยอดจริง ' + money(r.actualMinor) + (r.receivedNote ? ' · ' + r.receivedNote : '') : '']].filter(function(x) { return x[1]; });\nvar foot = closeBtn('me-auto');\nif (r.status === 'SUBMITTED' && st.buy.canApprove && r.requestedBy.toLowerCase() !== me) foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" data-op-buy=\"REJECT\"', 'ไม่อนุมัติ') + T('button', 'type=\"button\" class=\"btn btn-sm btn-success\" data-op-buy=\"APPROVE\"', 'อนุมัติ');\nif (r.status === 'APPROVED') foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-buy=\"ORDER\"', 'สั่งซื้อแล้ว');\nif (r.status === 'APPROVED' || r.status === 'ORDERED') foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" data-op-buy=\"RECEIVE\"', 'รับของแล้ว');\nif (['SUBMITTED', 'APPROVED', 'ORDERED'].indexOf(r.status) >= 0 && (r.requestedBy.toLowerCase() === me || st.buy.canApprove)) foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-op-buy=\"CANCEL\"', 'ยกเลิกคำขอ');\nmodal(r.title, (['REJECTED', 'CANCELLED'].indexOf(r.status) >= 0 ? T('div', 'class=\"mb-2\"', badge(r.status, st.boot.buyStatus[r.status])) : steps(BUY_FLOW, st.boot.buyStatus, r.status)) +\nT('table', 'class=\"op-table\"', T('tbody', '', info.map(function(x) { return T('tr', '', T('td', 'class=\"op-note\"', esc(x[0])) + T('td', '', esc(x[1]))); }).join(''))) +\nT('table', 'class=\"op-table mt-2\"', T('thead', '', T('tr', '', T('th', '', 'รายการ') + T('th', 'class=\"n\"', 'จำนวน') + T('th', 'class=\"n\"', 'ราคา/หน่วย') + T('th', 'class=\"n\"', 'รวม'))) + T('tbody', '', rows + T('tr', '', T('td', 'colspan=\"3\"', T('b', '', 'รวม')) + T('td', 'class=\"n\"', T('b', '', money(r.totalMinor)))))) +\n(r.status === 'SUBMITTED' && r.requestedBy.toLowerCase() === me ? T('div', 'class=\"op-note mt-2\"', 'รอผู้มีสิทธิ์อนุมัติคนอื่น') : ''), foot);\ndocument.querySelectorAll('#aceOpModal [data-op-buy]').forEach(function(btn) {\nbtn.addEventListener('click', function() {\nvar a = btn.getAttribute('data-op-buy');\nif (a === 'RECEIVE') {\nmodal('รับของ · ' + r.title, T('div', 'class=\"op-form\"', field('ยอดจ่ายจริง (เว้นว่าง = ตามคำขอ ' + money(r.totalMinor) + ')', T('input', 'type=\"number\" min=\"0\" step=\"0.01\" class=\"form-control form-control-sm\" id=\"aceOpRcvAmt\"')) +\nfield('หมายเหตุ', T('input', 'class=\"form-control form-control-sm\" id=\"aceOpRcvNote\" maxlength=\"300\"'))), okBtn('aceOpRcvSave', 'บันทึกรับของ'));\nonOk('aceOpRcvSave', function(b) { busy(b, true); rpc('aceOpsBuyAction', [r.requestId, 'RECEIVE', { version: r.version, actual: val('aceOpRcvAmt'), note: val('aceOpRcvNote') }], function() { closeModal(); loadBuy(); }, function(err) { busy(b, false); toast('ทำรายการไม่สำเร็จ', err.message, 'error'); }); });\nreturn;\n}\nvar label = { APPROVE: 'อนุมัติ', REJECT: 'ไม่อนุมัติ', ORDER: 'บันทึกว่าสั่งซื้อแล้ว', CANCEL: 'ยกเลิกคำขอ' }[a];\nask(label, a === 'APPROVE' ? 'ระบบจะกันงบ ' + money(r.totalMinor) + ' ของแผนก ' + r.department + ' และออกเลขที่ PO' : 'ยืนยันรายการนี้', a === 'REJECT' || a === 'CANCEL', label, function(reason, b) {\nbusy(b, true);\nrpc('aceOpsBuyAction', [r.requestId, a, { version: r.version, reason: reason }], function(d) { closeModal(); loadBuy(); if (d.poNumber && a === 'APPROVE') toast('อนุมัติแล้ว', 'เลขที่ ' + d.poNumber, 'success'); }, function(err) { busy(b, false); toast('ทำรายการไม่สำเร็จ', err.message, 'error'); });\n});\n});\n});\n}\n/* ============================ EMPLOYEE ============================ */\nfunction loadMine() {\nel('aceOpMine').innerHTML = empty('กำลังโหลด…');\nrpc('aceOpsMyItems', [], function(d) {\nel('aceOpMine').innerHTML = d.bookings.length ? T('div', 'class=\"op-list\"', d.bookings.map(function(b) {\nreturn T('div', 'class=\"op-item\"', T('div', 'class=\"op-ico\"', T('i', 'class=\"fa-solid fa-shirt\"', '')) + T('div', 'class=\"op-main\"', T('div', 'class=\"op-title\"', esc(b.name) + (b.size ? ' · ไซซ์ ' + esc(b.size) : '')) +\nT('div', 'class=\"op-meta\"', esc(b.code) + ' · ' + esc(b.startDate) + ' ถึง ' + esc(b.endDate) + ' · ' + num(b.qty) + ' ชิ้น')) + badge(b.status, BK_LABEL[b.status]));\n}).join('')) + T('div', 'class=\"op-note mt-2\"', 'กรุณาคืนตามวันที่กำหนด ถ้าของชำรุดหรือหายให้แจ้งผู้ดูแล') : empty('ไม่มีชุดหรืออุปกรณ์ที่ยืมอยู่');\n});\n}\n/* ============================ SETTINGS ============================ */\nfunction renderSettings() {\nvar s = st.boot.settings, labels = st.boot.staffLabels;\nif (!s) { el('aceOpSettings').innerHTML = empty('ไม่มีสิทธิ์'); return; }\nvar admins = st.boot.admins || [];\nvar staff = admins.length ? T('div', 'class=\"op-scroll\"', T('table', 'class=\"op-table\"', T('thead', '', T('tr', '', T('th', '', 'ผู้ดูแล') + Object.keys(labels).map(function(k) { return T('th', '', esc(labels[k])); }).join(''))) +\nT('tbody', '', admins.map(function(a) {\nvar roles = s.staff[a.username] || [];\nreturn T('tr', '', T('td', '', esc(a.name) + T('div', 'class=\"op-meta\"', esc(a.username))) + Object.keys(labels).map(function(k) { return T('td', '', T('input', 'type=\"checkbox\" data-op-staff=\"' + esc(a.username) + '\" value=\"' + k + '\"' + (roles.indexOf(k) >= 0 ? ' checked' : ''))); }).join(''));\n}).join('')))) : T('div', 'class=\"op-note\"', 'ยังไม่มีผู้ดูแลระดับ Admin');\nvar rubric = (s.rubric.length ? s.rubric : [{ label: '', weight: '' }]).map(function(c) { return T('div', 'class=\"op-row\" data-op-crit', T('input', 'class=\"form-control form-control-sm\" data-k=\"label\" maxlength=\"60\" placeholder=\"หัวข้อ เช่น การพูด\" value=\"' + esc(c.label) + '\"') + T('input', 'type=\"number\" min=\"1\" max=\"100\" class=\"form-control form-control-sm\" style=\"max-width:7rem\" data-k=\"weight\" placeholder=\"น้ำหนัก\" value=\"' + esc(c.weight) + '\"')); }).join('');\nvar flag = st.boot.flag;\nel('aceOpSettings').innerHTML =\nT('div', 'class=\"op-panel\"', T('h3', '', 'ผู้มีสิทธิ์') + T('div', 'class=\"op-note mb-2\"', 'Super Admin มีสิทธิ์ทุกส่วนอยู่แล้ว ผู้ดูแล (Admin) จะเห็นแต่ละแท็บเมื่อได้รับบทบาทนั้น ผู้ที่อนุมัติคะแนน PK หรือการซื้อ อนุมัติรายการที่ตัวเองขอไม่ได้') + staff) +\nT('div', 'class=\"op-panel\"', T('h3', '', 'เกณฑ์ให้คะแนนออดิชัน') + T('div', 'class=\"op-note mb-2\"', 'กรรมการให้คะแนนแต่ละหัวข้อ 1–10 ระบบคิดเป็นคะแนนถ่วงน้ำหนักเต็ม 100 เปลี่ยนเกณฑ์แล้ว คะแนนเดิมยังอยู่และมีป้ายว่าใช้เกณฑ์ชุดเก่า (ชุดปัจจุบัน: ' + (s.rubricVersion || 'ยังไม่ตั้ง') + ')') +\nT('div', 'id=\"aceOpRubric\"', rubric) + T('button', 'type=\"button\" class=\"btn btn-sm btn-link px-0\" data-op-do=\"st-crit\"', '+ เพิ่มหัวข้อ')) +\nT('div', 'class=\"op-panel\"', T('h3', '', 'ใบสมัครออนไลน์') + T('div', 'class=\"op-note mb-2\"', 'ใครมีลิงก์ก็กรอกได้โดยไม่ต้องเข้าระบบ กรอกเสร็จแล้วระบบพาเข้าแชท LINE OA และใบสมัครเข้าแท็บสรรหาทันที') +\nT('label', 'class=\"d-flex gap-2 align-items-center mb-2\"', '\\x3Cinput type=\"checkbox\" id=\"aceOpApOpen\"' + (s.applyForm.open ? ' checked' : '') + '>' + T('b', '', 'เปิดรับสมัคร')) +\nT('div', 'class=\"d-flex flex-wrap gap-3 mb-2\"', T('span', 'class=\"op-note\"', 'ตำแหน่ง') + ['VJ', 'MC', 'OTHER'].map(function(p) { return T('label', 'class=\"d-flex gap-1 align-items-center\"', '\\x3Cinput type=\"checkbox\" data-op-appos value=\"' + p + '\"' + (s.applyForm.positions.indexOf(p) >= 0 ? ' checked' : '') + '>' + (p === 'OTHER' ? 'อื่น ๆ' : p)); }).join('')) +\nT('div', 'class=\"op-form\"', field('ข้อความต้อนรับบนฟอร์ม (ไม่บังคับ)', T('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpApIntro\" rows=\"3\" maxlength=\"600\"', esc(s.applyForm.intro))) +\nfield('ขั้นต่อไปที่บอกผู้สมัครในแชท (ไม่บังคับ)', T('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpApNext\" rows=\"3\" maxlength=\"600\"', esc(s.applyForm.nextSteps))) +\nfield('คำถามเพิ่มเติมในฟอร์ม บรรทัดละ 1 ข้อ ไม่เกิน 8 ข้อ (ไม่บังคับ)', T('textarea', 'class=\"form-control form-control-sm\" id=\"aceOpApQs\" rows=\"3\" maxlength=\"1000\" placeholder=\"เช่น เริ่มงานได้เมื่อไร\"', esc((s.applyForm.questions || []).join('\\n'))), true))) +\nT('div', 'class=\"op-panel\"', T('h3', '', 'ข้อมูลผู้สมัคร') + T('div', 'class=\"op-toolbar mb-0\"', T('label', 'class=\"op-note\" for=\"aceOpRet\"', 'ล้างข้อมูลติดต่อของผู้ไม่ผ่าน / ถอนตัว หลัง') + T('input', 'type=\"number\" min=\"30\" max=\"3650\" class=\"form-control form-control-sm\" style=\"max-width:7rem\" id=\"aceOpRet\" value=\"' + esc(s.retentionDays) + '\"') + T('span', 'class=\"op-note\"', 'วัน') +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" data-op-do=\"st-purge\"', 'ล้างข้อมูลที่ครบกำหนดตอนนี้')) +\nT('div', 'class=\"op-toolbar mb-0 mt-2\"', T('label', 'class=\"op-note\" for=\"aceOpStale\"', 'เตือนใบสมัครที่ยังไม่ตัดสินและไม่มีความเคลื่อนไหวครบ') + T('input', 'type=\"number\" min=\"7\" max=\"365\" class=\"form-control form-control-sm\" style=\"max-width:7rem\" id=\"aceOpStale\" value=\"' + esc(s.staleDays) + '\"') + T('span', 'class=\"op-note\"', 'วัน'))) +\nT('div', 'class=\"op-panel\"', T('h3', '', 'แผนก (สำหรับงบและการขอซื้อ)') + T('input', 'class=\"form-control form-control-sm\" id=\"aceOpDepts\" placeholder=\"คั่นด้วย ,\" value=\"' + esc((s.departments || []).join(', ')) + '\"') +\nT('div', 'class=\"mt-3\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" data-op-do=\"st-save\"', 'บันทึกการตั้งค่า'))) +\nT('div', 'class=\"op-panel\"', T('h3', '', 'เปิด / ปิดหน้านี้') + T('div', 'class=\"op-note mb-2\"', 'ตอนนี้: ' + (flag === true ? 'เปิดให้ทุกคน' : (Array.isArray(flag) ? 'ทดลองเฉพาะ ' + esc(flag.join(', ')) : 'ปิด'))) +\nT('div', 'class=\"op-toolbar mb-0\"', T('select', 'class=\"form-select form-select-sm\" id=\"aceOpFlagMode\"', opt('all', 'เปิดให้ทุกคน (ผู้มีสิทธิ์ + พนักงานดูกระดาน PK และของที่ยืม)', flag === true) + opt('pilot', 'ทดลองเฉพาะรายชื่อ', Array.isArray(flag)) + opt('off', 'ปิด', !flag)) +\nT('input', 'class=\"form-control form-control-sm\" id=\"aceOpFlagNames\" placeholder=\"ชื่อผู้ใช้ / ชื่อในวงการ คั่นด้วย ,\" value=\"' + esc(Array.isArray(flag) ? flag.join(', ') : '') + '\"') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" data-op-do=\"st-flag\"', 'บันทึก')));\n}\nfunction saveSettings(b) {\nvar staff = {};\ndocument.querySelectorAll('#aceOpSettings [data-op-staff]:checked').forEach(function(c) { var u = c.getAttribute('data-op-staff'); (staff[u] = staff[u] || []).push(c.value); });\nvar rubric = [];\ndocument.querySelectorAll('#aceOpRubric [data-op-crit]').forEach(function(r) { var l = r.querySelector('[data-k=\"label\"]').value.trim(); if (l) rubric.push({ label: l, weight: Number(r.querySelector('[data-k=\"weight\"]').value) }); });\nvar input = { staff: staff, retentionDays: Number(val('aceOpRet')), staleDays: Number(val('aceOpStale')), departments: val('aceOpDepts').split(',').map(function(x) { return x.trim(); }).filter(Boolean) };\nif (rubric.length) input.rubric = rubric;\ninput.applyForm = { open: el('aceOpApOpen').checked, intro: val('aceOpApIntro'), nextSteps: val('aceOpApNext'), questions: val('aceOpApQs').split('\\n'), positions: Array.prototype.map.call(document.querySelectorAll('#aceOpSettings [data-op-appos]:checked'), function(c) { return c.value; }) };\nbusy(b, true);\nrpc('aceOpsSaveSettings', [input], function(d) {\nbusy(b, false);\nif (st.boot.apply) st.boot.apply.open = d.settings.applyForm.open;\nst.boot.settings = d.settings; st.boot.rubric = d.settings.rubric; st.boot.rubricVersion = d.settings.rubricVersion; st.boot.retentionDays = d.settings.retentionDays; st.boot.departments = d.settings.departments;\nrenderSettings(); toast('บันทึกแล้ว', 'การตั้งค่าใหม่มีผลทันที', 'success');\n}, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n}\nfunction saveFlag(b) {\nvar mode = val('aceOpFlagMode');\nvar v = mode === 'all' ? true : (mode === 'pilot' ? val('aceOpFlagNames').split(',').map(function(x) { return x.trim(); }).filter(Boolean) : false);\nif (mode === 'pilot' && !v.length) { toast('ข้อมูลไม่ครบ', 'ใส่รายชื่ออย่างน้อย 1 คน', 'warning'); return; }\nbusy(b, true);\nrpc('aceOpsSetFlag', [v], function(d) { busy(b, false); st.boot.flag = d.flag; renderSettings(); toast('บันทึกแล้ว', 'ผู้ใช้คนอื่นจะเห็นการเปลี่ยนแปลงหลังรีเฟรชหน้า', 'success'); }, function(err) { busy(b, false); toast('บันทึกไม่สำเร็จ', err.message, 'error'); });\n}\n/* ============================ EVENTS ============================ */\nfunction bind() {\nvar root = el('view-ace-ops');\nif (!root) return;\nroot.addEventListener('click', function(e) {\nvar t = e.target;\nvar tab = t.closest('[data-op-tab]'); if (tab) { setTab(tab.getAttribute('data-op-tab')); return; }\nvar d = t.closest('[data-op-do]');\nif (d) {\nvar a = d.getAttribute('data-op-do');\nif (a === 'pk-new') eventForm(null);\nelse if (a === 'pk-back') { closeLed(); loadEvents(); }\nelse if (a === 'pk-reload') loadEvent(st.ev.event.eventId);\nelse if (a === 'pk-led') openLed();\nelse if (a === 'pk-edit') eventForm(st.ev.event);\nelse if (a === 'pk-entries') entriesForm();\nelse if (a === 'pk-score') scoreForm();\nelse if (a === 'pk-import') importForm();\nelse if (a === 'pk-adjust') adjustForm();\nelse if (a === 'pk-order') orderForm();\nelse if (a === 'rc-new') candidateForm(null);\nelse if (a === 'rc-link') applyLink();\nelse if (a === 'rc-channels') channelSummary(90);\nelse if (a === 'rc-stale') { el('aceOpRcStage').value = ''; el('aceOpRcQ').value = ''; el('aceOpRcFollow').value = 'STALE'; renderCandidates(); }\nelse if (a === 'as-new') itemForm(null);\nelse if (a === 'buy-new') buyForm();\nelse if (a === 'buy-budget') budgetForm();\nelse if (a === 'st-crit') el('aceOpRubric').insertAdjacentHTML('beforeend', T('div', 'class=\"op-row\" data-op-crit', T('input', 'class=\"form-control form-control-sm\" data-k=\"label\" maxlength=\"60\" placeholder=\"หัวข้อ\"') + T('input', 'type=\"number\" min=\"1\" max=\"100\" class=\"form-control form-control-sm\" style=\"max-width:7rem\" data-k=\"weight\" placeholder=\"น้ำหนัก\"')));\nelse if (a === 'st-save') saveSettings(d);\nelse if (a === 'st-flag') saveFlag(d);\nelse if (a === 'st-purge') ask('ล้างข้อมูลผู้สมัคร', 'ระบบจะลบเบอร์โทร ช่องทางติดต่อ และบันทึกของผู้ไม่ผ่าน / ถอนตัวที่เกินกำหนด เหลือเพียงชื่อย่อและคะแนน ทำย้อนกลับไม่ได้', false, 'ล้างข้อมูล', function(r, b) {\nbusy(b, true); rpc('aceOpsPurgeCandidates', [], function(x) { closeModal(); toast('เรียบร้อย', 'ล้างข้อมูลติดต่อ ' + x.purged + ' ราย', 'success'); }, function(err) { busy(b, false); toast('ทำรายการไม่สำเร็จ', err.message, 'error'); });\n});\nreturn;\n}\nvar pa = t.closest('[data-op-pkact]'); if (pa) { pkAction(pa.getAttribute('data-op-pkact')); return; }\nvar adj = t.closest('[data-op-adj]'); if (adj) { decideAdj(adj.getAttribute('data-op-adj'), adj.getAttribute('data-ok') === '1'); return; }\nvar ev = t.closest('[data-op-event]'); if (ev) { loadEvent(ev.getAttribute('data-op-event')); return; }\nif (t.closest('a[href^=\"tel:\"]')) return;\nvar ca = t.closest('[data-op-cand]'); if (ca) { openCandidate(ca.getAttribute('data-op-cand')); return; }\nvar it = t.closest('[data-op-item]'); if (it) { openItem(it.getAttribute('data-op-item')); return; }\nvar rq = t.closest('[data-op-req]'); if (rq) { openRequest(rq.getAttribute('data-op-req')); }\n});\nroot.addEventListener('keydown', function(e) {\nif ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('op-item')) { e.preventDefault(); e.target.click(); }\n});\nroot.addEventListener('input', function(e) {\nif (e.target.id === 'aceOpRcQ') { renderCandidates(); var q = el('aceOpRcQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }\nif (e.target.id === 'aceOpAsQ') { renderItems(); var q2 = el('aceOpAsQ'); q2.focus(); q2.setSelectionRange(q2.value.length, q2.value.length); }\n});\nroot.addEventListener('change', function(e) {\nif (e.target.id === 'aceOpRcStage' || e.target.id === 'aceOpRcFollow') renderCandidates();\nif (e.target.id === 'aceOpAsKind') renderItems();\nif (e.target.id === 'aceOpBuyMonth' && e.target.value) { st.month = e.target.value; loadBuy(); }\n});\nvar led = el('aceOpLed');\nif (led) el('aceOpLedClose').addEventListener('click', closeLed);\ndocument.addEventListener('keydown', function(e) { if (e.key === 'Escape' && st.ledTimer) closeLed(); });\n}\nfunction boot() {\nif (!currentUser || !currentUser.sessionToken) { removeUi(); return; }\nvar token = currentUser.sessionToken;\nrpc('aceOpsBootstrap', [], function(d) {\nif (!currentUser || currentUser.sessionToken !== token) return;\nst.boot = d;\nst.bootFor = token;\nst.tab = '';\nremoveUi();\ninstallNav();\nsetup();\n}, function() { removeUi(); });\n}\nfunction start() {\nbind();\nvar original = window.setupUserProfileUI;\nif (typeof original === 'function') {\nwindow.setupUserProfileUI = function() {\nvar out = original.apply(this, arguments);\ntry { window.setTimeout(boot, 1000); } catch (e) {}\nreturn out;\n};\n}\nif (typeof currentUser !== 'undefined' && currentUser && currentUser.sessionToken) window.setTimeout(boot, 1400);\n}\nif (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();\n})();\n</script>\n";
}
/* ---- END EMBEDDED AceOpsUI.html ---- */

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { aceOpsRank_: aceOpsRank_, aceOpsBookedQty_: aceOpsBookedQty_, aceOpsBudgetUse_: aceOpsBudgetUse_, aceOpsRubricTotal_: aceOpsRubricTotal_,
    aceOpsCleanRubric_: aceOpsCleanRubric_, aceOpsCleanItems_: aceOpsCleanItems_, aceOpsCleanPkRules_: aceOpsCleanPkRules_, aceOpsParseScoreLines_: aceOpsParseScoreLines_,
    aceOpsCanPk_: aceOpsCanPk_ };
}
