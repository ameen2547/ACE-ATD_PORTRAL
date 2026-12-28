/**
 * =====================================================================================
 * ACE OPERATIONS HUB — Public VJ / MC application form that continues in the LINE OA chat
 * Backend Script: AceApply.gs (a separate file next to AceOps.gs and AceLine.gs)
 * =====================================================================================
 *
 * What it does
 * - …/exec?apply=1 serves a small public form (no sign-in). Sending it creates a candidate in
 *   ACE_RC_CANDIDATES (AceOps.gs) with a one-person application code, tells the linked
 *   recruitment admins in LINE, and opens the LINE OA chat with the code already typed.
 * - When the applicant sends that message, the webhook (AceLine.gs doPost) pairs their LINE with
 *   the application and answers for free (Reply API). From then on recruiters can read and answer
 *   the applicant from the candidate's page in the portal.
 *
 * Rules this module follows
 * - The form is closed until a Super Admin opens it (PK · สรรหา · ทรัพย์สิน → ตั้งค่า), and it can
 *   only be open while the ops flag is on.
 * - LINE does not let a website send a message in someone's name or learn their LINE ID, so the
 *   applicant must press Send once. The page never claims more than that.
 * - The public endpoint only ever returns the code of the application that was just sent. It never
 *   tells whether a name or phone number is already known.
 * - The LINE user id stays on the server. The phone number is never put in the chat link or the chat;
 *   it is only in the portal and in the alert to linked recruitment admins.
 * - Pictures and videos come only from a LINE that is paired with an application. They are kept in a
 *   private Drive folder (never shared by link) and shown through the portal's own permission check.
 */

var ACE_APPLY_POSITIONS = { VJ: 'VJ', MC: 'MC', OTHER: 'อื่น ๆ' };
var ACE_APPLY_LIMITS = { per10Min: 30, perDay: 200, adminPushPerDay: 20, files: 12 };
var ACE_APPLY_MIN_AGE = 18;
// What the team asks for in the chat, per position.
var ACE_APPLY_ASK = {
  VJ: ['รูปภาพที่ตัวเองมั่นใจที่สุด', 'วิดีโอตัวเองตอนเต้น', 'วิดีโอตัวเองตอนขึ้นไลฟ์ (หากมี)'],
  MC: ['วิดีโอตัวเองตอนพูด', 'วิดีโอที่มีเสียงตัวเองตอนขึ้นไลฟ์ (หากมี)'],
  OTHER: ['รูปหรือวิดีโอผลงาน (หากมี)']
};
// Kinds of file an application needs, in the order of the first lines of ACE_APPLY_ASK. The bot can tell a
// picture from a video, but not a dancing clip from a LIVE clip.
var ACE_APPLY_NEED = { VJ: ['image', 'video'], MC: ['video'], OTHER: [] };
var ACE_APPLY_KINDS = { image: 'รูปภาพ', video: 'วิดีโอ', audio: 'เสียง', file: 'ไฟล์' };
var ACE_APPLY_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3' };
var ACE_APPLY_FOLDER_KEY = 'ACE_APPLY_FOLDER_ID';
var ACE_APPLY_PART = 6 * 1024 * 1024;       // bytes per call when the portal opens a file
var ACE_APPLY_VIEW_MAX = 36 * 1024 * 1024;  // larger files are opened in Drive
var ACE_APPLY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
var ACE_APPLY_QUICK = ['สถานะใบสมัคร'];
// Where an applicant came from: …/exec?apply=1&from=<key>. A fixed list, so each link can be shortened and counted.
var ACE_APPLY_CHANNELS = { tiktok: 'TikTok', facebook: 'Facebook', instagram: 'Instagram', line: 'LINE', friend: 'เพื่อนหรือคนแนะนำ', poster: 'ป้ายหรือหน้าร้าน' };
var ACE_APPLY_SLOTS = 6;            // audition times in one offer
var ACE_APPLY_REMIND_HOURS = 18;    // a booked applicant is reminded once, this long before, between 08:00 and 20:00
var ACE_APPLY_REMIND_HANDLER = 'aceApplyReminderTrigger';

/* ------------------------------ Basics ------------------------------ */

function aceApplyOpen_() { return aceHubFlagAnyOn_('ops') && aceOpsSettings_().applyForm.open; }
function aceApplyUrl_() { var u = aceLineAppUrl_(); return u ? u + '?apply=1' : ''; }

function aceApplyChannel_(v) { var k = String(v || '').toLowerCase(); return Object.prototype.hasOwnProperty.call(ACE_APPLY_CHANNELS, k) ? k : ''; }
function aceApplyNow_() { return Utilities.formatDate(new Date(), 'Asia/Bangkok', "yyyy-MM-dd'T'HH:mm"); }

// Application code: 8 characters without look-alikes (about 10^12 possibilities).
function aceApplyNewCode_() {
  var hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  var out = '';
  for (var i = 0; i < 8; i++) out += ACE_APPLY_ALPHABET.charAt(parseInt(hex.substr(i * 2, 2), 16) % 32);
  return out;
}
function aceApplyCodeIn_(text) { var m = String(text || '').toUpperCase().match(/\bACE-([A-HJ-NP-Z2-9]{8})\b/); return m ? m[1] : ''; }

function aceApplyChatText_(c) {
  // Long answers are shortened: this text travels in a link. The portal and the admin alert have them in full.
  return ['สมัคร ' + (ACE_APPLY_POSITIONS[c.position] || c.position), 'รหัสใบสมัคร: ACE-' + c.applyCode, 'ชื่อ-นามสกุล: ' + c.name].concat(c.stageName ? ['ชื่อเล่น: ' + c.stageName] : [])
    .concat(aceApplyDetailRows_(c).map(function(r) { return r[0] + ': ' + (r[1].length > 120 ? r[1].slice(0, 119) + '…' : r[1]); })).join('\n');
}

// The applicant's answers as [label, answer] rows, in the order of the form.
function aceApplyDetailRows_(c) {
  var d = c.details || {};
  return [['อายุ', d.age ? d.age + ' ปี' : ''], ['ประสบการณ์' + (c.position === 'OTHER' ? '' : 'เป็น ' + c.position), d.expYears], ['เคยทำที่', d.expPlace], ['TikTok', d.tiktok ? '@' + d.tiktok : ''], ['ลิงก์ผลงาน', d.link], ['วันเวลาที่สะดวก', d.available]]
    .concat(Array.isArray(d.answers) ? d.answers : []).filter(function(r) { return r[1]; }).map(function(r) { return [String(r[0]), String(r[1])]; });
}

function aceApplyAskText_(c) {
  return 'รบกวนส่งในแชทนี้เพิ่มเติมนะคะ\n' + (ACE_APPLY_ASK[c.position] || ACE_APPLY_ASK.OTHER).map(function(t) { return '- ' + t; }).join('\n');
}

function aceApplyChatLinks_(c) {
  if (!aceLineReady_('')) return { chatUrl: '', addFriendUrl: '' };
  var links = aceLineLinks_(aceLineSettings_().basicId);
  return { chatUrl: links.sendCode ? links.sendCode + encodeURIComponent(aceApplyChatText_(c)) : '', addFriendUrl: links.addFriend };
}

// What an applicant may be told. Decisions are given by a person, so they are not revealed here.
function aceApplyStageText_(c) {
  if (c.stage === 'APPLIED') return 'ได้รับใบสมัครแล้ว รอทีมงานตรวจ';
  if (c.stage === 'SCREENING') return 'กำลังตรวจใบสมัคร';
  if (c.stage === 'AUDITION') return 'นัดออดิชัน' + (c.auditionAt ? ' ' + aceApplyDateText_(c.auditionAt) : (aceApplySlotsOpen_(c).length ? ' (รอคุณเลือกวันและเวลา)' : ' (ทีมงานจะแจ้งวันและเวลา)'));
  if (c.stage === 'EVALUATED') return 'ออดิชันแล้ว กำลังพิจารณา';
  if (c.stage === 'OFFER' || c.stage === 'REJECTED') return 'พิจารณาเสร็จแล้ว ทีมงานจะแจ้งผลในแชทนี้';
  if (c.stage === 'HIRED') return 'รับเข้าทำงานแล้ว';
  return 'ถอนการสมัครแล้ว';
}
function aceApplyDateText_(v) {
  var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/);
  return m ? m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' เวลา ' + m[4] + ' น.' : '') : String(v || '');
}

/* ------------------------------ Public page and submit ------------------------------ */

