/**
 * ============================================================================
 * ACE OPERATIONS HUB V2.1 — Phase 2 module: MC Scheduling, Live Queue & Queue Confirmation
 * Backend Script: AceSchedule.gs (a separate file next to Code.gs and AceHub.gs)
 * ============================================================================
 *
 * Rules this module follows (Master Prompt sections 1, 4, 7, 19 and QA19–QA28):
 * - It never renames, rewrites or deletes an existing sheet, column, function or trigger.
 *   It only adds its own ACE_* sheets and reads the roster, leaves, holidays, work days,
 *   attendance scans and imported KPI read-only.
 * - Everything is behind its own feature flag (ACE_HUB_FLAGS.sched). With the flag off the
 *   page adds nothing and every RPC answers FEATURE_DISABLED.
 * - Every write runs under a script lock, re-checks conflicts on the server and checks the
 *   row version, so two admins editing at once can never double book (QA21).
 * - Nothing is deleted: removed or replaced assignments keep their row with a status, and
 *   confirmations are undone with a reason, never erased (QA22, QA26).
 * - Suggestions are only proposals: nothing is written until an admin applies them (QA37).
 * - No pay, hiring or penalty decision is made here.
 *
 * Owner setup (once): in the Apps Script editor choose aceSetupSchedule and press Run.
 * Rollback: run aceDisableSchedule (the page disappears; the sheets stay untouched).
 */

/* ------------------------------ Constants ------------------------------ */

var ACE_SCHED_VERSION = '1.1.0';
var ACE_SCHED_SETTINGS_KEY = 'ACE_SCHED_SETTINGS';
var ACE_SCHED_SHEETS = {
  ROOMS: 'ACE_ROOMS',
  QUEUES: 'ACE_QUEUES',
  ASSIGNMENTS: 'ACE_QUEUE_ASSIGNMENTS',
  CONFIRMATIONS: 'ACE_QUEUE_CONFIRMATIONS',
  LOCKS: 'ACE_PERIOD_LOCKS'
};
var ACE_SCHED_HEADERS = {
  ACE_ROOMS: ['RoomID', 'Name', 'Team', 'Capacity', 'DefaultStart', 'DefaultEnd', 'Status', 'Version', 'Note', 'UpdatedAt', 'UpdatedBy'],
  ACE_QUEUES: ['QueueID', 'BusinessDate', 'RoomID', 'RoomName', 'Team', 'StartAt', 'EndAt', 'Needed', 'Status', 'Version', 'Note',
    'CreatedAt', 'CreatedBy', 'UpdatedAt', 'UpdatedBy'],
  ACE_QUEUE_ASSIGNMENTS: ['AssignmentID', 'QueueID', 'PersonID', 'StageName', 'Team', 'Type', 'ReplacesID', 'Status', 'Reason',
    'CreatedAt', 'CreatedBy', 'UpdatedAt', 'UpdatedBy'],
  ACE_QUEUE_CONFIRMATIONS: ['ConfirmID', 'AssignmentID', 'QueueID', 'PersonID', 'StageName', 'BusinessDate', 'Team', 'ScanState', 'KpiState',
    'Result', 'Reason', 'EvidenceRef', 'Status', 'At', 'By', 'UndoneAt', 'UndoneBy', 'UndoReason'],
  ACE_PERIOD_LOCKS: ['LockID', 'Period', 'Team', 'Status', 'LockedAt', 'LockedBy', 'ReopenedAt', 'ReopenedBy', 'Reason']
};
var ACE_SCHED_DEFAULT_SETTINGS = {
  minBreakMinutes: 0,      // queues of one MC must be at least this far apart; 0 = back to back is fine (QA20)
  allowCrossTeam: true,    // suggestion may pick an MC of another team (with a lower score)
  maxMinutesPerDay: 0,     // hard cap per MC per business date for suggestions; 0 = no cap
  requireScan: true,       // confirmation needs a fingerprint scan on the business date, else a reason
  requireKpi: false,       // confirmation needs imported KPI for the MC on the date, else a reason
  defaultNeeded: 1         // MCs needed per queue when a new queue is created
};
var ACE_SCHED_TYPES = { FIXED: 'MC ประจำ', SPARE: 'MC สำรอง', REPLACEMENT: 'MC แทน' };

function aceSchedInit_() { aceHubRegisterHeaders_(ACE_SCHED_HEADERS); }

function aceSchedRun_(clientUser, permission, fn) {
  aceSchedInit_();
  return aceHubRun_(clientUser, permission, fn, { flag: 'sched' });
}

function aceSchedSettings_() {
  var saved = aceHubReadJsonProp_(ACE_SCHED_SETTINGS_KEY, {});
  var s = JSON.parse(JSON.stringify(ACE_SCHED_DEFAULT_SETTINGS));
  Object.keys(s).forEach(function(k) {
    if (saved[k] === undefined || saved[k] === null) return;
    if (typeof s[k] === 'boolean') s[k] = saved[k] === true;
    else { var n = Number(saved[k]); if (isFinite(n) && n >= 0) s[k] = n; }
  });
  return s;
}

/* ============================ PURE FUNCTIONS ============================
 * Nothing until "END PURE" touches Apps Script services; tests/ace-schedule.test.js runs
 * them in Node with the acceptance cases QA19, QA20, QA22 and QA23.
 * ====================================================================== */

// "yyyy-MM-dd HH:mm" → minutes since 1970-01-01 (no time zone: all times are Bangkok wall clock).
function aceSchedMinutes_(text) {
  var m = String(text || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 60000) + (+m[4]) * 60 + (+m[5]);
}

function aceSchedAddDays_(dateKey, days) {
  var m = String(dateKey).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

function aceSchedValidTime_(t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || '')); }
function aceSchedValidDate_(d) { return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(d || '')); }

// Start/end of a queue from its business date and clock times. An end at or before the start
// is on the next calendar day (overnight queue); startNextDay moves a queue that starts after
// midnight to the next calendar day while it keeps its business date (Master Prompt 4.4).
function aceSchedQueueTimes_(businessDate, start, end, startNextDay) {
  if (!aceSchedValidDate_(businessDate) || !aceSchedValidTime_(start) || !aceSchedValidTime_(end)) return null;
  var startDate = startNextDay ? aceSchedAddDays_(businessDate, 1) : businessDate;
  var endDate = end <= start ? aceSchedAddDays_(startDate, 1) : startDate;
  return { startAt: startDate + ' ' + start, endAt: endDate + ' ' + end };
}

// Overlap rule startA < endB AND startB < endA; with a break rule the gap must be ≥ breakMin.
function aceSchedOverlaps_(aStart, aEnd, bStart, bEnd, breakMin) {
  var as = aceSchedMinutes_(aStart), ae = aceSchedMinutes_(aEnd), bs = aceSchedMinutes_(bStart), be = aceSchedMinutes_(bEnd);
  if ([as, ae, bs, be].some(function(v) { return v === null; })) return false;
  var gap = Number(breakMin) || 0;
  return as < be + gap && bs < ae + gap;
}

function aceSchedDuration_(startAt, endAt) {
  var s = aceSchedMinutes_(startAt), e = aceSchedMinutes_(endAt);
  return s === null || e === null ? 0 : Math.max(0, e - s);
}

// Conflicts of one person on one queue. ctx: assignments (active, with startAt/endAt/queueId),
// queues (same room, not cancelled), room, breakMin, availability {state, reason}, locked.
// Returns [{code, severity, message}] — ERROR blocks a save, WARN only informs.
function aceSchedConflicts_(cand, ctx) {
  var out = [];
  var c = ctx || {};
  if (c.locked) out.push({ code: 'PERIOD_LOCKED', severity: 'ERROR', message: 'งวดของวันนี้ปิดแล้ว ต้องขอเปิดงวดก่อนแก้ไข' });
  if (c.room && String(c.room.status || 'ACTIVE') !== 'ACTIVE') out.push({ code: 'ROOM_CLOSED', severity: 'ERROR', message: 'ห้อง ' + c.room.name + ' ปิดใช้งานอยู่' });
  if (c.room && cand.startAt && cand.endAt) {
    var cap = Math.max(1, Number(c.room.capacity) || 1);
    var same = (c.queues || []).filter(function(q) {
      return q.queueId !== cand.queueId && q.roomId === cand.roomId && String(q.status) !== 'CANCELLED' && aceSchedOverlaps_(cand.startAt, cand.endAt, q.startAt, q.endAt, 0);
    });
    if (same.length >= cap) out.push({ code: 'ROOM_FULL', severity: 'ERROR', message: 'ห้อง ' + c.room.name + ' มีคิวช่วงนี้ครบความจุ ' + cap + ' คิวแล้ว (' + same.map(function(q) { return q.startAt.slice(11) + '–' + q.endAt.slice(11); }).join(', ') + ')' });
  }
  if (cand.personId) {
    var gap = Number(c.breakMin) || 0;
    (c.assignments || []).forEach(function(a) {
      if (a.personId !== cand.personId || a.assignmentId === cand.excludeAssignmentId) return;
      if (a.queueId === cand.queueId) { out.push({ code: 'ALREADY_ASSIGNED', severity: 'ERROR', message: 'อยู่ในคิวนี้แล้ว' }); return; }
      if (aceSchedOverlaps_(cand.startAt, cand.endAt, a.startAt, a.endAt, 0)) {
        out.push({ code: 'PERSON_OVERLAP', severity: 'ERROR', message: 'มีคิวซ้อน ' + (a.roomName || a.roomId || '') + ' ' + a.startAt.slice(5) + '–' + a.endAt.slice(11) });
      } else if (gap > 0 && aceSchedOverlaps_(cand.startAt, cand.endAt, a.startAt, a.endAt, gap)) {
        out.push({ code: 'BREAK_TOO_SHORT', severity: 'ERROR', message: 'เวลาพักระหว่างคิวไม่ถึง ' + gap + ' นาที (' + (a.roomName || '') + ' ' + a.startAt.slice(11) + '–' + a.endAt.slice(11) + ')' });
      }
    });
    var av = c.availability || {};
    if (av.state === 'LEAVE') out.push({ code: 'ON_LEAVE', severity: 'ERROR', message: 'ลาทั้งวัน' + (av.reason ? ' (' + av.reason + ')' : '') });
    else if (av.state === 'HALF_LEAVE') out.push({ code: 'HALF_LEAVE', severity: 'WARN', message: 'ลาครึ่งวัน' + (av.reason ? ' (' + av.reason + ')' : '') });
    else if (av.state === 'HOLIDAY') out.push({ code: 'HOLIDAY', severity: 'WARN', message: 'ตรงกับวันหยุด' + (av.reason ? ' ' + av.reason : '') });
    else if (av.state === 'DAY_OFF') out.push({ code: 'DAY_OFF', severity: 'WARN', message: 'ไม่ใช่วันทำงานปกติของคนนี้' });
    else if (av.state === 'NOT_STARTED') out.push({ code: 'NOT_STARTED', severity: 'ERROR', message: 'ยังไม่ถึงวันเริ่มงาน' });
  }
  return out;
}

function aceSchedHasError_(conflicts) { return (conflicts || []).some(function(c) { return c.severity === 'ERROR'; }); }

