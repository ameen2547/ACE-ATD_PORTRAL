/**
 * ============================================================================
 * ACE OPERATIONS HUB V2.1 — Phase 1 module: Smart KPI & Predictive Analytics
 * Backend Script: AceHub.gs  (a separate file next to Code.gs in the same project)
 * ============================================================================
 *
 * Rules this module follows (Master Prompt sections 1, 18, 21):
 *  - It never renames, rewrites or deletes an existing sheet, column, function or trigger.
 *    It only adds its own sheets (ACE_*) and reads the existing ones read-only.
 *  - Everything is behind the feature flag ACE_HUB_FLAGS (Script Property). With the flag
 *    off, Index.html includes nothing from this file and every RPC answers FEATURE_DISABLED,
 *    so the portal behaves exactly as before (QA01).
 *  - Every RPC authenticates with the existing session (isAuthorizedUser_ in Code.gs) and
 *    checks a permission key on the server (deny by default).
 *  - Raw imported values are never overwritten: a corrected value supersedes the old row.
 *  - Coins, Diamonds, Score and THB are separate units and are never added together.
 *  - Missing data is not zero. A value of 0 in a source file is stored as TRUE_ZERO.
 *
 * Owner setup (once): open the Apps Script editor, choose aceSetupHub and press Run.
 * Rollback: run aceDisableHub (the module disappears; its sheets stay untouched).
 */

/* ------------------------------ Constants ------------------------------ */

var ACE_HUB_VERSION = '1.0.0';
var ACE_HUB_CALC_VERSION = 'KPI-CALC-1';
var ACE_HUB_FLAGS_KEY = 'ACE_HUB_FLAGS';
var ACE_HUB_SETTINGS_KEY = 'ACE_HUB_SETTINGS';
// The KPI spreadsheet ("ACE Content 月度总结", written by the ACE LIVE system). It is only read.
// A Super Admin can point the module at another file from the Import tab (Script Property below).
var ACE_HUB_KPI_SOURCE_KEY = 'ACE_HUB_KPI_SOURCE_ID';
var ACE_HUB_KPI_SOURCE_DEFAULT = '1V1RN0Vk9j_cSNVjenbidmY22x8V5SyXGSVvylW0yGic';
// Column mapping remembered per source sheet after a successful import, so the next import of
// the same sheet is: pick the sheet, check, save.
var ACE_HUB_MAPPINGS_KEY = 'ACE_HUB_SHEET_MAPPINGS';
var ACE_HUB_TZ = 'Asia/Bangkok';
var ACE_HUB_UNITS = ['COINS', 'DIAMONDS', 'SCORE', 'THB'];
var ACE_HUB_UNIT_LABELS = { COINS: 'Coins', DIAMONDS: 'Diamonds', SCORE: 'คะแนน', THB: 'บาท (THB)' };

var ACE_HUB_SHEETS = {
  KPI_DAILY: 'ACE_KPI_DAILY',
  IMPORT_JOBS: 'ACE_IMPORT_JOBS',
  TARGETS: 'ACE_KPI_TARGETS',
  AUDIT: 'ACE_AUDIT_LOG',
  DATA_QUALITY: 'ACE_DATA_QUALITY_LOG'
};
var ACE_HUB_HEADERS = {
  ACE_KPI_DAILY: ['FactID', 'ImportKey', 'BusinessDate', 'PersonID', 'StageName', 'Team', 'Channel', 'Unit', 'Value', 'DataStatus',
    'Sessions', 'LiveMinutes', 'Source', 'ImportJobID', 'RowStatus', 'SupersededBy', 'CreatedAt', 'CreatedBy'],
  ACE_IMPORT_JOBS: ['JobID', 'SourceType', 'SourceRef', 'FileHash', 'Mapping', 'Status', 'RowsRead', 'RowsNew', 'RowsReplaced',
    'RowsDuplicate', 'RowsSkipped', 'RowsError', 'IdempotencyKey', 'CreatedAt', 'CreatedBy', 'Note'],
  ACE_KPI_TARGETS: ['TargetID', 'ScopeType', 'ScopeID', 'Period', 'Unit', 'TargetValue', 'Version', 'RowStatus', 'EffectiveFrom',
    'CreatedAt', 'CreatedBy', 'Note'],
  ACE_AUDIT_LOG: ['AuditID', 'At', 'Actor', 'Role', 'Action', 'EntityType', 'EntityID', 'SafeDiff', 'CorrelationID'],
  ACE_DATA_QUALITY_LOG: ['IssueID', 'At', 'Source', 'ImportJobID', 'RowRef', 'Reason', 'Severity', 'Status']
};

// Permission keys per existing portal role. Deny by default: a key that is not listed is refused.
var ACE_HUB_PERMISSIONS = {
  'Super Admin': ['kpi.view', 'kpi.import', 'kpi.target', 'kpi.settings', 'hub.flags', 'audit.view',
    'sched.view', 'sched.edit', 'sched.publish', 'sched.confirm', 'sched.lock', 'sched.settings'],
  'Admin': ['kpi.view', 'kpi.import', 'kpi.target', 'sched.view', 'sched.edit', 'sched.publish', 'sched.confirm']
};

// Defaults; a Super Admin can change them on the Settings tab (stored in ACE_HUB_SETTINGS).
var ACE_HUB_DEFAULT_SETTINGS = {
  minHistoryDays: 3,          // closed working days with data needed before a forecast is shown
  coverageThreshold: 0.8,     // below this share of observed working days a result is PROVISIONAL
  movingWindow: 7,            // working days for the moving-average forecast
  weightedWindow: 14,         // working days for the weighted forecast (newest weighs most)
  minRankDays: 3,             // worked days needed to enter the productivity ranking
  forecastMethod: 'LINEAR',   // method that drives Expected scenario and Risk: LINEAR | MOVING_AVG | WEIGHTED
  riskBands: { exceeded: 110, onTrack: 100, warning: 80, highRisk: 60 },
  tieRule: 'SHARED'           // SHARED = 1,2,2,4 ; DENSE = 1,2,2,3
};

/* --------------------------- Flags & settings -------------------------- */

function aceHubReadJsonProp_(key, fallback) {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(key);
    if (!raw) return fallback;
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch (e) { return fallback; }
}

// One flag per module: kpi (Phase 1), sched (Phase 2 scheduling & queue confirmation),
// later phases add their own keys. Each is true (all admins), a list of usernames, or false.
var ACE_HUB_MODULE_KEYS = ['kpi', 'sched', 'hr', 'pay', 'ops', 'ai', 'line'];

function aceHubFlags_() {
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  var out = {};
  ACE_HUB_MODULE_KEYS.forEach(function(k) { out[k] = flags[k] === true ? true : (Array.isArray(flags[k]) ? flags[k].map(String) : false); });
  return out;
}

// True when a module may be served at all (flag on for everyone or for a pilot list).
function aceHubFlagAnyOn_(key) {
  var f = aceHubFlags_()[key || 'kpi'];
  return f === true || (Array.isArray(f) && f.length > 0);
}

// True when the module's flag is on for this signed-in account.
function aceHubFlagOnFor_(session, key) {
  var f = aceHubFlags_()[key || 'kpi'];
  if (f === true) return true;
  if (!Array.isArray(f) || !session) return false;
  var name = String(session.username || '').trim().toLowerCase();
  return f.some(function(u) { return String(u).trim().toLowerCase() === name; });
}

function aceHubSettings_() {
  var saved = aceHubReadJsonProp_(ACE_HUB_SETTINGS_KEY, {});
  var s = JSON.parse(JSON.stringify(ACE_HUB_DEFAULT_SETTINGS));
  Object.keys(s).forEach(function(k) {
    if (saved[k] === undefined || saved[k] === null) return;
    if (k === 'riskBands') {
      Object.keys(s.riskBands).forEach(function(b) { var v = Number(saved.riskBands && saved.riskBands[b]); if (isFinite(v) && v > 0) s.riskBands[b] = v; });
    } else if (k === 'forecastMethod') {
      if (['LINEAR', 'MOVING_AVG', 'WEIGHTED'].indexOf(saved[k]) >= 0) s[k] = saved[k];
    } else if (k === 'tieRule') {
      if (['SHARED', 'DENSE'].indexOf(saved[k]) >= 0) s[k] = saved[k];
    } else {
      var n = Number(saved[k]);
      if (isFinite(n) && n >= 0) s[k] = n;
    }
  });
  return s;
}

/* ----------------------- Response envelope & guard --------------------- */

function aceHubCorrelationId_() {
  return 'C' + Utilities.getUuid().replace(/-/g, '').slice(0, 15).toUpperCase();
}

function aceHubOk_(data, correlationId, extraMeta) {
  var meta = { correlationId: correlationId, asOf: Utilities.formatDate(new Date(), ACE_HUB_TZ, "yyyy-MM-dd'T'HH:mm:ssXXX"), calcVersion: ACE_HUB_CALC_VERSION, hubVersion: ACE_HUB_VERSION };
  if (extraMeta) Object.keys(extraMeta).forEach(function(k) { meta[k] = extraMeta[k]; });
  return { ok: true, data: data, meta: meta };
}

function aceHubErr_(code, message, correlationId) {
  return { ok: false, error: { code: code, message: message }, meta: { correlationId: correlationId } };
}

function aceHubPermissionsFor_(session) {
  if (!session || session.userType !== 'Admin') return [];
  return (ACE_HUB_PERMISSIONS[session.role] || []).slice();
}

// Runs one RPC: authenticates, checks the flag and the permission, catches errors and
// never returns internal details (stack traces, ids of other users) to the page.
function aceHubRun_(clientUser, permission, fn, options) {
  var cid = aceHubCorrelationId_();
  var opts = options || {};
  var session = isAuthorizedUser_(clientUser, 'Admin');
  if (!session) return aceHubErr_('UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลอีกครั้ง', cid);
  if (!opts.ignoreFlag && !aceHubFlagOnFor_(session, opts.flag || 'kpi')) return aceHubErr_('FEATURE_DISABLED', 'ฟีเจอร์ ACE Operations Hub ยังไม่เปิดใช้งานสำหรับบัญชีนี้', cid);
  if (permission && aceHubPermissionsFor_(session).indexOf(permission) < 0) return aceHubErr_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้', cid);
  try {
    var out = fn(session, cid);
    if (out && out.__aceError) return aceHubErr_(out.code, out.message, cid);
    return aceHubOk_(out, cid);
  } catch (e) {
    try { console.error('[ACE HUB ' + cid + '] ' + (e && e.stack ? e.stack : e)); } catch (ignore) {}
    return aceHubErr_('INTERNAL', 'ระบบขัดข้อง (รหัสอ้างอิง ' + cid + ')', cid);
  }
}

function aceHubFail_(code, message) { return { __aceError: true, code: code, message: message }; }

/* ------------------------------ Storage -------------------------------- */

function aceHubSheet_(name) {
  return ensureSheetWithHeaders_(getDatabase(), name, ACE_HUB_HEADERS[name]);
}

// Later modules register their sheet headers here so the shared storage helpers work for them.
function aceHubRegisterHeaders_(headers) {
  Object.keys(headers || {}).forEach(function(name) { ACE_HUB_HEADERS[name] = headers[name]; });
}

// Updates fields of the rows whose idField equals id (text cells). Returns the number of rows changed.
function aceHubUpdateById_(name, idField, id, patch) {
  var sheet = aceHubSheet_(name);
  if (sheet.getLastRow() < 2) return 0;
  var data = sheet.getDataRange().getValues();
  var head = data[0].map(String);
  var c = head.indexOf(idField);
  if (c < 0) return 0;
  var changed = 0;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][c]) !== String(id)) continue;
    Object.keys(patch).forEach(function(k) {
      var col = head.indexOf(k);
      if (col < 0) return;
      var v = patch[k];
      var cell = sheet.getRange(i + 1, col + 1);
      cell.setNumberFormat('@');
      cell.setValue(v === null || v === undefined ? '' : (typeof v === 'number' ? String(v) : safeImportCellText_(String(v))));
    });
    changed++;
  }
  if (changed) bumpDataVersion_();
  return changed;
}

function aceHubReadObjects_(name) {
  var sheet = getDatabase().getSheetByName(name);
  return sheet ? sheetObjects_(sheet) : [];
}

// Appends rows in one write, as text so Sheets never turns ids or dates into other types.
function aceHubAppendRows_(name, rows) {
  if (!rows.length) return;
  var sheet = aceHubSheet_(name);
  var headers = ACE_HUB_HEADERS[name];
  var start = sheet.getLastRow() + 1;
  var range = sheet.getRange(start, 1, rows.length, headers.length);
  range.setNumberFormat('@');
  range.setValues(rows.map(function(r) {
    return headers.map(function(h) {
      var v = r[h];
      if (v === null || v === undefined) return '';
      if (typeof v === 'number') return String(v);
      return safeImportCellText_(String(v));
    });
  }));
  bumpDataVersion_();
}

function aceHubAudit_(session, action, entityType, entityId, safeDiff, cid) {
  try {
    aceHubAppendRows_(ACE_HUB_SHEETS.AUDIT, [{
      AuditID: 'AU' + Utilities.getUuid().replace(/-/g, '').slice(0, 14).toUpperCase(),
      At: nowText_(), Actor: String(session.username || session.name || ''), Role: String(session.role || ''),
      Action: action, EntityType: entityType, EntityID: entityId,
      SafeDiff: JSON.stringify(safeDiff || {}).slice(0, 2000), CorrelationID: cid
    }]);
  } catch (e) {}
}

function aceHubDateKey_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, ACE_HUB_TZ, 'yyyy-MM-dd');
  return aceHubNormalizeDate_(value);
}

/* ============================ PURE CALCULATIONS ===========================
 * Nothing below this line until "END PURE" touches Apps Script services, so the same
 * functions are unit tested in Node (tests/ace-hub.test.js) with the acceptance cases
 * of Master Prompt section 22.
 * ======================================================================== */

function aceHubIsNum_(v) { return typeof v === 'number' && isFinite(v); }
function aceHubRound_(v, d) { if (!aceHubIsNum_(v)) return null; var p = Math.pow(10, d == null ? 2 : d); return Math.round(v * p) / p; }
function aceHubDiv_(a, b) { return aceHubIsNum_(a) && aceHubIsNum_(b) && b !== 0 ? a / b : null; }

// Accepts 2026-12-05, 2026/12/05, 05/12/2026 (day first, Thai style) and 05-12-2026.
function aceHubNormalizeDate_(value) {
  var text = String(value == null ? '' : value).trim();
  var m = text.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  var y, mo, d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else {
    m = text.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/);
    if (!m) return '';
    d = +m[1]; mo = +m[2]; y = +m[3];
  }
  if (y > 2400) y -= 543; // Buddhist year
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  var dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return '';
  return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

function aceHubMonthDays_(period) {
  var p = String(period).split('-').map(Number);
  var n = new Date(Date.UTC(p[0], p[1], 0)).getUTCDate();
  var out = [];
  for (var d = 1; d <= n; d++) out.push(period + '-' + String(d).padStart(2, '0'));
  return out;
}