// Called by doGet for …/exec?apply=1.
function aceApplyPage_(from) {
  var f = aceOpsSettings_().applyForm;
  var open = aceApplyOpen_();
  var conf = { open: open, positions: open ? f.positions.map(function(p) { return [p, ACE_APPLY_POSITIONS[p]]; }) : [], intro: open ? f.intro : '', retentionDays: aceOpsSettings_().retentionDays,
    questions: open ? f.questions : [], ask: ACE_APPLY_ASK, minAge: ACE_APPLY_MIN_AGE, from: aceApplyChannel_(from) };
  // "<" and "/" are escaped because the text is typed by a Super Admin and sits inside a script tag.
  var json = JSON.stringify(conf).replace(/</g, '\\u003c').replace(/\//g, '\\/').replace(/\u2028|\u2029/g, ' ');
  return HtmlService.createHtmlOutput(aceApplyEmbeddedUi_().replace('"__ACE_APPLY_CONF__"', function() { return json; }))
    .setTitle('สมัครงาน VJ / MC | ACE')
    .setFaviconUrl('https:\/\/raw.githubusercontent.com/ameen2547/ACE-ATD_PORTRAL/main/assets/logo-192.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// Counts one use of a public limit; false when the limit is reached.
function aceApplyUnderLimit_(name, bucket, max, ttl) {
  var cache = CacheService.getScriptCache();
  var k = 'APPLY_' + name + '_' + bucket;
  var n = Number(cache.get(k) || 0);
  if (n >= max) return false;
  cache.put(k, String(n + 1), ttl);
  return true;
}

// Public: saves one application. Returns only this application's code and the LINE links.
function aceApplySubmit(input) {
  var fail = function(message) { return { ok: false, message: message }; };
  try {
    aceOpsInit_();
    var x = input || {};
    if (!aceApplyOpen_()) return fail('ขณะนี้ปิดรับสมัครแล้ว');
    var f = aceOpsSettings_().applyForm;
    if (String(x.website || '')) return fail('ส่งใบสมัครไม่สำเร็จ กรุณาลองใหม่');
    var idem = String(x.idem || '');
    if (!/^[a-z0-9]{16,40}$/i.test(idem)) return fail('กรุณาเปิดหน้านี้ใหม่แล้วลองอีกครั้ง');
    var line = function(v, max) { return aceLineClean_(v, max).replace(/\s+/g, ' ').trim(); };
    var name = line(x.name, 120), phone = String(x.phone || '').replace(/[^\d+]/g, '').slice(0, 16);
    if (name.length < 2) return fail('กรุณากรอกชื่อ-นามสกุล');
    if (!line(x.stageName, 80)) return fail('กรุณากรอกชื่อเล่น');
    if (!line(x.expYears, 120)) return fail('กรุณากรอกประสบการณ์');
    if (!/^\+?\d{9,15}$/.test(phone)) return fail('กรุณากรอกเบอร์โทรให้ถูกต้อง');
    if (f.positions.indexOf(x.position) < 0) return fail('กรุณาเลือกตำแหน่ง');
    var tiktok = String(x.tiktok || '').trim().replace(/^@/, '');
    if (tiktok && !/^[A-Za-z0-9._]{2,24}$/.test(tiktok)) return fail('TikTok ID ใช้ได้เฉพาะ a-z 0-9 จุด และขีดล่าง');
    var age = Number(x.age);
    if (!(Math.floor(age) === age && age >= 1 && age <= 99)) return fail('กรุณากรอกอายุเป็นตัวเลข');
    if (age < ACE_APPLY_MIN_AGE) return fail('ผู้สมัครต้องมีอายุ ' + ACE_APPLY_MIN_AGE + ' ปีขึ้นไป');
    var link = String(x.link || '').trim().slice(0, 300);
    if (link && !/^https?:\/\/[^\s"'<>]+$/i.test(link)) return fail('ลิงก์ผลงานต้องขึ้นต้นด้วย https:\/\/');
    if (x.consent !== true) return fail('กรุณายินยอมให้เก็บข้อมูลเพื่อการสมัครงาน');
    var given = Array.isArray(x.answers) ? x.answers.slice(0, 20) : [];
    var details = { age: age, expYears: line(x.expYears, 120), expPlace: line(x.expPlace, 600), tiktok: tiktok, link: link, available: line(x.available, 200),
      answers: f.questions.map(function(q) { var a = given.filter(function(g) { return Array.isArray(g) && g[0] === q; })[0]; return [q, a ? line(a[1], 400) : '']; }).filter(function(p) { return p[1]; }) };

    var cache = CacheService.getScriptCache();
    var isNew = false;
    var c = aceOpsWithLock_(function() {
      var done = cache.get('APPLY_IDEM_' + idem);
      if (done) return JSON.parse(done);
      if (!aceApplyUnderLimit_('10M', Math.floor(Date.now() / 600000), ACE_APPLY_LIMITS.per10Min, 900) ||
          !aceApplyUnderLimit_('DAY', aceOpsToday_(), ACE_APPLY_LIMITS.perDay, 21600)) return null;
      var now = nowText_();
      var channel = aceApplyChannel_(x.from);
      var row = { CandidateID: aceOpsNewId_('RC'), Name: name, StageName: line(x.stageName, 80), Phone: phone, Contact: tiktok ? 'TikTok @' + tiktok : '', Position: x.position, Source: channel === 'friend' ? 'REFERRAL' : 'ONLINE',
        Channel: channel, ReferredBy: channel === 'friend' ? line(x.referredBy, 80) : '',
        Stage: 'APPLIED', Details: JSON.stringify(details), Files: '[]', Consent: 'YES', Version: 1, CreatedAt: now, CreatedBy: 'ใบสมัครออนไลน์', UpdatedAt: now, ApplyCode: aceApplyNewCode_() };
      aceHubAppendRows_(ACE_OPS_SHEETS.RC_CANDIDATES, [row]);
      var made = { candidateId: row.CandidateID, name: name, stageName: row.StageName, phone: phone, position: x.position, applyCode: row.ApplyCode, channel: channel, details: details };
      cache.put('APPLY_IDEM_' + idem, JSON.stringify(made), 21600);
      isNew = true;
      return made;
    });
    if (!c) return fail('ขณะนี้มีผู้สมัครจำนวนมาก กรุณาลองใหม่ในอีกสักครู่');
    if (c.__aceError) return fail(c.message);
    if (isNew) {
      aceHubAudit_({ username: 'ใบสมัครออนไลน์', role: 'Public' }, 'RC_APPLY', 'Candidate', c.candidateId, { position: c.position }, aceHubCorrelationId_());
      aceApplyNotifyAdmins_(c);
    }
    var links = aceApplyChatLinks_(c);
    return { ok: true, code: 'ACE-' + c.applyCode, chatUrl: links.chatUrl, addFriendUrl: links.addFriendUrl };
  } catch (e) {
    try { console.error('ACE APPLY failed: ' + (e && e.stack ? e.stack : e)); } catch (ignore) {}
    return fail('ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
  }
}

// Linked staff who may see recruitment: HR, recruitment-only accounts, Super Admins, and Admins with that right.
function aceApplyStaffTargets_() {
  var links = aceLineActiveLinks_().filter(function(l) { return l.type === 'ADMIN' || l.type === 'HR'; });
  if (!links.length) return [];
  var roles = aceLineStaffRoles_();
  return links.filter(function(l) {
    var session = { userType: 'Admin', username: l.key, role: roles[aceOpsLower_(l.key)] };
    return aceOpsFlagOn_(session) && aceOpsPermsFor_(session).indexOf('ops.recruit') >= 0;
  });
}

// One LINE message to each of them. Uses the push quota, so each kind of alert is capped per day.
// The log keeps only logText (no name or phone), so clearing an applicant's data later leaves nothing behind in it.
function aceApplyTellStaff_(event, title, body, logText) {
  try {
    if (!aceLineReady_(event)) return 0;
    var targets = aceApplyStaffTargets_();
    if (!targets.length || !aceApplyUnderLimit_(event === 'ADMIN_RECRUIT' ? 'PUSH' : 'STEP', aceOpsToday_(), ACE_APPLY_LIMITS.adminPushPerDay, 21600)) return 0;
    var link = typeof aceHrUrl_ === 'function' ? aceHrUrl_() + '&page=hr-recruit' : '';
    return aceLineSendTo_(targets, aceLineFormat_(title, body, link), { event: event, logText: logText }).sent;
  } catch (e) { try { console.warn('ACE APPLY notify failed: ' + e); } catch (ignore) {} return 0; }
}

function aceApplyNotifyAdmins_(c) {
  var rows = [['ชื่อ-นามสกุล', c.name], ['ชื่อเล่น', c.stageName], ['เบอร์โทร', c.phone]].concat(aceApplyDetailRows_(c)).concat([['มาจาก', ACE_APPLY_CHANNELS[c.channel] || '']]).filter(function(r) { return r[1]; });
  return aceApplyTellStaff_('ADMIN_RECRUIT', 'มีผู้สมัครใหม่ ตำแหน่ง ' + (ACE_APPLY_POSITIONS[c.position] || c.position),
    rows.map(function(r) { return r[0] + ': ' + r[1]; }).join('\n') + '\n\nรหัส ACE-' + c.applyCode, 'มีผู้สมัครใหม่ ACE-' + c.applyCode);
}

function aceApplyWho_(c) { return c.name + (c.stageName ? ' (' + c.stageName + ')' : '') + ' · ' + (ACE_APPLY_POSITIONS[c.position] || c.position); }

// The LINE command "ผู้สมัคร" of HR accounts (a free reply).
function aceApplyHrText_() {
  aceOpsInit_();
  if (!aceHubFlagAnyOn_('ops')) return 'ระบบสรรหายังไม่เปิดใช้งาน';
  var today = aceOpsToday_(), list = aceOpsCandidates_().filter(function(c) { return !c.purgedAt; });
  var wait = list.filter(function(c) { return c.stage === 'APPLIED' || c.stage === 'SCREENING'; });
  var ready = wait.filter(function(c) { return !aceApplyFollow_(c); });
  var next = list.filter(function(c) { return c.stage === 'AUDITION' && c.auditionAt.slice(0, 10) >= today; }).sort(function(a, b) { return a.auditionAt.localeCompare(b.auditionAt); });
  return ['ใบสมัครรอตรวจ ' + wait.length + ' ใบ', 'พร้อมตรวจ (ส่งครบแล้ว) ' + ready.length + ' ใบ'].concat(ready.slice(0, 5).map(function(c) { return '• ' + aceApplyWho_(c); }))
    .concat(next.length ? ['', 'นัดออดิชันที่จะถึง'].concat(next.slice(0, 8).map(function(c) { return '• ' + aceApplyDateText_(c.auditionAt) + ' ' + aceApplyWho_(c); })) : []).join('\n');
}

/* ------------------------------ LINE chat (called from aceLineHandleEvent_) ------------------------------ */

function aceApplyLog_(c, userId, direction, event, text) {
  aceLineLog_([{ direction: direction, kind: direction === 'IN' ? 'MESSAGE' : 'REPLY', event: event, type: 'CANDIDATE', key: c.candidateId, name: c.name, lineUserId: userId, text: text, status: direction === 'IN' ? 'RECEIVED' : 'SENT' }]);
}

function aceApplyReply_(token, c, userId, text) {
  var res = aceLineReply_(token, text, ACE_APPLY_QUICK);
  if (res.ok) aceApplyLog_(c, userId, 'OUT', 'APPLY', text);
}

function aceApplyCard_(c, head) {
  var next = aceOpsSettings_().applyForm.nextSteps;
  var got = aceApplyFileCount_(c), missing = aceApplyMissingText_(c);
  return [head, '', 'ชื่อ: ' + c.name, 'ตำแหน่ง: ' + (ACE_APPLY_POSITIONS[c.position] || c.position), 'รหัสใบสมัคร: ACE-' + c.applyCode, 'สถานะ: ' + aceApplyStageText_(c)].concat(c.stage === 'AUDITION' && c.auditionAt && c.audition.place ? ['สถานที่: ' + c.audition.place] : []).concat(got ? ['รูปและวิดีโอที่ได้รับ: ' + got] : [])
    .concat(!got && c.stage === 'APPLIED' ? ['', aceApplyAskText_(c)] : (missing ? ['', missing] : []))
    .concat(next ? ['', next] : ['', 'ทีมงานจะติดต่อกลับในแชทนี้ มีคำถามพิมพ์ไว้ได้เลย']).join('\n');
}

// Newest application of a LINE account (not one whose contact details were cleared).
function aceApplyCandidateOf_(userId) {
  return aceOpsCandidates_().filter(function(c) { return c.lineUserId === userId && !c.purgedAt; }).pop() || null;
}

// Pairs the LINE account with the application that has this code. A code belongs to the first LINE that sends it.
function aceApplyPair_(userId, code) {
  if (aceLineTooManyTries_(userId, false)) return { message: 'ใส่รหัสผิดหลายครั้ง กรุณารอ 15 นาทีแล้วลองใหม่' };
  var lineName = aceLineProfileName_(userId);
  var out = aceOpsWithLock_(function() {
    var c = aceOpsCandidates_().filter(function(x) { return x.applyCode === code && !x.purgedAt; })[0];
    if (!c || (c.lineUserId && c.lineUserId !== userId)) {
      aceLineTooManyTries_(userId, true);
      return { message: 'ไม่พบใบสมัครของรหัสนี้ หรือรหัสถูกใช้กับ LINE อื่นแล้ว กรุณาตรวจรหัส หรือพิมพ์คำถามไว้ในแชทนี้' };
    }
    var first = !c.lineUserId;
    if (first) {
      aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { LineUserId: userId, LineName: lineName, LineAt: nowText_() });
      c.lineUserId = userId; c.lineName = lineName;
    }
    return { candidate: c, first: first };
  });
  return out.__aceError ? { message: 'ระบบกำลังทำงาน กรุณาส่งข้อความเดิมอีกครั้ง' } : out;
}

// Text messages. Returns true when the message was about an application and has been answered.
// link: the employee / admin pairing of this LINE account, or null.
function aceApplyHandleText_(userId, token, text, link) {
  aceOpsInit_();
  var code = aceApplyCodeIn_(text);
  if (code) {
    var res = aceApplyPair_(userId, code);
    if (!res.candidate) { aceLineReply_(token, res.message); return true; }
    aceApplyLog_(res.candidate, userId, 'IN', 'APPLY', text);
    aceApplyReply_(token, res.candidate, userId, aceApplyCard_(res.candidate, res.first ? '✅ ได้รับใบสมัครของคุณแล้ว' : 'ใบสมัครของคุณ'));
    return true;
  }
  var cmd = aceLineLower_(text).replace(/\s+/g, '');
  if (/^(สมัคร|สมัครงาน|สมัครvj|สมัครmc|apply)$/.test(cmd)) {
    aceLineReply_(token, aceApplyOpen_() && aceApplyUrl_() ? 'สมัครงานกับ ACE กรอกใบสมัครได้ที่นี่\n' + aceApplyUrl_() : 'ขณะนี้ยังไม่เปิดรับสมัคร');
    return true;
  }
  var status = /^(สถานะใบสมัคร|สถานะการสมัคร)$/.test(cmd);
  if (link && !status) return false;
  var c = aceApplyCandidateOf_(userId);
  if (!c) return false;
  if (!link) aceApplyLog_(c, userId, 'IN', status ? 'COMMAND' : 'TEXT', text);
  // Free, so an applicant who lost the message with the audition times gets it back here.
  if (status && aceApplySlotsOpen_(c).length) {
    if (aceLineReplyMessages_(token, [aceLineTextMessage_(aceApplyCard_(c, 'ใบสมัครของคุณ')), aceApplySlotMessage_(c)]).ok) aceApplyLog_(c, userId, 'OUT', 'APPLY', aceApplyCard_(c, 'ใบสมัครของคุณ'));
    return true;
  }
  if (status || cmd === 'สถานะ' || cmd === 'เมนู') { aceApplyReply_(token, c, userId, aceApplyCard_(c, 'ใบสมัครของคุณ')); return true; }
  if (aceLineSettings_().incomingAck) aceLineReply_(token, 'ได้รับข้อความแล้ว ทีมงานจะตอบกลับในแชทนี้ 🙏', ACE_APPLY_QUICK);
  return true;
}

// Follow, buttons, pictures and other events of a LINE account that belongs only to an applicant.
function aceApplyHandleOther_(userId, token, ev, link) {
  aceOpsInit_();
  var c = aceApplyCandidateOf_(userId);
  if (!c) return false;
  var kind = ev.type === 'message' && ev.message ? String(ev.message.type || '') : '';
  // Someone who is also staff: only pictures and clips for an application that is still open.
  if (link && (!ACE_APPLY_KINDS[kind] || ['HIRED', 'REJECTED', 'WITHDRAWN'].indexOf(c.stage) >= 0)) return false;
  if (ACE_APPLY_KINDS[kind]) { aceApplyReceiveFile_(c, userId, token, ev.message); return true; }
  if (ev.type === 'message') {
    aceApplyLog_(c, userId, 'IN', 'NON_TEXT', '[' + kind + ']');
    aceLineReply_(token, 'ส่งเป็นข้อความ รูป หรือวิดีโอได้เลย', ACE_APPLY_QUICK);
  } else {
    aceApplyReply_(token, c, userId, aceApplyCard_(c, 'ใบสมัครของคุณ'));
  }
  return true;
}

/* ------------------------------ Pictures and videos sent in the chat ------------------------------ */

function aceApplyFileCount_(c) {
  var n = {};
  (c.files || []).forEach(function(f) { n[f.kind] = (n[f.kind] || 0) + 1; });
  return Object.keys(ACE_APPLY_KINDS).filter(function(k) { return n[k]; }).map(function(k) { return ACE_APPLY_KINDS[k] + ' ' + n[k]; }).join(' · ');
}

function aceApplyNeedsFiles_(c) { return !!c.applyCode && !c.purgedAt && (c.stage === 'APPLIED' || c.stage === 'SCREENING') && (ACE_APPLY_NEED[c.position] || []).length > 0; }

// Needed kinds that have not arrived. Only while the team is still collecting; a file that failed to load does not count.
function aceApplyMissing_(c) {
  if (!c.applyCode || c.purgedAt || (c.stage !== 'APPLIED' && c.stage !== 'SCREENING')) return [];
  var has = {};
  (c.files || []).forEach(function(f) { if (f.status !== 'FAILED') has[f.type ? f.type.split('/')[0] : (f.as || f.kind)] = true; });
  return (ACE_APPLY_NEED[c.position] || []).filter(function(k) { return !has[k]; });
}
function aceApplyMissingText_(c) {
  var need = ACE_APPLY_NEED[c.position] || [], miss = aceApplyMissing_(c);
  return miss.length ? 'ยังขาด:\n' + miss.map(function(k) { return '- ' + ACE_APPLY_ASK[c.position][need.indexOf(k)]; }).join('\n') +
    (miss.indexOf('video') >= 0 ? '\nวิดีโอไฟล์ละไม่เกิน 50 MB ถ้าใหญ่กว่านั้นส่งเป็นลิงก์ได้' : '') : '';
}

// Whom to chase: NOCHAT = filled in the form but never sent the LINE message, FILES = in the chat but files are missing.
function aceApplyFollow_(c) {
  if (!c.applyCode || c.purgedAt || (c.stage !== 'APPLIED' && c.stage !== 'SCREENING')) return '';
  return !c.lineUserId ? 'NOCHAT' : (aceApplyMissing_(c).length ? 'FILES' : '');
}

// Changes the Files cell under the script lock. fn gets the current list and returns the new one (null = no change).
function aceApplyEditFiles_(candidateId, fn) {
  return aceOpsWithLock_(function() {
    var c = aceOpsCandidates_().filter(function(x) { return x.candidateId === candidateId && !x.purgedAt; })[0];
    if (!c) return null;
    var next = fn(c.files);
    if (next) { aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', candidateId, { Files: JSON.stringify(next) }); c.files = next; }
    return { candidate: c, changed: !!next };
  });
}

// Notes the file first and answers at once (the reply token is short-lived), then copies it from LINE to Drive.
function aceApplyReceiveFile_(c, userId, token, msg) {
  var id = String(msg.id || '');
  if (!/^\d{1,40}$/.test(id)) return;
  var full = false;
  var entry = { id: id, kind: msg.type, at: nowText_(), status: 'WAIT' };
  // Pictures and videos can also be sent as a plain file; its name tells which until the content is loaded.
  var ext = msg.type === 'file' ? String(msg.fileName || '').toLowerCase().split('.').pop() : '';
  if (/^(jpe?g|png|gif|webp)$/.test(ext)) entry.as = 'image'; else if (/^(mp4|mov)$/.test(ext)) entry.as = 'video';
  var out = aceApplyEditFiles_(c.candidateId, function(files) {
    if (files.some(function(f) { return f.id === id; })) return null;
    if (files.length >= ACE_APPLY_LIMITS.files) { full = true; return null; }
    return files.concat([entry]);
  });
  if (full) { aceLineReply_(token, 'ได้รับไฟล์ครบ ' + ACE_APPLY_LIMITS.files + ' ไฟล์แล้ว ถ้ามีเพิ่มเติม ส่งเป็นลิงก์ได้เลย', ACE_APPLY_QUICK); return; }
  if (!out) return;
  if (out.__aceError) { aceLineReply_(token, 'ระบบกำลังทำงาน กรุณาส่งไฟล์นี้อีกครั้ง', ACE_APPLY_QUICK); return; }
  if (!out.changed) return;
  aceApplyLog_(c, userId, 'IN', 'FILE', '[ส่ง' + ACE_APPLY_KINDS[msg.type] + ']');
  aceLineReply_(token, 'ได้รับ' + ACE_APPLY_KINDS[msg.type] + 'แล้ว ✅\nรวมที่ได้รับ: ' + aceApplyFileCount_(out.candidate) + '\n' + (aceApplyMissingText_(out.candidate) || 'ส่งเพิ่มได้เลย'), ACE_APPLY_QUICK);
  aceApplyFetchFile_(c, id, msg.type);
  // Tell the team once, when the file that was still missing has arrived.
  if (!aceApplyMissing_(c).length) return;
  var now = aceOpsCandidates_().filter(function(x) { return x.candidateId === c.candidateId; })[0];
  if (!now || !aceApplyNeedsFiles_(now) || aceApplyMissing_(now).length) return;
  var cache = CacheService.getScriptCache(), k = 'APPLY_READY_' + c.candidateId;
  if (cache.get(k)) return;
  cache.put(k, '1', 21600);
  aceApplyTellStaff_('ADMIN_RECRUIT_STEP', 'ผู้สมัครส่งรูปและวิดีโอครบแล้ว', aceApplyWho_(now) + '\n' + aceApplyFileCount_(now) + '\nพร้อมให้ตรวจ', 'ส่งไฟล์ครบ ACE-' + now.applyCode);
}

function aceApplyFolder_() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty(ACE_APPLY_FOLDER_KEY);
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var made = DriveApp.createFolder('ACE Applicants');
  p.setProperty(ACE_APPLY_FOLDER_KEY, made.getId());
  return made;
}

// Copies one LINE file to the private folder. Status: SAVED, or FAILED with a reason (a recruiter can try again).
function aceApplyFetchFile_(c, id, kind) {
  var patch = { status: 'FAILED', error: 'โหลดไฟล์จาก LINE ไม่ได้' };
  var saved = null;
  try {
    var base = 'https:\/\/api-data.line.me/v2/bot/message/' + id + '/content';
    var opts = { method: 'get', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + aceLineToken_() } };
    // LINE prepares videos and sounds first; wait for that a short while.
    if (kind === 'video' || kind === 'audio') for (var i = 0; i < 8; i++) {
      var st = {};
      try { st = JSON.parse(UrlFetchApp.fetch(base + '/transcoding', opts).getContentText() || '{}'); } catch (e) {}
      if (st.status !== 'processing') break;
      Utilities.sleep(3000);
    }
    var res = UrlFetchApp.fetch(base, opts);
    if (res.getResponseCode() === 200) {
      var blob = res.getBlob();
      var type = String(blob.getContentType() || '').split(';')[0].trim().toLowerCase();
      var size = blob.getBytes().length;
      if (!ACE_APPLY_TYPES[type]) patch.error = 'ไม่ใช่รูป วิดีโอ หรือเสียง';
      // Apps Script reads at most 50 MB per request.
      else if (size >= 50 * 1024 * 1024) patch.error = 'ไฟล์ใหญ่เกิน 50 MB';
      else {
        saved = aceApplyFolder_().createFile(blob.setName('ACE-' + c.applyCode + '-' + id + '.' + ACE_APPLY_TYPES[type]));
        patch = { status: 'SAVED', error: '', driveId: saved.getId(), type: type, size: size };
      }
    } else if (res.getResponseCode() === 202) patch.error = 'LINE ยังเตรียมไฟล์ไม่เสร็จ';
  } catch (e) {
    try { console.warn('ACE APPLY file failed: ' + e); } catch (ignore) {}
    patch.error = kind === 'video' ? 'โหลดวิดีโอไม่ได้ ไฟล์อาจใหญ่เกิน 50 MB' : patch.error;
  }
  var out = aceApplyEditFiles_(c.candidateId, function(files) { return files.map(function(f) { return f.id === id && f.status !== 'SAVED' ? Object.assign({}, f, patch) : f; }); });
  // Cleared or busy in the meantime: leave no copy behind that no application points to.
  if (saved && (!out || out.__aceError || !out.candidate.files.some(function(f) { return f.driveId === saved.getId(); }))) { try { saved.setTrashed(true); } catch (e) {} }
  return patch;
}

function aceApplySafeFiles_(c) {
  return (c.files || []).map(function(f) { return { id: f.id, kind: f.kind, label: ACE_APPLY_KINDS[f.kind] || f.kind, at: f.at, status: f.status, error: f.error || '', size: f.size || 0 }; });
}

function aceApplyTrashFiles_(c) {
  c.files.forEach(function(f) { if (f.driveId) try { DriveApp.getFileById(f.driveId).setTrashed(true); } catch (e) { try { console.warn('ACE APPLY trash failed: ' + e); } catch (ignore) {} } });
}

function aceApplyFindFile_(candidateId, fileId) {
  var c = aceOpsCandidates_().filter(function(x) { return x.candidateId === String(candidateId || '') && !x.purgedAt; })[0];
  var f = c && c.files.filter(function(x) { return x.id === String(fileId || ''); })[0];
  return f ? { candidate: c, file: f } : null;
}

/* ------------------------------ Audition times, picked in the chat ------------------------------ */

// c.audition: { offerId, slots: ['2026-12-30T14:00'], seats, place, note, sentAt, by, picked, pickedAt, declinedAt, remindedFor }.
// Times of the current offer that can still be picked (not in the past). Empty when nothing is waiting for the applicant.
function aceApplySlotsOpen_(c) {
  if (c.stage !== 'AUDITION' || c.auditionAt || !c.audition.offerId || c.purgedAt) return [];
  var now = aceApplyNow_();
  return (c.audition.slots || []).filter(function(s) { return s > now; });
}

function aceApplySlotLabel_(slot) { return aceLineDayLabel_(slot.slice(0, 10)) + ' ' + slot.slice(11, 16) + ' น.'; }

function aceApplySlotMessage_(c) {
  var a = c.audition, text = function(t, o) { return Object.assign({ type: 'text', text: t, wrap: true }, o || {}); };
  var body = [text('นัดออดิชัน ' + (ACE_APPLY_POSITIONS[c.position] || c.position), { weight: 'bold', size: 'lg' }), text('แตะวันและเวลาที่สะดวก', { margin: 'sm' })];
  if (a.place) body.push(text('สถานที่: ' + a.place, { margin: 'md', size: 'sm' }));
  if (a.note) body.push(text(a.note, { margin: 'sm', size: 'sm', color: '#526580' }));
  var button = function(label, i, style) { return { type: 'button', style: style, height: 'sm', margin: 'sm', action: { type: 'postback', label: label.slice(0, 20), data: 'aud=' + a.offerId + '&i=' + i, displayText: label } }; };
  var open = aceApplySlotsOpen_(c);
  return { type: 'flex', altText: 'นัดออดิชัน: แตะเพื่อเลือกวันและเวลา', contents: { type: 'bubble', body: { type: 'box', layout: 'vertical', contents: body },
    footer: { type: 'box', layout: 'vertical', contents: open.map(function(s) { return button(aceApplySlotLabel_(s), a.slots.indexOf(s), 'primary'); }).concat([button('ไม่สะดวกทุกเวลา', 'x', 'secondary')]) } } };
}

// People already booked for this exact time (also ones set by hand).
function aceApplySlotTaken_(list, slot, exceptId) {
  return list.filter(function(c) { return c.candidateId !== exceptId && !c.purgedAt && c.stage === 'AUDITION' && c.auditionAt === slot; }).length;
}

// An applicant tapped a time (or "none of these"). Returns true when the postback was one of ours.
function aceApplyHandleSlot_(userId, token, data) {
  var m = data.match(/^aud=([A-Z0-9]{6,20})&i=(\d|x)$/);
  if (!m) return false;
  aceOpsInit_();
  var out = aceOpsWithLock_(function() {
    var all = aceOpsCandidates_();
    var c = all.filter(function(x) { return x.lineUserId === userId && !x.purgedAt && x.audition.offerId === m[1]; })[0];
    if (!c || c.stage !== 'AUDITION') return { text: 'นัดชุดนี้ใช้ไม่ได้แล้ว พิมพ์ "สถานะใบสมัคร" เพื่อดูล่าสุด', candidate: c };
    var a = Object.assign({}, c.audition);
    if (m[2] === 'x') {
      if (c.auditionAt) return { text: 'คุณเลือกไว้แล้ว ' + aceApplyDateText_(c.auditionAt) + ' ถ้ามาไม่ได้ พิมพ์บอกทีมงานในแชทนี้', candidate: c };
      var again = !!a.declinedAt;
      a.declinedAt = nowText_();
      aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { Audition: JSON.stringify(a), Version: c.version + 1, UpdatedAt: nowText_() });
      return { text: 'พิมพ์วันและเวลาที่สะดวกในแชทนี้ได้เลย ทีมงานจะนัดให้ใหม่', candidate: c, tell: again ? '' : 'ไม่สะดวกทุกเวลาที่เสนอ', said: 'ไม่สะดวกทุกเวลา' };
    }
    var slot = (a.slots || [])[Number(m[2])];
    if (!slot || slot <= aceApplyNow_()) return { text: 'เวลานี้ผ่านไปแล้ว กรุณาเลือกเวลาอื่น', candidate: c };
    // A time set by HR after this offer stands; it is not replaced by a tap on an old message.
    if (c.auditionAt && c.auditionAt !== a.picked) return { text: 'ทีมงานนัดคุณไว้แล้ว ' + aceApplyDateText_(c.auditionAt), candidate: c };
    if (c.auditionAt === slot) return { text: 'คุณเลือกเวลานี้ไว้แล้ว ' + aceApplyDateText_(slot), candidate: c };
    if (aceApplySlotTaken_(all, slot, c.candidateId) >= (a.seats || 1)) return { text: 'เวลา ' + aceApplySlotLabel_(slot) + ' มีคนจองเต็มแล้ว กรุณาเลือกเวลาอื่น', candidate: c };
    var moved = !!c.auditionAt;
    a.picked = slot; a.pickedAt = aceApplyNow_(); a.declinedAt = '';
    aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { AuditionAt: slot, Audition: JSON.stringify(a), Version: c.version + 1, UpdatedAt: nowText_() });
    return { text: (moved ? 'เปลี่ยนนัดแล้ว ✅\n' : 'นัดออดิชันแล้ว ✅\n') + aceApplyDateText_(slot) + (a.place ? '\nสถานที่: ' + a.place : '') + '\n\nถ้ามาไม่ได้ พิมพ์บอกในแชทนี้', candidate: c,
      tell: (moved ? 'เปลี่ยนนัดออดิชันเป็น ' : 'เลือกนัดออดิชัน ') + aceApplyDateText_(slot), said: 'เลือก ' + aceApplySlotLabel_(slot) };
  });
  if (out.__aceError) { aceLineReply_(token, 'ระบบกำลังทำงาน กรุณาแตะอีกครั้ง'); return true; }
  if (out.said) aceApplyLog_(out.candidate, userId, 'IN', 'AUDITION', '[' + out.said + ']');
  if (out.candidate) aceApplyReply_(token, out.candidate, userId, out.text); else aceLineReply_(token, out.text);
  if (out.tell) aceApplyTellStaff_('ADMIN_RECRUIT_STEP', 'ผู้สมัครตอบนัดออดิชัน', aceApplyWho_(out.candidate) + '\n' + out.tell, 'ตอบนัดออดิชัน ACE-' + (out.candidate.applyCode || ''));
  return true;
}

// Runs every hour once an offer has been sent. Only times the applicant picked in the chat are reminded: a time typed
// in by HR may not have been agreed with the applicant yet.
function aceApplyReminderTrigger(e) {
  if (!isFromProjectTrigger_(e)) return;
  aceApplyRemind_();
}
function aceApplyRemind_() {
  aceOpsInit_(); aceLineInit_();
  if (!aceHubFlagAnyOn_('ops') || !aceLineReady_('')) return 0;
  var now = aceApplyNow_(), hour = Number(now.slice(11, 13)), at = function(s) { return new Date(s + ':00+07:00').getTime(); };
  if (hour < 8 || hour >= 20) return 0;
  var due = aceOpsWithLock_(function() {
    return aceOpsCandidates_().filter(function(c) {
      var a = c.audition;
      if (c.purgedAt || c.stage !== 'AUDITION' || !c.lineUserId || !c.auditionAt || a.picked !== c.auditionAt || a.remindedFor === c.auditionAt) return false;
      var left = at(c.auditionAt) - at(now);
      // Someone who picked the time only just now does not need it repeated.
      if (left <= 0 || left > ACE_APPLY_REMIND_HOURS * 3600000 || (a.pickedAt && at(now) - at(a.pickedAt) < 3 * 3600000)) return false;
      // Marked before sending, so a failed push is not tried again every hour.
      aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { Audition: JSON.stringify(Object.assign({}, a, { remindedFor: c.auditionAt })) });
      return true;
    });
  });
  if (due.__aceError) return 0;
  due.forEach(function(c) {
    aceLineSendTo_([aceApplyTarget_(c)], '⏰ เตือนนัดออดิชัน\n' + aceApplyDateText_(c.auditionAt) + (c.audition.place ? '\nสถานที่: ' + c.audition.place : '') + (c.audition.note ? '\n' + c.audition.note : '') + '\n\nถ้ามาไม่ได้ พิมพ์บอกในแชทนี้', { event: 'APPLY_REMIND' });
  });
  return due.length;
}
function aceApplyReminderOn_() {
  try {
    if (ScriptApp.getProjectTriggers().some(function(t) { return t.getHandlerFunction() === ACE_APPLY_REMIND_HANDLER; })) return true;
    ScriptApp.newTrigger(ACE_APPLY_REMIND_HANDLER).timeBased().everyHours(1).create();
    return true;
  } catch (e) { try { console.warn('ACE APPLY reminder trigger failed: ' + e); } catch (ignore) {} return false; }
}

/* ------------------------------ Recruiters ------------------------------ */

function aceApplyTarget_(c) { return { type: 'CANDIDATE', key: c.candidateId, name: c.name, lineUserId: c.lineUserId }; }

// Sends audition times to choose from (1 message of the push quota). A new offer replaces the earlier one and its booking.
// input: { slots: ['yyyy-MM-ddTHH:mm'], seats, place, note }.
function aceApplyOfferSlots(clientUser, candidateId, input) {
  return aceOpsRun_(clientUser, 'ops.recruit', function(actor, cid) {
    var x = input || {}, now = aceApplyNow_();
    if (!aceLineReady_('')) return aceHubFail_('NOT_CONFIGURED', 'ยังไม่ได้เปิดใช้ LINE OA');
    var slots = (Array.isArray(x.slots) ? x.slots : []).map(String).filter(function(s, i, a) { return s && a.indexOf(s) === i; }).sort();
    if (!slots.length || slots.length > ACE_APPLY_SLOTS) return aceHubFail_('BAD_INPUT', 'ใส่วันและเวลา 1–' + ACE_APPLY_SLOTS + ' ตัวเลือก');
    if (slots.some(function(s) { return !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(s) || isNaN(new Date(s + ':00+07:00').getTime()); })) return aceHubFail_('BAD_INPUT', 'วันและเวลาไม่ถูกต้อง');
    if (slots[0] <= now) return aceHubFail_('BAD_INPUT', 'มีเวลาที่ผ่านไปแล้ว กรุณาแก้ก่อนส่ง');
    var seats = Math.round(Number(x.seats || 1));
    if (!(seats >= 1 && seats <= 50)) return aceHubFail_('BAD_INPUT', 'จำนวนคนต่อเวลาต้องอยู่ระหว่าง 1–50');
    var audition = { offerId: aceOpsNewId_('AU'), slots: slots, seats: seats, place: aceLineClean_(x.place, 200), note: aceLineClean_(x.note, 300), sentAt: nowText_(), by: actor.name };
    var saved = aceOpsWithLock_(function() {
      var all = aceOpsCandidates_(), c = all.filter(function(y) { return y.candidateId === String(candidateId || ''); })[0];
      if (!c || c.purgedAt) return aceHubFail_('NOT_FOUND', 'ไม่พบผู้สมัคร');
      if (!c.lineUserId) return aceHubFail_('NOT_LINKED', 'ผู้สมัครคนนี้ยังไม่ได้เข้าแชท LINE');
      if (['APPLIED', 'SCREENING', 'AUDITION'].indexOf(c.stage) < 0) return aceHubFail_('LOCKED', 'ผู้สมัครนี้ผ่านขั้นนัดออดิชันแล้ว');
      var full = slots.filter(function(s) { return aceApplySlotTaken_(all, s, c.candidateId) >= seats; });
      if (full.length) return aceHubFail_('SLOT_FULL', 'มีคนจองเต็มแล้ว: ' + full.map(aceApplySlotLabel_).join(', '));
      aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { Stage: 'AUDITION', AuditionAt: '', Audition: JSON.stringify(audition), Version: c.version + 1, UpdatedAt: nowText_() });
      return { before: c };
    });
    if (saved.__aceError) return saved;
    var c = Object.assign({}, saved.before, { stage: 'AUDITION', auditionAt: '', audition: audition });
    var res = aceLineSendTo_([aceApplyTarget_(c)], 'ให้เลือกเวลาออดิชัน:\n' + slots.map(function(s) { return '- ' + aceApplySlotLabel_(s); }).join('\n') + (audition.place ? '\nสถานที่: ' + audition.place : ''),
      { event: 'APPLY_AUDITION', by: actor.name, messages: [aceApplySlotMessage_(c)] });
    if (!res.sent) {
      // Not delivered: put the candidate back, unless something else changed meanwhile.
      aceOpsWithLock_(function() {
        var cur = aceOpsCandidates_().filter(function(y) { return y.candidateId === c.candidateId; })[0], b = saved.before;
        if (cur && cur.version === b.version + 1 && cur.audition.offerId === audition.offerId) aceHubUpdateById_(ACE_OPS_SHEETS.RC_CANDIDATES, 'CandidateID', c.candidateId, { Stage: b.stage, AuditionAt: b.auditionAt, Audition: JSON.stringify(b.audition), Version: cur.version + 1 });
        return {};
      });
      return aceHubFail_('SEND_FAILED', 'ส่งไม่สำเร็จ: ' + res.error);
    }
    try { aceLineCache_().remove('ACE_LINE_QUOTA'); } catch (e) {}
    aceOpsAudit_(actor, 'RC_AUDITION_OFFER', 'Candidate', c.candidateId, { slots: slots, seats: seats }, cid);
    return { reminders: aceApplyReminderOn_() };
  });
}