// Greedy suggestion for open seats (QA23). slots: [{queueId, businessDate, startAt, endAt, roomId, roomName, team, missing}],
// people: [{personId, stgeName, teams:[], availability:{date:{state, reason}}}], existing: active assignments,
// history: {personId|roomId: count}, opts: {breakMin, allowCrossTeam, maxMinutesPerDay}.
// Returns {assignments:[{queueId, personId, stgeName, reasons:[]}], unassigned:[{queueId, seat, reasons:[]}]}.
function aceSchedSuggest_(slots, people, existing, history, opts) {
  var o = opts || {};
  var taken = (existing || []).slice();
  var minutesByPerson = {}, minutesByPersonDay = {};
  taken.forEach(function(a) {
    var d = aceSchedDuration_(a.startAt, a.endAt);
    minutesByPerson[a.personId] = (minutesByPerson[a.personId] || 0) + d;
    var k = a.personId + '|' + a.businessDate;
    minutesByPersonDay[k] = (minutesByPersonDay[k] || 0) + d;
  });
  var result = { assignments: [], unassigned: [] };
  var ordered = (slots || []).slice().sort(function(a, b) { return a.startAt < b.startAt ? -1 : a.startAt > b.startAt ? 1 : (a.queueId < b.queueId ? -1 : 1); });
  ordered.forEach(function(slot) {
    for (var seat = 1; seat <= (slot.missing || 0); seat++) {
      var rejects = {};
      var reject = function(code) { rejects[code] = (rejects[code] || 0) + 1; };
      var dur = aceSchedDuration_(slot.startAt, slot.endAt);
      var options = [];
      people.forEach(function(p) {
        var av = (p.availability || {})[slot.businessDate] || { state: 'AVAILABLE' };
        if (av.state === 'LEAVE' || av.state === 'NOT_STARTED') { reject('ลา/ยังไม่เริ่มงาน'); return; }
        if (av.state === 'DAY_OFF' || av.state === 'HOLIDAY') { reject('วันหยุดของคนนั้น'); return; }
        var teamMatch = !slot.team || (p.teams || []).some(function(t) { return String(t).toLowerCase() === String(slot.team).toLowerCase(); });
        if (!teamMatch && !o.allowCrossTeam) { reject('ไม่ได้อยู่ทีมนี้'); return; }
        var clash = taken.some(function(a) {
          return a.personId === p.personId && (a.queueId === slot.queueId || aceSchedOverlaps_(slot.startAt, slot.endAt, a.startAt, a.endAt, o.breakMin || 0));
        });
        if (clash) { reject('มีคิวชน/เวลาพักไม่พอ'); return; }
        var dayKey = p.personId + '|' + slot.businessDate;
        if (o.maxMinutesPerDay > 0 && (minutesByPersonDay[dayKey] || 0) + dur > o.maxMinutesPerDay) { reject('ชั่วโมงต่อวันเกินกำหนด'); return; }
        var hist = (history || {})[p.personId + '|' + slot.roomId] || 0;
        var load = minutesByPerson[p.personId] || 0;
        var score = load + (teamMatch ? 0 : 480) + (av.state === 'HALF_LEAVE' ? 180 : 0) - Math.min(hist, 10) * 15;
        options.push({ p: p, score: score, load: load, teamMatch: teamMatch, hist: hist, half: av.state === 'HALF_LEAVE' });
      });
      options.sort(function(a, b) { return a.score - b.score || (a.p.stgeName < b.p.stgeName ? -1 : 1); });
      var best = options[0];
      if (!best) {
        var why = Object.keys(rejects).map(function(k) { return k + ' ' + rejects[k] + ' คน'; });
        result.unassigned.push({ queueId: slot.queueId, seat: seat, businessDate: slot.businessDate, startAt: slot.startAt, endAt: slot.endAt, roomName: slot.roomName,
          reasons: why.length ? why : ['ยังไม่มีรายชื่อ MC'] });
        continue;
      }
      var reasons = ['ว่างช่วง ' + slot.startAt.slice(11) + '–' + slot.endAt.slice(11) + ' ไม่มีคิวชน'];
      reasons.push(best.teamMatch ? 'อยู่ทีม ' + (slot.team || '-') : 'ข้ามทีม (ไม่มีคนในทีมที่ว่างและเหมาะกว่า)');
      reasons.push('ภาระงานในช่วงนี้ ' + Math.round(best.load / 6) / 10 + ' ชม.' + (options.length > 1 ? ' (น้อยที่สุดจาก ' + options.length + ' คนที่ว่าง)' : ''));
      if (best.hist) reasons.push('เคยทำห้องนี้ ' + best.hist + ' ครั้ง');
      if (best.half) reasons.push('ลาครึ่งวัน ตรวจเวลาอีกครั้ง');
      var a = { queueId: slot.queueId, personId: best.p.personId, stgeName: best.p.stgeName, businessDate: slot.businessDate, startAt: slot.startAt, endAt: slot.endAt, roomId: slot.roomId, reasons: reasons };
      result.assignments.push(a);
      taken.push(a);
      minutesByPerson[best.p.personId] = (minutesByPerson[best.p.personId] || 0) + dur;
      var dk = best.p.personId + '|' + slot.businessDate;
      minutesByPersonDay[dk] = (minutesByPersonDay[dk] || 0) + dur;
    }
  });
  return result;
}

// Confirmation state of one assignment (Master Prompt 7): scan / KPI completeness and rules.
function aceSchedConfirmState_(row, opts) {
  var o = opts || {};
  if (row.confirmed) return row.confirmed.result === 'EXCEPTION' ? 'EXCEPTION_OK' : 'CONFIRMED';
  if (row.businessDate > o.today) return 'FUTURE';
  var missing = [];
  if (o.requireScan && row.scanState !== 'OK') missing.push('SCAN');
  if (o.requireKpi && row.kpiState !== 'OK') missing.push('KPI');
  return missing.length ? 'NEEDS_REASON' : 'READY';
}

// Plan of queues by home team (จัดคิวอัตโนมัติตามทีมประจำ). entries: [{date, team, personId, stgeName,
// state: AVAILABLE|HALF_LEAVE|LEAVE, reason}] in priority order (a person's main team first).
// teamSetup: {teamLower: {team, roomId, roomName, start, end, skipReason}}. existingQueues: queues that
// are not cancelled; a team that already has a queue on a date is left alone, so running it again only
// fills the missing days. existingActive: active assignments with times. opts: {breakMin, isLocked(date, team)}.
// A person on leave keeps an open seat in the queue (to be filled by a replacement); a person whose
// queue would overlap another queue of theirs is dropped from it and reported.
function aceSchedPlanHome_(entries, teamSetup, existingQueues, existingActive, opts) {
  var o = opts || {};
  var has = {};
  (existingQueues || []).forEach(function(q) { if (String(q.status) !== 'CANCELLED') has[q.businessDate + '|' + String(q.team || '').toLowerCase()] = true; });
  var taken = (existingActive || []).slice();
  var plans = {}, keys = [], dropped = [];
  var list = (entries || []).map(function(e, i) { return { e: e, i: i }; }).sort(function(a, b) { return a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.i - b.i; });
  list.forEach(function(x) {
    var e = x.e;
    var tl = String(e.team || '').toLowerCase();
    if (!tl || !aceSchedValidDate_(e.date)) return;
    var key = e.date + '|' + tl;
    var p = plans[key];
    if (!p) {
      var setup = (teamSetup || {})[tl] || { team: e.team };
      var times = setup.skipReason ? null : aceSchedQueueTimes_(e.date, setup.start, setup.end, false);
      var reason = '';
      if (has[key]) reason = 'มีคิวของทีมนี้ในวันนี้แล้ว (ไม่แตะคิวเดิม)';
      else if (o.isLocked && o.isLocked(e.date, setup.team || e.team)) reason = 'งวดปิดแล้ว';
      else if (setup.skipReason) reason = setup.skipReason;
      else if (!times) reason = 'เวลาเริ่ม/เลิกของทีมไม่ถูกต้อง';
      p = plans[key] = { date: e.date, team: setup.team || e.team, roomId: setup.roomId || '', roomName: setup.roomName || setup.team || e.team, newRoom: !setup.roomId,
        startAt: times ? times.startAt : '', endAt: times ? times.endAt : '', action: reason ? 'SKIP' : 'CREATE', reason: reason, people: [], leave: [] };
      keys.push(key);
    }
    var dup = p.people.concat(p.leave).some(function(y) { return y.personId === e.personId; });
    if (dup) return;
    if (e.state === 'LEAVE') { p.leave.push({ personId: e.personId, stgeName: e.stgeName, reason: e.reason || '' }); return; }
    if (p.action === 'CREATE') {
      var clash = taken.filter(function(a) { return a.personId === e.personId && aceSchedOverlaps_(p.startAt, p.endAt, a.startAt, a.endAt, o.breakMin || 0); })[0];
      if (clash) {
        dropped.push({ date: e.date, team: p.team, personId: e.personId, stgeName: e.stgeName, reason: 'ชนกับคิว ' + (clash.team || clash.roomName || '') + ' ' + String(clash.startAt).slice(11) + '–' + String(clash.endAt).slice(11) });
        return;
      }
      taken.push({ personId: e.personId, startAt: p.startAt, endAt: p.endAt, team: p.team, roomName: p.roomName, businessDate: e.date });
    }
    p.people.push({ personId: e.personId, stgeName: e.stgeName, half: e.state === 'HALF_LEAVE', reason: e.reason || '' });
  });
  var out = keys.map(function(k) { return plans[k]; }).filter(function(p) { return p.people.length || p.leave.length; });
  out.forEach(function(p) { p.needed = Math.max(1, p.people.length + p.leave.length); });
  out.sort(function(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.team).localeCompare(String(b.team)); });
  return { plans: out, dropped: dropped };
}

/* ================================ END PURE ================================ */

/* ------------------------------ Data access ------------------------------ */

function aceSchedRooms_() {
  return aceHubReadObjects_(ACE_SCHED_SHEETS.ROOMS).map(function(r) {
    return { roomId: String(r.RoomID), name: String(r.Name || ''), team: String(r.Team || '').trim(), capacity: Math.max(1, Number(r.Capacity) || 1),
      defaultStart: aceSchedTimeText_(r.DefaultStart), defaultEnd: aceSchedTimeText_(r.DefaultEnd), status: String(r.Status || 'ACTIVE'), version: Number(r.Version) || 1, note: String(r.Note || '') };
  }).filter(function(r) { return r.roomId; });
}

function aceSchedTimeText_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, ACE_HUB_TZ, 'HH:mm');
  var t = String(v || '').trim().replace(/^'/, '');
  return /^\d{1,2}:\d{2}/.test(t) ? ('0' + t).slice(-5) : '';
}

function aceSchedStamp_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, ACE_HUB_TZ, 'yyyy-MM-dd HH:mm');
  return String(v || '').replace(/^'/, '').slice(0, 16);
}

function aceSchedQueues_() {
  return aceHubReadObjects_(ACE_SCHED_SHEETS.QUEUES).map(function(q) {
    return { queueId: String(q.QueueID), businessDate: aceHubDateKey_(q.BusinessDate), roomId: String(q.RoomID || ''), roomName: String(q.RoomName || ''), team: String(q.Team || '').trim(),
      startAt: aceSchedStamp_(q.StartAt), endAt: aceSchedStamp_(q.EndAt), needed: Math.max(1, Number(q.Needed) || 1), status: String(q.Status || 'DRAFT'),
      version: Number(q.Version) || 1, note: String(q.Note || ''), updatedAt: String(q.UpdatedAt || ''), updatedBy: String(q.UpdatedBy || '') };
  }).filter(function(q) { return q.queueId; });
}

function aceSchedAssignmentsAll_() {
  return aceHubReadObjects_(ACE_SCHED_SHEETS.ASSIGNMENTS).map(function(a) {
    return { assignmentId: String(a.AssignmentID), queueId: String(a.QueueID), personId: String(a.PersonID || ''), stgeName: String(a.StageName || ''), team: String(a.Team || ''),
      type: String(a.Type || 'FIXED'), replacesId: String(a.ReplacesID || ''), status: String(a.Status || 'ACTIVE'), reason: String(a.Reason || ''),
      createdAt: String(a.CreatedAt || ''), createdBy: String(a.CreatedBy || ''), updatedAt: String(a.UpdatedAt || ''), updatedBy: String(a.UpdatedBy || '') };
  }).filter(function(a) { return a.assignmentId; });
}

// Active assignments joined with their queue times (cancelled queues ignored).
function aceSchedActiveJoined_(queues, assignments) {
  var byId = {};
  queues.forEach(function(q) { byId[q.queueId] = q; });
  return assignments.filter(function(a) { return a.status === 'ACTIVE' && byId[a.queueId] && byId[a.queueId].status !== 'CANCELLED'; }).map(function(a) {
    var q = byId[a.queueId];
    return { assignmentId: a.assignmentId, queueId: a.queueId, personId: a.personId, stgeName: a.stgeName, type: a.type, startAt: q.startAt, endAt: q.endAt,
      roomId: q.roomId, roomName: q.roomName, businessDate: q.businessDate, team: q.team };
  });
}