function aceHubPrevPeriod_(period) {
  var p = String(period).split('-').map(Number);
  var y = p[0], m = p[1] - 1;
  if (m < 1) { m = 12; y--; }
  return y + '-' + String(m).padStart(2, '0');
}

// Parses a value cell. Blank → null (NOT recorded). Text such as "1,250" or "฿1,250.50" is read.
function aceHubParseValue_(raw) {
  if (raw === null || raw === undefined) return { empty: true };
  if (typeof raw === 'number') return isFinite(raw) ? { value: raw } : { invalid: true };
  var text = String(raw).trim();
  if (!text || text === '-' || text === '—') return { empty: true };
  var cleaned = text.replace(/[,\s฿$]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return { invalid: true };
  return { value: Number(cleaned) };
}

function aceHubNormalizeUnit_(raw) {
  var t = String(raw == null ? '' : raw).trim().toUpperCase();
  if (!t) return '';
  if (/^(COIN|COINS|เหรียญ|ยอดเหรียญ)$/.test(t)) return 'COINS';
  if (/^(DIAMOND|DIAMONDS|เพชร)$/.test(t)) return 'DIAMONDS';
  if (/^(SCORE|POINT|POINTS|คะแนน)$/.test(t)) return 'SCORE';
  if (/^(THB|BAHT|บาท|฿|REVENUE)$/.test(t)) return 'THB';
  return ACE_HUB_UNITS.indexOf(t) >= 0 ? t : 'INVALID:' + t;
}

// Rows such as "รวม", "Total", "ยอดรวมทีม" are summaries and must never be added to people (QA03).
function aceHubIsTotalLabel_(text) {
  var t = String(text == null ? '' : text).trim().toLowerCase();
  if (!t) return false;
  return /^(total|grand total|sum|subtotal|รวม|ยอดรวม|รวมทั้งหมด|รวมทีม|สรุป)/.test(t) || /(total|ยอดรวม)$/.test(t);
}

/**
 * Turns raw rows into normalized records (no storage). layout LONG = one value per row;
 * layout WIDE = one person per row and one column per day of mapping.period.
 * people: [{personId, stgeName, team, employeeId}] from the roster.
 * Returns { records: [...], issues: [...] } where each issue has rowRef, reason, severity.
 */
function aceHubNormalizeRows_(rows, mapping, people) {
  var m = mapping || {};
  var headerRow = Math.max(1, Number(m.headerRow) || 1);
  var col = function(key) { var v = m.columns && m.columns[key]; return v === '' || v === null || v === undefined ? -1 : Number(v); };
  var cDate = col('date'), cId = col('employeeId'), cName = col('stageName'), cTeam = col('team'), cValue = col('value'),
    cUnit = col('unit'), cChannel = col('channel'), cExt = col('externalId'), cSessions = col('sessions'), cMinutes = col('liveMinutes');
  var fixedUnit = aceHubNormalizeUnit_(m.fixedUnit || '');
  var byId = {}, byNameTeam = {}, byName = {};
  (people || []).forEach(function(p) {
    if (p.employeeId) byId[String(p.employeeId).trim().toUpperCase()] = p;
    var nk = String(p.stgeName || '').trim().toLowerCase();
    byNameTeam[nk + '|' + String(p.team || '').trim().toLowerCase()] = p;
    (byName[nk] = byName[nk] || []).push(p);
  });
  var records = [], issues = [];
  var issue = function(rowRef, reason, severity) { issues.push({ rowRef: rowRef, reason: reason, severity: severity || 'ERROR' }); };

  var resolvePerson = function(rowRef, idText, nameText, teamText) {
    if (idText) {
      var p = byId[idText.toUpperCase()];
      if (p) return p;
      issue(rowRef, 'ไม่พบรหัสพนักงาน ' + idText + ' ในทะเบียน', 'ERROR');
      return null;
    }
    if (!nameText) { issue(rowRef, 'ไม่มีชื่อหรือรหัสพนักงาน', 'ERROR'); return null; }
    var nk = nameText.toLowerCase();
    if (teamText) {
      var hit = byNameTeam[nk + '|' + teamText.toLowerCase()];
      if (hit) return hit;
    }
    var list = byName[nk] || [];
    if (list.length === 1 && !teamText) return list[0];
    if (list.length === 1 && teamText) { issue(rowRef, 'ชื่อ ' + nameText + ' อยู่ทีม ' + list[0].team + ' ไม่ใช่ทีม ' + teamText, 'ERROR'); return null; }
    if (list.length > 1) { issue(rowRef, 'ชื่อ ' + nameText + ' ซ้ำหลายทีม ต้องระบุทีมหรือรหัสพนักงาน', 'ERROR'); return null; }
    issue(rowRef, 'ไม่พบชื่อ ' + nameText + ' ในทะเบียน', 'ERROR');
    return null;
  };

  var cell = function(row, c) { return c >= 0 && c < row.length ? row[c] : ''; };
  var text = function(row, c) { var v = cell(row, c); return v instanceof Date ? aceHubDateKeyLocal_(v) : String(v == null ? '' : v).trim(); };

  var pushRecord = function(rowRef, person, date, unitRaw, valueRaw, row) {
    var unit = unitRaw ? aceHubNormalizeUnit_(unitRaw) : fixedUnit;
    if (!unit) { issue(rowRef, 'ไม่ได้ระบุหน่วย (Coins / Diamonds / คะแนน / บาท)', 'ERROR'); return; }
    if (unit.indexOf('INVALID:') === 0) { issue(rowRef, 'หน่วยไม่รู้จัก: ' + unit.slice(8), 'ERROR'); return; }
    var parsed = aceHubParseValue_(valueRaw);
    if (parsed.empty) { issue(rowRef, 'ช่องยอดว่าง: ถือว่ายังไม่มีข้อมูล (ไม่ใช่ 0)', 'INFO'); return; }
    if (parsed.invalid) { issue(rowRef, 'ยอดไม่ใช่ตัวเลข: ' + String(valueRaw).slice(0, 40), 'ERROR'); return; }
    if (parsed.value < 0) { issue(rowRef, 'ยอดติดลบ ต้องใช้การปรับยอดที่ได้รับอนุมัติแทน', 'ERROR'); return; }
    var sessions = row ? aceHubParseValue_(cell(row, cSessions)) : { empty: true };
    var minutes = row ? aceHubParseValue_(cell(row, cMinutes)) : { empty: true };
    records.push({
      rowRef: rowRef, date: date, personId: person.personId, stgeName: person.stgeName, team: person.team,
      channel: row ? text(row, cChannel).slice(0, 120) : '', externalId: row ? text(row, cExt).slice(0, 120) : '',
      unit: unit, value: parsed.value, dataStatus: parsed.value === 0 ? 'TRUE_ZERO' : 'RECORDED',
      sessions: sessions.value !== undefined && sessions.value >= 0 ? sessions.value : '',
      liveMinutes: minutes.value !== undefined && minutes.value >= 0 ? minutes.value : ''
    });
  };

  var layout = String(m.layout || 'LONG').toUpperCase();
  for (var i = headerRow; i < rows.length; i++) {
    var row = rows[i] || [];
    var rowRef = 'แถว ' + (i + 1);
    var idText = text(row, cId), nameText = text(row, cName), teamText = text(row, cTeam);
    var isBlank = row.every(function(v) { return String(v == null ? '' : v).trim() === ''; });
    if (isBlank) continue;
    if (aceHubIsTotalLabel_(nameText) || aceHubIsTotalLabel_(idText) || aceHubIsTotalLabel_(teamText) && !nameText && !idText) {
      issue(rowRef, 'แถวสรุปยอด (Total/รวม) ไม่นำมารวมกับยอดรายบุคคล', 'INFO');
      continue;
    }
    if (layout === 'WIDE') {
      var period = String(m.period || '');
      var firstDay = col('firstDay');
      if (!/^\d{4}-\d{2}$/.test(period) || firstDay < 0) { issue(rowRef, 'การตั้งค่าแบบตารางรายวันต้องมีเดือนและคอลัมน์วันที่ 1', 'ERROR'); break; }
      var person = resolvePerson(rowRef, idText, nameText, teamText);
      if (!person) continue;
      var days = aceHubMonthDays_(period);
      for (var d = 0; d < days.length; d++) {
        var c = firstDay + d;
        if (c >= row.length) break;
        var v = row[c];
        if (v === '' || v === null || v === undefined) continue;
        pushRecord(rowRef + ' วันที่ ' + (d + 1), person, days[d], '', v, null);
      }
      continue;
    }
    var date = aceHubNormalizeDateCell_(cell(row, cDate));
    if (!date) { issue(rowRef, 'วันที่ไม่ถูกต้อง: ' + String(cell(row, cDate)).slice(0, 30), 'ERROR'); continue; }
    var p2 = resolvePerson(rowRef, idText, nameText, teamText);
    if (!p2) continue;
    pushRecord(rowRef, p2, date, cUnit >= 0 ? text(row, cUnit) : '', cell(row, cValue), row);
  }
  return { records: records, issues: issues };
}

function aceHubDateKeyLocal_(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function aceHubNormalizeDateCell_(v) {
  if (v instanceof Date) return typeof Utilities !== 'undefined' ? Utilities.formatDate(v, ACE_HUB_TZ, 'yyyy-MM-dd') : aceHubDateKeyLocal_(v);
  if (typeof v === 'number' && v > 20000 && v < 80000) { // spreadsheet serial date from an .xlsx
    var dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' + String(dt.getUTCDate()).padStart(2, '0');
  }
  return aceHubNormalizeDate_(v);
}

// Stable key of one fact: the source's own record id when given, else date + person + unit.
// One person has one value per business date and unit; several channel rows of the same day
// in one file are added together first (aceHubPlanImport_), so a file with or without a
// channel column can never count the same day twice.
function aceHubImportKeySource_(r) {
  if (r.externalId) return 'X|' + r.externalId.toLowerCase();
  return [r.date, String(r.personId).toUpperCase(), r.unit].join('|');
}

/**
 * Compares normalized records with the active facts already stored.
 * existing: { importKey: {factId, value} }. Returns the plan used by preview and commit.
 *  - Rows of one file with the same key: the same channel twice = the later row wins (reported
 *    as an in-file duplicate); different channels = their values are added together.
 *  - Same key + same value as stored = DUPLICATE (skipped; importing a file twice adds nothing, QA02).
 *  - Same key + new value = REPLACE (old row kept as SUPERSEDED) or SKIP_CHANGED when mode = 'skip'.
 */
function aceHubPlanImport_(records, existing, mode, keyFn) {
  var groups = {}, order = [], plan = { add: [], replace: [], duplicate: [], skippedChanged: [], inFileDuplicates: [] };
  records.forEach(function(r) {
    var key = keyFn(r);
    if (!groups[key]) { groups[key] = { byChannel: {}, channels: [] }; order.push(key); }
    var g = groups[key];
    var ch = String(r.channel || '').toLowerCase();
    if (g.byChannel[ch]) plan.inFileDuplicates.push({ rowRef: g.byChannel[ch].rowRef, replacedBy: r.rowRef });
    else g.channels.push(ch);
    g.byChannel[ch] = r;
  });
  order.forEach(function(key) {
    var g = groups[key];
    var parts = g.channels.map(function(ch) { return g.byChannel[ch]; });
    var r = JSON.parse(JSON.stringify(parts[parts.length - 1]));
    if (parts.length > 1) {
      var sumOf = function(field) { var any = false, t = 0; parts.forEach(function(p) { if (p[field] !== '' && p[field] !== null && p[field] !== undefined) { any = true; t += Number(p[field]) || 0; } }); return any ? t : ''; };
      r.value = parts.reduce(function(a, p) { return a + Number(p.value); }, 0);
      r.sessions = sumOf('sessions');
      r.liveMinutes = sumOf('liveMinutes');
      r.channel = parts.map(function(p) { return p.channel; }).filter(Boolean).join(', ').slice(0, 120);
      r.rowRef = parts.map(function(p) { return p.rowRef; }).join(' + ').slice(0, 200);
      r.dataStatus = r.value === 0 ? 'TRUE_ZERO' : 'RECORDED';
    }
    r.importKey = key;
    var old = existing[key];
    if (!old) { plan.add.push(r); return; }
    if (Number(old.value) === Number(r.value)) { plan.duplicate.push(r); return; }
    if (mode === 'skip') { plan.skippedChanged.push(r); return; }
    r.replacesFactId = old.factId;
    r.oldValue = Number(old.value);
    plan.replace.push(r);
  });
  return plan;
}

/**
 * Smart KPI for one scope (person, team or organization) and one month.
 * input = {
 *   period: 'yyyy-MM', cutoff: 'yyyy-MM-dd' (last CLOSED business date included),
 *   target: number|null, unit,
 *   calendar: [{date, planned: true|false, weight: number}]  (every day of the month),
 *   daily: { 'yyyy-MM-dd': value }  (days that have a valid fact: RECORDED or TRUE_ZERO),
 *   coverage: optional { eligible, observed } when the caller measures it per person-day,
 *   settings
 * }
 * Formulas follow Master Prompt 21.1–21.4 word for word.
 */
function aceHubComputeKpi_(input) {
  var s = input.settings || ACE_HUB_DEFAULT_SETTINGS;
  var cutoff = input.cutoff;
  var daily = input.daily || {};
  var cal = input.calendar || [];
  var target = aceHubIsNum_(input.target) && input.target > 0 ? input.target : null;
  var targetRaw = aceHubIsNum_(input.target) ? input.target : null;

  var totalWeight = 0, elapsedWeight = 0, remainingWeight = 0, plannedDays = 0, elapsedDays = 0, remainingDays = 0;
  var observed = []; // values on elapsed planned days that have data, oldest first
  cal.forEach(function(day) {
    if (!day.planned) return;
    var w = aceHubIsNum_(day.weight) ? day.weight : 1;
    plannedDays++; totalWeight += w;
    if (cutoff && day.date <= cutoff) {
      elapsedDays++; elapsedWeight += w;
      if (Object.prototype.hasOwnProperty.call(daily, day.date)) observed.push({ date: day.date, value: Number(daily[day.date]), weight: w });
    } else { remainingDays++; remainingWeight += w; }
  });

  var actual = 0, actualOffPlan = 0;
  Object.keys(daily).forEach(function(date) {
    if (cutoff && date > cutoff) return;
    if (date.slice(0, 7) !== input.period) return;
    actual += Number(daily[date]) || 0;
  });
  cal.forEach(function(day) { if (!day.planned && Object.prototype.hasOwnProperty.call(daily, day.date) && (!cutoff || day.date <= cutoff)) actualOffPlan += Number(daily[day.date]) || 0; });

  var covEligible = input.coverage ? input.coverage.eligible : elapsedDays;
  var covObserved = input.coverage ? input.coverage.observed : observed.length;
  var coverage = covEligible > 0 ? covObserved / covEligible : null;

  var sumObserved = observed.reduce(function(a, o) { return a + o.value; }, 0);
  var weightObserved = observed.reduce(function(a, o) { return a + o.weight; }, 0);
  var avgDaily = weightObserved > 0 ? sumObserved / weightObserved : null;

  var lastN = function(n) { return observed.slice(Math.max(0, observed.length - n)); };
  var mvSlice = lastN(Math.max(1, s.movingWindow || 7));
  var movingAvg = mvSlice.length ? mvSlice.reduce(function(a, o) { return a + o.value; }, 0) / mvSlice.reduce(function(a, o) { return a + o.weight; }, 0) : null;
  var wSlice = lastN(Math.max(1, s.weightedWindow || 14));
  var wNum = 0, wDen = 0;
  wSlice.forEach(function(o, i) { var k = i + 1; wNum += k * o.value; wDen += k * o.weight; });
  var weightedAvg = wDen > 0 ? wNum / wDen : null;

  var dataState = 'OK';
  var reasons = [];
  if (observed.length < (s.minHistoryDays || 0)) { dataState = 'INSUFFICIENT'; reasons.push('มีข้อมูลวันทำงานที่ปิดแล้วเพียง ' + observed.length + ' วัน (ต้องมีอย่างน้อย ' + s.minHistoryDays + ' วัน)'); }
  else if (coverage !== null && coverage < s.coverageThreshold) { dataState = 'PROVISIONAL'; reasons.push('ข้อมูลครบเพียง ' + Math.round(coverage * 100) + '% ของวันทำงานที่ผ่านมา (เกณฑ์ ' + Math.round(s.coverageThreshold * 100) + '%)'); }

  var forecastOf = function(avg) {
    if (dataState === 'INSUFFICIENT') return null;
    if (remainingWeight === 0) return actual;
    return avg === null ? null : actual + avg * remainingWeight;
  };
  var forecasts = { LINEAR: forecastOf(avgDaily), MOVING_AVG: forecastOf(movingAvg), WEIGHTED: forecastOf(weightedAvg) };
  var method = forecasts[s.forecastMethod] !== undefined ? s.forecastMethod : 'LINEAR';
  var forecast = forecasts[method];

  // Scenarios from the spread of observed daily values (25th / 75th percentile), not a confidence interval.
  var scen = { conservative: null, expected: forecast, optimistic: null, basis: 'P25 / P75 ของยอดรายวันที่ปิดแล้ว' };
  if (dataState !== 'INSUFFICIENT' && observed.length) {
    var perW = observed.map(function(o) { return o.value / (o.weight || 1); }).sort(function(a, b) { return a - b; });
    var q = function(p) { var idx = (perW.length - 1) * p, lo = Math.floor(idx), hi = Math.ceil(idx); return perW[lo] + (perW[hi] - perW[lo]) * (idx - lo); };
    scen.conservative = remainingWeight === 0 ? actual : actual + q(0.25) * remainingWeight;
    scen.optimistic = remainingWeight === 0 ? actual : actual + q(0.75) * remainingWeight;
  }

  var expectedToDate = target !== null && totalWeight > 0 ? target * elapsedWeight / totalWeight : null;
  var achievement = target !== null ? actual / target * 100 : null;
  var timeProgress = totalWeight > 0 ? elapsedWeight / totalWeight * 100 : null;
  var gap = expectedToDate !== null ? actual - expectedToDate : null;
  var targetRemaining = target !== null ? Math.max(target - actual, 0) : null;
  var forecastAchievement = target !== null && forecast !== null ? forecast / target * 100 : null;

  var dailyRequired = null, requiredState = 'NA';
  if (target !== null) {
    if (targetRemaining === 0) { dailyRequired = 0; requiredState = 'ACHIEVED'; }
    else if (remainingWeight === 0) { requiredState = 'CLOSING'; }
    else { dailyRequired = targetRemaining / remainingWeight; requiredState = dataState === 'OK' ? 'OK' : 'PROVISIONAL'; }
  }

  var risk = aceHubRiskLevel_(forecastAchievement, target !== null, dataState, s.riskBands);
  if (target === null) reasons.push(targetRaw === 0 ? 'เป้าหมายเป็น 0' : 'ยังไม่ได้ตั้งเป้าหมาย');

  var finalState = remainingWeight === 0 ? (cutoff && cal.length && cutoff >= cal[cal.length - 1].date ? 'FINAL' : 'PENDING_CLOSING') : 'IN_PROGRESS';

  return {
    period: input.period, cutoff: cutoff, unit: input.unit, target: targetRaw, actual: actual, actualOnOffDays: actualOffPlan,
    plannedDays: plannedDays, elapsedDays: elapsedDays, remainingDays: remainingDays,
    totalWeight: totalWeight, elapsedWeight: elapsedWeight, remainingWeight: remainingWeight,
    observedDays: observed.length, coverage: coverage, coverageEligible: covEligible, coverageObserved: covObserved,
    expectedToDate: expectedToDate, achievementPct: achievement, timeProgressPct: timeProgress, gap: gap,
    targetRemaining: targetRemaining, avgDaily: avgDaily, movingAvg: movingAvg, weightedAvg: weightedAvg,
    forecasts: forecasts, forecastMethod: method, forecast: forecast, forecastAchievementPct: forecastAchievement,
    scenarios: scen, dailyRequired: dailyRequired, requiredState: requiredState, requiredVsAverage: aceHubDiv_(dailyRequired, avgDaily),
    dataState: dataState, risk: risk, reasons: reasons, periodState: finalState
  };
}

function aceHubRiskLevel_(forecastPct, hasTarget, dataState, bands) {
  var b = bands || ACE_HUB_DEFAULT_SETTINGS.riskBands;
  if (!hasTarget || dataState === 'INSUFFICIENT' || !aceHubIsNum_(forecastPct)) return 'INSUFFICIENT_DATA';
  if (forecastPct >= b.exceeded) return 'EXCEEDED';
  if (forecastPct >= b.onTrack) return 'ON_TRACK';
  if (forecastPct >= b.warning) return 'WARNING';
  if (forecastPct >= b.highRisk) return 'HIGH_RISK';
  return 'CRITICAL';
}

// Competition ranking. SHARED: 1,2,2,4 ; DENSE: 1,2,2,3. Equal values keep a stable secondary order (name).
function aceHubRank_(items, valueKey, tieRule) {
  var sorted = items.slice().sort(function(a, b) {
    var d = (b[valueKey] || 0) - (a[valueKey] || 0);
    return d !== 0 ? d : String(a.stgeName || a.name || '').localeCompare(String(b.stgeName || b.name || ''));
  });
  var rank = 0, dense = 0, prev = null;
  sorted.forEach(function(it, i) {
    if (prev === null || it[valueKey] !== prev) { rank = i + 1; dense++; prev = it[valueKey]; }
    it.rank = tieRule === 'DENSE' ? dense : rank;
  });
  return sorted;
}

/**
 * Productivity ranking (21.6). people: [{personId, stgeName, team, role, actual, workedDays,
 * workedDaysWithData, sessions, liveMinutes, prevActualSameDays, target}].
 * A person enters the ranking only with enough worked days and sales coverage; otherwise
 * the metric is N/A with the reason, never computed from the days with sales only.
 */
function aceHubProductivity_(people, settings) {
  var s = settings || ACE_HUB_DEFAULT_SETTINGS;
  var rows = people.map(function(p) {
    var r = JSON.parse(JSON.stringify(p));
    r.perDay = r.workedDays > 0 ? r.actual / r.workedDays : null;
    r.perSession = r.sessions > 0 ? r.actual / r.sessions : null;
    r.perHour = r.liveMinutes > 0 ? r.actual / (r.liveMinutes / 60) : null;
    r.salesCoverage = r.workedDays > 0 ? r.workedDaysWithData / r.workedDays : null;
    r.achievementPct = aceHubIsNum_(r.target) && r.target > 0 ? r.actual / r.target * 100 : null;
    r.growthPct = aceHubIsNum_(r.prevActualSameDays) && r.prevActualSameDays > 0 ? (r.actual - r.prevActualSameDays) / r.prevActualSameDays * 100 : null;
    r.growthState = aceHubIsNum_(r.prevActualSameDays) ? (r.prevActualSameDays > 0 ? 'OK' : (r.actual > 0 ? 'NEW_PERFORMANCE' : 'NA')) : 'NA';
    r.eligible = true;
    r.excludedReason = '';
    if (!(r.workedDays > 0)) { r.eligible = false; r.excludedReason = 'ไม่มีวันทำงานจริงจากไฟล์สแกน'; }
    else if (r.workedDays < s.minRankDays) { r.eligible = false; r.excludedReason = 'วันทำงาน ' + r.workedDays + ' วัน น้อยกว่าเกณฑ์ ' + s.minRankDays + ' วัน'; }
    else if (r.salesCoverage < s.coverageThreshold) { r.eligible = false; r.excludedReason = 'มียอดเพียง ' + r.workedDaysWithData + '/' + r.workedDays + ' วันทำงาน (ข้อมูลไม่ครบ)'; }
    return r;
  });
  var eligible = aceHubRank_(rows.filter(function(r) { return r.eligible; }), 'perDay', s.tieRule);
  var excluded = rows.filter(function(r) { return !r.eligible; }).map(function(r) { r.rank = null; return r; })
    .sort(function(a, b) { return (b.actual || 0) - (a.actual || 0); });
  return eligible.concat(excluded);
}

/**
 * Contribution (21.7). facts: [{personId, stgeName, team, value}] in one unit and period.
 * Team share = team / organization; person share = person / own team. Facts without a team
 * are reported as Unallocated instead of being hidden.
 */
function aceHubContribution_(facts) {
  var org = 0, teams = {}, persons = {}, unallocated = 0;
  facts.forEach(function(f) {
    var v = Number(f.value) || 0;
    org += v;
    var team = String(f.team || '').trim();
    if (!team) { unallocated += v; return; }
    teams[team] = (teams[team] || 0) + v;
    var key = f.personId + '|' + team;
    if (!persons[key]) persons[key] = { personId: f.personId, stgeName: f.stgeName, team: team, actual: 0 };
    persons[key].actual += v;
  });
  var teamRows = Object.keys(teams).map(function(t) { return { team: t, actual: teams[t], sharePct: org !== 0 ? teams[t] / org * 100 : null }; })
    .sort(function(a, b) { return b.actual - a.actual; });
  var personRows = Object.keys(persons).map(function(k) {
    var p = persons[k];
    p.teamSharePct = teams[p.team] !== 0 ? p.actual / teams[p.team] * 100 : null;
    p.orgSharePct = org !== 0 ? p.actual / org * 100 : null;
    return p;
  }).sort(function(a, b) { return b.actual - a.actual; });
  var cum = 0, paretoCount = null;
  personRows.forEach(function(p, i) {
    cum += p.actual;
    p.cumulativePct = org !== 0 ? cum / org * 100 : null;
    if (paretoCount === null && p.cumulativePct !== null && p.cumulativePct >= 80) paretoCount = i + 1;
  });
  var shareSum = teamRows.reduce(function(a, t) { return a + (aceHubRound_(t.sharePct, 2) || 0); }, 0) + (org !== 0 ? aceHubRound_(unallocated / org * 100, 2) : 0);
  var top3 = personRows.slice(0, 3).reduce(function(a, p) { return a + p.actual; }, 0);
  return {
    orgActual: org, unallocated: unallocated, unallocatedPct: org !== 0 ? unallocated / org * 100 : null,
    teams: teamRows, persons: personRows, paretoCount: paretoCount, paretoOf: personRows.length,
    top3SharePct: org !== 0 ? top3 / org * 100 : null,
    reconciliation: { teamSum: teamRows.reduce(function(a, t) { return a + t.actual; }, 0) + unallocated, orgActual: org, roundedShareSum: aceHubRound_(shareSum, 2) },
    hasNegative: facts.some(function(f) { return Number(f.value) < 0; })
  };
}

function aceHubGrowth_(current, previous) {
  if (!aceHubIsNum_(previous) || !aceHubIsNum_(current)) return { pct: null, state: 'NA' };
  if (previous === 0) return { pct: null, state: current > 0 ? 'NEW_PERFORMANCE' : 'NA' };
  return { pct: (current - previous) / previous * 100, state: 'OK' };
}

/* ================================ END PURE ================================ */

/* ----------------------------- Roster & calendar ----------------------------- */

function aceHubPersonId_(p) {
  return p.employeeId ? String(p.employeeId).trim() : 'N:' + String(p.stgeName || '').trim() + '|' + String(p.team || '').trim();
}

function aceHubPeople_(ss) {
  return readActiveRoster_(ss, true).map(function(p) {
    return { personId: aceHubPersonId_(p), employeeId: p.employeeId, stgeName: p.stgeName, team: p.team, role: p.role, startDate: p.startDate, resigned: p.resigned };
  });
}

// Planned working days of the month for one scope, from the existing Shift_Settings work days,
// Employee_Schedules, Holidays and approved Leave_Requests (all read-only).
function aceHubCalendar_(ss, period, scopeType, scopeId, ctx) {
  var context = ctx || leaveContext_(ss);
  if (!context.people) context.people = aceHubPeople_(ss);
  if (!context.approvedLeaves) context.approvedLeaves = readLeaves_(ss).filter(function(l) { return l.status === 'Approved'; });
  var days = aceHubMonthDays_(period);
  var person = null, leaves = [], teamKey = 'DEFAULT';
  if (scopeType === 'PERSON') {
    person = context.people.filter(function(p) { return p.personId === scopeId; })[0] || null;
    if (!person) return null;
    teamKey = person.team;
    leaves = context.approvedLeaves.filter(function(l) { return leaveBelongsTo_(l, person); });
  } else if (scopeType === 'TEAM') teamKey = scopeId;
  var workDays = person ? resolveWorkDays_(person, context.teamMap, context.scheduleMap).split(',')
    : resolveWorkDays_({ team: teamKey, employeeId: '' }, context.teamMap, {}).split(',');
  return days.map(function(date) {
    var planned = workDays.indexOf(String(isoWeekday_(date))) >= 0 && !context.isHoliday(date, teamKey);
    var weight = planned ? 1 : 0;
    var status = planned ? 'SCHEDULED' : 'DAY_OFF';
    if (person && person.startDate && date < person.startDate) { planned = false; weight = 0; status = 'NOT_STARTED'; }
    if (planned && leaves.length) {
      var lv = leaves.filter(function(l) { return l.startDate <= date && l.endDate >= date; })[0];
      if (lv) {
        if (lv.portion === 'FULL') { planned = false; weight = 0; status = 'LEAVE'; }
        else { weight = 0.5; status = 'HALF_LEAVE'; }
      }
    }
    return { date: date, planned: planned, weight: weight, status: status };
  });
}

// Last closed business date: yesterday (Bangkok), never inside the future, capped by asOf.
function aceHubCutoff_(period, asOf) {
  var yesterday = addDaysToKey_(todayKey_(), -1);
  var cut = asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) && asOf < yesterday ? asOf : yesterday;
  var monthEnd = monthLastDay_(period);
  if (cut > monthEnd) cut = monthEnd;
  if (cut < period + '-01') cut = addDaysToKey_(period + '-01', -1); // month not started yet
  return cut;
}

// Facts of the KPI pages: the monthly tabs of the ACE Content sheet, read live, plus imported facts.
// A month that has a tab in the sheet takes its Diamonds only from the sheet, so an earlier import of
// the same month is never counted twice. Imported rows stay stored and are used again when the sheet
// cannot be read. periods: list of 'yyyy-MM', or nothing for every month.
var ACE_HUB_SHEET_LINK = { ok: false, readAt: '', error: '' };
function aceHubActiveFacts_(periods) {
  var stored = aceHubStoredFacts_();
  var read;
  try {
    read = readRevenueMonths_(periods || 'ALL', false);
  } catch (e) {
    ACE_HUB_SHEET_LINK = { ok: false, readAt: '', error: String(e && e.message || e).slice(0, 200) };
    return stored;
  }
  var months = Object.keys(read.byMonth).filter(function(m) { return read.byMonth[m].ok; });
  ACE_HUB_SHEET_LINK = { ok: months.length > 0, readAt: months.map(function(m) { return read.byMonth[m].readAt; }).sort().pop() || '', error: '' };
  if (!months.length) return stored;
  var people = aceHubPeople_(getDatabase());
  var linked = [];
  months.forEach(function(m) { linked = linked.concat(aceHubSheetFacts_(read.byMonth[m], people)); });
  return stored.filter(function(f) { return f.unit !== 'DIAMONDS' || months.indexOf(f.date.slice(0, 7)) < 0; }).concat(linked);
}

// Finds who a sheet name is: by stage name + team, then by a stage name that only one person has.
// Returns function(name, team) → { personId, stgeName, team spelled as on the roster }.
function aceHubSheetMatcher_(people) {
  var byNameTeam = {}, byName = {}, teamNames = {};
  people.forEach(function(p) {
    var key = workGridNameKey_(p.stgeName);
    if (p.team) teamNames[revenueTeamKey_(p.team)] = p.team;
    if (!key) return;
    byNameTeam[key + '|' + revenueTeamKey_(p.team)] = p;
    (byName[key] = byName[key] || []).push(p);
  });
  return function(name, team) {
    var key = workGridNameKey_(name);
    var person = byNameTeam[key + '|' + revenueTeamKey_(team)] || (byName[key] && byName[key].length === 1 ? byName[key][0] : null);
    return { personId: person ? person.personId : 'S:' + name + '|' + team, stgeName: person ? person.stgeName : name, team: teamNames[revenueTeamKey_(team)] || team };
  };
}

// One month tab → facts. Someone who is not on the roster still counts for the team and the company.
function aceHubSheetFacts_(data, people) {
  var match = aceHubSheetMatcher_(people);
  var facts = [];
  data.rows.forEach(function(r) {
    var who = match(r.name, r.team);
    r.days.forEach(function(v, i) {
      if (v === null) return;
      var date = data.month + '-' + String(i + 1).padStart(2, '0');
      facts.push({ factId: '', importKey: '', date: date, personId: who.personId, stgeName: who.stgeName, team: who.team, channel: '', unit: 'DIAMONDS',
        value: v, dataStatus: v === 0 ? 'TRUE_ZERO' : 'RECORDED', sessions: 0, liveMinutes: 0, source: 'SHEET:' + data.sheetName, jobId: '' });
    });
  });
  return facts;
}

// Facts imported by hand (ACE_KPI_DAILY).
function aceHubStoredFacts_() {
  return aceHubReadObjects_(ACE_HUB_SHEETS.KPI_DAILY).filter(function(f) { return String(f.RowStatus || 'ACTIVE') === 'ACTIVE'; }).map(function(f) {
    return {
      factId: String(f.FactID), importKey: String(f.ImportKey), date: aceHubDateKey_(f.BusinessDate), personId: String(f.PersonID || '').trim(),
      stgeName: String(f.StageName || ''), team: String(f.Team || '').trim(), channel: String(f.Channel || ''), unit: String(f.Unit || '').toUpperCase(),
      value: Number(f.Value) || 0, dataStatus: String(f.DataStatus || ''), sessions: Number(f.Sessions) || 0, liveMinutes: Number(f.LiveMinutes) || 0,
      source: String(f.Source || ''), jobId: String(f.ImportJobID || '')
    };
  });
}

// Targets set in this system (ACE_KPI_TARGETS).
function aceHubActiveTargets_() {
  return aceHubReadObjects_(ACE_HUB_SHEETS.TARGETS).filter(function(t) { return String(t.RowStatus || 'ACTIVE') === 'ACTIVE'; }).map(function(t) {
    var periodRaw = t.Period instanceof Date ? Utilities.formatDate(t.Period, ACE_HUB_TZ, 'yyyy-MM') : String(t.Period || '').replace(/^'/, '').slice(0, 7);
    return { targetId: String(t.TargetID), scopeType: String(t.ScopeType || '').toUpperCase(), scopeId: String(t.ScopeID || '').trim(), period: periodRaw,
      unit: String(t.Unit || '').toUpperCase(), targetValue: Number(t.TargetValue), version: Number(t.Version) || 1, note: String(t.Note || ''),
      createdBy: String(t.CreatedBy || ''), createdAt: String(t.CreatedAt || '') };
  });
}

// Rows of another tab of the ACE Content sheet, read-only and through the same short cache as the
// running month. columns: { field: header text }, optional: fields that may be missing.
// Returns { rows: [{ field: raw value, dates as text }], readAt }; throws when it cannot be read.
var ACE_HUB_TAB_MEMO = {};
function aceHubReadContentTab_(tabName, columns, optional) {
  if (ACE_HUB_TAB_MEMO[tabName]) return ACE_HUB_TAB_MEMO[tabName];
  var sourceId = workGridSourceId_();
  var key = 'CONTENT_TAB_V1_' + tabName + '_' + sourceId;
  var data = cacheGetLarge_(key);
  if (!data) {
    var book;
    try { book = SpreadsheetApp.openById(sourceId); } catch (e) { throw new Error('เปิดชีต ACE Content ไม่ได้ (ตรวจสิทธิ์ของบัญชีที่รันระบบ)'); }
    var sheet = book.getSheetByName(tabName);
    if (!sheet) throw new Error('ไม่พบแผ่นงาน ' + tabName + ' ในชีต');
    var values = sheet.getDataRange().getValues();
    var head = values[0].map(function(h) { return String(h).trim().toLowerCase(); });
    var fields = Object.keys(columns), at = {};
    fields.forEach(function(f) {
      at[f] = head.indexOf(columns[f].toLowerCase());
      if (at[f] < 0 && (optional || []).indexOf(f) < 0) throw new Error('ไม่พบคอลัมน์ ' + columns[f] + ' ในแผ่นงาน ' + tabName);
    });
    data = { readAt: nowText_(), rows: values.slice(1).map(function(r) {
      var row = {};
      fields.forEach(function(f) {
        var v = at[f] < 0 ? '' : r[at[f]];
        row[f] = v instanceof Date ? Utilities.formatDate(v, ACE_HUB_TZ, f === 'month' ? 'yyyy-MM' : 'yyyy-MM-dd HH:mm') : (typeof v === 'number' ? v : String(v === null || v === undefined ? '' : v).trim());
      });
      return row;
    }) };
    cachePutLarge_(key, data, REVENUE_TTL_);
  }
  ACE_HUB_TAB_MEMO[tabName] = data;
  return data;
}

// Rows of KPI_Targets: { rows: [{ name, value, by, at, month }], readAt }.
function aceHubReadTargetTab_() {
  var tab = aceHubReadContentTab_('KPI_Targets', { name: 'VJ_Name', value: 'Target_Diamond', by: 'UpdatedBy', at: 'UpdatedAt', month: 'month' }, ['by', 'at']);
  return { readAt: tab.readAt, rows: tab.rows.filter(function(r) { return r.name !== ''; }).map(function(r) {
    return { name: String(r.name), value: revenueNumber_(r.value), by: String(r.by), at: String(r.at), month: r.month };
  }) };
}

// Total_Hours is typed as hours.minutes: 5.3 is 5:30 and 5.12 is 5:12. .6 to .9 cannot be tens of
// minutes, so 5.8 is read as 5:08 and marked unclear. Returns { minutes, unclear } or null.
function aceHubLiveMinutes_(value) {
  var n = revenueNumber_(value);
  if (n === null || n < 0) return null;
  var hours = Math.floor(n + 1e-9);
  var part = Math.round((n - hours) * 100);
  if (part < 60) return { minutes: hours * 60 + part, unclear: false };
  return { minutes: hours * 60 + (part % 10 === 0 ? part / 10 : 0), unclear: true };
}

// LIVE hours per team of one month (tab ACEB_Export_Metadata) and Diamonds per LIVE hour, up to cutoff.
// Diamonds per hour uses only team days that have both hours and an amount; 0 hours means not filled in.
// Returns { ok, error, readAt, org, teams: [{ team, minutes, days, pairedDays, amountDays, perHour }], checks: [text] }.
function aceHubLiveHours_(period, cutoff, facts) {
  var out = { ok: false, error: '', readAt: '', org: null, teams: [], checks: [] };
  var tab;
  try { tab = aceHubReadContentTab_('ACEB_Export_Metadata', { month: 'Month_Sheet', day: 'Day', team: 'Team', hours: 'Total_Hours' }); }
  catch (e) { out.error = String(e && e.message || e).slice(0, 200); return out; }
  out.ok = true;
  out.readAt = tab.readAt;
  var amount = {}, names = {}; // team key → { date: Diamonds }
  facts.forEach(function(f) {
    if (f.unit !== 'DIAMONDS' || f.date.slice(0, 7) !== period || f.date > cutoff || !f.team) return;
    var key = revenueTeamKey_(f.team);
    names[key] = f.team;
    amount[key] = amount[key] || {};
    amount[key][f.date] = (amount[key][f.date] || 0) + f.value;
  });
  var latest = {}, days = Number(monthLastDay_(period).slice(8, 10)); // the last row of a team and day wins
  tab.rows.forEach(function(r) {
    var day = Number(r.day);
    if (!r.team || !(day >= 1 && day <= days) || !workGridMonthSheetMatch_(r.month, period)) return;
    latest[revenueTeamKey_(r.team) + '|' + day] = { key: revenueTeamKey_(r.team), team: String(r.team), date: period + '-' + String(day).padStart(2, '0'), raw: r.hours };
  });
  var byTeam = {}, unclear = [], ahead = [];
  Object.keys(latest).forEach(function(k) {
    var r = latest[k], live = aceHubLiveMinutes_(r.raw);
    if (!live || !live.minutes) return;
    var label = (names[r.key] || r.team) + ' วันที่ ' + Number(r.date.slice(8));
    if (r.date > cutoff) { if (r.date > todayKey_()) ahead.push(label); return; }
    if (live.unclear) unclear.push(label + ' (' + r.raw + ')');
    var t = byTeam[r.key] = byTeam[r.key] || { team: names[r.key] || r.team, minutes: 0, days: 0, pairedDays: 0, pairedMinutes: 0, pairedAmount: 0 };
    t.minutes += live.minutes;
    t.days++;
    var value = (amount[r.key] || {})[r.date];
    if (value !== undefined) { t.pairedDays++; t.pairedMinutes += live.minutes; t.pairedAmount += value; }
  });
  var org = { minutes: 0, days: 0, pairedDays: 0, pairedMinutes: 0, pairedAmount: 0, amountDays: 0 };
  Object.keys(amount).forEach(function(key) { if (!byTeam[key]) byTeam[key] = { team: names[key], minutes: 0, days: 0, pairedDays: 0, pairedMinutes: 0, pairedAmount: 0 }; });
  out.teams = Object.keys(byTeam).map(function(key) {
    var t = byTeam[key];
    t.amountDays = Object.keys(amount[key] || {}).filter(function(d) { return amount[key][d] > 0; }).length;
    Object.keys(org).forEach(function(f) { org[f] += t[f]; });
    t.perHour = t.pairedMinutes ? t.pairedAmount / (t.pairedMinutes / 60) : null;
    return t;
  }).sort(function(a, b) { return (b.perHour || 0) - (a.perHour || 0) || a.team.localeCompare(b.team); });
  org.perHour = org.pairedMinutes ? org.pairedAmount / (org.pairedMinutes / 60) : null;
  out.org = org;
  if (unclear.length) out.checks.push('นาทีเกิน 59 จึงอ่าน 5.8 เป็น 5 ชม. 8 นาที: ' + unclear.join(', '));
  if (ahead.length) out.checks.push('กรอกชั่วโมงในวันที่ยังไม่ถึง: ' + ahead.join(', '));
  return out;
}

// Targets of one month as the KPI pages use them: set in this system, plus the VJ targets of the sheet.
// - A target set in this system wins over the sheet for the same person, team or company.
// - 0 or an empty cell in the sheet means that no target is set, as in ACE LIVE Tracking.
// - The sheet has no team or company targets, so these are the sum of the VJ targets.
// - A name without a row in that month's tab is listed in unmatched and not counted.
// Returns { targets, sheet: { ok, error, readAt, people, unmatched: [name], withoutTarget: [name · team] } }.
function aceHubTargetsWithSheet_(period, people) {
  var stored = aceHubActiveTargets_();
  var info = { ok: false, error: '', readAt: '', people: 0, unmatched: [], withoutTarget: [] };
  var tab, month;
  try {
    tab = aceHubReadTargetTab_();
    month = readRevenueMonths_([period], false).byMonth[period];
  } catch (e) {
    info.error = String(e && e.message || e).slice(0, 200);
    return { targets: stored, sheet: info };
  }
  info.ok = true;
  info.readAt = tab.readAt;
  var latest = {}; // the last row of a name wins
  tab.rows.forEach(function(r) { if (workGridMonthSheetMatch_(r.month, period)) latest[workGridNameKey_(r.name)] = r; });
  var asked = Object.keys(latest).filter(function(k) { return latest[k].value > 0; });
  if (!asked.length || !month || !month.ok) {
    info.unmatched = asked.map(function(k) { return latest[k].name; });
    return { targets: stored, sheet: info };
  }

  // Everyone in the month tab once. A name in two teams belongs to the team with the larger amount.
  var match = aceHubSheetMatcher_(people);
  var members = {}, order = [];
  month.rows.forEach(function(r) {
    var who = match(r.name, r.team);
    var total = r.days.reduce(function(a, v) { return a + (v || 0); }, 0);
    var id = workGridNameKey_(r.name);
    if (!members[id]) order.push(id);
    if (!members[id] || total > members[id].total) members[id] = { who: who, total: total };
  });
  info.unmatched = asked.filter(function(k) { return !members[k]; }).map(function(k) { return latest[k].name; });

  var make = function(type, id, value, note, by, at, label) {
    return { targetId: '', scopeType: type, scopeId: id, period: period, unit: 'DIAMONDS', targetValue: value, version: 0, note: note, createdBy: by, createdAt: at, source: 'SHEET', label: label };
  };
  var linked = [], teams = {}, org = { sum: 0, set: 0, missing: 0 };
  order.forEach(function(id) {
    var who = members[id].who, row = latest[id];
    var own = aceHubFindTarget_(stored, 'PERSON', who.personId, period, 'DIAMONDS');
    var value = own ? own.targetValue : (row && row.value > 0 ? row.value : 0);
    var team = teams[who.team] = teams[who.team] || { sum: 0, set: 0, missing: 0 };
    [team, org].forEach(function(g) { g.sum += value; if (value > 0) g.set++; else g.missing++; });
    if (!(value > 0)) info.withoutTarget.push(who.stgeName + ' · ' + who.team);
    else if (!own) { info.people++; linked.push(make('PERSON', who.personId, value, 'จากชีต KPI_Targets', row.by, row.at, who.stgeName + ' · ' + who.team)); }
  });
  var sumNote = function(g) { return 'รวมเป้ารายคน ' + g.set + ' คน' + (g.missing ? ' · อีก ' + g.missing + ' คนยังไม่มีเป้า' : ''); };
  Object.keys(teams).forEach(function(t) {
    if (t && teams[t].sum > 0 && !aceHubFindTarget_(stored, 'TEAM', t, period, 'DIAMONDS')) linked.push(make('TEAM', t, teams[t].sum, sumNote(teams[t]), '', '', ''));
  });
  if (org.sum > 0 && !aceHubFindTarget_(stored, 'ORG', 'ORG', period, 'DIAMONDS')) linked.push(make('ORG', 'ORG', org.sum, sumNote(org), '', '', ''));
  return { targets: stored.concat(linked), sheet: info };
}

function aceHubFindTarget_(targets, scopeType, scopeId, period, unit) {
  var hit = targets.filter(function(t) { return t.scopeType === scopeType && t.scopeId.toLowerCase() === String(scopeId).toLowerCase() && t.period === period && t.unit === unit; })
    .sort(function(a, b) { return b.version - a.version; })[0];
  return hit || null;
}

// Attendance (fingerprint scans) per person per date, read-only from Attendance_Logs.
function aceHubWorkedDates_(ss, period, people) {
  var logs = readAttendanceRowsForPeriod_(ss, period);
  var byNameTeam = {}, byName = {};
  people.forEach(function(p) {
    var nk = p.stgeName.toLowerCase();
    byNameTeam[nk + '|' + p.team.toLowerCase()] = p.personId;
    (byName[nk] = byName[nk] || []).push(p.personId);
  });
  var out = {}, lastScan = '';
  for (var i = 1; i < logs.length; i++) {
    var date = attendanceDateKey_(logs[i][2]);
    if (date.slice(0, 7) !== period) continue;
    if (date > lastScan) lastScan = date;
    var nk = String(logs[i][1] || '').trim().toLowerCase();
    var team = String(logs[i][10] || '').trim().toLowerCase();
    var pid = byNameTeam[nk + '|' + team] || (byName[nk] && byName[nk].length === 1 ? byName[nk][0] : '');
    if (!pid) continue;
    (out[pid] = out[pid] || {})[date] = { hours: parseFloat(logs[i][5]) || 0 };
  }
  return { byPerson: out, lastScanDate: lastScan };
}

/* ------------------------------- Core service -------------------------------- */

function aceHubValidPeriod_(period) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(period || '')); }
function aceHubValidUnit_(unit) { return ACE_HUB_UNITS.indexOf(String(unit || '').toUpperCase()) >= 0; }

