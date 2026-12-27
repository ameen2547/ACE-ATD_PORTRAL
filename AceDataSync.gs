/**
 * ============================================================================
 * ACE WORK ATTENDANCE | Employees and their attendance to ACE Connect (docs/DATA_SYNC.md)
 *
 * - Off until a Super Admin turns it on. Uses the API key of AceShortLink.gs, which must belong to a system in
 *   ACE Connect > ระบบ ACE.
 * - Employee list: ID, name, stage name, team, role, start date and shift of everybody who has not resigned.
 * - Attendance: name, team, time in, time out, hours and status.
 * - Never the IP address, password, ID card, pay, TikTok ID or contact details.
 * - Fingerprint files are imported later, so each run looks at the last 31 days and sends only the days that changed.
 *   A request always holds the whole day: whoever is no longer in it disappears in ACE Connect too.
 * ============================================================================
 */
var ACE_SYNC_PROP_ = 'ACE_DATA_SYNC';          // { on, by, at }
var ACE_SYNC_STATE_PROP_ = 'ACE_DATA_SYNC_STATE'; // { at, ok, message, key, days: { 'YYYY-MM-DD': fingerprint }, employees: fingerprint }
var ACE_SYNC_DAYS_ = 31;
var ACE_SYNC_MAX_PEOPLE_ = 1000;
var ACE_SYNC_COLUMNS_ = [
  { key: 'time_in', label: 'เข้างาน' }, { key: 'time_out', label: 'ออกงาน' },
  { key: 'work_hours', label: 'ชั่วโมงทำงาน', unit: 'ชม.' }, { key: 'status', label: 'สถานะ' }
];
var ACE_SYNC_EMPLOYEE_COLUMNS_ = [
  { key: 'stage_name', label: 'ชื่อในวงการ' }, { key: 'role', label: 'ตำแหน่ง' }, { key: 'work_start', label: 'วันเริ่มงาน' }, { key: 'shift', label: 'กะ' }
];
var ACE_SYNC_ERRORS_ = {
  VALIDATION_ERROR: 'ACE Connect รุ่นที่ใช้อยู่ยังรับรายชื่อพนักงานไม่ได้ ต้องอัปเดต ACE Connect ก่อน',
  FORBIDDEN: 'API key นี้ยังไม่ผูกกับระบบใน ACE Connect ให้เปิดหน้า ระบบ ACE ที่นั่น แล้วผูก key กับ ACE-ATD Portal',
  NOT_FOUND: 'ACE Connect รุ่นที่ใช้อยู่ยังรับข้อมูลรายคนไม่ได้ ต้องอัปเดต ACE Connect ก่อน'
};

function aceSyncRead_(name) {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(name) || '{}') || {}; } catch (e) { return {}; }
}

function aceSyncHash_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 16);
}

function aceSyncStatus_() {
  var set = aceSyncRead_(ACE_SYNC_PROP_), state = aceSyncRead_(ACE_SYNC_STATE_PROP_);
  return { on: !!set.on, by: String(set.by || ''), lastAt: String(state.at || ''), ok: state.ok !== false, message: String(state.message || '') };
}

// Everybody in the roster who has not resigned, in the form ACE Connect takes.
function aceSyncEmployees_(ss) {
  var sheet = ss.getSheetByName('vj mc all');
  var rows = sheet && sheet.getLastRow() > 1 ? sheet.getDataRange().getValues() : [];
  if (!rows.length) throw new Error('vj mc all is empty'); // Never empty the list over there because the roster could not be read.
  var idx = rosterFieldIndexes_(rows[0]), seen = {};
  var cell = function(row, key, max) {
    var v = idx[key] >= 0 ? row[idx[key]] : '';
    // A sheet keeps a time of day as a date in 1899.
    var t = v instanceof Date ? Utilities.formatDate(v, 'Asia/Bangkok', v.getFullYear() > 1900 ? 'yyyy-MM-dd' : 'HH:mm') : String(v == null ? '' : v).trim();
    return t === '-' ? '' : t.slice(0, max);
  };
  return rows.slice(1).reduce(function(out, row) {
    var stage = cell(row, 'stgeName', 120), name = cell(row, 'fullName', 120) || stage, team = cell(row, 'team', 80);
    if (!name || cell(row, 'employmentStatus', 40) === 'Resigned') return out;
    var id = cell(row, 'employeeId', 120).toUpperCase() || (team + '|' + (stage || name)).toLowerCase().slice(0, 120);
    if (seen[id]) return out;
    seen[id] = true;
    out.push({ person_id: id, person_name: name, team: team, values: {
      stage_name: stage || null, role: cell(row, 'role', 100) || null, work_start: cell(row, 'workStart', 40) || null, shift: cell(row, 'shift', 100) || null } });
    return out;
  }, []);
}