function aceSchedLocks_() {
  return aceHubReadObjects_(ACE_SCHED_SHEETS.LOCKS).map(function(l) {
    var p = l.Period instanceof Date ? Utilities.formatDate(l.Period, ACE_HUB_TZ, 'yyyy-MM') : String(l.Period || '').replace(/^'/, '').slice(0, 7);
    return { lockId: String(l.LockID), period: p, team: String(l.Team || 'ALL'), status: String(l.Status || ''), lockedAt: String(l.LockedAt || ''), lockedBy: String(l.LockedBy || ''),
      reopenedAt: String(l.ReopenedAt || ''), reopenedBy: String(l.ReopenedBy || ''), reason: String(l.Reason || '') };
  }).filter(function(l) { return l.lockId; });
}

function aceSchedIsLocked_(locks, date, team) {
  var period = String(date || '').slice(0, 7);
  return locks.some(function(l) { return l.status === 'LOCKED' && l.period === period && (l.team === 'ALL' || String(l.team).toLowerCase() === String(team || '').toLowerCase()); });
}

// MCs from the existing roster ('vj mc all'): role MC or team MC, one person per stage name
// across teams (same rule as the monthly work grid). Read-only.
function aceSchedMcPeople_(ss) {
  var groups = {}, order = [];
  aceHubPeople_(ss).forEach(function(p) {
    var isMc = String(p.role || '').toUpperCase() === 'MC' || String(p.team || '').toUpperCase() === 'MC';
    if (!isMc || p.resigned) return;
    var key = String(p.stgeName || '').trim().toLowerCase();
    if (!key) return;
    if (!groups[key]) { groups[key] = { personId: '', stgeName: String(p.stgeName).trim(), teams: [], employeeIds: [], members: [], startDate: p.startDate || '' }; order.push(key); }
    var g = groups[key];
    g.members.push(p);
    if (p.employeeId && g.employeeIds.indexOf(p.employeeId) < 0) g.employeeIds.push(p.employeeId);
    if (p.team && p.team.toUpperCase() !== 'MC' && g.teams.indexOf(p.team) < 0) g.teams.push(p.team);
    if (p.startDate && (!g.startDate || p.startDate < g.startDate)) g.startDate = p.startDate;
  });
  return order.map(function(k) {
    var g = groups[k];
    g.personId = g.employeeIds.length ? 'MC:' + g.employeeIds.slice().sort()[0] : 'MC:N:' + k;
    return g;
  }).sort(function(a, b) { return a.stgeName.localeCompare(b.stgeName); });
}

// Availability per MC per date: approved leave, work days (Shift_Settings / Employee_Schedules), holidays.
function aceSchedAvailability_(ss, people, dates) {
  var ctx = leaveContext_(ss);
  var leaves = readLeaves_(ss).filter(function(l) { return l.status === 'Approved'; });
  var out = {};
  people.forEach(function(g) {
    var map = {};
    var member = g.members[0];
    var workDays = resolveWorkDays_(member, ctx.teamMap, ctx.scheduleMap).split(',');
    // Someone with two home teams is off only when both have a holiday.
    var homes = g.teams && g.teams.length ? g.teams : [member.team];
    var mine = leaves.filter(function(l) { return g.members.some(function(m) { return leaveBelongsTo_(l, m); }); });
    dates.forEach(function(date) {
      var st = { state: 'AVAILABLE', reason: '' };
      if (g.startDate && date < g.startDate) st = { state: 'NOT_STARTED', reason: '' };
      else {
        var lv = mine.filter(function(l) { return l.startDate <= date && l.endDate >= date; })[0];
        if (lv) st = { state: lv.portion === 'FULL' ? 'LEAVE' : 'HALF_LEAVE', reason: lv.typeLabel };
        else if (homes.every(function(t) { return ctx.isHoliday(date, t); }) || aceSchedMcHoliday_(ctx, g, date)) st = { state: 'HOLIDAY', reason: (ctx.isHoliday(date, homes[0]) || aceSchedMcHoliday_(ctx, g, date)).name };
        else if (workDays.indexOf(String(isoWeekday_(date))) < 0) st = { state: 'DAY_OFF', reason: '' };
      }
      map[date] = st;
    });
    out[g.personId] = map;
  });
  return out;
}

// Holiday set for the "MC" team, for someone who is on it.
function aceSchedMcHoliday_(ctx, g, date) {
  return g.members.some(function(m) { return String(m.team || '').toUpperCase() === 'MC'; }) ? ctx.isHoliday(date, 'MC') : null;
}

function aceSchedDates_(from, to) {
  var out = [];
  for (var d = from; d <= to && out.length < 400; d = aceSchedAddDays_(d, 1)) out.push(d);
  return out;
}

function aceSchedValidRange_(from, to, maxDays) {
  if (!aceSchedValidDate_(from) || !aceSchedValidDate_(to) || to < from) return 'ช่วงวันที่ไม่ถูกต้อง';
  if (aceSchedDates_(from, to).length > (maxDays || 62)) return 'เลือกช่วงได้ไม่เกิน ' + (maxDays || 62) + ' วัน';
  return '';
}

function aceSchedNewId_(prefix) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase(); }

function aceSchedWithLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return aceHubFail_('BUSY', 'มีผู้อื่นกำลังบันทึกตารางอยู่ กรุณาลองใหม่อีกครั้ง');
  try { return fn(); } finally { lock.releaseLock(); }
}

// Everything the conflict check needs, read once per request.
function aceSchedContext_(ss) {
  var queues = aceSchedQueues_();
  var all = aceSchedAssignmentsAll_();
  return { ss: ss, queues: queues, assignments: all, active: aceSchedActiveJoined_(queues, all), rooms: aceSchedRooms_(), locks: aceSchedLocks_(), settings: aceSchedSettings_() };
}

function aceSchedConflictsFor_(ctx, queue, personId, excludeAssignmentId, availabilityMap) {
  var room = ctx.rooms.filter(function(r) { return r.roomId === queue.roomId; })[0] || null;
  var av = personId && availabilityMap && availabilityMap[personId] ? availabilityMap[personId][queue.businessDate] : null;
  return aceSchedConflicts_({ queueId: queue.queueId, roomId: queue.roomId, startAt: queue.startAt, endAt: queue.endAt, personId: personId || '', excludeAssignmentId: excludeAssignmentId || '' }, {
    assignments: ctx.active, queues: ctx.queues, room: room, breakMin: ctx.settings.minBreakMinutes, availability: av, locked: aceSchedIsLocked_(ctx.locks, queue.businessDate, queue.team)
  });
}

/* ------------------------------ Bootstrap ------------------------------ */

function aceSchedBootstrap(clientUser) {
  return aceSchedRun_(clientUser, 'sched.view', function(session) {
    var ss = getDatabase();
    var teams = {};
    aceHubPeople_(ss).forEach(function(p) { if (p.team && !p.resigned) teams[p.team] = true; });
    return {
      enabled: true, version: ACE_SCHED_VERSION, today: todayKey_(), permissions: aceHubPermissionsFor_(session),
      teams: Object.keys(teams).sort(), rooms: aceSchedRooms_(),
      mcs: aceSchedMcPeople_(ss).map(function(g) { return { personId: g.personId, stgeName: g.stgeName, teams: g.teams }; }),
      settings: aceSchedSettings_(), types: ACE_SCHED_TYPES, flags: aceHubFlags_()
    };
  });
}

/* --------------------------------- Rooms --------------------------------- */

