/* Integration tests: public application form → LINE OA chat → recruiters, on the real .gs files with the in-memory mock
   and a fake LINE API. Run: node tests/ace-apply.integration.js */
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const fs = require('fs'); const path = require('path');
const REPO = process.argv[2] || path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }
const J = v => JSON.stringify(v);

const env = makeEnv({ repo: REPO });
const s = env.ctx;
seed(env);
env.db.getSheetByName('Admin_Users').data.push(['staff', 'x', 'Staff One', 'Admin', '', ''], ['boss', 'x', 'Boss Two', 'Super Admin', '', '']);
const sa = adminSession(env, 'admin', 'Super Admin'), staff = adminSession(env, 'staff', 'Admin'), mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');
const drive = {};
let content = { code: 200, type: 'image/jpeg', bytes: Array.from(Buffer.from('JPEGDATA')) }, transcode = [];
const mkFile = (blob, id) => ({ getId: () => id, getUrl: () => 'https://drive/' + id, getBlob: () => blob, setTrashed(v) { this.trashed = v; }, name: blob.name });
const folder = { getId: () => 'F1', isTrashed: () => false, createFile: b => { const id = 'D' + (Object.keys(drive).length + 1); return (drive[id] = mkFile(b, id)); } };
let foldersMade = 0;
s.DriveApp = { getFolderById: id => { if (id !== 'F1') throw new Error('x'); return folder; }, createFolder: () => { foldersMade++; return folder; }, getFileById: id => drive[id] };
const calls = [];
let pushFail = false;
s.UrlFetchApp = { fetch(url, opts) {
  if (url.indexOf('https://api-data.line.me/') === 0) {
    if (/transcoding$/.test(url)) return { getResponseCode: () => 200, getContentText: () => J({ status: transcode.shift() || 'succeeded' }) };
    const c = content, blob = { getContentType: () => c.type, getBytes: () => c.bytes, setName(n) { blob.name = n; return blob; } };
    return { getResponseCode: () => c.code, getBlob: () => blob };
  }
  const p = url.replace('https://api.line.me/v2/bot', ''), body = opts.payload ? JSON.parse(opts.payload) : null;
  calls.push({ p, body });
  const reply = (code, d) => ({ getResponseCode: () => code, getContentText: () => J(d || {}) });
  if (p.indexOf('/profile/') === 0) return reply(200, { displayName: 'ไลน์' + p.slice(-1) });
  if (p === '/message/push' && pushFail) return reply(429, { message: 'You have reached your monthly limit.' });
  return reply(200, {});
} };
const U = n => 'U' + String(n).repeat(32);
const hook = ev => s.doPost({ parameter: { line: env.props.LINE_WEBHOOK_KEY }, postData: { contents: J({ events: [ev] }) } });
const say = (u, text) => hook({ type: 'message', replyToken: 'r', source: { type: 'user', userId: u }, message: { type: 'text', text } });
const lastReply = () => { const c = calls.filter(x => x.p === '/message/reply').pop(); return c ? c.body.messages[0].text : ''; };
const pushes = u => calls.filter(x => (x.p === '/message/push' && x.body.to === u) || (x.p === '/message/multicast' && x.body.to.includes(u)));
let k = 0;
const form = o => Object.assign({ idem: 'test' + String(++k).padStart(16, '0'), position: 'VJ', name: 'สมหญิง ใจดี', stageName: 'หญิง', phone: '081-234-5678', tiktok: '@som.ying', age: 22, expYears: '1 ปี', expPlace: 'สังกัดตัวอย่าง', link: 'https://example.com/a', available: 'เย็น', answers: [['เริ่มงานได้เมื่อไร', 'ทันที'], ['คำถามปลอม', 'x']], consent: true, website: '' }, o);
const cands = () => s.aceOpsCandidates_();
let r;

