/* Integration tests: HR day page, LINE alerts for HR, audition times picked in the chat, application channels, hiring into
   the roster, employee documents and checklists (AceHrDesk.gs, AceApply.gs, AceOps.gs). Run: node tests/hr-desk.integration.js */
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const path = require('path');
const REPO = process.argv[2] || path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail && !cond ? '  [' + String(detail).slice(0, 400) + ']' : '')); }
const J = v => JSON.stringify(v);

const env = makeEnv({ repo: REPO }), s = env.ctx;
seed(env);
env.db.getSheetByName('Admin_Users').data.push(['staff', 'x', 'Staff One', 'Admin', '', ''], ['hana', 'x', 'Hana', 'HR', '', ''], ['rec', 'x', 'Rina', 'Recruiter', '', '']);
const sa = adminSession(env, 'admin', 'Super Admin'), staff = adminSession(env, 'staff', 'Admin'), hr = adminSession(env, 'hana', 'HR'), rec = adminSession(env, 'rec', 'Recruiter'), mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');
const drive = {};
let foldersMade = 0;
const folder = { getId: () => 'F1', isTrashed: () => false, createFile: b => { const id = 'D' + (Object.keys(drive).length + 1); return (drive[id] = { getId: () => id, getUrl: () => '', getBlob: () => b, setTrashed(v) { this.trashed = v; } }); } };
s.DriveApp = { getFolderById: () => folder, createFolder: () => { foldersMade++; return folder; }, getFileById: id => drive[id] };
const calls = [];
let pushFail = false;
s.UrlFetchApp = { fetch(url, opts) {
  if (url.indexOf('https://api-data.line.me/') === 0) {
    const b = { getContentType: () => /\/message\/7/.test(url) ? 'video/mp4' : 'image/jpeg', getBytes: () => [1, 2, 3], setName: () => b };
    return { getResponseCode: () => 200, getBlob: () => b, getContentText: () => J({ status: 'succeeded' }) };
  }
  const p = url.replace('https://api.line.me/v2/bot', '');
  calls.push({ p, body: opts.payload ? JSON.parse(opts.payload) : null });
  const bad = pushFail && p === '/message/push';
  return { getResponseCode: () => (bad ? 429 : 200), getContentText: () => J(bad ? { message: 'You have reached your monthly limit.' } : { displayName: 'L' }) };
} };
let triggers = [];
s.ScriptApp = Object.assign({}, s.ScriptApp, { getProjectTriggers: () => triggers, newTrigger: fn => ({ timeBased: () => ({ everyHours: () => ({ create: () => triggers.push({ getHandlerFunction: () => fn }) }) }) }) });
const U = n => 'U' + String(n).repeat(32);
const hook = ev => s.doPost({ parameter: { line: env.props.LINE_WEBHOOK_KEY }, postData: { contents: J({ events: [ev] }) } });
const say = (u, text) => hook({ type: 'message', replyToken: 'r', source: { type: 'user', userId: u }, message: { type: 'text', text } });
const file = (u, type, id) => hook({ type: 'message', replyToken: 'r', source: { type: 'user', userId: u }, message: { type, id } });
const tap = (u, data) => hook({ type: 'postback', replyToken: 'r', source: { type: 'user', userId: u }, postback: { data } });
const pushes = u => calls.filter(c => (c.p === '/message/push' && c.body.to === u) || (c.p === '/message/multicast' && c.body.to.includes(u))).map(c => c.body.messages[0]);
const lastReply = () => { const r = calls.filter(c => c.p === '/message/reply').pop(); return r ? r.body.messages.map(m => m.text || m.altText).join('\n') : ''; };
const cand = id => s.aceOpsCandidates_().find(c => c.candidateId === id);

s.aceSetupHub(); s.aceSetupLine(); s.aceSetupOps();
env.props.LINE_CHANNEL_ACCESS_TOKEN = 'tok_' + 'x'.repeat(60);
s.aceLineSaveSettings_({ basicId: '@ace1234' });
let r = s.aceOpsSaveSettings(sa, { applyForm: { open: true, positions: ['VJ', 'MC'] } });
check('SETUP', 'LINE and the application form are ready', r.ok && s.aceLineReady_(''), J(r));