function aceSaveRoom(clientUser, input) {
  return aceSchedRun_(clientUser, 'sched.edit', function(session, cid) {
    var r = input || {};
    var name = String(r.name || '').trim().slice(0, 60);
    if (!name) return aceHubFail_('BAD_INPUT', 'กรุณาระบุชื่อห้อง');
    var cap = Math.round(Number(r.capacity));
    if (!(cap >= 1 && cap <= 50)) return aceHubFail_('BAD_INPUT', 'ความจุต้องเป็น 1–50 คิวพร้อมกัน');
    if (r.defaultStart && !aceSchedValidTime_(r.defaultStart)) return aceHubFail_('BAD_INPUT', 'เวลาเริ่มไม่ถูกต้อง (HH:mm)');
    if (r.defaultEnd && !aceSchedValidTime_(r.defaultEnd)) return aceHubFail_('BAD_INPUT', 'เวลาสิ้นสุดไม่ถูกต้อง (HH:mm)');
    return aceSchedWithLock_(function() {
      var rooms = aceSchedRooms_();
      var dup = rooms.filter(function(x) { return x.name.toLowerCase() === name.toLowerCase() && x.roomId !== r.roomId; })[0];
      if (dup) return aceHubFail_('DUPLICATE', 'มีห้องชื่อนี้แล้ว');
      var now = nowText_();
      if (r.roomId) {
        var cur = rooms.filter(function(x) { return x.roomId === r.roomId; })[0];
        if (!cur) return aceHubFail_('NOT_FOUND', 'ไม่พบห้อง');
        if (Number(r.version) !== cur.version) return aceHubFail_('STALE_VERSION', 'ห้องนี้ถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่');
        aceHubUpdateById_(ACE_SCHED_SHEETS.ROOMS, 'RoomID', cur.roomId, { Name: name, Team: String(r.team || '').trim(), Capacity: cap, DefaultStart: r.defaultStart || '', DefaultEnd: r.defaultEnd || '',
          Status: r.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE', Version: cur.version + 1, Note: String(r.note || '').slice(0, 200), UpdatedAt: now, UpdatedBy: session.username });
        aceHubAudit_(session, 'ROOM_UPDATE', 'Room', cur.roomId, { before: cur, after: { name: name, capacity: cap, status: r.status } }, cid);
        return { roomId: cur.roomId };
      }
      var id = aceSchedNewId_('RM');
      aceHubAppendRows_(ACE_SCHED_SHEETS.ROOMS, [{ RoomID: id, Name: name, Team: String(r.team || '').trim(), Capacity: cap, DefaultStart: r.defaultStart || '', DefaultEnd: r.defaultEnd || '',
        Status: 'ACTIVE', Version: 1, Note: String(r.note || '').slice(0, 200), UpdatedAt: now, UpdatedBy: session.username }]);
      aceHubAudit_(session, 'ROOM_CREATE', 'Room', id, { name: name, capacity: cap }, cid);
      return { roomId: id };
    });
  });
}

/* -------------------------------- Schedule -------------------------------- */

function aceSchedDisplayStatus_(q, rows, locked, today) {
  if (q.status === 'CANCELLED') return 'CANCELLED';
  if (locked) return 'LOCKED';
  if (q.status === 'DRAFT') return 'DRAFT';
  if (q.businessDate > today) return 'PUBLISHED';
  if (rows.length && rows.every(function(r) { return r.state === 'CONFIRMED' || r.state === 'EXCEPTION_OK'; })) return 'CONFIRMED';
  if (rows.some(function(r) { return r.state === 'NEEDS_REASON'; })) return 'REVIEW';
  return 'WORKED';
}

function aceGetSchedule(clientUser, from, to, team, roomId) {
  return aceSchedRun_(clientUser, 'sched.view', function() {
    var bad = aceSchedValidRange_(from, to, 62);
    if (bad) return aceHubFail_('BAD_INPUT', bad);
    var ss = getDatabase();
    var ctx = aceSchedContext_(ss);
    var teamF = String(team || 'ALL'), roomF = String(roomId || 'ALL');
    var queues = ctx.queues.filter(function(q) {
      return q.businessDate >= from && q.businessDate <= to && q.status !== 'CANCELLED' &&
        (teamF === 'ALL' || q.team.toLowerCase() === teamF.toLowerCase()) && (roomF === 'ALL' || q.roomId === roomF);
    });
    var mcs = aceSchedMcPeople_(ss);
    var avail = aceSchedAvailability_(ss, mcs, aceSchedDates_(from, to));
    var conf = aceSchedConfirmIndex_();
    var today = todayKey_();
    var settings = ctx.settings;
    var evidence = aceSchedEvidence_(ss, from, to);
    var out = queues.map(function(q) {
      var asg = ctx.assignments.filter(function(a) { return a.queueId === q.queueId; });
      var active = asg.filter(function(a) { return a.status === 'ACTIVE'; });
      var rows = active.map(function(a) {
        var row = aceSchedEvidenceRow_(a, q, evidence, conf[a.assignmentId]);
        row.state = aceSchedConfirmState_(row, { today: today, requireScan: settings.requireScan, requireKpi: settings.requireKpi });
        return row;
      });
      var locked = aceSchedIsLocked_(ctx.locks, q.businessDate, q.team);
      var warnings = [];
      active.forEach(function(a) {
        aceSchedConflictsFor_(ctx, q, a.personId, a.assignmentId, avail).forEach(function(c) { if (c.code !== 'PERIOD_LOCKED') warnings.push({ assignmentId: a.assignmentId, personId: a.personId, person: a.stgeName, code: c.code, severity: c.severity, message: c.message }); });
      });
      return { queueId: q.queueId, businessDate: q.businessDate, roomId: q.roomId, roomName: q.roomName, team: q.team, startAt: q.startAt, endAt: q.endAt, needed: q.needed,
        status: q.status, displayStatus: aceSchedDisplayStatus_(q, rows, locked, today), version: q.version, note: q.note, locked: locked,
        assignments: active.map(function(a) { return { assignmentId: a.assignmentId, personId: a.personId, stgeName: a.stgeName, type: a.type, replacesId: a.replacesId, state: (rows.filter(function(r) { return r.assignmentId === a.assignmentId; })[0] || {}).state }; }),
        history: asg.filter(function(a) { return a.status !== 'ACTIVE'; }).map(function(a) { return { assignmentId: a.assignmentId, stgeName: a.stgeName, type: a.type, status: a.status, reason: a.reason, updatedAt: a.updatedAt, updatedBy: a.updatedBy }; }),
        open: Math.max(0, q.needed - active.length), warnings: warnings };
    }).sort(function(a, b) { return a.startAt < b.startAt ? -1 : a.startAt > b.startAt ? 1 : a.roomName.localeCompare(b.roomName); });
    return { from: from, to: to, queues: out, availability: avail, locks: ctx.locks.filter(function(l) { return l.status === 'LOCKED'; }) };
  });
}

// Normalizes queue input from the page and validates it.
function aceSchedQueueFromInput_(ctx, input) {
  var q = input || {};
  var room = ctx.rooms.filter(function(r) { return r.roomId === String(q.roomId || ''); })[0];
  if (!room) return aceHubFail_('BAD_INPUT', 'เลือกห้อง');
  var times = aceSchedQueueTimes_(String(q.businessDate || ''), String(q.start || ''), String(q.end || ''), q.startNextDay === true);
  if (!times) return aceHubFail_('BAD_INPUT', 'วันที่หรือเวลาไม่ถูกต้อง');
  if (aceSchedDuration_(times.startAt, times.endAt) > 24 * 60) return aceHubFail_('BAD_INPUT', 'คิวยาวเกิน 24 ชั่วโมง');
  var needed = Math.round(Number(q.needed || ctx.settings.defaultNeeded || 1));
  if (!(needed >= 1 && needed <= 10)) return aceHubFail_('BAD_INPUT', 'จำนวน MC ต่อคิวต้องเป็น 1–10');
  return { queueId: String(q.queueId || ''), businessDate: String(q.businessDate), roomId: room.roomId, roomName: room.name, team: String(q.team || room.team || '').trim(),
    startAt: times.startAt, endAt: times.endAt, needed: needed, note: String(q.note || '').slice(0, 300), status: 'DRAFT' };
}

// Conflict preview for the queue modal and for drag & drop (nothing is written).
function acePreviewAssignment(clientUser, input) {
  return aceSchedRun_(clientUser, 'sched.view', function() {
    var ss = getDatabase();
    var ctx = aceSchedContext_(ss);
    var q = aceSchedQueueFromInput_(ctx, input);
    if (q.__aceError) return q;
    var ids = (Array.isArray(input.personIds) ? input.personIds : []).map(String).filter(Boolean);
    var mcs = aceSchedMcPeople_(ss);
    var avail = aceSchedAvailability_(ss, mcs, [q.businessDate]);
    var own = ctx.assignments.filter(function(a) { return a.queueId === q.queueId && a.status === 'ACTIVE'; });
    var queueConflicts = aceSchedConflictsFor_(ctx, q, '', '', avail);
    var people = ids.map(function(pid) {
      var mine = own.filter(function(a) { return a.personId === pid; })[0];
      var g = mcs.filter(function(m) { return m.personId === pid; })[0];
      return { personId: pid, stgeName: g ? g.stgeName : pid, conflicts: aceSchedConflictsFor_(ctx, q, pid, mine ? mine.assignmentId : '', avail).filter(function(c) { return c.code !== 'ALREADY_ASSIGNED'; }) };
    });
    var blocked = aceSchedHasError_(queueConflicts) || people.some(function(p) { return aceSchedHasError_(p.conflicts); });
    return { queue: { startAt: q.startAt, endAt: q.endAt }, queueConflicts: queueConflicts, people: people, ok: !blocked };
  });
}

// Creates or updates one queue and its MC list (FIXED + SPARE). Rejects with SCHEDULE_CONFLICT
// when any hard rule fails (QA19). People removed from the list keep their row as REMOVED.
function aceSaveQueue(clientUser, input) {
  return aceSchedRun_(clientUser, 'sched.edit', function(session, cid) {
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      var q = aceSchedQueueFromInput_(ctx, input);
      if (q.__aceError) return q;
      var current = q.queueId ? ctx.queues.filter(function(x) { return x.queueId === q.queueId; })[0] : null;
      if (q.queueId && !current) return aceHubFail_('NOT_FOUND', 'ไม่พบคิวนี้');
      if (current && Number(input.version) !== current.version) return aceHubFail_('STALE_VERSION', 'คิวนี้ถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่ (QA21)');
      if (current && aceSchedIsLocked_(ctx.locks, current.businessDate, current.team)) return aceHubFail_('PERIOD_LOCKED', 'งวดของคิวเดิมปิดแล้ว');
      if (!q.queueId) q.queueId = aceSchedNewId_('Q');
      var wanted = [];
      (Array.isArray(input.people) ? input.people : []).forEach(function(p) {
        var pid = String(p && p.personId || '');
        if (pid && !wanted.some(function(w) { return w.personId === pid; })) wanted.push({ personId: pid, type: p.type === 'SPARE' ? 'SPARE' : (p.type === 'REPLACEMENT' ? 'REPLACEMENT' : 'FIXED') });
      });
      if (wanted.length > q.needed + 5) return aceHubFail_('BAD_INPUT', 'รายชื่อ MC มากเกินไป');
      var mcs = aceSchedMcPeople_(ss);
      var byPid = {};
      mcs.forEach(function(m) { byPid[m.personId] = m; });
      var unknown = wanted.filter(function(w) { return !byPid[w.personId]; });
      if (unknown.length) return aceHubFail_('BAD_INPUT', 'ไม่พบ MC ในรายชื่อ (QA28)');
      var avail = aceSchedAvailability_(ss, mcs, [q.businessDate]);
      // Room and lock rules for the queue itself, then each person.
      var problems = aceSchedConflictsFor_(ctx, q, '', '', avail).filter(function(c) { return c.severity === 'ERROR'; }).map(function(c) { return c.message; });
      var existing = ctx.assignments.filter(function(a) { return a.queueId === q.queueId && a.status === 'ACTIVE'; });
      // Times of this queue may change: check people against everyone else's queues.
      ctx.active = ctx.active.filter(function(a) { return a.queueId !== q.queueId; });
      wanted.forEach(function(w) {
        aceSchedConflictsFor_(ctx, q, w.personId, '', avail).forEach(function(c) { if (c.severity === 'ERROR') problems.push(byPid[w.personId].stgeName + ': ' + c.message); });
      });
      if (problems.length) return aceHubFail_('SCHEDULE_CONFLICT', 'พบคิวที่มีเวลาซ้อนกันหรือผิดกฎ: ' + problems.slice(0, 6).join(' · '));
      var now = nowText_();
      if (current) {
        var status = input.keepStatus === true ? current.status : (current.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT');
        aceHubUpdateById_(ACE_SCHED_SHEETS.QUEUES, 'QueueID', q.queueId, { BusinessDate: q.businessDate, RoomID: q.roomId, RoomName: q.roomName, Team: q.team, StartAt: q.startAt, EndAt: q.endAt,
          Needed: q.needed, Status: status, Version: current.version + 1, Note: q.note, UpdatedAt: now, UpdatedBy: session.username });
      } else {
        aceHubAppendRows_(ACE_SCHED_SHEETS.QUEUES, [{ QueueID: q.queueId, BusinessDate: q.businessDate, RoomID: q.roomId, RoomName: q.roomName, Team: q.team, StartAt: q.startAt, EndAt: q.endAt,
          Needed: q.needed, Status: 'DRAFT', Version: 1, Note: q.note, CreatedAt: now, CreatedBy: session.username, UpdatedAt: now, UpdatedBy: session.username }]);
      }
      existing.forEach(function(a) {
        var keep = wanted.filter(function(w) { return w.personId === a.personId; })[0];
        if (!keep) aceHubUpdateById_(ACE_SCHED_SHEETS.ASSIGNMENTS, 'AssignmentID', a.assignmentId, { Status: 'REMOVED', Reason: 'นำออกจากคิว', UpdatedAt: now, UpdatedBy: session.username });
        else if (keep.type !== a.type && a.type !== 'REPLACEMENT') aceHubUpdateById_(ACE_SCHED_SHEETS.ASSIGNMENTS, 'AssignmentID', a.assignmentId, { Type: keep.type, UpdatedAt: now, UpdatedBy: session.username });
      });
      var add = wanted.filter(function(w) { return !existing.some(function(a) { return a.personId === w.personId; }); }).map(function(w) {
        var g = byPid[w.personId];
        return { AssignmentID: aceSchedNewId_('AS'), QueueID: q.queueId, PersonID: w.personId, StageName: g.stgeName, Team: g.teams.join(', '), Type: w.type === 'REPLACEMENT' ? 'FIXED' : w.type,
          ReplacesID: '', Status: 'ACTIVE', Reason: '', CreatedAt: now, CreatedBy: session.username, UpdatedAt: now, UpdatedBy: session.username };
      });
      aceHubAppendRows_(ACE_SCHED_SHEETS.ASSIGNMENTS, add);
      aceHubAudit_(session, current ? 'QUEUE_UPDATE' : 'QUEUE_CREATE', 'Queue', q.queueId, { date: q.businessDate, room: q.roomName, start: q.startAt, end: q.endAt, people: wanted.map(function(w) { return byPid[w.personId].stgeName + ':' + w.type; }) }, cid);
      return { queueId: q.queueId, version: current ? current.version + 1 : 1 };
    });
  });
}

// Replacement keeps the original assignment as REPLACED and links the new one to it (QA22).
function aceReplaceAssignment(clientUser, assignmentId, newPersonId, reason) {
  return aceSchedRun_(clientUser, 'sched.edit', function(session, cid) {
    var why = String(reason || '').trim().slice(0, 300);
    if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผลที่เปลี่ยนตัว');
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      var old = ctx.assignments.filter(function(a) { return a.assignmentId === String(assignmentId) && a.status === 'ACTIVE'; })[0];
      if (!old) return aceHubFail_('NOT_FOUND', 'ไม่พบคิวที่จะเปลี่ยนตัว หรือถูกเปลี่ยนไปแล้ว');
      var q = ctx.queues.filter(function(x) { return x.queueId === old.queueId; })[0];
      var mcs = aceSchedMcPeople_(ss);
      var g = mcs.filter(function(m) { return m.personId === String(newPersonId); })[0];
      if (!g) return aceHubFail_('BAD_INPUT', 'ไม่พบ MC ที่จะมาแทน');
      if (g.personId === old.personId) return aceHubFail_('BAD_INPUT', 'เลือกคนอื่นที่ไม่ใช่คนเดิม');
      var avail = aceSchedAvailability_(ss, mcs, [q.businessDate]);
      var errs = aceSchedConflictsFor_(ctx, q, g.personId, '', avail).filter(function(c) { return c.severity === 'ERROR'; });
      if (errs.length) return aceHubFail_('SCHEDULE_CONFLICT', g.stgeName + ': ' + errs.map(function(c) { return c.message; }).join(' · '));
      var now = nowText_();
      var newId = aceSchedNewId_('AS');
      aceHubUpdateById_(ACE_SCHED_SHEETS.ASSIGNMENTS, 'AssignmentID', old.assignmentId, { Status: 'REPLACED', Reason: why, UpdatedAt: now, UpdatedBy: session.username });
      aceHubAppendRows_(ACE_SCHED_SHEETS.ASSIGNMENTS, [{ AssignmentID: newId, QueueID: q.queueId, PersonID: g.personId, StageName: g.stgeName, Team: g.teams.join(', '), Type: 'REPLACEMENT',
        ReplacesID: old.assignmentId, Status: 'ACTIVE', Reason: why, CreatedAt: now, CreatedBy: session.username, UpdatedAt: now, UpdatedBy: session.username }]);
      aceHubUpdateById_(ACE_SCHED_SHEETS.QUEUES, 'QueueID', q.queueId, { Version: q.version + 1, UpdatedAt: now, UpdatedBy: session.username });
      aceHubAudit_(session, 'QUEUE_REPLACE', 'Assignment', newId, { queue: q.queueId, from: old.stgeName, to: g.stgeName, reason: why }, cid);
      return { assignmentId: newId };
    });
  });
}

// Ranked MCs who can take a queue (for the replacement picker and open seats).
function aceGetReplacementOptions(clientUser, queueId) {
  return aceSchedRun_(clientUser, 'sched.view', function() {
    var ss = getDatabase();
    var ctx = aceSchedContext_(ss);
    var q = ctx.queues.filter(function(x) { return x.queueId === String(queueId); })[0];
    if (!q) return aceHubFail_('NOT_FOUND', 'ไม่พบคิว');
    var mcs = aceSchedMcPeople_(ss);
    var avail = aceSchedAvailability_(ss, mcs, [q.businessDate]);
    var settings = ctx.settings;
    var options = mcs.map(function(g) {
      var conflicts = aceSchedConflictsFor_(ctx, q, g.personId, '', avail).filter(function(c) { return c.code !== 'PERIOD_LOCKED'; });
      var load = ctx.active.filter(function(a) { return a.personId === g.personId && a.businessDate === q.businessDate; }).reduce(function(s, a) { return s + aceSchedDuration_(a.startAt, a.endAt); }, 0);
      var teamMatch = !q.team || g.teams.some(function(t) { return t.toLowerCase() === q.team.toLowerCase(); });
      return { personId: g.personId, stgeName: g.stgeName, teams: g.teams, teamMatch: teamMatch, minutesThatDay: load, conflicts: conflicts, available: !aceSchedHasError_(conflicts) && (teamMatch || settings.allowCrossTeam) };
    }).sort(function(a, b) { return (b.available - a.available) || (b.teamMatch - a.teamMatch) || (a.minutesThatDay - b.minutesThatDay) || a.stgeName.localeCompare(b.stgeName); });
    return { queueId: q.queueId, options: options };
  });
}

function aceSetQueueStatus(clientUser, items, status) {
  var target = String(status || '').toUpperCase();
  var perm = target === 'PUBLISHED' || target === 'DRAFT' ? 'sched.publish' : 'sched.edit';
  return aceSchedRun_(clientUser, perm, function(session, cid) {
    if (['PUBLISHED', 'DRAFT', 'CANCELLED'].indexOf(target) < 0) return aceHubFail_('BAD_INPUT', 'สถานะไม่ถูกต้อง');
    var list = (Array.isArray(items) ? items : []).slice(0, 500);
    if (!list.length) return aceHubFail_('BAD_INPUT', 'ไม่ได้เลือกคิว');
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      var now = nowText_();
      var done = [], skipped = [];
      list.forEach(function(it) {
        var q = ctx.queues.filter(function(x) { return x.queueId === String(it.queueId); })[0];
        if (!q) { skipped.push({ queueId: it.queueId, reason: 'ไม่พบคิว' }); return; }
        if (it.version !== undefined && Number(it.version) !== q.version) { skipped.push({ queueId: q.queueId, reason: 'ถูกแก้ไขโดยผู้อื่นแล้ว' }); return; }
        if (aceSchedIsLocked_(ctx.locks, q.businessDate, q.team)) { skipped.push({ queueId: q.queueId, reason: 'งวดปิดแล้ว' }); return; }
        if (q.status === target) return;
        aceHubUpdateById_(ACE_SCHED_SHEETS.QUEUES, 'QueueID', q.queueId, { Status: target, Version: q.version + 1, UpdatedAt: now, UpdatedBy: session.username });
        done.push(q.queueId);
      });
      if (done.length) aceHubAudit_(session, 'QUEUE_STATUS', 'Queue', done.slice(0, 20).join(','), { status: target, count: done.length }, cid);
      return { changed: done.length, skipped: skipped };
    });
  });
}