// One part of a file as base64; the page asks for the parts one after another and joins them.
function aceApplyFilePart(clientUser, candidateId, fileId, part) {
  return aceOpsRun_(clientUser, 'ops.recruit', function(actor) {
    var hit = aceApplyFindFile_(candidateId, fileId);
    if (!hit || hit.file.status !== 'SAVED') return aceHubFail_('NOT_FOUND', 'ไม่พบไฟล์นี้');
    var file = DriveApp.getFileById(hit.file.driveId);
    if (hit.file.size > ACE_APPLY_VIEW_MAX) {
      return aceOpsHas_(actor, 'ops.settings') ? { driveUrl: file.getUrl() } : aceHubFail_('TOO_BIG', 'ไฟล์ใหญ่เกินกว่าจะเปิดในหน้านี้ ให้ Super Admin เปิดจาก Google Drive โฟลเดอร์ ACE Applicants');
    }
    var parts = Math.max(1, Math.ceil(hit.file.size / ACE_APPLY_PART));
    var n = Math.floor(Number(part) || 0);
    if (n < 0 || n >= parts) return aceHubFail_('BAD_INPUT', 'ส่วนของไฟล์ไม่ถูกต้อง');
    var bytes = file.getBlob().getBytes();
    return { type: hit.file.type, parts: parts, data: Utilities.base64Encode(bytes.slice(n * ACE_APPLY_PART, (n + 1) * ACE_APPLY_PART)) };
  });
}