/* ---- LINE alerts for HR ---- */
const link = (user, n) => { const c = s.aceLineCreateLinkCode(user); if (c.ok) say(U(n), c.data.code); return c; };
check('ALERT', 'HR and recruitment-only accounts link LINE', link(hr, 'a').ok && link(rec, 'b').ok && s.aceLineActiveLinks_().filter(l => l.type === 'HR').length === 2);
let k = 0;
const full = o => Object.assign({ idem: 'test' + String(++k).padStart(16, '0'), position: 'VJ', name: 'สมหญิง ใจดี', stageName: 'ฝน', phone: '0812345678', tiktok: '@fon', age: 22, expYears: '1 ปี', expPlace: 'สังกัดตัวอย่าง', link: '', consent: true, website: '' }, o);
let a = s.aceApplySubmit(full({ from: 'tiktok' }));
check('ALERT', 'Application is accepted', a.ok, J(a));
if (!a.ok) { console.log(J(a)); process.exit(1); }
const one = s.aceOpsCandidates_()[0];
check('ALERT', 'New applicant reaches HR and recruitment-only, with a link to the HR page', pushes(U('a')).length === 1 && pushes(U('b')).length === 1 && /page=hr-recruit/.test(pushes(U('a'))[0].text), J(pushes(U('a'))));
check('ALERT', 'The LINE log holds no name or phone', !/สมหญิง|0812345678/.test(J(s.aceLineReadLog_().filter(l => l.type === 'HR'))));
say(U(1), 'ACE-' + one.applyCode);
let before = pushes(U('a')).length;
const need = s.ACE_APPLY_NEED.VJ;
need.forEach((k, i) => file(U(1), k, (k === 'video' ? '7' : '5') + i));
file(U(1), 'image', '59');
check('ALERT', 'Files complete: told once', pushes(U('a')).length === before + 1 && pushes(U('a')).pop().text.includes('ครบแล้ว'), J([need, cand(one.candidateId).files, pushes(U('a')).slice(before)]));
say(U('a'), 'ผู้สมัคร');
check('ALERT', 'HR reads the summary in the chat', lastReply().includes('พร้อมตรวจ (ส่งครบแล้ว) 1 ใบ') && lastReply().includes('สมหญิง'), lastReply());
env.db.getSheetByName('Admin_Users').data.find(x => x[0] === 'rec')[3] = 'Disabled';
before = pushes(U('b')).length;
s.aceApplySubmit(full({ phone: '0899999999', name: 'อีกคน', from: 'nowhere' }));
check('ALERT', 'An account that lost its role gets no more applicants', pushes(U('b')).length === before);
env.db.getSheetByName('Admin_Users').data.find(x => x[0] === 'rec')[3] = 'Recruiter';

/* ---- Channels ---- */
check('CHANNEL', 'The link decides the channel, unknown ones are dropped', one.channel === 'tiktok' && s.aceOpsCandidates_()[1].channel === '');
s.aceApplySubmit(full({ phone: '0877777777', name: 'คนที่สาม', from: 'friend', referredBy: 'Mint' }));
const third = s.aceOpsCandidates_()[2];
check('CHANNEL', 'A friend link keeps who referred', third.channel === 'friend' && third.source === 'REFERRAL' && third.referredBy === 'Mint', J(third));
check('CHANNEL', 'Share link per channel, only known ones', s.aceShareTarget_('apply:tiktok').url.endsWith('?apply=1&from=tiktok') && !s.aceShareTarget_('apply:evil') && !s.aceShareTarget_('apply:constructor'));
check('CHANNEL', 'The form page gets only a known channel', s.doGet({ parameter: { apply: '1', from: '"><script>' } }).getContent().indexOf('"><script>') < 0 && s.doGet({ parameter: { apply: '1', from: 'tiktok' } }).getContent().includes('"from":"tiktok"'));

