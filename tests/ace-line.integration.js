/* Integration tests: real Code.gs + AceHub.gs + AceWork.gs + AceLine.gs on the in-memory Sheets mock,
   with a fake LINE Messaging API. Run: node tests/ace-line.integration.js */
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(id, name, cond, detail) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }
const err = r => (r && r.ok ? 'ok' : (r && r.error ? r.error.code + ' ' + r.error.message : 'no result'));

const env = makeEnv({ repo: REPO });
const s = env.ctx;
seed(env);
env.db.getSheetByName('Admin_Users').data.push(['staff', 'x', 'Staff One', 'Admin', '', '']);
const sa = adminSession(env, 'admin', 'Super Admin');
const ad = adminSession(env, 'staff', 'Admin');
const mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');
const mintStar = employeeSession(env, 'Mint', 'T-STAR', 'EMP0004');
const bow = employeeSession(env, 'Bow', 'T-ACE', 'EMP0002');

/* Fake LINE API */
const TOKEN = 'tok_' + 'x'.repeat(60);
const calls = [];
let pushFail = false;
s.UrlFetchApp = {
  fetch(url, opts) {
    if (url.indexOf('https://raw.githubusercontent.com/') === 0) {
      calls.push({ path: 'IMG ' + url, method: 'get' });
      const blob = { getBytes: () => [1, 2, 3], getContentType: () => 'image/png', setContentType() { return blob; } };
      return { getResponseCode: () => 200, getBlob: () => blob };
    }
    const path = url.replace('https://api.line.me/v2/bot', '').replace('https://api-data.line.me/v2/bot', 'DATA');
    const body = typeof opts.payload === 'string' ? JSON.parse(opts.payload) : (opts.payload ? { blob: true } : null);
    calls.push({ path, method: opts.method, body, auth: opts.headers && opts.headers.Authorization });
    const reply = (code, data) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(data || {}) });
    if (opts.headers.Authorization !== 'Bearer ' + TOKEN) return reply(401, { message: 'Authentication failed' });
    if (path === '/info') return reply(200, { userId: 'Ubot', basicId: '@ace1234', displayName: 'ACE WORK', chatMode: 'bot' });
    if (path.indexOf('/profile/') === 0) return reply(200, { displayName: 'LINE ' + path.slice(-4) });
    if (path === '/message/quota') return reply(200, { type: 'limited', value: 300 });
    if (path === '/message/quota/consumption') return reply(200, { totalUsage: 12 });
    if (path === '/channel/webhook/endpoint') return opts.method === 'put' ? reply(200, {}) : reply(200, { endpoint: 'x', active: true });
    if ((path === '/message/push' || path === '/message/multicast') && pushFail) return reply(429, { message: 'You have reached your monthly limit.' });
    if (path === '/message/push' || path === '/message/multicast' || path === '/message/reply') return reply(200, {});
    if (path === '/richmenu' && opts.method === 'post') return reply(200, { richMenuId: 'rm-' + calls.filter(c => c.path === '/richmenu').length });
    if (/^DATA\/richmenu\/.+\/content$/.test(path) || /^\/user\//.test(path) || /^\/richmenu\//.test(path)) return reply(200, {});
    return reply(404, { message: 'not found' });
  }
};
const U_MINT = 'U' + '1'.repeat(32), U_ADMIN = 'U' + '2'.repeat(32), U_STRANGER = 'U' + '3'.repeat(32), U_BOW = 'U' + '4'.repeat(32);
const lastReply = () => { const c = calls.filter(x => x.path === '/message/reply').pop(); return c ? c.body.messages[0].text : ''; };
const pushesTo = (uid, from) => calls.slice(from || 0).filter(x => (x.path === '/message/push' && x.body.to === uid) || (x.path === '/message/multicast' && x.body.to.indexOf(uid) >= 0));
const hook = (events, key) => s.doPost({ parameter: { line: key === undefined ? env.props.LINE_WEBHOOK_KEY : key }, postData: { contents: JSON.stringify({ destination: 'Ubot', events }) } });
const textEv = (uid, text) => ({ type: 'message', replyToken: 'rt' + Math.random(), source: { type: 'user', userId: uid }, message: { type: 'text', id: '1', text } });
let r;

