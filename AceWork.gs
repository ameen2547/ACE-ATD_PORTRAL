/**
 * =====================================================================================
 * ACE OPERATIONS HUB V2.1 — Phase 3 module: Requests & Approval Engine, HR self-service,
 * Notification Center and Company Announcements
 * Backend Script: AceWork.gs (a separate file next to Code.gs, AceHub.gs and AceSchedule.gs)
 * =====================================================================================
 *
 * Rules this module follows (Master Prompt sections 1, 8, 9, 15, 16 and QA27/QA28):
 * - It never renames, rewrites or deletes an existing sheet, column, function or trigger.
 *   The existing leave, OT and time-correction requests keep working exactly as before;
 *   this module only shows how many of them wait (read-only, through getAdminTodo).
 * - It adds its own ACE_* sheets only (created by aceSetupWork, never removed).
 * - Everything is behind its own feature flag (ACE_HUB_FLAGS.hr). With the flag off the page
 *   adds nothing and every RPC answers FEATURE_DISABLED.
 * - Workflow: DRAFT → SUBMITTED → IN_REVIEW → APPROVED / REJECTED / RETURNED / CANCELLED.
 *   Multi-level steps (sequential), each step approved by a role or by named admins
 *   (any one, or all of them = parallel). Workflows are versioned with an effective date and
 *   every request keeps a snapshot of its steps, so later workflow edits never re-route it.
 * - Server-side checks on every decision: current step approver only (or an active delegate),
 *   no self-approval, no double approval, stale version rejected, invalid transition rejected.
 * - The requester's identity always comes from the signed-in session, never from the page (QA28).
 * - Warning letters are written and approved by people. The system never decides a penalty and
 *   has no pay-deduction field: the employee only acknowledges or appeals.
 * - Notifications never show amounts or personal details in their preview text.
 *
 * Setup (owner, once, in the Apps Script editor): choose aceSetupWork and press Run.
 * Pilot: aceSetupWork(['admin']) turns it on for the listed usernames / stage names only.
 * Rollback: run aceDisableWork (the page returns to the previous layout; data stays).
 */

var ACE_WORK_VERSION = '1.0.0';
var ACE_WORK_SETTINGS_KEY = 'ACE_WORK_SETTINGS';
var ACE_WORK_SHEETS = {
  WORKFLOWS: 'ACE_WORKFLOWS',
  REQUESTS: 'ACE_REQUESTS',
  ACTIONS: 'ACE_REQUEST_ACTIONS',
  DELEGATIONS: 'ACE_DELEGATIONS',
  NOTIFICATIONS: 'ACE_NOTIFICATIONS',
  ANNOUNCEMENTS: 'ACE_ANNOUNCEMENTS',
  ACKS: 'ACE_ANNOUNCEMENT_ACKS'
};
var ACE_WORK_HEADERS = {
  ACE_WORKFLOWS: ['WorkflowID', 'RequestType', 'Version', 'EffectiveFrom', 'Steps', 'Status', 'CreatedAt', 'CreatedBy', 'Note'],
  ACE_REQUESTS: ['RequestID', 'Type', 'Status', 'RequesterType', 'RequesterKey', 'RequesterName', 'Team', 'SubjectKey', 'SubjectName',
    'Title', 'Payload', 'WorkflowID', 'WorkflowVersion', 'Steps', 'CurrentStep', 'StepApprovals', 'Version', 'IdempotencyKey',
    'AckStatus', 'LinkedRequestID', 'CreatedAt', 'SubmittedAt', 'UpdatedAt', 'ClosedAt'],
  ACE_REQUEST_ACTIONS: ['ActionID', 'RequestID', 'At', 'ActorType', 'ActorKey', 'ActorName', 'OnBehalfOf', 'Action', 'FromStatus', 'ToStatus',
    'Step', 'Reason', 'CorrelationID'],
  ACE_DELEGATIONS: ['DelegationID', 'FromUser', 'ToUser', 'StartDate', 'EndDate', 'Status', 'Reason', 'CreatedAt', 'CreatedBy'],
  ACE_NOTIFICATIONS: ['NotificationID', 'RecipientType', 'RecipientKey', 'EventType', 'Title', 'Body', 'TargetRef', 'Status', 'CreatedAt',
    'ReadAt', 'IdempotencyKey'],
  ACE_ANNOUNCEMENTS: ['AnnouncementID', 'Title', 'Body', 'Audience', 'RequireAck', 'Status', 'PublishedAt', 'PublishedBy', 'ExpiresAt', 'UpdatedAt'],
  ACE_ANNOUNCEMENT_ACKS: ['AckID', 'AnnouncementID', 'UserKey', 'UserName', 'At']
};

// Permission keys. Deny by default: a key that is not listed is refused.
var ACE_WORK_PERMISSIONS = {
  'Super Admin': ['req.self', 'req.view', 'req.decide', 'req.warning', 'req.workflow', 'req.delegate', 'req.delegate.any', 'notif.self', 'notif.announce', 'work.settings', 'hub.flags'],
  'Admin': ['req.self', 'req.view', 'req.decide', 'req.warning', 'req.delegate', 'notif.self', 'notif.announce'],
  'Employee': ['req.self', 'notif.self']
};

var ACE_WORK_DEFAULT_SETTINGS = {
  distinctApprovers: true,   // one person may approve only one step of the same request
  emailOnSubmit: false,      // also e-mail the existing alert recipients when a new request arrives
  employeeCanSeeCoworkers: true // employees may pick a coworker for a queue / workday swap
};

// Request types. who: EMPLOYEE (staff self-service), ANY (staff and admins), ADMIN (admins only),
// SYSTEM (made by the system, e.g. an appeal from a warning letter).
var ACE_WORK_TYPES = {
  QUEUE_SWAP: { label: 'ขอสลับคิว', who: 'EMPLOYEE', icon: 'fa-right-left' },
  QUEUE_ABSENCE: { label: 'แจ้งขาดคิว / ขอไม่เข้าคิว', who: 'EMPLOYEE', icon: 'fa-user-xmark' },
  WORKDAY_SWAP: { label: 'ขอสลับวันทำงาน', who: 'EMPLOYEE', icon: 'fa-calendar-week' },
  EXPENSE: { label: 'ขอเบิกค่าใช้จ่าย', who: 'ANY', icon: 'fa-receipt' },
  GENERAL: { label: 'คำขอทั่วไป', who: 'ANY', icon: 'fa-envelope-open-text' },
  WARNING_LETTER: { label: 'หนังสือเตือน', who: 'ADMIN', icon: 'fa-triangle-exclamation' },
  APPEAL: { label: 'อุทธรณ์หนังสือเตือน', who: 'SYSTEM', icon: 'fa-scale-balanced' }
};
var ACE_WORK_EXPENSE_CATEGORIES = ['อุปกรณ์ไลฟ์', 'เดินทาง', 'ชุด / ยูนิฟอร์ม', 'อาหาร / รับรอง', 'ของรางวัล / กิจกรรม', 'อื่น ๆ'];
var ACE_WORK_WARNING_LEVELS = { VERBAL: 'ตักเตือนด้วยวาจา (บันทึก)', WRITTEN_1: 'หนังสือเตือนครั้งที่ 1', WRITTEN_2: 'หนังสือเตือนครั้งที่ 2', FINAL: 'หนังสือเตือนครั้งสุดท้าย' };
var ACE_WORK_STATUS_LABELS = { DRAFT: 'ร่าง', SUBMITTED: 'ส่งแล้ว', IN_REVIEW: 'กำลังพิจารณา', APPROVED: 'อนุมัติ', REJECTED: 'ไม่อนุมัติ', RETURNED: 'ส่งกลับให้แก้ไข', CANCELLED: 'ยกเลิก' };

// Default workflows, used until a Super Admin saves a version on the Workflow tab.
// ROLE 'Admin' means any Admin or Super Admin; ROLE 'Super Admin' means Super Admins only.
var ACE_WORK_DEFAULT_FLOWS = {
  QUEUE_SWAP: [{ name: 'ผู้ดูแลตรวจและอนุมัติ', approverType: 'ROLE', approvers: ['Admin'], mode: 'ANY' }],
  QUEUE_ABSENCE: [{ name: 'ผู้ดูแลตรวจและอนุมัติ', approverType: 'ROLE', approvers: ['Admin'], mode: 'ANY' }],
  WORKDAY_SWAP: [{ name: 'ผู้ดูแลตรวจและอนุมัติ', approverType: 'ROLE', approvers: ['Admin'], mode: 'ANY' }],
  EXPENSE: [{ name: 'ผู้ดูแลตรวจเอกสาร', approverType: 'ROLE', approvers: ['Admin'], mode: 'ANY' },
    { name: 'Super Admin อนุมัติเบิก', approverType: 'ROLE', approvers: ['Super Admin'], mode: 'ANY' }],
  GENERAL: [{ name: 'ผู้ดูแลพิจารณา', approverType: 'ROLE', approvers: ['Admin'], mode: 'ANY' }],
  WARNING_LETTER: [{ name: 'Super Admin ทบทวนและอนุมัติ', approverType: 'ROLE', approvers: ['Super Admin'], mode: 'ANY' }],
  APPEAL: [{ name: 'Super Admin พิจารณาอุทธรณ์', approverType: 'ROLE', approvers: ['Super Admin'], mode: 'ANY' }]
};

/* ============================ PURE ENGINE ==================================
 * Nothing until "END PURE" touches Apps Script services, so the rules are unit tested in
 * Node (tests/ace-work.test.js).
 * ======================================================================== */

var ACE_WORK_TRANSITIONS = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['IN_REVIEW', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED'],
  IN_REVIEW: ['IN_REVIEW', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED'],
  RETURNED: ['SUBMITTED', 'CANCELLED'],
  APPROVED: [],
  REJECTED: [],
  CANCELLED: []
};

function aceWorkCanTransition_(from, to) {
  return (ACE_WORK_TRANSITIONS[from] || []).indexOf(to) >= 0;
}

function aceWorkLower_(v) { return String(v == null ? '' : v).trim().toLowerCase(); }

function aceWorkValidDate_(d) { return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(d || '')); }

function aceWorkCleanText_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max || 500);
}

// Checks and cleans one workflow definition. Returns { steps } or { error }.
function aceWorkCleanSteps_(steps, adminUsernames) {
  if (!Array.isArray(steps) || !steps.length) return { error: 'ต้องมีขั้นอนุมัติอย่างน้อย 1 ขั้น' };
  if (steps.length > 5) return { error: 'ขั้นอนุมัติได้สูงสุด 5 ขั้น' };
  var known = (adminUsernames || []).map(aceWorkLower_);
  var out = [];
  for (var i = 0; i < steps.length; i++) {
    var s = steps[i] || {};
    var type = String(s.approverType || 'ROLE').toUpperCase();
    var mode = String(s.mode || 'ANY').toUpperCase() === 'ALL' ? 'ALL' : 'ANY';
    var name = aceWorkCleanText_(s.name, 80) || ('ขั้นที่ ' + (i + 1));
    var approvers;
    if (type === 'ROLE') {
      approvers = (Array.isArray(s.approvers) ? s.approvers : [s.approvers]).map(String).filter(function(r) { return r === 'Admin' || r === 'Super Admin'; });
      if (approvers.length !== 1) return { error: 'ขั้น "' + name + '": เลือกบทบาท Admin หรือ Super Admin' };
      mode = 'ANY';
    } else if (type === 'USER') {
      approvers = [];
      (Array.isArray(s.approvers) ? s.approvers : []).forEach(function(u) { var k = aceWorkLower_(u); if (k && approvers.indexOf(k) < 0) approvers.push(k); });
      if (!approvers.length) return { error: 'ขั้น "' + name + '": เลือกผู้อนุมัติอย่างน้อย 1 คน' };
      if (approvers.length > 10) return { error: 'ขั้น "' + name + '": ผู้อนุมัติได้สูงสุด 10 คน' };
      if (known.length) {
        var unknown = approvers.filter(function(u) { return known.indexOf(u) < 0; });
        if (unknown.length) return { error: 'ไม่พบบัญชีผู้ดูแล: ' + unknown.join(', ') };
      }
    } else {
      return { error: 'ชนิดผู้อนุมัติไม่ถูกต้อง' };
    }
    out.push({ name: name, approverType: type, approvers: approvers, mode: mode });
  }
  return { steps: out };
}