/* ---- Audition times ---- */
let now = '2026-12-28T10:00';
s.aceApplyNow_ = () => now;
const id = one.candidateId, S = ['2026-12-29T14:00', '2026-12-30T10:30'];
const offer = (user, cid, o) => s.aceApplyOfferSlots(user, cid, Object.assign({ slots: S, place: 'ACE ชั้น 3', seats: 1 }, o));
check('SLOT', 'Employees cannot offer times', !offer(mint, id).ok);
check('SLOT', 'Bad, past, empty and too many times are refused', [[], ['x'], ['2026-12-27T10:00'], ['2026-13-40T10:00'], [1, 2, 3, 4, 5, 6, 7].map(d => '2027-01-0' + d + 'T10:00')].every(x => offer(hr, id, { slots: x }).error.code === 'BAD_INPUT'));
check('SLOT', 'Applicant who is not in the chat is refused', offer(hr, third.candidateId).error.code === 'NOT_LINKED');
pushFail = true;
r = offer(hr, id);
check('SLOT', 'Failed push puts the candidate back', !r.ok && cand(id).stage === 'APPLIED' && !cand(id).audition.offerId, J([r, cand(id)]));
pushFail = false;
before = pushes(U(1)).length;
r = offer(rec, id);
const msg = pushes(U(1)).pop();
check('SLOT', 'Offer goes out as one message with buttons', r.ok && r.data.reminders && pushes(U(1)).length === before + 1 && msg.type === 'flex' && msg.contents.footer.contents.length === 3 && msg.contents.footer.contents.every(b => b.action.label.length <= 20), J([r, msg]));
check('SLOT', 'Stage moves to audition and waits', cand(id).stage === 'AUDITION' && !cand(id).auditionAt);
offer(hr, id);
check('SLOT', 'Reminder trigger is installed once', triggers.length === 1);
const oid = () => cand(id).audition.offerId, oldId = J(msg).match(/aud=([A-Z0-9]+)&/)[1];
tap(U(1), 'aud=' + oldId + '&i=0');
check('SLOT', 'An older offer no longer works', !cand(id).auditionAt && lastReply().includes('ใช้ไม่ได้แล้ว'));
tap(U(2), 'aud=' + oid() + '&i=0');
check('SLOT', 'Another LINE user cannot answer for the applicant', !cand(id).auditionAt);
say(U(1), 'สถานะใบสมัคร');
check('SLOT', 'Asking for the status shows the times again', lastReply().includes('รอคุณเลือกวันและเวลา') && lastReply().includes('แตะเพื่อเลือก'));
before = pushes(U('a')).length;
tap(U(1), 'aud=' + oid() + '&i=0');
check('SLOT', 'Tapping books it and tells HR', cand(id).auditionAt === S[0] && lastReply().includes('ACE ชั้น 3') && pushes(U('a')).length === before + 1, lastReply());
tap(U(1), 'aud=' + oid() + '&i=0');
check('SLOT', 'Tapping again changes nothing', pushes(U('a')).length === before + 1);
tap(U(1), 'aud=' + oid() + '&i=1');
check('SLOT', 'The applicant can move to another time', cand(id).auditionAt === S[1] && lastReply().includes('เปลี่ยนนัดแล้ว'));
const two = s.aceOpsCandidates_()[1];
say(U(2), 'ACE-' + two.applyCode);
check('SLOT', 'A full time cannot be offered', offer(hr, two.candidateId).error.code === 'SLOT_FULL');
offer(hr, two.candidateId, { slots: [S[0]] });
tap(U(1), 'aud=' + oid() + '&i=0');
tap(U(2), 'aud=' + cand(two.candidateId).audition.offerId + '&i=0');
check('SLOT', 'The last seat goes to the first tap', cand(id).auditionAt === S[0] && !cand(two.candidateId).auditionAt && lastReply().includes('จองเต็ม'), lastReply());
tap(U(2), 'aud=' + cand(two.candidateId).audition.offerId + '&i=x');
check('SLOT', 'None of these: asks for a time and flags the applicant', !!cand(two.candidateId).audition.declinedAt && lastReply().includes('พิมพ์วันและเวลาที่สะดวก') && s.getHrHome(hr).recruit.renew === 1);

/* Reminder */
before = pushes(U(1)).length;
now = '2026-12-28T19:00';
check('REMIND', 'Not yet: more than 18 hours ahead', s.aceApplyRemind_() === 0);
now = '2026-12-28T21:00';
check('REMIND', 'Never at night', s.aceApplyRemind_() === 0);
now = '2026-12-29T08:00';
check('REMIND', 'Sent once before the audition', s.aceApplyRemind_() === 1 && s.aceApplyRemind_() === 0 && pushes(U(1)).length === before + 1 && pushes(U(1)).pop().text.includes('เตือนนัด'));
s.aceApplyReminderTrigger({});
check('REMIND', 'The public handler does nothing without a real trigger', pushes(U(1)).length === before + 1);