// Builds the KPI of a scope. For TEAM and ORG the coverage is measured per person-day
// (planned days of each member that have a fact), so a missing VJ is visible.
function aceHubScopeKpi_(ss, scopeType, scopeId, period, unit, asOf, shared) {
  var settings = shared.settings;
  var cutoff = aceHubCutoff_(period, asOf);
  var people = shared.people;
  var facts = shared.facts.filter(function(f) { return f.unit === unit && f.date.slice(0, 7) === period; });
  var members;
  if (scopeType === 'PERSON') members = people.filter(function(p) { return p.personId === scopeId; });
  else if (scopeType === 'TEAM') members = people.filter(function(p) { return p.team.toLowerCase() === String(scopeId).toLowerCase(); });
  else members = people;
  var inScope;
  if (scopeType === 'PERSON') inScope = function(f) { return f.personId === scopeId; };
  else if (scopeType === 'TEAM') inScope = function(f) { return f.team.toLowerCase() === String(scopeId).toLowerCase(); };
  else inScope = function() { return true; };
  var scoped = facts.filter(inScope);
  var daily = {};
  scoped.forEach(function(f) { daily[f.date] = (daily[f.date] || 0) + f.value; });

  var calendar = aceHubCalendar_(ss, period, scopeType, scopeType === 'ORG' ? 'DEFAULT' : scopeId, shared.context);
  if (!calendar) return aceHubFail_('NOT_FOUND', 'ไม่พบบุคคลนี้ในทะเบียน');

  var coverage = null;
  if (scopeType !== 'PERSON') {
    var eligible = 0, observedPD = 0;
    var factKeys = {};
    scoped.forEach(function(f) { factKeys[f.personId + '|' + f.date] = true; });
    members.filter(function(p) { return !p.resigned; }).forEach(function(p) {
      var pc = aceHubCalendar_(ss, period, 'PERSON', p.personId, shared.context) || [];
      pc.forEach(function(d) { if (d.planned && d.date <= cutoff) { eligible++; if (factKeys[p.personId + '|' + d.date]) observedPD++; } });
    });
    coverage = { eligible: eligible, observed: observedPD };
  }
  var target = aceHubFindTarget_(shared.targets, scopeType, scopeType === 'ORG' ? 'ORG' : scopeId, period, unit);
  var kpi = aceHubComputeKpi_({ period: period, cutoff: cutoff, unit: unit, target: target ? target.targetValue : null,
    calendar: calendar, daily: daily, coverage: coverage, settings: settings });
  kpi.scopeType = scopeType; kpi.scopeId = scopeId;
  kpi.targetRef = target ? { targetId: target.targetId, version: target.version, source: target.source || '', note: target.source ? target.note : '' } : null;
  kpi.calendarBasis = scopeType === 'PERSON' ? 'วันทำงานของบุคคล (ตารางรายคน/ทีม) หักวันหยุดและวันลาที่อนุมัติ'
    : (scopeType === 'TEAM' ? 'วันทำงานของทีมตามกะเวลา หักวันหยุด' : 'วันทำงานมาตรฐาน (DEFAULT) หักวันหยุดทั้งบริษัท');
  kpi.coverageBasis = scopeType === 'PERSON' ? 'วันทำงานที่มียอด ÷ วันทำงานที่ผ่านมา' : 'คน-วันที่มียอด ÷ คน-วันทำงานที่ผ่านมา';
  kpi.series = calendar.map(function(d) { return { date: d.date, planned: d.planned, weight: d.weight, status: d.status, actual: Object.prototype.hasOwnProperty.call(daily, d.date) ? daily[d.date] : null }; });
  kpi.lastFactDate = scoped.reduce(function(a, f) { return f.date > a ? f.date : a; }, '');
  return kpi;
}

