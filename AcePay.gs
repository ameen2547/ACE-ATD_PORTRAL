/**
 * =====================================================================================
 * ACE OPERATIONS HUB V2.1 — Phase 4 module: Payroll Preparation, Bonus & Payslips
 * Backend Script: AcePay.gs (a separate file next to Code.gs, AceHub.gs, AceSchedule.gs, AceWork.gs)
 * =====================================================================================
 *
 * Rules this module follows (Master Prompt sections 10, 15, 18 and QA25/QA26/QA29/QA30):
 * - It never renames, rewrites or deletes an existing sheet, column, function or trigger.
 *   The existing "สรุปทำเงินเดือน" Excel export keeps working exactly as before. Attendance,
 *   OT, leave, queue confirmations, KPI and approved expenses are read only.
 * - It adds its own ACE_PAY_* / ACE_PAYSLIP_REFS sheets only (created by aceSetupPay).
 * - Everything is behind its own feature flag (ACE_HUB_FLAGS.pay).
 * - No rate, formula, tax or contribution is invented: every amount comes from a rule that a
 *   Super Admin typed in and confirmed, or from a manual line with a note. Money is stored in
 *   integer minor units (satang), never mixed with Coin / Diamond / KPI units.
 * - Prepare → HR review → Finance approval → Lock → Publish. A locked period cannot be
 *   edited; corrections after publishing are separate, audited correction lines.
 * - The system never pays anyone: it prepares, checks and approves amounts only.
 * - Payslips are shown only to the person they belong to (and to payroll staff). No file is
 *   stored in Drive, so there is no link that could be shared.
 *
 * Setup (owner, once, in the Apps Script editor): choose aceSetupPay and press Run.
 * Pilot: aceSetupPay(['admin']) turns it on for the listed usernames / stage names only.
 * Rollback: run aceDisablePay (the page returns to the previous layout; data stays).
 */

var ACE_PAY_VERSION = '1.0.0';
var ACE_PAY_SETTINGS_KEY = 'ACE_PAY_SETTINGS';
var ACE_PAY_SHEETS = {
  PERIODS: 'ACE_PAY_PERIODS',
  RULES: 'ACE_PAY_RULES',
  LINES: 'ACE_PAY_LINES',
  SLIPS: 'ACE_PAYSLIP_REFS'
};
var ACE_PAY_HEADERS = {
  ACE_PAY_PERIODS: ['PeriodID', 'Month', 'PeriodStart', 'PeriodEnd', 'Status', 'Version', 'Currency', 'Note', 'Inputs', 'Totals',
    'CreatedAt', 'CreatedBy', 'PreparedAt', 'PreparedBy', 'HrReviewedAt', 'HrReviewedBy', 'FinanceApprovedAt', 'FinanceApprovedBy',
    'LockedAt', 'LockedBy', 'PublishedAt', 'PublishedBy', 'UpdatedAt'],
  ACE_PAY_RULES: ['RuleID', 'Name', 'Kind', 'Basis', 'RateMinor', 'Unit', 'Tiers', 'AppliesTo', 'EffectiveFrom', 'EffectiveTo', 'Status',
    'Version', 'ConfirmedBy', 'ConfirmedAt', 'Note', 'CreatedAt', 'CreatedBy', 'UpdatedAt'],
  ACE_PAY_LINES: ['LineID', 'PeriodID', 'PersonKey', 'EmployeeID', 'StageName', 'Team', 'Kind', 'Label', 'RuleID', 'RuleVersion', 'Basis',
    'Qty', 'RateMinor', 'AmountMinor', 'Currency', 'Source', 'RefID', 'Note', 'Status', 'CreatedAt', 'CreatedBy', 'VoidedAt', 'VoidedBy', 'VoidReason'],
  ACE_PAYSLIP_REFS: ['SlipID', 'PeriodID', 'PersonKey', 'StageName', 'Team', 'EarnMinor', 'DeductMinor', 'NetMinor', 'PublishedAt', 'PublishedBy',
    'ViewedAt', 'Status']
};

// Deny by default. Admins get payroll rights only when a Super Admin names them in the settings.
var ACE_PAY_SUPER_PERMS = ['pay.view', 'pay.prepare', 'pay.hr', 'pay.finance', 'pay.rules', 'pay.unlock', 'pay.correct', 'pay.settings', 'hub.flags'];
var ACE_PAY_STAFF_ROLES = {
  prepare: ['pay.view', 'pay.prepare'],
  hr: ['pay.view', 'pay.hr'],
  finance: ['pay.view', 'pay.finance']
};
var ACE_PAY_DEFAULT_SETTINGS = {
  currency: 'THB',
  distinctReviewers: true, // HR review and Finance approval must be done by different people
  staff: {}                // { adminUsername: ['prepare' | 'hr' | 'finance', ...] }
};

var ACE_PAY_STATUS_LABELS = { DRAFT: 'ร่าง', PREPARED: 'เตรียมยอดแล้ว', HR_REVIEWED: 'HR ตรวจแล้ว', FINANCE_APPROVED: 'การเงินอนุมัติแล้ว', LOCKED: 'ปิดงวดแล้ว', PUBLISHED: 'เผยแพร่สลิปแล้ว' };
var ACE_PAY_TRANSITIONS = {
  PREPARE: { from: ['DRAFT', 'PREPARED'], to: 'PREPARED', perm: 'pay.prepare' },
  HR_REVIEW: { from: ['PREPARED'], to: 'HR_REVIEWED', perm: 'pay.hr' },
  FINANCE_APPROVE: { from: ['HR_REVIEWED'], to: 'FINANCE_APPROVED', perm: 'pay.finance' },
  LOCK: { from: ['FINANCE_APPROVED'], to: 'LOCKED', perm: 'pay.finance' },
  PUBLISH: { from: ['LOCKED'], to: 'PUBLISHED', perm: 'pay.finance' },
  REOPEN: { from: ['PREPARED', 'HR_REVIEWED', 'FINANCE_APPROVED'], to: 'DRAFT', perm: 'pay.view', reason: true },
  UNLOCK: { from: ['LOCKED'], to: 'DRAFT', perm: 'pay.unlock', reason: true }
};

// What a rule counts. Every basis reads data the portal already has; the rate is always typed
// in by a Super Admin. PROFILE_PAY uses the pay type and rate saved in each employee file.
var ACE_PAY_BASES = {
  FIXED: { label: 'จำนวนคงที่ต่อเดือน', qtyLabel: 'ครั้ง' },
  PROFILE_PAY: { label: 'ค่าจ้างตามแฟ้มพนักงาน (รายเดือน = อัตรา, รายวัน = อัตรา × วันทำงาน, รายชั่วโมง = อัตรา × ชั่วโมงทำงาน)', qtyLabel: '' },
  PER_WORKDAY: { label: 'ต่อวันทำงานที่ใช้คำนวณ', qtyLabel: 'วัน' },
  PER_OT_HOUR: { label: 'ต่อชั่วโมง OT ที่อนุมัติแล้ว', qtyLabel: 'ชม.' },
  PER_LATE_MINUTE: { label: 'ต่อนาทีที่มาสาย', qtyLabel: 'นาที' },
  PER_ABSENT_DAY: { label: 'ต่อวันที่ขาดงาน', qtyLabel: 'วัน' },
  PER_CONFIRMED_QUEUE: { label: 'ต่อคิวที่ยืนยันแล้ว (ตารางคิว MC)', qtyLabel: 'คิว' },
  PER_QUEUE_HOUR: { label: 'ต่อชั่วโมงของคิวที่ยืนยันแล้ว', qtyLabel: 'ชม.' },
  KPI_TIER: { label: 'โบนัสขั้นบันไดตามยอด KPI ของเดือน (หน่วย KPI ที่เลือก)', qtyLabel: '' },
  APPROVED_EXPENSE: { label: 'เบิกค่าใช้จ่ายที่อนุมัติแล้ว (จากคำขอ & อนุมัติ)', qtyLabel: '' }
};
var ACE_PAY_KINDS = { EARNING: 'รายได้', DEDUCTION: 'รายการหัก' };

/* ============================== PURE (unit tested) ============================== */

function acePayToMinor_(v) {
  var n = Number(String(v == null ? '' : v).replace(/,/g, '').trim());
  if (String(v == null ? '' : v).trim() === '' || !isFinite(n)) return null;
  return Math.round(n * 100);
}
function acePayFromMinor_(m) { return Math.round(Number(m) || 0) / 100; }
function acePayMonthOk_(m) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || '')); }
function acePayMonthEnd_(m) {
  var y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
  var days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return m + '-' + (days < 10 ? '0' : '') + days;
}

function acePayCanTransition_(status, action) {
  var t = ACE_PAY_TRANSITIONS[action];
  return !!t && t.from.indexOf(status) >= 0;
}

// A rule is used for a period when it is ACTIVE (confirmed) and its dates overlap the month.
function acePayRuleApplies_(rule, periodStart, periodEnd, person) {
  if (!rule || rule.status !== 'ACTIVE') return false;
  if (rule.effectiveFrom && rule.effectiveFrom > periodEnd) return false;
  if (rule.effectiveTo && rule.effectiveTo < periodStart) return false;
  var a = rule.appliesTo || {};
  var lower = function(x) { return String(x || '').trim().toLowerCase(); };
  if (a.people && a.people.length) return a.people.map(String).indexOf(String(person.personKey)) >= 0;
  if (a.roles && a.roles.length && a.roles.map(lower).indexOf(lower(person.role)) < 0) return false;
  if (a.teams && a.teams.length && a.teams.map(lower).indexOf(lower(person.team)) < 0) return false;
  return true;
}

// One line (or none) for one person and one rule. inp = the person's inputs for the month.
// Returns { qty, rateMinor, amountMinor, note } or { skip: reason } or null (nothing to pay).
function acePayRuleLine_(rule, inp) {
  var qty = null, rate = Number(rule.rateMinor) || 0, note = '';
  var round2 = function(n) { return Math.round(n * 100) / 100; };
  switch (rule.basis) {
    case 'FIXED': qty = 1; break;
    case 'PER_WORKDAY': qty = Number(inp.finalDays) || 0; break;
    case 'PER_OT_HOUR': qty = Number(inp.otHours) || 0; break;
    case 'PER_LATE_MINUTE': qty = Number(inp.lateMinutes) || 0; break;
    case 'PER_ABSENT_DAY': qty = Number(inp.absentDays) || 0; break;
    case 'PER_CONFIRMED_QUEUE': qty = Number(inp.confirmedQueues) || 0; break;
    case 'PER_QUEUE_HOUR': qty = Number(inp.queueHours) || 0; break;
    case 'PROFILE_PAY': {
      var pr = acePayToMinor_(inp.payRate);
      if (pr === null || pr <= 0) return { skip: 'NO_PROFILE_RATE' };
      rate = pr;
      var type = String(inp.payType || '').trim();
      if (type === 'รายเดือน') { qty = 1; note = 'รายเดือน'; }
      else if (type === 'รายวัน') { qty = Number(inp.finalDays) || 0; note = 'รายวัน × วันทำงาน'; }
      else if (type === 'รายชั่วโมง') { qty = Number(inp.workHours) || 0; note = 'รายชั่วโมง × ชั่วโมงทำงาน'; }
      else return { skip: 'PAY_TYPE_MANUAL' };
      break;
    }
    case 'KPI_TIER': {
      var v = Number(inp.kpi && inp.kpi[rule.unit]) || 0;
      var tiers = (rule.tiers || []).slice().sort(function(a, b) { return b.min - a.min; });
      var hit = tiers.filter(function(t) { return v >= t.min; })[0];
      if (!hit) return null;
      return { qty: 1, rateMinor: hit.amountMinor, amountMinor: hit.amountMinor, note: 'ยอด ' + v.toLocaleString('en-US') + ' ' + rule.unit + ' ถึงขั้น ' + hit.min.toLocaleString('en-US') };
    }
    default: return null;
  }
  qty = round2(qty);
  if (!qty) return null;
  return { qty: qty, rateMinor: rate, amountMinor: Math.round(qty * rate), note: note };
}

// Totals and checks of a period (QA30 reconciliation). lines = active lines.
function acePayReconcile_(lines, people, prevTotals, info) {
  var by = {}, byLabel = {};
  var earn = 0, deduct = 0;
  lines.forEach(function(l) {
    if (!by[l.personKey]) by[l.personKey] = { personKey: l.personKey, stgeName: l.stgeName, team: l.team, earnMinor: 0, deductMinor: 0, netMinor: 0, lines: 0 };
    var p = by[l.personKey];
    if (l.kind === 'DEDUCTION') { p.deductMinor += l.amountMinor; deduct += l.amountMinor; } else { p.earnMinor += l.amountMinor; earn += l.amountMinor; }
    p.netMinor = p.earnMinor - p.deductMinor;
    p.lines++;
    var k = l.kind + '|' + l.label;
    if (!byLabel[k]) byLabel[k] = { kind: l.kind, label: l.label, amountMinor: 0, people: 0 };
    byLabel[k].amountMinor += l.amountMinor;
    byLabel[k].people++;
  });
  var issues = [];
  Object.keys(by).forEach(function(k) {
    var p = by[k];
    if (p.netMinor < 0) issues.push({ code: 'NEGATIVE_NET', severity: 'BLOCK', personKey: k, name: p.stgeName, message: 'ยอดสุทธิติดลบ ต้องแก้ก่อนส่งตรวจ' });
  });
  (info.skips || []).forEach(function(s) {
    issues.push({ code: s.code, severity: 'WARN', personKey: s.personKey, name: s.name,
      message: s.code === 'NO_PROFILE_RATE' ? 'ยังไม่มีอัตราค่าจ้างในแฟ้มพนักงาน (กฎ ' + s.rule + ')' : 'รูปแบบค่าจ้างต้องกรอกเอง (กฎ ' + s.rule + ')' });
  });
  (people || []).forEach(function(p) {
    if (by[p.personKey] && !p.hasBank) issues.push({ code: 'NO_BANK', severity: 'WARN', personKey: p.personKey, name: p.stgeName, message: 'ยังไม่มีเลขบัญชีในแฟ้มพนักงาน' });
  });
  if (info.judgeUntil !== undefined && info.periodEnd && (!info.judgeUntil || info.judgeUntil < info.periodEnd)) {
    issues.push({ code: 'ATTENDANCE_INCOMPLETE', severity: 'WARN', message: 'ข้อมูลสแกนนิ้วมีถึง ' + (info.judgeUntil || '-') + ' ยังไม่ครบถึงสิ้นเดือน ' + info.periodEnd });
  }
  var net = earn - deduct;
  var change = prevTotals && prevTotals.netMinor ? Math.round((net - prevTotals.netMinor) / Math.abs(prevTotals.netMinor) * 1000) / 10 : null;
  if (change !== null && Math.abs(change) >= 30) issues.push({ code: 'BIG_CHANGE', severity: 'WARN', message: 'ยอดสุทธิรวมต่างจากงวดก่อน ' + change + '%' });
  return {
    people: Object.keys(by).map(function(k) { return by[k]; }).sort(function(a, b) { return String(a.team).localeCompare(String(b.team)) || String(a.stgeName).localeCompare(String(b.stgeName)); }),
    byLabel: Object.keys(byLabel).map(function(k) { return byLabel[k]; }),
    totals: { headcount: Object.keys(by).length, earnMinor: earn, deductMinor: deduct, netMinor: net, lines: lines.length },
    prev: prevTotals || null, changePct: change, issues: issues,
    blocking: issues.filter(function(i) { return i.severity === 'BLOCK'; }).length
  };
}

function acePayCleanTiers_(tiers) {
  if (!Array.isArray(tiers)) return null;
  var out = [];
  for (var i = 0; i < tiers.length && i < 20; i++) {
    var min = Number(String(tiers[i].min == null ? '' : tiers[i].min).replace(/,/g, ''));
    var amt = acePayToMinor_(tiers[i].amount);
    if (!isFinite(min) || min < 0 || amt === null || amt <= 0) return null;
    out.push({ min: min, amountMinor: amt });
  }
  return out.length ? out : null;
}

function acePayMaskAccount_(acc) {
  var d = String(acc || '').replace(/\D/g, '');
  return d.length >= 4 ? '•••• ' + d.slice(-4) : '';
}

/* ============================== END PURE ================================= */

