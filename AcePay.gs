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
    return HtmlService.createHtmlOutputFromFile('AcePayUI').getContent();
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

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { acePayRuleLine_: acePayRuleLine_, acePayReconcile_: acePayReconcile_, acePayRuleApplies_: acePayRuleApplies_, acePayCanTransition_: acePayCanTransition_,
    acePayToMinor_: acePayToMinor_, acePayCleanTiers_: acePayCleanTiers_, acePayMaskAccount_: acePayMaskAccount_, acePayMonthEnd_: acePayMonthEnd_ };
}