// period: only this month and the one before are read; storedOnly: leave the live sheet out.
function aceHubShared_(ss, period, storedOnly) {
  var people = aceHubPeople_(ss);
  var context = leaveContext_(ss);
  context.people = people;
  context.approvedLeaves = readLeaves_(ss).filter(function(l) { return l.status === 'Approved'; });
  return { settings: aceHubSettings_(), people: people, facts: storedOnly ? aceHubStoredFacts_() : aceHubActiveFacts_(period ? [period, aceHubPrevPeriod_(period)] : null),
    targets: storedOnly || !period ? aceHubActiveTargets_() : aceHubTargetsWithSheet_(period, people).targets, context: context };
}

function aceHubNormalizeScope_(scope) {
  var sc = scope || {};
  var type = String(sc.type || 'ORG').toUpperCase();
  if (['ORG', 'TEAM', 'PERSON'].indexOf(type) < 0) type = 'ORG';
  var id = type === 'ORG' ? 'ORG' : String(sc.id || '').trim().slice(0, 120);
  return { type: type, id: id };
}

/* ================================ PUBLIC RPCs ================================ */

// Page bootstrap: whether the module is on for this account, permissions, units, teams, people.
function aceGetBootstrap(clientUser) {
  return aceHubRun_(clientUser, null, function(session) {
    var enabled = aceHubFlagOnFor_(session);
    var perms = aceHubPermissionsFor_(session);
    if (!enabled) return { enabled: false, permissions: perms };
    var ss = getDatabase();
    var people = aceHubPeople_(ss).filter(function(p) { return !p.resigned; });
    var teams = {};
    people.forEach(function(p) { if (p.team) teams[p.team] = true; });
    return {
      enabled: true, permissions: perms, hubVersion: ACE_HUB_VERSION, calcVersion: ACE_HUB_CALC_VERSION,
      units: ACE_HUB_UNITS.map(function(u) { return { code: u, label: ACE_HUB_UNIT_LABELS[u] }; }),
      teams: Object.keys(teams).sort(),
      people: people.map(function(p) { return { personId: p.personId, stgeName: p.stgeName, team: p.team, role: p.role, hasEmployeeId: !!p.employeeId }; })
        .sort(function(a, b) { return a.stgeName.localeCompare(b.stgeName); }),
      settings: aceHubSettings_(), today: todayKey_(), sourceConfigured: !!SOURCE_SPREADSHEET_ID
    };
  }, { ignoreFlag: true });
}

