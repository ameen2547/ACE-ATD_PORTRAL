/**
 * ============================================================================
 * ACE WORK ATTENDANCE | HR desk: today's page, employee documents, onboarding / leaving checklists (docs/HR_APP.md)
 *
 * - getHrHome lists what waits for HR today. It only counts and points; every action stays on its own page.
 * - Documents go to a private Drive folder that is never shared by link. They are opened through openEmployeeDocument, which
 *   checks the account and writes who opened which file to System_Logs.
 * - A document may also be only a date (no file), so a contract end is warned about even when the paper is kept elsewhere.
 * - Everything here is for HR, Admin and Super Admin. Recruitment-only accounts get just the recruitment part of the first page.
 * ============================================================================
 */
var ACE_HR_DOCS_ = 'ACE_HR_DOCS';
var ACE_HR_DOC_HEADERS_ = ['DocID', 'EmployeeID', 'StageName', 'Type', 'Title', 'ExpiresOn', 'DriveId', 'Mime', 'Size', 'Status', 'CreatedAt', 'CreatedBy', 'RemovedAt', 'RemovedBy'];
var ACE_HR_CHECKS_ = 'ACE_HR_CHECKS';
var ACE_HR_CHECK_HEADERS_ = ['CheckID', 'EmployeeID', 'StageName', 'Kind', 'Items', 'Status', 'CreatedAt', 'CreatedBy', 'DoneAt'];
var ACE_HR_DOC_TYPES_ = { CONTRACT: 'สัญญาจ้าง', ID_CARD: 'สำเนาบัตรประชาชน', HOUSE: 'สำเนาทะเบียนบ้าน', CERT: 'วุฒิหรือใบรับรอง', RESIGN: 'ใบลาออก', OTHER: 'อื่น ๆ' };
var ACE_HR_DOC_MIME_ = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
var ACE_HR_DOC_MAX_ = 5 * 1024 * 1024;
var ACE_HR_FOLDER_KEY_ = 'ACE_HR_FOLDER_ID';
var ACE_HR_WARN_DAYS_ = 30;
var ACE_HR_LISTS_ = { ON: 'เข้างาน', OFF: 'ลาออก' };
var ACE_HR_TEMPLATES_KEY_ = 'ACE_HR_CHECK_TEMPLATES';
var ACE_HR_TEMPLATES_ = {
  ON: ['เซ็นสัญญาจ้าง', 'รับสำเนาบัตรประชาชน', 'แจ้งรหัสเข้าระบบ', 'เชื่อม LINE รับแจ้งเตือน', 'รับชุดและอุปกรณ์', 'แนะนำทีมและตารางงาน'],
  OFF: ['รับใบลาออก', 'ส่งต่องาน', 'คืนชุดและอุปกรณ์', 'ส่งเรื่องค่าจ้างงวดสุดท้าย', 'ปรับสถานะเป็นพ้นสภาพ']
};

/* ------------------------------ Reading ------------------------------ */