/* ---- Hire into the roster ---- */
const hire = { stgeName: 'Fon', fullName: 'สมหญิง ใจดี', team: 'T-ACE', role: 'VJ', workStart: '2026-12-29', contractType: 'ทดลองงาน', probationEnd: '2027-01-10' };
check('HIRE', 'Refused before the decision', s.aceOpsHireToRoster(hr, id, hire).error.code === 'INVALID_TRANSITION');
s.aceOpsDecideCandidate(hr, id, 'OFFER', 'ดี', cand(id).version); r = s.aceOpsDecideCandidate(hr, id, 'HIRED', 'รับ', cand(id).version);
check('HIRE', 'Shown on the day page until added', s.getHrHome(hr).recruit.toRoster.length === 1 && !!s.aceOpsGetCandidate(hr, id).data.hire && !s.aceOpsGetCandidate(rec, id).data.hire, J(r));
check('HIRE', 'Recruitment-only and employees cannot add', !s.aceOpsHireToRoster(rec, id, hire).ok && !s.aceOpsHireToRoster(mint, id, hire).ok);
const mintBefore = J(s.readActiveRoster_(env.db).find(p => p.stgeName === 'Mint'));
r = s.aceOpsHireToRoster(hr, id, Object.assign({}, hire, { stgeName: 'Mint' }));
check('HIRE', 'An existing employee is never overwritten', !r.ok && !cand(id).employeeId && J(s.readActiveRoster_(env.db).find(p => p.stgeName === 'Mint')) === mintBefore, J(r));
r = s.aceOpsHireToRoster(hr, id, hire);
const fon = s.readActiveRoster_(env.db).find(p => p.stgeName === 'Fon');
check('HIRE', 'Added with id, code and employee file', r.ok && fon && fon.employeeId === r.data.employeeId && /^\d{5}$/.test(r.data.password) && cand(id).employeeId === fon.employeeId && !r.data.notes.length && s.readEmployeeProfiles_(env.db)[fon.employeeId.toUpperCase()].phone.includes('812345678'), J(r));
check('HIRE', 'Second time is refused', s.aceOpsHireToRoster(hr, id, hire).error.code === 'ALREADY_DONE');

