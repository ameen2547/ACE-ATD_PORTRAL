/**
 * =====================================================================================
 * ACE OPERATIONS HUB — LINE Official Account module
 * Backend Script: AceLine.gs (a separate file next to Code.gs and the other Ace*.gs files)
 * =====================================================================================
 *
 * What it does
 * - Each employee (and each admin) links their own LINE account to their portal account:
 *   the portal shows a one-time 6-digit code, the person sends it to the company LINE OA,
 *   and the webhook (doPost below) stores the pairing in ACE_LINE_LINKS.
 * - Personal notifications go only to that person's LINE: leave / OT / time-correction results,
 *   everything the notification centre sends (requests, warning letters, queue schedule,
 *   payslips, announcements), and admin alerts (new requests, daily summary) to linked admins.
 * - In the LINE chat a linked person can type commands (เมนู, เวลา, ลา, OT, สรุป …). Those answers
 *   use the free Reply API, so they never use the monthly push quota.
 * - Admins see a summary of everything: who is linked, every message sent / received / failed,
 *   the LINE quota, and can send a message to one person, a team or everyone linked.
 *
 * Rules this module follows
 * - It never renames, rewrites or deletes an existing sheet, column, function or trigger.
 *   It only adds ACE_LINE_* sheets and one-line hooks in Code.gs / AceWork.gs that do nothing
 *   while this file is missing or the flag is off.
 * - Behind its own feature flag (ACE_HUB_FLAGS.line). Flag off: no page, no messages, webhook ignored.
 * - The channel access token lives only in Script Properties. It is never sent to the page
 *   and never written to a sheet or a log.
 * - Apps Script cannot read request headers, so the LINE signature cannot be checked here.
 *   Instead the webhook URL carries a long random key (?line=…); requests without it are ignored.
 *   The webhook never returns data in its HTTP answer; it only answers through the reply token,
 *   which LINE delivers to the real sender only.
 * - Notification texts never contain amounts or personal details (same rule as AceWork.gs).
 *
 * Setup (owner, once):
 *   1. LINE Developers console → your Messaging API channel → issue a long-lived channel access token.
 *   2. Portal → LINE OA → ตั้งค่า: paste the token and press "ตรวจสอบการเชื่อมต่อ"
 *      (or run aceLineSetToken('…') in the editor), then copy the Webhook URL shown there into
 *      the console, turn on "Use webhook", and turn off "Auto-reply messages" in LINE OA Manager.
 *   3. Run aceSetupLine in the editor (or turn the page on in ตั้งค่า). Pilot: aceSetupLine(['Meen']).
 * Rollback: run aceDisableLine (links and logs stay in the sheets).
 */

var ACE_LINE_VERSION = '1.1.0';
var ACE_LINE_API = 'https:\/\/api.line.me/v2/bot';
var ACE_LINE_TOKEN_KEY = 'LINE_CHANNEL_ACCESS_TOKEN';
var ACE_LINE_WEBHOOK_KEY = 'LINE_WEBHOOK_KEY';
var ACE_LINE_SETTINGS_KEY = 'ACE_LINE_SETTINGS';
var ACE_LINE_SHEETS = { LINKS: 'ACE_LINE_LINKS', LOG: 'ACE_LINE_LOG' };
var ACE_LINE_HEADERS = {
  ACE_LINE_LINKS: ['LinkID', 'RecipientType', 'RecipientKey', 'Name', 'Team', 'EmployeeID', 'LineUserId', 'LineName', 'Status', 'LinkedAt', 'UpdatedAt', 'UpdatedBy'],
  ACE_LINE_LOG: ['LogID', 'At', 'Direction', 'Kind', 'Event', 'RecipientType', 'RecipientKey', 'Name', 'LineUserId', 'Text', 'Status', 'Error', 'By']
};
var ACE_LINE_CODE_TTL_SEC = 900;
var ACE_LINE_MAX_TEXT = 4800;

// Which notifications go to LINE. Super Admin can change them on the settings tab.
var ACE_LINE_EVENTS = {
  LEAVE_DECIDED: 'ผลคำขอลา (อนุมัติ / ไม่อนุมัติ) ถึงพนักงาน',
  OT_DECIDED: 'ผลรายการ OT ถึงพนักงาน',
  CORRECTION_DECIDED: 'ผลคำขอแก้เวลา ถึงพนักงาน',
  WORK_NOTIFY: 'ศูนย์แจ้งเตือน: คำขอ หนังสือเตือน ตารางคิว สลิปเงินเดือน ประกาศ',
  ADMIN_ALERTS: 'แจ้งผู้ดูแลเมื่อมีคำขอใหม่ (ลา OT แก้เวลา) และสำรองข้อมูลไม่สำเร็จ',
  ADMIN_DIGEST: 'สรุปการลงเวลารายวัน ถึงผู้ดูแล',
  ADMIN_RECRUIT: 'มีผู้สมัครใหม่จากใบสมัครออนไลน์ ถึง HR และผู้มีสิทธิ์สรรหา (ไม่เกิน 20 ใบสมัครต่อวัน)',
  ADMIN_RECRUIT_STEP: 'ผู้สมัครส่งรูปและวิดีโอครบ หรือตอบนัดออดิชัน ถึง HR และผู้มีสิทธิ์สรรหา (ไม่เกิน 20 ครั้งต่อวัน)',
  ANNOUNCEMENT: 'ประกาศบริษัท ถึงกลุ่มผู้รับของประกาศ',
  SCHEDULE: 'ตารางคิว MC ที่เผยแพร่ ถึง MC แต่ละคน (เมื่อยังไม่เปิดระบบคำขอ & แจ้งเตือน)'
};
var ACE_LINE_DEFAULT_SETTINGS = {
  basicId: '',
  botName: '',
  events: { LEAVE_DECIDED: true, OT_DECIDED: true, CORRECTION_DECIDED: true, WORK_NOTIFY: true, ADMIN_ALERTS: true, ADMIN_DIGEST: false, ADMIN_RECRUIT: true, ADMIN_RECRUIT_STEP: true, ANNOUNCEMENT: true, SCHEDULE: true },
  incomingAck: true,
  adminApprove: true,       // admins may approve leave / OT / time corrections / requests with buttons in LINE
  employeeKpi: false,       // employees may see their own KPI (revenue) with the command "ยอด"
  richMenu: { employee: '', admin: '', imageBase: '' }
};
var ACE_LINE_PERMISSIONS = {
  'Super Admin': ['line.self', 'line.view', 'line.send', 'line.unlink', 'line.settings'],
  'Admin': ['line.self', 'line.view', 'line.send'],
  'HR': ['line.self'],
  'Recruiter': ['line.self'],
  'Employee': ['line.self']
};

/* ------------------------------ Basics ------------------------------ */

function aceLineInit_() { if (typeof aceHubRegisterHeaders_ === 'function') aceHubRegisterHeaders_(ACE_LINE_HEADERS); }
function aceLineLower_(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
function aceLineText_(v) { return String(v == null ? '' : v).replace(/^'/, ''); }
function aceLineClean_(v, max) { return String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max || 1000); }
function aceLineNewId_(prefix) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toUpperCase(); }
function aceLineProps_() { return PropertiesService.getScriptProperties(); }
function aceLineToken_() { try { return String(aceLineProps_().getProperty(ACE_LINE_TOKEN_KEY) || '').trim(); } catch (e) { return ''; } }
function aceLineConfigured_() { return aceLineToken_().length > 20; }

function aceLineSettings_() {
  var saved = typeof aceHubReadJsonProp_ === 'function' ? aceHubReadJsonProp_(ACE_LINE_SETTINGS_KEY, {}) : {};
  var s = JSON.parse(JSON.stringify(ACE_LINE_DEFAULT_SETTINGS));
  if (typeof saved.basicId === 'string') s.basicId = saved.basicId;
  if (typeof saved.botName === 'string') s.botName = saved.botName;
  if (typeof saved.incomingAck === 'boolean') s.incomingAck = saved.incomingAck;
  if (typeof saved.adminApprove === 'boolean') s.adminApprove = saved.adminApprove;
  if (typeof saved.employeeKpi === 'boolean') s.employeeKpi = saved.employeeKpi;
  if (saved.richMenu && typeof saved.richMenu === 'object') ['employee', 'admin', 'imageBase'].forEach(function(k) { if (typeof saved.richMenu[k] === 'string') s.richMenu[k] = saved.richMenu[k]; });
  Object.keys(s.events).forEach(function(k) { if (saved.events && typeof saved.events[k] === 'boolean') s.events[k] = saved.events[k]; });
  return s;
}

function aceLineSaveSettings_(patch) {
  var cur = aceLineSettings_();
  var next = Object.assign({}, cur, patch || {});
  next.events = Object.assign({}, cur.events, (patch && patch.events) || {});
  next.richMenu = Object.assign({}, cur.richMenu, (patch && patch.richMenu) || {});
  aceLineProps_().setProperty(ACE_LINE_SETTINGS_KEY, JSON.stringify(next));
  return aceLineSettings_();
}

function aceLineFlagRaw_() {
  var flags = typeof aceHubReadJsonProp_ === 'function' ? aceHubReadJsonProp_(typeof ACE_HUB_FLAGS_KEY !== 'undefined' ? ACE_HUB_FLAGS_KEY : 'ACE_HUB_FLAGS', {}) : {};
  var f = flags.line;
  return f === true ? true : (Array.isArray(f) ? f.map(String) : false);
}
function aceLineFlagAnyOn_() { var f = aceLineFlagRaw_(); return f === true || (Array.isArray(f) && f.length > 0); }
function aceLineFlagOn_(session) {
  var f = aceLineFlagRaw_();
  if (f === true) return true;
  if (!Array.isArray(f) || !session) return false;
  var names = [session.username, session.stgeName, session.employeeId, session.name].map(aceLineLower_).filter(Boolean);
  return f.some(function(u) { return names.indexOf(aceLineLower_(u)) >= 0; });
}

// Normalises a LINE basic ID ("@abc1234" or "abc1234") to "@abc1234"; '' when it is not one.
function aceLineNormalizeBasicId_(v) {
  var t = String(v || '').trim();
  if (!t) return '';
  if (t.charAt(0) !== '@') t = '@' + t;
  return /^@[A-Za-z0-9._-]{3,40}$/.test(t) ? t : '';
}

function aceLineAppUrl_() {
  try { if (typeof getDesktopInstallInfo === 'function') { var u = getDesktopInstallInfo().appUrl; if (u) return u; } } catch (e) {}
  try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; }
}

function aceLineWebhookKey_(create) {
  var p = aceLineProps_();
  var k = String(p.getProperty(ACE_LINE_WEBHOOK_KEY) || '');
  if (!k && create) {
    k = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    p.setProperty(ACE_LINE_WEBHOOK_KEY, k);
  }
  return k;
}

function aceLineWebhookUrl_() {
  var url = aceLineAppUrl_();
  return url ? url + '?line=' + aceLineWebhookKey_(true) : '';
}

function aceLineLinks_(basicId) {
  var b = aceLineNormalizeBasicId_(basicId);
  if (!b) return { addFriend: '', sendCode: '' };
  var enc = encodeURIComponent(b);
  return { addFriend: 'https:\/\/line.me/R/ti/p/' + enc, sendCode: 'https:\/\/line.me/R/oaMessage/' + enc + '/?' };
}

/* ------------------------------ Storage ------------------------------ */

function aceLineSheet_(name) { return ensureSheetWithHeaders_(getDatabase(), name, ACE_LINE_HEADERS[name]); }

function aceLineReadLinks_() {
  var sheet = getDatabase().getSheetByName(ACE_LINE_SHEETS.LINKS);
  if (!sheet) return [];
  return sheetObjects_(sheet).map(function(r) {
    return { row: r._row, linkId: aceLineText_(r.LinkID), type: aceLineText_(r.RecipientType), key: aceLineText_(r.RecipientKey), name: aceLineText_(r.Name),
      team: aceLineText_(r.Team), employeeId: aceLineText_(r.EmployeeID), lineUserId: aceLineText_(r.LineUserId), lineName: aceLineText_(r.LineName),
      status: aceLineText_(r.Status), linkedAt: aceLineText_(r.LinkedAt), updatedAt: aceLineText_(r.UpdatedAt), updatedBy: aceLineText_(r.UpdatedBy) };
  }).filter(function(l) { return l.linkId; });
}

// Links that may be used now. Staff links count only while the account still has the role it was linked with:
// 'ADMIN' = Admin / Super Admin, 'HR' = HR and recruitment-only accounts (recruitment alerts, no admin commands).
function aceLineActiveLinks_() {
  var links = aceLineReadLinks_().filter(function(l) { return l.status === 'ACTIVE' && /^U[0-9a-f]{32}$/i.test(l.lineUserId); });
  if (!links.some(function(l) { return l.type !== 'EMPLOYEE'; })) return links;
  var roles = aceLineStaffRoles_();
  return links.filter(function(l) { return l.type === 'EMPLOYEE' || aceLineStaffType_(roles[aceLineLower_(l.key)]) === l.type; });
}
function aceLineStaffRoles_() {
  var sheet = getDatabase().getSheetByName('Admin_Users'), out = {};
  if (sheet && sheet.getLastRow() >= 2) sheet.getDataRange().getValues().slice(1).forEach(function(r) { if (String(r[0] || '').trim()) out[aceLineLower_(r[0])] = String(r[3] || '').trim(); });
  return out;
}
function aceLineStaffType_(role) { return role === 'Admin' || role === 'Super Admin' ? 'ADMIN' : (isHrRole_(role) ? 'HR' : ''); }

function aceLineSetLink_(linkId, patch) {
  var sheet = aceLineSheet_(ACE_LINE_SHEETS.LINKS);
  var data = sheet.getDataRange().getValues();
  var head = data[0].map(String);
  var c = head.indexOf('LinkID');
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][c]) !== String(linkId)) continue;
    Object.keys(patch).forEach(function(k) {
      var col = head.indexOf(k);
      if (col < 0) return;
      var cell = sheet.getRange(i + 1, col + 1);
      cell.setNumberFormat('@');
      cell.setValue(safeImportCellText_(String(patch[k] == null ? '' : patch[k])));
    });
    return true;
  }
  return false;
}

function aceLineAppend_(name, rows) {
  if (!rows || !rows.length) return;
  var sheet = aceLineSheet_(name);
  var headers = ACE_LINE_HEADERS[name];
  var range = sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, headers.length);
  range.setNumberFormat('@');
  range.setValues(rows.map(function(r) { return headers.map(function(h) { var v = r[h]; return v === null || v === undefined ? '' : safeImportCellText_(String(v)); }); }));
}

// One log row per recipient and message. Never logs the token.
function aceLineLog_(entries) {
  try {
    aceLineAppend_(ACE_LINE_SHEETS.LOG, (entries || []).map(function(e) {
      return { LogID: aceLineNewId_('LG'), At: nowText_(), Direction: e.direction || 'OUT', Kind: e.kind || 'PUSH', Event: e.event || '', RecipientType: e.type || '',
        RecipientKey: e.key || '', Name: e.name || '', LineUserId: e.lineUserId || '', Text: aceLineClean_(e.text, 500), Status: e.status || '', Error: aceLineClean_(e.error, 200), By: e.by || '' };
    }));
  } catch (err) { try { console.warn('ACE LINE log failed: ' + err); } catch (ignore) {} }
}

function aceLineReadLog_() {
  var sheet = getDatabase().getSheetByName(ACE_LINE_SHEETS.LOG);
  if (!sheet) return [];
  return sheetObjects_(sheet).map(function(r) {
    return { id: aceLineText_(r.LogID), at: aceLineText_(r.At), direction: aceLineText_(r.Direction), kind: aceLineText_(r.Kind), event: aceLineText_(r.Event),
      type: aceLineText_(r.RecipientType), key: aceLineText_(r.RecipientKey), name: aceLineText_(r.Name), lineUserId: aceLineText_(r.LineUserId),
      text: aceLineText_(r.Text), status: aceLineText_(r.Status), error: aceLineText_(r.Error), by: aceLineText_(r.By) };
  }).filter(function(r) { return r.id; });
}

/* ------------------------------ LINE API ------------------------------ */

function aceLineApi_(method, path, payload, base) {
  var token = aceLineToken_();
  if (!token) return { ok: false, code: 0, error: 'ยังไม่ได้ตั้งค่า Channel access token' };
  var opts = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token } };
  if (payload && payload.getBytes) { opts.contentType = payload.getContentType() || 'image/png'; opts.payload = payload; }
  else if (payload) { opts.contentType = 'application/json; charset=UTF-8'; opts.payload = JSON.stringify(payload); }
  try {
    var res = UrlFetchApp.fetch((base || ACE_LINE_API) + path, opts);
    var code = res.getResponseCode();
    var body = {};
    try { body = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
    if (code >= 200 && code < 300) return { ok: true, code: code, data: body };
    return { ok: false, code: code, error: aceLineApiError_(code, body) };
  } catch (e) {
    return { ok: false, code: -1, error: 'เชื่อมต่อ LINE ไม่ได้: ' + String(e && e.message ? e.message : e).slice(0, 150) };
  }
}

function aceLineApiError_(code, body) {
  var msg = body && body.message ? String(body.message) : '';
  if (code === 401) return 'Token ไม่ถูกต้องหรือหมดอายุ (401)';
  if (code === 429 && /monthly limit/i.test(msg)) return 'โควตาข้อความของเดือนนี้หมดแล้ว (429)';
  if (code === 429) return 'ส่งถี่เกินไป ลองใหม่ภายหลัง (429)';
  if (code === 400 && /reply token/i.test(msg)) return 'Reply token หมดอายุ (400)';
  return (msg || 'LINE ตอบกลับผิดพลาด') + ' (' + code + ')';
}

function aceLineTextMessage_(text, quick) {
  var m = { type: 'text', text: String(text || '').slice(0, ACE_LINE_MAX_TEXT) };
  if (quick && quick.length) m.quickReply = { items: quick.slice(0, 13).map(function(q) { return { type: 'action', action: { type: 'message', label: String(q).slice(0, 20), text: String(q).slice(0, 300) } }; }) };
  return m;
}

function aceLineReply_(replyToken, text, quick) {
  if (!replyToken) return { ok: false };
  return aceLineApi_('post', '/message/reply', { replyToken: replyToken, messages: [aceLineTextMessage_(text, quick)] });
}

function aceLineReplyMessages_(replyToken, messages) {
  if (!replyToken || !messages || !messages.length) return { ok: false };
  return aceLineApi_('post', '/message/reply', { replyToken: replyToken, messages: messages.slice(0, 5) });
}

// Sends one text to many linked people (push for one, multicast in batches of 500 for more)
// and logs one row per person. targets: link objects from aceLineReadLinks_. meta.messages: sent instead of the
// plain text (LINE counts one push per person, however many messages it holds); the text is then only logged.
function aceLineSendTo_(targets, text, meta) {
  var m = meta || {};
  var seen = {};
  var list = (targets || []).filter(function(t) { if (!t || !t.lineUserId || seen[t.lineUserId]) return false; seen[t.lineUserId] = true; return true; });
  if (!list.length) return { sent: 0, failed: 0, error: '' };
  var sent = 0, failed = 0, lastError = '';
  var logs = [];
  for (var i = 0; i < list.length; i += 500) {
    var batch = list.slice(i, i + 500);
    var res = batch.length === 1
      ? aceLineApi_('post', '/message/push', { to: batch[0].lineUserId, messages: m.messages || [aceLineTextMessage_(text)] })
      : aceLineApi_('post', '/message/multicast', { to: batch.map(function(t) { return t.lineUserId; }), messages: m.messages || [aceLineTextMessage_(text)] });
    if (res.ok) sent += batch.length; else { failed += batch.length; lastError = res.error; }
    batch.forEach(function(t) {
      logs.push({ direction: 'OUT', kind: m.kind || (batch.length === 1 ? 'PUSH' : 'MULTICAST'), event: m.event || '', type: t.type, key: t.key, name: t.name, lineUserId: t.lineUserId,
        text: m.logText || text, status: res.ok ? 'SENT' : 'FAILED', error: res.ok ? '' : res.error, by: m.by || 'system' });
    });
  }
  aceLineLog_(logs);
  return { sent: sent, failed: failed, error: lastError };
}

function aceLineFormat_(title, body, link) {
  var lines = ['🔔 ' + aceLineClean_(title, 200)];
  if (body) lines.push(aceLineClean_(body, 3500));
  var url = link || aceLineAppUrl_();
  if (url) lines.push('', 'เปิดระบบ: ' + url);
  return lines.join('\n');
}

/* ------------------------------ Matching people ------------------------------ */

