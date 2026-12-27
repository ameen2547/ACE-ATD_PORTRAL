/**
 * ============================================================================
 * ACE WORK ATTENDANCE | Employees and what is recorded about them to ACE Connect (docs/DATA_SYNC.md)
 *
 * - Off until a Super Admin turns it on. Uses the API key of AceShortLink.gs, which must belong to a system in
 *   ACE Connect > ระบบ ACE.
 * - Employee list: ID, name, stage name, team, role, start date, shift, work days and working hours of everybody who has not resigned.
 * - Attendance: name, team, time in, time out, hours and status.
 * - Days worked from the monthly sheet: who came, was off, on leave or on holiday, and the team of an MC. Never the amounts in the cells.
 * - Leave, overtime, time corrections and the queue: who, when and the status. Never the reason, which can be about health.
 * - Never the IP address, password, ID card, pay, TikTok ID or contact details.
 * - Fingerprint files are imported later, so each run looks at the last 31 days and sends only the days that changed.
 *   Leave and the queue are planned ahead, so those also look forward.
 *   A request always holds the whole day: whoever is no longer in it disappears in ACE Connect too.
 * ============================================================================
 */
var ACE_SYNC_PROP_ = 'ACE_DATA_SYNC';          // { on, by, at }
var ACE_SYNC_STATE_PROP_ = 'ACE_DATA_SYNC_STATE'; // { at, ok, message, key, sets: { dataset: { 'YYYY-MM-DD': fingerprint } }, employees: fingerprint }
var ACE_SYNC_DAYS_ = 31;
var ACE_SYNC_MAX_SENDS_ = 45; // Days per run. ACE Connect takes 60 requests a minute from a key; what is left goes in the next run.
var ACE_SYNC_MAX_PEOPLE_ = 1000;
var ACE_SYNC_COLUMNS_ = [
  { key: 'time_in', label: 'เข้างาน' }, { key: 'time_out', label: 'ออกงาน' },
  { key: 'work_hours', label: 'ชั่วโมงทำงาน', unit: 'ชม.' }, { key: 'status', label: 'สถานะ' }
];
var ACE_SYNC_EMPLOYEE_COLUMNS_ = [
  { key: 'stage_name', label: 'ชื่อในวงการ' }, { key: 'role', label: 'ตำแหน่ง' }, { key: 'work_start', label: 'วันเริ่มงาน' }, { key: 'shift', label: 'กะ' },
  { key: 'work_days', label: 'วันทำงาน (1 = จันทร์)' }, { key: 'work_time', label: 'เวลาทำงาน' }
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
  // Short, because a Script Property holds 9 KB and there is one for every day of every dataset.
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 8);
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
  var idx = rosterFieldIndexes_(rows[0]), seen = {}, teams = getTeamWorkDaysMap_(ss), own = getEmployeeScheduleMap_(ss);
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
    var hours = teams[team.toUpperCase()] || teams.DEFAULT || {}, days = resolveWorkDays_({ employeeId: cell(row, 'employeeId', 120), team: team }, teams, own);
    out.push({ person_id: id, person_name: name, team: team, values: {
      stage_name: stage || null, role: cell(row, 'role', 100) || null, work_start: cell(row, 'workStart', 40) || null, shift: cell(row, 'shift', 100) || null,
      work_days: days, work_time: hours.workStart && hours.workEnd ? hours.workStart.slice(0, 5) + '-' + hours.workEnd.slice(0, 5) : null } });
    return out;
  }, []);
}

// { 'YYYY-MM-DD': [record] } for the days from..to. The first row of a person and day counts, as everywhere else in this app.
function aceSyncAttendance_(ss, from, to) {
  var days = {}, seen = {}, teams = getEmployeeTeamMap(ss);
  readAttendanceRows_(ss).slice(1).forEach(function(row) {
    var date = attendanceDateKey_(row[2]), name = aceSyncText_(row[1], 120);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to || !name) return;
    var team = aceSyncText_(row[10], 80) || aceSyncText_(teams[name.toLowerCase()], 80);
    // There is no employee number in the attendance sheet. Names are unique only within a team.
    var id = (team + '|' + name).toLowerCase().slice(0, 120);
    if (seen[date + id]) return;
    seen[date + id] = true;
    var hours = parseFloat(row[5]);
    (days[date] = days[date] || []).push({ person_id: id, person_name: name, team: team, values: {
      time_in: aceSyncText_(formatDateOrTime(row[3]), 8) || null, time_out: aceSyncText_(formatDateOrTime(row[4]), 8) || null,
      work_hours: isFinite(hours) ? hours : null, status: aceSyncText_(row[6], 100) || null } });
  });
  return days;
}

