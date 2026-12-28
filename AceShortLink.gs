/**
 * ============================================================================
 * ACE WORK ATTENDANCE | Short links through ACE Connect (docs/SHORT_LINKS.md)
 * API reference: https://go.acecn.workers.dev/docs
 *
 * - The API key lives in the Script Property ACE_CONNECT_API_KEY. It is sent only from this server to
 *   ACE Connect, and never returned to a page, written to a sheet or logged.
 * - The sheet Short_Links remembers each link made here, so the same address is not shortened twice.
 * - getShareLink gives every signed-in user a short link to a fixed list of pages; other addresses need an admin.
 * - Personal sign-in links (QR cards, tickets to other systems) are refused: whoever can see a short
 *   link's destination could sign in as that person.
 * ============================================================================
 */
var ACE_SHORT_KEY_PROP_ = 'ACE_CONNECT_API_KEY';
var ACE_SHORT_DEFAULT_BASE_ = 'https:\/\/go.acecn.workers.dev';
var ACE_SHORT_SHEET_ = 'Short_Links';
var ACE_SHORT_HEADERS_ = ['CreatedAt', 'Title', 'LongURL', 'ShortURL', 'LinkID', 'Status', 'CreatedBy'];
var ACE_SHORT_TAG_ = 'ace-work';
var ACE_SHORT_ERRORS_ = {
  UNAUTHORIZED: 'API key ใช้ไม่ได้ ให้ Super Admin ใส่ใหม่',
  INVALID_API_KEY: 'API key ใช้ไม่ได้ หมดอายุ หรือถูกยกเลิก ให้ Super Admin ใส่ใหม่',
  FORBIDDEN: 'API key ไม่มีสิทธิ์พอ ต้องมี links.read และ links.create',
  IP_NOT_ALLOWED: 'API key นี้จำกัด IP ไว้ ให้ลบรายการ IP ออก เพราะเซิร์ฟเวอร์ของ Google ไม่มี IP ที่แน่นอน',
  ALIAS_ALREADY_EXISTS: 'ชื่อลิงก์นี้มีคนใช้แล้ว ลองชื่ออื่น',
  INVALID_ALIAS: 'ชื่อลิงก์มีตัวอักษรที่ใช้ไม่ได้',
  RESERVED_ALIAS: 'ชื่อลิงก์นี้ระบบสงวนไว้ ลองชื่ออื่น',
  INVALID_URL: 'ลิงก์ปลายทางไม่ถูกต้อง',
  DOMAIN_BLOCKED: 'ACE Connect ไม่อนุญาตเว็บปลายทางนี้',
  REDIRECT_LOOP: 'ลิงก์นี้เป็นลิงก์ย่อของ ACE Connect อยู่แล้ว',
  RATE_LIMITED: 'เรียก ACE Connect ถี่เกินไป รอสักครู่แล้วลองใหม่',
  QUOTA_PROTECTED: 'ACE Connect ใช้โควตาฟรีของวันนี้ครบแล้ว ใช้ได้อีกครั้งเวลา 07:00 น.'
};

function aceShortKey_() { return String(PropertiesService.getScriptProperties().getProperty(ACE_SHORT_KEY_PROP_) || '').trim(); }

// The ACE Connect address saved in QR & ระบบ ACE, so one setting covers both the sign-in button and the API.
function aceShortBase_() {
  var link = readSystemLinks_().filter(function(l) { return l.key === 'shortlink'; })[0];
  var origin = String((link && link.url) || '').match(/^https:\/\/[^\/?#]+/i);
  return origin ? origin[0] : ACE_SHORT_DEFAULT_BASE_;
}

// Calls the API. Returns { ok, data, meta } or { ok: false, code, message }; never throws.
function aceShortCall_(method, path, body, key) {
  var options = { method: method, muteHttpExceptions: true, followRedirects: false, headers: { Authorization: 'Bearer ' + (key || aceShortKey_()) } };
  if (body) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(body);
    // Lets the one retry below reach the first link instead of making a second one.
    options.headers['Idempotency-Key'] = Utilities.getUuid();
  }
  var status = 0, res = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    status = 0; res = null;
    try {
      var answer = UrlFetchApp.fetch(aceShortBase_() + '/api/v1' + path, options);
      status = answer.getResponseCode();
      res = JSON.parse(answer.getContentText());
    } catch (e) { console.error('ACE Connect ' + method + ' ' + path + ': HTTP ' + status + ' ' + e); }
    if (res && status < 500) break;
  }
  if (res && res.success === true && status >= 200 && status < 300) return { ok: true, data: res.data, meta: res.meta || {} };
  var code = String((res && res.error && res.error.code) || '');
  return { ok: false, code: code, message: ACE_SHORT_ERRORS_[code] || (code ? 'ACE Connect ไม่รับคำขอนี้ (' + code + ')' : 'เชื่อมต่อ ACE Connect ไม่ได้ กรุณาลองใหม่') };
}