// Finds active links for recipients. A recipient is { type: 'ADMIN' | 'HR', key: username } or
// { type: 'EMPLOYEE', key: personId, employeeId, stgeName, team }.
function aceLineMatch_(links, r) {
  if (!r) return [];
  if (r.type === 'ADMIN' || r.type === 'HR') {
    var u = aceLineLower_(String(r.key || '').replace(/^ADMIN:/i, ''));
    return links.filter(function(l) { return l.type === r.type && aceLineLower_(l.key) === u; });
  }
  var key = String(r.key || '').trim();
  var emp = aceLineLower_(r.employeeId || (key && key.indexOf('N:') !== 0 ? key : ''));
  var name = aceLineLower_(r.stgeName), team = aceLineLower_(r.team);
  if (!name && key.indexOf('N:') === 0) { var p = key.slice(2).split('|'); name = aceLineLower_(p[0]); team = aceLineLower_(p[1]); }
  return links.filter(function(l) {
    if (l.type !== 'EMPLOYEE') return false;
    if (key && l.key === key) return true;
    if (emp && aceLineLower_(l.employeeId) === emp) return true;
    return !emp && name && aceLineLower_(l.name) === name && (!team || aceLineLower_(l.team) === team);
  });
}

function aceLineReady_(eventKey) {
  if (!aceLineFlagAnyOn_() || !aceLineConfigured_()) return false;
  return !eventKey || aceLineSettings_().events[eventKey] !== false;
}

// Hook for Code.gs: one employee identified by { employeeId, stgeName, team }.
function aceLineNotifyPerson_(person, eventKey, title, body) {
  try {
    if (!person || !aceLineReady_(eventKey)) return 0;
    var targets = aceLineMatch_(aceLineActiveLinks_(), { type: 'EMPLOYEE', employeeId: person.employeeId, stgeName: person.stgeName, team: person.team });
    return aceLineSendTo_(targets, aceLineFormat_(title, body), { event: eventKey }).sent;
  } catch (e) { try { console.warn('ACE LINE notify failed: ' + e); } catch (ignore) {} return 0; }
}

// Hook for AceWork.gs aceWorkNotify_: rows written to ACE_NOTIFICATIONS.
function aceLineFromNotifications_(rows) {
  try {
    if (!rows || !rows.length || !aceLineReady_('WORK_NOTIFY')) return 0;
    var links = aceLineActiveLinks_();
    var count = 0;
    rows.forEach(function(n) {
      var targets = aceLineMatch_(links, { type: n.RecipientType, key: n.RecipientKey });
      if (!targets.length) return;
      count += aceLineSendTo_(targets, aceLineFormat_(n.Title, n.Body), { event: 'WORK:' + n.EventType }).sent;
    });
    return count;
  } catch (e) { return 0; }
}

// Hook for Code.gs sendAdminEmail_: the same alert goes to every admin who linked LINE.
function aceLineAdminAlert_(subject, lines) {
  try {
    var digest = /^สรุปการลงเวลา/.test(String(subject || ''));
    var eventKey = digest ? 'ADMIN_DIGEST' : 'ADMIN_ALERTS';
    if (!aceLineReady_(eventKey)) return 0;
    var targets = aceLineActiveLinks_().filter(function(l) { return l.type === 'ADMIN'; });
    if (!targets.length) return 0;
    var body = (lines || []).join('\n').replace(/\n{3,}/g, '\n\n');
    return aceLineSendTo_(targets, aceLineFormat_(subject, body.slice(0, 3500)), { event: eventKey, logText: subject }).sent;
  } catch (e) { return 0; }
}

// Generic hook: recipients as in aceWorkNotify_ ({ type: 'ADMIN'|'EMPLOYEE', key }).
function aceLineNotifyRecipients_(recipients, eventKey, title, body) {
  try {
    if (!recipients || !recipients.length || !aceLineReady_(eventKey)) return 0;
    var links = aceLineActiveLinks_();
    var targets = [];
    recipients.forEach(function(r) { targets = targets.concat(aceLineMatch_(links, r)); });
    return aceLineSendTo_(targets, aceLineFormat_(title, body), { event: eventKey }).sent;
  } catch (e) { return 0; }
}

// Hook for AceWork.gs aceWorkSaveAnnouncement: audience ALL | ADMINS | EMPLOYEES | TEAM:<name>.
function aceLineAnnouncement_(audience, title, body) {
  try {
    if (!aceLineReady_('ANNOUNCEMENT')) return 0;
    var a = String(audience || 'ALL');
    var targets = aceLineActiveLinks_().filter(function(l) {
      if (a === 'ALL') return true;
      if (a === 'ADMINS') return l.type === 'ADMIN';
      if (a === 'EMPLOYEES') return l.type === 'EMPLOYEE';
      return a.indexOf('TEAM:') === 0 && l.type === 'EMPLOYEE' && aceLineLower_(l.team) === aceLineLower_(a.slice(5));
    });
    var text = '📢 ประกาศ: ' + aceLineClean_(title, 140) + '\n' + aceLineClean_(body, 1200) + (aceLineAppUrl_() ? '\n\nเปิดระบบ: ' + aceLineAppUrl_() : '');
    return aceLineSendTo_(targets, text, { event: 'ANNOUNCEMENT', logText: 'ประกาศ: ' + title }).sent;
  } catch (e) { return 0; }
}

/* ------------------------------ Link codes ------------------------------ */

function aceLineCache_() { return CacheService.getScriptCache(); }

function aceLineIssueCode_(recipient) {
  var cache = aceLineCache_();
  var old = cache.get('LINEME_' + recipient.type + '_' + recipient.key);
  if (old) cache.remove('LINECODE_' + old);
  var code = '';
  for (var i = 0; i < 20 && !code; i++) {
    var c = String(Math.floor(100000 + Math.random() * 900000));
    if (!cache.get('LINECODE_' + c)) code = c;
  }
  if (!code) throw new Error('could not make a code');
  cache.put('LINECODE_' + code, JSON.stringify(recipient), ACE_LINE_CODE_TTL_SEC);
  cache.put('LINEME_' + recipient.type + '_' + recipient.key, code, ACE_LINE_CODE_TTL_SEC);
  return code;
}

// Too many wrong codes from one LINE account → wait 15 minutes.
function aceLineTooManyTries_(userId, add) {
  var cache = aceLineCache_();
  var k = 'LINEFAIL_' + userId;
  var n = Number(cache.get(k) || 0);
  if (add) { n++; cache.put(k, String(n), ACE_LINE_CODE_TTL_SEC); }
  return n >= 5;
}

function aceLineProfileName_(userId) {
  var res = aceLineApi_('get', '/profile/' + encodeURIComponent(userId));
  return res.ok && res.data && res.data.displayName ? String(res.data.displayName).slice(0, 80) : '';
}