// Smart KPI of one scope + the team risk matrix of the month (Executive dashboard).
function aceGetDashboard(clientUser, scope, period, unit, asOf) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    if (!aceHubValidPeriod_(period)) return aceHubFail_('BAD_INPUT', 'เลือกเดือนในรูปแบบ YYYY-MM');
    if (!aceHubValidUnit_(unit)) return aceHubFail_('BAD_INPUT', 'เลือกหน่วยของยอด');
    var sc = aceHubNormalizeScope_(scope);
    var u = String(unit).toUpperCase();
    return cachedResult_('aceDashboard', [sc, period, u, String(asOf || ''), todayKey_()], function() {
      var ss = getDatabase();
      var shared = aceHubShared_(ss, period);
      var kpi = aceHubScopeKpi_(ss, sc.type, sc.id, period, u, asOf, shared);
      if (kpi && kpi.__aceError) throw new Error(kpi.message);
      var teams = {};
      shared.people.forEach(function(p) { if (!p.resigned && p.team) teams[p.team] = true; });
      var matrix = Object.keys(teams).sort().map(function(t) {
        var k = aceHubScopeKpi_(ss, 'TEAM', t, period, u, asOf, shared);
        return { team: t, actual: k.actual, target: k.target, achievementPct: k.achievementPct, expectedToDate: k.expectedToDate, gap: k.gap,
          forecast: k.forecast, forecastAchievementPct: k.forecastAchievementPct, dailyRequired: k.dailyRequired, requiredState: k.requiredState,
          coverage: k.coverage, dataState: k.dataState, risk: k.risk, reasons: k.reasons };
      });
      var lastImport = aceHubReadObjects_(ACE_HUB_SHEETS.IMPORT_JOBS).filter(function(j) { return String(j.Status) === 'COMMITTED'; })
        .map(function(j) { return String(j.CreatedAt || ''); }).sort().pop() || '';
      return { kpi: kpi, teamMatrix: matrix, live: u === 'DIAMONDS' ? aceHubLiveHours_(period, kpi.cutoff, shared.facts) : null, freshness: { lastImportAt: lastImport, lastFactDate: kpi.lastFactDate, cutoff: kpi.cutoff, sheetReadAt: ACE_HUB_SHEET_LINK.readAt, sheetError: ACE_HUB_SHEET_LINK.error },
        source: (ACE_HUB_SHEET_LINK.ok && u === 'DIAMONDS' ? 'ชีตรายเดือน ACE Content (อ่านอัตโนมัติ)' : 'ACE_KPI_DAILY (นำเข้าแล้ว)') + ' + วันทำงาน/วันลา/วันหยุดจากระบบเดิม' };
    });
  });
}

function aceGetSmartKpi(clientUser, scope, period, unit, asOf) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    if (!aceHubValidPeriod_(period) || !aceHubValidUnit_(unit)) return aceHubFail_('BAD_INPUT', 'ข้อมูลเดือนหรือหน่วยไม่ถูกต้อง');
    var sc = aceHubNormalizeScope_(scope);
    var ss = getDatabase();
    var k = aceHubScopeKpi_(ss, sc.type, sc.id, period, String(unit).toUpperCase(), asOf, aceHubShared_(ss, period));
    return k;
  });
}

function aceGetForecast(clientUser, scope, period, unit, asOf) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    if (!aceHubValidPeriod_(period) || !aceHubValidUnit_(unit)) return aceHubFail_('BAD_INPUT', 'ข้อมูลเดือนหรือหน่วยไม่ถูกต้อง');
    var sc = aceHubNormalizeScope_(scope);
    var ss = getDatabase();
    var k = aceHubScopeKpi_(ss, sc.type, sc.id, period, String(unit).toUpperCase(), asOf, aceHubShared_(ss, period));
    if (k.__aceError) return k;
    return { forecasts: k.forecasts, method: k.forecastMethod, forecast: k.forecast, scenarios: k.scenarios, dataState: k.dataState,
      assumptions: { cutoff: k.cutoff, remainingWorkingDays: k.remainingDays, remainingWeight: k.remainingWeight, observedDays: k.observedDays,
        coverage: k.coverage, movingWindow: aceHubSettings_().movingWindow, weightedWindow: aceHubSettings_().weightedWindow }, reasons: k.reasons };
  });
}

function aceGetRiskAlerts(clientUser, period, unit, asOf) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    if (!aceHubValidPeriod_(period) || !aceHubValidUnit_(unit)) return aceHubFail_('BAD_INPUT', 'ข้อมูลเดือนหรือหน่วยไม่ถูกต้อง');
    var u = String(unit).toUpperCase();
    var ss = getDatabase();
    var shared = aceHubShared_(ss, period);
    var teams = {};
    shared.people.forEach(function(p) { if (!p.resigned && p.team) teams[p.team] = true; });
    var performance = [], dataQuality = [];
    Object.keys(teams).sort().forEach(function(t) {
      var k = aceHubScopeKpi_(ss, 'TEAM', t, period, u, asOf, shared);
      if (k.dataState !== 'OK' || k.target === null) {
        dataQuality.push({ team: t, state: k.dataState, reasons: k.reasons, coverage: k.coverage });
        if (k.risk === 'INSUFFICIENT_DATA') return;
      }
      if (['WARNING', 'HIGH_RISK', 'CRITICAL'].indexOf(k.risk) >= 0) {
        var why = [];
        if (k.gap !== null && k.gap < 0) why.push('ยอดต่ำกว่าที่ควรได้ ณ วันนี้ ' + Math.round(-k.gap).toLocaleString());
        if (k.requiredVsAverage !== null && k.requiredVsAverage > 1) why.push('ต้องทำต่อวัน ' + Math.round(k.dailyRequired).toLocaleString() + ' สูงกว่าค่าเฉลี่ย ' + (k.requiredVsAverage).toFixed(2) + ' เท่า');
        if (k.movingAvg !== null && k.avgDaily !== null && k.movingAvg < k.avgDaily) why.push('ค่าเฉลี่ย ' + aceHubSettings_().movingWindow + ' วันล่าสุดต่ำกว่าค่าเฉลี่ยทั้งเดือน');
        if (k.remainingDays <= 5) why.push('เหลือวันทำงาน ' + k.remainingDays + ' วัน');
        if (k.dataState === 'PROVISIONAL') why.push('ผลยังเป็นการประเมินเบื้องต้น เพราะข้อมูลไม่ครบ');
        performance.push({ team: t, risk: k.risk, forecastAchievementPct: k.forecastAchievementPct, gap: k.gap, dailyRequired: k.dailyRequired, reasons: why,
          recommendation: k.dailyRequired !== null ? 'ตั้งเป้ารายวันของทีมที่ ' + Math.ceil(k.dailyRequired).toLocaleString() + ' ' + ACE_HUB_UNIT_LABELS[u] + ' และทบทวนตารางคิว' : 'ทบทวนเป้าหมายและข้อมูลที่ขาด' });
      }
    });
    return { performance: performance, dataQuality: dataQuality, note: 'แยกการแจ้งเตือนผลงานออกจากปัญหาข้อมูล เพื่อไม่ตัดสินทีมจากข้อมูลที่ยังขาด' };
  });
}