function aceShortSafeUrl_(value) { var url = String(value || ''); return /^https:\/\/[^\s"'<>\\`]+$/i.test(url) ? url : ''; }

function aceShortRows_() {
  var sheet = getDatabase().getSheetByName(ACE_SHORT_SHEET_);
  var last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, ACE_SHORT_HEADERS_.length).getValues().map(function(r, i) {
    return { row: i + 2, createdAt: loginQrTime_(r[0]), title: String(r[1] || ''), longUrl: String(r[2] || ''), shortUrl: aceShortSafeUrl_(r[3]), linkId: String(r[4] || ''), status: String(r[5] || ''), createdBy: String(r[6] || '') };
  }).filter(function(x) { return x.shortUrl && x.longUrl; });
}

function aceShortFind_(longUrl) {
  return aceShortRows_().filter(function(x) { return x.longUrl === longUrl && x.status === 'active'; }).pop() || null;
}

// For the pages that hand out a fixed link: the working short link made for it, or ''.
function aceShortUrlFor_(longUrl) {
  try { var found = longUrl && aceShortFind_(longUrl); return found ? found.shortUrl : ''; } catch (e) { return ''; }
}

// True for links that sign somebody in. The shared registration poster (?qr=register) carries no account.
function aceShortIsPrivate_(url) {
  var text = url;
  try { text = decodeURIComponent(url); } catch (e) {}
  return [url, text].some(function(t) { return /[?&#]sso=/i.test(t) || /[?&#]qr=(?!register(?:[&#]|$))/i.test(t); });
}

function getShortLinks(clientUser) {
  var admin = isAuthorizedUser_(clientUser, 'Admin');
  if (!admin) return { success: false, message: 'เฉพาะผู้ดูแลระบบเท่านั้น' };
  try {
    var rows = aceShortRows_(), clicks = {}, notice = '';
    if (rows.length && aceShortKey_()) {
      var live = aceShortCall_('get', '/links?limit=100&tag=' + ACE_SHORT_TAG_);
      if (live.ok && Array.isArray(live.data)) {
        var seen = {}, whole = !live.meta.next_cursor, sheet = getDatabase().getSheetByName(ACE_SHORT_SHEET_);
        live.data.forEach(function(l) { seen[l.id] = l; });
        rows.forEach(function(x) {
          var now = seen[x.linkId];
          if (now) clicks[x.linkId] = Number(now.clicks) || 0;
          // A link removed or pointed elsewhere in ACE Connect must no longer be handed out here.
          var status = now ? (now.destination_url === x.longUrl || aceShortSameUrl_(now.destination_url, x.longUrl) ? String(now.status) : 'changed') : (whole ? 'deleted' : x.status);
          if (status !== x.status) { sheet.getRange(x.row, 6).setValue(status); x.status = status; }
        });
      } else notice = live.message;
    }
    var presets = [{ name: 'หน้าเข้าสู่ระบบ', url: WEB_APP_URL_ }, { name: 'ลงทะเบียน QR พนักงาน', url: WEB_APP_URL_ + '?qr=register' }];
    // Same address as aceApplyUrl_(), which would also look up desktop releases on GitHub.
    if (typeof aceApplyUrl_ === 'function') presets.unshift({ name: 'ฟอร์มรับสมัคร VJ / MC', url: WEB_APP_URL_ + '?apply=1' });
    return { success: true, ready: !!aceShortKey_(), canManage: admin.role === 'Super Admin', service: aceShortBase_(), presets: presets, notice: notice, sync: admin.role === 'Super Admin' ? aceSyncStatus_() : null,
      links: rows.reverse().slice(0, 200).map(function(x) {
        return { title: x.title, longUrl: x.longUrl, shortUrl: x.shortUrl, status: x.status, clicks: x.linkId in clicks ? clicks[x.linkId] : null, createdAt: x.createdAt, createdBy: x.createdBy };
      }) };
  } catch (e) { return { success: false, message: 'โหลดลิงก์ไม่สำเร็จ: ' + e.toString() }; }
}

// ACE Connect may store an address in its normal form (percent-encoding, a slash after the host).
function aceShortSameUrl_(a, b) {
  var norm = function(u) { var t = String(u || ''); try { t = decodeURI(t); } catch (e) {} return t.replace(/^(https?:\/\/[^\/?#]+)\/?(?=$|[?#])/i, function(m, host) { return host.toLowerCase() + '/'; }); };
  return norm(a) === norm(b);
}

// Super Admin: checks the key with ACE Connect, then keeps it. An empty key disconnects.
function saveShortLinkKey(clientUser, apiKey, clientIp) {
  var admin = isAuthorizedUser_(clientUser, 'Super Admin');
  if (!admin) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  var key = String(apiKey || '').trim();
  try {
    var props = PropertiesService.getScriptProperties();
    if (!key) {
      props.deleteProperty(ACE_SHORT_KEY_PROP_);
      logSystemAction_('Super Admin', admin.username, 'SHORT_LINK_DISCONNECTED', clientIp, 'เลิกเชื่อมต่อ ACE Connect');
      return { success: true, message: 'เลิกเชื่อมต่อแล้ว ลิงก์ย่อที่สร้างไว้ยังใช้ได้' };
    }
    if (!/^ace_[!-~]{8,250}$/.test(key)) return { success: false, message: 'API key ต้องขึ้นต้นด้วย ace_ และไม่มีช่องว่าง' };
    var test = aceShortCall_('get', '/links?limit=1', null, key);
    if (!test.ok) return { success: false, message: test.message };
    props.setProperty(ACE_SHORT_KEY_PROP_, key);
    logSystemAction_('Super Admin', admin.username, 'SHORT_LINK_CONNECTED', clientIp, 'เชื่อมต่อ ACE Connect: ' + aceShortBase_());
    return { success: true, message: 'เชื่อมต่อ ACE Connect แล้ว' };
  } catch (e) { return { success: false, message: 'บันทึกไม่สำเร็จ: ' + e.toString() }; }
}

// input: { url, title, alias }. Without an alias, an address that already has a working short link gets that one back.
function createShortLink(clientUser, input, clientIp) {
  var admin = isAuthorizedUser_(clientUser, 'Admin');
  if (!admin) return { success: false, message: 'เฉพาะผู้ดูแลระบบเท่านั้น' };
  if (!aceShortKey_()) return { success: false, message: 'ยังไม่ได้เชื่อมต่อ ACE Connect ให้ Super Admin ใส่ API key ในหน้าย่อลิงก์' };
  var x = input || {};
  var url = String(x.url || '').trim(), title = String(x.title || '').trim().slice(0, 200), alias = String(x.alias || '').trim();
  if (url.length > 2048 || !/^https?:\/\/[^\s"'<>\\`]+$/i.test(url)) return { success: false, message: 'ลิงก์ต้องขึ้นต้นด้วย https:\/\/ และไม่มีช่องว่าง' };
  if (aceShortIsPrivate_(url)) return { success: false, message: 'ลิงก์นี้ใช้เข้าบัญชีของคนอื่นได้ จึงย่อไม่ได้' };
  if (alias.length > 200 || /[\s?#%\\]/.test(alias)) return { success: false, message: 'ชื่อลิงก์ใช้ได้เฉพาะตัวอักษร ตัวเลข และ - _ . ~ /' };
  return aceShortMake_(url, title, alias, admin.name || admin.username, 'Admin', clientIp);
}

// Finds or makes the short link and records it. Callers check who may ask and for which address.
function aceShortMake_(url, title, alias, by, userType, clientIp) {
  try {
    return withLoginQrLock_(function() {
      var found = alias ? null : aceShortFind_(url);
      if (found) return { success: true, reused: true, shortUrl: found.shortUrl, title: found.title, longUrl: url };
      // 302 and forward_query off: the destination can change later, and the ?qr=1 on ACE Connect's QR codes never reaches our ?qr= sign-in.
      var body = { url: url, title: title, redirect_type: 302, forward_query: false, tags: [ACE_SHORT_TAG_] };
      if (alias) body.alias = alias;
      var made = aceShortCall_('post', '/links', body);
      if (!made.ok) return { success: false, message: made.message };
      var shortUrl = aceShortSafeUrl_(made.data && made.data.short_url);
      if (!shortUrl) return { success: false, message: 'ACE Connect ตอบกลับไม่ครบ กรุณาตรวจในหน้า ACE Connect' };
      var sheet = ensureSheetWithHeaders_(getDatabase(), ACE_SHORT_SHEET_, ACE_SHORT_HEADERS_);
      appendTextRow_(sheet, [new Date().toISOString(), safeImportCellText_(title), url, shortUrl, String(made.data.id || ''), String(made.data.status || 'active'), safeImportCellText_(by)]);
      logSystemAction_(userType, by, 'SHORT_LINK_CREATED', clientIp, shortUrl + ' → ' + url);
      return { success: true, reused: false, shortUrl: shortUrl, title: title, longUrl: url };
    });
  } catch (e) { return { success: false, message: 'สร้างลิงก์ย่อไม่สำเร็จ: ' + e.toString() }; }
}

// Pages of this app that can be shared, as …/exec?page=<key>. Opening one still needs a sign-in with access to it.
var ACE_SHARE_PAGES_ = {
  'emp-dashboard': 'หน้าหลักพนักงาน', 'emp-schedule': 'ตารางงานของฉัน', 'emp-history': 'ประวัติเข้า-ออกงาน', 'emp-overtime': 'OT ของฉัน', 'emp-leave': 'วันลาของฉัน',
  'admin-hr': 'ทะเบียนพนักงาน', 'admin-members': 'จัดการพนักงาน', 'admin-team-holidays': 'วันหยุดประจำทีม', 'admin-shifts': 'ตั้งค่ากะเวลา',
  'admin-analytics': 'วิเคราะห์สถิติ', 'admin-revenue': 'ยอดรายวัน / รายเดือน', 'admin-kpi-compare': 'เปรียบเทียบ KPI ย้อนหลัง', 'admin-reports': 'รายงานสรุป',
  'admin-upload': 'นำเข้าไฟล์สแกนนิ้ว', 'admin-workgrid': 'ตารางงานรายเดือน', 'admin-exceptions': 'ขาดงาน / ออกก่อนเวลา', 'admin-leave': 'วันลา & วันหยุด',
  'admin-overtime': 'บันทึก OT รายเดือน', 'admin-workdays': 'คำนวณวันทำงาน', 'admin-shortlinks': 'ย่อลิงก์',
  'super-users': 'จัดการผู้ดูแลระบบ', 'super-logs': 'ประวัติการใช้งาน', 'super-audit-search': 'ค้นประวัติ', 'super-automation': 'สำรองข้อมูล & แจ้งเตือน', 'super-status': 'สถานะระบบ & อัปเดต',
  'dev-view': 'โหมดนักพัฒนา', 'qr-access': 'QR & ระบบ ACE', 'account-sessions': 'จัดการบัญชี & อุปกรณ์',
  'ace-kpi': 'KPI & Intelligence', 'ace-queue': 'ตารางคิว MC', 'ace-work': 'คำขอ & อนุมัติ', 'ace-pay': 'เงินเดือน & สลิป', 'ace-line': 'LINE OA', 'ace-ops': 'PK · สรรหา · ทรัพย์สิน'
};

var ACE_SHARE_HR_PAGES_ = {
  'hr-home': 'วันนี้', 'hr-recruit': 'สรรหา', 'admin-hr': 'ทะเบียนพนักงาน', 'admin-members': 'จัดการพนักงาน', 'admin-team-holidays': 'วันหยุดประจำทีม', 'admin-leave': 'วันลา & วันหยุด',
  'admin-exceptions': 'ขาดงาน / ออกก่อนเวลา', 'admin-overtime': 'บันทึก OT รายเดือน', 'admin-workdays': 'คำนวณวันทำงาน'
};

// key: 'work', 'register', 'apply', 'apply:<channel>', 'hr', 'hr:<page>', 'page:<page>' or 'sys:<system>'. Returns { title, url }, or null for anything else,
// so no caller can have an address of their own choosing shortened here.
function aceShareTarget_(key) {
  var k = String(key || ''), id = k.split(':')[1] || '';
  if (k === 'work') return { title: 'หน้าเข้าสู่ระบบ', url: WEB_APP_URL_ };
  if (k === 'register') return { title: 'ลงทะเบียน QR พนักงาน', url: WEB_APP_URL_ + '?qr=register' };
  if (k === 'hr') return typeof aceHrUrl_ === 'function' ? { title: 'ระบบ HR', url: aceHrUrl_() } : null;
  if (k === 'hr:' + id && typeof aceHrUrl_ === 'function' && Object.prototype.hasOwnProperty.call(ACE_SHARE_HR_PAGES_, id)) return { title: 'HR · ' + ACE_SHARE_HR_PAGES_[id], url: aceHrUrl_() + '&page=' + id };
  if (k === 'apply') return typeof aceApplyUrl_ === 'function' ? { title: 'ฟอร์มรับสมัคร VJ / MC', url: WEB_APP_URL_ + '?apply=1' } : null;
  if (k === 'apply:' + id && typeof aceApplyChannel_ === 'function' && aceApplyChannel_(id) === id) return { title: 'ฟอร์มรับสมัคร · ' + ACE_APPLY_CHANNELS[id], url: WEB_APP_URL_ + '?apply=1&from=' + id };
  if (k === 'page:' + id && Object.prototype.hasOwnProperty.call(ACE_SHARE_PAGES_, id)) return { title: ACE_SHARE_PAGES_[id], url: WEB_APP_URL_ + '?page=' + id };
  if (k === 'sys:' + id) {
    var link = readSystemLinks_().filter(function(l) { return l.key === id && l.url; })[0];
    return link ? { title: link.name, url: link.url } : null;
  }
  return null;
}

// Before handing a stored short link out again, asks ACE Connect (at most every 10 minutes per link) whether it still works.
function aceShortStillWorks_(row) {
  var cache = CacheService.getScriptCache(), cacheKey = 'SHORT_OK_' + row.linkId;
  if (!row.linkId || cache.get(cacheKey)) return true;
  var now = aceShortCall_('get', '/links/' + encodeURIComponent(row.linkId));
  var status = now.ok ? (aceShortSameUrl_(now.data.destination_url, row.longUrl) ? String(now.data.status) : 'changed') : (now.code === 'NOT_FOUND' ? 'deleted' : '');
  if (!status) return true; // ACE Connect did not answer: the link itself may well work.
  if (status === 'active') { cache.put(cacheKey, '1', 600); return true; }
  getDatabase().getSheetByName(ACE_SHORT_SHEET_).getRange(row.row, 6).setValue(status);
  row.status = status;
  return false;
}

// Any signed-in user: the link to share, shortened without asking. The full link comes back whenever a short one is not available.
function getShareLink(clientUser, key, clientIp) {
  var session = getAuthenticatedSession_(clientUser);
  if (!session) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  var target = aceShareTarget_(key);
  if (!target) return { success: false, message: 'หน้านี้ยังแชร์ไม่ได้' };
  var full = function(note) { return { success: true, title: target.title, url: target.url, longUrl: target.url, short: false, note: note }; };
  var ready = function(url) { return { success: true, title: target.title, url: url, longUrl: target.url, short: true, note: '' }; };
  try {
    if (!aceShortKey_()) return full('ยังไม่ได้เชื่อมต่อ ACE Connect จึงเป็นลิงก์เต็ม');
    var last = aceShortRows_().filter(function(x) { return x.longUrl === target.url; }).pop();
    if (last && last.status === 'active' && aceShortStillWorks_(last)) return ready(last.shortUrl);
    // Closed on purpose in ACE Connect: do not quietly open another one.
    if (last && ['active', 'deleted', 'changed'].indexOf(last.status) < 0) return full('ลิงก์ย่อของหน้านี้ถูกปิดไว้ใน ACE Connect จึงเป็นลิงก์เต็ม');
    var made = aceShortMake_(target.url, target.title, '', session.name || session.username || session.stgeName, session.userType, clientIp);
    return made.success ? ready(made.shortUrl) : full(made.message);
  } catch (e) { console.error('getShareLink: ' + e); return full('ย่อลิงก์ไม่สำเร็จ จึงเป็นลิงก์เต็ม'); }
}
