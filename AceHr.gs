/**
 * ============================================================================
 * ACE WORK ATTENDANCE | HR page and separate HR website (docs/HR_APP.md)
 *
 * - …/exec?app=hr is the same portal showing only HR work. What an account may do is decided by its role
 *   (isAuthorizedUser_ in Code.gs, aceOpsPermsFor_ in AceOps.gs), never by which page is open.
 * - The separate website (hr-site/) is a second Apps Script project with its own link. It holds no data and no rights:
 *   it posts to …/exec?hr=1 and the functions below run here, with the locks, sessions and sheets of this project.
 * - It must send the key a Super Admin made on the administrators page (only its hash is kept here), and can only reach
 *   ACE_HR_SITE_METHODS_. Each function still checks the signed-in account itself.
 * ============================================================================
 */
var ACE_HR_KEY_PROP_ = 'ACE_HR_SITE_KEY_HASH';
var ACE_HR_MAX_BODY_ = 300000;
var ACE_HR_MAX_UPLOAD_ = 8000000;   // an employee document as base64; only read when the text starts with the right key

// Everything the HR page calls. A function missing here fails on the separate website only.
var ACE_HR_SITE_METHODS_ = [
  'loginAdmin', 'logoutUser', 'resumeAuthSession', 'registerSessionDevice', 'listAccountSessions', 'signOutAccountSession', 'updateAdminTikTokId',
  'getServerClockTime', 'getAppUpdateInfo', 'getDesktopInstallInfo', 'getTikTokProfile',
  'getEmployeeHub', 'getEmployeeRecord', 'saveEmployeeProfile', 'getAllMembersWithTeams', 'addNewMemberToTeam', 'updateMembersTeamBulk',
  'toggleEmploymentStatus', 'toggleAccountLockStatus', 'getMemberProfileDetails', 'getPositionsList', 'getTeamsList', 'getEmployeeList',
  'getEmployeeNameCandidates', 'getShiftSettings', 'getTeamHolidays', 'saveTeamHolidays', 'deleteTeamHolidays', 'getHolidays', 'saveHoliday',
  'deleteHoliday', 'getLeaveOptions', 'saveLeaveQuotas', 'submitLeaveRequest', 'getLeaveRequests', 'reviewLeaveRequest', 'cancelLeaveRequest',
  'getTimeCorrections', 'reviewTimeCorrection', 'getAttendanceExceptions', 'getWorkdayCalc', 'saveWorkdayOverrides', 'getOvertimeLogs',
  'getOvertimeTeamOptions', 'saveOvertimeLog', 'updateOvertimeStatus', 'getAdminTodo', 'reviewRequestsBulk',
  'aceOpsBootstrap', 'aceOpsListCandidates', 'aceOpsGetCandidate', 'aceOpsSaveCandidate', 'aceOpsScoreCandidate', 'aceOpsDecideCandidate',
  'aceApplyFilePart', 'aceApplyRetryFile', 'aceApplyMessage', 'aceApplyOfferSlots', 'aceOpsHireToRoster', 'getShareLink',
  'getHrHome', 'getEmployeePaperwork', 'saveEmployeeDocument', 'openEmployeeDocument', 'removeEmployeeDocument', 'updateEmployeeChecklist',
  'aceLineBootstrap', 'aceLineCreateLinkCode', 'aceLineUnlinkMe'
];

function aceHrUrl_() { return WEB_APP_URL_ + '?app=hr'; }

// What Index.html is told about the page it is in (window.ACE_APP).
function aceHrApp_(remote) { return remote ? { app: 'hr', remote: true, methods: ACE_HR_SITE_METHODS_ } : { app: 'hr' }; }

function aceHrPage_(remote) {
  var page = HtmlService.createTemplateFromFile('Index');
  page.aceApp = aceHrApp_(remote);
  return page.evaluate();
}