function aceGetProductivity(clientUser, period, unit, team, asOf) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    if (!aceHubValidPeriod_(period) || !aceHubValidUnit_(unit)) return aceHubFail_('BAD_INPUT', 'ข้อมูลเดือนหรือหน่วยไม่ถูกต้อง');
    var u = String(unit).toUpperCase();
    var teamFilter = String(team || 'ALL');
    return cachedResult_('aceProductivity', [period, u, teamFilter, String(asOf || ''), todayKey_()], function() {
      var ss = getDatabase();
      var shared = aceHubShared_(ss, period);
      var cutoff = aceHubCutoff_(period, asOf);
      var people = shared.people.filter(function(p) { return teamFilter === 'ALL' || p.team.toLowerCase() === teamFilter.toLowerCase(); });
      var worked = aceHubWorkedDates_(ss, period, shared.people);
      var prevPeriod = aceHubPrevPeriod_(period);
      var dayOfMonth = Number(cutoff.slice(8, 10));
      var prevCut = prevPeriod + '-' + String(Math.min(dayOfMonth, Number(monthLastDay_(prevPeriod).slice(8, 10)))).padStart(2, '0');
      var factsBy = {}, prevBy = {};
      shared.facts.forEach(function(f) {
        if (f.unit !== u) return;
        if (f.date.slice(0, 7) === period && f.date <= cutoff) (factsBy[f.personId] = factsBy[f.personId] || []).push(f);
        if (f.date.slice(0, 7) === prevPeriod && f.date <= prevCut) prevBy[f.personId] = (prevBy[f.personId] || 0) + f.value;
      });
      var rows = people.filter(function(p) { return !p.resigned || factsBy[p.personId]; }).map(function(p) {
        var fs = factsBy[p.personId] || [];
        var wd = Object.keys(worked.byPerson[p.personId] || {}).filter(function(d) { return d <= cutoff; });
        var factDates = {};
        fs.forEach(function(f) { factDates[f.date] = true; });
        var target = aceHubFindTarget_(shared.targets, 'PERSON', p.personId, period, u);
        return { personId: p.personId, stgeName: p.stgeName, team: p.team, role: p.role,
          actual: fs.reduce(function(a, f) { return a + f.value; }, 0), workedDays: wd.length,
          workedDaysWithData: wd.filter(function(d) { return factDates[d]; }).length,
          salesOnNonWorkedDays: Object.keys(factDates).filter(function(d) { return wd.indexOf(d) < 0; }).length,
          sessions: fs.reduce(function(a, f) { return a + (f.sessions || 0); }, 0), liveMinutes: fs.reduce(function(a, f) { return a + (f.liveMinutes || 0); }, 0),
          prevActualSameDays: Object.prototype.hasOwnProperty.call(prevBy, p.personId) ? prevBy[p.personId] : null,
          target: target ? target.targetValue : null };
      });
      return { cutoff: cutoff, lastScanDate: worked.lastScanDate, compareTo: { period: prevPeriod, through: prevCut },
        rows: aceHubProductivity_(rows, shared.settings), settings: { minRankDays: shared.settings.minRankDays, coverageThreshold: shared.settings.coverageThreshold, tieRule: shared.settings.tieRule },
        notes: ['วันทำงานจริง = วันที่มีสแกนนิ้วใน Attendance_Logs', 'ต่อ Session / ต่อชั่วโมง LIVE แสดงเมื่อไฟล์นำเข้ามีคอลัมน์จำนวน Session หรือนาที LIVE'] };
    });
  });
}

function aceGetContribution(clientUser, period, unit, asOf) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    if (!aceHubValidPeriod_(period) || !aceHubValidUnit_(unit)) return aceHubFail_('BAD_INPUT', 'ข้อมูลเดือนหรือหน่วยไม่ถูกต้อง');
    var u = String(unit).toUpperCase();
    var cutoff = aceHubCutoff_(period, asOf);
    var facts = aceHubActiveFacts_([period]).filter(function(f) { return f.unit === u && f.date.slice(0, 7) === period && f.date <= cutoff; });
    var prevPeriod = aceHubPrevPeriod_(period);
    var prevCut = prevPeriod + '-' + String(Math.min(Number(cutoff.slice(8, 10)) || 1, Number(monthLastDay_(prevPeriod).slice(8, 10)))).padStart(2, '0');
    var prev = aceHubActiveFacts_([prevPeriod]).filter(function(f) { return f.unit === u && f.date.slice(0, 7) === prevPeriod && f.date <= prevCut; });
    var c = aceHubContribution_(facts);
    var pc = aceHubContribution_(prev);
    var prevTeams = {};
    pc.teams.forEach(function(t) { prevTeams[t.team] = t.sharePct; });
    c.teams.forEach(function(t) { t.prevSharePct = Object.prototype.hasOwnProperty.call(prevTeams, t.team) ? prevTeams[t.team] : null; });
    c.cutoff = cutoff;
    c.compareTo = { period: prevPeriod, through: prevCut, orgActual: pc.orgActual };
    return c;
  });
}

function aceGetHistoricalTrend(clientUser, scope, unit, months) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    if (!aceHubValidUnit_(unit)) return aceHubFail_('BAD_INPUT', 'เลือกหน่วยของยอด');
    var sc = aceHubNormalizeScope_(scope);
    var u = String(unit).toUpperCase();
    var n = Math.max(2, Math.min(Number(months) || 6, 24));
    var facts = aceHubActiveFacts_().filter(function(f) {
      if (f.unit !== u) return false;
      if (sc.type === 'PERSON') return f.personId === sc.id;
      if (sc.type === 'TEAM') return f.team.toLowerCase() === sc.id.toLowerCase();
      return true;
    });
    var today = todayKey_();
    var cutoff = addDaysToKey_(today, -1);
    var period = today.slice(0, 7);
    var list = [];
    for (var i = 0; i < n; i++) { list.unshift(period); period = aceHubPrevPeriod_(period); }
    var dayCut = Number(cutoff.slice(8, 10));
    var monthly = list.map(function(p) {
      var total = 0, sameDays = 0, days = {};
      facts.forEach(function(f) {
        if (f.date.slice(0, 7) !== p) return;
        total += f.value;
        days[f.date] = true;
        if (Number(f.date.slice(8, 10)) <= dayCut) sameDays += f.value;
      });
      return { period: p, actual: total, actualSameElapsedDays: sameDays, daysWithData: Object.keys(days).length, complete: p < today.slice(0, 7) };
    });
    monthly.forEach(function(m, i) {
      if (i === 0) { m.mom = { pct: null, state: 'NA' }; return; }
      var prev = monthly[i - 1];
      m.mom = m.complete ? aceHubGrowth_(m.actual, prev.actual) : aceHubGrowth_(m.actualSameElapsedDays, prev.actualSameElapsedDays);
      m.momBasis = m.complete ? 'ทั้งเดือน' : 'เทียบ ' + dayCut + ' วันแรกของเดือน';
    });
    var dailyMap = {};
    facts.forEach(function(f) { if (f.date >= addDaysToKey_(cutoff, -59) && f.date <= cutoff) dailyMap[f.date] = (dailyMap[f.date] || 0) + f.value; });
    var daily = [];
    for (var d = addDaysToKey_(cutoff, -59); d <= cutoff; d = addDaysToKey_(d, 1)) daily.push({ date: d, actual: Object.prototype.hasOwnProperty.call(dailyMap, d) ? dailyMap[d] : null });
    daily.forEach(function(row, idx) {
      var win7 = daily.slice(Math.max(0, idx - 6), idx + 1).filter(function(x) { return x.actual !== null; });
      row.rolling7 = win7.length ? win7.reduce(function(a, x) { return a + x.actual; }, 0) / win7.length : null;
    });
    return { scope: sc, unit: u, monthly: monthly, daily: daily, note: 'วันที่ไม่มีข้อมูลแสดงเป็นช่องว่าง ไม่ใช่ 0; ค่าเฉลี่ย 7 วันใช้เฉพาะวันที่มีข้อมูล' };
  });
}

// Data quality (21.5): planned working days of each person without a value, true zeros,
// values on days without a scan, values on approved leave, and import issues.
function aceGetDataQuality(clientUser, period, unit, team, asOf) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    if (!aceHubValidPeriod_(period) || !aceHubValidUnit_(unit)) return aceHubFail_('BAD_INPUT', 'ข้อมูลเดือนหรือหน่วยไม่ถูกต้อง');
    var u = String(unit).toUpperCase();
    var teamFilter = String(team || 'ALL');
    var ss = getDatabase();
    var shared = aceHubShared_(ss, period);
    var cutoff = aceHubCutoff_(period, asOf);
    var worked = aceHubWorkedDates_(ss, period, shared.people);
    var byKey = {};
    shared.facts.forEach(function(f) { if (f.unit === u && f.date.slice(0, 7) === period) byKey[f.personId + '|' + f.date] = f; });
    var missing = [], trueZero = [], salesNoScan = [], salesOnLeave = [];
    shared.people.filter(function(p) { return !p.resigned && (teamFilter === 'ALL' || p.team.toLowerCase() === teamFilter.toLowerCase()); }).forEach(function(p) {
      var cal = aceHubCalendar_(ss, period, 'PERSON', p.personId, shared.context) || [];
      var scans = worked.byPerson[p.personId] || {};
      cal.forEach(function(d) {
        if (d.date > cutoff) return;
        var f = byKey[p.personId + '|' + d.date];
        var workStatus = scans[d.date] ? 'WORKED' : (d.status === 'LEAVE' ? 'LEAVE' : (d.planned ? (worked.lastScanDate && d.date <= worked.lastScanDate ? 'ABSENT' : 'ATTENDANCE_UNKNOWN') : 'DAY_OFF'));
        var base = { personId: p.personId, stgeName: p.stgeName, team: p.team, date: d.date, workStatus: workStatus };
        if (f && f.dataStatus === 'TRUE_ZERO') trueZero.push(base);
        if (f && f.value > 0 && !scans[d.date] && worked.lastScanDate && d.date <= worked.lastScanDate) salesNoScan.push(Object.assign({ value: f.value }, base));
        if (f && d.status === 'LEAVE') salesOnLeave.push(Object.assign({ value: f.value }, base));
        if (!f && (d.planned || scans[d.date])) missing.push(Object.assign({ metricStatus: 'NOT_RECORDED' }, base));
      });
    });
    var issues = aceHubReadObjects_(ACE_HUB_SHEETS.DATA_QUALITY).filter(function(i) { return String(i.Status) === 'OPEN'; }).slice(-300).reverse().map(function(i) {
      return { issueId: String(i.IssueID), at: String(i.At), source: String(i.Source), jobId: String(i.ImportJobID), rowRef: String(i.RowRef), reason: String(i.Reason), severity: String(i.Severity) };
    });
    var cap = function(list) { return { count: list.length, rows: list.slice(0, 500) }; };
    return { cutoff: cutoff, lastScanDate: worked.lastScanDate, missing: cap(missing), trueZero: cap(trueZero), salesNoScan: cap(salesNoScan), salesOnLeave: cap(salesOnLeave), importIssues: issues };
  });
}

/* --------------------------------- Import ---------------------------------- */

// Spreadsheet id of the KPI file: the saved Script Property, else the default file.
function aceHubKpiSourceId_() {
  var saved = '';
  try { saved = String(PropertiesService.getScriptProperties().getProperty(ACE_HUB_KPI_SOURCE_KEY) || '').trim(); } catch (e) {}
  return saved || ACE_HUB_KPI_SOURCE_DEFAULT;
}

// Accepts a Google Sheets link or a bare id and returns the id ('' when it is neither).
function aceHubParseSpreadsheetId_(text) {
  var t = String(text || '').trim();
  var m = t.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : '';
}

// Opens an import book: KPI = the KPI file, SOURCE = the roster source file, DATABASE = this portal.
function aceHubOpenBook_(book) {
  var b = String(book || '');
  if (b === 'KPI') return SpreadsheetApp.openById(aceHubKpiSourceId_());
  if (b === 'SOURCE') return SOURCE_SPREADSHEET_ID ? SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID) : null;
  if (b === 'DATABASE') return getDatabase();
  return null;
}

function aceHubSavedMappings_() {
  return aceHubReadJsonProp_(ACE_HUB_MAPPINGS_KEY, {});
}

function aceHubRememberMapping_(book, sheetName, mapping, mode) {
  try {
    var all = aceHubSavedMappings_();
    var key = String(book) + '|' + String(sheetName);
    delete all[key];
    all[key] = { mapping: mapping || {}, mode: mode === 'skip' ? 'skip' : 'replace', savedAt: nowText_() };
    var keys = Object.keys(all);
    while (keys.length > 30) { delete all[keys.shift()]; }
    var text = JSON.stringify(all);
    while (text.length > 8500 && Object.keys(all).length > 1) { delete all[Object.keys(all)[0]]; text = JSON.stringify(all); }
    PropertiesService.getScriptProperties().setProperty(ACE_HUB_MAPPINGS_KEY, text);
  } catch (e) {}
}

// Lists sheets that can be read (read-only) as an import source: the KPI file (Revenue_Daily_Log,
// monthly sheets…), the roster source spreadsheet (SOURCE_SPREADSHEET_ID) and the portal database.
// Also returns the column mapping remembered for each sheet.
function aceListImportSources(clientUser) {
  return aceHubRun_(clientUser, 'kpi.import', function() {
    var out = [];
    var seen = {};
    var add = function(ss, label) {
      if (seen[ss.getId()]) return;
      seen[ss.getId()] = true;
      ss.getSheets().forEach(function(sh) {
        var name = sh.getName();
        if (/^ACE_/.test(name)) return;
        out.push({ book: label, sheet: name, rows: sh.getLastRow(), cols: sh.getLastColumn() });
      });
    };
    var kpiId = aceHubKpiSourceId_();
    var kpi = { id: kpiId, name: '', url: 'https://docs.google.com/spreadsheets/d/' + kpiId + '/edit', error: '', isDefault: kpiId === ACE_HUB_KPI_SOURCE_DEFAULT };
    try { var kss = SpreadsheetApp.openById(kpiId); kpi.name = kss.getName(); add(kss, 'KPI'); }
    catch (e) { kpi.error = 'เปิดไฟล์ KPI ไม่ได้ (บัญชีเจ้าของสคริปต์ต้องมีสิทธิ์ดูไฟล์นี้): ' + String(e && e.message || e).slice(0, 160); }
    if (SOURCE_SPREADSHEET_ID) { try { add(SpreadsheetApp.openById(SOURCE_SPREADSHEET_ID), 'SOURCE'); } catch (e) {} }
    add(getDatabase(), 'DATABASE');
    return { sheets: out, kpiSource: kpi, savedMappings: aceHubSavedMappings_() };
  });
}