// { 'YYYY-MM-DD': [record] } for the days from..to. The first row of a person and day counts, as everywhere else in this app.
function aceSyncAttendance_(ss, from, to) {
  var days = {}, seen = {}, teams = getEmployeeTeamMap(ss);
  var text = function(v, max) { var t = String(v == null ? '' : v).trim(); return t === '-' ? '' : t.slice(0, max); };
  readAttendanceRows_(ss).slice(1).forEach(function(row) {
    var date = attendanceDateKey_(row[2]), name = text(row[1], 120);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to || !name) return;
    var team = text(row[10], 80) || text(teams[name.toLowerCase()], 80);
    // There is no employee number in the attendance sheet. Names are unique only within a team.
    var id = (team + '|' + name).toLowerCase().slice(0, 120);
    if (seen[date + id]) return;
    seen[date + id] = true;
    var hours = parseFloat(row[5]);
    (days[date] = days[date] || []).push({ person_id: id, person_name: name, team: team, values: {
      time_in: text(formatDateOrTime(row[3]), 8) || null, time_out: text(formatDateOrTime(row[4]), 8) || null,
      work_hours: isFinite(hours) ? hours : null, status: text(row[6], 100) || null } });
  });
  return days;
}

// Sends what changed. Stops at the first refusal; the next run goes on with the days that are still missing.
function aceSyncRun_() {
  var key = aceShortKey_(), old = aceSyncRead_(ACE_SYNC_STATE_PROP_), keyMark = aceSyncHash_(aceShortBase_() + key);
  // Another key can be another system, which has none of these days yet.
  var sent = old.key === keyMark && old.days ? old.days : {}, state = { key: keyMark, days: {}, employees: old.key === keyMark ? old.employees || '' : '' }, count = 0, people = 0, failure = '';
  var explain = function(res) { return ACE_SYNC_ERRORS_[res.code] || res.message; };
  if (!key) failure = 'ยังไม่ได้ใส่ API key ของ ACE Connect';
  else {
    try {
      var employees = aceSyncEmployees_(getDatabase()), list = aceSyncHash_(JSON.stringify(employees));
      if (employees.length > ACE_SYNC_MAX_PEOPLE_) failure = 'มีพนักงานเกิน ' + ACE_SYNC_MAX_PEOPLE_ + ' คน จึงส่งไม่ได้';
      else if (state.employees !== list) {
        var took = aceShortCall_('put', '/systems/records', { dataset: 'employees', label: 'รายชื่อพนักงาน', period: 'current', columns: ACE_SYNC_EMPLOYEE_COLUMNS_, records: employees });
        if (took.ok) { state.employees = list; people = employees.length; } else failure = explain(took);
      }
      var today = todayKey_(), from = addDaysToKey_(today, 1 - ACE_SYNC_DAYS_), days = aceSyncAttendance_(getDatabase(), from, today);
      for (var date = today; date >= from; date = addDaysToKey_(date, -1)) {
        var records = days[date] || [], mark = aceSyncHash_(JSON.stringify(records));
        if (sent[date] === mark) { state.days[date] = mark; continue; }
        if (!records.length && !sent[date]) continue;
        if (!failure && records.length > ACE_SYNC_MAX_PEOPLE_) failure = 'วันที่ ' + date + ' มีเกิน ' + ACE_SYNC_MAX_PEOPLE_ + ' คน จึงส่งไม่ได้';
        if (!failure) {
          var res = aceShortCall_('put', '/systems/records', { dataset: 'attendance', label: 'เวลาเข้างาน', period: 'day', date: date, columns: ACE_SYNC_COLUMNS_, records: records });
          if (res.ok) { state.days[date] = mark; count++; continue; }
          failure = explain(res);
        }
        if (sent[date]) state.days[date] = sent[date]; // still the old version over there
      }
      if (!failure) {
        var now = days[today] || [];
        var totals = aceShortCall_('put', '/systems/metrics', { metrics: [
          { key: 'employees', label: 'พนักงานทั้งหมด', value: employees.length, unit: 'คน' },
          { key: 'present_today', label: 'เข้างานวันนี้', value: now.length, unit: 'คน' },
          { key: 'late_today', label: 'สายวันนี้', value: now.filter(function(r) { return r.values.status === 'สาย'; }).length, unit: 'คน' }
        ] });
        if (!totals.ok) failure = explain(totals);
      }
    } catch (e) {
      console.error('ACE Connect data sync: ' + e);
      failure = 'อ่านข้อมูลพนักงานไม่สำเร็จ';
      state.days = Object.assign({}, sent, state.days);
    }
  }
  state.at = nowText_();
  state.ok = !failure;
  state.message = failure || ([people ? 'ส่งรายชื่อ ' + people + ' คน' : '', count ? 'ส่งเวลาเข้างาน ' + count + ' วัน' : ''].filter(Boolean).join(' ') || 'ข้อมูลตรงกันแล้ว');
  PropertiesService.getScriptProperties().setProperty(ACE_SYNC_STATE_PROP_, JSON.stringify(state));
  return { success: state.ok, message: state.message };
}