function aceHrKeyOk_(key) {
  var saved = PropertiesService.getScriptProperties().getProperty(ACE_HR_KEY_PROP_) || '';
  return !!saved && /^[a-f0-9]{96}$/.test(String(key || '')) && loginQrHash_(String(key)) === saved;
}

// Requests from the HR website: { key, action: 'ping' | 'page' | 'call', fn, args }.
function aceHrPost_(e) {
  var out;
  try { out = aceHrRun_(String((e && e.postData && e.postData.contents) || '')); } catch (err) {
    console.error('ACE HR site: ' + (err && err.stack ? err.stack : err));
    out = { ok: false, code: 'INTERNAL', message: 'ระบบหลักขัดข้อง กรุณาลองใหม่' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function aceHrRun_(text) {
  var c = null;
  var big = text.length > ACE_HR_MAX_BODY_ && text.length <= ACE_HR_MAX_UPLOAD_ ? text.slice(0, 200).match(/^\{"key":"([a-f0-9]{96})"/) : null;
  if (text.length <= ACE_HR_MAX_BODY_ || (big && aceHrKeyOk_(big[1]))) { try { c = JSON.parse(text); } catch (e) {} }
  if (!c || !aceHrKeyOk_(c.key)) return { ok: false, code: 'BAD_KEY', message: 'รหัสเชื่อมของเว็บ HR ไม่ถูกต้องหรือถูกยกเลิกแล้ว' };
  if (c.action === 'ping') return { ok: true, value: APP_VERSION };
  if (c.action === 'page') {
    var html = aceHrPage_(true).getContent();
    // The page is over 1 MB as text; packed it is about a third of that. A site from before 1.43.1 does not ask for this.
    if (c.gzip === true) return { ok: true, gzip: Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(html, 'text/html')).getBytes()) };
    return { ok: true, value: html };
  }
  if (c.action !== 'call' || ACE_HR_SITE_METHODS_.indexOf(c.fn) < 0 || typeof globalThis[c.fn] !== 'function') return { ok: false, code: 'NOT_ALLOWED', message: 'เว็บ HR ใช้คำสั่งนี้ไม่ได้' };
  var value = globalThis[c.fn].apply(null, Array.isArray(c.args) ? c.args : []);
  return { ok: true, value: value === undefined ? null : value };
}

/* ------------------------------ Super Admin: administrators page ------------------------------ */

function getHrSiteInfo(clientUser) {
  if (!isAuthorizedUser_(clientUser, 'Super Admin')) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  return { success: true, url: aceHrUrl_(), hasKey: !!PropertiesService.getScriptProperties().getProperty(ACE_HR_KEY_PROP_) };
}

// Makes a new key and returns it once. The website using the old key stops working until the new one is pasted there.
function createHrSiteKey(clientUser, clientIp) {
  var admin = isAuthorizedUser_(clientUser, 'Super Admin');
  if (!admin) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  var key = [1, 2, 3].map(function() { return Utilities.getUuid().replace(/-/g, ''); }).join('').toLowerCase();
  PropertiesService.getScriptProperties().setProperty(ACE_HR_KEY_PROP_, loginQrHash_(key));
  logSystemAction_('Super Admin', admin.username, 'HR_SITE_KEY_CREATED', clientIp, 'สร้างรหัสเชื่อมเว็บ HR ใหม่');
  return { success: true, key: key };
}

function removeHrSiteKey(clientUser, clientIp) {
  var admin = isAuthorizedUser_(clientUser, 'Super Admin');
  if (!admin) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  PropertiesService.getScriptProperties().deleteProperty(ACE_HR_KEY_PROP_);
  logSystemAction_('Super Admin', admin.username, 'HR_SITE_KEY_REMOVED', clientIp, 'ยกเลิกรหัสเชื่อมเว็บ HR');
  return { success: true, message: 'ยกเลิกแล้ว เว็บ HR แยกใช้งานไม่ได้จนกว่าจะใส่รหัสใหม่' };
}