function aceHrRows_(name) { var sheet = getDatabase().getSheetByName(name); return sheet ? sheetObjects_(sheet) : []; }
function aceHrCell_(v) { return hrText_(v).replace(/^'/, ''); }

function aceHrDocs_() {
  return aceHrRows_(ACE_HR_DOCS_).map(function(r) {
    return { row: r._row, docId: aceHrCell_(r.DocID), employeeId: aceHrCell_(r.EmployeeID), stgeName: aceHrCell_(r.StageName), type: aceHrCell_(r.Type), title: aceHrCell_(r.Title), expiresOn: hrDateText_(r.ExpiresOn),
      driveId: aceHrCell_(r.DriveId), mime: aceHrCell_(r.Mime), size: Number(aceHrCell_(r.Size)) || 0, status: aceHrCell_(r.Status), createdAt: aceHrCell_(r.CreatedAt), createdBy: aceHrCell_(r.CreatedBy) };
  }).filter(function(d) { return d.docId && d.status === 'ACTIVE'; });
}

function aceHrChecks_() {
  return aceHrRows_(ACE_HR_CHECKS_).map(function(r) {
    var items = [];
    try { items = JSON.parse(aceHrCell_(r.Items)) || []; } catch (e) {}
    return { row: r._row, checkId: aceHrCell_(r.CheckID), employeeId: aceHrCell_(r.EmployeeID), stgeName: aceHrCell_(r.StageName), kind: aceHrCell_(r.Kind), items: items, status: aceHrCell_(r.Status),
      createdAt: aceHrCell_(r.CreatedAt), createdBy: aceHrCell_(r.CreatedBy), doneAt: aceHrCell_(r.DoneAt) };
  }).filter(function(c) { return c.checkId && c.status !== 'CANCELLED'; });
}

function aceHrTemplates_() {
  var saved = readJsonProp_(PropertiesService.getScriptProperties(), ACE_HR_TEMPLATES_KEY_, {}) || {}, out = {};
  Object.keys(ACE_HR_LISTS_).forEach(function(k) { out[k] = Array.isArray(saved[k]) && saved[k].length ? saved[k].map(String) : ACE_HR_TEMPLATES_[k]; });
  return out;
}

function aceHrSet_(name, headers, row, patch) {
  var sheet = getDatabase().getSheetByName(name);
  Object.keys(patch).forEach(function(k) { sheet.getRange(row, headers.indexOf(k) + 1).setNumberFormat('@').setValue(safeImportCellText_(String(patch[k]))); });
  bumpDataVersion_();
}

function aceHrSame_(a, b) { return String(a || '').toUpperCase() === String(b || '').toUpperCase(); }

/* ------------------------------ Today ------------------------------ */

// Ends that are near or already past, for people who still work here. Only the newest document of a type counts, so a
// renewed contract stops the warning about the old one.
function aceHrDue_(ss) {
  var today = todayKey_(), until = addDaysToKey_(today, ACE_HR_WARN_DAYS_), out = [], newest = {};
  aceHrDocs_().forEach(function(d) { newest[d.employeeId.toUpperCase() + '|' + d.type + (d.type === 'OTHER' ? '|' + d.title : '')] = d; });
  var docs = Object.keys(newest).map(function(k) { return newest[k]; }).filter(function(d) { return d.expiresOn && d.expiresOn <= until; });
  var profiles = readEmployeeProfiles_(ss), roster = readRosterProfileData_(ss);
  readActiveRoster_(ss).forEach(function(p) {
    var id = hrText_(p.employeeId).toUpperCase();
    if (!id) return;
    var add = function(what, date) { out.push({ employeeId: p.employeeId, stgeName: p.stgeName, team: p.team, what: what, date: date, overdue: date < today }); };
    docs.forEach(function(d) { if (aceHrSame_(d.employeeId, id)) add((d.type === 'OTHER' ? d.title || 'เอกสาร' : ACE_HR_DOC_TYPES_[d.type] || 'เอกสาร') + 'หมดอายุ', d.expiresOn); });
    var file = mergedProfile_(profiles[id] || null, roster[id] || null);
    // Old probation dates stay in the file for good, so only the last two weeks are still worth a reminder.
    if (file && file.probationEnd && file.probationEnd <= until && file.probationEnd >= addDaysToKey_(today, -14)) add('ครบทดลองงาน', file.probationEnd);
  });
  return out.sort(function(a, b) { return a.date.localeCompare(b.date); });
}

function aceHrRecruitToday_(session) {
  if (typeof aceOpsPermsFor_ !== 'function' || !aceOpsFlagOn_(session) || aceOpsPermsFor_(session).indexOf('ops.recruit') < 0) return null;
  aceOpsInit_();
  var now = aceApplyNow_(), today = now.slice(0, 10), week = addDaysToKey_(today, 7), month = addDaysToKey_(today, -30);
  var list = aceOpsCandidates_().filter(function(c) { return !c.purgedAt; });
  var n = function(fn) { return list.filter(fn).length; };
  var waiting = function(c) { return c.stage === 'APPLIED' || c.stage === 'SCREENING'; };
  var canHire = aceOpsPermsFor_(session).indexOf('ops.recruit.decide') >= 0;
  var brief = function(c) { return { candidateId: c.candidateId, name: c.name, stageName: c.stageName, position: c.position, at: c.auditionAt }; };
  return {
    ready: n(function(c) { return waiting(c) && !aceApplyFollow_(c); }), files: n(function(c) { return aceApplyFollow_(c) === 'FILES'; }), nochat: n(function(c) { return aceApplyFollow_(c) === 'NOCHAT'; }),
    picking: n(function(c) { return aceApplySlotsOpen_(c).length > 0 && !c.audition.declinedAt; }),
    // Said "none of these times", or let every offered time pass.
    renew: n(function(c) { return c.stage === 'AUDITION' && !c.auditionAt && !!c.audition.offerId && (!!c.audition.declinedAt || !aceApplySlotsOpen_(c).length); }),
    toScore: n(function(c) { return c.stage === 'AUDITION' && c.auditionAt && c.auditionAt < now; }), decide: canHire ? n(function(c) { return c.stage === 'EVALUATED'; }) : 0,
    toRoster: canHire ? list.filter(function(c) { return c.stage === 'HIRED' && !c.employeeId && c.decisionAt.slice(0, 10) >= month; }).slice(0, 10).map(brief) : [],
    auditions: list.filter(function(c) { return c.stage === 'AUDITION' && c.auditionAt >= today && c.auditionAt.slice(0, 10) <= week; }).sort(function(a, b) { return a.auditionAt.localeCompare(b.auditionAt); }).slice(0, 12).map(brief)
  };
}

function getHrHome(currentUser) {
  var session = getAuthenticatedSession_(currentUser);
  var staff = isAuthorizedUser_(currentUser, 'HR');
  if (!session || session.userType !== 'Admin' || (!staff && !isHrRole_(session.role))) return { success: false, message: 'ไม่มีสิทธิ์ดูข้อมูล' };
  try {
    var out = { success: true, today: todayKey_(), staff: !!staff, recruit: aceHrRecruitToday_(session) };
    if (!staff) return out;
    var ss = getDatabase(), todo = getAdminTodo(currentUser);
    if (!todo.success) return todo;
    out.counts = todo.counts;
    out.waiting = todo.items.slice(0, 8);
    out.due = aceHrDue_(ss).slice(0, 30);
    out.checks = aceHrChecks_().filter(function(c) { return c.status === 'OPEN'; }).slice(-20).map(function(c) {
      return { employeeId: c.employeeId, stgeName: c.stgeName, kind: c.kind, label: ACE_HR_LISTS_[c.kind], done: c.items.filter(function(i) { return i.done; }).length, total: c.items.length, next: (c.items.filter(function(i) { return !i.done; })[0] || {}).text || '' };
    });
    return out;
  } catch (e) { return { success: false, message: 'โหลดหน้าวันนี้ไม่สำเร็จ: ' + (e && e.message ? e.message : e) }; }
}

/* ------------------------------ Documents and checklists of one employee ------------------------------ */

function aceHrPaperwork_(ss, member) {
  var today = todayKey_();
  var out = { success: true, types: ACE_HR_DOC_TYPES_, lists: ACE_HR_LISTS_, maxMb: ACE_HR_DOC_MAX_ / 1048576, borrowed: [],
    docs: aceHrDocs_().filter(function(d) { return aceHrSame_(d.employeeId, member.employeeId); }).reverse().map(function(d) {
      return { docId: d.docId, type: d.type, label: ACE_HR_DOC_TYPES_[d.type] || d.type, title: d.title, expiresOn: d.expiresOn, expired: !!d.expiresOn && d.expiresOn < today, hasFile: !!d.driveId, mime: d.mime, size: d.size, createdAt: d.createdAt, createdBy: d.createdBy };
    }),
    checks: aceHrChecks_().filter(function(c) { return aceHrSame_(c.employeeId, member.employeeId); }).reverse().map(function(c) {
      return { checkId: c.checkId, kind: c.kind, label: ACE_HR_LISTS_[c.kind], items: c.items, status: c.status, createdAt: c.createdAt, createdBy: c.createdBy, doneAt: c.doneAt };
    }) };
  // Uniforms and equipment still with this person (AceOps.gs), for the leaving checklist.
  if (typeof aceOpsBookings_ === 'function') {
    var key = aceHubPersonId_(member), names = {};
    var mine = aceOpsBookings_().filter(function(b) { return b.status === 'CHECKED_OUT' && b.personKey === key; });
    if (mine.length) aceOpsItems_().forEach(function(i) { names[i.itemId] = i.name + (i.size ? ' ไซซ์ ' + i.size : ''); });
    out.borrowed = mine.map(function(b) { return { name: names[b.itemId] || b.itemId, qty: b.qty, endDate: b.endDate }; });
  }
  return out;
}

// Runs fn(admin, member, ss) for an HR account and an existing employee, under the script lock when it writes.
function aceHrFor_(currentUser, employeeId, write, fn) {
  var admin = isAuthorizedUser_(currentUser, 'HR');
  if (!admin) return { success: false, message: 'ไม่มีสิทธิ์ดำเนินการนี้' };
  var lock = write ? LockService.getScriptLock() : null;
  if (lock && !lock.tryLock(20000)) return { success: false, message: 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่' };
  try {
    var ss = getDatabase(), member = findRosterMemberById_(ss, employeeId);
    if (!member) return { success: false, message: 'ไม่พบพนักงานคนนี้ กรุณาโหลดรายชื่อใหม่' };
    var out = fn(admin, member, ss);
    return out || aceHrPaperwork_(ss, member);
  } catch (e) {
    console.error('ACE HR desk: ' + (e && e.stack ? e.stack : e));
    return { success: false, message: 'ทำรายการไม่สำเร็จ: ' + (e && e.message ? e.message : e) };
  } finally { if (lock) lock.releaseLock(); }
}

function getEmployeePaperwork(currentUser, employeeId) { return aceHrFor_(currentUser, employeeId, false, function() { return null; }); }

function aceHrFolder_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty(ACE_HR_FOLDER_KEY_);
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var made = DriveApp.createFolder('ACE Employee Documents');
  p.setProperty(ACE_HR_FOLDER_KEY_, made.getId());
  return made;
}

// The type is decided by the first bytes, not by what the browser says.
function aceHrMime_(b) {
  var is = function(list) { return list.every(function(v, i) { return (b[i] & 255) === v; }); };
  return is([37, 80, 68, 70]) ? 'application/pdf' : is([255, 216, 255]) ? 'image/jpeg' : is([137, 80, 78, 71]) ? 'image/png' : '';
}

// input: { type, title, expiresOn, data } where data is the file as base64, or '' to keep only the date.
function saveEmployeeDocument(currentUser, employeeId, input, clientIp) {
  return aceHrFor_(currentUser, employeeId, true, function(admin, member, ss) {
    var x = input || {}, bad = function(message) { return { success: false, message: message }; };
    if (!Object.prototype.hasOwnProperty.call(ACE_HR_DOC_TYPES_, x.type)) return bad('กรุณาเลือกประเภทเอกสาร');
    var title = hrText_(x.title).slice(0, 120), expires = hrText_(x.expiresOn), data = String(x.data || '');
    if (x.type === 'OTHER' && !title) return bad('กรุณาตั้งชื่อเอกสาร');
    if (expires && (hrDateText_(expires) !== expires || !normalizeImportDate_(expires))) return bad('วันหมดอายุไม่ถูกต้อง');
    if (!data && !expires) return bad('เลือกไฟล์ หรือใส่วันหมดอายุอย่างน้อยหนึ่งอย่าง');
    if (data.length > Math.ceil(ACE_HR_DOC_MAX_ / 3) * 4) return bad('ไฟล์ใหญ่เกิน ' + ACE_HR_DOC_MAX_ / 1048576 + ' MB');
    var saved = null, mime = '', size = 0, id = 'HD' + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
    if (data) {
      var bytes;
      try { bytes = Utilities.base64Decode(data); } catch (e) { return bad('อ่านไฟล์ไม่ได้ กรุณาเลือกใหม่'); }
      mime = aceHrMime_(bytes); size = bytes.length;
      if (!mime) return bad('รองรับเฉพาะ PDF, JPG และ PNG');
      saved = aceHrFolder_().createFile(Utilities.newBlob(bytes, mime, member.employeeId + '-' + x.type + '-' + id + '.' + ACE_HR_DOC_MIME_[mime]));
    }
    try {
      appendTextRow_(ensureSheetWithHeaders_(ss, ACE_HR_DOCS_, ACE_HR_DOC_HEADERS_), [id, member.employeeId, member.stgeName, x.type, title, expires, saved ? saved.getId() : '', mime, size, 'ACTIVE', nowText_(), admin.name || admin.username, '', '']);
    } catch (e) { if (saved) saved.setTrashed(true); throw e; }
    logSystemAction_('Admin', admin.name || admin.username, 'HR_DOCUMENT_ADDED', clientIp, ACE_HR_DOC_TYPES_[x.type] + ' ของ ' + member.stgeName + ' (' + member.employeeId + ')');
    return null;
  });
}

function aceHrDoc_(member, docId) { return aceHrDocs_().filter(function(d) { return d.docId === String(docId || '') && aceHrSame_(d.employeeId, member.employeeId); })[0] || null; }

function openEmployeeDocument(currentUser, employeeId, docId, clientIp) {
  return aceHrFor_(currentUser, employeeId, false, function(admin, member) {
    var d = aceHrDoc_(member, docId);
    if (!d || !d.driveId) return { success: false, message: 'ไม่พบไฟล์นี้' };
    var bytes = DriveApp.getFileById(d.driveId).getBlob().getBytes();
    logSystemAction_('Admin', admin.name || admin.username, 'HR_DOCUMENT_OPENED', clientIp, (ACE_HR_DOC_TYPES_[d.type] || d.type) + ' ของ ' + member.stgeName + ' (' + member.employeeId + ')');
    return { success: true, mime: d.mime, data: Utilities.base64Encode(bytes) };
  });
}

// The file goes to the Drive trash (30 days), the row stays as a record of who removed it.
function removeEmployeeDocument(currentUser, employeeId, docId, clientIp) {
  return aceHrFor_(currentUser, employeeId, true, function(admin, member) {
    var d = aceHrDoc_(member, docId);
    if (!d) return { success: false, message: 'ไม่พบเอกสารนี้' };
    if (d.driveId) { try { DriveApp.getFileById(d.driveId).setTrashed(true); } catch (e) { return { success: false, message: 'ย้ายไฟล์ไปถังขยะไม่สำเร็จ กรุณาลองใหม่' }; } }
    aceHrSet_(ACE_HR_DOCS_, ACE_HR_DOC_HEADERS_, d.row, { Status: 'REMOVED', RemovedAt: nowText_(), RemovedBy: admin.name || admin.username });
    logSystemAction_('Admin', admin.name || admin.username, 'HR_DOCUMENT_REMOVED', clientIp, (ACE_HR_DOC_TYPES_[d.type] || d.type) + ' ของ ' + member.stgeName + ' (' + member.employeeId + ')');
    return null;
  });
}

// Starts a list from the standard one; does nothing when the person already has one of that kind open.
function aceHrStartList_(member, kind, by) {
  if (aceHrChecks_().some(function(c) { return aceHrSame_(c.employeeId, member.employeeId) && c.kind === kind && c.status === 'OPEN'; })) return false;
  var items = aceHrTemplates_()[kind].map(function(t, i) { return { id: 'i' + (i + 1), text: t, done: false, at: '', by: '' }; });
  appendTextRow_(ensureSheetWithHeaders_(getDatabase(), ACE_HR_CHECKS_, ACE_HR_CHECK_HEADERS_), ['HC' + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase(), member.employeeId, member.stgeName, kind, JSON.stringify(items), 'OPEN', nowText_(), by, '']);
  return true;
}

// input: { action: 'START', kind } or { action: 'TICK' | 'ADD' | 'REMOVE' | 'TEMPLATE' | 'CANCEL', checkId, itemId, done, text }.
function updateEmployeeChecklist(currentUser, employeeId, input, clientIp) {
  return aceHrFor_(currentUser, employeeId, true, function(admin, member) {
    var x = input || {}, by = admin.name || admin.username, bad = function(message) { return { success: false, message: message }; };
    var log = function(action, text) { logSystemAction_('Admin', by, action, clientIp, text + ' ' + member.stgeName + ' (' + member.employeeId + ')'); };
    if (x.action === 'START') {
      if (!Object.prototype.hasOwnProperty.call(ACE_HR_LISTS_, x.kind)) return bad('ประเภทเช็กลิสต์ไม่ถูกต้อง');
      if (!aceHrStartList_(member, x.kind, by)) return bad('มีเช็กลิสต์นี้เปิดอยู่แล้ว');
      log('HR_CHECKLIST_STARTED', 'เช็กลิสต์' + ACE_HR_LISTS_[x.kind]);
      return null;
    }
    var c = aceHrChecks_().filter(function(y) { return y.checkId === String(x.checkId || '') && aceHrSame_(y.employeeId, member.employeeId); })[0];
    if (!c) return bad('ไม่พบเช็กลิสต์นี้');
    var items = c.items, hit = items.filter(function(i) { return i.id === x.itemId; })[0];
    if (x.action === 'CANCEL') {
      aceHrSet_(ACE_HR_CHECKS_, ACE_HR_CHECK_HEADERS_, c.row, { Status: 'CANCELLED' });
      log('HR_CHECKLIST_CANCELLED', 'เช็กลิสต์' + ACE_HR_LISTS_[c.kind]);
      return null;
    }
    if (x.action === 'TEMPLATE') {
      if (!items.length) return bad('ยังไม่มีรายการ');
      var all = aceHrTemplates_();
      all[c.kind] = items.map(function(i) { return i.text; });
      PropertiesService.getScriptProperties().setProperty(ACE_HR_TEMPLATES_KEY_, JSON.stringify(all));
      log('HR_CHECKLIST_TEMPLATE', 'ตั้งชุดมาตรฐาน' + ACE_HR_LISTS_[c.kind] + ' จากของ');
      return null;
    }
    if (x.action === 'ADD') {
      var text = hrText_(x.text).replace(/\s+/g, ' ').slice(0, 120);
      if (!text) return bad('กรุณาพิมพ์รายการ');
      if (items.length >= 25) return bad('ใส่ได้ไม่เกิน 25 รายการ');
      items.push({ id: 'i' + (items.reduce(function(m, i) { return Math.max(m, Number(String(i.id).slice(1)) || 0); }, 0) + 1), text: text, done: false, at: '', by: '' });
    } else if (x.action === 'REMOVE' && hit) items = items.filter(function(i) { return i !== hit; });
    else if (x.action === 'TICK' && hit) { hit.done = x.done === true; hit.at = hit.done ? nowText_() : ''; hit.by = hit.done ? by : ''; }
    else return bad('ไม่พบรายการนี้');
    var done = items.length > 0 && items.every(function(i) { return i.done; });
    aceHrSet_(ACE_HR_CHECKS_, ACE_HR_CHECK_HEADERS_, c.row, { Items: JSON.stringify(items), Status: done ? 'DONE' : 'OPEN', DoneAt: done ? nowText_() : '' });
    return null;
  });
}