function acePayInit_() { aceHubRegisterHeaders_(ACE_PAY_HEADERS); }
function acePayText_(v) { return String(v == null ? '' : v).replace(/^'/, ''); }
function acePayJson_(v, fb) { try { var x = JSON.parse(acePayText_(v)); return x === null || x === undefined ? fb : x; } catch (e) { return fb; } }
function acePayLower_(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
function acePayNewId_(p) { return p + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase(); }

function acePaySettings_() {
  var saved = aceHubReadJsonProp_(ACE_PAY_SETTINGS_KEY, {});
  var s = JSON.parse(JSON.stringify(ACE_PAY_DEFAULT_SETTINGS));
  if (typeof saved.distinctReviewers === 'boolean') s.distinctReviewers = saved.distinctReviewers;
  if (/^[A-Z]{3}$/.test(String(saved.currency || ''))) s.currency = saved.currency;
  if (saved.staff && typeof saved.staff === 'object') {
    Object.keys(saved.staff).forEach(function(u) {
      var roles = (Array.isArray(saved.staff[u]) ? saved.staff[u] : []).filter(function(r) { return ACE_PAY_STAFF_ROLES[r]; });
      if (roles.length) s.staff[acePayLower_(u)] = roles;
    });
  }
  return s;
}

function acePayFlagOn_(session) {
  var f = aceHubFlags_().pay;
  if (f === true) return true;
  if (!Array.isArray(f) || !session) return false;
  var names = [session.username, session.stgeName, session.employeeId].map(acePayLower_).filter(Boolean);
  return f.some(function(u) { return names.indexOf(acePayLower_(u)) >= 0; });
}

function acePayPermsFor_(session) {
  if (session.userType !== 'Admin') return ['pay.self'];
  if (session.role === 'Super Admin') return ACE_PAY_SUPER_PERMS.slice();
  var roles = acePaySettings_().staff[acePayLower_(session.username)] || [];
  var perms = [];
  roles.forEach(function(r) { (ACE_PAY_STAFF_ROLES[r] || []).forEach(function(p) { if (perms.indexOf(p) < 0) perms.push(p); }); });
  return perms;
}

// Runs one RPC for admins and employees: authenticates, checks the flag and the permission.
function acePayRun_(clientUser, permission, fn, options) {
  acePayInit_();
  var opts = options || {};
  var cid = aceHubCorrelationId_();
  var session = getAuthenticatedSession_(clientUser);
  if (!session || (session.userType === 'Admin' && session.role !== 'Admin' && session.role !== 'Super Admin') || (session.userType !== 'Admin' && session.userType !== 'Employee')) {
    return aceHubErr_('UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบอีกครั้ง', cid);
  }
  CURRENT_ACTOR_ = String(session.name || session.username || session.stgeName || '');
  if (!opts.ignoreFlag && !acePayFlagOn_(session)) return aceHubErr_('FEATURE_DISABLED', 'ระบบเงินเดือนยังไม่เปิดใช้งานสำหรับบัญชีนี้', cid);
  var perms = acePayPermsFor_(session);
  if (permission && perms.indexOf(permission) < 0) return aceHubErr_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้', cid);
  try {
    var ss = getDatabase();
    var actor = { type: session.userType === 'Admin' ? 'ADMIN' : 'EMPLOYEE', username: String(session.username || ''), role: session.userType === 'Admin' ? session.role : 'Employee',
      name: String(session.name || session.username || ''), perms: perms, session: session };
    if (actor.type === 'EMPLOYEE') {
      var person = findRosterPersonForSession_(ss, session);
      if (!person) return aceHubErr_('UNAUTHENTICATED', 'ไม่สามารถยืนยันข้อมูลพนักงานได้ กรุณาออกจากระบบแล้วเข้าใหม่', cid);
      actor.personKey = aceHubPersonId_(person);
      actor.name = person.stgeName;
      actor.person = person;
    }
    var out = fn(actor, cid, ss, session);
    if (out && out.__aceError) return aceHubErr_(out.code, out.message, cid);
    return aceHubOk_(out, cid, { payVersion: ACE_PAY_VERSION });
  } catch (e) {
    try { console.error('[ACE PAY ' + cid + '] ' + (e && e.stack ? e.stack : e)); } catch (ignore) {}
    return aceHubErr_('INTERNAL', 'ระบบขัดข้อง (รหัสอ้างอิง ' + cid + ')', cid);
  }
}

function acePayWithLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return aceHubFail_('BUSY', 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่');
  try { return fn(); } finally { lock.releaseLock(); }
}

function acePayAuditActor_(actor) { return { username: actor.username || actor.name, role: actor.role }; }

/* ------------------------------ Reading data ------------------------------ */

function acePayPeriods_() {
  return aceHubReadObjects_(ACE_PAY_SHEETS.PERIODS).map(function(r) {
    return { periodId: acePayText_(r.PeriodID), month: acePayText_(r.Month).slice(0, 7), periodStart: aceHubDateKey_(r.PeriodStart), periodEnd: aceHubDateKey_(r.PeriodEnd),
      status: acePayText_(r.Status), version: Number(r.Version) || 1, currency: acePayText_(r.Currency) || 'THB', note: acePayText_(r.Note),
      inputs: acePayJson_(r.Inputs, {}), totals: acePayJson_(r.Totals, null), createdAt: acePayText_(r.CreatedAt), createdBy: acePayText_(r.CreatedBy),
      preparedAt: acePayText_(r.PreparedAt), preparedBy: acePayText_(r.PreparedBy), hrReviewedAt: acePayText_(r.HrReviewedAt), hrReviewedBy: acePayText_(r.HrReviewedBy),
      financeApprovedAt: acePayText_(r.FinanceApprovedAt), financeApprovedBy: acePayText_(r.FinanceApprovedBy), lockedAt: acePayText_(r.LockedAt), lockedBy: acePayText_(r.LockedBy),
      publishedAt: acePayText_(r.PublishedAt), publishedBy: acePayText_(r.PublishedBy), updatedAt: acePayText_(r.UpdatedAt) };
  }).filter(function(p) { return p.periodId; });
}

function acePayRules_() {
  return aceHubReadObjects_(ACE_PAY_SHEETS.RULES).map(function(r) {
    return { ruleId: acePayText_(r.RuleID), name: acePayText_(r.Name), kind: acePayText_(r.Kind), basis: acePayText_(r.Basis), rateMinor: Number(acePayText_(r.RateMinor)) || 0,
      unit: acePayText_(r.Unit), tiers: acePayJson_(r.Tiers, []), appliesTo: acePayJson_(r.AppliesTo, {}), effectiveFrom: aceHubDateKey_(r.EffectiveFrom),
      effectiveTo: aceHubDateKey_(r.EffectiveTo), status: acePayText_(r.Status), version: Number(r.Version) || 1, confirmedBy: acePayText_(r.ConfirmedBy),
      confirmedAt: acePayText_(r.ConfirmedAt), note: acePayText_(r.Note), createdAt: acePayText_(r.CreatedAt), createdBy: acePayText_(r.CreatedBy), updatedAt: acePayText_(r.UpdatedAt) };
  }).filter(function(r) { return r.ruleId; });
}

function acePayLines_(periodId) {
  return aceHubReadObjects_(ACE_PAY_SHEETS.LINES).filter(function(r) { return !periodId || acePayText_(r.PeriodID) === periodId; }).map(function(r) {
    return { lineId: acePayText_(r.LineID), periodId: acePayText_(r.PeriodID), personKey: acePayText_(r.PersonKey), employeeId: acePayText_(r.EmployeeID),
      stgeName: acePayText_(r.StageName), team: acePayText_(r.Team), kind: acePayText_(r.Kind), label: acePayText_(r.Label), ruleId: acePayText_(r.RuleID),
      ruleVersion: Number(r.RuleVersion) || 0, basis: acePayText_(r.Basis), qty: Number(acePayText_(r.Qty)) || 0, rateMinor: Number(acePayText_(r.RateMinor)) || 0,
      amountMinor: Number(acePayText_(r.AmountMinor)) || 0, currency: acePayText_(r.Currency), source: acePayText_(r.Source), refId: acePayText_(r.RefID),
      note: acePayText_(r.Note), status: acePayText_(r.Status), createdAt: acePayText_(r.CreatedAt), createdBy: acePayText_(r.CreatedBy),
      voidedAt: acePayText_(r.VoidedAt), voidedBy: acePayText_(r.VoidedBy), voidReason: acePayText_(r.VoidReason) };
  }).filter(function(l) { return l.lineId; });
}

function acePaySlips_() {
  return aceHubReadObjects_(ACE_PAY_SHEETS.SLIPS).map(function(r) {
    return { slipId: acePayText_(r.SlipID), periodId: acePayText_(r.PeriodID), personKey: acePayText_(r.PersonKey), stgeName: acePayText_(r.StageName), team: acePayText_(r.Team),
      earnMinor: Number(acePayText_(r.EarnMinor)) || 0, deductMinor: Number(acePayText_(r.DeductMinor)) || 0, netMinor: Number(acePayText_(r.NetMinor)) || 0,
      publishedAt: acePayText_(r.PublishedAt), publishedBy: acePayText_(r.PublishedBy), viewedAt: acePayText_(r.ViewedAt), status: acePayText_(r.Status) };
  }).filter(function(s) { return s.slipId; });
}

function acePayFindPeriod_(periodId) {
  return acePayPeriods_().filter(function(p) { return p.periodId === String(periodId || ''); })[0] || null;
}

// Pay / bank details by person key (from the existing employee files, read only).
function acePayProfiles_(ss) {
  var out = {};
  try {
    var saved = readEmployeeProfiles_(ss);
    var roster = readRosterProfileData_(ss);
    Object.keys(roster).concat(Object.keys(saved)).forEach(function(id) {
      if (out[id]) return;
      var p = mergedProfile_(saved[id] || null, roster[id] || null) || {};
      out[id] = { payType: String(p.payType || ''), payRate: p.payRate, bankName: String(p.bankName || ''), bankAccount: String(p.bankAccount || '') };
    });
  } catch (e) {}
  return out;
}

// Everything a rule may count, per person, for one month. All sources are read only.
function acePayInputs_(ss, month, clientUser) {
  var start = month + '-01', end = acePayMonthEnd_(month);
  var people = {}, order = [];
  var add = function(p) {
    var key = aceHubPersonId_(p);
    if (!people[key]) { people[key] = { personKey: key, employeeId: p.employeeId || '', stgeName: p.stgeName, team: p.team, role: p.role || '',
      finalDays: 0, otHours: 0, lateMinutes: 0, absentDays: 0, workHours: 0, confirmedQueues: 0, queueHours: 0, kpi: {} }; order.push(key); }
    return people[key];
  };
  readActiveRoster_(ss, true).forEach(function(p) { if (!p.resigned) add(p); });
  var judgeUntil = '';
  var calc = getWorkdayCalc(month, 'ALL', clientUser);
  if (calc && calc.success) {
    judgeUntil = calc.judgeUntil || '';
    calc.rows.forEach(function(r) {
      var p = add({ employeeId: r.employeeId, stgeName: r.stgeName, team: r.team, role: r.role });
      p.finalDays = Number(r.finalDays) || 0; p.otHours = Number(r.otHours) || 0; p.lateMinutes = Number(r.lateMinutes) || 0;
      p.absentDays = Number(r.absentDays) || 0; p.workHours = Number(r.workHours) || 0;
    });
  }
  // Confirmed MC queues (Phase 2), when that module is installed.
  var queues = {};
  aceHubReadObjects_('ACE_QUEUES').forEach(function(q) { queues[acePayText_(q.QueueID)] = q; });
  var hm = function(v) { var m = String(v || '').match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  aceHubReadObjects_('ACE_QUEUE_CONFIRMATIONS').forEach(function(c) {
    if (acePayText_(c.Status) !== 'ACTIVE') return;
    var d = aceHubDateKey_(c.BusinessDate);
    if (d < start || d > end) return;
    var p = people[acePayText_(c.PersonID)];
    if (!p) return;
    p.confirmedQueues++;
    var q = queues[acePayText_(c.QueueID)];
    if (q) { var a = hm(q.StartAt), b = hm(q.EndAt); if (a !== null && b !== null) { var mins = b - a; if (mins <= 0) mins += 1440; p.queueHours = Math.round((p.queueHours + mins / 60) * 100) / 100; } }
  });
  // KPI facts (Phase 1), per unit.
  aceHubReadObjects_('ACE_KPI_DAILY').forEach(function(f) {
    if (String(f.RowStatus || 'ACTIVE') !== 'ACTIVE') return;
    var d = aceHubDateKey_(f.BusinessDate);
    if (d < start || d > end) return;
    var p = people[acePayText_(f.PersonID)];
    var v = Number(acePayText_(f.Value));
    if (!p || !isFinite(v)) return;
    var u = acePayText_(f.Unit) || 'Coins';
    p.kpi[u] = (p.kpi[u] || 0) + v;
  });
  var profiles = acePayProfiles_(ss);
  order.forEach(function(k) {
    var p = people[k];
    var prof = profiles[String(p.employeeId || '').toUpperCase()] || profiles[String(p.employeeId || '')] || {};
    p.payType = prof.payType || ''; p.payRate = prof.payRate === undefined ? '' : prof.payRate;
    p.hasBank = !!String(prof.bankAccount || '').replace(/\D/g, '');
    p.bankName = prof.bankName || ''; p.bankMasked = acePayMaskAccount_(prof.bankAccount);
  });
  return { people: order.map(function(k) { return people[k]; }), judgeUntil: judgeUntil, periodStart: start, periodEnd: end };
}

// Approved expense requests (Phase 3) that are not on any active line yet.
function acePayOpenExpenses_(periodEnd) {
  var paid = {};
  acePayLines_().forEach(function(l) { if (l.status === 'ACTIVE' && l.refId) paid[l.refId] = true; });
  return aceHubReadObjects_('ACE_REQUESTS').filter(function(r) {
    return acePayText_(r.Type) === 'EXPENSE' && acePayText_(r.Status) === 'APPROVED' && !paid[acePayText_(r.RequestID)] && String(acePayText_(r.ClosedAt)).slice(0, 10) <= periodEnd;
  }).map(function(r) {
    var p = acePayJson_(r.Payload, {});
    return { requestId: acePayText_(r.RequestID), personKey: acePayText_(r.RequesterKey), amountMinor: acePayToMinor_(p.amount) || 0, category: String(p.category || ''), date: String(p.date || '') };
  }).filter(function(e) { return e.amountMinor > 0; });
}

function acePayPrevTotals_(month) {
  var prev = acePayPeriods_().filter(function(p) { return p.month < month && p.totals; }).sort(function(a, b) { return b.month.localeCompare(a.month); })[0];
  return prev ? { month: prev.month, netMinor: prev.totals.netMinor, earnMinor: prev.totals.earnMinor, deductMinor: prev.totals.deductMinor } : null;
}

function acePayPeriodView_(period, actor) {
  var lines = acePayLines_(period.periodId);
  var active = lines.filter(function(l) { return l.status === 'ACTIVE'; });
  var info = period.inputs || {};
  var rec = acePayReconcile_(active, info.people || [], acePayPrevTotals_(period.month), { skips: info.skips || [], judgeUntil: info.judgeUntil, periodEnd: period.periodEnd });
  return { period: period, lines: lines, reconcile: rec, statusLabel: ACE_PAY_STATUS_LABELS[period.status] || period.status,
    actions: Object.keys(ACE_PAY_TRANSITIONS).filter(function(a) { return acePayCanTransition_(period.status, a) && actor.perms.indexOf(ACE_PAY_TRANSITIONS[a].perm) >= 0; }),
    editable: (period.status === 'DRAFT' || period.status === 'PREPARED') && actor.perms.indexOf('pay.prepare') >= 0,
    canCorrect: period.status === 'PUBLISHED' && actor.perms.indexOf('pay.correct') >= 0 };
}

function acePaySetPeriod_(period, patch) {
  patch.Version = period.version + 1;
  patch.UpdatedAt = nowText_();
  aceHubUpdateById_(ACE_PAY_SHEETS.PERIODS, 'PeriodID', period.periodId, patch);
}

function acePayCheckVersion_(period, version) {
  if (Number(version) !== period.version) return aceHubFail_('STALE_VERSION', 'ข้อมูลงวดนี้ถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
  return null;
}

// Removes the generated (RULE / EXPENSE) draft lines of one period before it is prepared again.
// Manual lines stay. Only possible while the period is DRAFT or PREPARED.
function acePayClearGenerated_(periodId) {
  var sheet = aceHubSheet_(ACE_PAY_SHEETS.LINES);
  if (sheet.getLastRow() < 2) return 0;
  var data = sheet.getDataRange().getValues();
  var head = data[0].map(String);
  var cP = head.indexOf('PeriodID'), cS = head.indexOf('Source');
  var keep = [data[0]], removed = 0;
  for (var i = 1; i < data.length; i++) {
    var src = acePayText_(data[i][cS]);
    if (acePayText_(data[i][cP]) === periodId && (src === 'RULE' || src === 'EXPENSE')) { removed++; continue; }
    keep.push(data[i]);
  }
  if (!removed) return 0;
  sheet.getRange(1, 1, data.length, head.length).clearContent();
  var range = sheet.getRange(1, 1, keep.length, head.length);
  range.setNumberFormat('@');
  range.setValues(keep.map(function(r) { return r.map(function(v) { return v === null || v === undefined ? '' : String(v); }); }));
  bumpDataVersion_();
  return removed;
}

/* ------------------------------ RPC: bootstrap ------------------------------ */

function acePayBootstrap(clientUser) {
  return acePayRun_(clientUser, '', function(actor) {
    if (!actor.perms.length) return aceHubFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ในระบบเงินเดือน');
    var s = acePaySettings_();
    var out = { me: { type: actor.type, name: actor.name, role: actor.role, perms: actor.perms }, statusLabels: ACE_PAY_STATUS_LABELS,
      bases: Object.keys(ACE_PAY_BASES).map(function(k) { return { code: k, label: ACE_PAY_BASES[k].label, qtyLabel: ACE_PAY_BASES[k].qtyLabel }; }),
      kinds: ACE_PAY_KINDS, currency: s.currency, version: ACE_PAY_VERSION };
    if (actor.type === 'ADMIN') {
      var ss = getDatabase();
      out.teams = []; out.roles = [];
      out.people = readActiveRoster_(ss, false).map(function(p) {
        if (out.teams.indexOf(p.team) < 0) out.teams.push(p.team);
        if (p.role && out.roles.indexOf(p.role) < 0) out.roles.push(p.role);
        return { personKey: aceHubPersonId_(p), stgeName: p.stgeName, team: p.team, role: p.role, employeeId: p.employeeId };
      });
      out.kpiUnits = [];
      aceHubReadObjects_('ACE_KPI_DAILY').forEach(function(f) { var u = acePayText_(f.Unit); if (u && out.kpiUnits.indexOf(u) < 0) out.kpiUnits.push(u); });
      if (actor.perms.indexOf('pay.settings') >= 0) {
        out.settings = s;
        out.flag = aceHubFlags_().pay;
        out.admins = [];
        var sheet = ss.getSheetByName('Admin_Users');
        if (sheet && sheet.getLastRow() >= 2) sheet.getDataRange().getValues().slice(1).forEach(function(r) {
          if (String(r[3]).trim() === 'Admin') out.admins.push({ username: acePayLower_(r[0]), name: String(r[2] || r[0]) });
        });
      }
    }
    return out;
  });
}

/* ------------------------------ RPC: periods ------------------------------ */

function acePayListPeriods(clientUser) {
  return acePayRun_(clientUser, 'pay.view', function() {
    return { periods: acePayPeriods_().sort(function(a, b) { return b.month.localeCompare(a.month); }).map(function(p) {
      return { periodId: p.periodId, month: p.month, status: p.status, statusLabel: ACE_PAY_STATUS_LABELS[p.status] || p.status, version: p.version, totals: p.totals,
        preparedAt: p.preparedAt, lockedAt: p.lockedAt, publishedAt: p.publishedAt };
    }) };
  });
}

function acePayCreatePeriod(clientUser, month, note) {
  return acePayRun_(clientUser, 'pay.prepare', function(actor, cid) {
    var m = String(month || '').trim();
    if (!acePayMonthOk_(m)) return aceHubFail_('BAD_INPUT', 'กรุณาเลือกเดือน');
    return acePayWithLock_(function() {
      if (acePayPeriods_().some(function(p) { return p.month === m; })) return aceHubFail_('DUPLICATE', 'มีงวดเงินเดือนของเดือนนี้แล้ว');
      var id = acePayNewId_('PP');
      aceHubAppendRows_(ACE_PAY_SHEETS.PERIODS, [{ PeriodID: id, Month: m, PeriodStart: m + '-01', PeriodEnd: acePayMonthEnd_(m), Status: 'DRAFT', Version: 1,
        Currency: acePaySettings_().currency, Note: String(note || '').slice(0, 300), Inputs: '{}', Totals: '', CreatedAt: nowText_(), CreatedBy: actor.username, UpdatedAt: nowText_() }]);
      aceHubAudit_(acePayAuditActor_(actor), 'PAY_PERIOD_CREATE', 'PayPeriod', id, { month: m }, cid);
      return { periodId: id };
    });
  });
}

function acePayGetPeriod(clientUser, periodId) {
  return acePayRun_(clientUser, 'pay.view', function(actor) {
    var p = acePayFindPeriod_(periodId);
    if (!p) return aceHubFail_('NOT_FOUND', 'ไม่พบงวดเงินเดือน');
    return acePayPeriodView_(p, actor);
  });
}

// Prepare (or prepare again): reads the month's inputs and writes one line per person and rule.
function acePayPrepare(clientUser, periodId, version) {
  return acePayRun_(clientUser, 'pay.prepare', function(actor, cid, ss) {
    return acePayWithLock_(function() {
      var p = acePayFindPeriod_(periodId);
      if (!p) return aceHubFail_('NOT_FOUND', 'ไม่พบงวดเงินเดือน');
      var stale = acePayCheckVersion_(p, version); if (stale) return stale;
      if (!acePayCanTransition_(p.status, 'PREPARE')) return aceHubFail_('INVALID_TRANSITION', 'งวดนี้อยู่ในสถานะที่เตรียมยอดใหม่ไม่ได้');
      var inputs = acePayInputs_(ss, p.month, clientUser);
      var rules = acePayRules_().filter(function(r) { return r.status === 'ACTIVE'; });
      var removed = acePayClearGenerated_(p.periodId);
      var now = nowText_(), rows = [], skips = [];
      inputs.people.forEach(function(person) {
        rules.forEach(function(rule) {
          if (rule.basis === 'APPROVED_EXPENSE' || !acePayRuleApplies_(rule, p.periodStart, p.periodEnd, person)) return;
          var line = acePayRuleLine_(rule, person);
          if (!line) return;
          if (line.skip) { skips.push({ code: line.skip, personKey: person.personKey, name: person.stgeName, rule: rule.name }); return; }
          rows.push({ LineID: acePayNewId_('PL'), PeriodID: p.periodId, PersonKey: person.personKey, EmployeeID: person.employeeId, StageName: person.stgeName, Team: person.team,
            Kind: rule.kind, Label: rule.name, RuleID: rule.ruleId, RuleVersion: rule.version, Basis: rule.basis, Qty: line.qty, RateMinor: line.rateMinor, AmountMinor: line.amountMinor,
            Currency: p.currency, Source: 'RULE', RefID: '', Note: line.note || '', Status: 'ACTIVE', CreatedAt: now, CreatedBy: actor.username });
        });
      });
      var expRule = rules.filter(function(r) { return r.basis === 'APPROVED_EXPENSE'; })[0];
      if (expRule) {
        var byKey = {}; inputs.people.forEach(function(x) { byKey[x.personKey] = x; });
        acePayOpenExpenses_(p.periodEnd).forEach(function(e) {
          var person = byKey[e.personKey];
          if (!person) return;
          rows.push({ LineID: acePayNewId_('PL'), PeriodID: p.periodId, PersonKey: person.personKey, EmployeeID: person.employeeId, StageName: person.stgeName, Team: person.team,
            Kind: 'EARNING', Label: expRule.name, RuleID: expRule.ruleId, RuleVersion: expRule.version, Basis: 'APPROVED_EXPENSE', Qty: 1, RateMinor: e.amountMinor, AmountMinor: e.amountMinor,
            Currency: p.currency, Source: 'EXPENSE', RefID: e.requestId, Note: e.category + ' ' + e.date, Status: 'ACTIVE', CreatedAt: now, CreatedBy: actor.username });
        });
      }
      aceHubAppendRows_(ACE_PAY_SHEETS.LINES, rows);
      var safePeople = inputs.people.map(function(x) { return { personKey: x.personKey, stgeName: x.stgeName, team: x.team, hasBank: x.hasBank }; });
      var storedInputs = { judgeUntil: inputs.judgeUntil, skips: skips.slice(0, 300), people: safePeople, rules: rules.map(function(r) { return r.ruleId + '@' + r.version; }), at: now };
      var active = acePayLines_(p.periodId).filter(function(l) { return l.status === 'ACTIVE'; });
      var rec = acePayReconcile_(active, safePeople, acePayPrevTotals_(p.month), { skips: skips, judgeUntil: inputs.judgeUntil, periodEnd: p.periodEnd });
      acePaySetPeriod_(p, { Status: 'PREPARED', Inputs: JSON.stringify(storedInputs).slice(0, 45000), Totals: JSON.stringify(rec.totals), PreparedAt: now, PreparedBy: actor.username,
        HrReviewedAt: '', HrReviewedBy: '', FinanceApprovedAt: '', FinanceApprovedBy: '' });
      aceHubAudit_(acePayAuditActor_(actor), 'PAY_PREPARE', 'PayPeriod', p.periodId, { lines: rows.length, replaced: removed, totals: rec.totals }, cid);
      return acePayPeriodView_(acePayFindPeriod_(p.periodId), actor);
    });
  });
}

function acePayRecalcTotals_(periodId) {
  var p = acePayFindPeriod_(periodId);
  var active = acePayLines_(periodId).filter(function(l) { return l.status === 'ACTIVE'; });
  var rec = acePayReconcile_(active, (p.inputs || {}).people || [], null, {});
  aceHubUpdateById_(ACE_PAY_SHEETS.PERIODS, 'PeriodID', periodId, { Totals: JSON.stringify(rec.totals), UpdatedAt: nowText_() });
  return rec;
}

// Manual line (or a correction line after publishing). Amount in baht, always with a note.
function acePayAddLine(clientUser, periodId, input) {
  return acePayRun_(clientUser, 'pay.view', function(actor, cid, ss) {
    return acePayWithLock_(function() {
      var p = acePayFindPeriod_(periodId);
      if (!p) return aceHubFail_('NOT_FOUND', 'ไม่พบงวดเงินเดือน');
      var inp = input || {};
      var correction = p.status === 'PUBLISHED';
      if (correction ? actor.perms.indexOf('pay.correct') < 0 : actor.perms.indexOf('pay.prepare') < 0) return aceHubFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์เพิ่มรายการในงวดนี้');
      if (!correction && p.status !== 'DRAFT' && p.status !== 'PREPARED') return aceHubFail_('LOCKED', 'งวดนี้ส่งตรวจหรือปิดแล้ว ต้องส่งกลับเป็นร่างก่อนจึงแก้ไขได้');
      var stale = acePayCheckVersion_(p, inp.version); if (stale) return stale;
      var kind = inp.kind === 'DEDUCTION' ? 'DEDUCTION' : 'EARNING';
      var amount = acePayToMinor_(inp.amount);
      if (amount === null || amount <= 0 || amount > 100000000) return aceHubFail_('BAD_INPUT', 'จำนวนเงินต้องมากกว่า 0');
      var label = String(inp.label || '').trim().slice(0, 80);
      var note = String(inp.note || '').trim().slice(0, 300);
      if (!label) return aceHubFail_('BAD_INPUT', 'กรุณาระบุชื่อรายการ');
      if (!note) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผล / ที่มาของรายการ');
      var person = readActiveRoster_(ss, true).filter(function(x) { return aceHubPersonId_(x) === String(inp.personKey || ''); })[0];
      if (!person) return aceHubFail_('BAD_INPUT', 'ไม่พบพนักงาน');
      var id = acePayNewId_('PL');
      aceHubAppendRows_(ACE_PAY_SHEETS.LINES, [{ LineID: id, PeriodID: p.periodId, PersonKey: aceHubPersonId_(person), EmployeeID: person.employeeId, StageName: person.stgeName, Team: person.team,
        Kind: kind, Label: label, RuleID: '', RuleVersion: '', Basis: 'MANUAL', Qty: 1, RateMinor: amount, AmountMinor: amount, Currency: p.currency,
        Source: correction ? 'CORRECTION' : 'MANUAL', RefID: '', Note: note, Status: 'ACTIVE', CreatedAt: nowText_(), CreatedBy: actor.username }]);
      if (correction) {
        acePayRefreshSlip_(p, aceHubPersonId_(person), actor);
        acePayNotify_([{ type: 'EMPLOYEE', key: aceHubPersonId_(person) }], 'PAYSLIP_CORRECTED', 'สลิปเงินเดือน ' + p.month + ' มีรายการแก้ไข', 'เปิดดูรายละเอียดได้ที่เมนูสลิปเงินเดือน', 'PAY:' + p.periodId, 'PAYFIX:' + id);
      }
      acePaySetPeriod_(p, {});
      acePayRecalcTotals_(p.periodId);
      aceHubAudit_(acePayAuditActor_(actor), correction ? 'PAY_CORRECTION_ADD' : 'PAY_LINE_ADD', 'PayLine', id, { periodId: p.periodId, person: person.stgeName, kind: kind, amountMinor: amount }, cid);
      return acePayPeriodView_(acePayFindPeriod_(p.periodId), actor);
    });
  });
}

function acePayVoidLine(clientUser, periodId, lineId, reason, version) {
  return acePayRun_(clientUser, 'pay.view', function(actor, cid) {
    return acePayWithLock_(function() {
      var p = acePayFindPeriod_(periodId);
      if (!p) return aceHubFail_('NOT_FOUND', 'ไม่พบงวดเงินเดือน');
      var stale = acePayCheckVersion_(p, version); if (stale) return stale;
      var line = acePayLines_(p.periodId).filter(function(l) { return l.lineId === String(lineId || ''); })[0];
      if (!line || line.status !== 'ACTIVE') return aceHubFail_('NOT_FOUND', 'ไม่พบรายการ');
      var correction = p.status === 'PUBLISHED';
      if (correction ? (actor.perms.indexOf('pay.correct') < 0 || line.source !== 'CORRECTION') : (actor.perms.indexOf('pay.prepare') < 0 || (p.status !== 'DRAFT' && p.status !== 'PREPARED'))) {
        return aceHubFail_('LOCKED', 'ยกเลิกรายการนี้ไม่ได้ในสถานะปัจจุบันของงวด');
      }
      var why = String(reason || '').trim().slice(0, 300);
      if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผลที่ยกเลิก');
      aceHubUpdateById_(ACE_PAY_SHEETS.LINES, 'LineID', line.lineId, { Status: 'VOID', VoidedAt: nowText_(), VoidedBy: actor.username, VoidReason: why });
      if (correction) acePayRefreshSlip_(p, line.personKey, actor);
      acePaySetPeriod_(p, {});
      acePayRecalcTotals_(p.periodId);
      aceHubAudit_(acePayAuditActor_(actor), 'PAY_LINE_VOID', 'PayLine', line.lineId, { periodId: p.periodId, reason: why }, cid);
      return acePayPeriodView_(acePayFindPeriod_(p.periodId), actor);
    });
  });
}

// Moves a period through review, approval, lock and publish (QA25/QA26).
function acePayTransition(clientUser, periodId, action, reason, version) {
  return acePayRun_(clientUser, 'pay.view', function(actor, cid) {
    return acePayWithLock_(function() {
      var p = acePayFindPeriod_(periodId);
      if (!p) return aceHubFail_('NOT_FOUND', 'ไม่พบงวดเงินเดือน');
      var t = ACE_PAY_TRANSITIONS[String(action || '')];
      if (!t || action === 'PREPARE') return aceHubFail_('BAD_INPUT', 'คำสั่งไม่ถูกต้อง');
      if (actor.perms.indexOf(t.perm) < 0) return aceHubFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ทำขั้นตอนนี้');
      var stale = acePayCheckVersion_(p, version); if (stale) return stale;
      if (!acePayCanTransition_(p.status, action)) return aceHubFail_('INVALID_TRANSITION', 'ทำขั้นตอนนี้ไม่ได้ในสถานะ "' + (ACE_PAY_STATUS_LABELS[p.status] || p.status) + '"');
      var why = String(reason || '').trim().slice(0, 300);
      if (t.reason && !why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผล');
      var view = acePayPeriodView_(p, actor);
      if ((action === 'HR_REVIEW' || action === 'FINANCE_APPROVE' || action === 'LOCK') && view.reconcile.blocking) return aceHubFail_('BLOCKED', 'ยังมีรายการที่ต้องแก้ก่อน (' + view.reconcile.blocking + ' รายการ)');
      if (action === 'FINANCE_APPROVE' && acePaySettings_().distinctReviewers && acePayLower_(p.hrReviewedBy) === acePayLower_(actor.username)) {
        return aceHubFail_('SAME_REVIEWER', 'ผู้อนุมัติฝั่งการเงินต้องไม่ใช่คนเดียวกับผู้ตรวจฝั่ง HR');
      }
      var now = nowText_(), patch = { Status: t.to };
      if (action === 'HR_REVIEW') { patch.HrReviewedAt = now; patch.HrReviewedBy = actor.username; }
      if (action === 'FINANCE_APPROVE') { patch.FinanceApprovedAt = now; patch.FinanceApprovedBy = actor.username; }
      if (action === 'LOCK') { patch.LockedAt = now; patch.LockedBy = actor.username; }
      if (action === 'REOPEN' || action === 'UNLOCK') { patch.HrReviewedAt = ''; patch.HrReviewedBy = ''; patch.FinanceApprovedAt = ''; patch.FinanceApprovedBy = ''; patch.LockedAt = ''; patch.LockedBy = ''; }
      if (action === 'PUBLISH') {
        patch.PublishedAt = now; patch.PublishedBy = actor.username;
        var rec = view.reconcile;
        var existing = {}; acePaySlips_().forEach(function(s) { if (s.periodId === p.periodId) existing[s.personKey] = true; });
        aceHubAppendRows_(ACE_PAY_SHEETS.SLIPS, rec.people.filter(function(x) { return !existing[x.personKey]; }).map(function(x) {
          return { SlipID: acePayNewId_('PS'), PeriodID: p.periodId, PersonKey: x.personKey, StageName: x.stgeName, Team: x.team, EarnMinor: x.earnMinor, DeductMinor: x.deductMinor,
            NetMinor: x.netMinor, PublishedAt: now, PublishedBy: actor.username, ViewedAt: '', Status: 'PUBLISHED' };
        }));
        acePayNotify_(rec.people.map(function(x) { return { type: 'EMPLOYEE', key: x.personKey }; }), 'PAYSLIP_PUBLISHED', 'สลิปเงินเดือน ' + p.month + ' พร้อมให้ดูแล้ว',
          'เปิดดูได้ที่เมนูสลิปเงินเดือน', 'PAY:' + p.periodId, 'PAYPUB:' + p.periodId);
      }
      acePaySetPeriod_(p, patch);
      aceHubAudit_(acePayAuditActor_(actor), 'PAY_' + action, 'PayPeriod', p.periodId, { from: p.status, to: t.to, reason: why }, cid);
      try { logSystemAction_(actor.role, actor.username, 'ACE_PAY_' + action, '', 'งวดเงินเดือน ' + p.month + ': ' + (ACE_PAY_STATUS_LABELS[p.status] || p.status) + ' → ' + (ACE_PAY_STATUS_LABELS[t.to] || t.to) + (why ? ' · ' + why : '')); } catch (e) {}
      return acePayPeriodView_(acePayFindPeriod_(p.periodId), actor);
    });
  });
}

function acePayRefreshSlip_(period, personKey, actor) {
  var slip = acePaySlips_().filter(function(s) { return s.periodId === period.periodId && s.personKey === personKey; })[0];
  var active = acePayLines_(period.periodId).filter(function(l) { return l.status === 'ACTIVE' && l.personKey === personKey; });
  var rec = acePayReconcile_(active, [], null, {});
  var me = rec.people[0] || { earnMinor: 0, deductMinor: 0, netMinor: 0, stgeName: '', team: '' };
  if (slip) aceHubUpdateById_(ACE_PAY_SHEETS.SLIPS, 'SlipID', slip.slipId, { EarnMinor: me.earnMinor, DeductMinor: me.deductMinor, NetMinor: me.netMinor, Status: 'CORRECTED' });
  else if (rec.people.length) aceHubAppendRows_(ACE_PAY_SHEETS.SLIPS, [{ SlipID: acePayNewId_('PS'), PeriodID: period.periodId, PersonKey: personKey, StageName: me.stgeName, Team: me.team,
    EarnMinor: me.earnMinor, DeductMinor: me.deductMinor, NetMinor: me.netMinor, PublishedAt: nowText_(), PublishedBy: actor.username, ViewedAt: '', Status: 'CORRECTED' }]);
}

// Uses the Phase 3 notification center when it is installed. Previews never show amounts.
function acePayNotify_(recipients, eventType, title, body, targetRef, idemBase) {
  try { if (typeof aceWorkNotify_ === 'function') aceWorkNotify_(recipients, eventType, title, body, targetRef, idemBase); } catch (e) {}
}

/* ------------------------------ RPC: payslips ------------------------------ */

function acePaySlipView_(period, personKey, ss) {
  var lines = acePayLines_(period.periodId).filter(function(l) { return l.personKey === personKey && l.status === 'ACTIVE'; });
  var rec = acePayReconcile_(lines, [], null, {});
  var me = rec.people[0] || { earnMinor: 0, deductMinor: 0, netMinor: 0 };
  var person = readActiveRoster_(ss, true).filter(function(p) { return aceHubPersonId_(p) === personKey; })[0] || {};
  var prof = acePayProfiles_(ss)[String(person.employeeId || '').toUpperCase()] || acePayProfiles_(ss)[String(person.employeeId || '')] || {};
  return { month: period.month, periodId: period.periodId, currency: period.currency, publishedAt: period.publishedAt,
    person: { stgeName: person.stgeName || (lines[0] || {}).stgeName || '', fullName: person.fullName || '', employeeId: person.employeeId || '', team: person.team || '', role: person.role || '',
      bankName: prof.bankName || '', bankMasked: acePayMaskAccount_(prof.bankAccount) },
    earnings: lines.filter(function(l) { return l.kind !== 'DEDUCTION'; }).map(acePaySlipLine_),
    deductions: lines.filter(function(l) { return l.kind === 'DEDUCTION'; }).map(acePaySlipLine_),
    earnMinor: me.earnMinor, deductMinor: me.deductMinor, netMinor: me.netMinor };
}
function acePaySlipLine_(l) { return { label: l.label, qty: l.qty, rateMinor: l.rateMinor, amountMinor: l.amountMinor, basis: l.basis, note: l.note, correction: l.source === 'CORRECTION' }; }

// Employee: own published payslips only (QA29).
function acePayMySlips(clientUser) {
  return acePayRun_(clientUser, 'pay.self', function(actor) {
    var periods = {}; acePayPeriods_().forEach(function(p) { periods[p.periodId] = p; });
    return { slips: acePaySlips_().filter(function(s) { return s.personKey === actor.personKey && periods[s.periodId] && periods[s.periodId].status === 'PUBLISHED'; })
      .map(function(s) { return { periodId: s.periodId, month: periods[s.periodId].month, netMinor: s.netMinor, publishedAt: s.publishedAt, corrected: s.status === 'CORRECTED', viewed: !!s.viewedAt }; })
      .sort(function(a, b) { return b.month.localeCompare(a.month); }), currency: acePaySettings_().currency };
  });
}

function acePayGetMySlip(clientUser, periodId) {
  return acePayRun_(clientUser, 'pay.self', function(actor, cid, ss) {
    var p = acePayFindPeriod_(periodId);
    var slip = p && p.status === 'PUBLISHED' ? acePaySlips_().filter(function(s) { return s.periodId === p.periodId && s.personKey === actor.personKey; })[0] : null;
    if (!slip) return aceHubFail_('NOT_FOUND', 'ไม่พบสลิปเงินเดือนของคุณในงวดนี้');
    if (!slip.viewedAt) aceHubUpdateById_(ACE_PAY_SHEETS.SLIPS, 'SlipID', slip.slipId, { ViewedAt: nowText_() });
    return acePaySlipView_(p, actor.personKey, ss);
  });
}

// Payroll staff: any person's slip of a prepared period (preview before publishing too).
function acePayGetSlip(clientUser, periodId, personKey) {
  return acePayRun_(clientUser, 'pay.view', function(actor, cid, ss) {
    var p = acePayFindPeriod_(periodId);
    if (!p) return aceHubFail_('NOT_FOUND', 'ไม่พบงวดเงินเดือน');
    var v = acePaySlipView_(p, String(personKey || ''), ss);
    v.preview = p.status !== 'PUBLISHED';
    return v;
  });
}

/* ------------------------------ RPC: rules ------------------------------ */

function acePayListRules(clientUser) {
  return acePayRun_(clientUser, 'pay.view', function() {
    return { rules: acePayRules_().sort(function(a, b) { return (a.status === 'ACTIVE' ? 0 : a.status === 'DRAFT' ? 1 : 2) - (b.status === 'ACTIVE' ? 0 : b.status === 'DRAFT' ? 1 : 2) || a.name.localeCompare(b.name); }) };
  });
}

// Save a draft rule (new, or edit of a draft). ACTIVE rules are never edited: close and copy.
function acePaySaveRule(clientUser, input) {
  return acePayRun_(clientUser, 'pay.rules', function(actor, cid) {
    var r = input || {};
    var name = String(r.name || '').trim().slice(0, 80);
    if (!name) return aceHubFail_('BAD_INPUT', 'กรุณาตั้งชื่อกฎ');
    if (!ACE_PAY_KINDS[r.kind]) return aceHubFail_('BAD_INPUT', 'กรุณาเลือกรายได้หรือรายการหัก');
    if (!ACE_PAY_BASES[r.basis]) return aceHubFail_('BAD_INPUT', 'กรุณาเลือกวิธีคิด');
    if (r.basis === 'APPROVED_EXPENSE' && r.kind !== 'EARNING') return aceHubFail_('BAD_INPUT', 'เงินเบิกค่าใช้จ่ายต้องเป็นรายได้');
    var rate = 0, tiers = [], unit = '';
    if (r.basis === 'KPI_TIER') {
      tiers = acePayCleanTiers_(r.tiers);
      unit = String(r.unit || '').trim().slice(0, 30);
      if (!tiers || !unit) return aceHubFail_('BAD_INPUT', 'กรุณาระบุหน่วย KPI และขั้นบันได (ยอดขั้นต่ำ / จำนวนเงิน) ให้ครบ');
    } else if (r.basis !== 'PROFILE_PAY' && r.basis !== 'APPROVED_EXPENSE') {
      rate = acePayToMinor_(r.rate);
      if (rate === null || rate <= 0 || rate > 100000000) return aceHubFail_('BAD_INPUT', 'กรุณาระบุอัตราเป็นจำนวนเงินมากกว่า 0');
    }
    var applies = { roles: (r.roles || []).map(String).slice(0, 20), teams: (r.teams || []).map(String).slice(0, 50), people: (r.people || []).map(String).slice(0, 300) };
    var from = String(r.effectiveFrom || '').slice(0, 10), to = String(r.effectiveTo || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return aceHubFail_('BAD_INPUT', 'กรุณาระบุวันที่เริ่มใช้');
    if (to && (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from)) return aceHubFail_('BAD_INPUT', 'วันที่สิ้นสุดต้องไม่ก่อนวันเริ่มใช้');
    return acePayWithLock_(function() {
      var row = { Name: name, Kind: r.kind, Basis: r.basis, RateMinor: rate, Unit: unit, Tiers: JSON.stringify(tiers), AppliesTo: JSON.stringify(applies),
        EffectiveFrom: from, EffectiveTo: to, Note: String(r.note || '').slice(0, 300), UpdatedAt: nowText_() };
      if (r.ruleId) {
        var cur = acePayRules_().filter(function(x) { return x.ruleId === r.ruleId; })[0];
        if (!cur) return aceHubFail_('NOT_FOUND', 'ไม่พบกฎ');
        if (cur.status !== 'DRAFT') return aceHubFail_('LOCKED', 'กฎที่ยืนยันใช้แล้วแก้ไขไม่ได้ ให้ปิดใช้แล้วสร้างกฎใหม่');
        aceHubUpdateById_(ACE_PAY_SHEETS.RULES, 'RuleID', cur.ruleId, row);
        aceHubAudit_(acePayAuditActor_(actor), 'PAY_RULE_EDIT', 'PayRule', cur.ruleId, { name: name, basis: r.basis, rateMinor: rate }, cid);
        return { ruleId: cur.ruleId };
      }
      var id = acePayNewId_('PR');
      row.RuleID = id; row.Status = 'DRAFT'; row.Version = 1; row.CreatedAt = nowText_(); row.CreatedBy = actor.username;
      aceHubAppendRows_(ACE_PAY_SHEETS.RULES, [row]);
      aceHubAudit_(acePayAuditActor_(actor), 'PAY_RULE_CREATE', 'PayRule', id, { name: name, basis: r.basis, rateMinor: rate }, cid);
      return { ruleId: id };
    });
  });
}

// DRAFT → ACTIVE (the Super Admin confirms the rate is the organisation's real rule), ACTIVE → INACTIVE.
function acePaySetRuleStatus(clientUser, ruleId, status) {
  return acePayRun_(clientUser, 'pay.rules', function(actor, cid) {
    return acePayWithLock_(function() {
      var cur = acePayRules_().filter(function(x) { return x.ruleId === String(ruleId || ''); })[0];
      if (!cur) return aceHubFail_('NOT_FOUND', 'ไม่พบกฎ');
      var to = String(status || '');
      var ok = (cur.status === 'DRAFT' && (to === 'ACTIVE' || to === 'INACTIVE')) || (cur.status === 'ACTIVE' && to === 'INACTIVE');
      if (!ok) return aceHubFail_('INVALID_TRANSITION', 'เปลี่ยนสถานะกฎแบบนี้ไม่ได้');
      var patch = { Status: to, UpdatedAt: nowText_() };
      if (to === 'ACTIVE') { patch.ConfirmedBy = actor.username; patch.ConfirmedAt = nowText_(); }
      aceHubUpdateById_(ACE_PAY_SHEETS.RULES, 'RuleID', cur.ruleId, patch);
      aceHubAudit_(acePayAuditActor_(actor), 'PAY_RULE_' + to, 'PayRule', cur.ruleId, { name: cur.name, from: cur.status, to: to }, cid);
      return { ok: true };
    });
  });
}

/* ------------------------------ RPC: settings ------------------------------ */

function acePaySaveSettings(clientUser, input) {
  return acePayRun_(clientUser, 'pay.settings', function(actor, cid) {
    var inp = input || {};
    var cur = aceHubReadJsonProp_(ACE_PAY_SETTINGS_KEY, {});
    var next = Object.assign({}, cur);
    if (typeof inp.distinctReviewers === 'boolean') next.distinctReviewers = inp.distinctReviewers;
    if (/^[A-Z]{3}$/.test(String(inp.currency || ''))) next.currency = inp.currency;
    if (inp.staff && typeof inp.staff === 'object') {
      var staff = {};
      Object.keys(inp.staff).slice(0, 50).forEach(function(u) {
        var roles = (Array.isArray(inp.staff[u]) ? inp.staff[u] : []).filter(function(r) { return ACE_PAY_STAFF_ROLES[r]; });
        if (roles.length) staff[acePayLower_(u)] = roles;
      });
      next.staff = staff;
    }
    PropertiesService.getScriptProperties().setProperty(ACE_PAY_SETTINGS_KEY, JSON.stringify(next));
    bumpDataVersion_();
    aceHubAudit_(acePayAuditActor_(actor), 'PAY_SETTINGS_SAVE', 'Settings', ACE_PAY_SETTINGS_KEY, { before: cur, after: next }, cid);
    return { settings: acePaySettings_() };
  });
}

function acePaySetFlag(clientUser, value) {
  return acePayRun_(clientUser, 'hub.flags', function(actor, cid) {
    var v = value === true ? true : (Array.isArray(value) ? value.map(function(x) { return String(x).trim(); }).filter(Boolean).slice(0, 100) : false);
    var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
    var before = flags.pay;
    flags.pay = v;
    PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
    bumpDataVersion_();
    aceHubAudit_(acePayAuditActor_(actor), 'HUB_FLAG_SET', 'FeatureFlag', 'pay', { before: before, after: v }, cid);
    return { flag: aceHubFlags_().pay };
  }, { ignoreFlag: true });
}

/* ------------------------------ Page include ------------------------------ */

function acePayClientInclude_() {
  try {
    if (!aceHubFlagAnyOn_('pay')) return '';
    try { return HtmlService.createHtmlOutputFromFile('AcePayUI').getContent(); } catch (missing) {}
    // The HTML file is optional: the same page is embedded below (tools/embed-pay-ui.js).
    return typeof acePayEmbeddedUi_ === 'function' ? acePayEmbeddedUi_() : '';
  } catch (e) {
    return '';
  }
}

/* --------------------- Owner functions (run in the editor) --------------------- */

// Non-destructive, idempotent: creates only missing sheets of this module and turns it on.
function aceSetupPay(pilotNames) {
  acePayInit_();
  var ss = getDatabase();
  var created = [];
  Object.keys(ACE_PAY_HEADERS).forEach(function(name) {
    var existed = !!ss.getSheetByName(name);
    ensureSheetWithHeaders_(ss, name, ACE_PAY_HEADERS[name]);
    if (!existed) created.push(name);
  });
  ensureSheetWithHeaders_(ss, ACE_HUB_SHEETS.AUDIT, ACE_HUB_HEADERS[ACE_HUB_SHEETS.AUDIT]);
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.pay = Array.isArray(pilotNames) && pilotNames.length ? pilotNames.map(String) : true;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_PAY_SETUP', '', 'เปิดระบบเตรียมเงินเดือน ' + ACE_PAY_VERSION + ' สร้างชีต: ' + (created.join(', ') || 'มีครบแล้ว'));
  var msg = 'ACE เงินเดือน & สลิป ' + ACE_PAY_VERSION + ' เปิดใช้งานแล้ว (' + (flags.pay === true ? 'ทุกคน · สิทธิ์จัดการเฉพาะ Super Admin และผู้ที่ได้รับมอบ' : 'เฉพาะ ' + flags.pay.join(', ')) + '). ชีตใหม่: ' + (created.join(', ') || 'ไม่มี (มีครบแล้ว)');
  console.log(msg);
  return msg;
}

function aceDisablePay() {
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.pay = false;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_PAY_DISABLE', '', 'ปิดระบบเตรียมเงินเดือน (ข้อมูลในชีต ACE_PAY_* ยังอยู่ครบ)');
  console.log('ระบบเงินเดือน & สลิปปิดแล้ว หน้าเว็บกลับเป็นแบบเดิมหลังรีเฟรช');
  return 'disabled';
}

// Checks the money rules in the editor: satang rounding, tiers, negative net blocks, transitions.
function acePaySelfTest() {
  var r1 = acePayRuleLine_({ basis: 'PER_WORKDAY', rateMinor: 33333 }, { finalDays: 22.5 });
  var r2 = acePayRuleLine_({ basis: 'KPI_TIER', unit: 'Coins', tiers: [{ min: 100000, amountMinor: 50000 }, { min: 300000, amountMinor: 150000 }] }, { kpi: { Coins: 320000 } });
  var r3 = acePayRuleLine_({ basis: 'PROFILE_PAY' }, { payType: 'รายวัน', payRate: '450', finalDays: 20 });
  var rec = acePayReconcile_([{ personKey: 'A', stgeName: 'A', team: 'T', kind: 'EARNING', label: 'x', amountMinor: 100 }, { personKey: 'A', stgeName: 'A', team: 'T', kind: 'DEDUCTION', label: 'y', amountMinor: 300 }], [], null, {});
  var ok = r1.amountMinor === 749993 && r2.amountMinor === 150000 && r3.amountMinor === 900000 && rec.blocking === 1 && !acePayCanTransition_('LOCKED', 'PREPARE') && acePayCanTransition_('LOCKED', 'PUBLISH');
  var msg = (ok ? 'PASS' : 'FAIL') + ' pay: 22.5 วัน × 333.33 = ' + acePayFromMinor_(r1.amountMinor) + ', KPI 320,000 → ' + acePayFromMinor_(r2.amountMinor) + ', รายวัน 450 × 20 = ' + acePayFromMinor_(r3.amountMinor) + ', ยอดติดลบถูกกัน ' + (rec.blocking === 1) + ', งวดที่ปิดแล้วเตรียมใหม่ไม่ได้';
  console.log(msg);
  return msg;
}

/* ---- BEGIN EMBEDDED AcePayUI.html (generated by tools/embed-pay-ui.js, do not edit by hand) ---- */
function acePayEmbeddedUi_() {
  return "<!-- ACE OPERATIONS HUB V2.1 · Phase 4 page module (payroll preparation, bonus rules, payslips).\n     Included through aceHubClientInclude_ only while the feature flag ACE_HUB_FLAGS.pay is on.\n     Note for editors: Apps Script strips line comments from served pages with a parser that\n     is confused by tags inside script strings, so the script below uses only block comments,\n     never writes a double slash, and writes tags in strings with \\x3C. -->\n<style>\n  #view-ace-pay { --py-ink: var(--lx-ink, #1b1b1a); --py-line: var(--lx-line-soft, #ebe9f2); --py-accent: #7254cc; --py-muted: #77748a; }\n  #view-ace-pay .py-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: .75rem; margin-bottom: 1rem; }\n  #view-ace-pay .py-head h2 { font-size: 1.35rem; margin: 0; font-weight: 600; }\n  #view-ace-pay .py-sub { color: var(--py-muted); font-size: .85rem; }\n  #view-ace-pay .py-tabs { display: flex; gap: .35rem; flex-wrap: wrap; border-bottom: 1px solid var(--py-line); margin-bottom: 1rem; }\n  #view-ace-pay .py-tabs button { border: 0; background: transparent; padding: .55rem .85rem; border-bottom: 2px solid transparent; color: var(--py-muted); font-weight: 500; }\n  #view-ace-pay .py-tabs button.active { color: var(--py-ink); border-bottom-color: var(--py-accent); }\n  #view-ace-pay .py-tabs button:focus-visible, #view-ace-pay .py-item:focus-visible { outline: 2px solid var(--py-accent); outline-offset: 2px; }\n  #view-ace-pay .py-panel { background: #fff; border: 1px solid var(--py-line); border-radius: 14px; padding: 1rem; margin-bottom: 1rem; }\n  #view-ace-pay .py-panel h3 { font-size: 1rem; font-weight: 600; margin-bottom: .75rem; }\n  #view-ace-pay .py-toolbar { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin-bottom: .75rem; }\n  #view-ace-pay .py-toolbar .form-control, #view-ace-pay .py-toolbar .form-select { width: auto; min-width: 9rem; }\n  #view-ace-pay .py-list { display: flex; flex-direction: column; gap: .5rem; }\n  #view-ace-pay .py-item { display: flex; align-items: center; gap: .75rem; background: #fff; border: 1px solid var(--py-line); border-radius: 12px; padding: .7rem .9rem; cursor: pointer; }\n  #view-ace-pay .py-item:hover { border-color: #cfc8ea; }\n  #view-ace-pay .py-ico { width: 2.1rem; height: 2.1rem; border-radius: 10px; background: #f1edfb; color: var(--py-accent); display: flex; align-items: center; justify-content: center; flex: 0 0 auto; }\n  #view-ace-pay .py-main { flex: 1 1 auto; min-width: 0; }\n  #view-ace-pay .py-title { font-weight: 600; }\n  #view-ace-pay .py-meta { font-size: .78rem; color: var(--py-muted); }\n  #view-ace-pay .py-amt { font-weight: 600; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }\n  #view-ace-pay .py-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .75rem; margin-bottom: 1rem; }\n  #view-ace-pay .py-card { background: #fff; border: 1px solid var(--py-line); border-radius: 12px; padding: .75rem .9rem; }\n  #view-ace-pay .py-card b { display: block; font-size: 1.25rem; font-variant-numeric: tabular-nums; }\n  #view-ace-pay .py-card span { font-size: .78rem; color: var(--py-muted); }\n  #view-ace-pay .py-steps { display: flex; flex-wrap: wrap; gap: .4rem; margin-bottom: 1rem; }\n  #view-ace-pay .py-step { border: 1px solid var(--py-line); border-radius: 10px; padding: .35rem .6rem; font-size: .8rem; background: #fff; }\n  #view-ace-pay .py-step.done { background: #e2f4e8; border-color: #bfe5cc; }\n  #view-ace-pay .py-step.now { background: #e3ebfb; border-color: #c4d3f3; font-weight: 600; }\n  #view-ace-pay .py-issue { font-size: .84rem; padding: .4rem .6rem; border-radius: 8px; margin-bottom: .3rem; }\n  #view-ace-pay .py-issue.BLOCK { background: #fbe3e3; color: #8f1d1d; }\n  #view-ace-pay .py-issue.WARN { background: #fdf3dc; color: #6b5000; }\n  #view-ace-pay table.py-table { width: 100%; font-size: .85rem; }\n  #view-ace-pay table.py-table th { color: var(--py-muted); font-weight: 500; border-bottom: 1px solid var(--py-line); padding: .4rem; white-space: nowrap; }\n  #view-ace-pay table.py-table td { border-bottom: 1px solid var(--py-line); padding: .45rem .4rem; vertical-align: top; }\n  #view-ace-pay table.py-table td.n, #view-ace-pay table.py-table th.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }\n  #view-ace-pay tr.py-person { cursor: pointer; }\n  #view-ace-pay tr.py-person:hover td { background: #faf9fd; }\n  #view-ace-pay tr.py-sub td { background: #faf9fd; font-size: .8rem; }\n  #view-ace-pay .py-void { text-decoration: line-through; color: #9a97a8; }\n  #view-ace-pay .py-form, #acePyModal .py-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem .9rem; }\n  #view-ace-pay .py-form label, #acePyModal .py-form label { font-size: .78rem; color: #77748a; margin-bottom: .15rem; display: block; }\n  #view-ace-pay .py-form .py-wide, #acePyModal .py-form .py-wide { grid-column: 1 / -1; }\n  #view-ace-pay .py-note, #acePyModal .py-note { font-size: .8rem; color: #77748a; }\n  #acePyModal .py-checks { display: flex; flex-wrap: wrap; gap: .25rem .9rem; font-size: .85rem; max-height: 10rem; overflow: auto; border: 1px solid #ebe9f2; border-radius: 8px; padding: .5rem; }\n  #acePyModal .py-tier { display: flex; gap: .4rem; margin-bottom: .35rem; }\n  #acePyModal .py-slip { font-size: .88rem; }\n  #acePyModal .py-slip table { width: 100%; }\n  #acePyModal .py-slip td { padding: .3rem .2rem; border-bottom: 1px solid #f0eef5; }\n  #acePyModal .py-slip td.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }\n  #acePyModal .py-net { display: flex; justify-content: space-between; font-size: 1.15rem; font-weight: 700; border-top: 2px solid #1b1b1a; margin-top: .6rem; padding-top: .5rem; }\n  .py-badge { display: inline-block; padding: .12rem .5rem; border-radius: 999px; font-size: .72rem; font-weight: 600; white-space: nowrap; background: #efeef3; color: #5d5a6e; }\n  .py-badge.s-PREPARED { background: #e3ebfb; color: #1d3f8f; }\n  .py-badge.s-HR_REVIEWED, .py-badge.s-FINANCE_APPROVED { background: #ece6fb; color: #4b2fa0; }\n  .py-badge.s-LOCKED { background: #fdf3dc; color: #6b5000; }\n  .py-badge.s-PUBLISHED, .py-badge.s-ACTIVE { background: #e2f4e8; color: #17663a; }\n  .py-badge.s-INACTIVE { background: #f3e9e9; color: #7a3434; }\n  @media (max-width: 768px) {\n    #view-ace-pay .py-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n    #view-ace-pay .py-form, #acePyModal .py-form { grid-template-columns: 1fr; }\n    #view-ace-pay .py-tabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }\n    #view-ace-pay .py-tabs button { white-space: nowrap; flex: 0 0 auto; }\n    #view-ace-pay .py-toolbar .form-control, #view-ace-pay .py-toolbar .form-select { min-width: 0; flex: 1 1 45%; }\n    #view-ace-pay .py-hide-sm { display: none; }\n  }\n</style>\n\n<section id=\"view-ace-pay\" class=\"d-none\" aria-labelledby=\"acePyTitle\">\n  <div class=\"py-head\">\n    <div>\n      <h2 id=\"acePyTitle\">เงินเดือน &amp; สลิป</h2>\n      <div class=\"py-sub\" id=\"acePySub\">ACE Operations Hub · เตรียมยอด ตรวจ อนุมัติ ปิดงวด และเผยแพร่สลิป (ระบบไม่โอนเงินให้ใคร)</div>\n    </div>\n  </div>\n  <div class=\"py-tabs\" id=\"acePyTabs\" role=\"tablist\"></div>\n\n  <div data-py-pane=\"periods\" class=\"d-none\">\n    <div id=\"acePyPeriodList\">\n      <div class=\"py-panel\">\n        <h3>สร้างงวดเงินเดือน</h3>\n        <div class=\"py-toolbar mb-0\">\n          <input type=\"month\" class=\"form-control form-control-sm\" id=\"acePyNewMonth\" aria-label=\"เดือน\">\n          <input class=\"form-control form-control-sm\" id=\"acePyNewNote\" placeholder=\"หมายเหตุ (ไม่บังคับ)\" maxlength=\"300\" aria-label=\"หมายเหตุ\">\n          <button type=\"button\" class=\"btn btn-sm btn-dark\" id=\"acePyCreate\">+ สร้างงวด</button>\n        </div>\n      </div>\n      <div class=\"py-list\" id=\"acePyPeriods\"></div>\n    </div>\n    <div id=\"acePyPeriodDetail\" class=\"d-none\"></div>\n  </div>\n\n  <div data-py-pane=\"rules\" class=\"d-none\">\n    <div class=\"py-toolbar\">\n      <button type=\"button\" class=\"btn btn-sm btn-dark\" id=\"acePyNewRule\">+ กฎใหม่</button>\n      <span class=\"py-note\">ระบบไม่ตั้งอัตราเอง ทุกจำนวนเงินมาจากกฎที่ Super Admin กรอกและยืนยัน กฎที่ยืนยันแล้วแก้ไม่ได้ ให้ปิดใช้แล้วสร้างใหม่</span>\n    </div>\n    <div class=\"py-list\" id=\"acePyRules\"></div>\n  </div>\n\n  <div data-py-pane=\"settings\" class=\"d-none\">\n    <div class=\"py-panel\">\n      <h3>ผู้มีสิทธิ์ในระบบเงินเดือน</h3>\n      <div class=\"py-note mb-2\">Super Admin มีสิทธิ์ทุกขั้นอยู่แล้ว ผู้ดูแล (Admin) จะเห็นเมนูนี้เฉพาะเมื่อได้รับบทบาทด้านล่าง</div>\n      <div id=\"acePyStaff\"></div>\n    </div>\n    <div class=\"py-panel\">\n      <h3>การตรวจสอบ</h3>\n      <label class=\"d-flex align-items-center gap-2\"><input type=\"checkbox\" id=\"acePyDistinct\"> ผู้ตรวจฝั่ง HR และผู้อนุมัติฝั่งการเงินต้องเป็นคนละคน</label>\n      <div class=\"mt-2\" style=\"max-width: 12rem\"><label class=\"py-note\" for=\"acePyCurrency\">สกุลเงิน</label><input class=\"form-control form-control-sm\" id=\"acePyCurrency\" maxlength=\"3\"></div>\n      <div class=\"mt-3\"><button type=\"button\" class=\"btn btn-sm btn-dark\" id=\"acePySaveSettings\">บันทึกการตั้งค่า</button></div>\n    </div>\n    <div class=\"py-panel\">\n      <h3>เปิด / ปิดหน้านี้</h3>\n      <div class=\"py-note mb-2\" id=\"acePyFlagNow\"></div>\n      <div class=\"py-toolbar mb-0\">\n        <select class=\"form-select form-select-sm\" id=\"acePyFlagMode\" aria-label=\"โหมด\">\n          <option value=\"all\">เปิดให้ทุกคน (ผู้มีสิทธิ์ + พนักงานดูสลิปตนเอง)</option>\n          <option value=\"pilot\">ทดลองเฉพาะรายชื่อ</option>\n          <option value=\"off\">ปิด</option>\n        </select>\n        <input class=\"form-control form-control-sm\" id=\"acePyFlagNames\" placeholder=\"ชื่อผู้ใช้ / ชื่อในวงการ คั่นด้วย ,\" aria-label=\"รายชื่อ\">\n        <button type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"acePySaveFlag\">บันทึก</button>\n      </div>\n    </div>\n  </div>\n\n  <div data-py-pane=\"myslips\" class=\"d-none\">\n    <div class=\"py-note mb-2\">สลิปเงินเดือนของคุณเท่านั้น จะแสดงหลังบริษัทเผยแพร่แล้ว เลขบัญชีแสดงแบบปิดบางส่วน</div>\n    <div class=\"py-list\" id=\"acePyMySlips\"></div>\n  </div>\n</section>\n\n<div class=\"modal fade\" id=\"acePyModal\" tabindex=\"-1\" aria-labelledby=\"acePyModalTitle\" aria-hidden=\"true\">\n  <div class=\"modal-dialog modal-lg modal-dialog-scrollable modal-fullscreen-sm-down\">\n    <div class=\"modal-content\">\n      <div class=\"modal-header\"><h5 class=\"modal-title\" id=\"acePyModalTitle\"></h5><button type=\"button\" class=\"btn-close\" data-bs-dismiss=\"modal\" aria-label=\"ปิด\"></button></div>\n      <div class=\"modal-body\" id=\"acePyModalBody\"></div>\n      <div class=\"modal-footer\" id=\"acePyModalFoot\"></div>\n    </div>\n  </div>\n</div>\n\n<script>\n(function acePayModule() {\n  'use strict';\n  if (window.acePayLoaded) return;\n  window.acePayLoaded = true;\n\n  var st = { boot: null, tab: '', periods: [], view: null, rules: [], open: {}, slips: null };\n  var FLOW = ['DRAFT', 'PREPARED', 'HR_REVIEWED', 'FINANCE_APPROVED', 'LOCKED', 'PUBLISHED'];\n  var ACTION = {\n    PREPARE: ['เตรียมยอด / คำนวณใหม่', 'btn-dark'], HR_REVIEW: ['HR ตรวจแล้ว', 'btn-dark'], FINANCE_APPROVE: ['การเงินอนุมัติ', 'btn-dark'],\n    LOCK: ['ปิดงวด', 'btn-dark'], PUBLISH: ['เผยแพร่สลิปให้พนักงาน', 'btn-success'], REOPEN: ['ส่งกลับเป็นร่าง', 'btn-outline-danger'], UNLOCK: ['ปลดล็อกงวด', 'btn-outline-danger']\n  };\n  var CONFIRM = {\n    PREPARE: 'ระบบจะอ่านข้อมูลวันทำงาน OT สาย ขาด คิวที่ยืนยัน KPI และเบิกค่าใช้จ่ายของเดือนนี้ แล้วคำนวณตามกฎที่ยืนยันแล้ว รายการที่คำนวณไว้เดิมจะถูกแทนที่ รายการที่เพิ่มเองยังอยู่',\n    HR_REVIEW: 'ยืนยันว่าตรวจข้อมูลวันทำงานและรายการของทุกคนแล้ว', FINANCE_APPROVE: 'ยืนยันอนุมัติยอดของงวดนี้',\n    LOCK: 'เมื่อปิดงวดแล้วจะแก้ไขรายการไม่ได้ จนกว่า Super Admin จะปลดล็อก', PUBLISH: 'พนักงานแต่ละคนจะเห็นสลิปของตนเองและได้รับการแจ้งเตือน (ไม่แสดงจำนวนเงินในการแจ้งเตือน) ระบบไม่โอนเงิน'\n  };\n  var STAFF_ROLES = { prepare: 'ผู้เตรียมยอด', hr: 'ผู้ตรวจ HR', finance: 'ผู้อนุมัติการเงิน' };\n\n  function T(tag, attrs, inner) { return '\\x3C' + tag + (attrs ? ' ' + attrs : '') + '>' + (inner == null ? '' : inner) + '\\x3C/' + tag + '>'; }\n  function esc(v) { return String(v == null ? '' : v).replace(/[&\\x3C>\"']/g, function(c) { return { '&': '&amp;', '\\x3C': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]; }); }\n  function el(id) { return document.getElementById(id); }\n  function val(id) { var n = el(id); return n ? String(n.value || '').trim() : ''; }\n  function toast(title, msg, type) { if (typeof showModalAlert === 'function') showModalAlert(title, msg, type || 'info'); }\n  function isAdmin() { return !!(st.boot && st.boot.me.type === 'ADMIN'); }\n  function can(p) { return !!(st.boot && st.boot.me.perms.indexOf(p) >= 0); }\n  function money(minor) { return (Number(minor || 0) / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }\n  function num(n) { return Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 }); }\n  function sbadge(s, label) { return T('span', 'class=\"py-badge s-' + esc(s) + '\"', esc(label || (st.boot && st.boot.statusLabels[s]) || s)); }\n  function empty(text) { return T('div', 'class=\"text-center text-muted py-4\"', esc(text)); }\n  function thisMonth() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }\n  function today() { var d = new Date(); return thisMonth() + '-' + ('0' + d.getDate()).slice(-2); }\n  function basisLabel(code) { var b = (st.boot.bases || []).filter(function(x) { return x.code === code; })[0]; return b ? b.label : (code === 'MANUAL' ? 'เพิ่มเอง' : code); }\n  function qtyLabel(code) { var b = (st.boot.bases || []).filter(function(x) { return x.code === code; })[0]; return b ? b.qtyLabel : ''; }\n\n  function rpc(method, args, onOk, onErr) {\n    var runner = google.script.run\n      .withSuccessHandler(function(res) {\n        if (res && res.ok) { onOk(res.data, res.meta); return; }\n        var e = res && res.error ? res.error : { code: 'UNKNOWN', message: 'ไม่ได้รับข้อมูลจากเซิร์ฟเวอร์' };\n        if (onErr) onErr(e); else toast('ทำรายการไม่สำเร็จ', e.message + (res && res.meta && res.meta.correlationId ? ' (รหัส ' + res.meta.correlationId + ')' : ''), 'error');\n        if (e.code === 'STALE_VERSION' && st.view) loadPeriod(st.view.period.periodId);\n      })\n      .withFailureHandler(function(err) {\n        var e = { code: 'NETWORK', message: (err && err.message) || 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้' };\n        if (onErr) onErr(e); else toast('ระบบขัดข้อง', e.message, 'error');\n      });\n    runner[method].apply(runner, [currentUser].concat(args || []));\n  }\n\n  /* ---------- Modal ---------- */\n  function modal(title, body, foot) {\n    el('acePyModalTitle').textContent = title;\n    el('acePyModalBody').innerHTML = body;\n    el('acePyModalFoot').innerHTML = foot || T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-bs-dismiss=\"modal\"', 'ปิด');\n    var m = bootstrap.Modal.getOrCreateInstance(el('acePyModal'));\n    m.show();\n    return m;\n  }\n  function closeModal() { var m = bootstrap.Modal.getInstance(el('acePyModal')); if (m) m.hide(); }\n  function busy(btn, on) { if (btn) btn.disabled = !!on; }\n  function closeBtn(extra) { return T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary' + (extra ? ' ' + extra : '') + '\" data-bs-dismiss=\"modal\"', 'ปิด'); }\n\n  /* Ask for confirmation (and a reason when needed) in the module modal, never with window.confirm. */\n  function ask(title, text, needReason, okLabel, onOk) {\n    var body = T('p', 'class=\"mb-2\"', esc(text)) + (needReason ? T('label', 'class=\"py-note\" for=\"acePyAskReason\"', 'เหตุผล (บังคับ)') + T('textarea', 'class=\"form-control form-control-sm\" id=\"acePyAskReason\" rows=\"2\" maxlength=\"300\"', '') : '');\n    modal(title, body, closeBtn('me-auto') + T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"acePyAskOk\"', esc(okLabel || 'ยืนยัน')));\n    el('acePyAskOk').addEventListener('click', function() {\n      var reason = needReason ? val('acePyAskReason') : '';\n      if (needReason && !reason) { toast('ข้อมูลไม่ครบ', 'กรุณาระบุเหตุผล', 'warning'); return; }\n      onOk(reason, el('acePyAskOk'));\n    });\n  }\n\n  /* ---------- Navigation (no change to existing tabs) ---------- */\n  function installNav() {\n    if (el('acePyNavLink')) return;\n    var view = el('view-ace-pay');\n    var login = el('view-login');\n    var host = login ? login.parentNode : el('main-content');\n    if (!view || !host) return;\n    host.appendChild(view);\n    var modalNode = el('acePyModal');\n    if (modalNode && modalNode.parentNode !== document.body) document.body.appendChild(modalNode);\n    var link = document.createElement('a');\n    link.className = 'nav-link';\n    link.id = 'acePyNavLink';\n    link.setAttribute('role', 'button');\n    link.setAttribute('tabindex', '0');\n    if (isAdmin()) {\n      var nav = el('navAdmin');\n      if (!nav) return;\n      var title = el('aceNavTitle') || el('aceSchNavTitle') || el('aceWkNavTitle');\n      if (!title) {\n        title = document.createElement('div');\n        title.className = 'nav-section-title';\n        title.id = 'acePyNavTitle';\n        title.textContent = 'ACE Operations Hub';\n        nav.insertBefore(title, nav.firstChild);\n      }\n      link.innerHTML = T('i', 'class=\"fa-solid fa-money-check-dollar\"', '') + ' ' + T('span', '', 'เงินเดือน & สลิป');\n      var after = el('aceWkNavLink') || el('aceSchNavLink') || el('aceNavLink') || title;\n      nav.insertBefore(link, after.nextSibling);\n    } else {\n      var navE = el('navEmployee');\n      if (!navE) return;\n      link.innerHTML = T('i', 'class=\"fa-solid fa-money-check-dollar\"', '') + ' ' + T('span', '', 'สลิปเงินเดือน');\n      navE.appendChild(link);\n    }\n    var open = function() {\n      document.querySelectorAll('.nav-link[data-tab], .mobile-nav-item').forEach(function(n) { n.classList.remove('active'); });\n      if (window.innerWidth <= 768) { $('#sidebar').removeClass('active'); $('#sidebarOverlay').removeClass('active'); $('body').removeClass('sidebar-open'); }\n      openPage();\n    };\n    link.addEventListener('click', open);\n    link.addEventListener('keydown', function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });\n    if (!window.acePayShowViewWrapped) {\n      window.acePayShowViewWrapped = true;\n      var originalShowView = window.showView;\n      window.showView = function() {\n        var v = el('view-ace-pay'); if (v) v.classList.add('d-none');\n        var l = el('acePyNavLink'); if (l) l.classList.remove('active');\n        return originalShowView.apply(this, arguments);\n      };\n    }\n  }\n\n  function removeUi() {\n    ['acePyNavLink', 'acePyNavTitle'].forEach(function(id) { var n = el(id); if (n) n.parentNode.removeChild(n); });\n    var v = el('view-ace-pay'); if (v) v.classList.add('d-none');\n  }\n\n  /* ---------- Page ---------- */\n  function tabsFor() {\n    if (!isAdmin()) return [['myslips', 'สลิปของฉัน']];\n    var t = [['periods', 'งวดเงินเดือน'], ['rules', 'กฎการคำนวณ']];\n    if (can('pay.settings')) t.push(['settings', 'ตั้งค่า']);\n    return t;\n  }\n\n  function openPage(tab) {\n    window.showView('view-login');\n    el('view-login').classList.add('d-none');\n    el('view-ace-pay').classList.remove('d-none');\n    el('acePyNavLink').classList.add('active');\n    window.aceCurrentTab = 'ace-pay';\n    window.scrollTo({ top: 0 });\n    setTab(tab || st.tab || (isAdmin() ? 'periods' : 'myslips'));\n  }\n\n  function setTab(tab) {\n    st.tab = tab;\n    document.querySelectorAll('#acePyTabs button').forEach(function(b) { var on = b.getAttribute('data-py-tab') === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });\n    document.querySelectorAll('#view-ace-pay [data-py-pane]').forEach(function(p) { p.classList.toggle('d-none', p.getAttribute('data-py-pane') !== tab); });\n    el('acePyTitle').textContent = isAdmin() ? 'เงินเดือน & สลิป' : 'สลิปเงินเดือน';\n    el('acePySub').textContent = isAdmin() ? 'ACE Operations Hub · เตรียมยอด ตรวจ อนุมัติ ปิดงวด และเผยแพร่สลิป (ระบบไม่โอนเงินให้ใคร)' : 'สลิปเงินเดือนที่บริษัทเผยแพร่ให้คุณ';\n    if (tab === 'periods') { showPeriodList(); loadPeriods(); }\n    if (tab === 'rules') loadRules();\n    if (tab === 'settings') renderSettings();\n    if (tab === 'myslips') loadMySlips();\n  }\n\n  function setup() {\n    el('acePyTabs').innerHTML = tabsFor().map(function(t) { return T('button', 'type=\"button\" role=\"tab\" data-py-tab=\"' + t[0] + '\"', esc(t[1])); }).join('');\n    el('acePyNewMonth').value = thisMonth();\n    var createPanel = el('acePyCreate') ? el('acePyCreate').closest('.py-panel') : null;\n    if (createPanel) createPanel.classList.toggle('d-none', !can('pay.prepare'));\n    el('acePyNewRule').classList.toggle('d-none', !can('pay.rules'));\n  }\n\n  /* ---------- Periods ---------- */\n  function showPeriodList() { el('acePyPeriodList').classList.remove('d-none'); el('acePyPeriodDetail').classList.add('d-none'); st.view = null; }\n\n  function loadPeriods() {\n    el('acePyPeriods').innerHTML = empty('กำลังโหลด…');\n    rpc('acePayListPeriods', [], function(d) {\n      st.periods = d.periods || [];\n      el('acePyPeriods').innerHTML = st.periods.length ? st.periods.map(function(p) {\n        var t = p.totals || {};\n        return T('div', 'class=\"py-item\" tabindex=\"0\" data-py-period=\"' + esc(p.periodId) + '\"',\n          T('div', 'class=\"py-ico\"', T('i', 'class=\"fa-solid fa-calendar\"', '')) +\n          T('div', 'class=\"py-main\"', T('div', 'class=\"py-title\"', 'งวด ' + esc(p.month) + ' ' + sbadge(p.status, p.statusLabel)) +\n            T('div', 'class=\"py-meta\"', t.headcount ? esc(t.headcount + ' คน · ' + t.lines + ' รายการ') + (p.publishedAt ? ' · เผยแพร่ ' + esc(p.publishedAt) : '') : 'ยังไม่ได้เตรียมยอด')) +\n          T('div', 'class=\"py-amt\"', t.headcount ? money(t.netMinor) + T('div', 'class=\"py-meta\"', 'สุทธิรวม') : ''));\n      }).join('') : empty('ยังไม่มีงวดเงินเดือน สร้างงวดแรกได้ด้านบน');\n    });\n  }\n\n  function createPeriod(btn) {\n    var m = val('acePyNewMonth');\n    if (!m) { toast('ข้อมูลไม่ครบ', 'กรุณาเลือกเดือน', 'warning'); return; }\n    busy(btn, true);\n    rpc('acePayCreatePeriod', [m, val('acePyNewNote')], function(d) { busy(btn, false); el('acePyNewNote').value = ''; loadPeriod(d.periodId); }, function(e) { busy(btn, false); toast('สร้างงวดไม่สำเร็จ', e.message, 'error'); });\n  }\n\n  function loadPeriod(periodId) {\n    el('acePyPeriodList').classList.add('d-none');\n    var box = el('acePyPeriodDetail');\n    box.classList.remove('d-none');\n    if (!st.view || st.view.period.periodId !== periodId) { box.innerHTML = empty('กำลังโหลด…'); st.open = {}; }\n    rpc('acePayGetPeriod', [periodId], function(v) { st.view = v; renderPeriod(); }, function(e) { toast('เปิดงวดไม่สำเร็จ', e.message, 'error'); showPeriodList(); });\n  }\n\n  function renderPeriod() {\n    var v = st.view, p = v.period, rec = v.reconcile, t = rec.totals;\n    var idx = FLOW.indexOf(p.status);\n    var stepWho = { PREPARED: p.preparedBy, HR_REVIEWED: p.hrReviewedBy, FINANCE_APPROVED: p.financeApprovedBy, LOCKED: p.lockedBy, PUBLISHED: p.publishedBy };\n    var steps = FLOW.map(function(s, i) {\n      return T('div', 'class=\"py-step' + (i < idx ? ' done' : i === idx ? ' now' : '') + '\"', esc(st.boot.statusLabels[s] || s) + (i <= idx && stepWho[s] ? T('div', 'class=\"py-note\"', esc(stepWho[s])) : ''));\n    }).join('');\n    var actions = (v.actions || []).map(function(a) { var x = ACTION[a] || [a, 'btn-outline-dark']; return T('button', 'type=\"button\" class=\"btn btn-sm ' + x[1] + '\" data-py-act=\"' + a + '\"', esc(x[0])); }).join('');\n    var change = rec.changePct === null || rec.changePct === undefined ? '' : T('div', 'class=\"py-note\"', 'เทียบงวดก่อน ' + (rec.changePct > 0 ? '+' : '') + esc(rec.changePct) + '%');\n    var cards = [['พนักงาน', num(t.headcount) + ' คน'], ['รายได้รวม', money(t.earnMinor)], ['รายการหักรวม', money(t.deductMinor)], ['สุทธิรวม', money(t.netMinor) + change]]\n      .map(function(c) { return T('div', 'class=\"py-card\"', T('span', '', esc(c[0])) + T('b', '', c[1])); }).join('');\n    var issues = rec.issues.length ? T('div', 'class=\"py-panel\"', T('h3', '', 'ต้องตรวจ (' + rec.issues.length + ')' + (rec.blocking ? ' · ต้องแก้ก่อนส่งตรวจ ' + rec.blocking : '')) +\n      rec.issues.slice(0, 100).map(function(i) { return T('div', 'class=\"py-issue ' + esc(i.severity) + '\"', (i.name ? T('b', '', esc(i.name)) + ' · ' : '') + esc(i.message)); }).join('') +\n      (rec.issues.length > 100 ? T('div', 'class=\"py-note\"', 'และอีก ' + (rec.issues.length - 100) + ' รายการ') : '')) : '';\n    var byLabel = rec.byLabel.length ? T('div', 'class=\"py-panel\"', T('h3', '', 'สรุปตามรายการ') + T('table', 'class=\"py-table\"',\n      T('thead', '', T('tr', '', T('th', '', 'รายการ') + T('th', '', 'ประเภท') + T('th', 'class=\"n\"', 'คน') + T('th', 'class=\"n\"', 'รวม'))) +\n      T('tbody', '', rec.byLabel.map(function(b) { return T('tr', '', T('td', '', esc(b.label)) + T('td', '', esc(st.boot.kinds[b.kind] || b.kind)) + T('td', 'class=\"n\"', num(b.people)) + T('td', 'class=\"n\"', (b.kind === 'DEDUCTION' ? '-' : '') + money(b.amountMinor))); }).join('')))) : '';\n    var addBtn = v.editable || v.canCorrect ? T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"acePyAddLine\"', v.canCorrect ? '+ รายการแก้ไขหลังเผยแพร่' : '+ เพิ่มรายการเอง') : '';\n    var people = T('div', 'class=\"py-panel\"',\n      T('div', 'class=\"d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2\"', T('h3', 'class=\"mb-0\"', 'รายคน') +\n        T('div', 'class=\"d-flex gap-2 flex-wrap\"', T('input', 'class=\"form-control form-control-sm\" id=\"acePyPeopleQ\" placeholder=\"ค้นหาชื่อ / ทีม\" style=\"width:12rem\" aria-label=\"ค้นหา\"', '') + addBtn +\n          (rec.people.length ? T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-success\" id=\"acePyExport\"', T('i', 'class=\"fa-solid fa-file-excel\"', '') + ' Excel') : ''))) +\n      (rec.people.length ? T('div', 'class=\"table-responsive no-mobile-cards\"', T('table', 'class=\"py-table\"',\n        T('thead', '', T('tr', '', T('th', '', 'ชื่อ') + T('th', 'class=\"py-hide-sm\"', 'ทีม') + T('th', 'class=\"n\"', 'รายได้') + T('th', 'class=\"n\"', 'หัก') + T('th', 'class=\"n\"', 'สุทธิ') + T('th', '', ''))) +\n        T('tbody', 'id=\"acePyPeopleBody\"', peopleRows()))) : empty('ยังไม่มีรายการ กด \"เตรียมยอด\" เพื่อคำนวณตามกฎที่ยืนยันแล้ว')));\n    el('acePyPeriodDetail').innerHTML =\n      T('div', 'class=\"py-toolbar\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" id=\"acePyBack\"', '← งวดทั้งหมด') +\n        T('b', 'class=\"ms-1\"', 'งวด ' + esc(p.month)) + sbadge(p.status, v.statusLabel) + (p.note ? T('span', 'class=\"py-note\"', esc(p.note)) : '')) +\n      T('div', 'class=\"py-steps\"', steps) +\n      (actions ? T('div', 'class=\"py-toolbar\"', actions) : '') +\n      T('div', 'class=\"py-cards\"', cards) + issues + people + byLabel;\n  }\n\n  function peopleRows() {\n    var v = st.view, q = (val('acePyPeopleQ') || '').toLowerCase();\n    var linesBy = {};\n    v.lines.forEach(function(l) { (linesBy[l.personKey] = linesBy[l.personKey] || []).push(l); });\n    return v.reconcile.people.filter(function(x) { return !q || (String(x.stgeName) + ' ' + String(x.team)).toLowerCase().indexOf(q) >= 0; }).map(function(x) {\n      var open = !!st.open[x.personKey];\n      var row = T('tr', 'class=\"py-person\" data-py-person=\"' + esc(x.personKey) + '\"',\n        T('td', '', T('i', 'class=\"fa-solid fa-chevron-' + (open ? 'down' : 'right') + ' me-1 text-muted small\"', '') + esc(x.stgeName)) + T('td', 'class=\"py-hide-sm\"', esc(x.team)) +\n        T('td', 'class=\"n\"', money(x.earnMinor)) + T('td', 'class=\"n\"', money(x.deductMinor)) + T('td', 'class=\"n' + (x.netMinor < 0 ? ' text-danger' : '') + '\"', T('b', '', money(x.netMinor))) +\n        T('td', 'class=\"n\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-link p-0\" data-py-slip=\"' + esc(x.personKey) + '\"', 'สลิป')));\n      if (!open) return row;\n      var sub = (linesBy[x.personKey] || []).map(function(l) {\n        var voidable = l.status === 'ACTIVE' && ((v.editable && l.source !== 'CORRECTION') || (v.canCorrect && l.source === 'CORRECTION'));\n        var qty = l.basis !== 'MANUAL' && l.basis !== 'FIXED' && qtyLabel(l.basis) ? num(l.qty) + ' ' + qtyLabel(l.basis) + ' × ' + money(l.rateMinor) : '';\n        var cls = l.status === 'VOID' ? ' class=\"py-void\"' : '';\n        return T('tr', 'class=\"py-sub\"', T('td', 'colspan=\"2\"', T('span' + cls, '', esc(l.label)) + T('div', 'class=\"py-note\"', esc(basisLabel(l.basis)) + (l.source === 'CORRECTION' ? ' · รายการแก้ไข' : '') + (l.note ? ' · ' + esc(l.note) : '') +\n            (l.status === 'VOID' ? ' · ยกเลิกโดย ' + esc(l.voidedBy) + ': ' + esc(l.voidReason) : ''))) +\n          T('td', 'class=\"n\" colspan=\"2\"', esc(qty)) + T('td', 'class=\"n\"', T('span' + cls, '', (l.kind === 'DEDUCTION' ? '-' : '') + money(l.amountMinor))) +\n          T('td', 'class=\"n\"', voidable ? T('button', 'type=\"button\" class=\"btn btn-sm btn-link text-danger p-0\" data-py-void=\"' + esc(l.lineId) + '\"', 'ยกเลิก') : ''));\n      }).join('');\n      return row + sub;\n    }).join('');\n  }\n\n  function doAction(a) {\n    var v = st.view, x = ACTION[a] || [a];\n    var needReason = a === 'REOPEN' || a === 'UNLOCK';\n    var text = CONFIRM[a] || (needReason ? 'งวดจะกลับเป็นร่าง การตรวจและอนุมัติเดิมจะถูกล้าง' : 'ยืนยันขั้นตอนนี้');\n    ask(x[0] + ' · งวด ' + v.period.month, text, needReason, x[0], function(reason, btn) {\n      busy(btn, true);\n      var method = a === 'PREPARE' ? 'acePayPrepare' : 'acePayTransition';\n      var args = a === 'PREPARE' ? [v.period.periodId, v.period.version] : [v.period.periodId, a, reason, v.period.version];\n      rpc(method, args, function(nv) { closeModal(); st.view = nv; renderPeriod(); toast('สำเร็จ', x[0] + ' เรียบร้อย', 'success'); }, function(e) { busy(btn, false); toast('ทำรายการไม่สำเร็จ', e.message, 'error'); if (e.code === 'STALE_VERSION') { closeModal(); loadPeriod(v.period.periodId); } });\n    });\n  }\n\n  function addLineForm() {\n    var v = st.view;\n    var people = (st.boot.people || []).slice().sort(function(a, b) { return String(a.stgeName).localeCompare(String(b.stgeName)); });\n    var body = (v.canCorrect ? T('div', 'class=\"alert alert-warning py-2 small\"', 'งวดนี้เผยแพร่แล้ว รายการนี้จะเป็น \"รายการแก้ไข\" สลิปของพนักงานจะอัปเดตและพนักงานได้รับแจ้งเตือน') : '') +\n      T('div', 'class=\"py-form\"',\n        T('div', 'class=\"py-wide\"', T('label', 'for=\"acePyLnPerson\"', 'พนักงาน') + T('input', 'class=\"form-control form-control-sm\" id=\"acePyLnPerson\" list=\"acePyLnPeople\" placeholder=\"พิมพ์ชื่อในวงการ\"', '') +\n          T('datalist', 'id=\"acePyLnPeople\"', people.map(function(x) { return T('option', 'value=\"' + esc(x.stgeName + ' · ' + x.team) + '\"', ''); }).join(''))) +\n        T('div', '', T('label', 'for=\"acePyLnKind\"', 'ประเภท') + T('select', 'class=\"form-select form-select-sm\" id=\"acePyLnKind\"', T('option', 'value=\"EARNING\"', 'รายได้') + T('option', 'value=\"DEDUCTION\"', 'รายการหัก'))) +\n        T('div', '', T('label', 'for=\"acePyLnAmount\"', 'จำนวนเงิน (' + esc(st.boot.currency) + ')') + T('input', 'type=\"number\" min=\"0\" step=\"0.01\" class=\"form-control form-control-sm\" id=\"acePyLnAmount\"', '')) +\n        T('div', 'class=\"py-wide\"', T('label', 'for=\"acePyLnLabel\"', 'ชื่อรายการ') + T('input', 'class=\"form-control form-control-sm\" id=\"acePyLnLabel\" maxlength=\"80\" placeholder=\"เช่น โบนัสพิเศษ, หักค่าชุด\"', '')) +\n        T('div', 'class=\"py-wide\"', T('label', 'for=\"acePyLnNote\"', 'เหตุผล / ที่มา (บังคับ)') + T('textarea', 'class=\"form-control form-control-sm\" id=\"acePyLnNote\" rows=\"2\" maxlength=\"300\"', '')));\n    modal(v.canCorrect ? 'รายการแก้ไขหลังเผยแพร่' : 'เพิ่มรายการเอง', body, closeBtn('me-auto') + T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"acePyLnSave\"', 'บันทึกรายการ'));\n    el('acePyLnSave').addEventListener('click', function() {\n      var pick = val('acePyLnPerson');\n      var person = people.filter(function(x) { return x.stgeName + ' · ' + x.team === pick; })[0];\n      if (!person) { toast('ข้อมูลไม่ครบ', 'กรุณาเลือกพนักงานจากรายชื่อ', 'warning'); return; }\n      var btn = el('acePyLnSave');\n      busy(btn, true);\n      rpc('acePayAddLine', [v.period.periodId, { personKey: person.personKey, kind: val('acePyLnKind'), amount: val('acePyLnAmount'), label: val('acePyLnLabel'), note: val('acePyLnNote'), version: v.period.version }],\n        function(nv) { closeModal(); st.view = nv; st.open[person.personKey] = true; renderPeriod(); }, function(e) { busy(btn, false); toast('บันทึกไม่สำเร็จ', e.message, 'error'); });\n    });\n  }\n\n  function voidLine(lineId) {\n    var v = st.view;\n    ask('ยกเลิกรายการ', 'รายการจะถูกขีดฆ่าและไม่นับในยอด (ยังเก็บประวัติไว้)', true, 'ยกเลิกรายการ', function(reason, btn) {\n      busy(btn, true);\n      rpc('acePayVoidLine', [v.period.periodId, lineId, reason, v.period.version], function(nv) { closeModal(); st.view = nv; renderPeriod(); }, function(e) { busy(btn, false); toast('ยกเลิกไม่สำเร็จ', e.message, 'error'); });\n    });\n  }\n\n  function exportExcel() {\n    if (typeof XLSX === 'undefined') { toast('ส่งออกไม่ได้', 'ยังโหลดตัวสร้าง Excel ไม่เสร็จ ลองใหม่อีกครั้ง', 'warning'); return; }\n    var v = st.view;\n    var sum = [['ชื่อ', 'ทีม', 'รายได้', 'หัก', 'สุทธิ']].concat(v.reconcile.people.map(function(x) { return [x.stgeName, x.team, x.earnMinor / 100, x.deductMinor / 100, x.netMinor / 100]; }));\n    var lines = [['ชื่อ', 'ทีม', 'ประเภท', 'รายการ', 'วิธีคิด', 'จำนวน', 'อัตรา', 'จำนวนเงิน', 'ที่มา', 'หมายเหตุ']].concat(v.lines.filter(function(l) { return l.status === 'ACTIVE'; }).map(function(l) {\n      return [l.stgeName, l.team, st.boot.kinds[l.kind] || l.kind, l.label, basisLabel(l.basis), l.qty, l.rateMinor / 100, (l.kind === 'DEDUCTION' ? -1 : 1) * l.amountMinor / 100, l.source, l.note];\n    }));\n    var wb = XLSX.utils.book_new();\n    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), 'สรุปรายคน');\n    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lines), 'รายการ');\n    var name = 'ACE_Payroll_' + v.period.month + '_' + v.period.status + '.xlsx';\n    if (typeof window.aceWriteReportXlsx === 'function') window.aceWriteReportXlsx(wb, name); else XLSX.writeFile(wb, name);\n  }\n\n  /* ---------- Payslip ---------- */\n  function slipHtml(s) {\n    var rows = function(list, sign) {\n      return list.length ? list.map(function(l) {\n        var q = l.basis && qtyLabel(l.basis) && l.basis !== 'FIXED' ? T('div', 'class=\"py-note\"', esc(num(l.qty) + ' ' + qtyLabel(l.basis) + ' × ' + money(l.rateMinor))) : '';\n        return T('tr', '', T('td', '', esc(l.label) + (l.correction ? ' ' + T('span', 'class=\"py-badge\"', 'แก้ไข') : '') + q) + T('td', 'class=\"n\"', sign + money(l.amountMinor)));\n      }).join('') : T('tr', '', T('td', 'class=\"py-note\" colspan=\"2\"', '-'));\n    };\n    var p = s.person;\n    return T('div', 'class=\"py-slip\"',\n      (s.preview ? T('div', 'class=\"alert alert-info py-2 small\"', 'ตัวอย่างก่อนเผยแพร่ พนักงานยังไม่เห็นสลิปนี้') : '') +\n      T('div', 'class=\"d-flex justify-content-between flex-wrap gap-2 mb-2\"',\n        T('div', '', T('div', 'class=\"fw-bold\"', esc(p.stgeName) + (p.fullName ? ' (' + esc(p.fullName) + ')' : '')) + T('div', 'class=\"py-note\"', esc([p.employeeId, p.team, p.role].filter(Boolean).join(' · ')))) +\n        T('div', 'class=\"text-end\"', T('div', 'class=\"fw-bold\"', 'งวด ' + esc(s.month)) + T('div', 'class=\"py-note\"', p.bankName || p.bankMasked ? esc((p.bankName || '') + ' ' + (p.bankMasked || '')) : 'ยังไม่มีข้อมูลบัญชี'))) +\n      T('h6', 'class=\"mt-3\"', 'รายได้') + T('table', '', T('tbody', '', rows(s.earnings, '') + T('tr', '', T('td', 'class=\"fw-bold\"', 'รวมรายได้') + T('td', 'class=\"n fw-bold\"', money(s.earnMinor))))) +\n      T('h6', 'class=\"mt-3\"', 'รายการหัก') + T('table', '', T('tbody', '', rows(s.deductions, '-') + T('tr', '', T('td', 'class=\"fw-bold\"', 'รวมรายการหัก') + T('td', 'class=\"n fw-bold\"', (s.deductMinor ? '-' : '') + money(s.deductMinor))))) +\n      T('div', 'class=\"py-net\"', T('span', '', 'รับสุทธิ') + T('span', '', money(s.netMinor) + ' ' + esc(s.currency || st.boot.currency))) +\n      T('div', 'class=\"py-note mt-2\"', 'เอกสารนี้แสดงยอดที่บริษัทอนุมัติ ระบบไม่ได้โอนเงิน หากข้อมูลไม่ถูกต้องให้ยื่นคำขอหรือติดต่อฝ่าย HR'));\n  }\n\n  function showSlip(s) {\n    modal('สลิปเงินเดือน · ' + s.month, slipHtml(s), closeBtn('me-auto') + T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"acePyPrint\"', T('i', 'class=\"fa-solid fa-print\"', '') + ' พิมพ์ / บันทึก PDF'));\n    el('acePyPrint').addEventListener('click', function() { printSlip(s); });\n  }\n\n  function printSlip(s) {\n    var w = window.open('', '_blank');\n    if (!w) { toast('เปิดหน้าพิมพ์ไม่ได้', 'กรุณาอนุญาตป๊อปอัปสำหรับเว็บไซต์นี้', 'warning'); return; }\n    var css = 'body{font-family:\"IBM Plex Sans Thai\",Tahoma,sans-serif;color:#1b1b1a;max-width:720px;margin:24px auto;padding:0 16px;font-size:14px}' +\n      'h1{font-size:18px;letter-spacing:.08em;margin:0 0 4px}table{width:100%;border-collapse:collapse}td{padding:6px 4px;border-bottom:1px solid #eee}' +\n      'td.n{text-align:right;white-space:nowrap}.py-note{color:#77748a;font-size:12px}.py-net{display:flex;justify-content:space-between;font-size:18px;font-weight:700;border-top:2px solid #1b1b1a;margin-top:10px;padding-top:8px}' +\n      '.d-flex{display:flex;justify-content:space-between;gap:8px}.text-end{text-align:right}.fw-bold{font-weight:700}.alert{background:#e3ebfb;padding:6px 10px;border-radius:6px}.py-badge{font-size:11px;background:#eee;padding:1px 6px;border-radius:8px}' +\n      '.sign{display:flex;justify-content:space-between;margin-top:48px}.sign div{width:40%;border-top:1px solid #999;text-align:center;padding-top:6px;font-size:12px;color:#555}';\n    var html = '\\x3C!DOCTYPE html>' + T('html', 'lang=\"th\"', T('head', '', '\\x3Cmeta charset=\"utf-8\">' + T('title', '', 'Payslip ' + esc(s.month) + ' ' + esc(s.person.stgeName)) + T('style', '', css)) +\n      T('body', '', T('h1', '', 'ACE CONTENT · PAYSLIP') + T('div', 'class=\"py-note\"', 'พิมพ์เมื่อ ' + esc(new Date().toLocaleString('th-TH'))) + '\\x3Chr>' + slipHtml(s) +\n        T('div', 'class=\"sign\"', T('div', '', 'ผู้รับเงิน') + T('div', '', 'ผู้อนุมัติ'))));\n    w.document.open();\n    w.document.write(html);\n    w.document.close();\n    if (typeof window.aceAddReportWatermark === 'function') window.aceAddReportWatermark(w.document);\n    w.focus();\n    window.setTimeout(function() { try { w.print(); } catch (e) {} }, 400);\n  }\n\n  function openStaffSlip(personKey) {\n    rpc('acePayGetSlip', [st.view.period.periodId, personKey], showSlip);\n  }\n\n  function loadMySlips() {\n    el('acePyMySlips').innerHTML = empty('กำลังโหลด…');\n    rpc('acePayMySlips', [], function(d) {\n      st.slips = d.slips || [];\n      el('acePyMySlips').innerHTML = st.slips.length ? st.slips.map(function(s) {\n        return T('div', 'class=\"py-item\" tabindex=\"0\" data-py-myslip=\"' + esc(s.periodId) + '\"',\n          T('div', 'class=\"py-ico\"', T('i', 'class=\"fa-solid fa-file-invoice-dollar\"', '')) +\n          T('div', 'class=\"py-main\"', T('div', 'class=\"py-title\"', 'งวด ' + esc(s.month) + (s.viewed ? '' : ' ' + T('span', 'class=\"py-badge s-PREPARED\"', 'ใหม่')) + (s.corrected ? ' ' + T('span', 'class=\"py-badge s-LOCKED\"', 'มีรายการแก้ไข') : '')) +\n            T('div', 'class=\"py-meta\"', 'เผยแพร่ ' + esc(s.publishedAt))) +\n          T('div', 'class=\"py-amt\"', money(s.netMinor) + T('div', 'class=\"py-meta\"', 'รับสุทธิ')));\n      }).join('') : empty('ยังไม่มีสลิปเงินเดือนที่เผยแพร่');\n    });\n  }\n\n  /* ---------- Rules ---------- */\n  function loadRules() {\n    el('acePyRules').innerHTML = empty('กำลังโหลด…');\n    rpc('acePayListRules', [], function(d) {\n      st.rules = d.rules || [];\n      var label = { DRAFT: 'ร่าง (ยังไม่ใช้)', ACTIVE: 'ใช้งาน', INACTIVE: 'ปิดใช้' };\n      el('acePyRules').innerHTML = st.rules.length ? st.rules.map(function(r) {\n        var amount = r.basis === 'KPI_TIER' ? 'ขั้นบันได ' + (r.tiers || []).length + ' ขั้น · หน่วย ' + esc(r.unit) : r.basis === 'PROFILE_PAY' ? 'อัตราจากแฟ้มพนักงาน' : r.basis === 'APPROVED_EXPENSE' ? 'ตามยอดที่อนุมัติ' : money(r.rateMinor) + (qtyLabel(r.basis) ? ' / ' + esc(qtyLabel(r.basis)) : '');\n        var a = r.appliesTo || {};\n        var who = [(a.roles || []).join(', '), (a.teams || []).join(', '), (a.people || []).length ? (a.people || []).length + ' คน' : ''].filter(Boolean).join(' · ') || 'ทุกคน';\n        return T('div', 'class=\"py-item\" tabindex=\"0\" data-py-rule=\"' + esc(r.ruleId) + '\"',\n          T('div', 'class=\"py-ico\"', T('i', 'class=\"fa-solid ' + (r.kind === 'DEDUCTION' ? 'fa-minus' : 'fa-plus') + '\"', '')) +\n          T('div', 'class=\"py-main\"', T('div', 'class=\"py-title\"', esc(r.name) + ' ' + sbadge(r.status, label[r.status])) +\n            T('div', 'class=\"py-meta\"', esc(st.boot.kinds[r.kind] || r.kind) + ' · ' + esc(basisLabel(r.basis)) + ' · ' + esc(who) + ' · ตั้งแต่ ' + esc(r.effectiveFrom) + (r.effectiveTo ? ' ถึง ' + esc(r.effectiveTo) : '') +\n              (r.confirmedBy ? ' · ยืนยันโดย ' + esc(r.confirmedBy) : ''))) +\n          T('div', 'class=\"py-amt\"', amount));\n      }).join('') : empty('ยังไม่มีกฎ เพิ่มกฎตามอัตราจริงขององค์กร (ระบบไม่เดาอัตราให้)');\n    });\n  }\n\n  function checks(name, items, picked) {\n    return T('div', 'class=\"py-checks\"', items.length ? items.map(function(it) {\n      var v = typeof it === 'string' ? it : it.value, l = typeof it === 'string' ? it : it.label;\n      return T('label', 'class=\"d-inline-flex align-items-center gap-1\"', '\\x3Cinput type=\"checkbox\" name=\"' + name + '\" value=\"' + esc(v) + '\"' + (picked.indexOf(v) >= 0 ? ' checked' : '') + '> ' + esc(l));\n    }).join('') : T('span', 'class=\"py-note\"', '-'));\n  }\n  function picked(name) { return [].slice.call(document.querySelectorAll('#acePyModal input[name=\"' + name + '\"]:checked')).map(function(n) { return n.value; }); }\n\n  function ruleForm(rule) {\n    var r = rule || { kind: 'EARNING', basis: 'FIXED', appliesTo: {}, tiers: [], effectiveFrom: today(), status: 'DRAFT' };\n    var a = r.appliesTo || {};\n    var readOnly = !!rule && rule.status !== 'DRAFT';\n    var editable = can('pay.rules') && !readOnly;\n    var peopleItems = (st.boot.people || []).map(function(p) { return { value: p.personKey, label: p.stgeName + ' · ' + p.team }; }).sort(function(x, y) { return x.label.localeCompare(y.label); });\n    var body = (readOnly ? T('div', 'class=\"alert alert-secondary py-2 small\"', 'กฎนี้' + (r.status === 'ACTIVE' ? 'ใช้งานอยู่' : 'ปิดใช้แล้ว') + ' แก้ไขไม่ได้ หากต้องการเปลี่ยนอัตรา ให้ปิดใช้แล้วสร้างกฎใหม่ (งวดที่เตรียมไว้แล้วยังใช้ตัวเลขเดิม)') : '') +\n      T('div', 'class=\"py-form\"',\n        T('div', 'class=\"py-wide\"', T('label', 'for=\"acePyRName\"', 'ชื่อกฎ') + T('input', 'class=\"form-control form-control-sm\" id=\"acePyRName\" maxlength=\"80\" value=\"' + esc(r.name || '') + '\"', '')) +\n        T('div', '', T('label', 'for=\"acePyRKind\"', 'ประเภท') + T('select', 'class=\"form-select form-select-sm\" id=\"acePyRKind\"', Object.keys(st.boot.kinds).map(function(k) { return T('option', 'value=\"' + k + '\"' + (r.kind === k ? ' selected' : ''), esc(st.boot.kinds[k])); }).join(''))) +\n        T('div', '', T('label', 'for=\"acePyRBasis\"', 'วิธีคิด') + T('select', 'class=\"form-select form-select-sm\" id=\"acePyRBasis\"', st.boot.bases.map(function(b) { return T('option', 'value=\"' + b.code + '\"' + (r.basis === b.code ? ' selected' : ''), esc(b.label)); }).join(''))) +\n        T('div', 'id=\"acePyRRateWrap\"', T('label', 'for=\"acePyRRate\" id=\"acePyRRateLabel\"', 'อัตรา') + T('input', 'type=\"number\" min=\"0\" step=\"0.01\" class=\"form-control form-control-sm\" id=\"acePyRRate\" value=\"' + (r.rateMinor ? r.rateMinor / 100 : '') + '\"', '')) +\n        T('div', 'id=\"acePyRUnitWrap\"', T('label', 'for=\"acePyRUnit\"', 'หน่วย KPI') + T('input', 'class=\"form-control form-control-sm\" id=\"acePyRUnit\" list=\"acePyRUnits\" maxlength=\"30\" value=\"' + esc(r.unit || '') + '\"', '') +\n          T('datalist', 'id=\"acePyRUnits\"', (st.boot.kpiUnits || []).map(function(u) { return T('option', 'value=\"' + esc(u) + '\"', ''); }).join(''))) +\n        T('div', 'class=\"py-wide\" id=\"acePyRTiersWrap\"', T('label', '', 'ขั้นบันได (ยอด KPI ของเดือนตั้งแต่ → ได้เงิน) ใช้ขั้นสูงสุดที่ถึง') + T('div', 'id=\"acePyRTiers\"', '') +\n          T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"acePyRAddTier\"', '+ เพิ่มขั้น')) +\n        T('div', 'class=\"py-wide\"', T('label', '', 'ใช้กับบทบาท (ไม่เลือก = ทุกบทบาท)') + checks('acePyRRole', st.boot.roles || [], a.roles || [])) +\n        T('div', 'class=\"py-wide\"', T('label', '', 'ใช้กับทีม (ไม่เลือก = ทุกทีม)') + checks('acePyRTeam', (st.boot.teams || []).slice().sort(), a.teams || [])) +\n        T('div', 'class=\"py-wide\"', T('label', '', 'เฉพาะบุคคล (ไม่เลือก = ทุกคนที่ตรงเงื่อนไขด้านบน)') + checks('acePyRPerson', peopleItems, a.people || [])) +\n        T('div', '', T('label', 'for=\"acePyRFrom\"', 'เริ่มใช้') + T('input', 'type=\"date\" class=\"form-control form-control-sm\" id=\"acePyRFrom\" value=\"' + esc(r.effectiveFrom || '') + '\"', '')) +\n        T('div', '', T('label', 'for=\"acePyRTo\"', 'สิ้นสุด (ไม่บังคับ)') + T('input', 'type=\"date\" class=\"form-control form-control-sm\" id=\"acePyRTo\" value=\"' + esc(r.effectiveTo || '') + '\"', '')) +\n        T('div', 'class=\"py-wide\"', T('label', 'for=\"acePyRNote\"', 'ที่มาของอัตรา / หมายเหตุ') + T('textarea', 'class=\"form-control form-control-sm\" id=\"acePyRNote\" rows=\"2\" maxlength=\"300\"', esc(r.note || ''))));\n    var foot = closeBtn('me-auto');\n    if (rule && can('pay.rules') && rule.status === 'DRAFT') foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" data-py-rstatus=\"INACTIVE\"', 'ทิ้งร่าง') + T('button', 'type=\"button\" class=\"btn btn-sm btn-success\" data-py-rstatus=\"ACTIVE\"', 'ยืนยันใช้กฎนี้');\n    if (rule && can('pay.rules') && rule.status === 'ACTIVE') foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" data-py-rstatus=\"INACTIVE\"', 'ปิดใช้กฎนี้') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"acePyRCopy\"', 'คัดลอกเป็นร่างใหม่');\n    if (editable) foot += T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"acePyRSave\"', 'บันทึกร่าง');\n    modal(rule ? 'กฎ: ' + rule.name : 'กฎใหม่', body, foot);\n    var tiers = (r.tiers || []).map(function(t) { return { min: t.min, amount: t.amountMinor / 100 }; });\n    if (!tiers.length) tiers = [{ min: '', amount: '' }];\n    var drawTiers = function() {\n      el('acePyRTiers').innerHTML = tiers.map(function(t, i) {\n        return T('div', 'class=\"py-tier\"', T('input', 'type=\"number\" min=\"0\" class=\"form-control form-control-sm\" placeholder=\"ยอดตั้งแต่\" data-py-tmin=\"' + i + '\" value=\"' + esc(t.min) + '\"', '') +\n          T('input', 'type=\"number\" min=\"0\" step=\"0.01\" class=\"form-control form-control-sm\" placeholder=\"ได้เงิน\" data-py-tamt=\"' + i + '\" value=\"' + esc(t.amount) + '\"', '') +\n          T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-py-tdel=\"' + i + '\" aria-label=\"ลบขั้น\"', '×'));\n      }).join('');\n    };\n    var syncBasis = function() {\n      var b = val('acePyRBasis');\n      el('acePyRRateWrap').classList.toggle('d-none', b === 'KPI_TIER' || b === 'PROFILE_PAY' || b === 'APPROVED_EXPENSE');\n      el('acePyRUnitWrap').classList.toggle('d-none', b !== 'KPI_TIER');\n      el('acePyRTiersWrap').classList.toggle('d-none', b !== 'KPI_TIER');\n      el('acePyRRateLabel').textContent = 'อัตรา (' + st.boot.currency + (qtyLabel(b) && b !== 'FIXED' ? ' ต่อ ' + qtyLabel(b) : '') + ')';\n    };\n    drawTiers(); syncBasis();\n    el('acePyRBasis').addEventListener('change', syncBasis);\n    el('acePyRTiers').addEventListener('input', function(e) {\n      var i = e.target.getAttribute('data-py-tmin'), j = e.target.getAttribute('data-py-tamt');\n      if (i !== null) tiers[Number(i)].min = e.target.value;\n      if (j !== null) tiers[Number(j)].amount = e.target.value;\n    });\n    el('acePyRTiers').addEventListener('click', function(e) { var d = e.target.getAttribute('data-py-tdel'); if (d !== null) { tiers.splice(Number(d), 1); if (!tiers.length) tiers.push({ min: '', amount: '' }); drawTiers(); } });\n    el('acePyRAddTier').addEventListener('click', function() { tiers.push({ min: '', amount: '' }); drawTiers(); });\n    if (!editable) el('acePyModalBody').querySelectorAll('input, select, textarea, #acePyRAddTier, [data-py-tdel]').forEach(function(n) { n.disabled = true; });\n    var save = el('acePyRSave');\n    if (save) save.addEventListener('click', function() {\n      var input = { ruleId: rule ? rule.ruleId : '', name: val('acePyRName'), kind: val('acePyRKind'), basis: val('acePyRBasis'), rate: val('acePyRRate'), unit: val('acePyRUnit'),\n        tiers: tiers.filter(function(t) { return String(t.min) !== '' || String(t.amount) !== ''; }), roles: picked('acePyRRole'), teams: picked('acePyRTeam'), people: picked('acePyRPerson'),\n        effectiveFrom: val('acePyRFrom'), effectiveTo: val('acePyRTo'), note: val('acePyRNote') };\n      busy(save, true);\n      rpc('acePaySaveRule', [input], function() { closeModal(); loadRules(); toast('บันทึกแล้ว', 'บันทึกเป็นร่าง กด \"ยืนยันใช้กฎนี้\" เมื่อแน่ใจว่าเป็นอัตราจริงขององค์กร', 'success'); }, function(e) { busy(save, false); toast('บันทึกไม่สำเร็จ', e.message, 'error'); });\n    });\n    var copy = el('acePyRCopy');\n    if (copy) copy.addEventListener('click', function() {\n      var c = JSON.parse(JSON.stringify(rule)); c.ruleId = ''; c.status = 'DRAFT'; c.name = rule.name + ' (ใหม่)'; c.effectiveFrom = today(); c.effectiveTo = ''; c.confirmedBy = '';\n      closeModal(); window.setTimeout(function() { ruleForm(null); fillRule(c); }, 350);\n    });\n    el('acePyModalFoot').querySelectorAll('[data-py-rstatus]').forEach(function(b) {\n      b.addEventListener('click', function() {\n        var to = b.getAttribute('data-py-rstatus');\n        var text = to === 'ACTIVE' ? 'ยืนยันว่าอัตราในกฎนี้เป็นกฎจริงขององค์กร กฎจะใช้ในการเตรียมยอดครั้งถัดไป และแก้ไขไม่ได้อีก' : 'กฎจะไม่ถูกใช้ในการเตรียมยอดครั้งถัดไป งวดที่เตรียมไว้แล้วไม่เปลี่ยน';\n        closeModal();\n        window.setTimeout(function() {\n          ask(to === 'ACTIVE' ? 'ยืนยันใช้กฎ' : 'ปิดใช้กฎ', text, false, to === 'ACTIVE' ? 'ยืนยันใช้' : 'ปิดใช้', function(reason, btn) {\n            busy(btn, true);\n            rpc('acePaySetRuleStatus', [rule.ruleId, to], function() { closeModal(); loadRules(); }, function(e) { busy(btn, false); toast('ทำรายการไม่สำเร็จ', e.message, 'error'); });\n          });\n        }, 350);\n      });\n    });\n  }\n\n  /* Fills a fresh rule form with a copied rule (the new draft keeps the old settings). */\n  function fillRule(c) {\n    el('acePyRName').value = c.name; el('acePyRKind').value = c.kind; el('acePyRBasis').value = c.basis;\n    el('acePyRBasis').dispatchEvent(new Event('change'));\n    el('acePyRRate').value = c.rateMinor ? c.rateMinor / 100 : ''; el('acePyRUnit').value = c.unit || ''; el('acePyRNote').value = c.note || '';\n    var a = c.appliesTo || {};\n    [['acePyRRole', a.roles || []], ['acePyRTeam', a.teams || []], ['acePyRPerson', a.people || []]].forEach(function(g) {\n      document.querySelectorAll('#acePyModal input[name=\"' + g[0] + '\"]').forEach(function(n) { n.checked = g[1].indexOf(n.value) >= 0; });\n    });\n    if (c.basis === 'KPI_TIER' && (c.tiers || []).length) {\n      while (document.querySelectorAll('#acePyRTiers .py-tier').length < c.tiers.length) el('acePyRAddTier').click();\n      c.tiers.forEach(function(t, i) {\n        var mi = document.querySelector('[data-py-tmin=\"' + i + '\"]'), am = document.querySelector('[data-py-tamt=\"' + i + '\"]');\n        mi.value = t.min; am.value = t.amountMinor / 100;\n        mi.dispatchEvent(new Event('input', { bubbles: true })); am.dispatchEvent(new Event('input', { bubbles: true }));\n      });\n    }\n  }\n\n  /* ---------- Settings ---------- */\n  function renderSettings() {\n    var b = st.boot, s = b.settings || {};\n    var staff = s.staff || {};\n    el('acePyStaff').innerHTML = (b.admins || []).length ? T('div', 'class=\"table-responsive no-mobile-cards\"', T('table', 'class=\"py-table\"',\n      T('thead', '', T('tr', '', T('th', '', 'ผู้ดูแล') + Object.keys(STAFF_ROLES).map(function(k) { return T('th', 'class=\"text-center\"', esc(STAFF_ROLES[k])); }).join(''))) +\n      T('tbody', '', b.admins.map(function(a) {\n        var mine = staff[a.username] || [];\n        return T('tr', '', T('td', '', esc(a.name) + T('div', 'class=\"py-note\"', esc(a.username))) + Object.keys(STAFF_ROLES).map(function(k) {\n          return T('td', 'class=\"text-center\"', '\\x3Cinput type=\"checkbox\" data-py-staff=\"' + esc(a.username) + '\" value=\"' + k + '\"' + (mine.indexOf(k) >= 0 ? ' checked' : '') + ' aria-label=\"' + esc(a.name + ' ' + STAFF_ROLES[k]) + '\">');\n        }).join(''));\n      }).join('')))) : empty('ยังไม่มีผู้ดูแล (Admin) ในระบบ');\n    el('acePyDistinct').checked = s.distinctReviewers !== false;\n    el('acePyCurrency').value = s.currency || 'THB';\n    var f = b.flag;\n    el('acePyFlagNow').textContent = 'ตอนนี้: ' + (f === true ? 'เปิดให้ทุกคน' : Array.isArray(f) && f.length ? 'ทดลองเฉพาะ ' + f.join(', ') : 'ปิด');\n    el('acePyFlagMode').value = f === true ? 'all' : Array.isArray(f) && f.length ? 'pilot' : 'off';\n    el('acePyFlagNames').value = Array.isArray(f) ? f.join(', ') : '';\n  }\n\n  function saveSettings(btn) {\n    var staff = {};\n    document.querySelectorAll('#acePyStaff input[data-py-staff]:checked').forEach(function(n) { var u = n.getAttribute('data-py-staff'); (staff[u] = staff[u] || []).push(n.value); });\n    busy(btn, true);\n    rpc('acePaySaveSettings', [{ staff: staff, distinctReviewers: el('acePyDistinct').checked, currency: val('acePyCurrency').toUpperCase() }], function(d) {\n      busy(btn, false); st.boot.settings = d.settings; renderSettings(); toast('บันทึกแล้ว', 'ผู้ดูแลที่ได้รับบทบาทจะเห็นเมนูเงินเดือนหลังโหลดหน้าใหม่', 'success');\n    }, function(e) { busy(btn, false); toast('บันทึกไม่สำเร็จ', e.message, 'error'); });\n  }\n\n  function saveFlag(btn) {\n    var mode = val('acePyFlagMode');\n    var value = mode === 'all' ? true : mode === 'pilot' ? val('acePyFlagNames').split(',').map(function(x) { return x.trim(); }).filter(Boolean) : false;\n    if (mode === 'pilot' && !value.length) { toast('ข้อมูลไม่ครบ', 'กรุณาใส่รายชื่อผู้ทดลอง', 'warning'); return; }\n    busy(btn, true);\n    rpc('acePaySetFlag', [value], function(d) { busy(btn, false); st.boot.flag = d.flag; renderSettings(); toast('บันทึกแล้ว', 'มีผลหลังผู้ใช้โหลดหน้าใหม่', 'success'); }, function(e) { busy(btn, false); toast('บันทึกไม่สำเร็จ', e.message, 'error'); });\n  }\n\n  /* ---------- Events ---------- */\n  function bind() {\n    var root = el('view-ace-pay');\n    if (!root) return;\n    root.addEventListener('click', function(e) {\n      var t = e.target;\n      var tab = t.closest('[data-py-tab]'); if (tab) { setTab(tab.getAttribute('data-py-tab')); return; }\n      if (t.closest('#acePyCreate')) { createPeriod(t.closest('#acePyCreate')); return; }\n      if (t.closest('#acePyBack')) { showPeriodList(); loadPeriods(); return; }\n      if (t.closest('#acePyAddLine')) { addLineForm(); return; }\n      if (t.closest('#acePyExport')) { exportExcel(); return; }\n      if (t.closest('#acePyNewRule')) { ruleForm(null); return; }\n      if (t.closest('#acePySaveSettings')) { saveSettings(t.closest('#acePySaveSettings')); return; }\n      if (t.closest('#acePySaveFlag')) { saveFlag(t.closest('#acePySaveFlag')); return; }\n      var act = t.closest('[data-py-act]'); if (act) { doAction(act.getAttribute('data-py-act')); return; }\n      var slip = t.closest('[data-py-slip]'); if (slip) { e.stopPropagation(); openStaffSlip(slip.getAttribute('data-py-slip')); return; }\n      var vd = t.closest('[data-py-void]'); if (vd) { voidLine(vd.getAttribute('data-py-void')); return; }\n      var person = t.closest('[data-py-person]');\n      if (person) { var k = person.getAttribute('data-py-person'); st.open[k] = !st.open[k]; el('acePyPeopleBody').innerHTML = peopleRows(); return; }\n      var per = t.closest('[data-py-period]'); if (per) { loadPeriod(per.getAttribute('data-py-period')); return; }\n      var rule = t.closest('[data-py-rule]'); if (rule) { var r = st.rules.filter(function(x) { return x.ruleId === rule.getAttribute('data-py-rule'); })[0]; if (r) ruleForm(r); return; }\n      var my = t.closest('[data-py-myslip]'); if (my) { rpc('acePayGetMySlip', [my.getAttribute('data-py-myslip')], function(s) { showSlip(s); loadMySlips(); }); }\n    });\n    root.addEventListener('keydown', function(e) {\n      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('py-item')) { e.preventDefault(); e.target.click(); }\n    });\n    root.addEventListener('input', function(e) { if (e.target.id === 'acePyPeopleQ' && el('acePyPeopleBody')) el('acePyPeopleBody').innerHTML = peopleRows(); });\n  }\n\n  function boot() {\n    if (!currentUser || !currentUser.sessionToken) { removeUi(); return; }\n    rpc('acePayBootstrap', [], function(d) {\n      st.boot = d;\n      st.tab = '';\n      removeUi();\n      installNav();\n      setup();\n    }, function() { removeUi(); });\n  }\n\n  function start() {\n    bind();\n    var original = window.setupUserProfileUI;\n    if (typeof original === 'function') {\n      window.setupUserProfileUI = function() {\n        var out = original.apply(this, arguments);\n        try { window.setTimeout(boot, 900); } catch (e) {}\n        return out;\n      };\n    }\n    if (typeof currentUser !== 'undefined' && currentUser && currentUser.sessionToken) window.setTimeout(boot, 1300);\n  }\n\n  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();\n})();\n</script>\n";
}
/* ---- END EMBEDDED AcePayUI.html ---- */

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { acePayRuleLine_: acePayRuleLine_, acePayReconcile_: acePayReconcile_, acePayRuleApplies_: acePayRuleApplies_, acePayCanTransition_: acePayCanTransition_,
    acePayToMinor_: acePayToMinor_, acePayCleanTiers_: acePayCleanTiers_, acePayMaskAccount_: acePayMaskAccount_, acePayMonthEnd_: acePayMonthEnd_ };
}