// Flag off
r = s.aceLineBootstrap(mint);
check('FLAG', 'Flag off → FEATURE_DISABLED', !r.ok && r.error.code === 'FEATURE_DISABLED');
check('FLAG', 'Flag off → no page include', s.aceLineClientInclude_() === '');
check('FLAG', 'Flag off → webhook does nothing', hook([textEv(U_MINT, 'เมนู')], 'nokey').text === 'OK' && calls.length === 0);

// Setup
const before = env.db.sheets.filter(x => !/^ACE_/.test(x.name) && x.name !== 'System_Logs').map(x => x.name + JSON.stringify(x.data)).join('|');
s.aceSetupLine(); s.aceSetupLine();
const after = env.db.sheets.filter(x => !/^ACE_/.test(x.name) && x.name !== 'System_Logs').map(x => x.name + JSON.stringify(x.data)).join('|');
check('SETUP', 'Setup idempotent, existing sheets untouched', before === after && env.db.getSheetByName('ACE_LINE_LINKS') && env.db.getSheetByName('ACE_LINE_LOG'));
check('SETUP', 'Webhook key created (long, random)', /^[0-9a-f]{64}$/.test(env.props.LINE_WEBHOOK_KEY || ''));
check('SETUP', 'Include has the LINE page (embedded)', s.aceHubClientInclude_().indexOf('view-ace-line') >= 0);
check('SETUP', 'Other module flags untouched', JSON.parse(env.props.ACE_HUB_FLAGS).line === true && !JSON.parse(env.props.ACE_HUB_FLAGS).hr);