/* Closed by default, old page untouched */
const page = q => s.doGet({ parameter: q }).getContent();
s.HtmlService.createTemplateFromFile = () => ({ evaluate: () => { const o = { getContent: () => 'PORTAL', setTitle: () => o, setFaviconUrl: () => o, addMetaTag: () => o }; return o; } });
check('OPEN', 'No ?apply → the portal', page({}) === 'PORTAL' && s.doGet().getContent() === 'PORTAL');
check('OPEN', 'Flag off → form says closed, submit refused', page({ apply: '1' }).includes('"open":false') && !s.aceApplySubmit(form()).ok);
s.aceSetupOps(); s.aceSetupLine();
env.props.LINE_CHANNEL_ACCESS_TOKEN = 'tok_' + 'x'.repeat(60);
s.aceLineSaveSettings_({ basicId: '@ace1234' });
check('OPEN', 'Module on, form still closed until opened', !s.aceApplySubmit(form()).ok && cands().length === 0);
r = s.aceOpsSaveSettings(staff, { applyForm: { open: true, positions: ['VJ'] } });
check('OPEN', 'Admin cannot open the form', !r.ok);
r = s.aceOpsSaveSettings(sa, { applyForm: { open: true, positions: [] } });
check('OPEN', 'At least one position', !r.ok);
r = s.aceOpsSaveSettings(sa, { applyForm: { open: true, positions: ['VJ', 'MC'], intro: '</script><b>x $& //', nextSteps: 'รอทีมงานติดต่อ', questions: ['เริ่มงานได้เมื่อไร', '', 'เริ่มงานได้เมื่อไร'] }, staff: { staff: ['recruit'] } });
check('OPEN', 'Super Admin opens the form', r.ok && r.data.settings.applyForm.open);
const html = page({ apply: '1' });
check('OPEN', 'Page has the positions, setting text cannot leave the script', html.includes('"open":true') && !html.includes('</script><b>') && html.split('</script>').length === 2);
new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]);
check('OPEN', 'No raw // inside the page script', !/\/\//.test(html.match(/<script>([\s\S]*)<\/script>/)[1]));
check('OPEN', 'Embedded page matches AceApplyUI.html (run tools/embed-apply-ui.js)', s.aceApplyEmbeddedUi_() === fs.readFileSync(path.join(REPO, 'AceApplyUI.html'), 'utf8').split('\n').map(l => l.trim()).filter(Boolean).join('\n') + '\n');

/* Validation */
[['name', ''], ['phone', '123'], ['position', 'OTHER'], ['tiktok', 'a b<'], ['age', 17], ['age', 'x'], ['stageName', ''], ['expYears', ''], ['link', 'javascript:alert(1)'], ['consent', false], ['website', 'spam'], ['idem', 'x']].forEach(([f, v]) => check('VALID', 'Refused: ' + f, !s.aceApplySubmit(form({ [f]: v })).ok));
check('VALID', 'Nothing saved by refused forms', cands().length === 0 && !s.aceApplySubmit(null).ok);

/* Submit */
s.aceLineAppend_('ACE_LINE_LINKS', [['admin', 'a'], ['staff', 'b'], ['boss', 'c']].map(([u, c]) => ({ LinkID: 'L' + u, RecipientType: 'ADMIN', RecipientKey: u, Name: u, LineUserId: U(c), Status: 'ACTIVE' })));
const f1 = form({ expPlace: '=HYPERLINK("x")' + 'ก'.repeat(400) });
r = s.aceApplySubmit(f1);
const code = r.code;
check('SUBMIT', 'Saved with a code', r.ok && /^ACE-[A-HJ-NP-Z2-9]{8}$/.test(code), J(r));
const chat = decodeURIComponent(r.chatUrl);
check('SUBMIT', 'Chat link has the OA and the message with the code', r.chatUrl.indexOf('https://line.me/R/oaMessage/%40ace1234/?') === 0 && chat.includes(code) && chat.includes('สมหญิง'));
check('SUBMIT', 'Phone number is not in the LINE link', !chat.includes('081') && !J(r).includes('0812345678'));
check('SUBMIT', 'Filled answers travel to the chat, long ones shortened', ['อายุ: 22 ปี', 'ประสบการณ์เป็น VJ: 1 ปี', 'TikTok: @som.ying', 'เริ่มงานได้เมื่อไร: ทันที'].every(t => chat.includes(t)) && !chat.includes('คำถามปลอม') && chat.length < 600);
check('SUBMIT', 'Candidate row', cands().length === 1 && cands()[0].stage === 'APPLIED' && cands()[0].phone === '0812345678' && cands()[0].source === 'ONLINE' && cands()[0].contact === 'TikTok @som.ying', J(cands()[0]));
check('SUBMIT', 'Same submit twice → same application', s.aceApplySubmit(f1).code === code && cands().length === 1);
check('SUBMIT', 'Recruiting admins told once in LINE, with every answer', [U('a'), U('b'), U('c')].every(u => pushes(u).length === 1) && ['0812345678', 'อายุ: 22 ปี', 'ก'.repeat(400)].every(t => J(pushes(U('a'))).includes(t)));
check('SUBMIT', 'The log of the alert has no personal data', !J(s.aceLineReadLog_()).includes('0812345678') && !J(s.aceLineReadLog_()).includes('สมหญิง'));
s.aceLineSaveSettings_({ events: { ADMIN_RECRUIT: false } });
s.aceApplySubmit(form({ name: 'คนที่ สอง' }));
check('SUBMIT', 'Alert can be switched off', pushes(U('a')).length === 1);
s.aceOpsSetFlag(sa, ['admin']); s.aceLineSaveSettings_({ events: { ADMIN_RECRUIT: true } });
s.aceApplySubmit(form({ name: 'คนที่ สาม' }));
check('SUBMIT', 'Pilot: only pilot admins are told', pushes(U('a')).length === 2 && pushes(U('b')).length === 1);
s.aceOpsSetFlag(sa, true);
check('SUBMIT', 'Same phone is marked for recruiters', s.aceOpsListCandidates(sa).data.candidates.every(c => c.samePhone));

/* Chat */
say(U(1), chat.slice(chat.indexOf('?') + 1));
check('CHAT', 'Asks for the VJ pictures and videos', lastReply().includes('ตอนเต้น') && lastReply().includes('มั่นใจที่สุด'));
check('CHAT', 'Message pairs LINE and answers', cands()[0].lineUserId === U(1) && cands()[0].lineName === 'ไลน์1' && lastReply().includes('ได้รับใบสมัครของคุณแล้ว') && lastReply().includes('รอทีมงานติดต่อ'), lastReply());
say(U(2), code);
check('CHAT', 'Another LINE cannot take the code', cands()[0].lineUserId === U(1) && lastReply().includes('ไม่พบใบสมัคร') && !lastReply().includes('สมหญิง'));
say(U(1), code.toLowerCase());
check('CHAT', 'Own code again → status', lastReply().includes('ใบสมัครของคุณ'));
say(U(1), 'พรุ่งนี้ว่างค่ะ');
check('CHAT', 'Free text acknowledged, no employee how-to', lastReply().includes('ได้รับข้อความแล้ว') && !lastReply().includes('ขอรหัสเชื่อม'));
say(U(1), 'สถานะใบสมัคร');
check('CHAT', 'Status answer', lastReply().includes('สถานะ: ได้รับใบสมัครแล้ว'));
const send = (u, type, id) => hook({ type: 'message', replyToken: 'r', source: { type: 'user', userId: u }, message: { type, id } });
send(U(1), 'sticker', '1');
check('CHAT', 'Sticker answered', lastReply().includes('รูป หรือวิดีโอ'));
send(U(1), 'image', '1001');
let fl = cands()[0].files;
check('FILES', 'Picture saved in the private folder and confirmed', fl.length === 1 && fl[0].status === 'SAVED' && drive[fl[0].driveId].name.endsWith('.jpg') && lastReply().includes('รูปภาพ 1'), J(fl));
check('FOLLOW', 'Bot says the video is still missing, recruiter sees it', lastReply().includes('ยังขาด') && lastReply().includes('ตอนเต้น') && !lastReply().includes('มั่นใจที่สุด'));
{ const v = s.aceOpsListCandidates(sa).data.candidates, one = v.find(x => x.candidate.candidateId === cands()[0].candidateId);
  check('FOLLOW', 'Follow-up marks: files missing / not in the chat', one.follow === 'FILES' && J(one.missing) === J(['วิดีโอ']) && v.filter(x => x.follow === 'NOCHAT').length === 2); }
send(U(1), 'image', '1001');
check('FILES', 'Same message twice is one file', cands()[0].files.length === 1);
content = { code: 200, type: 'video/mp4', bytes: Array.from(Buffer.alloc(7 * 1024 * 1024, 5)) }; transcode = ['processing', 'processing', 'succeeded'];
send(U(1), 'video', '1002');
check('FILES', 'Video waits for LINE to finish, then saved', cands()[0].files[1].status === 'SAVED' && transcode.length === 0 && lastReply().includes('วิดีโอ 1') && foldersMade === 1);
check('FOLLOW', 'Complete → no more asking', !lastReply().includes('ยังขาด') && s.aceOpsGetCandidate(sa, cands()[0].candidateId).data.follow === '');
{ const base = { applyCode: 'X', stage: 'APPLIED', position: 'VJ', files: [] }, miss = o => J(s.aceApplyMissing_(Object.assign({}, base, o)));
  check('FOLLOW', 'Failed files do not count, files by real type do', miss({ files: [{ kind: 'video', status: 'FAILED' }, { kind: 'file', type: 'image/png', status: 'SAVED' }] }) === J(['video']) && miss({ files: [{ kind: 'file', as: 'video', status: 'WAIT' }] }) === J(['image']));
  check('FOLLOW', 'MC needs a video, other positions nothing, nobody after screening', miss({ position: 'MC' }) === J(['video']) && miss({ position: 'OTHER' }) === '[]' && miss({ stage: 'AUDITION' }) === '[]' && miss({ applyCode: '' }) === '[]');
  const day = n => s.Utilities.formatDate(new Date(Date.now() + n * 864e5), 'Asia/Bangkok', 'yyyy-MM-dd'), idle = o => s.aceOpsIdleDays_(Object.assign({}, base, { createdAt: day(-40) + ' 10:00:00' }, o));
  check('FOLLOW', 'Idle days: last activity counts, decided and upcoming auditions do not', idle({}) === 40 && idle({ files: [{ at: day(-5) + ' 09:00:00' }] }) === 5 && idle({ stage: 'REJECTED' }) === 0 && idle({ auditionAt: day(3) + 'T10:00' }) === 0, String(idle({})));
  check('FOLLOW', 'Days before the reminder: default 30, bounds, Super Admin only', s.aceOpsListCandidates(sa).data.staleDays === 30 && !s.aceOpsSaveSettings(sa, { staleDays: 3 }).ok && !s.aceOpsSaveSettings(staff, { staleDays: 14 }).ok && s.aceOpsSaveSettings(sa, { staleDays: 14 }).data.settings.staleDays === 14); }
content = { code: 200, type: 'text/html', bytes: [1] };
send(U(1), 'file', '1003');
check('FILES', 'Other file types are not stored', cands()[0].files[2].status === 'FAILED' && Object.keys(drive).length === 2);
content = { code: 404 };
send(U(1), 'video', '1004');
check('FILES', 'Failed download is marked', cands()[0].files[3].status === 'FAILED');
{ const id0 = cands()[0].candidateId;
  check('FILES', 'Retry still failing says so', !s.aceApplyRetryFile(sa, id0, '1004').ok);
  content = { code: 200, type: 'video/mp4', bytes: [1, 2] };
  check('FILES', 'Retry works', s.aceApplyRetryFile(staff, id0, '1004').data.files[3].status === 'SAVED');
  const a = s.aceApplyFilePart(staff, id0, '1002', 0), b = s.aceApplyFilePart(staff, id0, '1002', 1);
  check('FILES', 'Recruiter reads the video in parts', a.ok && a.data.parts === 2 && Buffer.concat([a, b].map(x => Buffer.from(x.data.data, 'base64'))).length === 7 * 1024 * 1024);
  check('FILES', 'Employee cannot open files, bad ids refused', !s.aceApplyFilePart(mint, id0, '1002', 0).ok && !s.aceApplyFilePart(staff, id0, '9', 0).ok && !s.aceApplyFilePart(staff, cands()[1].candidateId, '1002', 0).ok);
  const g = J(s.aceOpsGetCandidate(sa, id0)) + J(s.aceOpsListCandidates(sa));
  check('FILES', 'Drive ids stay on the server', !g.includes('driveId') && g.includes('ประสบการณ์เป็น VJ')); }
for (let i = 0; i < 12; i++) send(U(1), 'image', String(2000 + i));
check('FILES', 'At most 12 files', cands()[0].files.length === 12 && lastReply().includes('ครบ 12'));
send(U(3), 'image', '3001');
check('FILES', 'A stranger cannot store files', Object.keys(drive).length === 11, String(Object.keys(drive).length));
hook({ type: 'follow', replyToken: 'r', source: { type: 'user', userId: U(1) } });
check('CHAT', 'Follow by an applicant → application card', lastReply().includes('ใบสมัครของคุณ'));
hook({ type: 'follow', replyToken: 'r', source: { type: 'user', userId: U(3) } });
check('CHAT', 'Follow by a stranger → how-to plus the application hint', lastReply().includes('ขอรหัสเชื่อม LINE') && lastReply().includes('สมัครงาน'));
say(U(3), 'สมัครงาน');
check('CHAT', '"สมัครงาน" gives the form link', lastReply().includes('?apply=1'));
for (let i = 0; i < 6; i++) say(U(4), 'ACE-ABCDEFG' + (i + 2));
say(U(4), cands()[1].applyCode ? 'ACE-' + cands()[1].applyCode : '');
check('CHAT', 'Code guessing is blocked', lastReply().includes('หลายครั้ง') && !cands()[1].lineUserId);
say(U('a'), 'ACE-' + cands()[2].applyCode);
check('CHAT', 'A linked admin can test with their own LINE', cands()[2].lineUserId === U('a') && s.aceLineActiveLinks_().filter(l => l.key === 'admin').length === 1);
send(U('a'), 'image', '4001');
check('FILES', 'A linked admin testing with their own LINE can send pictures', cands()[2].files.length === 1);
say(U('a'), 'เมนู');
check('CHAT', 'Their admin commands still work', lastReply().includes('รออนุมัติ'));

/* Recruiters */
const id = cands()[0].candidateId;
r = s.aceOpsGetCandidate(staff, id);
check('STAFF', 'Recruiter reads the chat, LINE id never leaves the server', r.ok && r.data.chat.some(m => m.text === 'พรุ่งนี้ว่างค่ะ') && r.data.candidate.lineLinked && !J(r).includes(U(1)) && !J(s.aceOpsListCandidates(staff)).includes(U(1)));
check('STAFF', 'Employee cannot message', !s.aceApplyMessage(mint, id, 'x').ok);
r = s.aceApplyMessage(staff, id, 'นัดออดิชันพรุ่งนี้');
check('STAFF', 'Recruiter sends a message', r.ok && pushes(U(1)).pop().body.messages[0].text === 'นัดออดิชันพรุ่งนี้' && r.data.chat.pop().by === 'staff', J(r));
check('STAFF', 'Not in the chat yet → refused', s.aceApplyMessage(staff, cands()[1].candidateId, 'x').error.code === 'NOT_LINKED');
pushFail = true;
check('STAFF', 'Quota used up → clear error', s.aceApplyMessage(staff, id, 'x').error.message.includes('โควตา'));
pushFail = false;
s.aceOpsDecideCandidate(sa, id, 'REJECTED', 'เหตุผลภายใน', 1);
say(U(1), 'สถานะ');
check('STAFF', 'Decision and reason are not revealed by the bot', lastReply().includes('ทีมงานจะแจ้งผล') && !lastReply().includes('เหตุผลภายใน'));

/* Purge */
s.aceHubUpdateById_('ACE_RC_CANDIDATES', 'CandidateID', id, { DecisionAt: '2020-01-01 10:00:00' });
s.aceOpsPurgeCandidates(sa);
const logs = J(s.aceLineReadLog_().filter(l => l.key === id));
check('PURGE', 'LINE id, code and chat copy cleared', !cands()[0].lineUserId && !cands()[0].applyCode && !logs.includes('พรุ่งนี้ว่างค่ะ') && !logs.includes(U(1)) && !logs.includes('สมหญิง'));
check('PURGE', 'Answers cleared and files moved to the trash', !cands()[0].files.length && !cands()[0].details.age && fl.concat([{ driveId: 'D2' }]).every(f => drive[f.driveId].trashed));

/* Limits */
let okCount = 0; for (let i = 0; i < 40; i++) if (s.aceApplySubmit(form()).ok) okCount++;
check('LIMIT', 'Flood is stopped', okCount < 31, String(okCount));
check('LIMIT', 'Admin alerts capped per day', pushes(U('a')).length <= 21, String(pushes(U('a')).length));

console.log(out.join('\n')); console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
