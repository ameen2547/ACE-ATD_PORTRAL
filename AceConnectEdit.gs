/**
 * ============================================================================
 * ACE WORK ATTENDANCE | Plan the schedule from ACE Connect (docs/CONNECT_EDIT.md)
 *
 * - ACE Connect posts one signed command to …/exec?connect=1. The sheets stay the only place where the schedule is kept:
 *   every command runs the same functions as the queue page here, with their locks, conflict checks and logs.
 * - Works only while a Super Admin has data sending to ACE Connect turned on (AceDataSync.gs); turning that off stops it.
 * - The command names an administrator of this system (A:<user name>, from the sign-in link). Admin_Users is read again for
 *   every command, so somebody who was removed or demoted is refused.
 * - Signed with ACE_SSO_SECRET over 'connect.' + payload, so a sign-in ticket can never be used as a command or the reverse.
 *   A command lasts two minutes and works once.
 * ============================================================================
 */
var ACE_CONNECT_MAX_AGE_MS_ = 5 * 60 * 1000;
var ACE_CONNECT_MAX_BODY_ = 40000;

function aceConnectFail_(code, message) { return { ok: false, error: { code: code, message: message } }; }

function aceConnectPost_(e) {
  var out;
  try { out = aceConnectRun_(String((e && e.postData && e.postData.contents) || '')); } catch (err) {
    console.error('ACE Connect command: ' + (err && err.stack ? err.stack : err));
    out = aceConnectFail_('INTERNAL', 'ACE-ATD Portal ขัดข้อง กรุณาลองใหม่');
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// The command when it is genuine, current and unused; otherwise null.
function aceConnectOpen_(text) {
  var secret = ssoSecret_(), parts = text.length <= ACE_CONNECT_MAX_BODY_ ? text.split('.') : [];
  if (!secret || parts.length !== 2 || !parts[0]) return null;
  var expected = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('connect.' + parts[0], secret, Utilities.Charset.UTF_8)).replace(/=+$/, '');
  // Comparing digests keeps the time independent of where the first difference is.
  if (aceSyncHash_(expected) !== aceSyncHash_(parts[1]) || expected !== parts[1]) return null;
  var c = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8'));
  var left = Number(c.exp) - Date.now();
  if (c.v !== 1 || c.iss !== 'connect' || c.aud !== 'work' || !(left > 0 && left <= ACE_CONNECT_MAX_AGE_MS_) || !/^[a-f0-9]{32}$/.test(String(c.jti)) || !/^A:.{1,200}$/.test(String(c.sub))) return null;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return null;
  try {
    var cache = CacheService.getScriptCache(), key = 'CONNECT_CMD_' + c.jti;
    if (cache.get(key)) return null;
    cache.put(key, '1', 600);
  } finally { lock.releaseLock(); }
  return c;
}

function aceConnectRun_(text) {
  var c = aceConnectOpen_(text);
  if (!c) return aceConnectFail_('BAD_COMMAND', 'คำสั่งจาก ACE Connect ไม่ถูกต้องหรือหมดอายุ กรุณาลองใหม่');
  if (!aceSyncRead_(ACE_SYNC_PROP_).on) return aceConnectFail_('SYNC_OFF', 'ACE-ATD Portal ยังไม่ได้เปิดการส่งข้อมูลไป ACE Connect ให้ Super Admin เปิดในเมนู ย่อลิงก์');
  var action = Object.prototype.hasOwnProperty.call(ACE_CONNECT_ACTIONS_, c.action) ? ACE_CONNECT_ACTIONS_[c.action] : null;
  if (!action) return aceConnectFail_('BAD_COMMAND', 'ACE-ATD Portal รุ่นนี้ไม่รู้จักคำสั่งนี้');
  var client = aceLineAdminClient_({ type: 'ADMIN', key: String(c.sub).slice(2) });
  if (!client) return aceConnectFail_('NO_ACCOUNT', 'บัญชีผู้ดูแลนี้ไม่มีสิทธิ์ใน ACE-ATD Portal แล้ว');
  try { return action(client, c.args || {}); } finally { client.done(); }
}

// What ACE Connect has to store again, in the form of PUT /systems/records. The next hourly run sends the same days once more.
function aceConnectQueueDays_(from, to) {
  var set = ACE_SYNC_SETS_.filter(function(s) { return s.dataset === 'queues'; })[0], out = [];
  // Only the days the hourly run also sends: nothing would keep other days up to date.
  var first = addDaysToKey_(todayKey_(), 1 - ACE_SYNC_DAYS_), last = addDaysToKey_(todayKey_(), set.ahead);
  if (from < first) from = first;
  if (to > last) to = last;
  if (from > to) return out;
  var days = set.read(getDatabase(), from, to);
  for (var d = from; d <= to; d = addDaysToKey_(d, 1)) out.push({ dataset: set.dataset, label: set.label, period: 'day', date: d, columns: set.columns, records: days[d] || [] });
  return out;
}

function aceConnectDate_(value) { return aceSchedValidDate_(value) ? String(value) : ''; }

var ACE_CONNECT_ACTIONS_ = {
  // Everything needed to plan up to seven days, drafts included.
  board: function(client, args) {
    var from = aceConnectDate_(args.from);
    if (!from) return aceConnectFail_('BAD_INPUT', 'วันที่ไม่ถูกต้อง');
    var to = addDaysToKey_(from, 6), base = aceSchedBootstrap(client);
    if (!base.ok) return base;
    var plan = aceGetSchedule(client, from, to, 'ALL', 'ALL');
    if (!plan.ok) return plan;
    return { ok: true, data: {
      from: from, to: to, default_needed: base.data.settings.defaultNeeded,
      can_edit: base.data.permissions.indexOf('sched.edit') >= 0, can_publish: base.data.permissions.indexOf('sched.publish') >= 0,
      rooms: base.data.rooms.filter(function(r) { return r.status === 'ACTIVE'; }).map(function(r) { return { id: r.roomId, name: r.name, team: r.team, start: r.defaultStart, end: r.defaultEnd }; }),
      people: base.data.mcs.map(function(m) { return { id: m.personId, name: m.stgeName, teams: m.teams }; }),
      queues: plan.data.queues.map(function(q) {
        return { id: q.queueId, version: q.version, date: q.businessDate, room_id: q.roomId, room: q.roomName, team: q.team, start: q.startAt.slice(11), end: q.endAt.slice(11),
          next_day: q.startAt.slice(0, 10) > q.businessDate, needed: q.needed, status: q.status, locked: q.locked, note: q.note,
          people: q.assignments.map(function(a) { return { id: a.personId, name: a.stgeName, type: a.type }; }),
          warnings: q.warnings.map(function(w) { return w.person + ': ' + w.message; }) };
      })
    } };
  },
  save_queue: function(client, args) {
    var q = args.queue || {}, before = q.id ? aceSchedQueues_().filter(function(x) { return x.queueId === String(q.id); })[0] : null;
    var res = aceSaveQueue(client, { queueId: String(q.id || ''), version: q.version, businessDate: q.date, roomId: q.room_id, team: before && before.roomId === String(q.room_id) ? before.team : '', start: q.start, end: q.end,
      startNextDay: q.next_day === true, needed: q.needed, note: q.note, people: (Array.isArray(q.people) ? q.people : []).map(function(p) { return { personId: p && p.id, type: p && p.type }; }) });
    if (!res.ok) return res;
    // A draft is not shown to employees, so ACE Connect keeps no copy of it.
    if (!before || before.status !== 'PUBLISHED') return { ok: true, data: { id: res.data.queueId }, updates: [] };
    var updates = aceConnectQueueDays_(q.date, q.date);
    if (before.businessDate !== q.date) updates = updates.concat(aceConnectQueueDays_(before.businessDate, before.businessDate));
    return { ok: true, data: { id: res.data.queueId }, updates: updates };
  },
  cancel_queue: function(client, args) {
    var queue = aceSchedQueues_().filter(function(x) { return x.queueId === String(args.id); })[0];
    if (!queue) return aceConnectFail_('NOT_FOUND', 'ไม่พบคิวนี้');
    var res = aceSetQueueStatus(client, [{ queueId: queue.queueId, version: args.version === undefined ? -1 : args.version }], 'CANCELLED');
    if (!res.ok) return res;
    if (res.data.skipped.length) return aceConnectFail_('CONFLICT', 'ยกเลิกคิวไม่ได้: ' + res.data.skipped[0].reason);
    return { ok: true, data: { id: queue.queueId }, updates: queue.status === 'PUBLISHED' ? aceConnectQueueDays_(queue.businessDate, queue.businessDate) : [] };
  },
  // Publishes the drafts of the week that pass every check, and tells the MCs as the queue page does.
  publish: function(client, args) {
    var from = aceConnectDate_(args.from);
    if (!from) return aceConnectFail_('BAD_INPUT', 'วันที่ไม่ถูกต้อง');
    var to = addDaysToKey_(from, 6), res = acePublishRange(client, from, to, 'ALL');
    if (!res.ok) return res;
    return { ok: true, data: { published: res.data.published, blocked: res.data.blocked.map(function(b) { return b.date + ' ' + b.room + ': ' + b.reasons.join(' · '); }) }, updates: res.data.published ? aceConnectQueueDays_(from, to) : [] };
  },
  // Personal work days of one employee; an empty list goes back to the work days of the team.
  work_days: function(client, args) {
    var admin = isAuthorizedUser_(client, 'Admin'), id = String(args.employee_id || '').trim(), list = Array.isArray(args.work_days) ? args.work_days : null;
    if (!admin) return aceConnectFail_('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้');
    if (!id || !list || !list.every(function(n) { return n === Math.floor(n) && n >= 1 && n <= 7; })) return aceConnectFail_('BAD_INPUT', 'วันทำงานไม่ถูกต้อง');
    var ss = getDatabase(), lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return aceConnectFail_('BUSY', 'ระบบกำลังบันทึกข้อมูลอื่นอยู่ กรุณาลองใหม่');
    try {
      var rows = ss.getSheetByName('vj mc all').getDataRange().getValues(), idx = rosterFieldIndexes_(rows[0]);
      var mine = idx.employeeId < 0 ? [] : rows.slice(1).filter(function(r) { return String(r[idx.employeeId] || '').trim().toUpperCase() === id.toUpperCase(); });
      if (mine.length !== 1) return aceConnectFail_('NOT_FOUND', 'ไม่พบพนักงานคนนี้ หรือมีรหัสซ้ำในทะเบียน');
      var stage = String(mine[0][idx.stgeName] || mine[0][idx.fullName] || '').trim(), days = normalizeWorkDays_(list.join(','));
      saveEmployeeWorkDays_(ss, String(mine[0][idx.employeeId]).trim(), stage, String(mine[0][idx.team] || '').trim(), days, admin.name || admin.username);
      logSystemAction_('Admin', admin.name || admin.username, 'UPDATE_WORK_DAYS', '', 'วันทำงานของ ' + stage + ' (' + id + '): ' + (days || 'ตามทีม') + ' ผ่าน ACE Connect');
    } finally { lock.releaseLock(); }
    return { ok: true, data: { employee_id: id }, updates: [{ dataset: 'employees', label: 'รายชื่อพนักงาน', period: 'current', columns: ACE_SYNC_EMPLOYEE_COLUMNS_, records: aceSyncEmployees_(ss) }] };
  }
};