function aceSyncText_(value, max) { var t = String(value == null ? '' : value).trim(); return t === '-' ? '' : t.slice(0, max); }
function aceSyncTime_(value) { return aceSyncText_(formatDateOrTime(value), 8).slice(0, 5) || null; }
function aceSyncState_(value) { return ACE_SYNC_STATES_[String(value || 'Pending').toUpperCase()] || aceSyncText_(value, 40); }

// Groups sheet rows by day. pick returns [date, own id of the row, name, team, values]; one person can have several rows a day.
function aceSyncByDay_(rows, from, to, pick) {
  var days = {}, seen = {};
  rows.forEach(function(item) {
    var p = pick(item), date = p && p[0], id = p && aceSyncText_(p[1], 120), name = p && aceSyncText_(p[2], 120);
    if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to || !id || !name || seen[date + id]) return;
    seen[date + id] = true;
    (days[date] = days[date] || []).push({ person_id: id, person_name: name, team: aceSyncText_(p[3], 80), values: p[4] });
  });
  return days;
}

function aceSyncLeaves_(ss, from, to) {
  return aceSyncByDay_(readLeaves_(ss), from, to, function(l) {
    return [l.startDate, l.leaveId, l.stgeName, l.team, { type: aceSyncText_(l.typeLabel, 100) || null, end_date: l.endDate || null, days: l.days, status: aceSyncState_(l.status) }];
  });
}

function aceSyncOvertime_(ss, from, to) {
  return aceSyncByDay_(sheetObjects_(ss.getSheetByName('Overtime_Logs')), from, to, function(o) {
    var hours = parseFloat(o.Hours);
    return [attendanceDateKey_(o.Date), o.OTID, o.Name, o.Team, { start: aceSyncTime_(o.StartTime), end: aceSyncTime_(o.EndTime), hours: isFinite(hours) ? hours : null, status: aceSyncState_(o.Status) }];
  });
}

function aceSyncCorrections_(ss, from, to) {
  return aceSyncByDay_(readCorrections_(ss), from, to, function(c) {
    return [c.date, c.correctionId, c.stgeName, c.team, { time_in: aceSyncTime_(c.timeIn), time_out: aceSyncTime_(c.timeOut), status: aceSyncState_(c.status) }];
  });
}

// Published queues only: a draft can still change and employees do not see it either.
function aceSyncQueues_(ss, from, to) {
  var queues = {};
  sheetObjects_(ss.getSheetByName(ACE_SCHED_SHEETS.QUEUES)).forEach(function(q) { if (String(q.Status) === 'PUBLISHED') queues[q.QueueID] = q; });
  return aceSyncByDay_(sheetObjects_(ss.getSheetByName(ACE_SCHED_SHEETS.ASSIGNMENTS)), from, to, function(a) {
    var q = queues[a.QueueID];
    if (!q || String(a.Status) !== 'ACTIVE') return null;
    return [attendanceDateKey_(q.BusinessDate), a.AssignmentID, a.StageName, a.Team, { room: aceSyncText_(q.RoomName, 100) || null, start: aceSchedStamp_(q.StartAt).slice(11) || null, end: aceSchedStamp_(q.EndAt).slice(11) || null }]; // The sheet holds date and time.
  });
}

// A holiday is for one team or for everybody (ALL), so its "person" is that team.
function aceSyncHolidays_(ss, from, to) {
  return aceSyncByDay_(readHolidays_(ss), from, to, function(h) { return [h.date, h.team.toUpperCase(), h.name || 'วันหยุด', h.team, { holiday: aceSyncText_(h.name, 150) || null }]; });
}