// Tries to copy a file from LINE again (LINE deletes files after a while).
function aceApplyRetryFile(clientUser, candidateId, fileId) {
  return aceOpsRun_(clientUser, 'ops.recruit', function() {
    var hit = aceApplyFindFile_(candidateId, fileId);
    if (!hit) return aceHubFail_('NOT_FOUND', 'ไม่พบไฟล์นี้');
    if (hit.file.status !== 'SAVED') {
      var res = aceApplyFetchFile_(hit.candidate, hit.file.id, hit.file.kind);
      if (res.status !== 'SAVED') return aceHubFail_('LINE_ERROR', res.error);
    }
    return { files: aceApplySafeFiles_(aceApplyFindFile_(candidateId, fileId).candidate) };
  });
}

// Chat between the applicant and the OA, oldest first. Only rows written for this application.
function aceApplyChat_(c) {
  if (!c.lineUserId) return [];
  return aceLineReadLog_().filter(function(r) { return r.type === 'CANDIDATE' && r.key === c.candidateId; }).slice(-40)
    .map(function(r) { return { at: r.at, direction: r.direction, text: r.text, status: r.status, error: r.error, by: r.by }; });
}

// Sends one LINE message to a paired applicant (1 message of the monthly push quota).
function aceApplyMessage(clientUser, candidateId, text) {
  return aceOpsRun_(clientUser, 'ops.recruit', function(actor, cid) {
    var msg = aceLineClean_(text, 2000);
    if (!msg) return aceHubFail_('BAD_INPUT', 'กรุณาพิมพ์ข้อความ');
    if (!aceLineReady_('')) return aceHubFail_('NOT_CONFIGURED', 'ยังไม่ได้เปิดใช้ LINE OA');
    var c = aceOpsCandidates_().filter(function(x) { return x.candidateId === String(candidateId || ''); })[0];
    if (!c || c.purgedAt) return aceHubFail_('NOT_FOUND', 'ไม่พบผู้สมัคร');
    if (!c.lineUserId) return aceHubFail_('NOT_LINKED', 'ผู้สมัครคนนี้ยังไม่ได้เข้าแชท LINE');
    var res = aceLineSendTo_([aceApplyTarget_(c)], msg, { event: 'APPLY_MESSAGE', by: actor.name });
    if (!res.sent) return aceHubFail_('SEND_FAILED', 'ส่งไม่สำเร็จ: ' + res.error);
    try { aceLineCache_().remove('ACE_LINE_QUOTA'); } catch (e) {}
    aceOpsAudit_(actor, 'RC_LINE_MESSAGE', 'Candidate', c.candidateId, {}, cid);
    return { chat: aceApplyChat_(c) };
  });
}