/* ---- Documents ---- */
const E = fon.employeeId, png = Buffer.from([137, 80, 78, 71, 1, 2, 3]).toString('base64');
let p = s.getEmployeePaperwork(hr, E);
check('CHECK', 'Hiring starts the onboarding list', p.success && p.checks.length === 1 && p.checks[0].kind === 'ON' && p.checks[0].items.length === 6, J(p));
check('DOC', 'Closed to recruitment-only and employees', [rec, mint, null].every(u => !s.getEmployeePaperwork(u, E).success && !s.saveEmployeeDocument(u, E, { type: 'CONTRACT', expiresOn: '2027-01-05' }).success && !s.updateEmployeeChecklist(u, E, { action: 'START', kind: 'OFF' }).success));
const doc = x => s.saveEmployeeDocument(hr, E, Object.assign({ type: 'ID_CARD', title: '', expiresOn: '', data: '' }, x), '');
check('DOC', 'Bad input refused', !doc({}).success && !doc({ type: 'constructor', data: png }).success && !doc({ data: '***' }).success && !doc({ data: Buffer.from('<html>').toString('base64') }).success && !doc({ expiresOn: '2027-02-31' }).success && !doc({ data: 'A'.repeat(7100000) }).success && !Object.keys(drive).filter(k => /^D/.test(k) && drive[k].getBlob().getName && String(drive[k].getBlob().getName()).startsWith(E)).length);
p = doc({ data: png });
check('DOC', 'Picture saved, Drive id stays on the server', p.success && p.docs.length === 1 && p.docs[0].mime === 'image/png' && !/driveId|"D\d/.test(J(p)), J(p));
const D = p.docs[0].docId;
r = s.openEmployeeDocument(hr, E, D, '');
check('DOC', 'Opens the same bytes and is logged', r.success && r.data === png && J(env.db.getSheetByName('System_Logs').data).includes('HR_DOCUMENT_OPENED'), J(r));
check('DOC', 'Another employee id does not open it', !s.openEmployeeDocument(hr, 'EMP0001', D, '').success && !s.openEmployeeDocument(rec, E, D, '').success);
const day = n => s.addDaysToKey_(s.todayKey_(), n);
doc({ type: 'CONTRACT', expiresOn: day(-2) });
let due = s.getHrHome(hr).due.filter(x => x.employeeId === E);
check('DUE', 'Overdue contract and probation are on the day page', due.some(x => x.what.includes('สัญญา') && x.overdue) && (day(30) < '2027-01-10' || day(-14) > '2027-01-10' || due.some(x => x.what.includes('ทดลองงาน'))), J(due));
doc({ type: 'CONTRACT', expiresOn: day(200) });
check('DUE', 'A renewed contract stops the warning', !s.getHrHome(hr).due.some(x => x.employeeId === E && x.what.includes('สัญญา')));
p = s.removeEmployeeDocument(hr, E, D, '');
check('DOC', 'Removed: file in the trash, row kept', p.success && !p.docs.some(x => x.docId === D) && Object.values(drive).some(x => x.trashed) && J(env.db.getSheetByName('ACE_HR_DOCS').data).includes('REMOVED'), J(p));

/* ---- Checklists ---- */
const cl = x => s.updateEmployeeChecklist(hr, E, x, '');
let c = p.checks[0];
check('CHECK', 'A second open list of the same kind is refused', !cl({ action: 'START', kind: 'ON' }).success && !cl({ action: 'START', kind: 'toString' }).success);
p = cl({ action: 'ADD', checkId: c.checkId, text: '=cmd|x' });
check('CHECK', 'Own item is added as text', p.success && p.checks[0].items.length === 7 && p.checks[0].items[6].text === '=cmd|x', J(p));
check('CHECK', 'Not reachable through another employee', !s.updateEmployeeChecklist(hr, 'EMP0001', { action: 'TICK', checkId: c.checkId, itemId: 'i1', done: true }, '').success);
cl({ action: 'REMOVE', checkId: c.checkId, itemId: 'i7' }); cl({ action: 'REMOVE', checkId: c.checkId, itemId: 'i6' }); cl({ action: 'TEMPLATE', checkId: c.checkId });
s.updateEmployeeChecklist(hr, 'EMP0001', { action: 'START', kind: 'ON' }, '');
check('CHECK', 'The saved set is used for the next person', s.getEmployeePaperwork(hr, 'EMP0001').checks[0].items.length === 5);
check('CHECK', 'Open lists are on the day page', s.getHrHome(hr).checks.length === 2);
[1, 2, 3, 4, 5].forEach(i => { p = cl({ action: 'TICK', checkId: c.checkId, itemId: 'i' + i, done: true }); });
check('CHECK', 'Everything ticked closes the list', p.checks[0].status === 'DONE' && !!p.checks[0].doneAt && s.getHrHome(hr).checks.length === 1, J(p.checks));
s.renameEmployeeProfileId_(env.db, E, 'EMP9999');
check('CHECK', 'Documents and lists follow a changed employee id', s.aceHrDocs_().every(x => x.employeeId === 'EMP9999') && s.aceHrChecks_().some(x => x.employeeId === 'EMP9999'));

/* ---- Day page rights ---- */
const home = s.getHrHome(rec);
check('HOME', 'Recruitment-only sees just recruitment', home.success && home.recruit && !home.counts && !home.due && !home.checks && home.recruit.decide === 0 && !home.recruit.toRoster.length, J(home));
check('HOME', 'Employees and strangers are refused', !s.getHrHome(mint).success && !s.getHrHome(null).success && !s.getHrHome({ userType: 'Admin', username: 'hana', role: 'HR' }).success);
check('HOME', 'Admin sees it all', s.getHrHome(sa).success && !!s.getHrHome(sa).counts);

/* ---- Clearing an applicant's data ---- */
s.aceOpsDecideCandidate(hr, two.candidateId, 'REJECTED', 'x', cand(two.candidateId).version);
s.aceHubUpdateById_('ACE_RC_CANDIDATES', 'CandidateID', two.candidateId, { DecisionAt: '2020-01-01 10:00:00' });
s.aceOpsPurgeCandidates(sa);
check('PURGE', 'Audition answers go with the rest', !cand(two.candidateId).audition.offerId && !!cand(two.candidateId).purgedAt);

console.log(out.join('\n')); console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