var ACE_SYNC_WORKED_ = { W: 'มาทำงาน', O: 'หยุด', L: 'ลา', H: 'วันหยุด' };
// Who came to work, from the monthly sheet: a VJ cell with an amount above 0, or the name of an MC, and what admins changed in this app.
// A cell that nobody filled in yet says nothing about that person, so it is left out instead of being sent as a day off.
function aceSyncWorkdays_(ss, from, to) {
  var days = {}, seen = {}, today = todayKey_();
  days.unread = {}; // Months that could not be read: what was sent of them stays.
  for (var month = from.slice(0, 7); month <= to.slice(0, 7); month = addDaysToKey_(monthLastDay_(month), 1).slice(0, 7)) {
    var opened = readWorkGridMonthTab_(month);
    if (opened.error) {
      days.unread[month] = true;
      if (!opened.error.notFound) days.warning = opened.error.message;
      continue;
    }
    [computeSheetVjGrid_, computeSheetWorkGrid_].forEach(function(compute) {
      var grid = finishWorkGrid_(ss, compute(ss, month, 'ALL'));
      grid.rows.forEach(function(r) {
        // The same MC can be in the roster once for every team; the first one stands for all of them.
        var team = aceSyncText_((r.memberTeams || [])[0] || (r.teams || [])[0], 80), name = aceSyncText_(r.stgeName, 120);
        var id = (aceSyncText_(r.employeeId, 120).toUpperCase() || (team + '|' + name).toLowerCase()).slice(0, 120);
        r.days.split(',').forEach(function(mark, i) {
          var day = i + 1, date = month + '-' + String(day).padStart(2, '0');
          if (!name || !ACE_SYNC_WORKED_[mark] || date < from || date > to) return;
          var blank = mark === 'O' && !(r.edits[day] && r.edits[day].status) && (r.emptyDays ? r.emptyDays.indexOf(day) >= 0 : date === today);
          if (blank) return;
          var had = seen[date + id];
          if (had) { // Two rows of one person: having come in one of them counts.
            if (mark === 'W') had.values.status = ACE_SYNC_WORKED_.W;
            return;
          }
          var record = { person_id: id, person_name: name, team: team, values: { status: ACE_SYNC_WORKED_[mark], at: aceSyncText_((r.dayTeams || [])[i], 200) || null } };
          seen[date + id] = record;
          (days[date] = days[date] || []).push(record);
        });
      });
    });
  }
  // The grids are sorted by days worked, which would change every day of the month when one cell is filled in.
  Object.keys(days).forEach(function(date) { if (Array.isArray(days[date])) days[date].sort(function(a, b) { return a.person_id < b.person_id ? -1 : 1; }); });
  return days;
}

var ACE_SYNC_STATES_ = { PENDING: 'รออนุมัติ', APPROVED: 'อนุมัติแล้ว', REJECTED: 'ไม่อนุมัติ', CANCELLED: 'ยกเลิก' };
// Sent in this order. ahead: how many days after today are looked at.
var ACE_SYNC_SETS_ = [
  { dataset: 'attendance', label: 'เวลาเข้างาน', ahead: 0, read: aceSyncAttendance_, columns: ACE_SYNC_COLUMNS_ },
  { dataset: 'leave', label: 'วันลา', ahead: 31, read: aceSyncLeaves_, columns: [
    { key: 'type', label: 'ประเภท' }, { key: 'end_date', label: 'ถึงวันที่' }, { key: 'days', label: 'จำนวน', unit: 'วัน' }, { key: 'status', label: 'สถานะ' }] },
  { dataset: 'overtime', label: 'OT', ahead: 0, read: aceSyncOvertime_, columns: [
    { key: 'start', label: 'เริ่ม' }, { key: 'end', label: 'สิ้นสุด' }, { key: 'hours', label: 'ชั่วโมง', unit: 'ชม.' }, { key: 'status', label: 'สถานะ' }] },
  { dataset: 'corrections', label: 'คำขอแก้เวลา', ahead: 0, read: aceSyncCorrections_, columns: [
    { key: 'time_in', label: 'ขอแก้เวลาเข้า' }, { key: 'time_out', label: 'ขอแก้เวลาออก' }, { key: 'status', label: 'สถานะ' }] },
  { dataset: 'queues', label: 'ตารางคิว', ahead: 14, read: aceSyncQueues_, columns: [
    { key: 'room', label: 'ห้อง' }, { key: 'start', label: 'เริ่ม' }, { key: 'end', label: 'สิ้นสุด' }] },
  { dataset: 'holidays', label: 'วันหยุด', ahead: 31, read: aceSyncHolidays_, columns: [{ key: 'holiday', label: 'วันหยุด' }] },
  { dataset: 'workdays', label: 'วันมาทำงาน', ahead: 0, read: aceSyncWorkdays_, columns: [{ key: 'status', label: 'สถานะ' }, { key: 'at', label: 'ทีมที่ลง' }] }
];