// Publishes every draft in the range that has no hard conflict (Draft → Published).
function acePublishRange(clientUser, from, to, team) {
  return aceSchedRun_(clientUser, 'sched.publish', function(session, cid) {
    var bad = aceSchedValidRange_(from, to, 62);
    if (bad) return aceHubFail_('BAD_INPUT', bad);
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      var mcs = aceSchedMcPeople_(ss);
      var avail = aceSchedAvailability_(ss, mcs, aceSchedDates_(from, to));
      var teamF = String(team || 'ALL').toLowerCase();
      var now = nowText_();
      var published = 0, blocked = [], publishedQueues = [];
      ctx.queues.filter(function(q) { return q.status === 'DRAFT' && q.businessDate >= from && q.businessDate <= to && (teamF === 'all' || q.team.toLowerCase() === teamF); }).forEach(function(q) {
        var errs = aceSchedConflictsFor_(ctx, q, '', '', avail).filter(function(c) { return c.severity === 'ERROR' && c.code !== 'ROOM_FULL'; });
        ctx.active.filter(function(a) { return a.queueId === q.queueId; }).forEach(function(a) {
          aceSchedConflictsFor_(ctx, q, a.personId, a.assignmentId, avail).forEach(function(c) { if (c.severity === 'ERROR') errs.push({ message: a.stgeName + ': ' + c.message }); });
        });
        if (errs.length) { blocked.push({ queueId: q.queueId, date: q.businessDate, room: q.roomName, reasons: errs.map(function(e) { return e.message; }).slice(0, 3) }); return; }
        aceHubUpdateById_(ACE_SCHED_SHEETS.QUEUES, 'QueueID', q.queueId, { Status: 'PUBLISHED', Version: q.version + 1, UpdatedAt: now, UpdatedBy: session.username });
        published++;
        publishedQueues.push(q);
      });
      // Tell the MCs (Phase 3 notification center), only when that module is installed and on.
      if (publishedQueues.length && typeof aceWorkNotifySchedulePublished_ === 'function') {
        var ids = publishedQueues.map(function(q) { return q.queueId; });
        aceWorkNotifySchedulePublished_(ss, publishedQueues, ctx.active.filter(function(a) { return ids.indexOf(a.queueId) >= 0; }));
      }
      aceHubAudit_(session, 'SCHEDULE_PUBLISH', 'Schedule', from + '..' + to, { team: team || 'ALL', published: published, blocked: blocked.length }, cid);
      return { published: published, blocked: blocked };
    });
  });
}

// Copies queues of a date range to another start date, repeated weekly N times (recurring).
// Copies are drafts; any copy that would clash is skipped and reported.
function aceCopySchedule(clientUser, input) {
  return aceSchedRun_(clientUser, 'sched.edit', function(session, cid) {
    var r = input || {};
    var bad = aceSchedValidRange_(r.from, r.to, 31);
    if (bad) return aceHubFail_('BAD_INPUT', bad);
    if (!aceSchedValidDate_(r.toStart)) return aceHubFail_('BAD_INPUT', 'วันที่ปลายทางไม่ถูกต้อง');
    var repeat = Math.max(1, Math.min(12, Math.round(Number(r.repeat) || 1)));
    var withPeople = r.withPeople !== false;
    var offset0 = Math.round((Date.UTC(+r.toStart.slice(0, 4), +r.toStart.slice(5, 7) - 1, +r.toStart.slice(8, 10)) - Date.UTC(+r.from.slice(0, 4), +r.from.slice(5, 7) - 1, +r.from.slice(8, 10))) / 86400000);
    if (offset0 === 0) return aceHubFail_('BAD_INPUT', 'วันปลายทางต้องไม่ใช่วันเดิม');
    var span = aceSchedDates_(r.from, r.to).length;
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      var teamF = String(r.team || 'ALL').toLowerCase();
      var source = ctx.queues.filter(function(q) { return q.status !== 'CANCELLED' && q.businessDate >= r.from && q.businessDate <= r.to && (teamF === 'all' || q.team.toLowerCase() === teamF); });
      var mcs = aceSchedMcPeople_(ss);
      var now = nowText_();
      var newQueues = [], newAsg = [], skipped = [];
      for (var rep = 0; rep < repeat; rep++) {
        var off = offset0 + rep * Math.max(7, Math.ceil(span / 7) * 7);
        var dates = [];
        source.forEach(function(q) { dates.push(aceSchedAddDays_(q.businessDate, off)); });
        var avail = aceSchedAvailability_(ss, mcs, dates);
        source.forEach(function(q) {
          var nq = { queueId: aceSchedNewId_('Q'), businessDate: aceSchedAddDays_(q.businessDate, off), roomId: q.roomId, roomName: q.roomName, team: q.team,
            startAt: aceSchedAddDays_(q.startAt.slice(0, 10), off) + q.startAt.slice(10), endAt: aceSchedAddDays_(q.endAt.slice(0, 10), off) + q.endAt.slice(10), needed: q.needed, status: 'DRAFT', version: 1 };
          var qErr = aceSchedConflictsFor_(ctx, nq, '', '', avail).filter(function(c) { return c.severity === 'ERROR'; });
          if (qErr.length) { skipped.push({ date: nq.businessDate, room: nq.roomName, reason: qErr[0].message }); return; }
          ctx.queues.push(nq);
          newQueues.push({ QueueID: nq.queueId, BusinessDate: nq.businessDate, RoomID: nq.roomId, RoomName: nq.roomName, Team: nq.team, StartAt: nq.startAt, EndAt: nq.endAt, Needed: nq.needed,
            Status: 'DRAFT', Version: 1, Note: 'คัดลอกจาก ' + q.businessDate, CreatedAt: now, CreatedBy: session.username, UpdatedAt: now, UpdatedBy: session.username });
          if (!withPeople) return;
          ctx.active.filter(function(a) { return a.queueId === q.queueId; }).forEach(function(a) {
            var errs = aceSchedConflictsFor_(ctx, nq, a.personId, '', avail).filter(function(c) { return c.severity === 'ERROR'; });
            if (errs.length) { skipped.push({ date: nq.businessDate, room: nq.roomName, person: a.stgeName, reason: errs[0].message }); return; }
            var row = { AssignmentID: aceSchedNewId_('AS'), QueueID: nq.queueId, PersonID: a.personId, StageName: a.stgeName, Team: '', Type: a.type === 'REPLACEMENT' ? 'FIXED' : a.type,
              ReplacesID: '', Status: 'ACTIVE', Reason: '', CreatedAt: now, CreatedBy: session.username, UpdatedAt: now, UpdatedBy: session.username };
            newAsg.push(row);
            ctx.active.push({ assignmentId: row.AssignmentID, queueId: nq.queueId, personId: a.personId, stgeName: a.stgeName, startAt: nq.startAt, endAt: nq.endAt, roomId: nq.roomId, roomName: nq.roomName, businessDate: nq.businessDate });
          });
        });
      }
      aceHubAppendRows_(ACE_SCHED_SHEETS.QUEUES, newQueues);
      aceHubAppendRows_(ACE_SCHED_SHEETS.ASSIGNMENTS, newAsg);
      aceHubAudit_(session, 'SCHEDULE_COPY', 'Schedule', r.from + '..' + r.to, { toStart: r.toStart, repeat: repeat, queues: newQueues.length, people: newAsg.length, skipped: skipped.length }, cid);
      return { queues: newQueues.length, people: newAsg.length, skipped: skipped.slice(0, 100) };
    });
  });
}

/* ------------------------------ Smart suggestion ------------------------------ */

// Proposes MCs for open seats in the range. Only a proposal: nothing is written (QA37).
function aceSuggestSchedule(clientUser, from, to, team) {
  return aceSchedRun_(clientUser, 'sched.edit', function(session) {
    var bad = aceSchedValidRange_(from, to, 31);
    if (bad) return aceHubFail_('BAD_INPUT', bad);
    var ss = getDatabase();
    var ctx = aceSchedContext_(ss);
    var teamF = String(team || 'ALL').toLowerCase();
    var mcs = aceSchedMcPeople_(ss);
    var dates = aceSchedDates_(from, to);
    var avail = aceSchedAvailability_(ss, mcs, dates);
    var slots = ctx.queues.filter(function(q) {
      return q.status !== 'CANCELLED' && q.businessDate >= from && q.businessDate <= to && (teamF === 'all' || q.team.toLowerCase() === teamF) && !aceSchedIsLocked_(ctx.locks, q.businessDate, q.team);
    }).map(function(q) {
      var have = ctx.active.filter(function(a) { return a.queueId === q.queueId; }).length;
      return { queueId: q.queueId, businessDate: q.businessDate, startAt: q.startAt, endAt: q.endAt, roomId: q.roomId, roomName: q.roomName, team: q.team, missing: Math.max(0, q.needed - have) };
    }).filter(function(s) { return s.missing > 0; });
    var history = {};
    ctx.active.forEach(function(a) { var k = a.personId + '|' + a.roomId; history[k] = (history[k] || 0) + 1; });
    var people = mcs.map(function(g) { return { personId: g.personId, stgeName: g.stgeName, teams: g.teams, availability: avail[g.personId] }; });
    var res = aceSchedSuggest_(slots, people, ctx.active.filter(function(a) { return a.businessDate >= aceSchedAddDays_(from, -1) && a.businessDate <= aceSchedAddDays_(to, 1); }), history,
      { breakMin: ctx.settings.minBreakMinutes, allowCrossTeam: ctx.settings.allowCrossTeam, maxMinutesPerDay: ctx.settings.maxMinutesPerDay });
    var proposalId = 'SP' + Utilities.getUuid().replace(/-/g, '').slice(0, 14).toUpperCase();
    cachePutLarge_('ACE_SCHED_PROPOSAL_' + proposalId, { by: session.username, assignments: res.assignments }, 1800);
    var qById = {};
    slots.forEach(function(s) { qById[s.queueId] = s; });
    return { proposalId: proposalId, openSeats: slots.reduce(function(s, x) { return s + x.missing; }, 0),
      assignments: res.assignments.map(function(a) { var s = qById[a.queueId]; return { queueId: a.queueId, personId: a.personId, stgeName: a.stgeName, date: a.businessDate, room: s.roomName, team: s.team, start: a.startAt.slice(11), end: a.endAt.slice(11), reasons: a.reasons }; }),
      unassigned: res.unassigned.map(function(u) { return { queueId: u.queueId, seat: u.seat, date: u.businessDate, room: u.roomName, start: u.startAt.slice(11), end: u.endAt.slice(11), reasons: u.reasons }; }) };
  });
}

// Writes the accepted part of a proposal, re-checking every rule under the lock.
function aceApplySuggestion(clientUser, proposalId, acceptedKeys) {
  return aceSchedRun_(clientUser, 'sched.edit', function(session, cid) {
    var stored = cacheGetLarge_('ACE_SCHED_PROPOSAL_' + String(proposalId || '').replace(/[^A-Z0-9]/g, ''));
    if (!stored) return aceHubFail_('PREVIEW_EXPIRED', 'ข้อเสนอหมดอายุแล้ว กรุณากดเสนอการจัดคิวใหม่');
    if (stored.by !== session.username) return aceHubFail_('FORBIDDEN', 'ข้อเสนอนี้สร้างโดยบัญชีอื่น');
    var keys = Array.isArray(acceptedKeys) ? acceptedKeys.map(String) : null;
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      var mcs = aceSchedMcPeople_(ss);
      var byPid = {};
      mcs.forEach(function(m) { byPid[m.personId] = m; });
      var dates = {};
      stored.assignments.forEach(function(a) { dates[a.businessDate] = true; });
      var avail = aceSchedAvailability_(ss, mcs, Object.keys(dates));
      var now = nowText_();
      var rows = [], skipped = [];
      stored.assignments.forEach(function(a) {
        if (keys && keys.indexOf(a.queueId + '|' + a.personId) < 0) return;
        var q = ctx.queues.filter(function(x) { return x.queueId === a.queueId; })[0];
        if (!q || q.status === 'CANCELLED') { skipped.push({ person: a.stgeName, reason: 'คิวถูกยกเลิกแล้ว' }); return; }
        var have = ctx.active.filter(function(x) { return x.queueId === q.queueId; }).length;
        if (have >= q.needed) { skipped.push({ person: a.stgeName, reason: 'คิวมีคนครบแล้ว' }); return; }
        var errs = aceSchedConflictsFor_(ctx, q, a.personId, '', avail).filter(function(c) { return c.severity === 'ERROR'; });
        if (errs.length || !byPid[a.personId]) { skipped.push({ person: a.stgeName, reason: errs.length ? errs[0].message : 'ไม่พบ MC' }); return; }
        var row = { AssignmentID: aceSchedNewId_('AS'), QueueID: q.queueId, PersonID: a.personId, StageName: a.stgeName, Team: byPid[a.personId].teams.join(', '), Type: 'FIXED',
          ReplacesID: '', Status: 'ACTIVE', Reason: 'จัดจากข้อเสนออัตโนมัติ', CreatedAt: now, CreatedBy: session.username, UpdatedAt: now, UpdatedBy: session.username };
        rows.push(row);
        ctx.active.push({ assignmentId: row.AssignmentID, queueId: q.queueId, personId: a.personId, stgeName: a.stgeName, startAt: q.startAt, endAt: q.endAt, roomId: q.roomId, roomName: q.roomName, businessDate: q.businessDate });
      });
      aceHubAppendRows_(ACE_SCHED_SHEETS.ASSIGNMENTS, rows);
      aceHubAudit_(session, 'SCHEDULE_SUGGESTION_APPLY', 'Proposal', String(proposalId), { applied: rows.length, skipped: skipped.length }, cid);
      return { applied: rows.length, skipped: skipped };
    });
  });
}