// Pairs a LINE user with the recipient stored under the code. One LINE account belongs to one
// portal account and one portal account to one LINE account: older pairings are closed.
function aceLineCompleteLink_(userId, code) {
  var cache = aceLineCache_();
  if (aceLineTooManyTries_(userId, false)) return { ok: false, message: 'ใส่รหัสผิดหลายครั้ง กรุณารอ 15 นาทีแล้วขอรหัสใหม่ในระบบ' };
  var raw = cache.get('LINECODE_' + code);
  if (!raw) { aceLineTooManyTries_(userId, true); return { ok: false, message: 'รหัสไม่ถูกต้องหรือหมดอายุแล้ว กรุณากด "ขอรหัสเชื่อม LINE" ในระบบอีกครั้ง (รหัสใช้ได้ 15 นาที)' }; }
  var r = JSON.parse(raw);
  cache.remove('LINECODE_' + code);
  cache.remove('LINEME_' + r.type + '_' + r.key);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, message: 'ระบบกำลังทำงาน กรุณาส่งรหัสอีกครั้ง' };
  try {
    var now = nowText_();
    aceLineReadLinks_().forEach(function(l) {
      if (l.status !== 'ACTIVE') return;
      var sameUser = l.lineUserId === userId;
      var samePerson = l.type === r.type && l.key === r.key;
      if (sameUser || samePerson) aceLineSetLink_(l.linkId, { Status: 'REPLACED', UpdatedAt: now, UpdatedBy: 'link ' + code.slice(0, 2) + '****' });
    });
    var lineName = aceLineProfileName_(userId);
    aceLineAppend_(ACE_LINE_SHEETS.LINKS, [{ LinkID: aceLineNewId_('LN'), RecipientType: r.type, RecipientKey: r.key, Name: r.name, Team: r.team || '', EmployeeID: r.employeeId || '',
      LineUserId: userId, LineName: lineName, Status: 'ACTIVE', LinkedAt: now, UpdatedAt: now, UpdatedBy: r.name }]);
    if (r.type === 'ADMIN') aceLineLinkAdminMenu_(userId);
    try { logSystemAction_(r.type === 'ADMIN' ? 'Admin' : r.type === 'HR' ? 'HR' : 'Employee', r.name, 'LINE_LINK', '', 'เชื่อม LINE ' + (lineName || '') + ' กับ ' + r.name + (r.team ? ' / ' + r.team : '')); } catch (e) {}
    return { ok: true, recipient: r, lineName: lineName };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------ Webhook ------------------------------ */

// LINE Messaging API webhook. Set the URL shown on the settings tab (…/exec?line=<key>) in the
// LINE Developers console. Always answers 200 with no data, so LINE does not retry.
function doPost(e) {
  // Signed commands from ACE Connect (AceConnectEdit.gs); everything else is the LINE webhook.
  if (e && e.parameter && e.parameter.connect && typeof aceConnectPost_ === 'function') return aceConnectPost_(e);
  // The separate HR website (AceHr.gs).
  if (e && e.parameter && e.parameter.hr && typeof aceHrPost_ === 'function') return aceHrPost_(e);
  var ok = function() { return ContentService.createTextOutput('OK').setMimeType(ContentService.MimeType.TEXT); };
  try {
    var key = aceLineWebhookKey_(false);
    var given = e && e.parameter ? String(e.parameter.line || '') : '';
    if (!key || given !== key) return ok();
    if (!aceLineFlagAnyOn_() || !aceLineConfigured_()) return ok();
    var body = {};
    try { body = JSON.parse((e.postData && e.postData.contents) || '{}'); } catch (err) { return ok(); }
    aceLineInit_();
    (body.events || []).slice(0, 50).forEach(function(ev) {
      try { aceLineHandleEvent_(ev); } catch (err) { try { console.error('ACE LINE event failed: ' + (err && err.stack ? err.stack : err)); } catch (ignore) {} }
    });
  } catch (err) {
    try { console.error('ACE LINE webhook failed: ' + err); } catch (ignore) {}
  }
  return ok();
}

var ACE_LINE_MENU_EMP = ['เวลา', 'ลา', 'OT', 'ตาราง', 'สลิป', 'คำขอ', 'ประกาศ', 'เมนู'];
var ACE_LINE_MENU_ADMIN = ['รออนุมัติ', 'สรุป', 'KPI', 'คิว', 'ประกาศ', 'เมนู'];
var ACE_LINE_MENU_HR = ['ผู้สมัคร', 'เมนู'];
function aceLineMenuFor_(type) { return type === 'ADMIN' ? ACE_LINE_MENU_ADMIN : (type === 'HR' ? ACE_LINE_MENU_HR : ACE_LINE_MENU_EMP); }

function aceLineHandleEvent_(ev) {
  if (!ev || !ev.source || ev.source.type !== 'user' || !/^U[0-9a-f]{32}$/i.test(String(ev.source.userId || ''))) return;
  var userId = String(ev.source.userId);
  var token = ev.replyToken || '';
  var link = aceLineActiveLinks_().filter(function(l) { return l.lineUserId === userId; })[0] || null;
  var who = link ? { type: link.type, key: link.key, name: link.name, lineUserId: userId } : { type: '', key: '', name: '', lineUserId: userId };

  if (ev.type === 'unfollow') {
    if (link) aceLineSetLink_(link.linkId, { Status: 'BLOCKED', UpdatedAt: nowText_(), UpdatedBy: 'LINE unfollow' });
    aceLineLog_([{ direction: 'IN', kind: 'EVENT', event: 'UNFOLLOW', type: who.type, key: who.key, name: who.name, lineUserId: userId, text: 'บล็อก / เลิกเป็นเพื่อน OA', status: 'RECEIVED' }]);
    return;
  }
  if (ev.type === 'follow') {
    aceLineLog_([{ direction: 'IN', kind: 'EVENT', event: 'FOLLOW', type: who.type, key: who.key, name: who.name, lineUserId: userId, text: 'เพิ่มเพื่อน OA', status: 'RECEIVED' }]);
    var blocked = !link && aceLineReadLinks_().filter(function(l) { return l.lineUserId === userId && l.status === 'BLOCKED'; }).pop();
    if (blocked) {
      aceLineSetLink_(blocked.linkId, { Status: 'ACTIVE', UpdatedAt: nowText_(), UpdatedBy: 'LINE follow' });
      aceLineReply_(token, 'ยินดีต้อนรับกลับ ' + blocked.name + ' 🙌\nบัญชี LINE นี้ยังเชื่อมกับระบบอยู่ จะได้รับแจ้งเตือนตามเดิม\nพิมพ์ "เมนู" เพื่อดูคำสั่ง', aceLineMenuFor_(blocked.type));
      return;
    }
    if (!link && typeof aceApplyHandleOther_ === 'function' && aceApplyHandleOther_(userId, token, ev)) return;
    aceLineReply_(token, link ? 'ยินดีต้อนรับกลับ ' + link.name + ' พิมพ์ "เมนู" เพื่อดูคำสั่ง' : aceLineHowToLink_(), link ? aceLineMenuFor_(link.type) : null);
    return;
  }
  if (ev.type === 'postback' && ev.postback) {
    // Audition times tapped by an applicant (AceApply.gs), who may also be linked as staff.
    if (typeof aceApplyHandleSlot_ === 'function' && aceApplyHandleSlot_(userId, token, String(ev.postback.data || ''))) return;
    aceLineLog_([{ direction: 'IN', kind: 'POSTBACK', event: 'ACTION', type: who.type, key: who.key, name: who.name, lineUserId: userId, text: aceLineClean_(ev.postback.data, 200), status: 'RECEIVED' }]);
    if (!link) { if (typeof aceApplyHandleOther_ !== 'function' || !aceApplyHandleOther_(userId, token, ev)) aceLineReply_(token, aceLineHowToLink_()); return; }
    var pb = aceLineHandlePostback_(link, String(ev.postback.data || ''));
    if (pb) aceLineReplyMessages_(token, pb);
    return;
  }
  if (ev.type !== 'message' || !ev.message) return;
  if (ev.message.type !== 'text') {
    if (typeof aceApplyHandleOther_ === 'function' && aceApplyHandleOther_(userId, token, ev, link)) return;
    aceLineLog_([{ direction: 'IN', kind: 'MESSAGE', event: 'NON_TEXT', type: who.type, key: who.key, name: who.name, lineUserId: userId, text: '[' + String(ev.message.type || '') + ']', status: 'RECEIVED' }]);
    if (link && aceLineSettings_().incomingAck) aceLineReply_(token, 'ได้รับแล้ว ผู้ดูแลจะเห็นในระบบ (คำสั่งอัตโนมัติรับเฉพาะข้อความตัวอักษร พิมพ์ "เมนู")', ACE_LINE_MENU_EMP);
    return;
  }
  var text = aceLineClean_(ev.message.text, 1000);
  // Applicants (AceApply.gs): the application code, and messages from a LINE that is only an applicant's.
  if (typeof aceApplyHandleText_ === 'function' && !/^\s*\d{6}\s*$/.test(text) && aceApplyHandleText_(userId, token, text, link)) return;
  var codeMatch = text.replace(/\s+/g, ' ').match(/^(?:link|เชื่อม|รหัส)?\s*(\d{6})$/i);
  if (codeMatch) {
    aceLineLog_([{ direction: 'IN', kind: 'MESSAGE', event: 'LINK_CODE', type: who.type, key: who.key, name: who.name, lineUserId: userId, text: 'ส่งรหัสเชื่อมบัญชี', status: 'RECEIVED' }]);
    var res = aceLineCompleteLink_(userId, codeMatch[1]);
    if (!res.ok) { aceLineReply_(token, res.message); return; }
    var r = res.recipient;
    aceLineLog_([{ direction: 'OUT', kind: 'REPLY', event: 'LINKED', type: r.type, key: r.key, name: r.name, lineUserId: userId, text: 'เชื่อมบัญชีสำเร็จ', status: 'SENT' }]);
    aceLineReply_(token, '✅ เชื่อม LINE กับระบบ ACE WORK สำเร็จ\nบัญชี: ' + r.name + (r.team ? ' / ทีม ' + r.team : '') + '\n\nจากนี้คุณจะได้รับแจ้งเตือนส่วนตัวที่นี่\nพิมพ์ "เมนู" เพื่อดูคำสั่งที่ใช้ได้', aceLineMenuFor_(r.type));
    return;
  }
  var cmd = aceLineLower_(text).replace(/\s+/g, '');
  var answer = link ? aceLineCommand_(link, cmd) : null;
  aceLineLog_([{ direction: 'IN', kind: 'MESSAGE', event: answer ? 'COMMAND' : 'TEXT', type: who.type, key: who.key, name: who.name, lineUserId: userId, text: text, status: 'RECEIVED' }]);
  if (!link) { aceLineReply_(token, aceLineHowToLink_()); return; }
  if (answer && answer.messages) { aceLineReplyMessages_(token, answer.messages); return; }
  if (answer) { aceLineReply_(token, answer.text, answer.quick); return; }
  if (aceLineSettings_().incomingAck) aceLineReply_(token, 'ได้รับข้อความแล้ว ผู้ดูแลจะเห็นในระบบ 🙏\nพิมพ์ "เมนู" เพื่อดูคำสั่งอัตโนมัติ', aceLineMenuFor_(link.type));
}

function aceLineHowToLink_() {
  return 'สวัสดีครับ นี่คือ LINE ของระบบ ACE WORK 👋\n\nวิธีเชื่อมบัญชีเพื่อรับแจ้งเตือนส่วนตัว\n1) เข้าระบบ ACE WORK ATTENDANCE\n2) เมนู "LINE แจ้งเตือน" → กด "ขอรหัสเชื่อม LINE"\n3) ส่งรหัส 6 หลักนั้นมาในแชทนี้' +
    (aceLineAppUrl_() ? '\n\nเข้าระบบ: ' + aceLineAppUrl_() : '') +
    (typeof aceApplyOpen_ === 'function' && aceApplyOpen_() ? '\n\nสมัครงาน VJ / MC: พิมพ์ "สมัครงาน" ถ้ากรอกใบสมัครแล้ว ส่งรหัสที่ขึ้นต้นด้วย ACE- มาในแชทนี้' : '');
}

/* ------------------------------ Chat commands (free replies) ------------------------------ */

function aceLineCommand_(link, cmd) {
  var admin = link.type === 'ADMIN';
  var hr = link.type === 'HR';
  var quick = aceLineMenuFor_(link.type);
  var A = function(text) { return { text: String(text).slice(0, ACE_LINE_MAX_TEXT), quick: quick }; };
  if (/^(เมนู|เมนูทั้งหมด|menu|help|\?|คำสั่ง)$/.test(cmd)) {
    var lines = ['คำสั่งที่ใช้ได้ (พิมพ์หรือแตะปุ่มด้านล่าง)'];
    if (admin) lines.push('• รออนุมัติ – คำขอที่รอ พร้อมปุ่มอนุมัติ', '• สรุป – สรุปการลงเวลาวันนี้', '• KPI – ยอดเดือนนี้ทั้งบริษัทและรายทีม', '• คิว – คิว MC วันนี้และพรุ่งนี้', '• ประกาศ – ประกาศล่าสุด');
    else if (hr) lines.push('• ผู้สมัคร – ผู้สมัครที่ต้องดูตอนนี้');
    else lines.push('• เวลา – สรุปการลงเวลาเดือนนี้', '• ลา – วันลาคงเหลือ', '• OT – OT เดือนนี้', '• ตาราง – วันทำงาน / คิว MC ที่จะถึง', '• สลิป – สลิปเงินเดือนล่าสุด',
      '• คำขอ – สถานะคำขอของฉัน', '• ประกาศ – ประกาศล่าสุด' + (aceLineSettings_().employeeKpi ? '\n• ยอด – ยอด KPI ของฉันเดือนนี้' : ''));
    lines.push('• สถานะ – บัญชีที่เชื่อมอยู่', '• ยกเลิกเชื่อม – หยุดรับแจ้งเตือนทาง LINE');
    if (aceLineAppUrl_()) lines.push('', 'เปิดระบบ: ' + (hr && typeof aceHrUrl_ === 'function' ? aceHrUrl_() : aceLineAppUrl_()));
    return A(lines.join('\n'));
  }
  if (/^(สถานะ|status|ฉันคือใคร)$/.test(cmd)) {
    return A('เชื่อมกับบัญชี: ' + link.name + (link.team ? ' / ทีม ' + link.team : '') + (admin ? ' (ผู้ดูแล)' : hr ? ' (HR)' : '') + '\nตั้งแต่ ' + link.linkedAt);
  }
  if (/^(ยกเลิกเชื่อม|ยกเลิกการเชื่อม|unlink)$/.test(cmd)) {
    aceLineSetLink_(link.linkId, { Status: 'UNLINKED', UpdatedAt: nowText_(), UpdatedBy: 'LINE chat' });
    aceLineUnlinkUserMenu_(link.lineUserId);
    return { text: 'ยกเลิกการเชื่อมแล้ว จะไม่ได้รับแจ้งเตือนทาง LINE อีก\nเชื่อมใหม่ได้ทุกเมื่อจากเมนู "LINE แจ้งเตือน" ในระบบ', quick: null };
  }
  if (/^(เปิดระบบ|เว็บ|ลิงก์|link)$/.test(cmd)) return A(hr && typeof aceHrUrl_ === 'function' ? 'เปิดระบบ HR: ' + aceHrUrl_() : aceLineAppUrl_() ? 'เปิดระบบ ACE WORK: ' + aceLineAppUrl_() : 'ไม่พบลิงก์ระบบ');
  if (hr) return /^(ผู้สมัคร|สมัคร|สรรหา)$/.test(cmd) && typeof aceApplyHrText_ === 'function' ? A(aceApplyHrText_()) : null;
  var ss = getDatabase();
  if (/^(ประกาศ|announce|news)$/.test(cmd)) return A(aceLineAnnouncementsText_(link));
  if (admin) {
    if (/^(สรุป|สรุปวันนี้|summary|วันนี้)$/.test(cmd)) return A(buildDailyDigest_(ss, todayKey_()).join('\n').replace(/\n{3,}/g, '\n\n'));
    if (/^(รออนุมัติ|pending|todo|อนุมัติ)$/.test(cmd)) return aceLinePendingAnswer_(ss, link);
    if (/^(kpi|ยอด|ยอดขาย)$/.test(cmd)) return A(aceLineKpiText_(ss, null));
    if (/^(คิว|คิววันนี้|queue)$/.test(cmd)) return A(aceLineQueuesTodayText_(ss));
    return null;
  }
  var person = aceLineRosterPerson_(ss, link);
  var need = function(fn) { return A(person ? fn() : 'ไม่พบข้อมูลพนักงานในรายชื่อ กรุณาติดต่อผู้ดูแล'); };
  if (/^(เวลา|สแกน|ลงเวลา|time)$/.test(cmd)) return need(function() { return aceLineAttendanceText_(ss, person); });
  if (/^(ลา|วันลา|leave)$/.test(cmd)) return need(function() { return aceLineLeaveText_(ss, person); });
  if (/^(ot|โอที)$/.test(cmd)) return need(function() { return aceLineOtText_(ss, person); });
  if (/^(ตาราง|ตารางงาน|คิว|คิวของฉัน|schedule|queue)$/.test(cmd)) return need(function() { return aceLineScheduleText_(ss, person); });
  if (/^(สลิป|สลิปเงินเดือน|เงินเดือน|payslip)$/.test(cmd)) return need(function() { return aceLineSlipText_(ss, person); });
  if (/^(คำขอ|คำขอของฉัน|request|requests)$/.test(cmd)) return need(function() { return aceLineMyRequestsText_(ss, person); });
  if (/^(ยอด|kpi|ยอดของฉัน)$/.test(cmd)) {
    if (!aceLineSettings_().employeeKpi) return A('ยังไม่เปิดให้ดูยอดทาง LINE กรุณาสอบถามผู้ดูแล');
    return need(function() { return aceLineKpiText_(ss, person); });
  }
  return null;
}

function aceLineRosterPerson_(ss, link) {
  var people = readActiveRoster_(ss);
  var byId = link.employeeId ? people.filter(function(p) { return p.employeeId && aceLineLower_(p.employeeId) === aceLineLower_(link.employeeId); }) : [];
  if (byId.length === 1) return byId[0];
  var byName = people.filter(function(p) { return aceLineLower_(p.stgeName) === aceLineLower_(link.name) && (!link.team || aceLineLower_(p.team) === aceLineLower_(link.team)); });
  return byName.length === 1 ? byName[0] : null;
}

function aceLineAttendanceText_(ss, person) {
  var month = todayKey_().slice(0, 7);
  var res = computeAttendanceExceptions_(ss, month, 'ALL', { person: person });
  var r = res.rows[0];
  if (!r) return 'ยังไม่มีข้อมูลเดือนนี้';
  var lines = ['สรุปการลงเวลา ' + month + ' · ' + person.stgeName, ''];
  if (!res.judgeUntil) lines.push('ยังไม่มีข้อมูลสแกนนิ้วของเดือนนี้');
  else {
    lines.push('ข้อมูลถึงวันที่ ' + res.judgeUntil);
    lines.push('มาทำงาน (สแกน) ' + r.presentDays + ' วัน · วันทำงานตามตาราง ' + r.scheduledDays + ' วัน');
    lines.push('มาสาย ' + r.lateDays + ' วัน' + (r.lateMinutes ? ' (' + r.lateMinutes + ' นาที)' : ''));
    lines.push('ขาด ' + r.absentDays + ' วัน · ลา ' + r.leaveDays + ' วัน');
    if (r.missingOutDays) lines.push('ไม่มีเวลาออก ' + r.missingOutDays + ' วัน');
    if (r.otHours) lines.push('OT ที่อนุมัติ ' + r.otHours + ' ชม.');
    var recent = r.details.filter(function(d) { return d.type !== 'LEAVE'; }).slice(-5);
    if (recent.length) { lines.push('', 'ล่าสุด:'); recent.forEach(function(d) { lines.push('• ' + d.date + ' ' + d.label + (d.time ? ' ' + d.time : '')); }); }
  }
  lines.push('', 'ส่งคำขอแก้เวลาได้ในระบบ เมนู "แก้ไขเวลา"');
  return lines.join('\n');
}

function aceLineLeaveText_(ss, person) {
  var year = todayKey_().slice(0, 4);
  var leaves = readLeaves_(ss);
  var bal = leaveBalances_(person, leaves, year);
  var lines = ['วันลา ปี ' + year + ' · ' + person.stgeName, ''];
  bal.forEach(function(b) {
    lines.push('• ' + b.label + ': ใช้ ' + b.used + (b.pending ? ' (รอ ' + b.pending + ')' : '') + (b.quota > 0 ? ' / ' + b.quota + ' เหลือ ' + b.remaining : '') + ' วัน');
  });
  var mine = leaves.filter(function(l) { return leaveBelongsTo_(l, person); }).sort(function(a, b) { return b.startDate.localeCompare(a.startDate); }).slice(0, 3);
  if (mine.length) {
    lines.push('', 'คำขอล่าสุด:');
    mine.forEach(function(l) { lines.push('• ' + l.startDate + (l.endDate !== l.startDate ? '–' + l.endDate : '') + ' ' + l.typeLabel + ' ' + ({ Pending: 'รออนุมัติ', Approved: 'อนุมัติ', Rejected: 'ไม่อนุมัติ', Cancelled: 'ยกเลิก' }[l.status] || l.status)); });
  }
  lines.push('', 'ยื่นลาได้ในระบบ เมนู "วันลา"');
  return lines.join('\n');
}

function aceLineOtText_(ss, person) {
  var month = todayKey_().slice(0, 7);
  var sheet = ss.getSheetByName('Overtime_Logs');
  var rows = sheet && sheet.getLastRow() > 1 ? sheet.getDataRange().getValues() : [];
  var mine = [];
  var name = aceLineLower_(person.stgeName), team = aceLineLower_(person.team);
  for (var i = 1; i < rows.length; i++) {
    var d = attendanceDateKey_(rows[i][1]);
    if (d.slice(0, 7) !== month || aceLineLower_(rows[i][2]) !== name) continue;
    if (rows[i][3] && aceLineLower_(rows[i][3]) !== team) continue;
    mine.push({ date: d, hours: parseFloat(rows[i][7]) || 0, status: String(rows[i][9] || '') });
  }
  var sum = function(s) { return Math.round(mine.filter(function(x) { return x.status === s; }).reduce(function(a, x) { return a + x.hours; }, 0) * 100) / 100; };
  var lines = ['OT เดือน ' + month + ' · ' + person.stgeName, '', 'อนุมัติ ' + sum('Approved') + ' ชม. · รออนุมัติ ' + sum('Pending') + ' ชม.'];
  mine.sort(function(a, b) { return b.date.localeCompare(a.date); }).slice(0, 5).forEach(function(x) { lines.push('• ' + x.date + ' ' + x.hours + ' ชม. ' + ({ Pending: 'รออนุมัติ', Approved: 'อนุมัติ', Rejected: 'ไม่อนุมัติ' }[x.status] || x.status)); });
  if (!mine.length) lines.push('ยังไม่มีรายการ OT เดือนนี้');
  return lines.join('\n');
}

function aceLineNum_(n, d) {
  if (n === null || n === undefined || !isFinite(Number(n))) return '-';
  var p = Math.pow(10, d || 0);
  var v = Math.round(Number(n) * p) / p;
  var parts = String(Math.abs(v)).split('.');
  return (v < 0 ? '-' : '') + parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (parts[1] ? '.' + parts[1] : '');
}

var ACE_LINE_THAI_DAYS = ['', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'];
function aceLineDayLabel_(key) { return ACE_LINE_THAI_DAYS[isoWeekday_(key)] + ' ' + key.slice(8, 10) + '/' + key.slice(5, 7); }

function aceLineSheetRows_(ss, name) {
  var sh = ss.getSheetByName(name);
  return sh ? sheetObjects_(sh) : [];
}

/* ----- Announcements (AceWork.gs sheet) ----- */
function aceLineAnnouncementsText_(link) {
  var today = todayKey_();
  var reader = { type: link.type, team: link.team };
  var list = aceLineSheetRows_(getDatabase(), 'ACE_ANNOUNCEMENTS').map(function(a) {
    return { title: aceLineText_(a.Title), body: aceLineText_(a.Body), audience: aceLineText_(a.Audience) || 'ALL', status: aceLineText_(a.Status), at: aceLineText_(a.PublishedAt),
      expires: a.ExpiresAt instanceof Date ? attendanceDateKey_(a.ExpiresAt) : aceLineText_(a.ExpiresAt).slice(0, 10) };
  }).filter(function(a) {
    if (a.status !== 'PUBLISHED' || (a.expires && a.expires < today)) return false;
    var au = a.audience;
    return au === 'ALL' || (au === 'ADMINS' && reader.type === 'ADMIN') || (au === 'EMPLOYEES' && reader.type === 'EMPLOYEE') ||
      (au.indexOf('TEAM:') === 0 && reader.type === 'EMPLOYEE' && aceLineLower_(au.slice(5)) === aceLineLower_(reader.team));
  }).reverse().slice(0, 3);
  if (!list.length) return 'ยังไม่มีประกาศ';
  return ['📢 ประกาศล่าสุด'].concat(list.map(function(a) { return '\n• ' + a.title + ' (' + a.at.slice(0, 10) + ')\n' + a.body.slice(0, 400) + (a.body.length > 400 ? '…' : ''); }))
    .concat(['', 'ประกาศที่ต้องกดรับทราบ กดได้ในระบบ']).join('\n');
}

/* ----- Schedule / MC queues (Code.gs work grid + AceSchedule.gs) ----- */
function aceLineMcGroupFor_(ss, person) {
  if (typeof aceSchedMcPeople_ !== 'function') return null;
  return aceSchedMcPeople_(ss).filter(function(g) {
    return g.members.some(function(m) { return (person.employeeId && m.employeeId === person.employeeId) || aceLineLower_(m.stgeName) === aceLineLower_(person.stgeName); });
  })[0] || null;
}

function aceLineUpcomingQueues_(ss, personId, from, days) {
  if (typeof aceSchedQueues_ !== 'function' || !ss.getSheetByName('ACE_QUEUES')) return [];
  var to = addDaysToKey_(from, days);
  var queues = aceSchedQueues_().filter(function(q) { return q.status === 'PUBLISHED'; });
  return aceSchedActiveJoined_(queues, aceSchedAssignmentsAll_()).filter(function(a) { return (!personId || a.personId === personId) && a.businessDate >= from && a.businessDate <= to; })
    .sort(function(a, b) { return (a.startAt || '').localeCompare(b.startAt || ''); });
}

function aceLineScheduleText_(ss, person) {
  var today = todayKey_(), month = today.slice(0, 7);
  var lines = ['ตารางงาน ' + month + ' · ' + person.stgeName, ''];
  var mc = aceLineMcGroupFor_(ss, person);
  if (mc) {
    var qs = aceLineUpcomingQueues_(ss, mc.personId, today, 7);
    if (qs.length) { lines.push('คิว MC 7 วันข้างหน้า'); qs.slice(0, 10).forEach(function(q) { lines.push('• ' + aceLineDayLabel_(q.businessDate) + ' ' + String(q.startAt).slice(11, 16) + '–' + String(q.endAt).slice(11, 16) + ' ' + q.roomName + (q.team ? ' (' + q.team + ')' : '')); }); lines.push(''); }
    try {
      var grid = computeSheetWorkGrid_(ss, month, 'ALL');
      var row = grid && grid.success ? grid.rows.filter(function(r) { return aceLineLower_(r.stgeName) === aceLineLower_(person.stgeName); })[0] : null;
      if (row) {
        var cells = row.days.split(',');
        var next = [];
        for (var d = Number(today.slice(8, 10)); d <= cells.length && next.length < 10; d++) {
          var key = month + '-' + ('0' + d).slice(-2);
          if (cells[d - 1] === 'W' || row.dayTeams[d - 1]) next.push('• ' + aceLineDayLabel_(key) + ' ' + (row.dayTeams[d - 1] || ''));
        }
        lines.push('ตารางจากแผ่นงาน "' + grid.sheetName + '": ทำงาน ' + row.workedDays + ' วัน');
        lines = lines.concat(next.length ? next : ['ไม่มีวันทำงานที่เหลือในเดือนนี้']);
        return lines.join('\n');
      }
    } catch (e) {}
    if (!qs.length) lines.push('ยังไม่มีคิว MC ที่เผยแพร่ใน 7 วันข้างหน้า');
    return lines.join('\n');
  }
  var ctx = leaveContext_(ss);
  var workDays = resolveWorkDays_(person, ctx.teamMap, ctx.scheduleMap).split(',').map(Number);
  lines.push('วันทำงานประจำ: ' + workDays.filter(Boolean).map(function(w) { return ACE_LINE_THAI_DAYS[w]; }).join(' '));
  var shift = ctx.teamMap[String(person.team).toUpperCase()] || ctx.teamMap.DEFAULT || {};
  if (shift.workStart) lines.push('เวลางาน: ' + String(shift.workStart).slice(0, 5) + '–' + String(shift.workEnd || '').slice(0, 5));
  var off = [];
  for (var k = today; k <= monthLastDay_(month) && off.length < 6; k = addDaysToKey_(k, 1)) if (ctx.isHoliday(k, person.team)) off.push(aceLineDayLabel_(k));
  if (off.length) lines.push('วันหยุดที่เหลือเดือนนี้: ' + off.join(', '));
  var myLeaves = readLeaves_(ss).filter(function(l) { return leaveBelongsTo_(l, person) && l.endDate >= today && (l.status === 'Approved' || l.status === 'Pending'); });
  if (myLeaves.length) { lines.push('วันลาที่จะถึง:'); myLeaves.slice(0, 5).forEach(function(l) { lines.push('• ' + l.startDate + (l.endDate !== l.startDate ? '–' + l.endDate : '') + ' ' + l.typeLabel + (l.status === 'Pending' ? ' (รออนุมัติ)' : '')); }); }
  return lines.join('\n');
}

function aceLineQueuesTodayText_(ss) {
  var today = todayKey_();
  if (typeof aceSchedQueues_ !== 'function' || !ss.getSheetByName('ACE_QUEUES')) return 'ยังไม่ได้เปิดใช้ตารางคิว MC';
  var queues = aceSchedQueues_().filter(function(q) { return q.status !== 'CANCELLED' && (q.businessDate === today || q.businessDate === addDaysToKey_(today, 1)); })
    .sort(function(a, b) { return (a.startAt || '').localeCompare(b.startAt || ''); });
  if (!queues.length) return 'ไม่มีคิว MC วันนี้และพรุ่งนี้';
  var joined = aceSchedActiveJoined_(queues, aceSchedAssignmentsAll_());
  var lines = ['คิว MC วันนี้ / พรุ่งนี้'];
  var lastDay = '';
  queues.slice(0, 30).forEach(function(q) {
    if (q.businessDate !== lastDay) { lines.push('', aceLineDayLabel_(q.businessDate)); lastDay = q.businessDate; }
    var who = joined.filter(function(a) { return a.queueId === q.queueId; }).map(function(a) { return a.stgeName; });
    lines.push('• ' + String(q.startAt).slice(11, 16) + ' ' + q.roomName + ' ' + (who.join(', ') || '—') + (who.length < q.needed ? ' ⚠️ ขาด ' + (q.needed - who.length) : '') + (q.status === 'DRAFT' ? ' (ร่าง)' : ''));
  });
  return lines.join('\n');
}

/* ----- Payslips (AcePay.gs sheets). Never shows amounts in chat. ----- */
function aceLineSlipText_(ss, person) {
  var key = aceHubPersonId_(person);
  var periods = {};
  aceLineSheetRows_(ss, 'ACE_PAY_PERIODS').forEach(function(p) { periods[aceLineText_(p.PeriodID)] = { month: p.Month instanceof Date ? Utilities.formatDate(p.Month, 'Asia/Bangkok', 'yyyy-MM') : aceLineText_(p.Month).slice(0, 7), status: aceLineText_(p.Status) }; });
  var slips = aceLineSheetRows_(ss, 'ACE_PAYSLIP_REFS').filter(function(x) { var p = periods[aceLineText_(x.PeriodID)]; return aceLineText_(x.PersonKey) === key && p && p.status === 'PUBLISHED'; })
    .map(function(x) { return { month: periods[aceLineText_(x.PeriodID)].month, at: aceLineText_(x.PublishedAt), viewed: !!aceLineText_(x.ViewedAt) }; })
    .sort(function(a, b) { return b.month.localeCompare(a.month); });
  if (!slips.length) return 'ยังไม่มีสลิปเงินเดือนที่เผยแพร่ให้คุณ';
  return ['💰 สลิปเงินเดือนของคุณ'].concat(slips.slice(0, 3).map(function(x) { return '• งวด ' + x.month + ' เผยแพร่ ' + x.at.slice(0, 10) + (x.viewed ? '' : ' (ยังไม่ได้เปิดดู)'); }))
    .concat(['', 'ดูรายละเอียดและยอดเงินได้ในระบบ เมนู "สลิปเงินเดือน" (ไม่แสดงยอดเงินในแชทเพื่อความเป็นส่วนตัว)', aceLineAppUrl_()]).join('\n');
}

/* ----- My requests (AceWork.gs + leave / OT / time corrections) ----- */
function aceLineMyRequestsText_(ss, person) {
  var key = aceHubPersonId_(person);
  var label = { DRAFT: 'ร่าง', SUBMITTED: 'ส่งแล้ว', IN_REVIEW: 'กำลังพิจารณา', APPROVED: 'อนุมัติ', REJECTED: 'ไม่อนุมัติ', RETURNED: 'ส่งกลับให้แก้', CANCELLED: 'ยกเลิก',
    Pending: 'รออนุมัติ', Approved: 'อนุมัติ', Rejected: 'ไม่อนุมัติ', Cancelled: 'ยกเลิก' };
  var items = [];
  aceLineSheetRows_(ss, 'ACE_REQUESTS').forEach(function(r) {
    if (aceLineText_(r.RequesterKey) !== key) return;
    items.push({ at: aceLineText_(r.UpdatedAt || r.CreatedAt), text: aceLineText_(r.Title).slice(0, 60), status: aceLineText_(r.Status) });
  });
  readLeaves_(ss).filter(function(l) { return leaveBelongsTo_(l, person); }).forEach(function(l) { items.push({ at: l.requestedAt, text: 'ลา ' + l.typeLabel + ' ' + l.startDate, status: l.status }); });
  readCorrections_(ss).filter(function(c) { return (c.employeeId && c.employeeId === person.employeeId) || (aceLineLower_(c.stgeName) === aceLineLower_(person.stgeName) && aceLineLower_(c.team) === aceLineLower_(person.team)); })
    .forEach(function(c) { items.push({ at: c.requestedAt, text: 'แก้เวลา ' + c.date, status: c.status }); });
  items.sort(function(a, b) { return String(b.at).localeCompare(String(a.at)); });
  if (!items.length) return 'ยังไม่มีคำขอ ยื่นคำขอได้ในระบบ';
  var pending = items.filter(function(x) { return ['Pending', 'SUBMITTED', 'IN_REVIEW'].indexOf(x.status) >= 0; }).length;
  return ['📝 คำขอของฉัน' + (pending ? ' (รอพิจารณา ' + pending + ')' : '')].concat(items.slice(0, 8).map(function(x) { return '• ' + x.text + ' · ' + (label[x.status] || x.status); })).join('\n');
}

/* ----- KPI (AceHub.gs). person = null → company + teams (admins only). ----- */
function aceLineKpiText_(ss, person) {
  if (typeof aceHubShared_ !== 'function' || !ss.getSheetByName('ACE_KPI_DAILY')) return 'ยังไม่มีข้อมูล KPI ในระบบ';
  var month = todayKey_().slice(0, 7);
  // Employees see only imported figures here; the live monthly sheet is shown to admins.
  var shared = aceHubShared_(ss, month, !!person);
  var facts = shared.facts.filter(function(f) { return f.date.slice(0, 7) === month; });
  var pid = person ? aceHubPersonId_(person) : '';
  if (person) facts = facts.filter(function(f) { return f.personId === pid; });
  if (!facts.length) return 'ยังไม่มียอด KPI ของเดือน ' + month;
  var count = {};
  facts.forEach(function(f) { count[f.unit] = (count[f.unit] || 0) + 1; });
  var unit = Object.keys(count).sort(function(a, b) { return count[b] - count[a]; })[0];
  var fmt = function(k, label) {
    if (!k || k.__aceError) return '• ' + label + ': -';
    return '• ' + label + ': ' + aceLineNum_(k.actual) + (k.target ? ' / เป้า ' + aceLineNum_(k.target) + ' (' + aceLineNum_(k.achievementPct, 1) + '%)' : '') +
      (k.forecast !== null && k.forecast !== undefined ? ' · คาดสิ้นเดือน ' + aceLineNum_(k.forecast) : '');
  };
  var asOf = todayKey_();
  if (person) {
    var k = aceHubScopeKpi_(ss, 'PERSON', pid, month, unit, asOf, shared);
    return ['📈 ยอดของฉัน ' + month + ' (' + unit + ')', fmt(k, person.stgeName), 'ข้อมูลถึง ' + (k.lastFactDate || '-')].join('\n');
  }
  var lines = ['📈 KPI ' + month + ' (' + unit + ')', fmt(aceHubScopeKpi_(ss, 'ORG', 'ORG', month, unit, asOf, shared), 'ทั้งบริษัท')];
  var teams = {};
  facts.forEach(function(f) { if (f.unit === unit && f.team) teams[f.team] = true; });
  Object.keys(teams).sort().slice(0, 12).forEach(function(t) { lines.push(fmt(aceHubScopeKpi_(ss, 'TEAM', t, month, unit, asOf, shared), t)); });
  lines.push('', 'ดูอันดับและรายละเอียดในระบบ เมนู KPI');
  return lines.join('\n');
}

/* ----- Approvals from LINE (admins) ----- */

// A short-lived portal session for a linked admin, so the existing approval functions run with
// all their own checks. Re-reads Admin_Users each time: removed or demoted admins are refused.
function aceLineAdminClient_(link) {
  if (!link || link.type !== 'ADMIN') return null;
  var sheet = getDatabase().getSheetByName('Admin_Users');
  if (!sheet || sheet.getLastRow() < 2) return null;
  var row = sheet.getDataRange().getValues().slice(1).filter(function(r) { return aceLineLower_(r[0]) === aceLineLower_(link.key); })[0];
  var role = row ? String(row[3] || '').trim() : '';
  if (!row || (role !== 'Admin' && role !== 'Super Admin')) return null;
  var token = Utilities.getUuid() + Utilities.getUuid();
  var username = String(row[0]).trim();
  var session = { sessionId: 'LINE' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), userType: 'Admin', username: username, name: String(row[2] || '').trim() || username,
    stgeName: '', employeeId: '', team: '', role: role, issuedAt: Date.now() };
  CacheService.getScriptCache().put('AUTH_SESSION_' + token, JSON.stringify(session), 120);
  return { sessionToken: token, userType: 'Admin', username: username, name: session.name, role: role, sessionId: session.sessionId,
    done: function() { try { CacheService.getScriptCache().remove('AUTH_SESSION_' + token); } catch (e) {} } };
}

var ACE_LINE_KIND_LABEL = { LEAVE: 'วันลา', OT: 'OT', CORRECTION: 'แก้เวลา', REQ: 'คำขอ' };

function aceLinePendingItems_(client) {
  var items = [];
  var todo = getAdminTodo(client);
  if (todo && todo.success) (todo.items || []).forEach(function(i) { items.push({ kind: i.kind, id: i.id, name: i.stgeName, team: i.team, title: i.title, detail: i.detail }); });
  try {
    if (typeof aceWorkListRequests === 'function') {
      var res = aceWorkListRequests(client, { box: 'INBOX' });
      if (res && res.ok) res.data.items.forEach(function(r) { items.push({ kind: 'REQ', id: r.requestId, v: r.version, name: r.requesterName, team: r.team, title: r.typeLabel, detail: r.title }); });
    }
  } catch (e) {}
  return items;
}

function aceLinePendingAnswer_(ss, link) {
  var quick = ACE_LINE_MENU_ADMIN;
  var client = aceLineAdminClient_(link);
  if (!client) return { text: 'บัญชีผู้ดูแลนี้ไม่มีสิทธิ์แล้ว', quick: quick };
  try {
    var items = aceLinePendingItems_(client);
    if (!items.length) return { text: '✅ ไม่มีคำขอที่รออนุมัติ', quick: quick };
    var counts = {};
    items.forEach(function(i) { counts[i.kind] = (counts[i.kind] || 0) + 1; });
    var head = 'รออนุมัติ ' + items.length + ' รายการ: ' + Object.keys(counts).map(function(k) { return ACE_LINE_KIND_LABEL[k] + ' ' + counts[k]; }).join(' · ');
    if (!aceLineSettings_().adminApprove) return { text: head + '\n\nอนุมัติได้ในระบบ หน้า "สิ่งที่ต้องทำ"\n' + aceLineAppUrl_(), quick: quick };
    var bubbles = items.slice(0, 10).map(aceLinePendingBubble_);
    var tail = head + (items.length > 10 ? '\nแสดง 10 รายการแรก ที่เหลือดูในระบบ' : '') + '\nกดปุ่มในการ์ดเพื่ออนุมัติได้ทันที (คำขอประเภทอื่นที่ต้องใส่เหตุผล ให้ทำในระบบ)';
    return { messages: [{ type: 'flex', altText: head, contents: { type: 'carousel', contents: bubbles } }, aceLineTextMessage_(tail, quick)] };
  } finally { client.done(); }
}

function aceLinePendingBubble_(i) {
  var data = function(act) { return 'a=' + act + '&k=' + i.kind + '&id=' + encodeURIComponent(i.id) + (i.v !== undefined ? '&v=' + i.v : ''); };
  var buttons = [{ type: 'button', style: 'primary', color: '#06c755', height: 'sm', action: { type: 'postback', label: 'อนุมัติ', data: data('OK'), displayText: 'อนุมัติ ' + ACE_LINE_KIND_LABEL[i.kind] + ' ' + i.name } }];
  if (i.kind !== 'REQ') buttons.push({ type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: 'ไม่อนุมัติ', data: data('NO'), displayText: 'ไม่อนุมัติ ' + ACE_LINE_KIND_LABEL[i.kind] + ' ' + i.name } });
  else if (aceLineAppUrl_()) buttons.push({ type: 'button', style: 'secondary', height: 'sm', action: { type: 'uri', label: 'เปิดในระบบ', uri: aceLineAppUrl_() } });
  var t = function(text, extra) { return Object.assign({ type: 'text', text: String(text || '-').slice(0, 300), wrap: true }, extra || {}); };
  return { type: 'bubble', size: 'kilo',
    body: { type: 'box', layout: 'vertical', spacing: 'xs', contents: [
      t(ACE_LINE_KIND_LABEL[i.kind] || i.kind, { size: 'xs', color: '#7254cc', weight: 'bold' }),
      t(i.name + (i.team ? ' · ' + i.team : ''), { weight: 'bold' }),
      t(i.title, { size: 'sm' }), t(i.detail || ' ', { size: 'xs', color: '#888888' })] },
    footer: { type: 'box', layout: 'horizontal', spacing: 'sm', contents: buttons } };
}