// Sends what changed. Stops at the first refusal; the next run goes on with the days that are still missing.
function aceSyncRun_() {
  var key = aceShortKey_(), old = aceSyncRead_(ACE_SYNC_STATE_PROP_), keyMark = aceSyncHash_(aceShortBase_() + key);
  // Another key can be another system, which has none of these days yet.
  if (old.key !== keyMark) old = {};
  var state = { key: keyMark, sets: Object.assign({}, old.sets), employees: old.employees || '' }, sends = 0, waiting = 0, people = 0, sentLabels = [], failure = '', warning = '';
  var explain = function(res) { return ACE_SYNC_ERRORS_[res.code] || res.message; };
  if (!key) failure = 'ยังไม่ได้ใส่ API key ของ ACE Connect';
  else {
    try {
      var ss = getDatabase(), employees = aceSyncEmployees_(ss), list = aceSyncHash_(JSON.stringify(employees));
      if (employees.length > ACE_SYNC_MAX_PEOPLE_) failure = 'มีพนักงานเกิน ' + ACE_SYNC_MAX_PEOPLE_ + ' คน จึงส่งไม่ได้';
      else if (state.employees !== list) {
        var took = aceShortCall_('put', '/systems/records', { dataset: 'employees', label: 'รายชื่อพนักงาน', period: 'current', columns: ACE_SYNC_EMPLOYEE_COLUMNS_, records: employees });
        if (took.ok) { state.employees = list; people = employees.length; } else failure = explain(took);
      }
      var today = todayKey_(), from = addDaysToKey_(today, 1 - ACE_SYNC_DAYS_), now = [];
      ACE_SYNC_SETS_.forEach(function(set) {
        if (failure) return; // Its marks stay as they are.
        var to = addDaysToKey_(today, set.ahead), days = set.read(ss, from, to), sent = (old.sets || {})[set.dataset] || {}, marks = {}, count = 0;
        if (set.dataset === 'attendance') now = days[today] || [];
        if (days.warning) warning = days.warning;
        for (var date = to; date >= from; date = addDaysToKey_(date, -1)) {
          if (days.unread && days.unread[date.slice(0, 7)]) { if (sent[date]) marks[date] = sent[date]; continue; }
          var records = days[date] || [], mark = aceSyncHash_(JSON.stringify(records));
          if (sent[date] === mark) { marks[date] = mark; continue; }
          if (!records.length && !sent[date]) continue;
          if (sent[date]) marks[date] = sent[date]; // Until it is sent, the old version is over there.
          if (failure) continue;
          if (records.length > ACE_SYNC_MAX_PEOPLE_) { failure = set.label + ' วันที่ ' + date + ' มีเกิน ' + ACE_SYNC_MAX_PEOPLE_ + ' รายการ จึงส่งไม่ได้'; continue; }
          if (sends >= ACE_SYNC_MAX_SENDS_) { waiting++; continue; }
          sends++;
          var res = aceShortCall_('put', '/systems/records', { dataset: set.dataset, label: set.label, period: 'day', date: date, columns: set.columns, records: records });
          if (res.ok) { marks[date] = mark; count++; } else failure = explain(res);
        }
        state.sets[set.dataset] = marks;
        if (count) sentLabels.push(set.label + ' ' + count + ' วัน');
      });
      if (!failure) {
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
    }
  }
  state.at = nowText_();
  state.ok = !failure;
  if (people) sentLabels.unshift('รายชื่อ ' + people + ' คน');
  state.message = failure || (sentLabels.length ? 'ส่ง' + sentLabels.join(', ') : 'ข้อมูลตรงกันแล้ว') + (waiting ? ' เหลืออีก ' + waiting + ' วัน จะส่งในรอบถัดไป' : '') + (warning ? ' ยังไม่ได้ส่งวันมาทำงาน: ' + warning : '');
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