/* ---------------------- Auto queues by home team ---------------------- */

// Who should work which team on which day. ROSTER: every MC on their home team(s) from the roster
// ('vj mc all' rows of that MC whose team is not "MC"), on the work days of that row
// (Employee_Schedules, else the team's Shift_Settings WORK_DAYS), minus holidays; approved leave
// turns the day into LEAVE / HALF_LEAVE. SHEET: the MC row of each team in the monthly tab of the
// ACE Content workbook (same reader as the monthly work grid), with approved leave applied.
function aceSchedHomeEntries_(ss, mcs, dates, source, teamFilter) {
  var tf = String(teamFilter || 'ALL').toLowerCase();
  var entries = [], noHomeTeam = [], unmatched = [], notes = [], teamTimes = {};
  var leaves = readLeaves_(ss).filter(function(l) { return l.status === 'Approved'; });
  var leaveOf = function(g, date) {
    return leaves.filter(function(l) { return l.startDate <= date && l.endDate >= date && g.members.some(function(m) { return leaveBelongsTo_(l, m); }); })[0] || null;
  };
  if (String(source || 'ROSTER').toUpperCase() === 'SHEET') {
    var byKey = {};
    mcs.forEach(function(g) { byKey[workGridNameKey_(g.stgeName)] = g; });
    var months = {};
    dates.forEach(function(d) { months[d.slice(0, 7)] = true; });
    var book;
    try { book = SpreadsheetApp.openById(workGridSourceId_()); } catch (e) {
      return { error: 'เปิดไฟล์ตารางงาน ACE Content ไม่ได้ (ตรวจสิทธิ์ หรือ Script Property ' + WORKGRID_SOURCE_KEY_ + ')' };
    }
    var sheets = book.getSheets();
    Object.keys(months).sort().forEach(function(ym) {
      var tab = sheets.filter(function(s) { return workGridMonthSheetMatch_(s.getName(), ym); })[0];
      if (!tab) { notes.push('ไม่พบแผ่นงานเดือน ' + ym + ' ในไฟล์ ACE Content'); return; }
      var dim = Number(monthLastDay_(ym).slice(8, 10));
      var values = tab.getDataRange().getDisplayValues();
      var parsed = parseMonthlyScheduleSheet_(values, dim);
      if (!parsed.ok) { notes.push('อ่านแผ่นงาน "' + tab.getName() + '" ไม่ได้'); return; }
      aceSchedSheetShifts_(values, teamTimes);
      parsed.assignments.forEach(function(a) {
        var date = ym + '-' + ('0' + a.day).slice(-2);
        if (dates.indexOf(date) < 0 || !a.team) return;
        if (tf !== 'all' && a.team.toLowerCase() !== tf) return;
        var g = byKey[workGridNameKey_(a.name)];
        if (!g) { if (unmatched.indexOf(a.name) < 0) unmatched.push(a.name); return; }
        var lv = leaveOf(g, date);
        entries.push({ date: date, team: a.team, personId: g.personId, stgeName: g.stgeName, state: lv ? (lv.portion === 'FULL' ? 'LEAVE' : 'HALF_LEAVE') : 'AVAILABLE', reason: lv ? lv.typeLabel : '' });
      });
    });
    return { entries: entries, noHomeTeam: noHomeTeam, unmatched: unmatched, notes: notes, teamTimes: teamTimes };
  }
  var ctx = leaveContext_(ss);
  mcs.forEach(function(g) {
    var homes = g.members.filter(function(m) { return m.team && String(m.team).toUpperCase() !== 'MC' && !m.resigned; });
    if (!homes.length) { noHomeTeam.push(g.stgeName); return; }
    var seen = {};
    homes.forEach(function(m) {
      var tl = String(m.team).toLowerCase();
      if (seen[tl] || (tf !== 'all' && tl !== tf)) return;
      seen[tl] = true;
      var workDays = resolveWorkDays_(m, ctx.teamMap, ctx.scheduleMap).split(',');
      dates.forEach(function(date) {
        if (m.startDate && date < m.startDate) return;
        if (ctx.isHoliday(date, m.team) || aceSchedMcHoliday_(ctx, g, date)) return;
        if (workDays.indexOf(String(isoWeekday_(date))) < 0) return;
        var lv = leaveOf(g, date);
        entries.push({ date: date, team: m.team, personId: g.personId, stgeName: g.stgeName, state: lv ? (lv.portion === 'FULL' ? 'LEAVE' : 'HALF_LEAVE') : 'AVAILABLE', reason: lv ? lv.typeLabel : '' });
      });
    });
  });
  return { entries: entries, noHomeTeam: noHomeTeam, unmatched: unmatched, notes: notes, teamTimes: teamTimes };
}

// Shift of each team from column B of the monthly tab ("23:00-08:00"), first one found per team.
function aceSchedSheetShifts_(values, out) {
  var team = '';
  (values || []).forEach(function(row) {
    var t = String(row[0] || '').trim();
    if (t && !/^total$/i.test(t)) team = t;
    var m = String(row[1] || '').match(/(\d{1,2})[:.](\d{2})\s*-\s*(\d{1,2})[:.](\d{2})/);
    if (!team || !m || out[team.toLowerCase()]) return;
    var a = ('0' + m[1]).slice(-2) + ':' + m[2], b = ('0' + m[3]).slice(-2) + ':' + m[4];
    if (aceSchedValidTime_(a) && aceSchedValidTime_(b)) out[team.toLowerCase()] = { start: a, end: b };
  });
  return out;
}

// Room and times of each team: the team's first active room (by name), its default times, else the
// shift written in the monthly tab (SHEET source), else the team's shift times in Shift_Settings,
// else the times typed on the page. A team without a room gets
// a new room named after the team when the plan is saved.
function aceSchedTeamSetup_(ss, ctx, teams, fallbackStart, fallbackEnd, sheetTimes) {
  var teamMap = getTeamWorkDaysMap_(ss);
  var out = {};
  teams.forEach(function(team) {
    var tl = String(team).toLowerCase();
    if (out[tl]) return;
    var rooms = ctx.rooms.filter(function(r) { return r.status === 'ACTIVE' && r.team.toLowerCase() === tl; }).sort(function(a, b) { return a.name.localeCompare(b.name); });
    var room = rooms[0] || null;
    var shift = teamMap[String(team).toUpperCase()] || {};
    var hhmm = function(v) { var m = String(v || '').match(/^(\d{1,2}):(\d{2})/); return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : ''; };
    var shiftStart = hhmm(shift.workStart), shiftEnd = hhmm(shift.workEnd);
    var sheet = (sheetTimes || {})[tl] || {};
    var start = (room && room.defaultStart) || sheet.start || (aceSchedValidTime_(shiftStart) ? shiftStart : '') || fallbackStart || '';
    var end = (room && room.defaultEnd) || sheet.end || (aceSchedValidTime_(shiftEnd) ? shiftEnd : '') || fallbackEnd || '';
    var skip = '';
    if (!aceSchedValidTime_(start) || !aceSchedValidTime_(end)) skip = 'ยังไม่มีเวลาเริ่ม/เลิกของทีมนี้ (ตั้งในแท็บห้อง หรือกรอกเวลาสำรองด้านบน)';
    else if (!room && ctx.rooms.some(function(r) { return r.name.toLowerCase() === tl; })) skip = 'มีห้องชื่อ "' + team + '" แต่เป็นของทีมอื่นหรือปิดอยู่';
    out[tl] = { team: team, roomId: room ? room.roomId : '', roomName: room ? room.name : team, start: start, end: end, skipReason: skip };
  });
  return out;
}

function aceSchedHomePlan_(ss, ctx, input) {
  var r = input || {};
  var bad = aceSchedValidRange_(r.from, r.to, 62);
  if (bad) return aceHubFail_('BAD_INPUT', bad);
  if (r.defaultStart && !aceSchedValidTime_(r.defaultStart)) return aceHubFail_('BAD_INPUT', 'เวลาเริ่มสำรองไม่ถูกต้อง (HH:mm)');
  if (r.defaultEnd && !aceSchedValidTime_(r.defaultEnd)) return aceHubFail_('BAD_INPUT', 'เวลาเลิกสำรองไม่ถูกต้อง (HH:mm)');
  var source = String(r.source || 'ROSTER').toUpperCase() === 'SHEET' ? 'SHEET' : 'ROSTER';
  var dates = aceSchedDates_(r.from, r.to);
  var mcs = aceSchedMcPeople_(ss);
  var found = aceSchedHomeEntries_(ss, mcs, dates, source, r.team);
  if (found.error) return aceHubFail_('SOURCE_ERROR', found.error);
  var teams = [];
  found.entries.forEach(function(e) { if (teams.indexOf(e.team) < 0) teams.push(e.team); });
  var setup = aceSchedTeamSetup_(ss, ctx, teams, r.defaultStart, r.defaultEnd, found.teamTimes);
  var res = aceSchedPlanHome_(found.entries, setup, ctx.queues, ctx.active, {
    breakMin: ctx.settings.minBreakMinutes, isLocked: function(date, team) { return aceSchedIsLocked_(ctx.locks, date, team); } });
  res.source = source; res.from = r.from; res.to = r.to;
  res.noHomeTeam = found.noHomeTeam; res.unmatched = found.unmatched; res.notes = found.notes;
  res.mcs = mcs;
  return res;
}

function aceSchedHomeSummary_(res) {
  var create = res.plans.filter(function(p) { return p.action === 'CREATE'; });
  return {
    source: res.source, from: res.from, to: res.to,
    toCreate: create.length, skipped: res.plans.length - create.length,
    people: create.reduce(function(s, p) { return s + p.people.length; }, 0),
    leaveSeats: create.reduce(function(s, p) { return s + p.leave.length; }, 0),
    newRooms: create.filter(function(p) { return p.newRoom; }).map(function(p) { return p.team; }).filter(function(t, i, a) { return a.indexOf(t) === i; }),
    plans: res.plans.slice(0, 600).map(function(p) {
      return { date: p.date, team: p.team, room: p.roomName, newRoom: p.newRoom, start: p.startAt.slice(11), end: p.endAt.slice(11), overnight: p.endAt.slice(0, 10) > p.date,
        action: p.action, reason: p.reason, needed: p.needed,
        people: p.people.map(function(x) { return { stgeName: x.stgeName, half: x.half, reason: x.reason }; }),
        leave: p.leave.map(function(x) { return { stgeName: x.stgeName, reason: x.reason }; }) };
    }),
    dropped: res.dropped.slice(0, 200), noHomeTeam: res.noHomeTeam, unmatched: res.unmatched, notes: res.notes
  };
}

// Preview: nothing is written.
function acePreviewHomeSchedule(clientUser, input) {
  return aceSchedRun_(clientUser, 'sched.edit', function() {
    var ss = getDatabase();
    var res = aceSchedHomePlan_(ss, aceSchedContext_(ss), input);
    if (res.__aceError) return res;
    return aceSchedHomeSummary_(res);
  });
}