// The workflow in force for a type on a date: the newest ACTIVE version whose effective date
// has started; the built-in default (version 0) when none.
function aceWorkActiveFlow_(rows, type, today) {
  var best = null;
  (rows || []).forEach(function(r) {
    if (r.requestType !== type || r.status !== 'ACTIVE' || !r.effectiveFrom || r.effectiveFrom > today) return;
    if (!best || r.version > best.version) best = r;
  });
  if (best) return { workflowId: best.workflowId, version: best.version, steps: best.steps };
  return { workflowId: 'DEFAULT:' + type, version: 0, steps: JSON.parse(JSON.stringify(ACE_WORK_DEFAULT_FLOWS[type] || ACE_WORK_DEFAULT_FLOWS.GENERAL)) };
}

// True when an admin account (username + role) qualifies for a step by itself.
function aceWorkQualifies_(step, username, role) {
  if (!step) return false;
  if (step.approverType === 'ROLE') {
    var need = step.approvers[0];
    if (need === 'Super Admin') return role === 'Super Admin';
    return role === 'Admin' || role === 'Super Admin';
  }
  return step.approvers.indexOf(aceWorkLower_(username)) >= 0;
}

function aceWorkDelegationActive_(d, today) {
  return d.status === 'ACTIVE' && d.startDate <= today && d.endDate >= today;
}

// Who the actor may act as on this step: themself, or the admins who delegated to them today.
// Returns a list of { as: username, delegated: bool } (empty = not an approver).
function aceWorkActingAs_(step, actor, delegations, adminRoles, today) {
  var out = [];
  if (!actor || actor.type !== 'ADMIN') return out;
  if (aceWorkQualifies_(step, actor.username, actor.role)) out.push({ as: aceWorkLower_(actor.username), delegated: false });
  (delegations || []).forEach(function(d) {
    if (!aceWorkDelegationActive_(d, today) || aceWorkLower_(d.toUser) !== aceWorkLower_(actor.username)) return;
    var from = aceWorkLower_(d.fromUser);
    if (from === aceWorkLower_(actor.username)) return;
    if (aceWorkQualifies_(step, from, (adminRoles || {})[from] || '')) out.push({ as: from, delegated: true });
  });
  return out;
}

// True when every approver a step needs has approved it.
function aceWorkStepComplete_(step, approvals) {
  var list = approvals || [];
  if (step.mode === 'ALL' && step.approverType === 'USER') {
    return step.approvers.every(function(u) { return list.some(function(a) { return a.as === u; }); });
  }
  return list.length > 0;
}

// The single rule book for approve / reject / return. req = request object (parsed),
// actor = { type, key, username, role, name }. Returns { error: {code, message} } or
// { patch, action } where patch holds the new status/step/approvals/version.
function aceWorkDecide_(req, actor, decision, reason, version, ctx) {
  var c = ctx || {};
  var today = c.today || '';
  var dec = String(decision || '').toUpperCase();
  if (['APPROVE', 'REJECT', 'RETURN'].indexOf(dec) < 0) return { error: { code: 'BAD_INPUT', message: 'การตัดสินใจไม่ถูกต้อง' } };
  if (Number(version) !== Number(req.version)) return { error: { code: 'STALE_VERSION', message: 'คำขอนี้ถูกเปลี่ยนแปลงแล้ว กรุณาโหลดใหม่ก่อนตัดสินใจ' } };
  var to = dec === 'REJECT' ? 'REJECTED' : dec === 'RETURN' ? 'RETURNED' : 'IN_REVIEW';
  if (req.status !== 'SUBMITTED' && req.status !== 'IN_REVIEW') return { error: { code: 'INVALID_TRANSITION', message: 'คำขอสถานะ "' + (ACE_WORK_STATUS_LABELS[req.status] || req.status) + '" ตัดสินใจไม่ได้แล้ว' } };
  if (!actor || actor.type !== 'ADMIN') return { error: { code: 'FORBIDDEN', message: 'เฉพาะผู้อนุมัติเท่านั้น' } };
  if (aceWorkLower_(actor.key) === aceWorkLower_(req.requesterKey)) return { error: { code: 'SELF_APPROVAL', message: 'ไม่สามารถอนุมัติคำขอของตนเองได้' } };
  var step = req.steps[req.currentStep];
  if (!step) return { error: { code: 'INVALID_TRANSITION', message: 'ไม่พบขั้นอนุมัติปัจจุบัน' } };
  var acting = aceWorkActingAs_(step, actor, c.delegations, c.adminRoles, today);
  if (!acting.length) return { error: { code: 'NOT_APPROVER', message: 'บัญชีนี้ไม่ใช่ผู้อนุมัติของขั้น "' + step.name + '"' } };
  var approvals = JSON.parse(JSON.stringify(req.stepApprovals || {}));
  var here = approvals[req.currentStep] || [];
  var actorKey = aceWorkLower_(actor.username);
  // Pick the first identity that has not approved this step yet (self before delegations).
  var pick = null;
  for (var i = 0; i < acting.length; i++) {
    var already = here.some(function(a) { return a.as === acting[i].as || a.by === actorKey; });
    if (!already) { pick = acting[i]; break; }
  }
  if (!pick) return { error: { code: 'DUPLICATE_DECISION', message: 'คุณตัดสินใจขั้นนี้ไปแล้ว' } };
  if (dec === 'APPROVE' && c.distinctApprovers !== false) {
    var earlier = false;
    Object.keys(approvals).forEach(function(k) {
      if (Number(k) === req.currentStep) return;
      (approvals[k] || []).forEach(function(a) { if (a.by === actorKey || a.as === pick.as) earlier = true; });
    });
    if (earlier) return { error: { code: 'SAME_APPROVER', message: 'ผู้อนุมัติขั้นก่อนหน้าอนุมัติขั้นนี้ซ้ำไม่ได้ ให้ผู้อนุมัติคนอื่นดำเนินการ' } };
  }
  var why = aceWorkCleanText_(reason, 500);
  if ((dec === 'REJECT' || dec === 'RETURN') && !why) return { error: { code: 'BAD_INPUT', message: dec === 'REJECT' ? 'กรุณาระบุเหตุผลที่ไม่อนุมัติ' : 'กรุณาระบุสิ่งที่ต้องแก้ไข' } };
  var patch = { version: Number(req.version) + 1, currentStep: req.currentStep, stepApprovals: approvals, closed: false };
  if (dec === 'APPROVE') {
    here.push({ by: actorKey, as: pick.as, delegated: pick.delegated, at: c.now || '' });
    approvals[req.currentStep] = here;
    if (aceWorkStepComplete_(step, here)) {
      if (req.currentStep + 1 >= req.steps.length) { to = 'APPROVED'; patch.closed = true; }
      else { to = 'IN_REVIEW'; patch.currentStep = req.currentStep + 1; }
    } else {
      to = 'IN_REVIEW';
    }
  } else if (dec === 'REJECT') {
    patch.closed = true;
  } else {
    patch.currentStep = 0;
    patch.stepApprovals = {};
  }
  if (!aceWorkCanTransition_(req.status, to)) return { error: { code: 'INVALID_TRANSITION', message: 'เปลี่ยนสถานะไม่ได้' } };
  patch.status = to;
  return { patch: patch, action: { action: dec, from: req.status, to: to, step: req.currentStep, onBehalfOf: pick.delegated ? pick.as : '', reason: why } };
}