function aceSyncSetTrigger_(on) {
  ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === 'aceDataSyncTrigger') ScriptApp.deleteTrigger(t); });
  if (on) ScriptApp.newTrigger('aceDataSyncTrigger').timeBased().everyHours(1).create();
}

// Public so the timer can call it; does nothing when called from a page.
function aceDataSyncTrigger(e) {
  if (!isFromProjectTrigger_(e) || !aceSyncRead_(ACE_SYNC_PROP_).on) return;
  aceSyncRun_();
}

// Super Admin: turning it on sends at once and then every hour. Turning it off leaves what ACE Connect already has.
function setDataSync(clientUser, on, clientIp) {
  var admin = isAuthorizedUser_(clientUser, 'Super Admin');
  if (!admin) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  if (on === true && !aceShortKey_()) return { success: false, message: 'ใส่ API key ของ ACE Connect ก่อน' };
  try {
    if (on === true) {
      var first = aceSyncRun_();
      if (!first.success) return { success: false, message: 'ยังไม่ได้เปิด: ' + first.message };
    }
    aceSyncSetTrigger_(on === true);
    PropertiesService.getScriptProperties().setProperty(ACE_SYNC_PROP_, JSON.stringify({ on: on === true, by: admin.name || admin.username, at: nowText_() }));
    logSystemAction_('Super Admin', admin.username, on === true ? 'DATA_SYNC_ON' : 'DATA_SYNC_OFF', clientIp, 'ส่งข้อมูลพนักงานไป ACE Connect: ' + (on === true ? 'เปิด' : 'ปิด'));
    return { success: true, message: on === true ? 'เปิดแล้ว ' + first.message + ' และจะส่งต่อทุกชั่วโมง' : 'ปิดแล้ว ข้อมูลที่ส่งไปแล้วยังอยู่ใน ACE Connect' };
  } catch (e) { return { success: false, message: 'บันทึกไม่สำเร็จ: ' + e.toString() }; }
}

function runDataSyncNow(clientUser, clientIp) {
  var admin = isAuthorizedUser_(clientUser, 'Super Admin');
  if (!admin) return { success: false, message: 'เฉพาะ Super Admin เท่านั้น' };
  if (!aceSyncRead_(ACE_SYNC_PROP_).on) return { success: false, message: 'ยังไม่ได้เปิดการส่งข้อมูล' };
  var res = aceSyncRun_();
  logSystemAction_('Super Admin', admin.username, 'DATA_SYNC_NOW', clientIp, res.message);
  return res;
}