// Saves the plan as draft queues (the plan is worked out again on the server under the lock).
// Leave seats stay open with a note, so the admin picks a replacement in the calendar.
function aceApplyHomeSchedule(clientUser, input) {
  return aceSchedRun_(clientUser, 'sched.edit', function(session, cid) {
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      var res = aceSchedHomePlan_(ss, ctx, input);
      if (res.__aceError) return res;
      var byPid = {};
      res.mcs.forEach(function(m) { byPid[m.personId] = m; });
      var now = nowText_();
      var roomRows = [], queueRows = [], asgRows = [], newRoomIds = {};
      var created = 0, people = 0, leaveSeats = 0;
      res.plans.forEach(function(p) {
        if (p.action !== 'CREATE') return;
        var tl = String(p.team).toLowerCase();
        if (p.newRoom) {
          if (!newRoomIds[tl]) {
            newRoomIds[tl] = aceSchedNewId_('RM');
            roomRows.push({ RoomID: newRoomIds[tl], Name: p.roomName, Team: p.team, Capacity: 1, DefaultStart: p.startAt.slice(11), DefaultEnd: p.endAt.slice(11),
              Status: 'ACTIVE', Version: 1, Note: 'สร้างอัตโนมัติจากการจัดคิวตามทีมประจำ', UpdatedAt: now, UpdatedBy: session.username });
            ctx.rooms.push({ roomId: newRoomIds[tl], name: p.roomName, team: p.team, capacity: 1, status: 'ACTIVE' });
          }
          p.roomId = newRoomIds[tl];
        }
        var qid = aceSchedNewId_('Q');
        var q = { queueId: qid, businessDate: p.date, roomId: p.roomId, roomName: p.roomName, team: p.team, startAt: p.startAt, endAt: p.endAt, needed: p.needed, status: 'DRAFT', version: 1 };
        var errs = aceSchedConflictsFor_(ctx, q, '', '', null).filter(function(c) { return c.severity === 'ERROR'; });
        if (errs.length) { p.action = 'SKIP'; p.reason = errs[0].message; return; }
        ctx.queues.push(q);
        var note = 'จัดอัตโนมัติตามทีมประจำ';
        if (p.leave.length) note += ' · ลา: ' + p.leave.map(function(x) { return x.stgeName + (x.reason ? ' (' + x.reason + ')' : ''); }).join(', ') + ' — เลือกคนแทน';
        queueRows.push({ QueueID: qid, BusinessDate: p.date, RoomID: p.roomId, RoomName: p.roomName, Team: p.team, StartAt: p.startAt, EndAt: p.endAt, Needed: p.needed,
          Status: 'DRAFT', Version: 1, Note: note.slice(0, 300), CreatedAt: now, CreatedBy: session.username, UpdatedAt: now, UpdatedBy: session.username });
        p.people.forEach(function(x) {
          var g = byPid[x.personId] || { stgeName: x.stgeName, teams: [] };
          asgRows.push({ AssignmentID: aceSchedNewId_('AS'), QueueID: qid, PersonID: x.personId, StageName: g.stgeName, Team: g.teams.join(', '), Type: 'FIXED',
            ReplacesID: '', Status: 'ACTIVE', Reason: x.half ? 'ลาครึ่งวัน' + (x.reason ? ' (' + x.reason + ')' : '') : '', CreatedAt: now, CreatedBy: session.username, UpdatedAt: now, UpdatedBy: session.username });
          people++;
        });
        leaveSeats += p.leave.length;
        created++;
      });
      if (roomRows.length) aceHubAppendRows_(ACE_SCHED_SHEETS.ROOMS, roomRows);
      if (queueRows.length) aceHubAppendRows_(ACE_SCHED_SHEETS.QUEUES, queueRows);
      if (asgRows.length) aceHubAppendRows_(ACE_SCHED_SHEETS.ASSIGNMENTS, asgRows);
      aceHubAudit_(session, 'SCHEDULE_AUTO_HOME', 'Schedule', input.from + '..' + input.to,
        { source: res.source, team: input.team || 'ALL', queues: created, people: people, leaveSeats: leaveSeats, rooms: roomRows.length }, cid);
      var sum = aceSchedHomeSummary_(res);
      sum.created = created; sum.assigned = people; sum.leaveSeatsOpen = leaveSeats; sum.roomsCreated = roomRows.map(function(x) { return x.Name; });
      return sum;
    });
  });
}

// Takes one MC out of a queue (for example after a leave), leaving the seat open. The row stays as REMOVED.
function aceRemoveAssignment(clientUser, assignmentId, reason) {
  return aceSchedRun_(clientUser, 'sched.edit', function(session, cid) {
    var why = String(reason || '').trim().slice(0, 300);
    if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผล');
    return aceSchedWithLock_(function() {
      var ctx = aceSchedContext_(getDatabase());
      var a = ctx.assignments.filter(function(x) { return x.assignmentId === String(assignmentId) && x.status === 'ACTIVE'; })[0];
      if (!a) return aceHubFail_('NOT_FOUND', 'ไม่พบรายการนี้ หรือถูกแก้ไปแล้ว');
      var q = ctx.queues.filter(function(x) { return x.queueId === a.queueId; })[0];
      if (q && aceSchedIsLocked_(ctx.locks, q.businessDate, q.team)) return aceHubFail_('PERIOD_LOCKED', 'งวดปิดแล้ว');
      var now = nowText_();
      aceHubUpdateById_(ACE_SCHED_SHEETS.ASSIGNMENTS, 'AssignmentID', a.assignmentId, { Status: 'REMOVED', Reason: why, UpdatedAt: now, UpdatedBy: session.username });
      if (q) aceHubUpdateById_(ACE_SCHED_SHEETS.QUEUES, 'QueueID', q.queueId, { Version: q.version + 1, UpdatedAt: now, UpdatedBy: session.username });
      aceHubAudit_(session, 'QUEUE_REMOVE_PERSON', 'Assignment', a.assignmentId, { queue: a.queueId, person: a.stgeName, reason: why }, cid);
      return { assignmentId: a.assignmentId };
    });
  });
}

// Puts an MC into an open seat of a queue as a replacement (type MC แทน), with a reason.
function aceFillOpenSeat(clientUser, queueId, personId, reason) {
  return aceSchedRun_(clientUser, 'sched.edit', function(session, cid) {
    var why = String(reason || '').trim().slice(0, 300);
    if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผล');
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      var q = ctx.queues.filter(function(x) { return x.queueId === String(queueId) && x.status !== 'CANCELLED'; })[0];
      if (!q) return aceHubFail_('NOT_FOUND', 'ไม่พบคิว');
      var have = ctx.active.filter(function(a) { return a.queueId === q.queueId; }).length;
      if (have >= q.needed) return aceHubFail_('FULL', 'คิวนี้มี MC ครบแล้ว ใช้ "เปลี่ยนตัว" แทน');
      var mcs = aceSchedMcPeople_(ss);
      var g = mcs.filter(function(m) { return m.personId === String(personId); })[0];
      if (!g) return aceHubFail_('BAD_INPUT', 'ไม่พบ MC');
      var avail = aceSchedAvailability_(ss, mcs, [q.businessDate]);
      var errs = aceSchedConflictsFor_(ctx, q, g.personId, '', avail).filter(function(c) { return c.severity === 'ERROR'; });
      if (errs.length) return aceHubFail_('SCHEDULE_CONFLICT', g.stgeName + ': ' + errs.map(function(c) { return c.message; }).join(' · '));
      var now = nowText_();
      var id = aceSchedNewId_('AS');
      aceHubAppendRows_(ACE_SCHED_SHEETS.ASSIGNMENTS, [{ AssignmentID: id, QueueID: q.queueId, PersonID: g.personId, StageName: g.stgeName, Team: g.teams.join(', '), Type: 'REPLACEMENT',
        ReplacesID: '', Status: 'ACTIVE', Reason: why, CreatedAt: now, CreatedBy: session.username, UpdatedAt: now, UpdatedBy: session.username }]);
      aceHubUpdateById_(ACE_SCHED_SHEETS.QUEUES, 'QueueID', q.queueId, { Version: q.version + 1, UpdatedAt: now, UpdatedBy: session.username });
      aceHubAudit_(session, 'QUEUE_FILL_SEAT', 'Assignment', id, { queue: q.queueId, person: g.stgeName, reason: why }, cid);
      return { assignmentId: id };
    });
  });
}

/* --------------------------- Queue confirmation --------------------------- */

function aceSchedConfirmIndex_() {
  var map = {};
  aceHubReadObjects_(ACE_SCHED_SHEETS.CONFIRMATIONS).forEach(function(c) {
    if (String(c.Status || 'ACTIVE') !== 'ACTIVE') return;
    map[String(c.AssignmentID)] = { confirmId: String(c.ConfirmID), result: String(c.Result || ''), reason: String(c.Reason || ''), evidenceRef: String(c.EvidenceRef || ''), at: String(c.At || ''), by: String(c.By || '') };
  });
  return map;
}

// Scan (fingerprint import) and KPI (imported facts) per stage name per date, read-only.
function aceSchedEvidence_(ss, from, to) {
  var scans = {}, kpi = {};
  var p1 = from.slice(0, 7), p2 = to.slice(0, 7);
  var periods = [p1];
  if (p2 !== p1) periods.push(p2);
  var lastScan = '';
  periods.forEach(function(period) {
    var logs = readAttendanceRowsForPeriod_(ss, period);
    for (var i = 1; i < logs.length; i++) {
      var date = attendanceDateKey_(logs[i][2]);
      if (date < from || date > to) continue;
      if (date > lastScan) lastScan = date;
      var name = String(logs[i][1] || '').trim().toLowerCase();
      if (name) scans[name + '|' + date] = true;
    }
  });
  try {
    aceHubActiveFacts_(periods).forEach(function(f) {
      if (f.date < from || f.date > to) return;
      kpi[String(f.stgeName || '').trim().toLowerCase() + '|' + f.date] = true;
      if (f.personId) kpi['ID:' + f.personId.toUpperCase() + '|' + f.date] = true;
    });
  } catch (e) {}
  return { scans: scans, kpi: kpi, lastScanDate: lastScan };
}

function aceSchedEvidenceRow_(a, q, ev, confirmed) {
  var name = String(a.stgeName || '').trim().toLowerCase();
  var empId = String(a.personId || '').indexOf('MC:') === 0 && String(a.personId).indexOf('MC:N:') !== 0 ? String(a.personId).slice(3).toUpperCase() : '';
  var scan = ev.scans[name + '|' + q.businessDate] ? 'OK' : (ev.lastScanDate && q.businessDate <= ev.lastScanDate ? 'MISSING' : 'NOT_IMPORTED');
  var kpi = ev.kpi[name + '|' + q.businessDate] || (empId && ev.kpi['ID:' + empId + '|' + q.businessDate]) ? 'OK' : 'MISSING';
  return { assignmentId: a.assignmentId, queueId: q.queueId, personId: a.personId, stgeName: a.stgeName, type: a.type, businessDate: q.businessDate, team: q.team, roomName: q.roomName,
    startAt: q.startAt, endAt: q.endAt, scanState: scan, kpiState: kpi, confirmed: confirmed || null };
}

function aceSchedConfirmRows_(ss, ctx, period, team) {
  var from = period + '-01', to = monthLastDay_(period);
  var teamF = String(team || 'ALL').toLowerCase();
  var ev = aceSchedEvidence_(ss, from, to);
  var conf = aceSchedConfirmIndex_();
  var today = todayKey_();
  var settings = ctx.settings;
  var qById = {};
  ctx.queues.forEach(function(q) { qById[q.queueId] = q; });
  var rows = [];
  ctx.assignments.forEach(function(a) {
    if (a.status !== 'ACTIVE') return;
    var q = qById[a.queueId];
    if (!q || q.status !== 'PUBLISHED' || q.businessDate < from || q.businessDate > to) return;
    if (teamF !== 'all' && q.team.toLowerCase() !== teamF) return;
    var row = aceSchedEvidenceRow_(a, q, ev, conf[a.assignmentId]);
    row.state = aceSchedConfirmState_(row, { today: today, requireScan: settings.requireScan, requireKpi: settings.requireKpi });
    rows.push(row);
  });
  rows.sort(function(x, y) { return x.startAt < y.startAt ? -1 : x.startAt > y.startAt ? 1 : x.stgeName.localeCompare(y.stgeName); });
  return { rows: rows, lastScanDate: ev.lastScanDate };
}

function aceGetQueueConfirmations(clientUser, period, team) {
  return aceSchedRun_(clientUser, 'sched.view', function() {
    if (!aceHubValidPeriod_(period)) return aceHubFail_('BAD_INPUT', 'เดือนไม่ถูกต้อง');
    var ss = getDatabase();
    var ctx = aceSchedContext_(ss);
    var data = aceSchedConfirmRows_(ss, ctx, period, team);
    var counts = {};
    data.rows.forEach(function(r) { counts[r.state] = (counts[r.state] || 0) + 1; });
    var locks = ctx.locks.filter(function(l) { return l.period === period; });
    var drafts = ctx.queues.filter(function(q) { return q.status === 'DRAFT' && q.businessDate.slice(0, 7) === period && (String(team || 'ALL') === 'ALL' || q.team.toLowerCase() === String(team).toLowerCase()); }).length;
    return { period: period, team: team || 'ALL', rows: data.rows, counts: counts, lastScanDate: data.lastScanDate, locks: locks, drafts: drafts,
      locked: aceSchedIsLocked_(ctx.locks, period + '-01', team && team !== 'ALL' ? team : 'ALL') && (String(team || 'ALL') !== 'ALL' || locks.some(function(l) { return l.status === 'LOCKED' && l.team === 'ALL'; })),
      settings: { requireScan: ctx.settings.requireScan, requireKpi: ctx.settings.requireKpi } };
  });
}