// Validates the payload of a request type. Returns { clean, title } or { error }.
// people: lookup function key → person (for coworker / subject checks).
function aceWorkValidatePayload_(type, payload, lookup, today) {
  var p = payload || {};
  var reason = aceWorkCleanText_(p.reason, 500);
  var near = function(d) { return d >= aceWorkAddDays_(today, -60) && d <= aceWorkAddDays_(today, 366); };
  if (type === 'QUEUE_SWAP') {
    if (!aceWorkValidDate_(p.date) || !near(p.date)) return { error: 'กรุณาเลือกวันที่ของคิวที่ต้องการสลับ' };
    if (p.withDate && (!aceWorkValidDate_(p.withDate) || !near(p.withDate))) return { error: 'วันที่ของคิวที่จะรับแทนไม่ถูกต้อง' };
    var mate = p.withKey ? lookup(p.withKey) : null;
    if (!mate) return { error: 'กรุณาเลือกคนที่จะสลับคิวด้วย' };
    if (!reason) return { error: 'กรุณาระบุเหตุผล' };
    return { clean: { date: p.date, queueId: aceWorkCleanText_(p.queueId, 40), queueText: aceWorkCleanText_(p.queueText, 120), withKey: mate.key, withName: mate.stgeName + ' (' + mate.team + ')', withDate: p.withDate || '', reason: reason },
      title: 'สลับคิว ' + p.date + ' กับ ' + mate.stgeName };
  }
  if (type === 'QUEUE_ABSENCE') {
    if (!aceWorkValidDate_(p.date) || !near(p.date)) return { error: 'กรุณาเลือกวันที่ของคิว' };
    if (!reason) return { error: 'กรุณาระบุเหตุผล' };
    return { clean: { date: p.date, queueId: aceWorkCleanText_(p.queueId, 40), queueText: aceWorkCleanText_(p.queueText, 120), reason: reason }, title: 'ขาดคิว ' + p.date };
  }
  if (type === 'WORKDAY_SWAP') {
    if (!aceWorkValidDate_(p.fromDate) || !aceWorkValidDate_(p.toDate) || !near(p.fromDate) || !near(p.toDate)) return { error: 'กรุณาเลือกวันทำงานเดิมและวันที่จะมาทำแทน' };
    if (p.fromDate === p.toDate) return { error: 'วันเดิมกับวันใหม่ต้องไม่ใช่วันเดียวกัน' };
    var w = p.withKey ? lookup(p.withKey) : null;
    if (p.withKey && !w) return { error: 'ไม่พบเพื่อนร่วมงานที่เลือก' };
    if (!reason) return { error: 'กรุณาระบุเหตุผล' };
    return { clean: { fromDate: p.fromDate, toDate: p.toDate, withKey: w ? w.key : '', withName: w ? w.stgeName + ' (' + w.team + ')' : '', reason: reason },
      title: 'สลับวันทำงาน ' + p.fromDate + ' → ' + p.toDate };
  }
  if (type === 'EXPENSE') {
    var amount = Number(String(p.amount == null ? '' : p.amount).replace(/,/g, ''));
    if (!isFinite(amount) || amount <= 0 || amount > 1000000) return { error: 'จำนวนเงินต้องมากกว่า 0 และไม่เกิน 1,000,000 บาท' };
    amount = Math.round(amount * 100) / 100;
    if (ACE_WORK_EXPENSE_CATEGORIES.indexOf(String(p.category || '')) < 0) return { error: 'กรุณาเลือกหมวดค่าใช้จ่าย' };
    if (!aceWorkValidDate_(p.date) || !near(p.date)) return { error: 'กรุณาเลือกวันที่จ่าย' };
    var desc = aceWorkCleanText_(p.description, 500);
    if (!desc) return { error: 'กรุณาระบุรายละเอียดค่าใช้จ่าย' };
    var url = aceWorkCleanText_(p.receiptUrl, 400);
    if (url && !/^https:\/\/[^\s<>"']+$/.test(url)) return { error: 'ลิงก์ใบเสร็จต้องขึ้นต้นด้วย https:\/\/' };
    return { clean: { amount: amount, category: p.category, date: p.date, description: desc, receiptUrl: url }, title: 'เบิก ' + p.category + ' ' + p.date };
  }
  if (type === 'GENERAL') {
    var subject = aceWorkCleanText_(p.subject, 120);
    var detail = aceWorkCleanText_(p.detail, 1500);
    if (!subject) return { error: 'กรุณาระบุหัวข้อ' };
    if (!detail) return { error: 'กรุณาระบุรายละเอียด' };
    return { clean: { subject: subject, detail: detail }, title: subject };
  }
  if (type === 'WARNING_LETTER') {
    if (!ACE_WORK_WARNING_LEVELS[p.level]) return { error: 'กรุณาเลือกระดับการเตือน' };
    var who = p.subjectKey ? lookup(p.subjectKey) : null;
    if (!who) return { error: 'กรุณาเลือกพนักงานจากรายชื่อ' };
    if (!aceWorkValidDate_(p.incidentDate) || !near(p.incidentDate)) return { error: 'กรุณาเลือกวันที่เกิดเหตุ' };
    var fact = aceWorkCleanText_(p.detail, 2000);
    if (!fact) return { error: 'กรุณาระบุข้อเท็จจริงของเหตุการณ์' };
    return { clean: { level: p.level, incidentDate: p.incidentDate, detail: fact, policyRef: aceWorkCleanText_(p.policyRef, 200), expectation: aceWorkCleanText_(p.expectation, 500) },
      title: ACE_WORK_WARNING_LEVELS[p.level] + ' · ' + who.stgeName, subject: who };
  }
  if (type === 'APPEAL') {
    if (!reason) return { error: 'กรุณาระบุเหตุผลการอุทธรณ์' };
    return { clean: { warningId: aceWorkCleanText_(p.warningId, 40), reason: reason }, title: 'อุทธรณ์ ' + aceWorkCleanText_(p.warningId, 40) };
  }
  return { error: 'ไม่รู้จักประเภทคำขอนี้' };
}

function aceWorkAddDays_(key, n) {
  var p = String(key || '').split('-');
  if (p.length !== 3) return key;
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

// True when an announcement is meant for this reader.
function aceWorkAudienceMatch_(audience, reader) {
  var a = String(audience || 'ALL');
  if (a === 'ALL') return true;
  if (a === 'ADMINS') return reader.type === 'ADMIN';
  if (a === 'EMPLOYEES') return reader.type === 'EMPLOYEE';
  if (a.indexOf('TEAM:') === 0) return reader.type === 'EMPLOYEE' && aceWorkLower_(a.slice(5)) === aceWorkLower_(reader.team);
  return false;
}

/* ============================== END PURE ================================= */

function aceWorkInit_() { aceHubRegisterHeaders_(ACE_WORK_HEADERS); }

function aceWorkSettings_() {
  var saved = aceHubReadJsonProp_(ACE_WORK_SETTINGS_KEY, {});
  var s = JSON.parse(JSON.stringify(ACE_WORK_DEFAULT_SETTINGS));
  Object.keys(s).forEach(function(k) { if (typeof saved[k] === 'boolean') s[k] = saved[k]; });
  return s;
}

function aceWorkFlagOn_(session) {
  var f = aceHubFlags_().hr;
  if (f === true) return true;
  if (!Array.isArray(f) || !session) return false;
  var names = [session.username, session.stgeName, session.employeeId].map(aceWorkLower_).filter(Boolean);
  return f.some(function(u) { return names.indexOf(aceWorkLower_(u)) >= 0; });
}

// The signed-in reader as this module sees them. Employees are resolved against the roster
// so their key is the same person id the KPI module uses.
function aceWorkActor_(session, ss) {
  if (session.userType === 'Admin') {
    return { type: 'ADMIN', key: 'ADMIN:' + aceWorkLower_(session.username), username: String(session.username || ''), role: String(session.role || ''),
      name: String(session.name || session.username || ''), team: '' };
  }
  var person = findRosterPersonForSession_(ss, session);
  if (!person) return null;
  return { type: 'EMPLOYEE', key: aceHubPersonId_(person), username: String(session.username || ''), role: 'Employee', name: person.stgeName, team: person.team,
    employeeId: person.employeeId || '', person: person };
}

// Runs one RPC for admins and employees: authenticates, checks the flag and the permission,
// catches errors and never returns internal details to the page.
function aceWorkRun_(clientUser, permission, fn, options) {
  aceWorkInit_();
  var opts = options || {};
  var cid = aceHubCorrelationId_();
  var session = getAuthenticatedSession_(clientUser);
  if (!session || (session.userType === 'Admin' && session.role !== 'Admin' && session.role !== 'Super Admin') || (session.userType !== 'Admin' && session.userType !== 'Employee')) {
    return aceHubErr_('UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบอีกครั้ง', cid);
  }
  CURRENT_ACTOR_ = String(session.name || session.username || session.stgeName || '');
  if (!opts.ignoreFlag && !aceWorkFlagOn_(session)) return aceHubErr_('FEATURE_DISABLED', 'ระบบคำขอ & แจ้งเตือนยังไม่เปิดใช้งานสำหรับบัญชีนี้', cid);
  var perms = (ACE_WORK_PERMISSIONS[session.userType === 'Admin' ? session.role : 'Employee'] || []).slice();
  if (permission && perms.indexOf(permission) < 0) return aceHubErr_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้', cid);
  try {
    var ss = getDatabase();
    var actor = aceWorkActor_(session, ss);
    if (!actor) return aceHubErr_('UNAUTHENTICATED', 'ไม่สามารถยืนยันข้อมูลพนักงานได้ กรุณาออกจากระบบแล้วเข้าใหม่', cid);
    actor.perms = perms;
    var out = fn(actor, cid, ss, session);
    if (out && out.__aceError) return aceHubErr_(out.code, out.message, cid);
    return aceHubOk_(out, cid, { workVersion: ACE_WORK_VERSION });
  } catch (e) {
    try { console.error('[ACE WORK ' + cid + '] ' + (e && e.stack ? e.stack : e)); } catch (ignore) {}
    return aceHubErr_('INTERNAL', 'ระบบขัดข้อง (รหัสอ้างอิง ' + cid + ')', cid);
  }
}

function aceWorkWithLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return aceHubFail_('BUSY', 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่');
  try { return fn(); } finally { lock.releaseLock(); }
}

function aceWorkNewId_(prefix) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase(); }
function aceWorkText_(v) { return String(v == null ? '' : v).replace(/^'/, ''); }
function aceWorkJson_(v, fallback) { try { var x = JSON.parse(aceWorkText_(v)); return x === null || x === undefined ? fallback : x; } catch (e) { return fallback; } }
function aceWorkAuditActor_(actor) { return { username: actor.type === 'ADMIN' ? actor.username : actor.name, role: actor.type === 'ADMIN' ? actor.role : 'Employee' }; }

/* ------------------------------ Reading data ------------------------------ */

function aceWorkAdmins_(ss) {
  var sheet = ss.getSheetByName('Admin_Users');
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var u = String(rows[i][0] || '').trim();
    var role = String(rows[i][3] || '').trim();
    if (!u || (role !== 'Admin' && role !== 'Super Admin')) continue;
    out.push({ username: aceWorkLower_(u), display: u, name: String(rows[i][2] || '').trim() || u, role: role });
  }
  return out;
}

function aceWorkAdminRoles_(admins) {
  var m = {};
  admins.forEach(function(a) { m[a.username] = a.role; });
  return m;
}

function aceWorkPeople_(ss) {
  return aceHubPeople_(ss).filter(function(p) { return !p.resigned; }).map(function(p) {
    return { key: p.personId, stgeName: p.stgeName, team: p.team, role: p.role, employeeId: p.employeeId };
  });
}

function aceWorkLookup_(people) {
  var m = {};
  people.forEach(function(p) { m[p.key] = p; });
  return function(key) { return m[String(key || '')] || null; };
}

function aceWorkFlows_() {
  return aceHubReadObjects_(ACE_WORK_SHEETS.WORKFLOWS).map(function(r) {
    return { workflowId: aceWorkText_(r.WorkflowID), requestType: aceWorkText_(r.RequestType), version: Number(r.Version) || 0,
      effectiveFrom: aceHubDateKey_(r.EffectiveFrom), steps: aceWorkJson_(r.Steps, []), status: aceWorkText_(r.Status), createdAt: aceWorkText_(r.CreatedAt),
      createdBy: aceWorkText_(r.CreatedBy), note: aceWorkText_(r.Note) };
  }).filter(function(r) { return r.workflowId; });
}

function aceWorkDelegations_() {
  return aceHubReadObjects_(ACE_WORK_SHEETS.DELEGATIONS).map(function(r) {
    return { delegationId: aceWorkText_(r.DelegationID), fromUser: aceWorkLower_(r.FromUser), toUser: aceWorkLower_(r.ToUser), startDate: aceHubDateKey_(r.StartDate),
      endDate: aceHubDateKey_(r.EndDate), status: aceWorkText_(r.Status), reason: aceWorkText_(r.Reason), createdAt: aceWorkText_(r.CreatedAt), createdBy: aceWorkText_(r.CreatedBy) };
  }).filter(function(r) { return r.delegationId; });
}

function aceWorkRequestFromRow_(r) {
  return {
    requestId: aceWorkText_(r.RequestID), type: aceWorkText_(r.Type), status: aceWorkText_(r.Status), requesterType: aceWorkText_(r.RequesterType),
    requesterKey: aceWorkText_(r.RequesterKey), requesterName: aceWorkText_(r.RequesterName), team: aceWorkText_(r.Team), subjectKey: aceWorkText_(r.SubjectKey),
    subjectName: aceWorkText_(r.SubjectName), title: aceWorkText_(r.Title), payload: aceWorkJson_(r.Payload, {}), workflowId: aceWorkText_(r.WorkflowID),
    workflowVersion: Number(r.WorkflowVersion) || 0, steps: aceWorkJson_(r.Steps, []), currentStep: Number(r.CurrentStep) || 0,
    stepApprovals: aceWorkJson_(r.StepApprovals, {}), version: Number(r.Version) || 1, idempotencyKey: aceWorkText_(r.IdempotencyKey),
    ackStatus: aceWorkText_(r.AckStatus), linkedRequestId: aceWorkText_(r.LinkedRequestID), createdAt: aceWorkText_(r.CreatedAt),
    submittedAt: aceWorkText_(r.SubmittedAt), updatedAt: aceWorkText_(r.UpdatedAt), closedAt: aceWorkText_(r.ClosedAt)
  };
}

function aceWorkRequests_() {
  return aceHubReadObjects_(ACE_WORK_SHEETS.REQUESTS).map(aceWorkRequestFromRow_).filter(function(r) { return r.requestId; });
}

function aceWorkActions_(requestId) {
  return aceHubReadObjects_(ACE_WORK_SHEETS.ACTIONS).filter(function(a) { return aceWorkText_(a.RequestID) === requestId; }).map(function(a) {
    return { at: aceWorkText_(a.At), actorName: aceWorkText_(a.ActorName), actorType: aceWorkText_(a.ActorType), onBehalfOf: aceWorkText_(a.OnBehalfOf),
      action: aceWorkText_(a.Action), from: aceWorkText_(a.FromStatus), to: aceWorkText_(a.ToStatus), step: Number(a.Step) || 0, reason: aceWorkText_(a.Reason) };
  });
}

// What a reader may see of a request (QA28 / record-level scope). Admins with req.view see all;
// employees see their own requests and approved warning letters about them.
function aceWorkCanSee_(actor, req) {
  if (actor.perms.indexOf('req.view') >= 0) return true;
  if (req.requesterKey === actor.key) return true;
  if (req.type === 'WARNING_LETTER' && req.subjectKey === actor.key && req.status === 'APPROVED') return true;
  return false;
}

// The approvers of the current step (for notifications), including active delegates.
function aceWorkStepRecipients_(req, admins, delegations, today) {
  var step = req.steps[req.currentStep];
  if (!step) return [];
  var done = (req.stepApprovals[req.currentStep] || []).map(function(a) { return a.as; });
  var out = [];
  admins.forEach(function(a) {
    if (aceWorkQualifies_(step, a.username, a.role) && done.indexOf(a.username) < 0) out.push(a.username);
  });
  delegations.forEach(function(d) {
    if (!aceWorkDelegationActive_(d, today)) return;
    if (out.indexOf(d.fromUser) >= 0 && out.indexOf(d.toUser) < 0) out.push(d.toUser);
  });
  var requester = req.requesterKey.indexOf('ADMIN:') === 0 ? req.requesterKey.slice(6) : '';
  return out.filter(function(u) { return u !== requester; });
}

function aceWorkPublicRequest_(req, actor, ctx) {
  var step = req.steps[req.currentStep] || null;
  var canAct = false;
  if (actor.type === 'ADMIN' && actor.perms.indexOf('req.decide') >= 0 && (req.status === 'SUBMITTED' || req.status === 'IN_REVIEW') && step && req.requesterKey !== actor.key) {
    var acting = aceWorkActingAs_(step, actor, ctx.delegations, ctx.adminRoles, ctx.today);
    var here = req.stepApprovals[req.currentStep] || [];
    canAct = acting.some(function(a) { return !here.some(function(h) { return h.as === a.as || h.by === aceWorkLower_(actor.username); }); });
  }
  return {
    requestId: req.requestId, type: req.type, typeLabel: (ACE_WORK_TYPES[req.type] || {}).label || req.type, status: req.status,
    statusLabel: ACE_WORK_STATUS_LABELS[req.status] || req.status, requesterName: req.requesterName, requesterType: req.requesterType, team: req.team,
    subjectName: req.subjectName, title: req.title, payload: req.payload, steps: req.steps, currentStep: req.currentStep, stepApprovals: req.stepApprovals,
    version: req.version, ackStatus: req.ackStatus, linkedRequestId: req.linkedRequestId, workflowVersion: req.workflowVersion,
    createdAt: req.createdAt, submittedAt: req.submittedAt, updatedAt: req.updatedAt, closedAt: req.closedAt,
    mine: req.requesterKey === actor.key, aboutMe: req.subjectKey === actor.key, canAct: canAct,
    canEdit: req.requesterKey === actor.key && (req.status === 'DRAFT' || req.status === 'RETURNED'),
    canCancel: req.requesterKey === actor.key && ['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'RETURNED'].indexOf(req.status) >= 0,
    canAck: req.type === 'WARNING_LETTER' && req.subjectKey === actor.key && req.status === 'APPROVED' && req.ackStatus === 'PENDING_ACK'
  };
}

function aceWorkContext_(ss) {
  var admins = aceWorkAdmins_(ss);
  return { today: todayKey_(), now: nowText_(), admins: admins, adminRoles: aceWorkAdminRoles_(admins), delegations: aceWorkDelegations_(), settings: aceWorkSettings_() };
}

/* ----------------------------- Notifications ----------------------------- */

// recipients: [{ type: 'ADMIN'|'EMPLOYEE', key }]. Never put amounts or private details in title/body.
function aceWorkNotify_(recipients, eventType, title, body, targetRef, idemBase) {
  try {
    aceWorkInit_();
    var seen = {};
    var rows = [];
    var existing = {};
    if (idemBase) aceHubReadObjects_(ACE_WORK_SHEETS.NOTIFICATIONS).forEach(function(n) { existing[aceWorkText_(n.IdempotencyKey)] = true; });
    (recipients || []).forEach(function(r) {
      var key = r.type === 'ADMIN' ? aceWorkLower_(r.key) : String(r.key || '').trim();
      if (!key || seen[r.type + key]) return;
      seen[r.type + key] = true;
      var idem = idemBase ? idemBase + '|' + r.type + '|' + key : '';
      if (idem && existing[idem]) return;
      rows.push({ NotificationID: aceWorkNewId_('NT'), RecipientType: r.type, RecipientKey: key, EventType: eventType, Title: aceWorkCleanText_(title, 140),
        Body: aceWorkCleanText_(body, 300), TargetRef: targetRef || '', Status: 'UNREAD', CreatedAt: nowText_(), ReadAt: '', IdempotencyKey: idem });
    });
    if (rows.length) aceHubAppendRows_(ACE_WORK_SHEETS.NOTIFICATIONS, rows);
    // The same notice also goes to each recipient's own LINE when AceLine.gs is installed and on.
    if (rows.length && typeof aceLineFromNotifications_ === 'function') aceLineFromNotifications_(rows);
    return rows.length;
  } catch (e) {
    try { console.warn('ACE notify failed: ' + e); } catch (ignore) {}
    return 0;
  }
}

// Called by AceSchedule.gs after queues are published (when this module is installed and on).
function aceWorkNotifySchedulePublished_(ss, queues, assignments) {
  try {
    // With the notification center off, the same notice still reaches each MC's LINE (AceLine.gs).
    var viaBell = aceHubFlagAnyOn_('hr');
    if (!viaBell && typeof aceLineNotifyRecipients_ !== 'function') return 0;
    var mcs = typeof aceSchedMcPeople_ === 'function' ? aceSchedMcPeople_(ss) : [];
    var byPerson = {};
    mcs.forEach(function(m) { byPerson[m.personId] = m; });
    var perPerson = {};
    (assignments || []).forEach(function(a) {
      var q = (queues || []).filter(function(x) { return x.queueId === a.queueId; })[0];
      if (!q || !byPerson[a.personId]) return;
      perPerson[a.personId] = perPerson[a.personId] || [];
      perPerson[a.personId].push(q.businessDate + ' ' + q.startAt.slice(11, 16) + ' ' + q.roomName);
    });
    var count = 0;
    Object.keys(perPerson).forEach(function(pid) {
      var m = byPerson[pid];
      var recips = m.members.map(function(p) { return { type: 'EMPLOYEE', key: aceHubPersonId_(p) }; });
      var list = perPerson[pid].sort();
      var title = 'ตารางคิวใหม่ ' + list.length + ' คิว', body = list.slice(0, 4).join(' · ') + (list.length > 4 ? ' …' : '');
      count += viaBell ? aceWorkNotify_(recips, 'SCHEDULE_PUBLISHED', title, body, 'SCHED', 'SCHED|' + pid + '|' + list.join(',')) : aceLineNotifyRecipients_(recips, 'SCHEDULE', title, body);
    });
    return count;
  } catch (e) { return 0; }
}

function aceWorkRecipientKey_(actor) { return actor.type === 'ADMIN' ? aceWorkLower_(actor.username) : actor.key; }

function aceWorkNotificationsFor_(actor) {
  var mine = aceWorkRecipientKey_(actor);
  return aceHubReadObjects_(ACE_WORK_SHEETS.NOTIFICATIONS).filter(function(n) {
    return aceWorkText_(n.RecipientType) === actor.type && aceWorkText_(n.RecipientKey) === mine;
  }).map(function(n) {
    return { id: aceWorkText_(n.NotificationID), event: aceWorkText_(n.EventType), title: aceWorkText_(n.Title), body: aceWorkText_(n.Body),
      target: aceWorkText_(n.TargetRef), unread: aceWorkText_(n.Status) === 'UNREAD', at: aceWorkText_(n.CreatedAt) };
  }).reverse();
}

function aceWorkAnnouncements_() {
  return aceHubReadObjects_(ACE_WORK_SHEETS.ANNOUNCEMENTS).map(function(a) {
    return { announcementId: aceWorkText_(a.AnnouncementID), title: aceWorkText_(a.Title), body: aceWorkText_(a.Body), audience: aceWorkText_(a.Audience) || 'ALL',
      requireAck: aceWorkText_(a.RequireAck) === 'TRUE', status: aceWorkText_(a.Status), publishedAt: aceWorkText_(a.PublishedAt), publishedBy: aceWorkText_(a.PublishedBy),
      expiresAt: aceHubDateKey_(a.ExpiresAt) };
  }).filter(function(a) { return a.announcementId; });
}

function aceWorkAcks_() {
  return aceHubReadObjects_(ACE_WORK_SHEETS.ACKS).map(function(a) {
    return { announcementId: aceWorkText_(a.AnnouncementID), userKey: aceWorkText_(a.UserKey), userName: aceWorkText_(a.UserName), at: aceWorkText_(a.At) };
  });
}

function aceWorkReaderKey_(actor) { return actor.type === 'ADMIN' ? 'ADMIN:' + aceWorkLower_(actor.username) : actor.key; }

/* ------------------------------ Bootstrap ------------------------------ */

function aceWorkBootstrap(clientUser) {
  return aceWorkRun_(clientUser, 'notif.self', function(actor, cid, ss) {
    var isAdmin = actor.type === 'ADMIN';
    var types = Object.keys(ACE_WORK_TYPES).filter(function(t) {
      var who = ACE_WORK_TYPES[t].who;
      if (who === 'SYSTEM') return false;
      if (who === 'ADMIN') return isAdmin && actor.perms.indexOf('req.warning') >= 0;
      if (who === 'EMPLOYEE') return !isAdmin;
      return true;
    }).map(function(t) { return { code: t, label: ACE_WORK_TYPES[t].label, icon: ACE_WORK_TYPES[t].icon }; });
    var settings = aceWorkSettings_();
    var people = [];
    if (isAdmin || settings.employeeCanSeeCoworkers) {
      people = aceWorkPeople_(ss).filter(function(p) { return p.key !== actor.key; }).map(function(p) {
        return { key: p.key, stgeName: p.stgeName, team: p.team, role: isAdmin ? p.role : '' };
      });
    }
    var teams = [];
    aceWorkPeople_(ss).forEach(function(p) { if (p.team && teams.indexOf(p.team) < 0) teams.push(p.team); });
    teams.sort();
    var out = {
      version: ACE_WORK_VERSION,
      me: { type: actor.type, name: actor.name, role: actor.role, team: actor.team, perms: actor.perms },
      types: types, people: people, teams: teams,
      expenseCategories: ACE_WORK_EXPENSE_CATEGORIES, warningLevels: ACE_WORK_WARNING_LEVELS, statusLabels: ACE_WORK_STATUS_LABELS,
      typeLabels: Object.keys(ACE_WORK_TYPES).reduce(function(m, t) { m[t] = ACE_WORK_TYPES[t].label; return m; }, {}),
      myQueues: aceWorkMyQueues_(ss, actor)
    };
    if (isAdmin) {
      out.admins = aceWorkAdmins_(ss).map(function(a) { return { username: a.username, name: a.name, role: a.role }; });
      out.settings = settings;
      if (actor.perms.indexOf('hub.flags') >= 0) out.flag = aceHubFlags_().hr;
    }
    return out;
  });
}

// An MC's own upcoming queues (next 45 days) from the scheduling module, when it is installed.
function aceWorkMyQueues_(ss, actor) {
  try {
    if (actor.type !== 'EMPLOYEE' || typeof aceSchedMcPeople_ !== 'function' || !aceHubFlagAnyOn_('sched')) return [];
    if (typeof aceSchedInit_ === 'function') aceSchedInit_();
    var me = aceSchedMcPeople_(ss).filter(function(m) { return m.members.some(function(p) { return aceHubPersonId_(p) === actor.key; }); })[0];
    if (!me) return [];
    var today = todayKey_();
    var until = aceWorkAddDays_(today, 45);
    return aceSchedActiveJoined_(aceSchedQueues_(), aceSchedAssignmentsAll_()).filter(function(a) {
      return a.personId === me.personId && a.businessDate >= aceWorkAddDays_(today, -7) && a.businessDate <= until;
    }).sort(function(a, b) { return a.startAt.localeCompare(b.startAt); }).slice(0, 60).map(function(a) {
      return { queueId: a.queueId, date: a.businessDate, text: a.businessDate + ' ' + a.startAt.slice(11, 16) + '–' + a.endAt.slice(11, 16) + ' ' + a.roomName };
    });
  } catch (e) { return []; }
}

/* ------------------------------ Requests ------------------------------ */

function aceWorkListRequests(clientUser, filter) {
  return aceWorkRun_(clientUser, 'req.self', function(actor, cid, ss) {
    var f = filter || {};
    var box = String(f.box || 'MINE').toUpperCase();
    if ((box === 'INBOX' || box === 'ALL') && actor.perms.indexOf('req.view') < 0) return aceHubFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ดูคำขอของผู้อื่น');
    var ctx = aceWorkContext_(ss);
    var list = aceWorkRequests_().filter(function(r) { return aceWorkCanSee_(actor, r); });
    if (box === 'MINE') list = list.filter(function(r) { return r.requesterKey === actor.key || (r.type === 'WARNING_LETTER' && r.subjectKey === actor.key && r.status === 'APPROVED'); });
    var pub = list.map(function(r) { return aceWorkPublicRequest_(r, actor, ctx); });
    if (box === 'INBOX') pub = pub.filter(function(r) { return r.canAct; });
    if (f.status && f.status !== 'ALL') pub = pub.filter(function(r) { return r.status === f.status; });
    if (f.type && f.type !== 'ALL') pub = pub.filter(function(r) { return r.type === f.type; });
    var q = aceWorkLower_(f.q);
    if (q) pub = pub.filter(function(r) { return aceWorkLower_(r.title + ' ' + r.requesterName + ' ' + r.subjectName + ' ' + r.requestId).indexOf(q) >= 0; });
    pub.sort(function(a, b) { return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)); });
    var out = { items: pub.slice(0, 300), total: pub.length };
    if (actor.type === 'ADMIN') {
      out.inboxCount = aceWorkRequests_().map(function(r) { return aceWorkPublicRequest_(r, actor, ctx); }).filter(function(r) { return r.canAct; }).length;
      out.legacy = aceWorkLegacyCounts_(clientUser);
    }
    return out;
  });
}

// Pending requests of the existing system (leave, time correction, OT), read-only.
function aceWorkLegacyCounts_(clientUser) {
  try {
    if (typeof getAdminTodo !== 'function') return null;
    var t = getAdminTodo(clientUser);
    return t && t.success ? t.counts : null;
  } catch (e) { return null; }
}

function aceWorkGetRequest(clientUser, requestId) {
  return aceWorkRun_(clientUser, 'req.self', function(actor, cid, ss) {
    var req = aceWorkRequests_().filter(function(r) { return r.requestId === String(requestId || ''); })[0];
    if (!req || !aceWorkCanSee_(actor, req)) return aceHubFail_('NOT_FOUND', 'ไม่พบคำขอนี้');
    var ctx = aceWorkContext_(ss);
    var out = aceWorkPublicRequest_(req, actor, ctx);
    out.history = aceWorkActions_(req.requestId);
    if (actor.type === 'ADMIN') out.pendingApprovers = aceWorkStepRecipients_(req, ctx.admins, ctx.delegations, ctx.today);
    return out;
  });
}

function aceWorkLogAction_(req, actor, action, from, to, step, reason, onBehalfOf, cid) {
  aceHubAppendRows_(ACE_WORK_SHEETS.ACTIONS, [{ ActionID: aceWorkNewId_('RA'), RequestID: req.requestId, At: nowText_(), ActorType: actor.type, ActorKey: actor.key,
    ActorName: actor.name, OnBehalfOf: onBehalfOf || '', Action: action, FromStatus: from, ToStatus: to, Step: String(step || 0), Reason: reason || '', CorrelationID: cid }]);
}

// Creates or updates (draft / returned) a request and submits it unless input.draft is true.
function aceWorkSubmitRequest(clientUser, input) {
  return aceWorkRun_(clientUser, 'req.self', function(actor, cid, ss) {
    var inp = input || {};
    var type = String(inp.type || '').toUpperCase();
    var def = ACE_WORK_TYPES[type];
    if (!def || def.who === 'SYSTEM') return aceHubFail_('BAD_INPUT', 'ไม่รู้จักประเภทคำขอนี้');
    if (def.who === 'EMPLOYEE' && actor.type !== 'EMPLOYEE') return aceHubFail_('FORBIDDEN', 'คำขอประเภทนี้สำหรับพนักงาน');
    if (def.who === 'ADMIN' && (actor.type !== 'ADMIN' || actor.perms.indexOf('req.warning') < 0)) return aceHubFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ออกหนังสือเตือน');
    var idem = aceWorkCleanText_(inp.idempotencyKey, 80);
    return aceWorkWithLock_(function() {
      var ctx = aceWorkContext_(ss);
      var people = aceWorkPeople_(ss);
      var lookup = aceWorkLookup_(people);
      var all = aceWorkRequests_();
      if (idem && !inp.requestId) {
        var dup = all.filter(function(r) { return r.idempotencyKey === idem && r.requesterKey === actor.key; })[0];
        if (dup) return { request: aceWorkPublicRequest_(dup, actor, ctx), duplicate: true };
      }
      var v = aceWorkValidatePayload_(type, inp.payload, lookup, ctx.today);
      if (v.error) return aceHubFail_('BAD_INPUT', v.error);
      if (type === 'QUEUE_SWAP' && v.clean.withKey === actor.key) return aceHubFail_('BAD_INPUT', 'เลือกคนอื่นที่จะสลับคิวด้วย');
      var subject = v.subject || null;
      var draft = inp.draft === true;
      var status = draft ? 'DRAFT' : 'SUBMITTED';
      var flow = aceWorkActiveFlow_(aceWorkFlows_(), type, ctx.today);
      if (inp.requestId) {
        var cur = all.filter(function(r) { return r.requestId === String(inp.requestId); })[0];
        if (!cur || cur.requesterKey !== actor.key) return aceHubFail_('NOT_FOUND', 'ไม่พบคำขอนี้');
        if (cur.type !== type) return aceHubFail_('BAD_INPUT', 'เปลี่ยนประเภทคำขอไม่ได้');
        if (Number(inp.version) !== cur.version) return aceHubFail_('STALE_VERSION', 'คำขอนี้ถูกเปลี่ยนแปลงแล้ว กรุณาโหลดใหม่');
        if (cur.status !== 'DRAFT' && cur.status !== 'RETURNED') return aceHubFail_('INVALID_TRANSITION', 'แก้ไขได้เฉพาะคำขอที่เป็นร่างหรือถูกส่งกลับ');
        if (!draft && !aceWorkCanTransition_(cur.status, 'SUBMITTED')) return aceHubFail_('INVALID_TRANSITION', 'ส่งคำขอไม่ได้');
        if (draft && cur.status === 'RETURNED') status = 'RETURNED';
        aceHubUpdateById_(ACE_WORK_SHEETS.REQUESTS, 'RequestID', cur.requestId, {
          Status: status, Title: v.title, Payload: JSON.stringify(v.clean), SubjectKey: subject ? subject.key : cur.subjectKey, SubjectName: subject ? subject.stgeName + ' (' + subject.team + ')' : cur.subjectName,
          WorkflowID: flow.workflowId, WorkflowVersion: flow.version, Steps: JSON.stringify(flow.steps), CurrentStep: 0, StepApprovals: '{}',
          Version: cur.version + 1, UpdatedAt: ctx.now, SubmittedAt: draft ? cur.submittedAt : ctx.now
        });
        if (!draft) aceWorkLogAction_(cur, actor, cur.status === 'RETURNED' ? 'RESUBMIT' : 'SUBMIT', cur.status, 'SUBMITTED', 0, '', '', cid);
        var updated = aceWorkRequests_().filter(function(r) { return r.requestId === cur.requestId; })[0];
        if (!draft) aceWorkAfterSubmit_(updated, ctx, ss);
        aceHubAudit_(aceWorkAuditActor_(actor), draft ? 'REQUEST_DRAFT_SAVE' : 'REQUEST_SUBMIT', 'Request', cur.requestId, { type: type }, cid);
        return { request: aceWorkPublicRequest_(updated, actor, ctx) };
      }
      var reqId = 'RQ-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
      var row = {
        RequestID: reqId, Type: type, Status: status, RequesterType: actor.type, RequesterKey: actor.key, RequesterName: actor.name, Team: actor.team || '',
        SubjectKey: subject ? subject.key : (actor.type === 'EMPLOYEE' ? actor.key : ''), SubjectName: subject ? subject.stgeName + ' (' + subject.team + ')' : (actor.type === 'EMPLOYEE' ? actor.name : ''),
        Title: v.title, Payload: JSON.stringify(v.clean), WorkflowID: flow.workflowId, WorkflowVersion: flow.version, Steps: JSON.stringify(flow.steps),
        CurrentStep: 0, StepApprovals: '{}', Version: 1, IdempotencyKey: idem, AckStatus: '', LinkedRequestID: '', CreatedAt: ctx.now,
        SubmittedAt: draft ? '' : ctx.now, UpdatedAt: ctx.now, ClosedAt: ''
      };
      if (subject) row.Team = subject.team;
      aceHubAppendRows_(ACE_WORK_SHEETS.REQUESTS, [row]);
      var created = aceWorkRequestFromRow_(row);
      aceWorkLogAction_(created, actor, draft ? 'CREATE_DRAFT' : 'SUBMIT', '', status, 0, '', '', cid);
      if (!draft) aceWorkAfterSubmit_(created, ctx, ss);
      aceHubAudit_(aceWorkAuditActor_(actor), draft ? 'REQUEST_DRAFT_CREATE' : 'REQUEST_SUBMIT', 'Request', reqId, { type: type }, cid);
      return { request: aceWorkPublicRequest_(created, actor, ctx) };
    });
  });
}

function aceWorkAfterSubmit_(req, ctx, ss) {
  var who = aceWorkStepRecipients_(req, ctx.admins, ctx.delegations, ctx.today);
  var label = (ACE_WORK_TYPES[req.type] || {}).label || req.type;
  aceWorkNotify_(who.map(function(u) { return { type: 'ADMIN', key: u }; }), 'REQUEST_SUBMITTED', 'คำขอใหม่รออนุมัติ: ' + label,
    req.requesterName + ' · ' + req.title.slice(0, 80), 'REQ:' + req.requestId, 'SUBMIT|' + req.requestId + '|' + req.version);
  if (ctx.settings.emailOnSubmit && typeof sendAdminEmail_ === 'function') {
    try { sendAdminEmail_('คำขอใหม่: ' + label, ['มีคำขอใหม่รออนุมัติ', 'ผู้ขอ: ' + req.requesterName, 'เรื่อง: ' + req.title.slice(0, 80), 'เลขที่: ' + req.requestId, '', 'เข้าระบบเมนู "คำขอ & อนุมัติ" เพื่อดูรายละเอียด']); } catch (e) {}
  }
}

function aceWorkRequesterRecipient_(req) {
  if (req.requesterKey.indexOf('ADMIN:') === 0) return { type: 'ADMIN', key: req.requesterKey.slice(6) };
  return { type: 'EMPLOYEE', key: req.requesterKey };
}

function aceWorkDecideRequest(clientUser, requestId, decision, reason, version) {
  return aceWorkRun_(clientUser, 'req.decide', function(actor, cid, ss) {
    return aceWorkWithLock_(function() {
      var ctx = aceWorkContext_(ss);
      var req = aceWorkRequests_().filter(function(r) { return r.requestId === String(requestId || ''); })[0];
      if (!req) return aceHubFail_('NOT_FOUND', 'ไม่พบคำขอนี้');
      var res = aceWorkDecide_(req, actor, decision, reason, version, { today: ctx.today, now: ctx.now, delegations: ctx.delegations, adminRoles: ctx.adminRoles, distinctApprovers: ctx.settings.distinctApprovers });
      if (res.error) {
        aceHubAudit_(aceWorkAuditActor_(actor), 'REQUEST_DECIDE_REFUSED', 'Request', req.requestId, { code: res.error.code }, cid);
        return aceHubFail_(res.error.code, res.error.message);
      }
      var p = res.patch;
      var patch = { Status: p.status, CurrentStep: p.currentStep, StepApprovals: JSON.stringify(p.stepApprovals), Version: p.version, UpdatedAt: ctx.now };
      if (p.closed) patch.ClosedAt = ctx.now;
      if (p.status === 'APPROVED' && req.type === 'WARNING_LETTER') patch.AckStatus = 'PENDING_ACK';
      aceHubUpdateById_(ACE_WORK_SHEETS.REQUESTS, 'RequestID', req.requestId, patch);
      aceWorkLogAction_(req, actor, res.action.action, res.action.from, res.action.to, res.action.step, res.action.reason, res.action.onBehalfOf, cid);
      var updated = aceWorkRequests_().filter(function(r) { return r.requestId === req.requestId; })[0];
      aceWorkAfterDecision_(updated, res.action, ctx);
      aceHubAudit_(aceWorkAuditActor_(actor), 'REQUEST_' + res.action.action, 'Request', req.requestId, { from: res.action.from, to: res.action.to, step: res.action.step, onBehalfOf: res.action.onBehalfOf }, cid);
      return { request: aceWorkPublicRequest_(updated, actor, ctx) };
    });
  });
}

function aceWorkAfterDecision_(req, action, ctx) {
  var label = (ACE_WORK_TYPES[req.type] || {}).label || req.type;
  var idem = 'DECIDE|' + req.requestId + '|' + req.version;
  if (req.status === 'IN_REVIEW' && action.action === 'APPROVE') {
    var who = aceWorkStepRecipients_(req, ctx.admins, ctx.delegations, ctx.today);
    aceWorkNotify_(who.map(function(u) { return { type: 'ADMIN', key: u }; }), 'REQUEST_STEP', 'คำขอรออนุมัติขั้นถัดไป: ' + label, req.requesterName + ' · ' + req.title.slice(0, 80), 'REQ:' + req.requestId, idem + '|STEP');
    return;
  }
  var word = req.status === 'APPROVED' ? 'อนุมัติแล้ว' : req.status === 'REJECTED' ? 'ไม่อนุมัติ' : req.status === 'RETURNED' ? 'ถูกส่งกลับให้แก้ไข' : '';
  if (!word) return;
  if (req.type === 'WARNING_LETTER') {
    if (req.status === 'APPROVED' && req.subjectKey) {
      aceWorkNotify_([{ type: 'EMPLOYEE', key: req.subjectKey }], 'WARNING_ISSUED', 'คุณได้รับเอกสารจากฝ่ายบุคคล', 'กรุณาเปิดอ่านและกดรับทราบ หรือยื่นอุทธรณ์', 'REQ:' + req.requestId, idem + '|SUBJECT');
    }
    aceWorkNotify_([aceWorkRequesterRecipient_(req)], 'REQUEST_DECIDED', label + ' ' + word, req.title.slice(0, 80), 'REQ:' + req.requestId, idem);
    return;
  }
  if (req.type === 'APPEAL' && (req.status === 'APPROVED' || req.status === 'REJECTED')) {
    var warningId = req.linkedRequestId;
    if (warningId) aceHubUpdateById_(ACE_WORK_SHEETS.REQUESTS, 'RequestID', warningId, { AckStatus: req.status === 'APPROVED' ? 'WITHDRAWN_ON_APPEAL' : 'APPEAL_REJECTED', UpdatedAt: ctx.now });
  }
  aceWorkNotify_([aceWorkRequesterRecipient_(req)], 'REQUEST_DECIDED', 'คำขอของคุณ' + word, label + ' · ' + req.title.slice(0, 80), 'REQ:' + req.requestId, idem);
}

function aceWorkCancelRequest(clientUser, requestId, reason, version) {
  return aceWorkRun_(clientUser, 'req.self', function(actor, cid, ss) {
    return aceWorkWithLock_(function() {
      var req = aceWorkRequests_().filter(function(r) { return r.requestId === String(requestId || ''); })[0];
      if (!req || req.requesterKey !== actor.key) return aceHubFail_('NOT_FOUND', 'ไม่พบคำขอนี้');
      if (Number(version) !== req.version) return aceHubFail_('STALE_VERSION', 'คำขอนี้ถูกเปลี่ยนแปลงแล้ว กรุณาโหลดใหม่');
      if (!aceWorkCanTransition_(req.status, 'CANCELLED')) return aceHubFail_('INVALID_TRANSITION', 'คำขอนี้ยกเลิกไม่ได้แล้ว');
      var now = nowText_();
      aceHubUpdateById_(ACE_WORK_SHEETS.REQUESTS, 'RequestID', req.requestId, { Status: 'CANCELLED', Version: req.version + 1, UpdatedAt: now, ClosedAt: now });
      aceWorkLogAction_(req, actor, 'CANCEL', req.status, 'CANCELLED', req.currentStep, aceWorkCleanText_(reason, 300), '', cid);
      aceHubAudit_(aceWorkAuditActor_(actor), 'REQUEST_CANCEL', 'Request', req.requestId, { from: req.status }, cid);
      return { requestId: req.requestId, status: 'CANCELLED' };
    });
  });
}

// The employee a warning letter is about acknowledges it (read and understood).
function aceWorkAckWarning(clientUser, requestId, version) {
  return aceWorkRun_(clientUser, 'req.self', function(actor, cid, ss) {
    return aceWorkWithLock_(function() {
      var req = aceWorkRequests_().filter(function(r) { return r.requestId === String(requestId || ''); })[0];
      if (!req || req.type !== 'WARNING_LETTER' || req.subjectKey !== actor.key || req.status !== 'APPROVED') return aceHubFail_('NOT_FOUND', 'ไม่พบเอกสารนี้');
      if (Number(version) !== req.version) return aceHubFail_('STALE_VERSION', 'เอกสารนี้ถูกเปลี่ยนแปลงแล้ว กรุณาโหลดใหม่');
      if (req.ackStatus !== 'PENDING_ACK') return aceHubFail_('INVALID_TRANSITION', 'เอกสารนี้รับทราบหรืออุทธรณ์ไปแล้ว');
      var now = nowText_();
      aceHubUpdateById_(ACE_WORK_SHEETS.REQUESTS, 'RequestID', req.requestId, { AckStatus: 'ACKNOWLEDGED', Version: req.version + 1, UpdatedAt: now });
      aceWorkLogAction_(req, actor, 'ACKNOWLEDGE', 'APPROVED', 'APPROVED', req.currentStep, '', '', cid);
      aceWorkNotify_([aceWorkRequesterRecipient_(req)], 'WARNING_ACK', 'พนักงานรับทราบเอกสารแล้ว', req.title.slice(0, 80), 'REQ:' + req.requestId, 'ACK|' + req.requestId);
      aceHubAudit_(aceWorkAuditActor_(actor), 'WARNING_ACK', 'Request', req.requestId, {}, cid);
      return { requestId: req.requestId, ackStatus: 'ACKNOWLEDGED' };
    });
  });
}

// The employee appeals: creates a linked APPEAL request that runs through its own workflow.
function aceWorkAppealWarning(clientUser, requestId, reason, version, idempotencyKey) {
  return aceWorkRun_(clientUser, 'req.self', function(actor, cid, ss) {
    return aceWorkWithLock_(function() {
      var ctx = aceWorkContext_(ss);
      var all = aceWorkRequests_();
      var req = all.filter(function(r) { return r.requestId === String(requestId || ''); })[0];
      if (!req || req.type !== 'WARNING_LETTER' || req.subjectKey !== actor.key || req.status !== 'APPROVED') return aceHubFail_('NOT_FOUND', 'ไม่พบเอกสารนี้');
      var idem = aceWorkCleanText_(idempotencyKey, 80);
      if (idem) {
        var dup = all.filter(function(r) { return r.idempotencyKey === idem && r.requesterKey === actor.key; })[0];
        if (dup) return { request: aceWorkPublicRequest_(dup, actor, ctx), duplicate: true };
      }
      if (Number(version) !== req.version) return aceHubFail_('STALE_VERSION', 'เอกสารนี้ถูกเปลี่ยนแปลงแล้ว กรุณาโหลดใหม่');
      if (req.ackStatus !== 'PENDING_ACK') return aceHubFail_('INVALID_TRANSITION', 'เอกสารนี้รับทราบหรืออุทธรณ์ไปแล้ว');
      var v = aceWorkValidatePayload_('APPEAL', { warningId: req.requestId, reason: reason }, function() { return null; }, ctx.today);
      if (v.error) return aceHubFail_('BAD_INPUT', v.error);
      var flow = aceWorkActiveFlow_(aceWorkFlows_(), 'APPEAL', ctx.today);
      var appealId = 'RQ-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
      var row = { RequestID: appealId, Type: 'APPEAL', Status: 'SUBMITTED', RequesterType: 'EMPLOYEE', RequesterKey: actor.key, RequesterName: actor.name, Team: actor.team,
        SubjectKey: actor.key, SubjectName: actor.name, Title: 'อุทธรณ์ ' + req.title.slice(0, 80), Payload: JSON.stringify(v.clean), WorkflowID: flow.workflowId,
        WorkflowVersion: flow.version, Steps: JSON.stringify(flow.steps), CurrentStep: 0, StepApprovals: '{}', Version: 1, IdempotencyKey: idem, AckStatus: '',
        LinkedRequestID: req.requestId, CreatedAt: ctx.now, SubmittedAt: ctx.now, UpdatedAt: ctx.now, ClosedAt: '' };
      aceHubAppendRows_(ACE_WORK_SHEETS.REQUESTS, [row]);
      aceHubUpdateById_(ACE_WORK_SHEETS.REQUESTS, 'RequestID', req.requestId, { AckStatus: 'APPEALED', LinkedRequestID: appealId, Version: req.version + 1, UpdatedAt: ctx.now });
      var created = aceWorkRequestFromRow_(row);
      aceWorkLogAction_(req, actor, 'APPEAL', 'APPROVED', 'APPROVED', req.currentStep, v.clean.reason, '', cid);
      aceWorkLogAction_(created, actor, 'SUBMIT', '', 'SUBMITTED', 0, '', '', cid);
      aceWorkAfterSubmit_(created, ctx, ss);
      aceHubAudit_(aceWorkAuditActor_(actor), 'WARNING_APPEAL', 'Request', req.requestId, { appealId: appealId }, cid);
      return { request: aceWorkPublicRequest_(created, actor, ctx) };
    });
  });
}

/* ------------------------------ Workflows ------------------------------ */

function aceWorkListWorkflows(clientUser) {
  return aceWorkRun_(clientUser, 'req.view', function(actor, cid, ss) {
    var rows = aceWorkFlows_();
    var today = todayKey_();
    var types = Object.keys(ACE_WORK_TYPES).map(function(t) {
      var active = aceWorkActiveFlow_(rows, t, today);
      return { type: t, label: ACE_WORK_TYPES[t].label, active: active, history: rows.filter(function(r) { return r.requestType === t; }).sort(function(a, b) { return b.version - a.version; }).slice(0, 10) };
    });
    return { types: types, canEdit: actor.perms.indexOf('req.workflow') >= 0 };
  });
}

// Saves a new workflow version (never edits an old one). Requests already sent keep their snapshot.
function aceWorkSaveWorkflow(clientUser, input) {
  return aceWorkRun_(clientUser, 'req.workflow', function(actor, cid, ss) {
    var inp = input || {};
    var type = String(inp.type || '').toUpperCase();
    if (!ACE_WORK_TYPES[type]) return aceHubFail_('BAD_INPUT', 'ไม่รู้จักประเภทคำขอนี้');
    var eff = String(inp.effectiveFrom || todayKey_());
    if (!aceWorkValidDate_(eff)) return aceHubFail_('BAD_INPUT', 'วันที่มีผลไม่ถูกต้อง');
    var clean = aceWorkCleanSteps_(inp.steps, aceWorkAdmins_(ss).map(function(a) { return a.username; }));
    if (clean.error) return aceHubFail_('BAD_INPUT', clean.error);
    return aceWorkWithLock_(function() {
      var rows = aceWorkFlows_().filter(function(r) { return r.requestType === type; });
      var version = rows.reduce(function(m, r) { return Math.max(m, r.version); }, 0) + 1;
      var id = 'WF-' + type + '-V' + version;
      aceHubAppendRows_(ACE_WORK_SHEETS.WORKFLOWS, [{ WorkflowID: id, RequestType: type, Version: version, EffectiveFrom: eff, Steps: JSON.stringify(clean.steps),
        Status: 'ACTIVE', CreatedAt: nowText_(), CreatedBy: actor.username, Note: aceWorkCleanText_(inp.note, 200) }]);
      aceHubAudit_(aceWorkAuditActor_(actor), 'WORKFLOW_SAVE', 'Workflow', id, { type: type, effectiveFrom: eff, steps: clean.steps.length }, cid);
      return { workflowId: id, version: version };
    });
  });
}

/* ------------------------------ Delegation ------------------------------ */

function aceWorkListDelegations(clientUser) {
  return aceWorkRun_(clientUser, 'req.delegate', function(actor) {
    var me = aceWorkLower_(actor.username);
    var all = actor.perms.indexOf('req.delegate.any') >= 0;
    var today = todayKey_();
    return { items: aceWorkDelegations_().filter(function(d) { return all || d.fromUser === me || d.toUser === me; }).reverse().map(function(d) {
      d.activeNow = aceWorkDelegationActive_(d, today);
      return d;
    }) };
  });
}

function aceWorkSaveDelegation(clientUser, input) {
  return aceWorkRun_(clientUser, 'req.delegate', function(actor, cid, ss) {
    var inp = input || {};
    var admins = aceWorkAdmins_(ss).map(function(a) { return a.username; });
    var from = aceWorkLower_(inp.fromUser || actor.username);
    var to = aceWorkLower_(inp.toUser);
    if (from !== aceWorkLower_(actor.username) && actor.perms.indexOf('req.delegate.any') < 0) return aceHubFail_('FORBIDDEN', 'มอบหมายแทนผู้อื่นได้เฉพาะ Super Admin');
    if (admins.indexOf(from) < 0 || admins.indexOf(to) < 0) return aceHubFail_('BAD_INPUT', 'กรุณาเลือกบัญชีผู้ดูแลจากรายชื่อ');
    if (from === to) return aceHubFail_('BAD_INPUT', 'ผู้มอบและผู้รับมอบต้องเป็นคนละคน');
    if (!aceWorkValidDate_(inp.startDate) || !aceWorkValidDate_(inp.endDate) || inp.endDate < inp.startDate) return aceHubFail_('BAD_INPUT', 'ช่วงวันที่ไม่ถูกต้อง');
    if (aceWorkAddDays_(inp.startDate, 90) < inp.endDate) return aceHubFail_('BAD_INPUT', 'มอบหมายได้ไม่เกิน 90 วันต่อครั้ง');
    return aceWorkWithLock_(function() {
      var id = aceWorkNewId_('DG');
      aceHubAppendRows_(ACE_WORK_SHEETS.DELEGATIONS, [{ DelegationID: id, FromUser: from, ToUser: to, StartDate: inp.startDate, EndDate: inp.endDate, Status: 'ACTIVE',
        Reason: aceWorkCleanText_(inp.reason, 200), CreatedAt: nowText_(), CreatedBy: actor.username }]);
      aceWorkNotify_([{ type: 'ADMIN', key: to }], 'DELEGATION', 'คุณได้รับมอบหมายให้อนุมัติแทน ' + from, inp.startDate + ' ถึง ' + inp.endDate, 'DELEGATION', 'DELEG|' + id);
      aceHubAudit_(aceWorkAuditActor_(actor), 'DELEGATION_CREATE', 'Delegation', id, { from: from, to: to, startDate: inp.startDate, endDate: inp.endDate }, cid);
      return { delegationId: id };
    });
  });
}

function aceWorkEndDelegation(clientUser, delegationId) {
  return aceWorkRun_(clientUser, 'req.delegate', function(actor, cid) {
    var d = aceWorkDelegations_().filter(function(x) { return x.delegationId === String(delegationId || ''); })[0];
    var me = aceWorkLower_(actor.username);
    if (!d || (d.fromUser !== me && actor.perms.indexOf('req.delegate.any') < 0)) return aceHubFail_('NOT_FOUND', 'ไม่พบการมอบหมายนี้');
    if (d.status !== 'ACTIVE') return aceHubFail_('INVALID_TRANSITION', 'การมอบหมายนี้สิ้นสุดแล้ว');
    aceHubUpdateById_(ACE_WORK_SHEETS.DELEGATIONS, 'DelegationID', d.delegationId, { Status: 'ENDED' });
    aceHubAudit_(aceWorkAuditActor_(actor), 'DELEGATION_END', 'Delegation', d.delegationId, {}, cid);
    return { delegationId: d.delegationId, status: 'ENDED' };
  });
}

/* --------------------------- Notification Center --------------------------- */

function aceWorkMyNotifications(clientUser) {
  return aceWorkRun_(clientUser, 'notif.self', function(actor, cid, ss, session) {
    var key = aceWorkRecipientKey_(actor);
    return cachedResult_('aceWorkNotif', [actor.type, key, todayKey_()], function() {
      var items = aceWorkNotificationsFor_(actor);
      var today = todayKey_();
      var reader = { type: actor.type, team: actor.team };
      var readerKey = aceWorkReaderKey_(actor);
      var acked = {};
      aceWorkAcks_().forEach(function(a) { if (a.userKey === readerKey) acked[a.announcementId] = a.at; });
      var ann = aceWorkAnnouncements_().filter(function(a) {
        return a.status === 'PUBLISHED' && (!a.expiresAt || a.expiresAt >= today) && aceWorkAudienceMatch_(a.audience, reader);
      }).reverse().slice(0, 20).map(function(a) {
        return { announcementId: a.announcementId, title: a.title, body: a.body, requireAck: a.requireAck, publishedAt: a.publishedAt, publishedBy: a.publishedBy, ackedAt: acked[a.announcementId] || '' };
      });
      var out = {
        items: items.slice(0, 60),
        unread: items.filter(function(n) { return n.unread; }).length + ann.filter(function(a) { return !a.ackedAt; }).length,
        announcements: ann
      };
      if (actor.type === 'ADMIN') {
        out.legacy = aceWorkLegacyCounts_(clientUser);
        var ctx = aceWorkContext_(ss);
        out.inboxCount = aceWorkRequests_().filter(function(r) { return r.status === 'SUBMITTED' || r.status === 'IN_REVIEW'; }).map(function(r) { return aceWorkPublicRequest_(r, actor, ctx); }).filter(function(r) { return r.canAct; }).length;
      }
      return out;
    });
  });
}

function aceWorkMarkNotificationsRead(clientUser, ids) {
  return aceWorkRun_(clientUser, 'notif.self', function(actor) {
    var key = aceWorkRecipientKey_(actor);
    var all = ids === 'ALL';
    var want = {};
    (Array.isArray(ids) ? ids : []).slice(0, 200).forEach(function(id) { want[String(id)] = true; });
    var sheet = aceHubSheet_(ACE_WORK_SHEETS.NOTIFICATIONS);
    if (sheet.getLastRow() < 2) return { marked: 0 };
    var data = sheet.getDataRange().getValues();
    var h = data[0].map(String);
    var cId = h.indexOf('NotificationID'), cType = h.indexOf('RecipientType'), cKey = h.indexOf('RecipientKey'), cSt = h.indexOf('Status'), cRead = h.indexOf('ReadAt');
    var now = nowText_();
    var marked = 0;
    for (var i = 1; i < data.length; i++) {
      if (aceWorkText_(data[i][cType]) !== actor.type || aceWorkText_(data[i][cKey]) !== key || aceWorkText_(data[i][cSt]) !== 'UNREAD') continue;
      if (!all && !want[aceWorkText_(data[i][cId])]) continue;
      sheet.getRange(i + 1, cSt + 1).setValue('READ');
      sheet.getRange(i + 1, cRead + 1).setValue(now);
      marked++;
    }
    if (marked) bumpDataVersion_();
    return { marked: marked };
  });
}

/* ----------------------------- Announcements ----------------------------- */

function aceWorkListAnnouncements(clientUser) {
  return aceWorkRun_(clientUser, 'notif.announce', function() {
    var acks = aceWorkAcks_();
    return { items: aceWorkAnnouncements_().reverse().map(function(a) {
      var list = acks.filter(function(k) { return k.announcementId === a.announcementId; });
      a.ackCount = list.length;
      a.acks = list.slice(-200).map(function(k) { return { name: k.userName, at: k.at }; });
      return a;
    }) };
  });
}

function aceWorkSaveAnnouncement(clientUser, input) {
  return aceWorkRun_(clientUser, 'notif.announce', function(actor, cid, ss) {
    var inp = input || {};
    var title = aceWorkCleanText_(inp.title, 140);
    var body = aceWorkCleanText_(inp.body, 3000);
    if (!title || !body) return aceHubFail_('BAD_INPUT', 'กรุณาระบุหัวข้อและเนื้อหาประกาศ');
    var audience = String(inp.audience || 'ALL');
    if (['ALL', 'ADMINS', 'EMPLOYEES'].indexOf(audience) < 0 && audience.indexOf('TEAM:') !== 0) return aceHubFail_('BAD_INPUT', 'กลุ่มผู้รับไม่ถูกต้อง');
    if (audience.indexOf('TEAM:') === 0) audience = 'TEAM:' + aceWorkCleanText_(audience.slice(5), 60);
    var expires = String(inp.expiresAt || '');
    if (expires && !aceWorkValidDate_(expires)) return aceHubFail_('BAD_INPUT', 'วันหมดอายุไม่ถูกต้อง');
    return aceWorkWithLock_(function() {
      var id = aceWorkNewId_('AN');
      var now = nowText_();
      aceHubAppendRows_(ACE_WORK_SHEETS.ANNOUNCEMENTS, [{ AnnouncementID: id, Title: title, Body: body, Audience: audience, RequireAck: inp.requireAck ? 'TRUE' : 'FALSE',
        Status: 'PUBLISHED', PublishedAt: now, PublishedBy: actor.name, ExpiresAt: expires, UpdatedAt: now }]);
      aceHubAudit_(aceWorkAuditActor_(actor), 'ANNOUNCEMENT_PUBLISH', 'Announcement', id, { audience: audience, requireAck: !!inp.requireAck }, cid);
      if (typeof aceLineAnnouncement_ === 'function') aceLineAnnouncement_(audience, title, body);
      return { announcementId: id };
    });
  });
}

function aceWorkArchiveAnnouncement(clientUser, announcementId) {
  return aceWorkRun_(clientUser, 'notif.announce', function(actor, cid) {
    var a = aceWorkAnnouncements_().filter(function(x) { return x.announcementId === String(announcementId || ''); })[0];
    if (!a) return aceHubFail_('NOT_FOUND', 'ไม่พบประกาศนี้');
    aceHubUpdateById_(ACE_WORK_SHEETS.ANNOUNCEMENTS, 'AnnouncementID', a.announcementId, { Status: 'ARCHIVED', UpdatedAt: nowText_() });
    aceHubAudit_(aceWorkAuditActor_(actor), 'ANNOUNCEMENT_ARCHIVE', 'Announcement', a.announcementId, {}, cid);
    return { announcementId: a.announcementId, status: 'ARCHIVED' };
  });
}

function aceWorkAckAnnouncement(clientUser, announcementId) {
  return aceWorkRun_(clientUser, 'notif.self', function(actor, cid) {
    var a = aceWorkAnnouncements_().filter(function(x) { return x.announcementId === String(announcementId || ''); })[0];
    if (!a || a.status !== 'PUBLISHED' || !aceWorkAudienceMatch_(a.audience, { type: actor.type, team: actor.team })) return aceHubFail_('NOT_FOUND', 'ไม่พบประกาศนี้');
    var readerKey = aceWorkReaderKey_(actor);
    return aceWorkWithLock_(function() {
      var done = aceWorkAcks_().some(function(k) { return k.announcementId === a.announcementId && k.userKey === readerKey; });
      if (!done) aceHubAppendRows_(ACE_WORK_SHEETS.ACKS, [{ AckID: aceWorkNewId_('AK'), AnnouncementID: a.announcementId, UserKey: readerKey, UserName: actor.name + (actor.team ? ' (' + actor.team + ')' : ''), At: nowText_() }]);
      return { announcementId: a.announcementId, acknowledged: true, already: done };
    });
  });
}

/* ------------------------------ Settings ------------------------------ */

function aceWorkSaveSettings(clientUser, input) {
  return aceWorkRun_(clientUser, 'work.settings', function(actor, cid) {
    var inp = input || {};
    var clean = {};
    Object.keys(ACE_WORK_DEFAULT_SETTINGS).forEach(function(k) { if (typeof inp[k] === 'boolean') clean[k] = inp[k]; });
    var before = aceWorkSettings_();
    PropertiesService.getScriptProperties().setProperty(ACE_WORK_SETTINGS_KEY, JSON.stringify(Object.assign({}, aceHubReadJsonProp_(ACE_WORK_SETTINGS_KEY, {}), clean)));
    bumpDataVersion_();
    aceHubAudit_(aceWorkAuditActor_(actor), 'WORK_SETTINGS_SAVE', 'Settings', ACE_WORK_SETTINGS_KEY, { before: before, after: aceWorkSettings_() }, cid);
    return { settings: aceWorkSettings_() };
  });
}

function aceWorkSetFlag(clientUser, value) {
  return aceWorkRun_(clientUser, 'hub.flags', function(actor, cid) {
    var v = value === true ? true : (Array.isArray(value) ? value.map(function(x) { return String(x).trim(); }).filter(Boolean).slice(0, 100) : false);
    var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
    var before = flags.hr;
    flags.hr = v;
    PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
    bumpDataVersion_();
    aceHubAudit_(aceWorkAuditActor_(actor), 'HUB_FLAG_SET', 'FeatureFlag', 'hr', { before: before, after: v }, cid);
    return { flag: aceHubFlags_().hr };
  }, { ignoreFlag: true });
}

/* ------------------------------ Page include ------------------------------ */

function aceWorkClientInclude_() {
  try {
    if (!aceHubFlagAnyOn_('hr')) return '';
    return HtmlService.createHtmlOutputFromFile('AceWorkUI').getContent();
  } catch (e) {
    return '';
  }
}

/* --------------------- Owner functions (run in the editor) --------------------- */

// Non-destructive, idempotent: creates only missing ACE_* sheets of this module and turns it on.
// Pass usernames / stage names for a pilot, e.g. aceSetupWork(['admin']).
function aceSetupWork(pilotNames) {
  aceWorkInit_();
  var ss = getDatabase();
  var created = [];
  Object.keys(ACE_WORK_HEADERS).forEach(function(name) {
    var existed = !!ss.getSheetByName(name);
    ensureSheetWithHeaders_(ss, name, ACE_WORK_HEADERS[name]);
    if (!existed) created.push(name);
  });
  ensureSheetWithHeaders_(ss, ACE_HUB_SHEETS.AUDIT, ACE_HUB_HEADERS[ACE_HUB_SHEETS.AUDIT]);
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.hr = Array.isArray(pilotNames) && pilotNames.length ? pilotNames.map(String) : true;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_WORK_SETUP', '', 'เปิดระบบคำขอ & แจ้งเตือน ' + ACE_WORK_VERSION + ' สร้างชีต: ' + (created.join(', ') || 'มีครบแล้ว'));
  var msg = 'ACE คำขอ & แจ้งเตือน ' + ACE_WORK_VERSION + ' เปิดใช้งานแล้ว (' + (flags.hr === true ? 'ผู้ดูแลและพนักงานทุกคน' : 'เฉพาะ ' + flags.hr.join(', ')) + '). ชีตใหม่: ' + (created.join(', ') || 'ไม่มี (มีครบแล้ว)');
  console.log(msg);
  return msg;
}

function aceDisableWork() {
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.hr = false;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_WORK_DISABLE', '', 'ปิดระบบคำขอ & แจ้งเตือน (ข้อมูลในชีต ACE_* ยังอยู่ครบ)');
  console.log('ระบบคำขอ & แจ้งเตือนปิดแล้ว หน้าเว็บกลับเป็นแบบเดิมหลังรีเฟรช');
  return 'disabled';
}

// Checks the approval rules in the editor (QA27 double approve / stale version, self-approval).
function aceWorkSelfTest() {
  var req = { requestId: 'T', status: 'SUBMITTED', requesterKey: 'EMP1', version: 1, currentStep: 0, stepApprovals: {},
    steps: [{ name: 'A', approverType: 'ROLE', approvers: ['Admin'], mode: 'ANY' }, { name: 'B', approverType: 'ROLE', approvers: ['Super Admin'], mode: 'ANY' }] };
  var a = { type: 'ADMIN', key: 'ADMIN:a', username: 'a', role: 'Admin' };
  var s = { type: 'ADMIN', key: 'ADMIN:s', username: 's', role: 'Super Admin' };
  var r1 = aceWorkDecide_(req, a, 'APPROVE', '', 1, { today: '2026-12-20' });
  var stale = aceWorkDecide_(req, a, 'APPROVE', '', 0, { today: '2026-12-20' });
  var self = aceWorkDecide_({ requestId: 'T2', status: 'SUBMITTED', requesterKey: 'ADMIN:a', version: 1, currentStep: 0, stepApprovals: {}, steps: req.steps }, a, 'APPROVE', '', 1, { today: '2026-12-20' });
  var after = Object.assign({}, req, { status: r1.patch.status, currentStep: r1.patch.currentStep, stepApprovals: r1.patch.stepApprovals, version: r1.patch.version });
  var wrong = aceWorkDecide_(after, a, 'APPROVE', '', after.version, { today: '2026-12-20' });
  var r2 = aceWorkDecide_(after, s, 'APPROVE', '', after.version, { today: '2026-12-20' });
  var ok = r1.patch && r1.patch.status === 'IN_REVIEW' && stale.error.code === 'STALE_VERSION' && self.error.code === 'SELF_APPROVAL' && wrong.error && r2.patch.status === 'APPROVED';
  var msg = (ok ? 'PASS' : 'FAIL') + ' QA27: step1 ' + (r1.patch ? r1.patch.status : r1.error.code) + ', stale ' + stale.error.code + ', self ' + self.error.code + ', step2 by Admin ' + (wrong.error ? wrong.error.code : 'allowed') + ', step2 by Super Admin ' + (r2.patch ? r2.patch.status : r2.error.code);
  console.log(msg);
  return msg;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { aceWorkDecide_: aceWorkDecide_, aceWorkCanTransition_: aceWorkCanTransition_, aceWorkCleanSteps_: aceWorkCleanSteps_, aceWorkActiveFlow_: aceWorkActiveFlow_,
    aceWorkActingAs_: aceWorkActingAs_, aceWorkStepComplete_: aceWorkStepComplete_, aceWorkValidatePayload_: aceWorkValidatePayload_, aceWorkAudienceMatch_: aceWorkAudienceMatch_,
    aceWorkQualifies_: aceWorkQualifies_, ACE_WORK_DEFAULT_FLOWS: ACE_WORK_DEFAULT_FLOWS };
}