function aceLineHandlePostback_(link, data) {
  var q = {};
  data.split('&').forEach(function(p) { var kv = p.split('='); if (kv[0]) q[kv[0]] = decodeURIComponent(kv.slice(1).join('=') || ''); });
  if (!q.a || !q.k) return null;
  if (link.type !== 'ADMIN') return [aceLineTextMessage_('ปุ่มนี้สำหรับผู้ดูแลเท่านั้น')];
  if (!aceLineSettings_().adminApprove) return [aceLineTextMessage_('ปิดการอนุมัติผ่าน LINE อยู่ กรุณาอนุมัติในระบบ')];
  var client = aceLineAdminClient_(link);
  if (!client) return [aceLineTextMessage_('บัญชีผู้ดูแลนี้ไม่มีสิทธิ์อนุมัติแล้ว')];
  var decision = q.a === 'OK' ? 'Approved' : 'Rejected';
  var res;
  try {
    if (q.k === 'LEAVE') res = reviewLeaveRequest(q.id, decision, '', client, 'LINE');
    else if (q.k === 'CORRECTION') res = reviewTimeCorrection(q.id, decision, '', client, 'LINE');
    else if (q.k === 'OT') res = updateOvertimeStatus(q.id, decision, client, 'LINE');
    else if (q.k === 'REQ' && q.a === 'OK' && typeof aceWorkDecideRequest === 'function') {
      var r = aceWorkDecideRequest(client, q.id, 'APPROVE', 'อนุมัติผ่าน LINE', Number(q.v));
      res = r && r.ok ? { success: true, message: 'อนุมัติคำขอ ' + q.id + ' แล้ว (' + r.data.request.statusLabel + ')' } : { success: false, message: r && r.error ? r.error.message : 'ทำรายการไม่สำเร็จ' };
    } else res = { success: false, message: 'คำสั่งไม่ถูกต้อง' };
  } catch (e) {
    res = { success: false, message: 'ระบบขัดข้อง กรุณาทำในระบบ' };
  } finally { client.done(); }
  aceLineLog_([{ direction: 'OUT', kind: 'REPLY', event: 'APPROVAL', type: 'ADMIN', key: link.key, name: link.name, lineUserId: link.lineUserId,
    text: (res.success ? '✅ ' : '⚠️ ') + res.message, status: 'SENT', by: link.name }]);
  return [aceLineTextMessage_((res.success ? '✅ ' : '⚠️ ') + res.message, ACE_LINE_MENU_ADMIN)];
}

/* ----- Rich menu (the menu under the LINE chat) ----- */
var ACE_LINE_RICH_W = 2500, ACE_LINE_RICH_H = 843;
var ACE_LINE_RICH_ITEMS = {
  employee: [['เวลา', 'เวลา'], ['ลา', 'ลา'], ['ตาราง', 'ตาราง'], ['สลิป', 'สลิป'], ['เมนู', 'เมนูทั้งหมด'], ['URI', 'เปิดระบบ']],
  admin: [['รออนุมัติ', 'รออนุมัติ'], ['สรุป', 'สรุปวันนี้'], ['KPI', 'KPI'], ['คิว', 'คิววันนี้'], ['ประกาศ', 'ประกาศ'], ['URI', 'เปิดระบบ']]
};

function aceLineRichMenuBody_(kind) {
  var cw = [833, 834, 833], ch = [421, 422];
  var areas = ACE_LINE_RICH_ITEMS[kind].map(function(it, i) {
    var col = i % 3, row = Math.floor(i / 3);
    var x = col === 0 ? 0 : (col === 1 ? cw[0] : cw[0] + cw[1]);
    var action = it[0] === 'URI' ? { type: 'uri', label: it[1], uri: aceLineAppUrl_() || 'https:\/\/line.me' } : { type: 'message', label: it[1], text: it[0] };
    return { bounds: { x: x, y: row === 0 ? 0 : ch[0], width: cw[col], height: ch[row] }, action: action };
  });
  return { size: { width: ACE_LINE_RICH_W, height: ACE_LINE_RICH_H }, selected: true, name: 'ACE WORK ' + kind, chatBarText: 'เมนู ACE WORK', areas: areas };
}

function aceLineRichImageBase_() {
  var b = aceLineSettings_().richMenu.imageBase;
  return /^https:\/\//.test(b) ? b.replace(/\/$/, '') : 'https:\/\/raw.githubusercontent.com/ameen2547/ACE-ATD_PORTRAL/main/assets';
}

function aceLineLinkAdminMenu_(userId) {
  try { var id = aceLineSettings_().richMenu.admin; if (id && userId) aceLineApi_('post', '/user/' + encodeURIComponent(userId) + '/richmenu/' + encodeURIComponent(id)); } catch (e) {}
}
function aceLineUnlinkUserMenu_(userId) {
  try { if (userId && aceLineSettings_().richMenu.admin) aceLineApi_('delete', '/user/' + encodeURIComponent(userId) + '/richmenu'); } catch (e) {}
}

// Creates (or re-creates) the two rich menus, uploads their pictures, sets the employee menu as the
// default for everyone, and gives every linked admin the admin menu.
function aceLineInstallRichMenus_() {
  var s = aceLineSettings_();
  ['employee', 'admin'].forEach(function(k) { if (s.richMenu[k]) aceLineApi_('delete', '/richmenu/' + encodeURIComponent(s.richMenu[k])); });
  var ids = {};
  var base = aceLineRichImageBase_();
  ['employee', 'admin'].forEach(function(k) {
    var made = aceLineApi_('post', '/richmenu', aceLineRichMenuBody_(k));
    if (!made.ok) throw new Error('สร้างเมนูไม่สำเร็จ: ' + made.error);
    ids[k] = made.data.richMenuId;
    var img;
    try { img = UrlFetchApp.fetch(base + '/line-richmenu-' + k + '.png', { muteHttpExceptions: true }); } catch (e) { img = null; }
    if (!img || img.getResponseCode() !== 200) throw new Error('โหลดรูปเมนูไม่ได้ (' + base + '/line-richmenu-' + k + '.png)');
    var up = aceLineApi_('post', '/richmenu/' + encodeURIComponent(ids[k]) + '/content', img.getBlob().setContentType('image/png'), 'https:\/\/api-data.line.me/v2/bot');
    if (!up.ok) throw new Error('อัปโหลดรูปเมนูไม่สำเร็จ: ' + up.error);
  });
  var def = aceLineApi_('post', '/user/all/richmenu/' + encodeURIComponent(ids.employee));
  if (!def.ok) throw new Error('ตั้งเมนูหลักไม่สำเร็จ: ' + def.error);
  aceLineSaveSettings_({ richMenu: { employee: ids.employee, admin: ids.admin } });
  var admins = aceLineActiveLinks_().filter(function(l) { return l.type === 'ADMIN'; });
  admins.forEach(function(l) { aceLineLinkAdminMenu_(l.lineUserId); });
  return { employee: ids.employee, admin: ids.admin, adminsLinked: admins.length };
}

function aceLineRemoveRichMenus_() {
  var s = aceLineSettings_();
  aceLineApi_('delete', '/user/all/richmenu');
  ['employee', 'admin'].forEach(function(k) { if (s.richMenu[k]) aceLineApi_('delete', '/richmenu/' + encodeURIComponent(s.richMenu[k])); });
  aceLineSaveSettings_({ richMenu: { employee: '', admin: '' } });
  return { removed: true };
}

/* ------------------------------ RPC guard ------------------------------ */

function aceLineRun_(clientUser, permission, fn, options) {
  aceLineInit_();
  var opts = options || {};
  var cid = typeof aceHubCorrelationId_ === 'function' ? aceHubCorrelationId_() : 'C' + Date.now();
  var session = getAuthenticatedSession_(clientUser);
  var staff = session && session.userType === 'Admin' ? aceLineStaffType_(session.role) : '';
  var isAdmin = !!staff;
  if (!session || (!isAdmin && session.userType !== 'Employee')) return aceHubErr_('UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบอีกครั้ง', cid);
  // As in AceOps.gs, HR accounts do not also have to be named in a pilot list.
  if (!opts.ignoreFlag && !aceLineFlagOn_(session) && !(staff === 'HR' && aceLineFlagAnyOn_())) return aceHubErr_('FEATURE_DISABLED', 'LINE แจ้งเตือนยังไม่เปิดใช้งานสำหรับบัญชีนี้', cid);
  var perms = (ACE_LINE_PERMISSIONS[isAdmin ? session.role : 'Employee'] || []).slice();
  if (permission && perms.indexOf(permission) < 0) return aceHubErr_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้', cid);
  try {
    var ss = getDatabase();
    var me;
    if (isAdmin) {
      me = { type: staff, key: aceLineLower_(session.username), name: String(session.name || session.username || ''), team: '', employeeId: '', role: session.role };
    } else {
      var person = findRosterPersonForSession_(ss, session);
      if (!person) return aceHubErr_('UNAUTHENTICATED', 'ไม่สามารถยืนยันข้อมูลพนักงานได้ กรุณาออกจากระบบแล้วเข้าใหม่', cid);
      me = { type: 'EMPLOYEE', key: aceHubPersonId_(person), name: person.stgeName, team: person.team, employeeId: person.employeeId || '', role: 'Employee' };
    }
    me.perms = perms;
    var out = fn(me, ss, cid, session);
    if (out && out.__aceError) return aceHubErr_(out.code, out.message, cid);
    return aceHubOk_(out, cid, { lineVersion: ACE_LINE_VERSION });
  } catch (e) {
    try { console.error('[ACE LINE ' + cid + '] ' + (e && e.stack ? e.stack : e)); } catch (ignore) {}
    return aceHubErr_('INTERNAL', 'ระบบขัดข้อง (รหัสอ้างอิง ' + cid + ')', cid);
  }
}

function aceLineAudit_(me, action, id, diff, cid) {
  try { if (typeof aceHubAudit_ === 'function') aceHubAudit_({ username: me.name, role: me.role }, action, 'Line', id, diff || {}, cid); } catch (e) {}
}

/* ------------------------------ RPC: everyone ------------------------------ */

function aceLineMyLink_(me) {
  return aceLineMatch_(aceLineReadLinks_().filter(function(l) { return l.status === 'ACTIVE' || l.status === 'BLOCKED'; }), me)[0] || null;
}

function aceLineBootstrap(clientUser) {
  return aceLineRun_(clientUser, 'line.self', function(me) {
    var s = aceLineSettings_();
    var link = aceLineMyLink_(me);
    var links = aceLineLinks_(s.basicId);
    var mine = aceLineReadLog_().filter(function(r) { return r.direction === 'OUT' && r.type === me.type && (r.key === me.key || (link && r.lineUserId === link.lineUserId)); }).slice(-20).reverse()
      .map(function(r) { return { at: r.at, event: r.event, text: r.text, status: r.status }; });
    return {
      me: { type: me.type, name: me.name, team: me.team, perms: me.perms },
      configured: aceLineConfigured_(),
      basicId: s.basicId, botName: s.botName, addFriendUrl: links.addFriend, sendCodeUrl: links.sendCode,
      link: link ? { status: link.status, lineName: link.lineName, linkedAt: link.linkedAt } : null,
      events: Object.keys(ACE_LINE_EVENTS).filter(function(k) { return s.events[k] && (me.type === 'ADMIN' || (me.type === 'HR' ? k.indexOf('ADMIN_RECRUIT') === 0 || k === 'ANNOUNCEMENT' : k.indexOf('ADMIN_') !== 0)); }).map(function(k) { return ACE_LINE_EVENTS[k]; }),
      commands: aceLineMenuFor_(me.type),
      history: mine
    };
  });
}