// Called when an applicant's contact details are cleared: the chat copy in ACE_LINE_LOG is cleared too.
function aceApplyPurgeLog_(candidateId, shortName) {
  var sheet = getDatabase().getSheetByName(ACE_LINE_SHEETS.LOG);
  if (!sheet || sheet.getLastRow() < 2) return;
  sheetObjects_(sheet).forEach(function(r) {
    if (aceLineText_(r.RecipientType) !== 'CANDIDATE' || aceLineText_(r.RecipientKey) !== candidateId) return;
    var head = ACE_LINE_HEADERS.ACE_LINE_LOG;
    [['Name', shortName], ['LineUserId', ''], ['Text', '[ล้างข้อมูลแล้ว]']].forEach(function(p) { sheet.getRange(r._row, head.indexOf(p[0]) + 1).setValue(p[1]); });
  });
}

/* ---- BEGIN EMBEDDED AceApplyUI.html (generated by tools/embed-apply-ui.js, do not edit by hand) ---- */
function aceApplyEmbeddedUi_() {
  return "<!DOCTYPE html>\n<html lang=\"th\">\n<head>\n<meta charset=\"utf-8\">\n<base target=\"_top\">\n<title>สมัครงาน VJ / MC | ACE</title>\n<link href=\"https://fonts.googleapis.com/css2?family=Anuphan:wght@400;500;600;700&display=swap\" rel=\"stylesheet\">\n<!-- Public application form, served by aceApplyPage_ for /exec?apply=1. After a change run: node tools/embed-apply-ui.js\nApps Script strips line comments from served pages, so the script below uses only block comments\nand writes every double slash inside a string as \\/\\/. -->\n<style>\n:root { --ink: #0b1f3a; --muted: #526580; --line: #cfdeec; --sky: #d8effd; --blue: #1766ae; --bad: #b42318; --green: #06c755; }\n* { box-sizing: border-box; }\n[hidden] { display: none !important; }\nbody { margin: 0; font-family: 'Anuphan', 'Noto Sans Thai', system-ui, sans-serif; font-size: 16px; line-height: 1.55; color: var(--ink); background: #fff; }\nheader { background: linear-gradient(180deg, #9fd2f5, var(--sky)); padding: 22px 20px 58px; }\n.wrap { max-width: 560px; margin: 0 auto; }\n.brand { display: flex; align-items: center; gap: 10px; font-weight: 600; }\n.brand img { width: 40px; height: 40px; border-radius: 10px; }\nh1 { font-size: 1.75rem; line-height: 1.25; margin: 18px 0 6px; font-weight: 700; text-wrap: balance; }\nheader p { margin: 0; white-space: pre-line; }\nmain { padding: 0 16px 40px; margin-top: -36px; }\n.sheet { background: #fff; border: 1px solid var(--line); border-radius: 16px; padding: 20px; }\n.f { margin-bottom: 16px; }\n.f > label, legend { display: block; font-weight: 600; margin-bottom: 6px; padding: 0; }\n.opt { font-weight: 400; color: var(--muted); }\ninput[type=text], input[type=tel], textarea { width: 100%; min-height: 48px; font: inherit; color: inherit; padding: 11px 13px; border: 1px solid #a9bfd4; border-radius: 10px; background: #fff; }\ntextarea { min-height: 84px; resize: vertical; }\ninput:focus-visible, textarea:focus-visible, button:focus-visible, a:focus-visible, .pos input:focus-visible + span { outline: 3px solid #6bb8ef; outline-offset: 2px; }\n[aria-invalid=true] { border-color: var(--bad) !important; }\n.err { color: var(--bad); font-size: .9rem; margin-top: 5px; }\nfieldset { border: 0; padding: 0; margin: 0 0 16px; }\n.pos { display: flex; gap: 8px; flex-wrap: wrap; }\n.pos label { flex: 1 1 90px; position: relative; }\n.pos input { position: absolute; opacity: 0; inset: 0; }\n.pos span { display: flex; align-items: center; justify-content: center; min-height: 48px; border: 1px solid #a9bfd4; border-radius: 10px; font-weight: 600; cursor: pointer; }\n.pos input:checked + span { background: var(--blue); border-color: var(--blue); color: #fff; }\n.chk { display: flex; gap: 10px; align-items: flex-start; margin-bottom: 12px; cursor: pointer; }\n.chk input { width: 22px; height: 22px; margin: 1px 0 0; flex: none; accent-color: var(--blue); }\n.btn { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 54px; border: 0; border-radius: 12px; font: inherit; font-weight: 700; font-size: 1.08rem; text-decoration: none; cursor: pointer; background: var(--blue); color: #fff; }\n.btn[disabled] { opacity: .65; cursor: progress; }\n.btn.line { background: var(--green); color: #06270f; }\n.hint { color: var(--muted); font-size: .92rem; margin: 10px 0 0; }\n.ask { background: #eaf5fd; border-radius: 10px; padding: 12px 14px; margin-bottom: 16px; } .ask ul { margin: 6px 0 0; padding-left: 1.2em; }\n.trap { position: absolute; left: -9999px; }\nh2 { font-size: 1.35rem; margin: 0 0 6px; }\n.code { font-weight: 700; letter-spacing: .04em; white-space: nowrap; }\nol { padding-left: 1.3em; margin: 14px 0 18px; } li { margin-bottom: 4px; }\n.qr { text-align: center; } .qr canvas { width: 220px; height: 220px; }\n.plain { color: var(--blue); }\n</style>\n</head>\n<body>\n<header><div class=\"wrap\">\n<div class=\"brand\"><img src=\"https://raw.githubusercontent.com/ameen2547/ACE-ATD_PORTRAL/main/assets/logo-192.png\" alt=\"\">ACE</div>\n<h1 id=\"title\">สมัครงานกับ ACE</h1>\n<p id=\"intro\">กรอกข้อมูลแล้วคุยกับทีมงานต่อใน LINE ได้เลย</p>\n</div></header>\n<main><div class=\"wrap\">\n<section class=\"sheet\" id=\"closed\" hidden><h2>ขณะนี้ยังไม่เปิดรับสมัคร</h2><p class=\"hint\">กรุณากลับมาดูใหม่ภายหลัง</p></section>\n<form class=\"sheet\" id=\"form\" novalidate hidden>\n<fieldset id=\"f-position\"><legend>ตำแหน่งที่สมัคร</legend><div class=\"pos\" id=\"positions\"></div></fieldset>\n<div class=\"f\"><label for=\"name\">ชื่อ-นามสกุล</label><input type=\"text\" id=\"name\" maxlength=\"120\" autocomplete=\"name\"></div>\n<div class=\"f\"><label for=\"stageName\">ชื่อเล่น</label><input type=\"text\" id=\"stageName\" maxlength=\"80\"></div>\n<div class=\"f\"><label for=\"age\">อายุ</label><input type=\"text\" id=\"age\" maxlength=\"2\" inputmode=\"numeric\"></div>\n<div class=\"f\"><label for=\"phone\">เบอร์โทร</label><input type=\"tel\" id=\"phone\" maxlength=\"20\" autocomplete=\"tel\" inputmode=\"tel\"></div>\n<div class=\"f\"><label for=\"tiktok\">TikTok ID <span class=\"opt\">(ถ้ามี)</span></label><input type=\"text\" id=\"tiktok\" maxlength=\"30\" autocapitalize=\"none\" autocorrect=\"off\" spellcheck=\"false\" placeholder=\"@\"></div>\n<div class=\"f\"><label for=\"expYears\"><span id=\"expLabel\">มีประสบการณ์มานานเท่าไร</span></label><input type=\"text\" id=\"expYears\" maxlength=\"120\" placeholder=\"เช่น 1 ปี 6 เดือน หรือ ยังไม่เคย\"></div>\n<div class=\"f\"><label for=\"expPlace\">เคยทำมาจากที่ไหนบ้าง <span class=\"opt\">(ถ้ามี)</span></label><textarea id=\"expPlace\" maxlength=\"600\" placeholder=\"ชื่อบริษัท สังกัด หรือช่อง และทำช่วงไหน\"></textarea></div>\n<div class=\"f\"><label for=\"link\">ลิงก์ผลงาน <span class=\"opt\">(ถ้ามี)</span></label><input type=\"text\" id=\"link\" maxlength=\"300\" inputmode=\"url\" autocapitalize=\"none\" autocorrect=\"off\" spellcheck=\"false\" placeholder=\"https://\"></div>\n<div class=\"f\"><label for=\"available\">วันและเวลาที่สะดวก <span class=\"opt\">(ถ้ามี)</span></label><input type=\"text\" id=\"available\" maxlength=\"200\"></div>\n<div class=\"f\" id=\"refBox\" hidden><label for=\"referredBy\">ใครแนะนำมา <span class=\"opt\">(ถ้ามี)</span></label><input type=\"text\" id=\"referredBy\" maxlength=\"80\"></div>\n<div class=\"trap\" aria-hidden=\"true\"><label for=\"website\">Website</label><input type=\"text\" id=\"website\" tabindex=\"-1\" autocomplete=\"off\"></div>\n<div id=\"extra\"></div>\n<div class=\"ask\" id=\"ask\" hidden><b>เตรียมไว้ส่งในแชท LINE หลังส่งใบสมัคร</b><ul id=\"askList\"></ul></div>\n<label class=\"chk\"><input type=\"checkbox\" id=\"consent\"><span id=\"consentText\"></span></label>\n<div class=\"err\" id=\"formErr\" role=\"alert\"></div>\n<button class=\"btn\" id=\"send\" type=\"submit\">ส่งใบสมัครและไปที่ LINE</button>\n</form>\n<section class=\"sheet\" id=\"done\" tabindex=\"-1\" hidden>\n<h2>บันทึกใบสมัครแล้ว</h2>\n<div>รหัสใบสมัคร <span class=\"code\" id=\"code\"></span></div>\n<div id=\"toLine\">\n<ol><li id=\"step1\">กดปุ่มด้านล่างเพื่อเปิดแชท LINE</li><li>กด <b>ส่ง</b> ข้อความที่พิมพ์ไว้ให้แล้ว</li><li>ส่งรูปและวิดีโอในแชทเดียวกัน</li></ol>\n<div class=\"qr\" id=\"qr\" hidden><canvas id=\"qrCanvas\" width=\"440\" height=\"440\" role=\"img\" aria-label=\"QR เปิดแชท LINE\"></canvas></div>\n<a class=\"btn line\" id=\"open\" target=\"_top\">เปิดแชท LINE</a>\n<p class=\"hint\">ถ้าแชทไม่เปิด <a class=\"plain\" id=\"add\" target=\"_top\">เพิ่มเพื่อน LINE ก่อน</a> แล้วส่งรหัสใบสมัครในแชท</p>\n</div>\n<p id=\"noLine\" hidden>ทีมงานจะติดต่อกลับตามเบอร์โทรที่ให้ไว้</p>\n</section>\n</div></main>\n<script>\n(function() {\n'use strict';\nvar CONF = \"__ACE_APPLY_CONF__\";\nvar $ = function(id) { return document.getElementById(id); };\nvar idem = '';\nfor (var i = 0; i < 24; i++) idem += 'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 36));\nif (CONF.intro) $('intro').textContent = CONF.intro;\nif (!CONF.open) { $('closed').hidden = false; $('intro').hidden = true; return; }\n$('form').hidden = false;\n$('refBox').hidden = CONF.from !== 'friend';\n$('consentText').textContent = 'ยินยอมให้ ACE เก็บข้อมูลนี้ รวมถึงรูปและวิดีโอที่ส่งในแชท เพื่อพิจารณาการสมัครงาน หากไม่ผ่านหรือถอนตัว ข้อมูลเหล่านี้จะเก็บไว้อย่างน้อย ' + CONF.retentionDays + ' วันก่อนล้าง';\nCONF.questions.forEach(function(q, i) {\nvar d = document.createElement('div'), l = document.createElement('label'), a = document.createElement('textarea'), o = document.createElement('span');\nd.className = 'f'; l.htmlFor = a.id = 'q' + i; a.maxLength = 400; l.textContent = q + ' '; o.className = 'opt'; o.textContent = '(ถ้ามี)';\nl.appendChild(o); d.appendChild(l); d.appendChild(a); $('extra').appendChild(d);\n});\nfunction showAsk() {\nvar r = document.querySelector('input[name=position]:checked');\nif (!r) return;\n$('expLabel').textContent = r.value === 'OTHER' ? 'มีประสบการณ์มานานเท่าไร' : 'มีประสบการณ์เป็น ' + r.value + ' มานานเท่าไร';\n$('askList').textContent = '';\nCONF.ask[r.value].forEach(function(t) { var li = document.createElement('li'); li.textContent = t; $('askList').appendChild(li); });\n$('ask').hidden = false;\n}\nCONF.positions.forEach(function(p) {\nvar l = document.createElement('label'), r = document.createElement('input'), s = document.createElement('span');\nr.type = 'radio'; r.name = 'position'; r.value = p[0]; r.checked = CONF.positions.length === 1;\ns.textContent = p[1];\nl.appendChild(r); l.appendChild(s); $('positions').appendChild(l);\n});\n$('positions').addEventListener('change', showAsk);\nshowAsk();\nfunction clearErr() {\ndocument.querySelectorAll('.err.one').forEach(function(n) { n.remove(); });\ndocument.querySelectorAll('[aria-invalid]').forEach(function(n) { n.removeAttribute('aria-invalid'); n.removeAttribute('aria-describedby'); });\n$('formErr').textContent = '';\n}\nfunction fieldErr(node, box, text) {\nvar d = document.createElement('div');\nd.className = 'err one'; d.id = 'e-' + (node.id || node.name); d.textContent = text;\nbox.appendChild(d);\nnode.setAttribute('aria-invalid', 'true'); node.setAttribute('aria-describedby', d.id);\nreturn node;\n}\nfunction fixed(e) {\nvar n = e.target.name === 'position' ? document.querySelector('input[name=position]') : e.target;\nvar d = $('e-' + (n.id || n.name));\nif (d) { d.remove(); n.removeAttribute('aria-invalid'); n.removeAttribute('aria-describedby'); }\nif (n.type === 'checkbox') $('formErr').textContent = '';\n}\n$('form').addEventListener('input', fixed);\n$('form').addEventListener('change', fixed);\nfunction isPhone() { return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); }\n$('form').addEventListener('submit', function(e) {\ne.preventDefault();\nclearErr();\nvar pos = document.querySelector('input[name=position]:checked');\nvar bad = [];\nif (!pos) bad.push(fieldErr(document.querySelector('input[name=position]'), $('f-position'), 'เลือกตำแหน่งที่สมัคร'));\nif ($('name').value.trim().length < 2) bad.push(fieldErr($('name'), $('name').parentNode, 'กรอกชื่อ-นามสกุล'));\nif (!$('stageName').value.trim()) bad.push(fieldErr($('stageName'), $('stageName').parentNode, 'กรอกชื่อเล่น'));\nvar age = Number($('age').value.trim());\nif (!/^\\d{1,2}$/.test($('age').value.trim())) bad.push(fieldErr($('age'), $('age').parentNode, 'กรอกอายุเป็นตัวเลข'));\nelse if (age < CONF.minAge) bad.push(fieldErr($('age'), $('age').parentNode, 'ผู้สมัครต้องมีอายุ ' + CONF.minAge + ' ปีขึ้นไป'));\nif (!/^\\+?\\d{9,15}$/.test($('phone').value.replace(/[^\\d+]/g, ''))) bad.push(fieldErr($('phone'), $('phone').parentNode, 'กรอกเบอร์โทรให้ครบ เช่น 0812345678'));\nif ($('tiktok').value.trim() && !/^@?[A-Za-z0-9._]{2,24}$/.test($('tiktok').value.trim())) bad.push(fieldErr($('tiktok'), $('tiktok').parentNode, 'ใช้ได้เฉพาะ a-z 0-9 จุด และขีดล่าง'));\nif (!$('expYears').value.trim()) bad.push(fieldErr($('expYears'), $('expYears').parentNode, 'กรอกประสบการณ์ ถ้ายังไม่เคยให้พิมพ์ว่า ยังไม่เคย'));\nif ($('link').value.trim() && !/^https?:\\/\\/\\S+$/i.test($('link').value.trim())) bad.push(fieldErr($('link'), $('link').parentNode, 'ลิงก์ต้องขึ้นต้นด้วย https:\\/\\/'));\nif (bad.length) { bad[0].focus(); return; }\nif (!$('consent').checked) { $('formErr').textContent = 'กรุณายินยอมให้เก็บข้อมูลเพื่อการสมัครงาน'; $('consent').focus(); return; }\nvar btn = $('send');\nbtn.disabled = true; btn.textContent = 'กำลังส่งใบสมัคร…';\nvar again = function(msg) { btn.disabled = false; btn.textContent = 'ส่งใบสมัครและไปที่ LINE'; $('formErr').textContent = msg; };\ngoogle.script.run\n.withSuccessHandler(function(res) { if (res && res.ok) done(res); else again((res && res.message) || 'ส่งไม่สำเร็จ กรุณาลองใหม่'); })\n.withFailureHandler(function() { again('เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วกดส่งอีกครั้ง ข้อมูลที่กรอกยังอยู่'); })\n.aceApplySubmit({ idem: idem, position: pos.value, name: $('name').value, stageName: $('stageName').value, phone: $('phone').value, tiktok: $('tiktok').value,\nage: age, expYears: $('expYears').value, expPlace: $('expPlace').value, link: $('link').value, available: $('available').value,\nanswers: CONF.questions.map(function(q, i) { return [q, $('q' + i).value]; }), consent: true, website: $('website').value, from: CONF.from, referredBy: $('referredBy').value });\n});\nfunction done(res) {\n$('form').hidden = true; $('done').hidden = false; $('done').focus(); window.scrollTo(0, 0);\n$('intro').hidden = true;\n$('code').textContent = res.code;\nif (!res.chatUrl) { $('toLine').hidden = true; $('noLine').hidden = false; return; }\n$('open').href = res.chatUrl;\n$('add').href = res.addFriendUrl;\nif (!isPhone()) { showQr(res.chatUrl.split('?')[0] + '?' + res.code); return; }\n/* The browser allows this jump only shortly after the tap on \"send\"; otherwise the green button stays. */\ntry { window.top.location.href = res.chatUrl; } catch (err) {}\n}\n/* The LINE chat link works only on phones, so a computer shows it as a QR code (only the code as text, to keep the QR easy to scan). */\nfunction showQr(url) {\nvar s = document.createElement('script');\ns.src = 'https:\\/\\/cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';\ns.integrity = 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k'; s.crossOrigin = 'anonymous';\ns.onload = function() {\nvar qr = window.qrcode(0, 'L'); qr.addData(url); qr.make();\nvar n = qr.getModuleCount(), cell = Math.floor(440 / (n + 8)), pad = Math.floor((440 - cell * n) / 2), g = $('qrCanvas').getContext('2d');\ng.fillStyle = '#fff'; g.fillRect(0, 0, 440, 440); g.fillStyle = '#0b1f3a';\nfor (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(pad + c * cell, pad + r * cell, cell, cell);\n$('qr').hidden = false; $('open').hidden = true;\n$('step1').textContent = 'ใช้กล้องมือถือสแกน QR นี้เพื่อเปิดแชท LINE';\n};\ndocument.head.appendChild(s);\n}\n})();\n</script>\n</body>\n</html>\n";
}
/* ---- END EMBEDDED AceApplyUI.html ---- */