// Confirms assignments: READY ones need nothing; NEEDS_REASON ones need a reason (exception).
// Already confirmed ones are skipped, so a double click never confirms twice (QA24, QA27).
function aceConfirmQueues(clientUser, items) {
  return aceSchedRun_(clientUser, 'sched.confirm', function(session, cid) {
    var list = (Array.isArray(items) ? items : []).slice(0, 1000);
    if (!list.length) return aceHubFail_('BAD_INPUT', 'ไม่ได้เลือกรายการ');
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      var periods = {};
      var qById = {};
      ctx.queues.forEach(function(q) { qById[q.queueId] = q; });
      var asgById = {};
      ctx.assignments.forEach(function(a) { asgById[a.assignmentId] = a; });
      list.forEach(function(it) { var a = asgById[String(it.assignmentId)]; if (a && qById[a.queueId]) periods[qById[a.queueId].businessDate.slice(0, 7)] = true; });
      var rowsById = {};
      Object.keys(periods).forEach(function(p) { aceSchedConfirmRows_(ss, ctx, p, 'ALL').rows.forEach(function(r) { rowsById[r.assignmentId] = r; }); });
      var now = nowText_();
      var out = [], skipped = [];
      list.forEach(function(it) {
        var r = rowsById[String(it.assignmentId)];
        if (!r) { skipped.push({ assignmentId: it.assignmentId, reason: 'ไม่พบคิวที่เผยแพร่แล้ว' }); return; }
        if (aceSchedIsLocked_(ctx.locks, r.businessDate, r.team)) { skipped.push({ assignmentId: r.assignmentId, person: r.stgeName, reason: 'งวดปิดแล้ว' }); return; }
        if (r.state === 'CONFIRMED' || r.state === 'EXCEPTION_OK') { skipped.push({ assignmentId: r.assignmentId, person: r.stgeName, reason: 'ยืนยันไปแล้ว' }); return; }
        if (r.state === 'FUTURE') { skipped.push({ assignmentId: r.assignmentId, person: r.stgeName, reason: 'ยังไม่ถึงวันทำงาน' }); return; }
        var reason = String(it.reason || '').trim().slice(0, 300);
        if (r.state === 'NEEDS_REASON' && !reason) { skipped.push({ assignmentId: r.assignmentId, person: r.stgeName, reason: 'ข้อมูลสแกน/KPI ไม่ครบ ต้องระบุเหตุผล' }); return; }
        out.push({ ConfirmID: aceSchedNewId_('CF'), AssignmentID: r.assignmentId, QueueID: r.queueId, PersonID: r.personId, StageName: r.stgeName, BusinessDate: r.businessDate, Team: r.team,
          ScanState: r.scanState, KpiState: r.kpiState, Result: r.state === 'NEEDS_REASON' ? 'EXCEPTION' : 'CONFIRMED', Reason: reason, EvidenceRef: String(it.evidenceRef || '').slice(0, 300),
          Status: 'ACTIVE', At: now, By: session.username, UndoneAt: '', UndoneBy: '', UndoReason: '' });
        r.state = 'CONFIRMED';
      });
      aceHubAppendRows_(ACE_SCHED_SHEETS.CONFIRMATIONS, out);
      if (out.length) aceHubAudit_(session, 'QUEUE_CONFIRM', 'Confirmation', out.slice(0, 10).map(function(o) { return o.ConfirmID; }).join(','), { count: out.length, exceptions: out.filter(function(o) { return o.Result === 'EXCEPTION'; }).length }, cid);
      return { confirmed: out.length, skipped: skipped };
    });
  });
}

// Undo before the period is locked, with a reason (QA26).
function aceUndoConfirmation(clientUser, assignmentId, reason) {
  return aceSchedRun_(clientUser, 'sched.confirm', function(session, cid) {
    var why = String(reason || '').trim().slice(0, 300);
    if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผลที่ยกเลิกการยืนยัน');
    return aceSchedWithLock_(function() {
      var conf = aceSchedConfirmIndex_()[String(assignmentId)];
      if (!conf) return aceHubFail_('NOT_FOUND', 'รายการนี้ยังไม่ได้ยืนยัน');
      var row = aceHubReadObjects_(ACE_SCHED_SHEETS.CONFIRMATIONS).filter(function(c) { return String(c.ConfirmID) === conf.confirmId; })[0];
      if (aceSchedIsLocked_(aceSchedLocks_(), aceHubDateKey_(row.BusinessDate), String(row.Team || ''))) return aceHubFail_('PERIOD_LOCKED', 'งวดปิดแล้ว ต้องขอเปิดงวดก่อน');
      aceHubUpdateById_(ACE_SCHED_SHEETS.CONFIRMATIONS, 'ConfirmID', conf.confirmId, { Status: 'UNDONE', UndoneAt: nowText_(), UndoneBy: session.username, UndoReason: why });
      aceHubAudit_(session, 'QUEUE_CONFIRM_UNDO', 'Confirmation', conf.confirmId, { assignment: assignmentId, reason: why }, cid);
      return { undone: conf.confirmId };
    });
  });
}

// Locks a month (one team or ALL). Refused while any published queue in it is unconfirmed (QA25).
function aceLockPeriod(clientUser, period, team) {
  return aceSchedRun_(clientUser, 'sched.lock', function(session, cid) {
    if (!aceHubValidPeriod_(period)) return aceHubFail_('BAD_INPUT', 'เดือนไม่ถูกต้อง');
    var teamKey = String(team || 'ALL').trim() || 'ALL';
    return aceSchedWithLock_(function() {
      var ss = getDatabase();
      var ctx = aceSchedContext_(ss);
      if (aceSchedIsLocked_(ctx.locks, period + '-01', teamKey) && (teamKey !== 'ALL' || ctx.locks.some(function(l) { return l.status === 'LOCKED' && l.period === period && l.team === 'ALL'; }))) return aceHubFail_('ALREADY_LOCKED', 'งวดนี้ปิดแล้ว');
      var data = aceSchedConfirmRows_(ss, ctx, period, teamKey);
      var open = data.rows.filter(function(r) { return r.state !== 'CONFIRMED' && r.state !== 'EXCEPTION_OK'; });
      if (open.length) return aceHubFail_('UNRESOLVED', 'ยังมี ' + open.length + ' รายการที่ยังไม่ยืนยัน (เช่น ' + open.slice(0, 3).map(function(r) { return r.businessDate + ' ' + r.stgeName; }).join(', ') + ') ปิดงวดไม่ได้');
      var drafts = ctx.queues.filter(function(q) { return q.status === 'DRAFT' && q.businessDate.slice(0, 7) === period && (teamKey === 'ALL' || q.team.toLowerCase() === teamKey.toLowerCase()); });
      if (drafts.length) return aceHubFail_('UNRESOLVED', 'ยังมีคิวฉบับร่าง ' + drafts.length + ' คิวในเดือนนี้ เผยแพร่หรือยกเลิกก่อนปิดงวด');
      var id = aceSchedNewId_('LK');
      aceHubAppendRows_(ACE_SCHED_SHEETS.LOCKS, [{ LockID: id, Period: period, Team: teamKey, Status: 'LOCKED', LockedAt: nowText_(), LockedBy: session.username, ReopenedAt: '', ReopenedBy: '', Reason: '' }]);
      aceHubAudit_(session, 'PERIOD_LOCK', 'Period', period + '|' + teamKey, { confirmed: data.rows.length }, cid);
      return { lockId: id, confirmed: data.rows.length };
    });
  });
}

// Reopens a locked month with a reason (Super Admin). History of the lock stays.
function aceReopenPeriod(clientUser, period, team, reason) {
  return aceSchedRun_(clientUser, 'sched.lock', function(session, cid) {
    var why = String(reason || '').trim().slice(0, 300);
    if (!why) return aceHubFail_('BAD_INPUT', 'กรุณาระบุเหตุผลที่เปิดงวด');
    var teamKey = String(team || 'ALL').trim() || 'ALL';
    return aceSchedWithLock_(function() {
      var hit = aceSchedLocks_().filter(function(l) { return l.status === 'LOCKED' && l.period === period && l.team === teamKey; });
      if (!hit.length) return aceHubFail_('NOT_FOUND', 'งวดนี้ไม่ได้ปิดอยู่');
      var now = nowText_();
      hit.forEach(function(l) { aceHubUpdateById_(ACE_SCHED_SHEETS.LOCKS, 'LockID', l.lockId, { Status: 'REOPENED', ReopenedAt: now, ReopenedBy: session.username, Reason: why }); });
      aceHubAudit_(session, 'PERIOD_REOPEN', 'Period', period + '|' + teamKey, { reason: why }, cid);
      return { reopened: hit.length };
    });
  });
}

/* -------------------------------- Settings -------------------------------- */

function aceGetSchedSettings(clientUser) {
  return aceSchedRun_(clientUser, 'sched.view', function() {
    return { settings: aceSchedSettings_(), defaults: ACE_SCHED_DEFAULT_SETTINGS, flags: aceHubFlags_() };
  });
}

function aceSaveSchedSettings(clientUser, input) {
  return aceSchedRun_(clientUser, 'sched.settings', function(session, cid) {
    var s = input || {};
    var clean = {};
    var num = function(k, min, max) { var v = Number(s[k]); if (isFinite(v) && v >= min && v <= max) clean[k] = Math.round(v); };
    num('minBreakMinutes', 0, 240); num('maxMinutesPerDay', 0, 1440); num('defaultNeeded', 1, 10);
    ['allowCrossTeam', 'requireScan', 'requireKpi'].forEach(function(k) { if (typeof s[k] === 'boolean') clean[k] = s[k]; });
    var before = aceSchedSettings_();
    PropertiesService.getScriptProperties().setProperty(ACE_SCHED_SETTINGS_KEY, JSON.stringify(Object.assign({}, aceHubReadJsonProp_(ACE_SCHED_SETTINGS_KEY, {}), clean)));
    bumpDataVersion_();
    aceHubAudit_(session, 'SCHED_SETTINGS_SAVE', 'Settings', ACE_SCHED_SETTINGS_KEY, { before: before, after: aceSchedSettings_() }, cid);
    return { settings: aceSchedSettings_() };
  });
}

/* ------------------------------ Page include ------------------------------ */

function aceSchedClientInclude_() {
  try {
    if (!aceHubFlagAnyOn_('sched')) return '';
    return HtmlService.createHtmlOutputFromFile('AceScheduleUI').getContent();
  } catch (e) {
    return '';
  }
}

/* --------------------- Owner functions (run in the editor) --------------------- */

// Non-destructive, idempotent: creates only missing ACE_* scheduling sheets and turns the page on.
// Pass usernames for a pilot, e.g. aceSetupSchedule(['admin']).
function aceSetupSchedule(pilotUsernames) {
  aceSchedInit_();
  var ss = getDatabase();
  var created = [];
  Object.keys(ACE_SCHED_HEADERS).forEach(function(name) {
    var existed = !!ss.getSheetByName(name);
    ensureSheetWithHeaders_(ss, name, ACE_SCHED_HEADERS[name]);
    if (!existed) created.push(name);
  });
  ensureSheetWithHeaders_(ss, ACE_HUB_SHEETS.AUDIT, ACE_HUB_HEADERS[ACE_HUB_SHEETS.AUDIT]);
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.sched = Array.isArray(pilotUsernames) && pilotUsernames.length ? pilotUsernames.map(String) : true;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_SCHED_SETUP', '', 'เปิดตารางคิว MC ' + ACE_SCHED_VERSION + ' สร้างชีต: ' + (created.join(', ') || 'มีครบแล้ว'));
  var msg = 'ACE ตารางคิว MC ' + ACE_SCHED_VERSION + ' เปิดใช้งานแล้ว (' + (flags.sched === true ? 'ทุกบัญชีผู้ดูแล' : 'เฉพาะ ' + flags.sched.join(', ')) + '). ชีตใหม่: ' + (created.join(', ') || 'ไม่มี (มีครบแล้ว)');
  console.log(msg);
  return msg;
}

function aceDisableSchedule() {
  var flags = aceHubReadJsonProp_(ACE_HUB_FLAGS_KEY, {});
  flags.sched = false;
  PropertiesService.getScriptProperties().setProperty(ACE_HUB_FLAGS_KEY, JSON.stringify(flags));
  bumpDataVersion_();
  logSystemAction_('Super Admin', 'owner', 'ACE_SCHED_DISABLE', '', 'ปิดตารางคิว MC (ข้อมูลในชีต ACE_* ยังอยู่ครบ)');
  console.log('ตารางคิว MC ปิดแล้ว หน้าเว็บกลับเป็นแบบเดิมหลังรีเฟรช');
  return 'disabled';
}

// Checks the conflict rules in the editor (QA19, QA20).
function aceSchedSelfTest() {
  var a = aceSchedQueueTimes_('2026-12-01', '20:00', '02:00', false);
  var b = aceSchedQueueTimes_('2026-12-02', '01:00', '03:00', false);
  var c = aceSchedQueueTimes_('2026-12-02', '02:00', '04:00', false);
  var overnight = aceSchedOverlaps_(a.startAt, a.endAt, b.startAt, b.endAt, 0);
  var touching = aceSchedOverlaps_(a.startAt, a.endAt, c.startAt, c.endAt, 0);
  var withBreak = aceSchedOverlaps_(a.startAt, a.endAt, c.startAt, c.endAt, 30);
  var ok = overnight === true && touching === false && withBreak === true;
  var msg = (ok ? 'PASS' : 'FAIL') + ' QA19/QA20: overnight overlap ' + overnight + ', back-to-back ' + touching + ', back-to-back with 30 min break ' + withBreak;
  console.log(msg);
  return msg;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { aceSchedMinutes_: aceSchedMinutes_, aceSchedAddDays_: aceSchedAddDays_, aceSchedQueueTimes_: aceSchedQueueTimes_, aceSchedOverlaps_: aceSchedOverlaps_,
    aceSchedDuration_: aceSchedDuration_, aceSchedConflicts_: aceSchedConflicts_, aceSchedHasError_: aceSchedHasError_, aceSchedSuggest_: aceSchedSuggest_, aceSchedConfirmState_: aceSchedConfirmState_,
    aceSchedPlanHome_: aceSchedPlanHome_, aceSchedValidDate_: aceSchedValidDate_ };
}