function aceLineCreateLinkCode(clientUser) {
  return aceLineRun_(clientUser, 'line.self', function(me) {
    if (!aceLineConfigured_()) return aceHubFail_('NOT_CONFIGURED', 'ผู้ดูแลยังไม่ได้ตั้งค่า LINE OA');
    var code = aceLineIssueCode_({ type: me.type, key: me.key, name: me.name, team: me.team, employeeId: me.employeeId });
    var links = aceLineLinks_(aceLineSettings_().basicId);
    return { code: code, expiresInMin: Math.round(ACE_LINE_CODE_TTL_SEC / 60), sendCodeUrl: links.sendCode ? links.sendCode + code : '', addFriendUrl: links.addFriend };
  });
}

function aceLineUnlinkMe(clientUser) {
  return aceLineRun_(clientUser, 'line.self', function(me, ss, cid) {
    var link = aceLineMyLink_(me);
    if (!link) return { unlinked: false };
    aceLineSetLink_(link.linkId, { Status: 'UNLINKED', UpdatedAt: nowText_(), UpdatedBy: me.name });
    if (link.type === 'ADMIN') aceLineUnlinkUserMenu_(link.lineUserId);
    aceLineAudit_(me, 'LINE_UNLINK_SELF', link.linkId, {}, cid);
    return { unlinked: true };
  });
}

/* ------------------------------ RPC: admins ------------------------------ */

function aceLineQuota_(force) {
  var cache = aceLineCache_();
  var cached = !force && cache.get('ACE_LINE_QUOTA');
  if (cached) { try { return JSON.parse(cached); } catch (e) {} }
  if (!aceLineConfigured_()) return null;
  var q = aceLineApi_('get', '/message/quota');
  var c = aceLineApi_('get', '/message/quota/consumption');
  var out = { ok: q.ok && c.ok, limit: q.ok && q.data.type === 'limited' ? Number(q.data.value) || 0 : null, used: c.ok ? Number(c.data.totalUsage) || 0 : null,
    error: q.ok ? (c.ok ? '' : c.error) : q.error, at: nowText_() };
  cache.put('ACE_LINE_QUOTA', JSON.stringify(out), 600);
  return out;
}

function aceLineAdminSummary(clientUser, refreshQuota) {
  return aceLineRun_(clientUser, 'line.view', function(me, ss) {
    var links = aceLineReadLinks_();
    var active = links.filter(function(l) { return l.status === 'ACTIVE' || l.status === 'BLOCKED'; });
    var log = aceLineReadLog_();
    var month = todayKey_().slice(0, 7);
    var monthLog = log.filter(function(r) { return r.at.slice(0, 7) === month; });
    var perUser = {};
    log.forEach(function(r) {
      if (!r.lineUserId) return;
      var p = perUser[r.lineUserId] = perUser[r.lineUserId] || { sent: 0, failed: 0, received: 0, lastOut: '', lastIn: '' };
      if (r.direction === 'OUT') { if (r.status === 'SENT') p.sent++; else if (r.status === 'FAILED') p.failed++; p.lastOut = r.at; }
      else { p.received++; p.lastIn = r.at; }
    });
    var row = function(type, key, name, team, employeeId, extra) {
      var l = aceLineMatch_(active, { type: type, key: key, employeeId: employeeId, stgeName: name, team: team })[0];
      var st = l ? perUser[l.lineUserId] || {} : {};
      return Object.assign({ type: type, key: key, name: name, team: team, employeeId: employeeId, status: l ? l.status : 'NONE', lineName: l ? l.lineName : '', linkedAt: l ? l.linkedAt : '',
        linkId: l ? l.linkId : '', sent: st.sent || 0, failed: st.failed || 0, received: st.received || 0, lastOut: st.lastOut || '', lastIn: st.lastIn || '' }, extra || {});
    };
    var people = readActiveRoster_(ss).map(function(p) { return row('EMPLOYEE', aceHubPersonId_(p), p.stgeName, p.team, p.employeeId || '', { role: p.role }); });
    var admins = [];
    var adminSheet = ss.getSheetByName('Admin_Users');
    if (adminSheet && adminSheet.getLastRow() > 1) {
      adminSheet.getDataRange().getValues().slice(1).forEach(function(r) {
        var u = String(r[0] || '').trim(), role = String(r[3] || '').trim();
        if (u && aceLineStaffType_(role)) admins.push(row(aceLineStaffType_(role), aceLineLower_(u), String(r[2] || '').trim() || u, '', '', { role: role === RECRUITER_ROLE_ ? 'HR รับสมัคร' : role }));
      });
    }
    var everyone = people.concat(admins);
    var s = aceLineSettings_();
    var superAdmin = me.perms.indexOf('line.settings') >= 0;
    var teams = {};
    people.forEach(function(p) { teams[p.team] = teams[p.team] || { team: p.team, total: 0, linked: 0 }; teams[p.team].total++; if (p.status === 'ACTIVE') teams[p.team].linked++; });
    var byEvent = {};
    monthLog.filter(function(r) { return r.direction === 'OUT' && r.kind !== 'REPLY' && r.status === 'SENT'; }).forEach(function(r) { var k = r.event || r.kind; byEvent[k] = (byEvent[k] || 0) + 1; });
    return {
      me: { type: me.type, name: me.name, perms: me.perms },
      configured: aceLineConfigured_(),
      settings: { basicId: s.basicId, botName: s.botName, events: s.events, incomingAck: s.incomingAck, adminApprove: s.adminApprove, employeeKpi: s.employeeKpi, richMenu: !!s.richMenu.employee },
      eventLabels: ACE_LINE_EVENTS,
      webhookUrl: superAdmin ? aceLineWebhookUrl_() : '',
      flag: superAdmin ? aceLineFlagRaw_() : null,
      people: people, admins: admins,
      teams: Object.keys(teams).sort().map(function(k) { return teams[k]; }),
      stats: {
        employees: people.length, employeesLinked: people.filter(function(p) { return p.status === 'ACTIVE'; }).length,
        adminsLinked: admins.filter(function(p) { return p.status === 'ACTIVE'; }).length, blocked: everyone.filter(function(p) { return p.status === 'BLOCKED'; }).length,
        sentMonth: monthLog.filter(function(r) { return r.direction === 'OUT' && r.status === 'SENT' && r.kind !== 'REPLY'; }).length,
        failedMonth: monthLog.filter(function(r) { return r.direction === 'OUT' && r.status === 'FAILED'; }).length,
        receivedMonth: monthLog.filter(function(r) { return r.direction === 'IN'; }).length,
        byEvent: byEvent
      },
      quota: aceLineConfigured_() ? aceLineQuota_(!!refreshQuota) : null,
      unknownSenders: log.filter(function(r) { return r.direction === 'IN' && !r.key && (r.event === 'TEXT' || r.event === 'NON_TEXT'); }).length
    };
  });
}