// Not configured
r = s.aceLineBootstrap(mint);
check('CONF', 'Employee bootstrap works, not configured', r.ok && r.data.configured === false && !r.data.link, err(r));
r = s.aceLineCreateLinkCode(mint);
check('CONF', 'No code before token is set', !r.ok && r.error.code === 'NOT_CONFIGURED');
r = s.aceLineSaveConfig(mint, { token: TOKEN });
check('PERM', 'Employee cannot set token', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceLineSaveConfig(ad, { token: TOKEN });
check('PERM', 'Admin (not Super) cannot set token', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceLineSaveConfig(sa, { token: 'bad token!' });
check('CONF', 'Bad token format refused', !r.ok && r.error.code === 'VALIDATION');
r = s.aceLineSaveConfig(sa, { token: TOKEN });
check('CONF', 'Super Admin saves token', r.ok && r.data.configured === true && env.props.LINE_CHANNEL_ACCESS_TOKEN === TOKEN, err(r));
r = s.aceLineTestConnection(sa);
check('CONF', 'Test connection fills basic ID + bot name', r.ok && r.data.basicId === '@ace1234' && r.data.botName === 'ACE WORK' && r.data.quota.limit === 300, err(r));
r = s.aceLineSetWebhook(sa);
const put = calls.filter(c => c.path === '/channel/webhook/endpoint' && c.method === 'put').pop();
check('CONF', 'Set webhook sends exec URL with key', r.ok && put && put.body.endpoint.indexOf('/exec?line=' + env.props.LINE_WEBHOOK_KEY) > 0, err(r));

// Linking
r = s.aceLineBootstrap(mint);
check('LINK', 'Bootstrap has add-friend + send links', r.ok && r.data.addFriendUrl === 'https://line.me/R/ti/p/%40ace1234' && r.data.configured, err(r));
r = s.aceLineCreateLinkCode(mint);
const code = r.ok ? r.data.code : '';
check('LINK', 'Employee gets 6-digit code + prefilled LINE link', /^\d{6}$/.test(code) && r.data.sendCodeUrl === 'https://line.me/R/oaMessage/%40ace1234/?' + code, err(r));
let n = calls.length;
hook([textEv(U_MINT, code)], 'wrongkey');
check('HOOK', 'Webhook with wrong key ignored', calls.length === n && s.aceLineActiveLinks_().length === 0);
hook([{ type: 'follow', replyToken: 'rtf', source: { type: 'user', userId: U_MINT } }]);
check('HOOK', 'Follow from unlinked user → how-to reply', lastReply().indexOf('ขอรหัสเชื่อม LINE') >= 0);
hook([textEv(U_MINT, code)]);
let links = s.aceLineActiveLinks_();
check('LINK', 'Code links Mint (T-ACE) to her LINE', links.length === 1 && links[0].key === 'EMP0001' && links[0].lineUserId === U_MINT && links[0].lineName === 'LINE 1111', JSON.stringify(links));
check('LINK', 'Success reply sent', lastReply().indexOf('สำเร็จ') >= 0);
hook([textEv(U_STRANGER, code)]);
check('LINK', 'Code works only once', lastReply().indexOf('ไม่ถูกต้องหรือหมดอายุ') >= 0 && s.aceLineActiveLinks_().length === 1);
for (let i = 0; i < 5; i++) hook([textEv(U_STRANGER, String(100000 + i))]);
const realCode = s.aceLineCreateLinkCode(bow).data.code;
hook([textEv(U_STRANGER, realCode)]);
check('LINK', 'Too many wrong codes → blocked even with a real code', lastReply().indexOf('หลายครั้ง') >= 0 && s.aceLineActiveLinks_().length === 1);
hook([textEv(U_BOW, 'เชื่อม ' + realCode)]);
check('LINK', '"เชื่อม 123456" form also works (Bow)', s.aceLineActiveLinks_().some(l => l.key === 'EMP0002' && l.lineUserId === U_BOW));
const adminCode = s.aceLineCreateLinkCode(sa).data.code;
hook([textEv(U_ADMIN, adminCode)]);
check('LINK', 'Admin links own LINE', s.aceLineActiveLinks_().some(l => l.type === 'ADMIN' && l.key === 'admin' && l.lineUserId === U_ADMIN));
r = s.aceLineBootstrap(mint);
check('LINK', 'Mint sees linked status', r.ok && r.data.link && r.data.link.status === 'ACTIVE');
r = s.aceLineBootstrap(mintStar);
check('LINK', 'Mint of T-STAR (same stage name) is not linked', r.ok && !r.data.link);
// Re-link same person with a new LINE replaces the old pairing
const c2 = s.aceLineCreateLinkCode(bow).data.code;
const U_BOW2 = 'U' + '5'.repeat(32);
hook([textEv(U_BOW2, c2)]);
links = s.aceLineActiveLinks_().filter(l => l.key === 'EMP0002');
check('LINK', 'Re-link replaces old LINE (one active per person)', links.length === 1 && links[0].lineUserId === U_BOW2);

// Commands (reply API, no quota)
n = calls.length;
hook([textEv(U_MINT, 'เวลา')]);
check('CMD', 'เวลา → monthly attendance summary', lastReply().indexOf('สรุปการลงเวลา 2026-12 · Mint') >= 0 && lastReply().indexOf('มาทำงาน (สแกน)') >= 0, lastReply().slice(0, 80));
hook([textEv(U_MINT, 'ลา')]);
check('CMD', 'ลา → leave balances', lastReply().indexOf('วันลา ปี 2026') >= 0);
hook([textEv(U_MINT, 'OT')]);
check('CMD', 'OT → OT summary', lastReply().indexOf('OT เดือน 2026-12') >= 0);
hook([textEv(U_ADMIN, 'สรุป')]);
check('CMD', 'Admin สรุป → daily digest', lastReply().indexOf('สรุปการลงเวลาวันที่') >= 0);
hook([textEv(U_ADMIN, 'รออนุมัติ')]);
check('CMD', 'Admin รออนุมัติ with nothing pending', lastReply().indexOf('ไม่มีคำขอที่รออนุมัติ') >= 0, lastReply());
hook([textEv(U_MINT, 'สรุป')]);
check('CMD', 'Employee cannot use admin command (gets ack instead)', lastReply().indexOf('ได้รับข้อความแล้ว') >= 0);
check('CMD', 'Commands use reply only (no push)', calls.slice(n).every(c => c.path === '/message/reply'));
hook([textEv(U_STRANGER, 'สวัสดี')]);
check('CMD', 'Unlinked sender → how-to reply', lastReply().indexOf('วิธีเชื่อมบัญชี') >= 0);

// Notifications
n = calls.length;
r = s.submitLeaveRequest({ type: 'PERSONAL', startDate: '2026-12-28', endDate: '2026-12-28', portion: 'FULL', reason: 'ธุระ' }, mint, '');
if (!r.success) r = s.submitLeaveRequest({ type: 'ANNUAL', startDate: '2026-12-28', endDate: '2026-12-28', portion: 'FULL', reason: 'ธุระ' }, mint, '');
check('NOTIFY', 'Employee submits leave', r.success, r.message);
check('NOTIFY', 'New leave → linked admin gets LINE alert', pushesTo(U_ADMIN, n).length === 1 && pushesTo(U_MINT, n).length === 0);
const leaveId = r.leaveId;
n = calls.length;
r = s.reviewLeaveRequest(leaveId, 'Approved', 'โอเค', sa, '');
const lp = pushesTo(U_MINT, n);
check('NOTIFY', 'Leave approved → Mint gets LINE', r.success && lp.length === 1 && lp[0].body.messages[0].text.indexOf('ได้รับอนุมัติ') >= 0 && lp[0].body.messages[0].text.indexOf('หมายเหตุ: โอเค') >= 0, r.message);
check('NOTIFY', 'Nobody else gets it', pushesTo(U_BOW2, n).length === 0 && pushesTo(U_ADMIN, n).length === 0);
n = calls.length;
s.aceWorkNotify_([{ type: 'EMPLOYEE', key: 'EMP0001' }, { type: 'EMPLOYEE', key: 'EMP0004' }, { type: 'ADMIN', key: 'admin' }], 'PAYSLIP_PUBLISHED', 'สลิปเงินเดือนพร้อมแล้ว', 'งวด 2026-12', 'PAY', '');
check('NOTIFY', 'Notification centre → each linked recipient gets LINE (unlinked T-STAR Mint skipped)', pushesTo(U_MINT, n).length === 1 && pushesTo(U_ADMIN, n).length === 1 && calls.slice(n).filter(c => c.path === '/message/push').length === 2);
// Toggle off
s.aceLineSaveConfig(sa, { events: { LEAVE_DECIDED: false } });
const r2 = s.submitLeaveRequest({ type: 'PERSONAL', startDate: '2026-12-29', endDate: '2026-12-29', portion: 'FULL', reason: 'ธุระ' }, mint, '');
n = calls.length;
s.reviewLeaveRequest(r2.leaveId, 'Rejected', '', sa, '');
check('NOTIFY', 'Event turned off → no LINE', r2.success && pushesTo(U_MINT, n).length === 0);
s.aceLineSaveConfig(sa, { events: { LEAVE_DECIDED: true } });
// Quota exhausted → logged as FAILED, request itself still succeeds
pushFail = true;
const r3 = s.submitLeaveRequest({ type: 'PERSONAL', startDate: '2026-12-30', endDate: '2026-12-30', portion: 'FULL', reason: 'ธุระ' }, mint, '');
r = s.reviewLeaveRequest(r3.leaveId, 'Approved', '', sa, '');
pushFail = false;
const failedRow = s.aceLineReadLog_().filter(x => x.status === 'FAILED').pop();
check('NOTIFY', 'LINE quota error never breaks the approval; logged FAILED', r.success && failedRow && failedRow.error.indexOf('โควตา') >= 0, failedRow && failedRow.error);

// Admin summary / log / send
r = s.aceLineAdminSummary(mint);
check('ADMIN', 'Employee cannot see summary', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceLineAdminSummary(ad);
const mintRow = r.ok ? r.data.people.find(p => p.key === 'EMP0001') : null;
check('ADMIN', 'Admin summary: linked counts', r.ok && r.data.stats.employeesLinked === 2 && r.data.stats.employees === 7 && r.data.stats.adminsLinked === 1, err(r));
check('ADMIN', 'Per-person sent / failed / received counts', mintRow && mintRow.status === 'ACTIVE' && mintRow.sent >= 2 && mintRow.failed === 1 && mintRow.received >= 3, JSON.stringify(mintRow));
check('ADMIN', 'Admin (not Super) does not get webhook URL or flag', r.ok && r.data.webhookUrl === '' && r.data.flag === null);
check('ADMIN', 'Quota shown', r.ok && r.data.quota && r.data.quota.limit === 300 && r.data.quota.used === 12);
check('ADMIN', 'Team breakdown', r.ok && r.data.teams.find(t => t.team === 'T-ACE').linked === 2);
r = s.aceLineAdminSummary(sa);
check('ADMIN', 'Super Admin gets webhook URL', r.ok && r.data.webhookUrl.indexOf('?line=') > 0);
const dump = JSON.stringify(r) + JSON.stringify(env.db.getSheetByName('ACE_LINE_LOG').data) + JSON.stringify(env.db.getSheetByName('ACE_LINE_LINKS').data) + JSON.stringify(s.aceLineBootstrap(sa));
check('SEC', 'Token never returned or stored in sheets', dump.indexOf(TOKEN) < 0);
r = s.aceLineAdminLog(ad, { direction: 'IN' });
check('ADMIN', 'Log of incoming messages (with unlinked sender)', r.ok && r.data.rows.some(x => x.text === 'สวัสดี' && x.name === 'ยังไม่เชื่อมบัญชี') && r.data.rows.every(x => x.direction === 'IN'), err(r));
check('SEC', 'Link codes are not stored as text', !env.db.getSheetByName('ACE_LINE_LOG').data.some(row => row.join('|').indexOf(code) >= 0));
n = calls.length;
r = s.aceLineAdminSend(ad, { mode: 'TEAM', team: 'T-ACE' }, 'พรุ่งนี้ประชุม 10 โมง');
const mc = calls.slice(n).filter(c => c.path === '/message/multicast')[0];
check('SEND', 'Admin sends to team T-ACE (multicast to 2)', r.ok && r.data.sent === 2 && mc && mc.body.to.length === 2 && mc.body.messages[0].text.indexOf('พรุ่งนี้ประชุม') >= 0, err(r));
r = s.aceLineAdminSend(ad, { mode: 'PEOPLE', keys: ['EMPLOYEE|EMP0004'] }, 'hi');
check('SEND', 'Unlinked person → NO_RECIPIENTS', !r.ok && r.error.code === 'NO_RECIPIENTS');
r = s.aceLineAdminSend(mint, { mode: 'ALL' }, 'hi');
check('SEND', 'Employee cannot broadcast', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceLineAdminSend(sa, { mode: 'PEOPLE', keys: ['EMPLOYEE|EMP0001'] }, '');
check('SEND', 'Empty text refused', !r.ok && r.error.code === 'VALIDATION');

// ---- v1.1: every module through the same LINE OA ----
const lastReplyMsgs = () => { const c = calls.filter(x => x.path === '/message/reply').pop(); return c ? c.body.messages : []; };
const pb = (uid, data) => hook([{ type: 'postback', replyToken: 'rp' + Math.random(), source: { type: 'user', userId: uid }, postback: { data } }]);
let lv = s.submitLeaveRequest({ type: 'PERSONAL', startDate: '2026-12-31', endDate: '2026-12-31', portion: 'FULL', reason: 'ธุระ' }, mint, '');
hook([textEv(U_ADMIN, 'รออนุมัติ')]);
let msgs = lastReplyMsgs();
const bubble = msgs[0] && msgs[0].type === 'flex' ? msgs[0].contents.contents.find(b => JSON.stringify(b).indexOf(lv.leaveId) >= 0) : null;
check('APPROVE', 'รออนุมัติ → flex cards with approve / reject buttons', !!bubble && bubble.footer.contents.length === 2 && msgs[1].type === 'text', JSON.stringify(msgs).slice(0, 200));
n = calls.length;
pb(U_MINT, 'a=OK&k=LEAVE&id=' + lv.leaveId);
check('APPROVE', 'Employee cannot press approve', lastReply().indexOf('สำหรับผู้ดูแล') >= 0 && s.readLeaves_(env.db).find(l => l.leaveId === lv.leaveId).status === 'Pending');
pb(U_STRANGER, 'a=OK&k=LEAVE&id=' + lv.leaveId);
check('APPROVE', 'Unlinked LINE cannot approve', s.readLeaves_(env.db).find(l => l.leaveId === lv.leaveId).status === 'Pending');
n = calls.length;
pb(U_ADMIN, bubble.footer.contents[0].action.data);
check('APPROVE', 'Admin approves leave from LINE', s.readLeaves_(env.db).find(l => l.leaveId === lv.leaveId).status === 'Approved' && lastReply().indexOf('✅') === 0, lastReply());
check('APPROVE', '…and the employee gets the result on LINE', pushesTo(U_MINT, n).length === 1);
pb(U_ADMIN, bubble.footer.contents[0].action.data);
check('APPROVE', 'Pressing again is refused (already decided)', lastReply().indexOf('⚠️') === 0 && lastReply().indexOf('พิจารณาไปแล้ว') >= 0, lastReply());
check('APPROVE', 'Temporary LINE admin session is removed after use', !Object.keys(env.cache).some(k => k.indexOf('AUTH_SESSION_') === 0 && JSON.parse(env.cache[k]).sessionId.indexOf('LINE') === 0));
const lv2 = s.submitLeaveRequest({ type: 'PERSONAL', startDate: '2027-01-04', endDate: '2027-01-04', portion: 'FULL', reason: 'x' }, mint, '');
pb(U_ADMIN, 'a=NO&k=LEAVE&id=' + lv2.leaveId);
check('APPROVE', 'Admin rejects from LINE', s.readLeaves_(env.db).find(l => l.leaveId === lv2.leaveId).status === 'Rejected');
env.db.getSheetByName('Admin_Users').data = env.db.getSheetByName('Admin_Users').data.filter(r => r[0] !== 'admin').concat([['admin', 'x', 'Owner', 'Viewer', '', '']]);
const lv3 = s.submitLeaveRequest({ type: 'PERSONAL', startDate: '2027-01-05', endDate: '2027-01-05', portion: 'FULL', reason: 'x' }, mint, '');
pb(U_ADMIN, 'a=OK&k=LEAVE&id=' + lv3.leaveId);
check('APPROVE', 'Admin who lost the role cannot approve from LINE', s.readLeaves_(env.db).find(l => l.leaveId === lv3.leaveId).status === 'Pending' && lastReply().indexOf('ขอรหัสเชื่อม LINE') >= 0);
env.db.getSheetByName('Admin_Users').data = env.db.getSheetByName('Admin_Users').data.filter(r => r[0] !== 'admin').concat([['admin', 'admin123', 'Owner', 'Super Admin', '', '']]);
s.aceLineSaveConfig(sa, { adminApprove: false });
hook([textEv(U_ADMIN, 'รออนุมัติ')]);
check('APPROVE', 'Approve-in-LINE can be turned off (text only)', lastReplyMsgs().length === 1 && lastReply().indexOf('อนุมัติได้ในระบบ') >= 0);
s.aceLineSaveConfig(sa, { adminApprove: true });
// Requests module (AceWork) approvals + announcements
s.aceSetupWork();
r = s.aceWorkSubmitRequest(mint, { type: 'GENERAL', payload: { subject: 'ขอเปลี่ยนชุด', detail: 'ชุดธีม' }, idempotencyKey: 'line-req-1' });
const reqId = r.ok ? r.data.request.requestId : '';
hook([textEv(U_ADMIN, 'รออนุมัติ')]);
msgs = lastReplyMsgs();
const reqBubble = msgs[0] && msgs[0].type === 'flex' ? msgs[0].contents.contents.find(b => JSON.stringify(b).indexOf(reqId) >= 0) : null;
check('APPROVE', 'Requests-module item appears with approve button', !!reqId && !!reqBubble, err(r));
if (reqBubble) pb(U_ADMIN, reqBubble.footer.contents[0].action.data);
const reqRow = s.aceWorkRequests_().find(x => x.requestId === reqId);
check('APPROVE', 'Request approved (step) from LINE', reqRow && reqRow.status !== 'SUBMITTED' && lastReply().indexOf('✅') === 0, lastReply());
n = calls.length;
r = s.aceWorkSaveAnnouncement(sa, { title: 'ปิดปรับปรุงห้องไลฟ์', body: 'วันเสาร์นี้งดใช้ห้อง B', audience: 'TEAM:T-ACE' });
check('NOTIFY', 'Announcement to team T-ACE → linked T-ACE people only', r.ok && pushesTo(U_MINT, n).length === 1 && pushesTo(U_ADMIN, n).length === 0, err(r));
hook([textEv(U_MINT, 'ประกาศ')]);
check('CMD', 'ประกาศ → latest announcements for me', lastReply().indexOf('ปิดปรับปรุงห้องไลฟ์') >= 0);
hook([textEv(U_MINT, 'คำขอ')]);
check('CMD', 'คำขอ → my requests incl. leave', lastReply().indexOf('คำขอของฉัน') >= 0 && lastReply().indexOf('ลา ') >= 0);
hook([textEv(U_MINT, 'ตาราง')]);
check('CMD', 'ตาราง (VJ) → work days + upcoming leave', lastReply().indexOf('วันทำงานประจำ') >= 0 && lastReply().indexOf('วันลาที่จะถึง') >= 0, lastReply().slice(0, 120));
hook([textEv(U_MINT, 'สลิป')]);
check('CMD', 'สลิป with none published', lastReply().indexOf('ยังไม่มีสลิป') >= 0);
hook([textEv(U_MINT, 'ยอด')]);
check('CMD', 'ยอด is off by default for employees', lastReply().indexOf('ยังไม่เปิด') >= 0);
hook([textEv(U_ADMIN, 'KPI')]);
check('CMD', 'Admin KPI without data', lastReply().indexOf('KPI') >= 0);
hook([textEv(U_ADMIN, 'คิว')]);
check('CMD', 'Admin คิว without schedule module set up', lastReply().indexOf('คิว') >= 0);
// MC schedule notice while the notification center (hr) is off
s.aceDisableWork();
const U_NOK = 'U' + '6'.repeat(32);
hook([textEv(U_NOK, s.aceLineCreateLinkCode(employeeSession(env, 'Nok', 'MC', 'EMP0007', 'MC')).data.code)]);
n = calls.length;
s.aceWorkNotifySchedulePublished_(env.db, [{ queueId: 'Q1', businessDate: '2026-12-22', startAt: '2026-12-22T18:00', roomName: 'ห้อง A' }], [{ queueId: 'Q1', personId: 'MC:EMP0007' }]);
const nokPush = pushesTo(U_NOK, n);
check('NOTIFY', 'Queue published with notification center off → MC still gets LINE', nokPush.length === 1 && nokPush[0].body.messages[0].text.indexOf('ตารางคิวใหม่ 1 คิว') >= 0);
hook([textEv(U_NOK, 'ตาราง')]);
check('CMD', 'ตาราง (MC) → MC schedule path', lastReply().indexOf('ตารางงาน') >= 0 && lastReply().indexOf('วันทำงานประจำ') < 0, lastReply().slice(0, 120));
s.aceHubAppendRows_('ACE_KPI_DAILY', ['2026-12-01', '2026-12-02', '2026-12-03'].map((d, i) => ({ FactID: 'F' + i, ImportKey: 'k' + i, BusinessDate: d, PersonID: 'EMP0001', StageName: 'Mint', Team: 'T-ACE', Unit: 'COINS', Value: 1000 * (i + 1), RowStatus: 'ACTIVE' })));
hook([textEv(U_ADMIN, 'KPI')]);
check('CMD', 'Admin KPI with data → company + team lines', lastReply().indexOf('ทั้งบริษัท: 6,000') >= 0 && lastReply().indexOf('T-ACE: 6,000') >= 0, lastReply());
s.aceLineSaveConfig(sa, { employeeKpi: true });
hook([textEv(U_MINT, 'ยอด')]);
check('CMD', 'Employee ยอด (when allowed) → own KPI', lastReply().indexOf('ยอดของฉัน') >= 0 && lastReply().indexOf('6,000') >= 0, lastReply());
// Rich menu
r = s.aceLineSetupRichMenu(ad);
check('MENU', 'Admin (not Super) cannot set the LINE menu', !r.ok && r.error.code === 'FORBIDDEN');
n = calls.length;
r = s.aceLineSetupRichMenu(sa);
const rm = calls.slice(n);
check('MENU', 'Rich menus created, pictures uploaded, employee menu default, admin menu linked',
  r.ok && rm.filter(c => c.path === '/richmenu' && c.method === 'post').length === 2 && rm.filter(c => /^DATA\/richmenu\/rm-\d\/content$/.test(c.path)).length === 2 &&
  rm.some(c => c.path === '/user/all/richmenu/' + r.data.employee) && rm.some(c => c.path === '/user/' + U_ADMIN + '/richmenu/' + r.data.admin), err(r));
const menuBody = rm.find(c => c.path === '/richmenu').body;
check('MENU', 'Menu areas: 6 buttons, last opens the portal', menuBody.areas.length === 6 && menuBody.areas[5].action.type === 'uri' && menuBody.areas[0].action.text === 'เวลา');
n = calls.length;
s.aceLineSetupRichMenu(sa);
check('MENU', 'Re-running replaces the old menus', calls.slice(n).filter(c => c.method === 'delete' && /^\/richmenu\/rm-/.test(c.path)).length === 2);

// Unfollow / unlink
hook([{ type: 'unfollow', source: { type: 'user', userId: U_MINT } }]);
check('LIFE', 'Unfollow marks link BLOCKED', s.aceLineReadLinks_().some(l => l.lineUserId === U_MINT && l.status === 'BLOCKED') && !s.aceLineActiveLinks_().some(l => l.lineUserId === U_MINT));
n = calls.length;
s.aceWorkNotify_([{ type: 'EMPLOYEE', key: 'EMP0001' }], 'X', 'test', '', '', '');
check('LIFE', 'No push to a blocked user', pushesTo(U_MINT, n).length === 0);
hook([{ type: 'follow', replyToken: 'rtf2', source: { type: 'user', userId: U_MINT } }]);
check('LIFE', 'Follow again re-activates', s.aceLineActiveLinks_().some(l => l.lineUserId === U_MINT) && lastReply().indexOf('ยินดีต้อนรับกลับ') >= 0);
hook([textEv(U_MINT, 'ยกเลิกเชื่อม')]);
check('LIFE', 'Chat "ยกเลิกเชื่อม" unlinks', !s.aceLineActiveLinks_().some(l => l.lineUserId === U_MINT));
r = s.aceLineUnlinkMe(bow);
check('LIFE', 'Employee unlinks from portal', r.ok && r.data.unlinked && !s.aceLineActiveLinks_().some(l => l.key === 'EMP0002'));
const adminLink = s.aceLineActiveLinks_().find(l => l.type === 'ADMIN');
r = s.aceLineAdminUnlink(ad, adminLink.linkId);
check('PERM', 'Admin (not Super) cannot unlink others', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceLineAdminUnlink(sa, adminLink.linkId);
check('LIFE', 'Super Admin unlinks (admin LINE also gets its menu reset)', r.ok && !s.aceLineActiveLinks_().some(l => l.type === 'ADMIN') && calls.some(c => c.method === 'delete' && c.path === '/user/' + U_ADMIN + '/richmenu'));

// Flag pilot + disable
r = s.aceLineSetFlag(sa, ['Bow']);
check('FLAG', 'Pilot: Bow on, Mint off', s.aceLineBootstrap(bow).ok && !s.aceLineBootstrap(mint).ok);
s.aceDisableLine();
check('FLAG', 'Disable → webhook ignored', (() => { const k = calls.length; hook([textEv(U_ADMIN, 'เมนู')]); return calls.length === k; })());
check('SELF', 'aceLineSelfTest PASS', /^PASS/.test(s.aceLineSelfTest()));

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