// Super Admin: point the import at another KPI spreadsheet (link or id). The file is only read.
function aceSetKpiSource(clientUser, linkOrId) {
  return aceHubRun_(clientUser, 'kpi.settings', function(session, cid) {
    var raw = String(linkOrId || '').trim();
    var id = raw ? aceHubParseSpreadsheetId_(raw) : ACE_HUB_KPI_SOURCE_DEFAULT;
    if (!id) return aceHubFail_('BAD_INPUT', 'ลิงก์ไม่ใช่ไฟล์ Google Sheets');
    var name;
    try { name = SpreadsheetApp.openById(id).getName(); }
    catch (e) { return aceHubFail_('NOT_FOUND', 'เปิดไฟล์นี้ไม่ได้ ตรวจว่าบัญชีเจ้าของสคริปต์มีสิทธิ์ดูไฟล์'); }
    var before = aceHubKpiSourceId_();
    PropertiesService.getScriptProperties().setProperty(ACE_HUB_KPI_SOURCE_KEY, id);
    aceHubAudit_(session, 'KPI_SOURCE_SET', 'Settings', ACE_HUB_KPI_SOURCE_KEY, { before: before, after: id }, cid);
    return { id: id, name: name };
  });
}

// First rows of a source sheet so the admin can map its columns (headers are never guessed).
function aceReadSourceHead(clientUser, book, sheetName, rows) {
  return aceHubRun_(clientUser, 'kpi.import', function() {
    var sh = aceHubSourceSheet_(book, sheetName);
    if (!sh) return aceHubFail_('NOT_FOUND', 'ไม่พบชีต ' + sheetName);
    var n = Math.max(1, Math.min(Number(rows) || 8, 30));
    var lastCol = Math.min(sh.getLastColumn(), 80);
    if (sh.getLastRow() < 1 || lastCol < 1) return { rows: [] };
    var values = sh.getRange(1, 1, Math.min(n, sh.getLastRow()), lastCol).getDisplayValues();
    return { rows: values, totalRows: sh.getLastRow(), totalCols: sh.getLastColumn() };
  });
}

function aceHubSourceSheet_(book, sheetName) {
  var name = String(sheetName || '').slice(0, 120);
  if (!name || /^ACE_/.test(name)) return null;
  var ss = aceHubOpenBook_(book);
  return ss ? ss.getSheetByName(name) : null;
}

function aceHubValidateMapping_(mapping) {
  var m = mapping || {};
  var layout = String(m.layout || 'LONG').toUpperCase();
  var cols = m.columns || {};
  var has = function(k) { return cols[k] !== '' && cols[k] !== null && cols[k] !== undefined && Number(cols[k]) >= 0; };
  if (!has('employeeId') && !has('stageName')) return 'เลือกคอลัมน์รหัสพนักงานหรือชื่อ (Stage Name)';
  if (layout === 'WIDE') {
    if (!has('firstDay')) return 'เลือกคอลัมน์ของวันที่ 1';
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(m.period || ''))) return 'ระบุเดือนของตาราง (YYYY-MM)';
    if (!aceHubNormalizeUnit_(m.fixedUnit) || aceHubNormalizeUnit_(m.fixedUnit).indexOf('INVALID') === 0) return 'เลือกหน่วยของยอดในตาราง';
  } else {
    if (!has('date')) return 'เลือกคอลัมน์วันที่';
    if (!has('value')) return 'เลือกคอลัมน์ยอด';
    if (!has('unit') && (!aceHubNormalizeUnit_(m.fixedUnit) || aceHubNormalizeUnit_(m.fixedUnit).indexOf('INVALID') === 0)) return 'เลือกคอลัมน์หน่วย หรือกำหนดหน่วยเดียวทั้งไฟล์';
  }
  return '';
}

function aceHubHash_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return bytes.map(function(b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function aceHubExistingKeyMap_() {
  var map = {};
  aceHubStoredFacts_().forEach(function(f) { map[f.importKey] = { factId: f.factId, value: f.value }; });
  return map;
}

function aceHubBuildPlan_(request) {
  var req = request || {};
  var sourceType = String(req.sourceType || 'FILE').toUpperCase();
  var rows, sourceRef;
  if (sourceType === 'SHEET') {
    var sh = aceHubSourceSheet_(req.book, req.sheetName);
    if (!sh) return aceHubFail_('NOT_FOUND', 'ไม่พบชีตต้นทาง');
    if (sh.getLastRow() > 20000) return aceHubFail_('TOO_LARGE', 'ชีตมีมากกว่า 20,000 แถว กรุณาแบ่งนำเข้า');
    rows = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), Math.max(1, Math.min(sh.getLastColumn(), 80))).getValues();
    sourceRef = String(req.book) + ':' + sh.getName();
  } else {
    rows = Array.isArray(req.rows) ? req.rows : [];
    if (!rows.length) return aceHubFail_('BAD_INPUT', 'ไฟล์ไม่มีข้อมูล');
    if (rows.length > 20000) return aceHubFail_('TOO_LARGE', 'ไฟล์มีมากกว่า 20,000 แถว กรุณาแบ่งไฟล์');
    rows = rows.map(function(r) { return Array.isArray(r) ? r.slice(0, 80) : []; });
    sourceRef = 'FILE:' + String(req.fileName || 'upload').slice(0, 120);
  }
  var mappingError = aceHubValidateMapping_(req.mapping);
  if (mappingError) return aceHubFail_('BAD_MAPPING', mappingError);
  var ss = getDatabase();
  var people = aceHubPeople_(ss);
  var norm = aceHubNormalizeRows_(rows, req.mapping, people);
  var mode = String(req.mode || 'replace') === 'skip' ? 'skip' : 'replace';
  var plan = aceHubPlanImport_(norm.records, aceHubExistingKeyMap_(), mode, function(r) { return aceHubHash_(aceHubImportKeySource_(r)).slice(0, 32); });
  var fileHash = aceHubHash_(JSON.stringify(rows) + '|' + JSON.stringify(req.mapping || {}));
  var totals = {};
  plan.add.concat(plan.replace).forEach(function(r) { totals[r.unit] = (totals[r.unit] || 0) + r.value; });
  var noId = people.filter(function(p) { return !p.employeeId; }).length;
  return { sourceType: sourceType, sourceRef: sourceRef, fileHash: fileHash, mode: mode, mapping: req.mapping, rowsRead: rows.length - (Number(req.mapping && req.mapping.headerRow) || 1),
    plan: plan, issues: norm.issues, totals: totals, peopleWithoutEmployeeId: noId };
}

function acePreviewImport(clientUser, request) {
  return aceHubRun_(clientUser, 'kpi.import', function(session) {
    var built = aceHubBuildPlan_(request);
    if (built.__aceError) return built;
    var previewId = 'PV' + Utilities.getUuid().replace(/-/g, '').slice(0, 16).toUpperCase();
    var stored = { request: request && String(request.sourceType).toUpperCase() === 'SHEET' ? { sourceType: 'SHEET', book: request.book, sheetName: request.sheetName, mapping: request.mapping, mode: built.mode }
      : { sourceType: 'FILE', fileName: request.fileName, rows: request.rows, mapping: request.mapping, mode: built.mode }, by: session.username, fileHash: built.fileHash };
    if (!cachePutLarge_('ACE_PREVIEW_' + previewId, stored, 1800)) return aceHubFail_('TOO_LARGE', 'ไฟล์ใหญ่เกินกว่าจะเก็บตัวอย่างไว้ กรุณาแบ่งไฟล์');
    var dupJob = aceHubReadObjects_(ACE_HUB_SHEETS.IMPORT_JOBS).filter(function(j) { return String(j.FileHash) === built.fileHash && String(j.Status) === 'COMMITTED'; })[0];
    var sample = function(list) { return list.slice(0, 200).map(function(r) { return { rowRef: r.rowRef, date: r.date, stgeName: r.stgeName, team: r.team, unit: r.unit, value: r.value, oldValue: r.oldValue, dataStatus: r.dataStatus }; }); };
    return { previewId: previewId, sourceRef: built.sourceRef, rowsRead: built.rowsRead, mode: built.mode,
      counts: { add: built.plan.add.length, replace: built.plan.replace.length, duplicate: built.plan.duplicate.length, skippedChanged: built.plan.skippedChanged.length,
        inFileDuplicates: built.plan.inFileDuplicates.length, errors: built.issues.filter(function(i) { return i.severity === 'ERROR'; }).length,
        info: built.issues.filter(function(i) { return i.severity !== 'ERROR'; }).length },
      totals: built.totals, add: sample(built.plan.add), replace: sample(built.plan.replace), issues: built.issues.slice(0, 300),
      inFileDuplicates: built.plan.inFileDuplicates.slice(0, 100), alreadyImportedJob: dupJob ? String(dupJob.JobID) : '',
      peopleWithoutEmployeeId: built.peopleWithoutEmployeeId };
  });
}

// Commits a preview. Idempotent: the same idempotency key, or the same file + mapping that was
// already committed, returns the earlier job and writes nothing (QA02). Runs under a script lock
// and recomputes duplicates at commit time, so two admins importing at once cannot double count.
function aceCommitImport(clientUser, previewId, idempotencyKey) {
  return aceHubRun_(clientUser, 'kpi.import', function(session, cid) {
    var key = String(idempotencyKey || '').slice(0, 80);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) return aceHubFail_('BAD_INPUT', 'ไม่มีรหัสป้องกันการบันทึกซ้ำ');
    var stored = cacheGetLarge_('ACE_PREVIEW_' + String(previewId || '').replace(/[^A-Z0-9]/g, ''));
    if (!stored) return aceHubFail_('PREVIEW_EXPIRED', 'ตัวอย่างหมดอายุแล้ว กรุณากดตรวจสอบไฟล์อีกครั้ง');
    if (stored.by !== session.username) return aceHubFail_('FORBIDDEN', 'ตัวอย่างนี้สร้างโดยบัญชีอื่น');
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) return aceHubFail_('BUSY', 'มีการบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่อีกครั้ง');
    try {
      var jobs = aceHubReadObjects_(ACE_HUB_SHEETS.IMPORT_JOBS);
      var sameKey = jobs.filter(function(j) { return String(j.IdempotencyKey) === key; })[0];
      if (sameKey) return { jobId: String(sameKey.JobID), status: String(sameKey.Status), idempotent: true, counts: { add: Number(sameKey.RowsNew) || 0, replace: Number(sameKey.RowsReplaced) || 0, duplicate: Number(sameKey.RowsDuplicate) || 0 } };
      var built = aceHubBuildPlan_(stored.request);
      if (built.__aceError) return built;
      var sameFile = jobs.filter(function(j) { return String(j.FileHash) === built.fileHash && String(j.Status) === 'COMMITTED'; })[0];
      if (sameFile && !built.plan.add.length && !built.plan.replace.length) {
        return { jobId: String(sameFile.JobID), status: 'COMMITTED', idempotent: true, counts: { add: 0, replace: 0, duplicate: built.plan.duplicate.length } };
      }
      var jobId = 'IJ' + Utilities.formatDate(new Date(), ACE_HUB_TZ, 'yyMMddHHmmss') + Utilities.getUuid().replace(/-/g, '').slice(0, 4).toUpperCase();
      var now = nowText_();
      var newRows = built.plan.add.concat(built.plan.replace).map(function(r) {
        return { FactID: 'F' + Utilities.getUuid().replace(/-/g, '').slice(0, 15).toUpperCase(), ImportKey: r.importKey, BusinessDate: r.date, PersonID: r.personId,
          StageName: r.stgeName, Team: r.team, Channel: r.channel, Unit: r.unit, Value: r.value, DataStatus: r.dataStatus, Sessions: r.sessions, LiveMinutes: r.liveMinutes,
          Source: built.sourceRef, ImportJobID: jobId, RowStatus: 'ACTIVE', SupersededBy: '', CreatedAt: now, CreatedBy: session.username, _replaces: r.replacesFactId || '' };
      });
      // Mark the replaced facts as SUPERSEDED (the raw value stays in the sheet).
      if (built.plan.replace.length) {
        var sheet = aceHubSheet_(ACE_HUB_SHEETS.KPI_DAILY);
        var data = sheet.getDataRange().getValues();
        var h = data[0].map(String);
        var cId = h.indexOf('FactID'), cStatus = h.indexOf('RowStatus'), cBy = h.indexOf('SupersededBy');
        var rowOf = {};
        for (var i = 1; i < data.length; i++) rowOf[String(data[i][cId])] = i + 1;
        newRows.forEach(function(nr) {
          if (!nr._replaces || !rowOf[nr._replaces]) return;
          sheet.getRange(rowOf[nr._replaces], cStatus + 1).setValue('SUPERSEDED');
          sheet.getRange(rowOf[nr._replaces], cBy + 1).setValue(nr.FactID);
        });
      }
      aceHubAppendRows_(ACE_HUB_SHEETS.KPI_DAILY, newRows);
      var errorIssues = built.issues.filter(function(x) { return x.severity === 'ERROR'; });
      aceHubAppendRows_(ACE_HUB_SHEETS.DATA_QUALITY, errorIssues.slice(0, 2000).map(function(x) {
        return { IssueID: 'DQ' + Utilities.getUuid().replace(/-/g, '').slice(0, 14).toUpperCase(), At: now, Source: built.sourceRef, ImportJobID: jobId, RowRef: x.rowRef, Reason: x.reason, Severity: x.severity, Status: 'OPEN' };
      }));
      var counts = { add: built.plan.add.length, replace: built.plan.replace.length, duplicate: built.plan.duplicate.length, skipped: built.plan.skippedChanged.length, errors: errorIssues.length };
      aceHubAppendRows_(ACE_HUB_SHEETS.IMPORT_JOBS, [{ JobID: jobId, SourceType: built.sourceType, SourceRef: built.sourceRef, FileHash: built.fileHash,
        Mapping: JSON.stringify(built.mapping || {}).slice(0, 4000), Status: 'COMMITTED', RowsRead: built.rowsRead, RowsNew: counts.add, RowsReplaced: counts.replace,
        RowsDuplicate: counts.duplicate, RowsSkipped: counts.skipped, RowsError: counts.errors, IdempotencyKey: key, CreatedAt: now, CreatedBy: session.username, Note: '' }]);
      aceHubAudit_(session, 'KPI_IMPORT_COMMIT', 'ImportJob', jobId, { source: built.sourceRef, counts: counts, totals: built.totals }, cid);
      if (stored.request.sourceType === 'SHEET') aceHubRememberMapping_(stored.request.book, stored.request.sheetName, stored.request.mapping, built.mode);
      logSystemAction_('Admin', session.username, 'ACE_KPI_IMPORT', '', 'นำเข้ายอด KPI ' + built.sourceRef + ' ใหม่ ' + counts.add + ' แทนค่าเดิม ' + counts.replace + ' ซ้ำ ' + counts.duplicate);
      return { jobId: jobId, status: 'COMMITTED', idempotent: false, counts: counts, totals: built.totals };
    } finally {
      lock.releaseLock();
    }
  });
}