function aceLineAdminLog(clientUser, filter) {
  return aceLineRun_(clientUser, 'line.view', function() {
    var f = filter || {};
    var dir = String(f.direction || 'ALL'), q = aceLineLower_(f.q), status = String(f.status || 'ALL'), key = String(f.key || '');
    var month = /^\d{4}-\d{2}$/.test(String(f.month || '')) ? String(f.month) : '';
    var rows = aceLineReadLog_().filter(function(r) {
      if (dir !== 'ALL' && r.direction !== dir) return false;
      if (status !== 'ALL' && r.status !== status) return false;
      if (month && r.at.slice(0, 7) !== month) return false;
      if (key && r.key !== key) return false;
      if (q && (r.name + ' ' + r.text + ' ' + r.event + ' ' + r.error).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var total = rows.length;
    return { total: total, rows: rows.slice(-300).reverse().map(function(r) { return { at: r.at, direction: r.direction, kind: r.kind, event: r.event, type: r.type, key: r.key, name: r.name || (r.direction === 'IN' ? 'ยังไม่เชื่อมบัญชี' : ''), text: r.text, status: r.status, error: r.error, by: r.by }; }) };
  });
}

// target: { mode: 'ALL'|'EMPLOYEES'|'ADMINS'|'TEAM'|'PEOPLE', team, keys: [ 'EMPLOYEE|key', 'ADMIN|user' ] }
function aceLineAdminSend(clientUser, target, text) {
  return aceLineRun_(clientUser, 'line.send', function(me, ss, cid) {
    if (!aceLineConfigured_()) return aceHubFail_('NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่า LINE OA');
    var msg = aceLineClean_(text, 2000);
    if (!msg) return aceHubFail_('VALIDATION', 'กรุณาพิมพ์ข้อความ');
    var t = target || {};
    var links = aceLineActiveLinks_();
    var targets;
    if (t.mode === 'ALL') targets = links;
    else if (t.mode === 'EMPLOYEES') targets = links.filter(function(l) { return l.type === 'EMPLOYEE'; });
    else if (t.mode === 'ADMINS') targets = links.filter(function(l) { return l.type === 'ADMIN'; });
    else if (t.mode === 'TEAM') targets = links.filter(function(l) { return l.type === 'EMPLOYEE' && aceLineLower_(l.team) === aceLineLower_(t.team); });
    else if (t.mode === 'PEOPLE') {
      var keys = (Array.isArray(t.keys) ? t.keys : []).slice(0, 500).map(String);
      targets = links.filter(function(l) { return keys.indexOf(l.type + '|' + l.key) >= 0; });
    } else return aceHubFail_('VALIDATION', 'กรุณาเลือกผู้รับ');
    if (!targets.length) return aceHubFail_('NO_RECIPIENTS', 'ไม่มีผู้รับที่เชื่อม LINE ไว้ในกลุ่มที่เลือก');
    var full = '📣 ข้อความจาก ' + me.name + '\n' + msg;
    var res = aceLineSendTo_(targets, full, { kind: targets.length > 1 ? 'MULTICAST' : 'PUSH', event: 'ADMIN_MESSAGE', by: me.name });
    aceLineAudit_(me, 'LINE_SEND', t.mode || '', { recipients: targets.length, sent: res.sent, failed: res.failed }, cid);
    try { aceLineCache_().remove('ACE_LINE_QUOTA'); } catch (e) {}
    if (!res.sent) return aceHubFail_('SEND_FAILED', 'ส่งไม่สำเร็จ: ' + res.error);
    return { sent: res.sent, failed: res.failed, error: res.error };
  });
}

function aceLineAdminUnlink(clientUser, linkId) {
  return aceLineRun_(clientUser, 'line.unlink', function(me, ss, cid) {
    var link = aceLineReadLinks_().filter(function(l) { return l.linkId === String(linkId || ''); })[0];
    if (!link) return aceHubFail_('NOT_FOUND', 'ไม่พบการเชื่อมนี้');
    aceLineSetLink_(link.linkId, { Status: 'UNLINKED', UpdatedAt: nowText_(), UpdatedBy: me.name });
    if (link.type === 'ADMIN') aceLineUnlinkUserMenu_(link.lineUserId);
    aceLineAudit_(me, 'LINE_UNLINK', link.linkId, { name: link.name }, cid);
    return { unlinked: true };
  });
}

// Super Admin: save the token (write-only), basic ID and which events go to LINE.
function aceLineSaveConfig(clientUser, input) {
  return aceLineRun_(clientUser, 'line.settings', function(me, ss, cid) {
    var inp = input || {};
    var changed = [];
    if (typeof inp.token === 'string' && inp.token.trim()) {
      var tok = inp.token.trim();
      if (!/^[A-Za-z0-9+/=._-]{30,400}$/.test(tok)) return aceHubFail_('VALIDATION', 'Channel access token ไม่ถูกรูปแบบ (คัดลอกจาก LINE Developers แท็บ Messaging API)');
      aceLineProps_().setProperty(ACE_LINE_TOKEN_KEY, tok);
      aceLineCache_().remove('ACE_LINE_QUOTA');
      changed.push('token');
    }
    var patch = {};
    if (typeof inp.basicId === 'string') {
      var b = aceLineNormalizeBasicId_(inp.basicId);
      if (inp.basicId.trim() && !b) return aceHubFail_('VALIDATION', 'LINE ID ของ OA ไม่ถูกต้อง (เช่น @123abcde)');
      patch.basicId = b; changed.push('basicId');
    }
    if (inp.events && typeof inp.events === 'object') {
      patch.events = {};
      Object.keys(ACE_LINE_EVENTS).forEach(function(k) { if (typeof inp.events[k] === 'boolean') patch.events[k] = inp.events[k]; });
      changed.push('events');
    }
    if (typeof inp.incomingAck === 'boolean') { patch.incomingAck = inp.incomingAck; changed.push('incomingAck'); }
    if (typeof inp.adminApprove === 'boolean') { patch.adminApprove = inp.adminApprove; changed.push('adminApprove'); }
    if (typeof inp.employeeKpi === 'boolean') { patch.employeeKpi = inp.employeeKpi; changed.push('employeeKpi'); }
    var s = aceLineSaveSettings_(patch);
    aceLineAudit_(me, 'LINE_CONFIG_SAVE', 'settings', { changed: changed }, cid);
    return { settings: s, configured: aceLineConfigured_() };
  });
}

// Super Admin: checks the token with LINE and fills in the OA's basic ID and name.
function aceLineTestConnection(clientUser) {
  return aceLineRun_(clientUser, 'line.settings', function() {
    if (!aceLineConfigured_()) return aceHubFail_('NOT_CONFIGURED', 'กรุณาใส่ Channel access token ก่อน');
    var info = aceLineApi_('get', '/info');
    if (!info.ok) return aceHubFail_('LINE_ERROR', info.error);
    var patch = { botName: String(info.data.displayName || '') };
    var b = aceLineNormalizeBasicId_(info.data.premiumId || info.data.basicId);
    if (b) patch.basicId = b;
    var s = aceLineSaveSettings_(patch);
    var ep = aceLineApi_('get', '/channel/webhook/endpoint');
    return { botName: s.botName, basicId: s.basicId, chatMode: String(info.data.chatMode || ''), webhookUrl: aceLineWebhookUrl_(),
      webhookSet: ep.ok ? String(ep.data.endpoint || '') : '', webhookActive: ep.ok ? !!ep.data.active : null,
      webhookMatches: ep.ok ? String(ep.data.endpoint || '') === aceLineWebhookUrl_() : null, quota: aceLineQuota_(true) };
  }, { ignoreFlag: true });
}

// Super Admin: writes this portal's webhook URL into the LINE channel (same as pasting it in the console).
function aceLineSetWebhook(clientUser) {
  return aceLineRun_(clientUser, 'line.settings', function(me, ss, cid) {
    if (!aceLineConfigured_()) return aceHubFail_('NOT_CONFIGURED', 'กรุณาใส่ Channel access token ก่อน');
    var url = aceLineWebhookUrl_();
    if (!url) return aceHubFail_('NO_URL', 'ไม่พบ URL ของเว็บแอป');
    var res = aceLineApi_('put', '/channel/webhook/endpoint', { endpoint: url });
    if (!res.ok) return aceHubFail_('LINE_ERROR', res.error);
    aceLineAudit_(me, 'LINE_WEBHOOK_SET', 'webhook', {}, cid);
    return { webhookUrl: url };
  }, { ignoreFlag: true });
}

// Super Admin: puts the ACE WORK menu under the LINE chat (employee menu for everyone, admin menu for linked admins).
function aceLineSetupRichMenu(clientUser, remove) {
  return aceLineRun_(clientUser, 'line.settings', function(me, ss, cid) {
    if (!aceLineConfigured_()) return aceHubFail_('NOT_CONFIGURED', 'กรุณาใส่ Channel access token ก่อน');
    var out;
    try { out = remove ? aceLineRemoveRichMenus_() : aceLineInstallRichMenus_(); } catch (e) { return aceHubFail_('LINE_ERROR', String(e && e.message ? e.message : e)); }
    aceLineAudit_(me, remove ? 'LINE_RICHMENU_REMOVE' : 'LINE_RICHMENU_SET', 'richmenu', out, cid);
    return out;
  }, { ignoreFlag: true });
}

// Super Admin: sends a test message to their own linked LINE.
function aceLineSendTest(clientUser) {
  return aceLineRun_(clientUser, 'line.self', function(me) {
    var link = aceLineMatch_(aceLineActiveLinks_(), me)[0];
    if (!link) return aceHubFail_('NOT_LINKED', 'บัญชีนี้ยังไม่ได้เชื่อม LINE');
    var res = aceLineSendTo_([link], aceLineFormat_('ทดสอบการแจ้งเตือน', 'ถ้าเห็นข้อความนี้ แปลว่าระบบส่งแจ้งเตือนถึง LINE ของคุณได้แล้ว'), { event: 'TEST', by: me.name });
    if (!res.sent) return aceHubFail_('SEND_FAILED', 'ส่งไม่สำเร็จ: ' + res.error);
    return { sent: 1 };
  });
}

function aceLineSetFlag(clientUser, value) {
  return aceLineRun_(clientUser, 'line.settings', function(me, ss, cid) {
    var v = value === true ? true : (Array.isArray(value) ? value.map(function(x) { return String(x).trim(); }).filter(Boolean).slice(0, 100) : false);
    var key = typeof ACE_HUB_FLAGS_KEY !== 'undefined' ? ACE_HUB_FLAGS_KEY : 'ACE_HUB_FLAGS';
    var flags = aceHubReadJsonProp_(key, {});
    var before = flags.line;
    flags.line = v;
    aceLineProps_().setProperty(key, JSON.stringify(flags));
    if (typeof bumpDataVersion_ === 'function') bumpDataVersion_();
    aceLineAudit_(me, 'HUB_FLAG_SET', 'line', { before: before, after: v }, cid);
    return { flag: aceLineFlagRaw_() };
  }, { ignoreFlag: true });
}

/* ------------------------------ Page include ------------------------------ */

function aceLineClientInclude_() {
  try {
    if (!aceLineFlagAnyOn_()) return '';
    try { return HtmlService.createHtmlOutputFromFile('AceLineUI').getContent(); } catch (e) {}
    return typeof aceLineEmbeddedUi_ === 'function' ? aceLineEmbeddedUi_() : '';
  } catch (e) { return ''; }
}

/* --------------------- Owner functions (run in the editor) --------------------- */

// Non-destructive, idempotent: creates the ACE_LINE_* sheets and a webhook key, and turns the page on.
// Pilot: aceSetupLine(['Meen']) shows the page only to the listed usernames / stage names.
function aceSetupLine(pilotNames) {
  aceLineInit_();
  var ss = getDatabase();
  var created = [];
  Object.keys(ACE_LINE_HEADERS).forEach(function(name) {
    var existed = !!ss.getSheetByName(name);
    ensureSheetWithHeaders_(ss, name, ACE_LINE_HEADERS[name]);
    if (!existed) created.push(name);
  });
  aceLineWebhookKey_(true);
  var key = typeof ACE_HUB_FLAGS_KEY !== 'undefined' ? ACE_HUB_FLAGS_KEY : 'ACE_HUB_FLAGS';
  var flags = aceHubReadJsonProp_(key, {});
  flags.line = Array.isArray(pilotNames) && pilotNames.length ? pilotNames.map(String) : true;
  aceLineProps_().setProperty(key, JSON.stringify(flags));
  if (typeof bumpDataVersion_ === 'function') bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_LINE_SETUP', '', 'เปิด LINE แจ้งเตือน ' + ACE_LINE_VERSION + ' สร้างชีต: ' + (created.join(', ') || 'มีครบแล้ว'));
  var msg = 'LINE แจ้งเตือน ' + ACE_LINE_VERSION + ' เปิดแล้ว (' + (flags.line === true ? 'ทุกคน' : 'เฉพาะ ' + flags.line.join(', ')) + '). Token: ' + (aceLineConfigured_() ? 'ตั้งแล้ว' : 'ยังไม่ได้ตั้ง') + '. Webhook URL: ' + aceLineWebhookUrl_();
  console.log(msg);
  return msg;
}

// Run once in the editor if you prefer not to paste the token in the page: aceLineSetToken('xxxx').
function aceLineSetToken(token) {
  var t = String(token || '').trim();
  if (t.length < 30) throw new Error('ใส่ Channel access token (long-lived) จาก LINE Developers');
  aceLineProps_().setProperty(ACE_LINE_TOKEN_KEY, t);
  var info = aceLineApi_('get', '/info');
  if (info.ok) {
    var b = aceLineNormalizeBasicId_(info.data.premiumId || info.data.basicId);
    aceLineSaveSettings_(b ? { basicId: b, botName: String(info.data.displayName || '') } : { botName: String(info.data.displayName || '') });
  }
  var msg = info.ok ? 'บันทึก token แล้ว เชื่อมกับ OA "' + info.data.displayName + '" (' + (info.data.basicId || '') + ')' : 'บันทึก token แล้ว แต่ตรวจกับ LINE ไม่ผ่าน: ' + info.error;
  console.log(msg + '\nWebhook URL: ' + aceLineWebhookUrl_());
  return msg;
}

function aceDisableLine() {
  var key = typeof ACE_HUB_FLAGS_KEY !== 'undefined' ? ACE_HUB_FLAGS_KEY : 'ACE_HUB_FLAGS';
  var flags = aceHubReadJsonProp_(key, {});
  flags.line = false;
  aceLineProps_().setProperty(key, JSON.stringify(flags));
  if (typeof bumpDataVersion_ === 'function') bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_LINE_DISABLE', '', 'ปิด LINE แจ้งเตือน (การเชื่อมและประวัติยังอยู่ในชีต ACE_LINE_*)');
  console.log('ปิด LINE แจ้งเตือนแล้ว');
  return 'disabled';
}

// Checks the parts that need no LINE account: code matching, recipient matching, formatting.
function aceLineSelfTest() {
  var links = [{ type: 'EMPLOYEE', key: 'EMP1', employeeId: 'EMP1', name: 'Mint', team: 'A', lineUserId: 'U' + new Array(33).join('a') },
    { type: 'EMPLOYEE', key: 'N:Bow|B', employeeId: '', name: 'Bow', team: 'B', lineUserId: 'U' + new Array(33).join('b') },
    { type: 'ADMIN', key: 'admin', name: 'Admin', team: '', lineUserId: 'U' + new Array(33).join('c') }];
  var a = aceLineMatch_(links, { type: 'EMPLOYEE', employeeId: 'emp1' }).length === 1;
  var b = aceLineMatch_(links, { type: 'EMPLOYEE', stgeName: 'bow', team: 'b' }).length === 1;
  var c = aceLineMatch_(links, { type: 'ADMIN', key: 'ADMIN:Admin' }).length === 1;
  var d = aceLineMatch_(links, { type: 'EMPLOYEE', stgeName: 'Mint', team: 'Z' }).length === 0;
  var e = aceLineNormalizeBasicId_('123abcd') === '@123abcd' && aceLineNormalizeBasicId_('bad id!') === '';
  var ok = a && b && c && d && e;
  var msg = (ok ? 'PASS' : 'FAIL') + ' LINE: byId ' + a + ', byName ' + b + ', admin ' + c + ', other team ' + d + ', basicId ' + e + ' · token ' + (aceLineConfigured_() ? 'ตั้งแล้ว' : 'ยังไม่ได้ตั้ง') + ' · flag ' + JSON.stringify(aceLineFlagRaw_());
  console.log(msg);
  return msg;
}

/* ---- BEGIN EMBEDDED AceLineUI.html (generated by tools/embed-line-ui.js, do not edit by hand) ---- */
function aceLineEmbeddedUi_() {
  return "<!-- ACE OPERATIONS HUB · LINE OA page module (personal LINE notifications + admin summary).\nIncluded through aceHubClientInclude_ only while the feature flag ACE_HUB_FLAGS.line is on.\nA copy is embedded in AceLine.gs (node tools/embed-line-ui.js), so this HTML file is optional.\nNote for editors: Apps Script strips line comments from served pages with a parser that\nis confused by tags inside script strings, so the script below uses only block comments,\nnever writes a double slash, and writes tags in strings with \\x3C. -->\n<style>\n#view-ace-line { --ln-ink: var(--lx-ink, #1b1b1a); --ln-line: var(--lx-line-soft, #ebe9f2); --ln-accent: #7254cc; --ln-green: #06c755; --ln-muted: #77748a; }\n#view-ace-line .ln-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: .75rem; margin-bottom: 1rem; }\n#view-ace-line .ln-head h2 { font-size: 1.35rem; margin: 0; font-weight: 600; }\n#view-ace-line .ln-sub, #view-ace-line .ln-note, #aceLnModal .ln-note { color: var(--ln-muted); font-size: .82rem; }\n#view-ace-line .ln-tabs { display: flex; gap: .35rem; flex-wrap: wrap; border-bottom: 1px solid var(--ln-line); margin-bottom: 1rem; }\n#view-ace-line .ln-tabs button { border: 0; background: transparent; padding: .55rem .85rem; border-bottom: 2px solid transparent; color: var(--ln-muted); font-weight: 500; }\n#view-ace-line .ln-tabs button.active { color: var(--ln-ink); border-bottom-color: var(--ln-accent); }\n#view-ace-line button:focus-visible, #view-ace-line a:focus-visible { outline: 2px solid var(--ln-accent); outline-offset: 2px; }\n#view-ace-line .ln-panel { background: #fff; border: 1px solid var(--ln-line); border-radius: 14px; padding: 1rem; margin-bottom: 1rem; }\n#view-ace-line .ln-panel h3 { font-size: 1rem; font-weight: 600; margin-bottom: .75rem; }\n#view-ace-line .ln-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .75rem; margin-bottom: 1rem; }\n#view-ace-line .ln-card { background: #fff; border: 1px solid var(--ln-line); border-radius: 12px; padding: .75rem .9rem; }\n#view-ace-line .ln-card b { display: block; font-size: 1.3rem; font-variant-numeric: tabular-nums; }\n#view-ace-line .ln-card span { font-size: .78rem; color: var(--ln-muted); }\n#view-ace-line .ln-bar { height: 6px; background: #f0eef5; border-radius: 99px; overflow: hidden; margin-top: .4rem; }\n#view-ace-line .ln-bar i { display: block; height: 100%; background: var(--ln-green); }\n#view-ace-line .ln-toolbar { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin-bottom: .75rem; }\n#view-ace-line .ln-toolbar .form-control, #view-ace-line .ln-toolbar .form-select { width: auto; min-width: 9rem; }\n#view-ace-line table.ln-table { width: 100%; font-size: .85rem; }\n#view-ace-line table.ln-table th { color: var(--ln-muted); font-weight: 500; border-bottom: 1px solid var(--ln-line); padding: .4rem; white-space: nowrap; }\n#view-ace-line table.ln-table td { border-bottom: 1px solid var(--ln-line); padding: .45rem .4rem; vertical-align: top; }\n#view-ace-line table.ln-table td.n, #view-ace-line table.ln-table th.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }\n#view-ace-line .ln-msg { max-width: 28rem; white-space: pre-wrap; word-break: break-word; }\n#view-ace-line .ln-code { font-size: 2.4rem; letter-spacing: .35rem; font-weight: 700; font-variant-numeric: tabular-nums; }\n#view-ace-line .ln-steps { counter-reset: s; list-style: none; padding: 0; margin: 0; }\n#view-ace-line .ln-steps li { position: relative; padding: .2rem 0 .7rem 2.2rem; }\n#view-ace-line .ln-steps li::before { counter-increment: s; content: counter(s); position: absolute; left: 0; top: .1rem; width: 1.6rem; height: 1.6rem; border-radius: 50%; background: #f1edfb; color: var(--ln-accent); font-weight: 700; display: flex; align-items: center; justify-content: center; font-size: .85rem; }\n#view-ace-line .btn-line { background: var(--ln-green); border-color: var(--ln-green); color: #fff; }\n#view-ace-line .btn-line:hover { background: #05b04c; color: #fff; }\n#view-ace-line .ln-chips { display: flex; flex-wrap: wrap; gap: .35rem; }\n#view-ace-line .ln-chip { border: 1px solid var(--ln-line); border-radius: 999px; padding: .15rem .6rem; font-size: .8rem; background: #faf9fd; }\n#view-ace-line .ln-checks { max-height: 14rem; overflow: auto; border: 1px solid var(--ln-line); border-radius: 8px; padding: .5rem; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .2rem .8rem; font-size: .85rem; }\n#view-ace-line .ln-copy { display: flex; gap: .4rem; }\n#view-ace-line .ln-copy button { white-space: nowrap; flex: 0 0 auto; }\n#view-ace-line .ln-copy input { font-family: ui-monospace, monospace; font-size: .78rem; }\n.ln-badge { display: inline-block; padding: .12rem .5rem; border-radius: 999px; font-size: .72rem; font-weight: 600; white-space: nowrap; background: #efeef3; color: #5d5a6e; }\n.ln-badge.s-ACTIVE, .ln-badge.s-SENT { background: #e2f4e8; color: #17663a; }\n.ln-badge.s-BLOCKED, .ln-badge.s-FAILED { background: #fbe3e3; color: #8f1d1d; }\n.ln-badge.s-RECEIVED { background: #e3ebfb; color: #1d3f8f; }\n.ln-badge.s-NONE { background: #f3f2f6; color: #8a879a; }\n@media (max-width: 768px) {\n#view-ace-line .ln-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n#view-ace-line .ln-tabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }\n#view-ace-line .ln-tabs button { white-space: nowrap; flex: 0 0 auto; }\n#view-ace-line .ln-toolbar .form-control, #view-ace-line .ln-toolbar .form-select { min-width: 0; flex: 1 1 45%; }\n#view-ace-line .ln-checks { grid-template-columns: 1fr 1fr; }\n#view-ace-line .ln-hide-sm { display: none; }\n}\n</style>\n<section id=\"view-ace-line\" class=\"d-none\" aria-labelledby=\"aceLnTitle\">\n<div class=\"ln-head\">\n<div>\n<h2 id=\"aceLnTitle\">LINE แจ้งเตือน</h2>\n<div class=\"ln-sub\" id=\"aceLnSub\">รับแจ้งเตือนส่วนตัวผ่าน LINE OA ของบริษัท</div>\n</div>\n</div>\n<div class=\"ln-tabs\" id=\"aceLnTabs\" role=\"tablist\"></div>\n<div data-ln-pane=\"me\" class=\"d-none\" id=\"aceLnMe\"></div>\n<div data-ln-pane=\"overview\" class=\"d-none\" id=\"aceLnOverview\"></div>\n<div data-ln-pane=\"log\" class=\"d-none\">\n<div class=\"ln-toolbar\">\n<select class=\"form-select form-select-sm\" id=\"aceLnLogDir\" aria-label=\"ทิศทาง\"><option value=\"ALL\">ทั้งหมด</option><option value=\"OUT\">ส่งออก</option><option value=\"IN\">ได้รับจาก LINE</option></select>\n<select class=\"form-select form-select-sm\" id=\"aceLnLogStatus\" aria-label=\"สถานะ\"><option value=\"ALL\">ทุกสถานะ</option><option value=\"SENT\">ส่งสำเร็จ</option><option value=\"FAILED\">ส่งไม่สำเร็จ</option><option value=\"RECEIVED\">ได้รับ</option></select>\n<input type=\"month\" class=\"form-control form-control-sm\" id=\"aceLnLogMonth\" aria-label=\"เดือน\">\n<input class=\"form-control form-control-sm\" id=\"aceLnLogQ\" placeholder=\"ค้นหาชื่อ / ข้อความ\" aria-label=\"ค้นหา\">\n<button type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceLnLogGo\">ค้นหา</button>\n</div>\n<div class=\"ln-panel\" id=\"aceLnLog\"></div>\n</div>\n<div data-ln-pane=\"send\" class=\"d-none\">\n<div class=\"ln-panel\">\n<h3>ส่งข้อความถึงพนักงานทาง LINE</h3>\n<div class=\"ln-toolbar\">\n<select class=\"form-select form-select-sm\" id=\"aceLnSendMode\" aria-label=\"ผู้รับ\">\n<option value=\"EMPLOYEES\">พนักงานทุกคนที่เชื่อม LINE</option>\n<option value=\"TEAM\">เฉพาะทีม</option>\n<option value=\"PEOPLE\">เลือกรายคน</option>\n<option value=\"ADMINS\">ผู้ดูแลทุกคนที่เชื่อม LINE</option>\n<option value=\"ALL\">ทุกคน (พนักงาน + ผู้ดูแล)</option>\n</select>\n<select class=\"form-select form-select-sm d-none\" id=\"aceLnSendTeam\" aria-label=\"ทีม\"></select>\n</div>\n<div id=\"aceLnSendPeople\" class=\"d-none mb-2\"></div>\n<textarea class=\"form-control\" id=\"aceLnSendText\" rows=\"4\" maxlength=\"2000\" placeholder=\"พิมพ์ข้อความ (สูงสุด 2,000 ตัวอักษร)\" aria-label=\"ข้อความ\"></textarea>\n<div class=\"d-flex flex-wrap justify-content-between align-items-center gap-2 mt-2\">\n<span class=\"ln-note\" id=\"aceLnSendCount\"></span>\n<button type=\"button\" class=\"btn btn-sm btn-line\" id=\"aceLnSendGo\"><i class=\"fa-brands fa-line\"></i> ส่งทาง LINE</button>\n</div>\n<div class=\"ln-note mt-2\">ข้อความที่ส่งจากหน้านี้ใช้โควตาข้อความรายเดือนของ LINE OA (1 คน = 1 ข้อความ) คำตอบอัตโนมัติในแชทไม่ใช้โควตา</div>\n</div>\n</div>\n<div data-ln-pane=\"settings\" class=\"d-none\" id=\"aceLnSettings\"></div>\n</section>\n<div class=\"modal fade\" id=\"aceLnModal\" tabindex=\"-1\" aria-labelledby=\"aceLnModalTitle\" aria-hidden=\"true\">\n<div class=\"modal-dialog modal-dialog-scrollable modal-fullscreen-sm-down\">\n<div class=\"modal-content\">\n<div class=\"modal-header\"><h5 class=\"modal-title\" id=\"aceLnModalTitle\"></h5><button type=\"button\" class=\"btn-close\" data-bs-dismiss=\"modal\" aria-label=\"ปิด\"></button></div>\n<div class=\"modal-body\" id=\"aceLnModalBody\"></div>\n<div class=\"modal-footer\" id=\"aceLnModalFoot\"></div>\n</div>\n</div>\n</div>\n<script>\n(function aceLineModule() {\n'use strict';\nif (window.aceLineLoaded) return;\nwindow.aceLineLoaded = true;\nvar st = { boot: null, sum: null, tab: '', peopleFilter: 'ALL', peopleQ: '', code: null, codeTimer: null };\nvar EVENT_LABEL = { LEAVE_DECIDED: 'ผลการลา', OT_DECIDED: 'ผล OT', CORRECTION_DECIDED: 'ผลแก้เวลา', ADMIN_ALERTS: 'แจ้งผู้ดูแล', ADMIN_DIGEST: 'สรุปรายวัน', ADMIN_MESSAGE: 'ข้อความจากผู้ดูแล',\nTEST: 'ทดสอบ', LINKED: 'เชื่อมบัญชี', LINK_CODE: 'ส่งรหัสเชื่อม', COMMAND: 'คำสั่ง', TEXT: 'ข้อความ', NON_TEXT: 'รูป/สติกเกอร์', FOLLOW: 'เพิ่มเพื่อน', UNFOLLOW: 'บล็อก' };\nvar STATUS_LABEL = { ACTIVE: 'เชื่อมแล้ว', BLOCKED: 'บล็อก OA', NONE: 'ยังไม่เชื่อม', SENT: 'ส่งแล้ว', FAILED: 'ไม่สำเร็จ', RECEIVED: 'ได้รับ' };\nfunction T(tag, attrs, inner) { return '\\x3C' + tag + (attrs ? ' ' + attrs : '') + '>' + (inner == null ? '' : inner) + '\\x3C/' + tag + '>'; }\nfunction esc(v) { return String(v == null ? '' : v).replace(/[&\\x3C>\"']/g, function(c) { return { '&': '&amp;', '\\x3C': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]; }); }\nfunction el(id) { return document.getElementById(id); }\nfunction val(id) { var n = el(id); return n ? String(n.value || '').trim() : ''; }\nfunction toast(title, msg, type) { if (typeof showModalAlert === 'function') showModalAlert(title, msg, type || 'info'); }\nfunction isAdmin() { return !!(st.boot && st.boot.me.type === 'ADMIN'); }\nfunction can(p) { return !!(st.boot && st.boot.me.perms.indexOf(p) >= 0); }\nfunction badge(s) { return T('span', 'class=\"ln-badge s-' + esc(s) + '\"', esc(STATUS_LABEL[s] || s)); }\nfunction eventLabel(e) { if (!e) return ''; if (e.indexOf('WORK:') === 0) return 'แจ้งเตือน · ' + e.slice(5).toLowerCase().replace(/_/g, ' '); return EVENT_LABEL[e] || e; }\nfunction empty(text) { return T('div', 'class=\"text-center text-muted py-4\"', esc(text)); }\nfunction num(n) { return Number(n || 0).toLocaleString('th-TH'); }\nfunction thisMonth() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }\nfunction busy(btn, on) { if (btn) btn.disabled = !!on; }\nfunction rpc(method, args, onOk, onErr) {\nvar runner = google.script.run\n.withSuccessHandler(function(res) {\nif (res && res.ok) { onOk(res.data, res.meta); return; }\nvar e = res && res.error ? res.error : { code: 'UNKNOWN', message: 'ไม่ได้รับข้อมูลจากเซิร์ฟเวอร์' };\nif (onErr) onErr(e); else toast('ทำรายการไม่สำเร็จ', e.message, 'error');\n})\n.withFailureHandler(function(err) {\nvar e = { code: 'NETWORK', message: (err && err.message) || 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้' };\nif (onErr) onErr(e); else toast('ระบบขัดข้อง', e.message, 'error');\n});\nrunner[method].apply(runner, [currentUser].concat(args || []));\n}\nfunction modal(title, body, foot) {\nel('aceLnModalTitle').textContent = title;\nel('aceLnModalBody').innerHTML = body;\nel('aceLnModalFoot').innerHTML = foot || T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary\" data-bs-dismiss=\"modal\"', 'ปิด');\nbootstrap.Modal.getOrCreateInstance(el('aceLnModal')).show();\n}\nfunction closeModal() { var m = bootstrap.Modal.getInstance(el('aceLnModal')); if (m) m.hide(); }\nfunction ask(title, text, okLabel, onOk) {\nmodal(title, T('p', 'class=\"mb-0\"', esc(text)), T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary me-auto\" data-bs-dismiss=\"modal\"', 'ยกเลิก') + T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceLnAskOk\"', esc(okLabel)));\nel('aceLnAskOk').addEventListener('click', function() { onOk(el('aceLnAskOk')); });\n}\n/* ---------- Navigation (no change to existing tabs) ---------- */\nfunction installNav() {\nif (el('aceLnNavLink')) return;\nvar view = el('view-ace-line');\nvar login = el('view-login');\nvar host = login ? login.parentNode : el('main-content');\nif (!view || !host) return;\nhost.appendChild(view);\nvar modalNode = el('aceLnModal');\nif (modalNode && modalNode.parentNode !== document.body) document.body.appendChild(modalNode);\nvar link = document.createElement('a');\nlink.className = 'nav-link';\nlink.id = 'aceLnNavLink';\nlink.setAttribute('role', 'button');\nlink.setAttribute('tabindex', '0');\nlink.innerHTML = T('i', 'class=\"fa-brands fa-line\"', '') + ' ' + T('span', '', isAdmin() ? 'LINE OA' : 'LINE แจ้งเตือน');\nif (isAdmin()) {\nvar nav = el('navAdmin');\nif (!nav) return;\nvar title = el('aceNavTitle') || el('aceSchNavTitle') || el('aceWkNavTitle') || el('acePyNavTitle');\nif (!title) {\ntitle = document.createElement('div');\ntitle.className = 'nav-section-title';\ntitle.id = 'aceLnNavTitle';\ntitle.textContent = 'ACE Operations Hub';\nnav.insertBefore(title, nav.firstChild);\n}\nvar after = el('acePyNavLink') || el('aceWkNavLink') || el('aceSchNavLink') || el('aceNavLink') || title;\nnav.insertBefore(link, after.nextSibling);\n} else {\nvar navE = el('navEmployee');\nif (!navE) return;\nnavE.appendChild(link);\n}\nvar open = function() {\ndocument.querySelectorAll('.nav-link[data-tab], .mobile-nav-item').forEach(function(n) { n.classList.remove('active'); });\nif (window.innerWidth <= 768 && window.$) { $('#sidebar').removeClass('active'); $('#sidebarOverlay').removeClass('active'); $('body').removeClass('sidebar-open'); }\nopenPage();\n};\nlink.addEventListener('click', open);\nlink.addEventListener('keydown', function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });\nif (!window.aceLineShowViewWrapped) {\nwindow.aceLineShowViewWrapped = true;\nvar originalShowView = window.showView;\nwindow.showView = function() {\nvar v = el('view-ace-line'); if (v) v.classList.add('d-none');\nvar l = el('aceLnNavLink'); if (l) l.classList.remove('active');\nreturn originalShowView.apply(this, arguments);\n};\n}\n}\nfunction removeUi() {\n['aceLnNavLink', 'aceLnNavTitle'].forEach(function(id) { var n = el(id); if (n) n.parentNode.removeChild(n); });\nvar v = el('view-ace-line'); if (v) v.classList.add('d-none');\n}\nfunction tabsFor() {\nif (!isAdmin()) return [['me', 'LINE ของฉัน']];\nvar t = [['overview', 'ภาพรวม'], ['log', 'ประวัติข้อความ']];\nif (can('line.send')) t.push(['send', 'ส่งข้อความ']);\nt.push(['me', 'LINE ของฉัน']);\nif (can('line.settings')) t.push(['settings', 'ตั้งค่า']);\nreturn t;\n}\nfunction openPage(tab) {\nwindow.showView('view-login');\nel('view-login').classList.add('d-none');\nel('view-ace-line').classList.remove('d-none');\nel('aceLnNavLink').classList.add('active');\nwindow.aceCurrentTab = 'ace-line';\nwindow.scrollTo({ top: 0 });\nsetTab(tab || st.tab || (isAdmin() ? 'overview' : 'me'));\n}\nfunction setTab(tab) {\nst.tab = tab;\ndocument.querySelectorAll('#aceLnTabs button').forEach(function(b) { var on = b.getAttribute('data-ln-tab') === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });\ndocument.querySelectorAll('#view-ace-line [data-ln-pane]').forEach(function(p) { p.classList.toggle('d-none', p.getAttribute('data-ln-pane') !== tab); });\nif (tab === 'me') loadMe();\nif (tab === 'overview') loadSummary(false);\nif (tab === 'log') loadLog();\nif (tab === 'send') renderSend();\nif (tab === 'settings') renderSettings();\n}\nfunction setup() {\nel('aceLnTabs').innerHTML = tabsFor().map(function(t) { return T('button', 'type=\"button\" role=\"tab\" data-ln-tab=\"' + t[0] + '\"', esc(t[1])); }).join('');\nel('aceLnTitle').textContent = isAdmin() ? 'LINE OA' : 'LINE แจ้งเตือน';\nel('aceLnSub').textContent = isAdmin() ? 'สรุปการเชื่อม LINE รายบุคคล ข้อความที่ส่งและได้รับ และโควตา' : 'เชื่อม LINE ของคุณเพื่อรับแจ้งเตือนส่วนตัวจากระบบ';\nel('aceLnLogMonth').value = thisMonth();\n}\n/* ---------- My LINE (everyone) ---------- */\nfunction loadMe() {\nvar box = el('aceLnMe');\nbox.innerHTML = empty('กำลังโหลด…');\nrpc('aceLineBootstrap', [], function(d) { st.boot = Object.assign(st.boot, d); renderMe(); });\n}\nfunction renderMe() {\nvar b = st.boot, box = el('aceLnMe'), html = '';\nif (!b.configured) {\nbox.innerHTML = T('div', 'class=\"ln-panel\"', T('h3', '', 'ยังไม่พร้อมใช้งาน') + T('div', 'class=\"ln-note\"', isAdmin() && can('line.settings') ? 'ใส่ Channel access token ของ LINE OA ที่แท็บ \"ตั้งค่า\" ก่อน' : 'ผู้ดูแลยังไม่ได้ตั้งค่า LINE OA ของบริษัท'));\nreturn;\n}\nif (b.link && b.link.status === 'ACTIVE') {\nhtml += T('div', 'class=\"ln-panel\"',\nT('div', 'class=\"d-flex flex-wrap justify-content-between align-items-start gap-2\"',\nT('div', '', T('h3', 'class=\"mb-1\"', T('i', 'class=\"fa-brands fa-line\" style=\"color:#06c755\"', '') + ' เชื่อม LINE แล้ว') +\nT('div', '', esc(b.link.lineName || 'บัญชี LINE ของคุณ') + T('span', 'class=\"ln-note\"', ' · ตั้งแต่ ' + esc(b.link.linkedAt)))) +\nT('div', 'class=\"d-flex gap-2\"', (isAdmin() ? T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceLnTest\"', 'ส่งข้อความทดสอบ') : '') +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" id=\"aceLnUnlink\"', 'ยกเลิกการเชื่อม'))) +\nT('div', 'class=\"mt-3\"', T('div', 'class=\"ln-note mb-1\"', 'คุณจะได้รับแจ้งเตือนเหล่านี้ทาง LINE') + T('div', 'class=\"ln-chips\"', b.events.map(function(e) { return T('span', 'class=\"ln-chip\"', esc(e)); }).join(''))) +\nT('div', 'class=\"mt-3\"', T('div', 'class=\"ln-note mb-1\"', 'พิมพ์คำสั่งในแชท LINE ได้ทุกเมื่อ') + T('div', 'class=\"ln-chips\"', b.commands.map(function(c) { return T('span', 'class=\"ln-chip\"', esc(c)); }).join(''))));\n} else {\nvar blocked = b.link && b.link.status === 'BLOCKED';\nhtml += T('div', 'class=\"ln-panel\"', T('h3', '', blocked ? 'คุณบล็อก LINE OA อยู่' : 'เชื่อม LINE เพื่อรับแจ้งเตือนส่วนตัว') +\nT('ol', 'class=\"ln-steps\"',\nT('li', '', 'เพิ่ม LINE OA ของบริษัทเป็นเพื่อน' + (b.basicId ? ' (' + esc(b.basicId) + ')' : '') + (b.addFriendUrl ? T('div', 'class=\"mt-1\"', T('a', 'class=\"btn btn-sm btn-line\" target=\"_blank\" rel=\"noopener\" href=\"' + esc(b.addFriendUrl) + '\"', T('i', 'class=\"fa-brands fa-line\"', '') + ' เพิ่มเพื่อน')) : '')) +\n(blocked ? T('li', '', 'เลิกบล็อก แล้วระบบจะส่งแจ้งเตือนต่อตามเดิม') :\nT('li', '', 'กดขอรหัส แล้วส่งรหัส 6 หลักในแชท LINE OA (รหัสใช้ได้ 15 นาที)' + T('div', 'class=\"mt-2\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceLnCode\"', 'ขอรหัสเชื่อม LINE')) + T('div', 'id=\"aceLnCodeBox\" class=\"mt-2\"', ''))) +\nT('li', '', 'เมื่อ LINE ตอบว่า \"เชื่อมสำเร็จ\" กดรีเฟรชหน้านี้' + T('div', 'class=\"mt-1\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceLnRefresh\"', 'รีเฟรชสถานะ')))));\n}\nhtml += T('div', 'class=\"ln-panel\"', T('h3', '', 'ข้อความล่าสุดที่ส่งถึงคุณ') + (b.history && b.history.length ? T('table', 'class=\"ln-table\"',\nT('thead', '', T('tr', '', T('th', '', 'เวลา') + T('th', '', 'เรื่อง') + T('th', '', 'สถานะ'))) +\nT('tbody', '', b.history.map(function(h) { return T('tr', '', T('td', 'class=\"n\"', esc(h.at)) + T('td', '', T('div', 'class=\"ln-msg\"', esc(h.text))) + T('td', '', badge(h.status))); }).join(''))) : empty('ยังไม่มีข้อความ')));\nbox.innerHTML = html;\nif (st.code && el('aceLnCodeBox')) showCode(st.code);\n}\nfunction showCode(d) {\nst.code = d;\nvar box = el('aceLnCodeBox');\nif (!box) return;\nvar left = Math.max(0, Math.round((d.until - Date.now()) / 1000));\nif (!left) { box.innerHTML = T('div', 'class=\"ln-note\"', 'รหัสหมดอายุแล้ว กดขอรหัสใหม่'); st.code = null; return; }\nbox.innerHTML = T('div', 'class=\"ln-code\"', esc(d.code)) + T('div', 'class=\"ln-note mb-2\"', 'หมดอายุใน ' + Math.floor(left / 60) + ':' + ('0' + (left % 60)).slice(-2) + ' นาที · ใช้ได้ครั้งเดียว อย่าส่งรหัสให้คนอื่น') +\n(d.sendCodeUrl ? T('a', 'class=\"btn btn-sm btn-line\" target=\"_blank\" rel=\"noopener\" href=\"' + esc(d.sendCodeUrl) + '\"', T('i', 'class=\"fa-brands fa-line\"', '') + ' เปิด LINE แล้วส่งรหัสนี้') : T('div', 'class=\"ln-note\"', 'เปิดแชท LINE OA แล้วพิมพ์รหัสนี้'));\n}\nfunction requestCode(btn) {\nbusy(btn, true);\nrpc('aceLineCreateLinkCode', [], function(d) {\nbusy(btn, false);\nd.until = Date.now() + d.expiresInMin * 60000;\nshowCode(d);\nif (st.codeTimer) window.clearInterval(st.codeTimer);\nst.codeTimer = window.setInterval(function() { if (!st.code || !el('aceLnCodeBox')) { window.clearInterval(st.codeTimer); return; } showCode(st.code); }, 1000);\n}, function(e) { busy(btn, false); toast('ขอรหัสไม่สำเร็จ', e.message, 'error'); });\n}\n/* ---------- Overview (admins) ---------- */\nfunction loadSummary(refreshQuota) {\nvar box = el('aceLnOverview');\nif (!st.sum) box.innerHTML = empty('กำลังโหลด…');\nrpc('aceLineAdminSummary', [!!refreshQuota], function(d) { st.sum = d; renderOverview(); });\n}\nfunction renderOverview() {\nvar d = st.sum, s = d.stats, q = d.quota;\nvar pct = s.employees ? Math.round(s.employeesLinked * 100 / s.employees) : 0;\nvar quotaText = !d.configured ? 'ยังไม่ตั้งค่า' : !q ? '-' : q.error ? 'อ่านไม่ได้' : (q.limit === null ? num(q.used) + ' (ไม่จำกัด)' : num(q.used) + ' / ' + num(q.limit));\nvar quotaPct = q && q.limit ? Math.min(100, Math.round(q.used * 100 / q.limit)) : 0;\nvar cards = T('div', 'class=\"ln-card\"', T('span', '', 'พนักงานที่เชื่อม LINE') + T('b', '', num(s.employeesLinked) + ' / ' + num(s.employees)) + T('div', 'class=\"ln-bar\"', T('i', 'style=\"width:' + pct + '%\"', ''))) +\nT('div', 'class=\"ln-card\"', T('span', '', 'ส่งแจ้งเตือนเดือนนี้') + T('b', '', num(s.sentMonth)) + T('span', '', s.failedMonth ? 'ไม่สำเร็จ ' + num(s.failedMonth) : 'ไม่มีที่ล้มเหลว')) +\nT('div', 'class=\"ln-card\"', T('span', '', 'ข้อความจากพนักงานเดือนนี้') + T('b', '', num(s.receivedMonth)) + T('span', '', 'ผู้ดูแลที่เชื่อม ' + num(s.adminsLinked) + ' คน')) +\nT('div', 'class=\"ln-card\"', T('span', '', 'โควตา LINE เดือนนี้') + T('b', '', esc(quotaText)) + (quotaPct ? T('div', 'class=\"ln-bar\"', T('i', 'style=\"width:' + quotaPct + '%;background:' + (quotaPct > 85 ? '#d64545' : '#06c755') + '\"', '')) : '') +\nT('button', 'type=\"button\" class=\"btn btn-link btn-sm p-0\" id=\"aceLnQuota\"', 'อัปเดต'));\nvar warn = !d.configured ? T('div', 'class=\"alert alert-warning py-2\"', 'ยังไม่ได้เชื่อมกับ LINE OA ' + (can('line.settings') ? 'ไปที่แท็บ \"ตั้งค่า\" เพื่อใส่ token' : 'กรุณาแจ้ง Super Admin')) : '';\nvar teams = d.teams.length ? T('div', 'class=\"ln-panel\"', T('h3', '', 'แยกตามทีม') + T('div', 'class=\"ln-chips\"', d.teams.map(function(t) { return T('span', 'class=\"ln-chip\"', esc(t.team) + ' ' + t.linked + '/' + t.total); }).join(''))) : '';\nvar events = Object.keys(s.byEvent || {});\nvar evPanel = events.length ? T('div', 'class=\"ln-panel\"', T('h3', '', 'ส่งเดือนนี้ตามประเภท') + T('div', 'class=\"ln-chips\"', events.map(function(k) { return T('span', 'class=\"ln-chip\"', esc(eventLabel(k)) + ' ' + num(s.byEvent[k])); }).join(''))) : '';\nvar people = T('div', 'class=\"ln-panel\"',\nT('div', 'class=\"ln-toolbar\"', T('h3', 'class=\"mb-0 me-auto\"', 'รายบุคคล') +\nT('select', 'class=\"form-select form-select-sm\" id=\"aceLnPFilter\" aria-label=\"ตัวกรอง\"', [['ALL', 'ทั้งหมด'], ['ACTIVE', 'เชื่อมแล้ว'], ['NONE', 'ยังไม่เชื่อม'], ['BLOCKED', 'บล็อก OA'], ['ADMIN', 'ผู้ดูแล']].map(function(o) { return T('option', 'value=\"' + o[0] + '\"' + (st.peopleFilter === o[0] ? ' selected' : ''), o[1]); }).join('')) +\nT('input', 'class=\"form-control form-control-sm\" id=\"aceLnPQ\" placeholder=\"ค้นหาชื่อ / ทีม\" aria-label=\"ค้นหา\" value=\"' + esc(st.peopleQ) + '\"', null).replace('\\x3C/input>', '')) +\nT('div', 'class=\"table-responsive\"', T('table', 'class=\"ln-table\"', T('thead', '', T('tr', '', T('th', '', 'ชื่อ') + T('th', '', 'ทีม / บทบาท') + T('th', '', 'สถานะ') + T('th', 'class=\"ln-hide-sm\"', 'ชื่อ LINE') +\nT('th', 'class=\"n\"', 'ส่ง') + T('th', 'class=\"n\"', 'ไม่สำเร็จ') + T('th', 'class=\"n\"', 'ได้รับ') + T('th', 'class=\"ln-hide-sm\"', 'ล่าสุด') + T('th', '', ''))) + T('tbody', 'id=\"aceLnPBody\"', peopleRows()))));\nel('aceLnOverview').innerHTML = warn + T('div', 'class=\"ln-cards\"', cards) + teams + evPanel + people +\n(d.unknownSenders ? T('div', 'class=\"ln-note\"', 'มีข้อความจากบัญชี LINE ที่ยังไม่เชื่อม ' + num(d.unknownSenders) + ' ข้อความ (ดูได้ที่แท็บประวัติข้อความ)') : '');\n}\nfunction peopleRows() {\nvar d = st.sum, f = st.peopleFilter, q = st.peopleQ.toLowerCase();\nvar list = (f === 'ADMIN' ? d.admins : d.people.concat(f === 'ALL' ? d.admins : [])).filter(function(p) {\nif (f !== 'ALL' && f !== 'ADMIN' && p.status !== f) return false;\nreturn !q || (p.name + ' ' + p.team + ' ' + p.lineName + ' ' + (p.employeeId || '')).toLowerCase().indexOf(q) >= 0;\n});\nif (!list.length) return T('tr', '', T('td', 'colspan=\"9\"', empty('ไม่มีรายชื่อตามตัวกรอง')));\nreturn list.map(function(p) {\nvar acts = '';\nif (p.status === 'ACTIVE' && can('line.send')) acts += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark me-1\" data-ln-msg=\"' + esc(p.type + '|' + p.key) + '\" data-ln-name=\"' + esc(p.name) + '\"', 'ส่งข้อความ');\nif (p.linkId && can('line.unlink')) acts += T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" data-ln-unlink=\"' + esc(p.linkId) + '\" data-ln-name=\"' + esc(p.name) + '\"', 'ยกเลิก');\nreturn T('tr', '', T('td', '', T('a', 'href=\"#\" data-ln-hist=\"' + esc(p.key) + '\"', esc(p.name)) + (p.employeeId ? T('div', 'class=\"ln-note\"', esc(p.employeeId)) : '')) +\nT('td', '', esc(p.type !== 'EMPLOYEE' ? p.role : p.team + (p.role ? ' · ' + p.role : ''))) + T('td', '', badge(p.status) + (p.linkedAt ? T('div', 'class=\"ln-note\"', esc(p.linkedAt.slice(0, 10))) : '')) +\nT('td', 'class=\"ln-hide-sm\"', esc(p.lineName)) + T('td', 'class=\"n\"', num(p.sent)) + T('td', 'class=\"n\"', p.failed ? T('span', 'class=\"text-danger\"', num(p.failed)) : '0') + T('td', 'class=\"n\"', num(p.received)) +\nT('td', 'class=\"ln-hide-sm ln-note\"', esc([p.lastOut, p.lastIn].sort().pop() || '')) + T('td', 'class=\"text-nowrap\"', acts));\n}).join('');\n}\n/* ---------- Log (admins) ---------- */\nfunction loadLog(key) {\nvar box = el('aceLnLog');\nbox.innerHTML = empty('กำลังโหลด…');\nvar filter = { direction: val('aceLnLogDir'), status: val('aceLnLogStatus'), month: val('aceLnLogMonth'), q: val('aceLnLogQ'), key: key || '' };\nrpc('aceLineAdminLog', [filter], function(d) {\nbox.innerHTML = (key ? T('div', 'class=\"ln-note mb-2\"', 'แสดงเฉพาะคนที่เลือก · ' + T('a', 'href=\"#\" id=\"aceLnLogAll\"', 'แสดงทั้งหมด')) : '') + (d.rows.length ? T('div', 'class=\"ln-note mb-2\"', 'พบ ' + num(d.total) + ' รายการ' + (d.total > d.rows.length ? ' (แสดงล่าสุด ' + d.rows.length + ')' : '')) +\nT('div', 'class=\"table-responsive\"', T('table', 'class=\"ln-table\"', T('thead', '', T('tr', '', T('th', '', 'เวลา') + T('th', '', '') + T('th', '', 'ชื่อ') + T('th', '', 'ประเภท') + T('th', '', 'ข้อความ') + T('th', '', 'สถานะ'))) +\nT('tbody', '', d.rows.map(function(r) {\nreturn T('tr', '', T('td', 'class=\"n\"', esc(r.at)) + T('td', '', r.direction === 'IN' ? T('i', 'class=\"fa-solid fa-arrow-down text-primary\" title=\"ได้รับ\"', '') : T('i', 'class=\"fa-solid fa-arrow-up text-success\" title=\"ส่งออก\"', '')) +\nT('td', '', esc(r.name) + (r.type === 'ADMIN' || r.type === 'HR' ? T('div', 'class=\"ln-note\"', r.type === 'HR' ? 'HR' : 'ผู้ดูแล') : '')) + T('td', '', esc(eventLabel(r.event)) + (r.by && r.by !== 'system' ? T('div', 'class=\"ln-note\"', 'โดย ' + esc(r.by)) : '')) +\nT('td', '', T('div', 'class=\"ln-msg\"', esc(r.text))) + T('td', '', badge(r.status) + (r.error ? T('div', 'class=\"ln-note text-danger\"', esc(r.error)) : '')));\n}).join('')))) : empty('ไม่มีรายการ'));\n});\n}\n/* ---------- Send (admins) ---------- */\nfunction renderSend() {\nvar go = function() {\nvar d = st.sum;\nvar teams = d.teams.map(function(t) { return T('option', 'value=\"' + esc(t.team) + '\"', esc(t.team) + ' (' + t.linked + ' คนเชื่อมแล้ว)'); }).join('');\nel('aceLnSendTeam').innerHTML = teams;\nvar linked = d.people.concat(d.admins).filter(function(p) { return p.status === 'ACTIVE'; });\nel('aceLnSendPeople').innerHTML = linked.length ? T('div', 'class=\"ln-checks\"', linked.map(function(p) {\nreturn T('label', 'class=\"d-flex gap-1 align-items-center\"', '\\x3Cinput type=\"checkbox\" data-ln-pick=\"' + esc(p.type + '|' + p.key) + '\">' + esc(p.name) + T('span', 'class=\"ln-note\"', esc(p.type === 'ADMIN' ? 'ผู้ดูแล' : p.type === 'HR' ? 'HR' : p.team)));\n}).join('')) : empty('ยังไม่มีใครเชื่อม LINE');\nsyncSend();\n};\nif (st.sum) go(); else rpc('aceLineAdminSummary', [false], function(d) { st.sum = d; go(); });\n}\nfunction sendTarget() {\nvar mode = val('aceLnSendMode');\nvar t = { mode: mode };\nif (mode === 'TEAM') t.team = val('aceLnSendTeam');\nif (mode === 'PEOPLE') t.keys = Array.prototype.map.call(document.querySelectorAll('#aceLnSendPeople [data-ln-pick]:checked'), function(n) { return n.getAttribute('data-ln-pick'); });\nreturn t;\n}\nfunction countTarget(t) {\nif (!st.sum) return 0;\nvar all = st.sum.people.concat(st.sum.admins).filter(function(p) { return p.status === 'ACTIVE'; });\nif (t.mode === 'ALL') return all.length;\nif (t.mode === 'EMPLOYEES') return all.filter(function(p) { return p.type === 'EMPLOYEE'; }).length;\nif (t.mode === 'ADMINS') return all.filter(function(p) { return p.type === 'ADMIN'; }).length;\nif (t.mode === 'TEAM') return all.filter(function(p) { return p.type === 'EMPLOYEE' && p.team === t.team; }).length;\nreturn (t.keys || []).length;\n}\nfunction syncSend() {\nvar mode = val('aceLnSendMode');\nel('aceLnSendTeam').classList.toggle('d-none', mode !== 'TEAM');\nel('aceLnSendPeople').classList.toggle('d-none', mode !== 'PEOPLE');\nel('aceLnSendCount').textContent = 'จะส่งถึง ' + countTarget(sendTarget()) + ' คน';\n}\nfunction doSend(target, text, btn, after) {\nvar n = countTarget(target);\nif (!text) { toast('ข้อมูลไม่ครบ', 'กรุณาพิมพ์ข้อความ', 'warning'); return; }\nif (!n) { toast('ไม่มีผู้รับ', 'ไม่มีผู้รับที่เชื่อม LINE ไว้ในกลุ่มที่เลือก', 'warning'); return; }\nask('ยืนยันการส่ง', 'ส่งข้อความนี้ทาง LINE ถึง ' + n + ' คน (ใช้โควตา ' + n + ' ข้อความ) ส่งแล้วยกเลิกไม่ได้', 'ส่งเลย', function(okBtn) {\nbusy(okBtn, true); busy(btn, true);\nrpc('aceLineAdminSend', [target, text], function(d) {\nbusy(btn, false); closeModal();\ntoast('ส่งแล้ว', 'ส่งสำเร็จ ' + d.sent + ' คน' + (d.failed ? ' · ไม่สำเร็จ ' + d.failed + ' คน (' + d.error + ')' : ''), d.failed ? 'warning' : 'success');\nst.sum = null;\nif (after) after();\n}, function(e) { busy(okBtn, false); busy(btn, false); closeModal(); toast('ส่งไม่สำเร็จ', e.message, 'error'); });\n});\n}\nfunction messageOne(key, name) {\nmodal('ส่งข้อความถึง ' + name, T('textarea', 'class=\"form-control\" id=\"aceLnOneText\" rows=\"4\" maxlength=\"2000\" aria-label=\"ข้อความ\"', '') + T('div', 'class=\"ln-note mt-1\"', 'ใช้โควตา 1 ข้อความ'),\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-secondary me-auto\" data-bs-dismiss=\"modal\"', 'ยกเลิก') + T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceLnOneGo\"', 'ส่ง'));\nel('aceLnOneGo').addEventListener('click', function() {\nvar text = val('aceLnOneText');\nif (!text) { toast('ข้อมูลไม่ครบ', 'กรุณาพิมพ์ข้อความ', 'warning'); return; }\nvar b = el('aceLnOneGo'); busy(b, true);\nrpc('aceLineAdminSend', [{ mode: 'PEOPLE', keys: [key] }, text], function() { closeModal(); toast('ส่งแล้ว', 'ส่งถึง ' + name + ' แล้ว', 'success'); loadSummary(false); }, function(e) { busy(b, false); toast('ส่งไม่สำเร็จ', e.message, 'error'); });\n});\n}\n/* ---------- Settings (Super Admin) ---------- */\nfunction renderSettings() {\nvar go = function() {\nvar d = st.sum, s = d.settings;\nvar flag = d.flag === true ? 'all' : Array.isArray(d.flag) && d.flag.length ? 'pilot' : 'off';\nel('aceLnSettings').innerHTML =\nT('div', 'class=\"ln-panel\"', T('h3', '', '1. เชื่อมกับ LINE OA') +\nT('div', 'class=\"ln-note mb-2\"', 'LINE Developers → Provider → ช่อง Messaging API ของ OA → แท็บ Messaging API → Channel access token (long-lived) → Issue แล้วคัดลอกมาวาง ระบบเก็บไว้ใน Script Properties เท่านั้น ไม่แสดงซ้ำ') +\nT('div', 'class=\"ln-toolbar\"', '\\x3Cinput type=\"password\" class=\"form-control form-control-sm\" id=\"aceLnToken\" autocomplete=\"off\" placeholder=\"' + (d.configured ? 'ตั้งไว้แล้ว (ใส่ใหม่เพื่อเปลี่ยน)' : 'วาง Channel access token') + '\" style=\"min-width:18rem\" aria-label=\"Channel access token\">' +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceLnSaveToken\"', 'บันทึก & ตรวจสอบ')) +\nT('div', 'id=\"aceLnConn\" class=\"ln-note\"', d.configured ? 'เชื่อมแล้ว' + (s.botName ? ' กับ OA \"' + esc(s.botName) + '\"' : '') + (s.basicId ? ' (' + esc(s.basicId) + ')' : '') : 'ยังไม่ได้ใส่ token')) +\nT('div', 'class=\"ln-panel\"', T('h3', '', '2. Webhook (ให้ LINE ส่งข้อความเข้าระบบ)') +\nT('div', 'class=\"ln-copy mb-2\"', '\\x3Cinput class=\"form-control form-control-sm\" id=\"aceLnHook\" readonly value=\"' + esc(d.webhookUrl) + '\" aria-label=\"Webhook URL\">' + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceLnCopy\"', 'คัดลอก')) +\nT('div', 'class=\"ln-toolbar\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceLnSetHook\"', 'ตั้ง Webhook ให้อัตโนมัติ') + T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceLnCheck\"', 'ตรวจสอบการเชื่อมต่อ')) +\nT('div', 'class=\"ln-note\"', 'จากนั้นใน LINE Developers เปิด \"Use webhook\" และใน LINE Official Account Manager ปิด \"ข้อความตอบกลับอัตโนมัติ\" (Auto-reply) เพื่อให้ระบบตอบแทน · ปุ่ม Verify ใน LINE Developers อาจขึ้นว่าไม่สำเร็จเพราะ Google ส่งต่อ (302) แต่ข้อความยังเข้าระบบปกติ ให้ทดสอบโดยส่งข้อความจริง')) +\nT('div', 'class=\"ln-panel\"', T('h3', '', '3. แจ้งเตือนที่ส่งทาง LINE') +\nObject.keys(d.eventLabels).map(function(k) { return T('label', 'class=\"d-flex gap-2 align-items-center mb-1\"', '\\x3Cinput type=\"checkbox\" data-ln-ev=\"' + k + '\"' + (s.events[k] ? ' checked' : '') + '>' + esc(d.eventLabels[k])); }).join('') +\nT('label', 'class=\"d-flex gap-2 align-items-center mt-2\"', '\\x3Cinput type=\"checkbox\" id=\"aceLnAck\"' + (s.incomingAck ? ' checked' : '') + '>ตอบรับอัตโนมัติเมื่อพนักงานพิมพ์ข้อความทั่วไป (ไม่ใช้โควตา)') +\nT('label', 'class=\"d-flex gap-2 align-items-center\"', '\\x3Cinput type=\"checkbox\" id=\"aceLnApprove\"' + (s.adminApprove ? ' checked' : '') + '>ผู้ดูแลกดอนุมัติ / ไม่อนุมัติ วันลา OT แก้เวลา และคำขอ จากในแชท LINE ได้') +\nT('label', 'class=\"d-flex gap-2 align-items-center\"', '\\x3Cinput type=\"checkbox\" id=\"aceLnEmpKpi\"' + (s.employeeKpi ? ' checked' : '') + '>พนักงานพิมพ์ \"ยอด\" เพื่อดูยอด KPI ของตัวเองได้') +\nT('div', 'class=\"ln-toolbar mt-2\"', 'LINE ID ของ OA ' + '\\x3Cinput class=\"form-control form-control-sm\" id=\"aceLnBasic\" value=\"' + esc(s.basicId) + '\" placeholder=\"@123abcde\" aria-label=\"LINE ID ของ OA\">' + T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceLnSaveEv\"', 'บันทึก')) +\nT('div', 'class=\"ln-note\"', 'แต่ละแจ้งเตือนที่ส่งใช้โควตา 1 ข้อความต่อคน (แพ็กเกจฟรีของ LINE OA ประเทศไทยได้ 300 ข้อความต่อเดือน) คำตอบคำสั่งในแชทไม่ใช้โควตา')) +\nT('div', 'class=\"ln-panel\"', T('h3', '', '4. เมนูลัดใต้แชท LINE (Rich menu)') +\nT('div', 'class=\"ln-note mb-2\"', 'พนักงานเห็นปุ่ม เวลา · ลา · ตาราง · สลิป · เมนูทั้งหมด · เปิดระบบ ส่วนผู้ดูแลที่เชื่อม LINE เห็นปุ่ม รออนุมัติ · สรุปวันนี้ · KPI · คิววันนี้ · ประกาศ · เปิดระบบ ทุกปุ่มตอบด้วยคำตอบอัตโนมัติ ไม่ใช้โควตา') +\nT('div', 'class=\"ln-toolbar mb-0\"', T('button', 'type=\"button\" class=\"btn btn-sm btn-dark\" id=\"aceLnMenuSet\"', s.richMenu ? 'ติดตั้งเมนูใหม่' : 'ติดตั้งเมนู') +\n(s.richMenu ? T('button', 'type=\"button\" class=\"btn btn-sm btn-outline-danger\" id=\"aceLnMenuDel\"', 'เอาเมนูออก') : '') + T('span', 'class=\"ln-note\"', s.richMenu ? 'ติดตั้งแล้ว' : 'ยังไม่ได้ติดตั้ง'))) +\nT('div', 'class=\"ln-panel\"', T('h3', '', 'เปิด / ปิดหน้านี้') +\nT('div', 'class=\"ln-toolbar mb-0\"', T('select', 'class=\"form-select form-select-sm\" id=\"aceLnFlagMode\" aria-label=\"โหมด\"', [['all', 'เปิดให้ทุกคน (ผู้ดูแล + พนักงาน)'], ['pilot', 'ทดลองเฉพาะรายชื่อ'], ['off', 'ปิด']].map(function(o) { return T('option', 'value=\"' + o[0] + '\"' + (flag === o[0] ? ' selected' : ''), o[1]); }).join('')) +\n'\\x3Cinput class=\"form-control form-control-sm\" id=\"aceLnFlagNames\" placeholder=\"ชื่อผู้ใช้ / ชื่อในวงการ คั่นด้วย ,\" value=\"' + esc(Array.isArray(d.flag) ? d.flag.join(', ') : '') + '\" aria-label=\"รายชื่อ\">' +\nT('button', 'type=\"button\" class=\"btn btn-sm btn-outline-dark\" id=\"aceLnSaveFlag\"', 'บันทึก')));\n};\nrpc('aceLineAdminSummary', [false], function(d) { st.sum = d; go(); });\n}\nfunction saveToken(btn) {\nvar tok = val('aceLnToken');\nif (!tok) { toast('ข้อมูลไม่ครบ', 'กรุณาวาง Channel access token', 'warning'); return; }\nbusy(btn, true);\nrpc('aceLineSaveConfig', [{ token: tok }], function() { el('aceLnToken').value = ''; checkConn(btn); }, function(e) { busy(btn, false); toast('บันทึกไม่สำเร็จ', e.message, 'error'); });\n}\nfunction checkConn(btn) {\nbusy(btn, true);\nrpc('aceLineTestConnection', [], function(d) {\nbusy(btn, false);\nvar hook = d.webhookMatches === true ? (d.webhookActive ? 'Webhook ตั้งถูกต้องและเปิดใช้งานแล้ว' : 'Webhook ตั้งถูกแล้ว แต่ยังไม่ได้เปิด \"Use webhook\"') : d.webhookMatches === false ? 'Webhook ยังไม่ใช่ของระบบนี้ กด \"ตั้ง Webhook ให้อัตโนมัติ\"' : '';\nvar q = d.quota && !d.quota.error ? ' · โควตาใช้ไป ' + num(d.quota.used) + (d.quota.limit !== null ? ' / ' + num(d.quota.limit) : '') : '';\ntoast('เชื่อมต่อ LINE ได้', 'OA \"' + d.botName + '\" ' + (d.basicId || '') + '\\n' + hook + q, 'success');\nst.sum = null; renderSettings();\n}, function(e) { busy(btn, false); toast('ตรวจสอบไม่ผ่าน', e.message, 'error'); });\n}\nfunction saveEvents(btn) {\nvar events = {};\ndocument.querySelectorAll('#aceLnSettings [data-ln-ev]').forEach(function(n) { events[n.getAttribute('data-ln-ev')] = n.checked; });\nbusy(btn, true);\nrpc('aceLineSaveConfig', [{ events: events, basicId: val('aceLnBasic'), incomingAck: el('aceLnAck').checked, adminApprove: el('aceLnApprove').checked, employeeKpi: el('aceLnEmpKpi').checked }], function() { busy(btn, false); toast('บันทึกแล้ว', 'การตั้งค่าแจ้งเตือนมีผลทันที', 'success'); st.sum = null; }, function(e) { busy(btn, false); toast('บันทึกไม่สำเร็จ', e.message, 'error'); });\n}\nfunction saveFlag(btn) {\nvar mode = val('aceLnFlagMode');\nvar names = val('aceLnFlagNames').split(',').map(function(x) { return x.trim(); }).filter(Boolean);\nif (mode === 'pilot' && !names.length) { toast('ข้อมูลไม่ครบ', 'กรุณาใส่รายชื่อสำหรับทดลอง', 'warning'); return; }\nbusy(btn, true);\nrpc('aceLineSetFlag', [mode === 'all' ? true : mode === 'pilot' ? names : false], function() { busy(btn, false); toast('บันทึกแล้ว', 'มีผลหลังผู้ใช้โหลดหน้าใหม่', 'success'); }, function(e) { busy(btn, false); toast('บันทึกไม่สำเร็จ', e.message, 'error'); });\n}\n/* ---------- Events ---------- */\nfunction bind() {\nvar root = el('view-ace-line');\nif (!root) return;\nroot.addEventListener('click', function(e) {\nvar t = e.target;\nvar tab = t.closest('[data-ln-tab]'); if (tab) { setTab(tab.getAttribute('data-ln-tab')); return; }\nif (t.closest('#aceLnCode')) { requestCode(t.closest('#aceLnCode')); return; }\nif (t.closest('#aceLnRefresh')) { st.code = null; loadMe(); return; }\nif (t.closest('#aceLnUnlink')) { ask('ยกเลิกการเชื่อม LINE', 'จะไม่ได้รับแจ้งเตือนทาง LINE อีก เชื่อมใหม่ได้ทุกเมื่อ', 'ยกเลิกการเชื่อม', function(b) { busy(b, true); rpc('aceLineUnlinkMe', [], function() { closeModal(); loadMe(); }); }); return; }\nif (t.closest('#aceLnTest')) { var tb = t.closest('#aceLnTest'); busy(tb, true); rpc('aceLineSendTest', [], function() { busy(tb, false); toast('ส่งแล้ว', 'ดูข้อความทดสอบใน LINE ของคุณ', 'success'); }, function(er) { busy(tb, false); toast('ส่งไม่สำเร็จ', er.message, 'error'); }); return; }\nif (t.closest('#aceLnQuota')) { loadSummary(true); return; }\nif (t.closest('#aceLnLogGo')) { loadLog(); return; }\nif (t.closest('#aceLnLogAll')) { e.preventDefault(); loadLog(); return; }\nvar hist = t.closest('[data-ln-hist]'); if (hist) { e.preventDefault(); setTab('log'); el('aceLnLogMonth').value = ''; loadLog(hist.getAttribute('data-ln-hist')); return; }\nvar msg = t.closest('[data-ln-msg]'); if (msg) { messageOne(msg.getAttribute('data-ln-msg'), msg.getAttribute('data-ln-name')); return; }\nvar un = t.closest('[data-ln-unlink]');\nif (un) { var id = un.getAttribute('data-ln-unlink'); ask('ยกเลิกการเชื่อม LINE', 'ยกเลิกการเชื่อมของ ' + un.getAttribute('data-ln-name') + ' (เจ้าตัวเชื่อมใหม่ได้เอง)', 'ยกเลิกการเชื่อม', function(b) { busy(b, true); rpc('aceLineAdminUnlink', [id], function() { closeModal(); loadSummary(false); }); }); return; }\nif (t.closest('#aceLnSendGo')) { var sb = t.closest('#aceLnSendGo'); doSend(sendTarget(), val('aceLnSendText'), sb, function() { el('aceLnSendText').value = ''; renderSend(); }); return; }\nif (t.closest('#aceLnSaveToken')) { saveToken(t.closest('#aceLnSaveToken')); return; }\nif (t.closest('#aceLnCheck')) { checkConn(t.closest('#aceLnCheck')); return; }\nif (t.closest('#aceLnSetHook')) { var hb = t.closest('#aceLnSetHook'); busy(hb, true); rpc('aceLineSetWebhook', [], function() { busy(hb, false); toast('ตั้ง Webhook แล้ว', 'อย่าลืมเปิด \"Use webhook\" ใน LINE Developers และปิดข้อความตอบกลับอัตโนมัติใน LINE OA Manager', 'success'); }, function(er) { busy(hb, false); toast('ตั้งไม่สำเร็จ', er.message, 'error'); }); return; }\nif (t.closest('#aceLnCopy')) { var inp = el('aceLnHook'); inp.select(); try { navigator.clipboard.writeText(inp.value); } catch (x) { document.execCommand('copy'); } toast('คัดลอกแล้ว', 'นำไปวางในช่อง Webhook URL ของ LINE Developers', 'success'); return; }\nif (t.closest('#aceLnSaveEv')) { saveEvents(t.closest('#aceLnSaveEv')); return; }\nif (t.closest('#aceLnMenuSet') || t.closest('#aceLnMenuDel')) {\nvar del = !!t.closest('#aceLnMenuDel'), mb = t.closest('#aceLnMenuSet') || t.closest('#aceLnMenuDel');\nbusy(mb, true);\nrpc('aceLineSetupRichMenu', [del], function() { busy(mb, false); toast(del ? 'เอาเมนูออกแล้ว' : 'ติดตั้งเมนูแล้ว', del ? 'เมนูใต้แชทจะหายไป' : 'เปิดแชท LINE OA แล้วจะเห็นเมนูด้านล่าง (อาจต้องปิดแล้วเปิดแชทใหม่)', 'success'); renderSettings(); }, function(er) { busy(mb, false); toast('ทำไม่สำเร็จ', er.message, 'error'); });\nreturn;\n}\nif (t.closest('#aceLnSaveFlag')) { saveFlag(t.closest('#aceLnSaveFlag')); }\n});\nroot.addEventListener('change', function(e) {\nif (e.target.id === 'aceLnPFilter') { st.peopleFilter = e.target.value; el('aceLnPBody').innerHTML = peopleRows(); }\nif (e.target.id === 'aceLnSendMode' || e.target.id === 'aceLnSendTeam' || e.target.hasAttribute('data-ln-pick')) syncSend();\n});\nroot.addEventListener('input', function(e) { if (e.target.id === 'aceLnPQ') { st.peopleQ = e.target.value; el('aceLnPBody').innerHTML = peopleRows(); } });\n}\nfunction boot() {\nif (!currentUser || !currentUser.sessionToken) { removeUi(); return; }\nrpc('aceLineBootstrap', [], function(d) {\nst.boot = d; st.sum = null; st.tab = ''; st.code = null;\nremoveUi();\ninstallNav();\nsetup();\n}, function() { removeUi(); });\n}\nfunction start() {\nbind();\nvar original = window.setupUserProfileUI;\nif (typeof original === 'function') {\nwindow.setupUserProfileUI = function() {\nvar out = original.apply(this, arguments);\ntry { window.setTimeout(boot, 1100); } catch (e) {}\nreturn out;\n};\n}\nif (typeof currentUser !== 'undefined' && currentUser && currentUser.sessionToken) window.setTimeout(boot, 1500);\n}\nif (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();\n})();\n</script>\n";
}
/* ---- END EMBEDDED AceLineUI.html ---- */

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { aceLineMatch_: aceLineMatch_, aceLineNormalizeBasicId_: aceLineNormalizeBasicId_, ACE_LINE_EVENTS: ACE_LINE_EVENTS };
}