function aceListImportJobs(clientUser) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    return { jobs: aceHubReadObjects_(ACE_HUB_SHEETS.IMPORT_JOBS).slice(-100).reverse().map(function(j) {
      return { jobId: String(j.JobID), sourceType: String(j.SourceType), sourceRef: String(j.SourceRef), status: String(j.Status), rowsRead: Number(j.RowsRead) || 0,
        rowsNew: Number(j.RowsNew) || 0, rowsReplaced: Number(j.RowsReplaced) || 0, rowsDuplicate: Number(j.RowsDuplicate) || 0, rowsError: Number(j.RowsError) || 0,
        createdAt: String(j.CreatedAt), createdBy: String(j.CreatedBy) };
    }) };
  });
}

/* --------------------------------- Targets ---------------------------------- */

function aceListTargets(clientUser, period) {
  return aceHubRun_(clientUser, 'kpi.view', function() {
    var month = aceHubValidPeriod_(period);
    var read = month ? aceHubTargetsWithSheet_(period, aceHubPeople_(getDatabase())) : { targets: aceHubActiveTargets_(), sheet: null };
    var list = month ? read.targets.filter(function(t) { return t.period === period; }) : read.targets;
    var order = ['ORG', 'TEAM', 'PERSON'];
    return { sheet: read.sheet, targets: list.sort(function(a, b) { return order.indexOf(a.scopeType) - order.indexOf(b.scopeType) || a.scopeId.localeCompare(b.scopeId) || a.unit.localeCompare(b.unit); }) };
  });
}

// Saving a target for the same scope/period/unit creates a new version and retires the old one.
function aceSaveTarget(clientUser, input) {
  return aceHubRun_(clientUser, 'kpi.target', function(session, cid) {
    var t = input || {};
    var scopeType = String(t.scopeType || '').toUpperCase();
    if (['ORG', 'TEAM', 'PERSON'].indexOf(scopeType) < 0) return aceHubFail_('BAD_INPUT', 'เลือกขอบเขตเป้าหมาย');
    var scopeId = scopeType === 'ORG' ? 'ORG' : String(t.scopeId || '').trim().slice(0, 120);
    if (!scopeId) return aceHubFail_('BAD_INPUT', 'เลือกทีมหรือบุคคล');
    if (!aceHubValidPeriod_(t.period)) return aceHubFail_('BAD_INPUT', 'เลือกเดือน');
    var unit = String(t.unit || '').toUpperCase();
    if (!aceHubValidUnit_(unit)) return aceHubFail_('BAD_INPUT', 'เลือกหน่วย');
    var value = Number(t.targetValue);
    if (!isFinite(value) || value < 0 || value > 1e13) return aceHubFail_('BAD_INPUT', 'เป้าหมายต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป');
    var ss = getDatabase();
    if (scopeType === 'PERSON' && !aceHubPeople_(ss).some(function(p) { return p.personId === scopeId; })) return aceHubFail_('NOT_FOUND', 'ไม่พบบุคคลนี้ในทะเบียน');
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return aceHubFail_('BUSY', 'ระบบกำลังบันทึกข้อมูลอื่น กรุณาลองใหม่');
    try {
      var current = aceHubFindTarget_(aceHubActiveTargets_(), scopeType, scopeId, t.period, unit);
      var expected = t.expectedVersion === undefined || t.expectedVersion === null || t.expectedVersion === '' ? null : Number(t.expectedVersion);
      if (expected !== null && (current ? current.version : 0) !== expected) return aceHubFail_('STALE_VERSION', 'มีคนแก้เป้าหมายนี้ไปแล้ว กรุณาโหลดใหม่');
      if (current) aceHubSetTargetStatus_(current.targetId, 'RETIRED');
      var id = 'T' + Utilities.getUuid().replace(/-/g, '').slice(0, 13).toUpperCase();
      var version = current ? current.version + 1 : 1;
      aceHubAppendRows_(ACE_HUB_SHEETS.TARGETS, [{ TargetID: id, ScopeType: scopeType, ScopeID: scopeId, Period: t.period, Unit: unit, TargetValue: value,
        Version: version, RowStatus: 'ACTIVE', EffectiveFrom: t.period + '-01', CreatedAt: nowText_(), CreatedBy: session.username, Note: String(t.note || '').slice(0, 300) }]);
      aceHubAudit_(session, 'KPI_TARGET_SAVE', 'Target', id, { scopeType: scopeType, scopeId: scopeId, period: t.period, unit: unit, from: current ? current.targetValue : null, to: value, version: version }, cid);
      return { targetId: id, version: version };
    } finally { lock.releaseLock(); }
  });
}

function aceRetireTarget(clientUser, targetId) {
  return aceHubRun_(clientUser, 'kpi.target', function(session, cid) {
    var id = String(targetId || '').replace(/[^A-Z0-9]/g, '');
    if (!id) return aceHubFail_('BAD_INPUT', 'ไม่พบเป้าหมาย');
    if (!aceHubSetTargetStatus_(id, 'RETIRED')) return aceHubFail_('NOT_FOUND', 'ไม่พบเป้าหมาย');
    aceHubAudit_(session, 'KPI_TARGET_RETIRE', 'Target', id, {}, cid);
    return { targetId: id };
  });
}

function aceHubSetTargetStatus_(targetId, status) {
  var sheet = aceHubSheet_(ACE_HUB_SHEETS.TARGETS);
  var data = sheet.getDataRange().getValues();
  var h = data[0].map(String);
  var cId = h.indexOf('TargetID'), cStatus = h.indexOf('RowStatus');
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][cId]) === targetId) { sheet.getRange(i + 1, cStatus + 1).setValue(status); bumpDataVersion_(); return true; }
  }
  return false;
}

/* ------------------------------ Settings & audit ------------------------------ */

function aceGetHubSettings(clientUser) {
  return aceHubRun_(clientUser, 'kpi.settings', function() {
    return { settings: aceHubSettings_(), defaults: ACE_HUB_DEFAULT_SETTINGS, flags: aceHubFlags_() };
  });
}

function aceSaveHubSettings(clientUser, settings) {
  return aceHubRun_(clientUser, 'kpi.settings', function(session, cid) {
    var s = settings || {};
    var clean = {};
    var num = function(k, min, max) { var v = Number(s[k]); if (isFinite(v) && v >= min && v <= max) clean[k] = v; };
    num('minHistoryDays', 1, 31); num('coverageThreshold', 0, 1); num('movingWindow', 1, 31); num('weightedWindow', 1, 62); num('minRankDays', 1, 31);
    if (['LINEAR', 'MOVING_AVG', 'WEIGHTED'].indexOf(s.forecastMethod) >= 0) clean.forecastMethod = s.forecastMethod;
    if (['SHARED', 'DENSE'].indexOf(s.tieRule) >= 0) clean.tieRule = s.tieRule;
    if (s.riskBands) {
      var b = s.riskBands;
      var e = Number(b.exceeded), o = Number(b.onTrack), w = Number(b.warning), h = Number(b.highRisk);
      if (!(e > o && o > w && w > h && h > 0)) return aceHubFail_('BAD_INPUT', 'เกณฑ์ความเสี่ยงต้องเรียงจากมากไปน้อย: เกินเป้า > ตามเป้า > เฝ้าระวัง > เสี่ยงสูง > 0');
      clean.riskBands = { exceeded: e, onTrack: o, warning: w, highRisk: h };
    }
    var before = aceHubSettings_();
    PropertiesService.getScriptProperties().setProperty(ACE_HUB_SETTINGS_KEY, JSON.stringify(Object.assign({}, aceHubReadJsonProp_(ACE_HUB_SETTINGS_KEY, {}), clean)));
    bumpDataVersion_();
    aceHubAudit_(session, 'HUB_SETTINGS_SAVE', 'Settings', 'ACE_HUB_SETTINGS', { before: before, after: aceHubSettings_() }, cid);
    return { settings: aceHubSettings_() };
  });
}

// Super Admin can switch the module off for everyone, or limit it to a pilot list of usernames.
function aceSetHubFlag(clientUser, value, moduleKey) {
  return aceHubRun_(clientUser, 'hub.flags', function(session, cid) {
    var key = ACE_HUB_MODULE_KEYS.indexOf(String(moduleKey || 'kpi')) >= 0 ? String(moduleKey || 'kpi') : '';
    if (!key) return aceHubFail_('BAD_INPUT', 'ไม่รู้จักโมดูลนี้');
    var v = value === true ? true : (Array.isArray(value) ? value.map(function(x) { return String(x).trim(); }).filter(Boolean).slice(0, 50) : false);
    var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
    var before = flags[key];
    flags[key] = v;
    PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
    aceHubAudit_(session, 'HUB_FLAG_SET', 'FeatureFlag', key, { before: before, after: v }, cid);
    return { flags: aceHubFlags_() };
  }, { ignoreFlag: true });
}

function aceGetAuditLog(clientUser) {
  return aceHubRun_(clientUser, 'audit.view', function() {
    return { rows: aceHubReadObjects_(ACE_HUB_SHEETS.AUDIT).slice(-200).reverse().map(function(a) {
      return { at: String(a.At), actor: String(a.Actor), role: String(a.Role), action: String(a.Action), entityType: String(a.EntityType), entityId: String(a.EntityID), diff: String(a.SafeDiff), correlationId: String(a.CorrelationID) };
    }) };
  });
}

/* ------------------------ Page include (Index.html) ------------------------ */

// Called by one scriptlet line in Index.html. Returns the module's page code only while the
// feature flag is on; with the flag off the page is byte-for-byte the old one (QA01).
function aceHubClientInclude_(app) {
  var html = '';
  // The HR page (AceHr.gs) uses only the recruitment part of the PK / recruitment module.
  if (app && app.app === 'hr') { try { return aceOpsClientInclude_(); } catch (e) { return ''; } }
  try { if (aceHubFlagAnyOn_('kpi')) html += HtmlService.createHtmlOutputFromFile('AceHubUI').getContent(); } catch (e) {}
  // Later phases live in their own files; each adds its page only while its own flag is on,
  // and a missing file simply adds nothing.
  try { if (typeof aceSchedClientInclude_ === 'function') html += aceSchedClientInclude_(); } catch (e) {}
  try { if (typeof aceWorkClientInclude_ === 'function') html += aceWorkClientInclude_(); } catch (e) {}
  try { if (typeof acePayClientInclude_ === 'function') html += acePayClientInclude_(); } catch (e) {}
  try { if (typeof aceLineClientInclude_ === 'function') html += aceLineClientInclude_(); } catch (e) {}
  try { if (typeof aceOpsClientInclude_ === 'function') html += aceOpsClientInclude_(); } catch (e) {}
  return html;
}

/* --------------------- Owner functions (run in the editor) --------------------- */

// Non-destructive, idempotent setup: creates only the ACE_* sheets that are missing (adding
// missing header columns, never removing any) and turns the module on.
// Pass a list of usernames to turn it on for a pilot group only, e.g. aceSetupHub(['admin']).
function aceSetupHub(pilotUsernames) {
  var ss = getDatabase();
  var created = [];
  Object.keys(ACE_HUB_HEADERS).forEach(function(name) {
    var existed = !!ss.getSheetByName(name);
    ensureSheetWithHeaders_(ss, name, ACE_HUB_HEADERS[name]);
    if (!existed) created.push(name);
  });
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.kpi = Array.isArray(pilotUsernames) && pilotUsernames.length ? pilotUsernames.map(String) : true;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_HUB_SETUP', '', 'เปิด ACE Operations Hub ' + ACE_HUB_VERSION + ' สร้างชีต: ' + (created.join(', ') || 'มีครบแล้ว'));
  var msg = 'ACE Operations Hub ' + ACE_HUB_VERSION + ' เปิดใช้งานแล้ว (' + (flags.kpi === true ? 'ทุกบัญชีผู้ดูแล' : 'เฉพาะ ' + flags.kpi.join(', ')) + '). ชีตใหม่: ' + (created.join(', ') || 'ไม่มี (มีครบแล้ว)');
  console.log(msg);
  return msg;
}

// Rollback: hides the module everywhere. Data in ACE_* sheets is kept untouched.
function aceDisableHub() {
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.kpi = false;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_HUB_DISABLE', '', 'ปิด ACE Operations Hub (ข้อมูลในชีต ACE_* ยังอยู่ครบ)');
  console.log('ACE Operations Hub ปิดแล้ว หน้าเว็บกลับเป็นแบบเดิมทันทีหลังรีเฟรช');
  return 'disabled';
}

// Checks the KPI formulas in the editor with the worked example of Master Prompt 21.1/21.3 (QA11).
function aceHubSelfTest() {
  var cal = [];
  for (var d = 1; d <= 31; d++) cal.push({ date: '2026-12-' + String(d).padStart(2, '0'), planned: d <= 25, weight: d <= 25 ? 1 : 0 });
  var daily = {};
  for (var i = 1; i <= 15; i++) daily['2026-12-' + String(i).padStart(2, '0')] = 28000;
  var k = aceHubComputeKpi_({ period: '2026-12', cutoff: '2026-12-15', unit: 'COINS', target: 1000000, calendar: cal, daily: daily, settings: ACE_HUB_DEFAULT_SETTINGS });
  var pass = Math.round(k.expectedToDate) === 600000 && Math.round(k.achievementPct) === 42 && Math.round(k.dailyRequired) === 58000 && Math.round(k.forecast) === 700000 && k.risk === 'HIGH_RISK';
  var msg = (pass ? 'PASS' : 'FAIL') + ' QA11: expected ' + k.expectedToDate + ', achievement ' + k.achievementPct + '%, required ' + k.dailyRequired + '/day, forecast ' + k.forecast + ', risk ' + k.risk;
  console.log(msg);
  return msg;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { aceHubComputeKpi_: aceHubComputeKpi_, aceHubRiskLevel_: aceHubRiskLevel_, aceHubRank_: aceHubRank_, aceHubProductivity_: aceHubProductivity_,
    aceHubContribution_: aceHubContribution_, aceHubGrowth_: aceHubGrowth_, aceHubNormalizeRows_: aceHubNormalizeRows_, aceHubPlanImport_: aceHubPlanImport_,
    aceHubImportKeySource_: aceHubImportKeySource_, aceHubNormalizeDate_: aceHubNormalizeDate_, aceHubParseValue_: aceHubParseValue_, aceHubNormalizeUnit_: aceHubNormalizeUnit_,
    aceHubIsTotalLabel_: aceHubIsTotalLabel_, aceHubMonthDays_: aceHubMonthDays_, ACE_HUB_DEFAULT_SETTINGS: ACE_HUB_DEFAULT_SETTINGS };
}
