/* Integration tests: real Code.gs + AceHub.gs + AceSchedule.gs + AceWork.gs on the in-memory Sheets mock.
   Run: node tests/ace-work.integration.js */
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
env.db.getSheetByName('Admin_Users').data.push(['staff', 'x', 'Staff One', 'Admin', '', ''], ['boss', 'x', 'Boss Two', 'Super Admin', '', '']);
const sa = adminSession(env, 'admin', 'Super Admin');
const boss = adminSession(env, 'boss', 'Super Admin');
const ad = adminSession(env, 'staff', 'Admin');
const mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');
const bow = employeeSession(env, 'Bow', 'T-ACE', 'EMP0002');
const nok = employeeSession(env, 'Nok', 'MC', 'EMP0007', 'MC');
const fake = employeeSession(env, 'Ghost', 'T-ACE', 'EMP9999');
let r;

// QA01 flag off
r = s.aceWorkBootstrap(sa);
check('QA01', 'Flag off → FEATURE_DISABLED', !r.ok && r.error.code === 'FEATURE_DISABLED');
check('QA01', 'Flag off → no page include', s.aceWorkClientInclude_() === '' && s.aceHubClientInclude_() === '');
const before = env.db.sheets.filter(x => !/^ACE_/.test(x.name) && x.name !== 'System_Logs').map(x => x.name + JSON.stringify(x.data)).join('|');
s.aceSetupWork();
s.aceSetupWork();
const after = env.db.sheets.filter(x => !/^ACE_/.test(x.name) && x.name !== 'System_Logs').map(x => x.name + JSON.stringify(x.data)).join('|');
check('SETUP', 'Setup idempotent, existing sheets untouched', before === after && ['ACE_WORKFLOWS', 'ACE_REQUESTS', 'ACE_REQUEST_ACTIONS', 'ACE_DELEGATIONS', 'ACE_NOTIFICATIONS', 'ACE_ANNOUNCEMENTS', 'ACE_ANNOUNCEMENT_ACKS'].every(n => env.db.getSheetByName(n)));
check('SETUP', 'Include has the work page only', s.aceHubClientInclude_().indexOf('view-ace-work') >= 0 && s.aceHubClientInclude_().indexOf('view-ace-sched') < 0);

// Bootstrap
r = s.aceWorkBootstrap(mint);
check('BOOT', 'Employee bootstrap: self-service types only', r.ok && r.data.types.map(t => t.code).join(',') === 'QUEUE_SWAP,QUEUE_ABSENCE,WORKDAY_SWAP,EXPENSE,GENERAL', r.ok ? r.data.types.map(t => t.code).join(',') : err(r));
check('BOOT', 'Employee does not get admin list or settings', r.ok && !r.data.admins && !r.data.settings && r.data.people.every(p => p.key !== 'EMP0001'));
r = s.aceWorkBootstrap(fake);
check('AUTH', 'Session not on roster refused', !r.ok && r.error.code === 'UNAUTHENTICATED');
r = s.aceWorkBootstrap(ad);
check('BOOT', 'Admin bootstrap: warning letter allowed, admins listed', r.ok && r.data.types.some(t => t.code === 'WARNING_LETTER') && r.data.admins.length === 3);
r = s.aceWorkBootstrap({ sessionToken: 'x' });
check('AUTH', 'No session → UNAUTHENTICATED', !r.ok && r.error.code === 'UNAUTHENTICATED');

// Employee submits a queue swap (QA28: identity comes from the session)
r = s.aceWorkSubmitRequest(mint, { type: 'QUEUE_SWAP', payload: { date: '2026-12-22', withKey: 'EMP0002', reason: 'ติดสอบ', requesterKey: 'EMP0004' }, idempotencyKey: 'k1' });
check('REQ', 'Employee submits swap', r.ok && r.data.request.status === 'SUBMITTED', err(r));
const swapId = r.ok ? r.data.request.requestId : '';
const row = env.db.getSheetByName('ACE_REQUESTS').data.find(x => x[0] === swapId) || [];
const H = env.db.getSheetByName('ACE_REQUESTS').data[0];
check('QA28', 'Requester stored from session, not payload', row[H.indexOf('RequesterKey')] === 'EMP0001' && row[H.indexOf('RequesterName')] === 'Mint');
r = s.aceWorkSubmitRequest(mint, { type: 'QUEUE_SWAP', payload: { date: '2026-12-22', withKey: 'EMP0002', reason: 'ติดสอบ' }, idempotencyKey: 'k1' });
check('IDEM', 'Same idempotency key → same request, no duplicate', r.ok && r.data.duplicate === true && r.data.request.requestId === swapId && env.db.getSheetByName('ACE_REQUESTS').data.length === 2);
r = s.aceWorkSubmitRequest(mint, { type: 'WARNING_LETTER', payload: { level: 'VERBAL', subjectKey: 'EMP0002', incidentDate: '2026-12-20', detail: 'x' } });
check('RBAC', 'Employee cannot issue a warning letter', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceWorkSubmitRequest(sa, { type: 'QUEUE_SWAP', payload: { date: '2026-12-22', withKey: 'EMP0002', reason: 'x' } });
check('RBAC', 'Admin cannot file an employee-only type', !r.ok && r.error.code === 'FORBIDDEN');

// Notifications to approvers
r = s.aceWorkMyNotifications(ad);
check('NOTIF', 'Admin gets notification of the new request', r.ok && r.data.items.some(n => n.event === 'REQUEST_SUBMITTED' && n.target === 'REQ:' + swapId) && r.data.inboxCount === 1, err(r));
check('NOTIF', 'Admin bell includes pending items of the existing system (read-only)', r.ok && r.data.legacy && typeof r.data.legacy.leave === 'number');

// Scope: other employees cannot see / act
r = s.aceWorkGetRequest(bow, swapId);
check('QA28', 'Another employee cannot open the request', !r.ok && r.error.code === 'NOT_FOUND');
r = s.aceWorkListRequests(bow, { box: 'ALL' });
check('QA28', 'Employee cannot list all requests', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceWorkDecideRequest(bow, swapId, 'APPROVE', '', 1);
check('RBAC', 'Employee cannot approve', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceWorkCancelRequest(bow, swapId, '', 1);
check('QA28', 'Another employee cannot cancel it', !r.ok && r.error.code === 'NOT_FOUND');

// Approve
r = s.aceWorkListRequests(ad, { box: 'INBOX' });
check('INBOX', 'Request is in the admin inbox with canAct', r.ok && r.data.items.length === 1 && r.data.items[0].canAct);
r = s.aceWorkDecideRequest(ad, swapId, 'APPROVE', '', 1);
check('REQ', 'Admin approves single-step request', r.ok && r.data.request.status === 'APPROVED', err(r));
r = s.aceWorkDecideRequest(sa, swapId, 'APPROVE', '', 1);
check('QA27', 'Second approval with old version refused (stale)', !r.ok && r.error.code === 'STALE_VERSION');
r = s.aceWorkDecideRequest(sa, swapId, 'APPROVE', '', 2);
check('QA27', 'Approving an approved request refused', !r.ok && r.error.code === 'INVALID_TRANSITION');
r = s.aceWorkMyNotifications(mint);
check('NOTIF', 'Requester notified of the decision', r.ok && r.data.items.some(n => n.event === 'REQUEST_DECIDED' && /อนุมัติแล้ว/.test(n.title)));

// Two-step expense with return + resubmit
r = s.aceWorkSubmitRequest(bow, { type: 'EXPENSE', payload: { amount: '850', category: 'เดินทาง', date: '2026-12-19', description: 'ค่ารถไปงานอีเวนต์' } });
const expId = r.ok ? r.data.request.requestId : '';
check('EXP', 'Expense submitted with 2 steps', r.ok && r.data.request.steps.length === 2, err(r));
r = s.aceWorkMyNotifications(ad);
check('PRIV', 'Notification preview has no amount', r.ok && r.data.items.filter(n => n.target === 'REQ:' + expId).every(n => !/850/.test(n.title + n.body)));
r = s.aceWorkDecideRequest(ad, expId, 'RETURN', '', 1);
check('EXP', 'Return without reason refused', !r.ok && r.error.code === 'BAD_INPUT');
r = s.aceWorkDecideRequest(ad, expId, 'RETURN', 'แนบลิงก์ใบเสร็จ', 1);
check('EXP', 'Returned to requester', r.ok && r.data.request.status === 'RETURNED');
r = s.aceWorkSubmitRequest(bow, { requestId: expId, version: 1, type: 'EXPENSE', payload: { amount: '850', category: 'เดินทาง', date: '2026-12-19', description: 'ค่ารถ', receiptUrl: 'https://drive.google.com/file/d/abc' } });
check('EXP', 'Resubmit with old version refused', !r.ok && r.error.code === 'STALE_VERSION');
r = s.aceWorkSubmitRequest(bow, { requestId: expId, version: 2, type: 'EXPENSE', payload: { amount: '850', category: 'เดินทาง', date: '2026-12-19', description: 'ค่ารถ', receiptUrl: 'https://drive.google.com/file/d/abc' } });
check('EXP', 'Resubmitted after fix', r.ok && r.data.request.status === 'SUBMITTED' && r.data.request.currentStep === 0, err(r));
r = s.aceWorkDecideRequest(ad, expId, 'APPROVE', '', 3);
check('EXP', 'Step 1 approved → IN_REVIEW', r.ok && r.data.request.status === 'IN_REVIEW' && r.data.request.currentStep === 1, err(r));
r = s.aceWorkDecideRequest(ad, expId, 'APPROVE', '', 4);
check('EXP', 'Admin cannot approve Super Admin step', !r.ok && r.error.code === 'NOT_APPROVER');
r = s.aceWorkDecideRequest(sa, expId, 'APPROVE', '', 4);
check('EXP', 'Super Admin approves → APPROVED', r.ok && r.data.request.status === 'APPROVED', err(r));
r = s.aceWorkGetRequest(bow, expId);
check('HIST', 'History has submit, return, resubmit, 2 approvals', r.ok && r.data.history.map(h => h.action).join(',') === 'SUBMIT,RETURN,RESUBMIT,APPROVE,APPROVE', r.ok ? r.data.history.map(h => h.action).join(',') : err(r));

// Self-approval: admin's own expense
r = s.aceWorkSubmitRequest(ad, { type: 'EXPENSE', payload: { amount: 100, category: 'อื่น ๆ', date: '2026-12-20', description: 'ปากกา' } });
const own = r.ok ? r.data.request.requestId : '';
r = s.aceWorkDecideRequest(ad, own, 'APPROVE', '', 1);
check('SELF', 'Admin cannot approve own request', !r.ok && r.error.code === 'SELF_APPROVAL');
r = s.aceWorkListRequests(ad, { box: 'INBOX' });
check('SELF', 'Own request not in own inbox', r.ok && !r.data.items.some(i => i.requestId === own));

// Delegation: boss (Super Admin) delegates to staff (Admin)
r = s.aceWorkSaveDelegation(ad, { fromUser: 'boss', toUser: 'staff', startDate: '2026-12-01', endDate: '2026-12-31' });
check('DEL', 'Admin cannot delegate on behalf of someone else', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceWorkSaveDelegation(boss, { toUser: 'staff', startDate: '2026-12-01', endDate: '2026-12-31', reason: 'ลาพักร้อน' });
check('DEL', 'Super Admin delegates to Admin', r.ok, err(r));
r = s.aceWorkSubmitRequest(mint, { type: 'EXPENSE', payload: { amount: 300, category: 'อาหาร / รับรอง', date: '2026-12-20', description: 'ข้าวทีม' } });
const exp2 = r.ok ? r.data.request.requestId : '';
s.aceWorkDecideRequest(sa, exp2, 'APPROVE', '', 1);
r = s.aceWorkDecideRequest(ad, exp2, 'APPROVE', '', 2);
check('DEL', 'Delegate approves Super Admin step on behalf of boss', r.ok && r.data.request.status === 'APPROVED', err(r));
r = s.aceWorkGetRequest(sa, exp2);
check('DEL', 'History records on-behalf-of', r.ok && r.data.history.some(h => h.action === 'APPROVE' && h.onBehalfOf === 'boss'));

// Warning letter: draft → submit → Super Admin approves → employee acknowledges / appeals
r = s.aceWorkSubmitRequest(ad, { type: 'WARNING_LETTER', draft: true, payload: { level: 'WRITTEN_1', subjectKey: 'EMP0007', incidentDate: '2026-12-18', detail: 'ขาดคิวโดยไม่แจ้ง 2 ครั้ง', policyRef: 'ระเบียบข้อ 4' } });
const wl = r.ok ? r.data.request.requestId : '';
check('WL', 'Warning letter saved as draft', r.ok && r.data.request.status === 'DRAFT', err(r));
r = s.aceWorkListRequests(nok, { box: 'MINE' });
check('WL', 'Employee does not see a draft warning about them', r.ok && !r.data.items.some(i => i.requestId === wl));
r = s.aceWorkSubmitRequest(ad, { requestId: wl, version: 1, type: 'WARNING_LETTER', payload: { level: 'WRITTEN_1', subjectKey: 'EMP0007', incidentDate: '2026-12-18', detail: 'ขาดคิวโดยไม่แจ้ง 2 ครั้ง', policyRef: 'ระเบียบข้อ 4' } });
check('WL', 'Draft submitted', r.ok && r.data.request.status === 'SUBMITTED', err(r));
r = s.aceWorkGetRequest(nok, wl);
check('WL', 'Employee cannot open it before approval', !r.ok);
r = s.aceWorkDecideRequest(sa, wl, 'APPROVE', '', 2);
check('WL', 'Super Admin approves warning', r.ok && r.data.request.status === 'APPROVED' && r.data.request.ackStatus === 'PENDING_ACK', err(r));
r = s.aceWorkMyNotifications(nok);
check('WL', 'Employee notified without details in preview', r.ok && r.data.items.some(n => n.event === 'WARNING_ISSUED' && !/ขาดคิว/.test(n.title + n.body)));
r = s.aceWorkGetRequest(nok, wl);
check('WL', 'Employee sees the approved letter and can acknowledge', r.ok && r.data.canAck && r.data.aboutMe);
r = s.aceWorkAppealWarning(nok, wl, '', r.data.version, 'ap1');
check('WL', 'Appeal needs a reason', !r.ok && r.error.code === 'BAD_INPUT');
const wv = s.aceWorkGetRequest(nok, wl).data.version;
r = s.aceWorkAppealWarning(nok, wl, 'วันนั้นแจ้งหัวหน้าทาง LINE แล้ว', wv, 'ap1');
check('WL', 'Appeal creates a linked APPEAL request', r.ok && r.data.request.type === 'APPEAL' && r.data.request.linkedRequestId === wl, err(r));
const appealId = r.ok ? r.data.request.requestId : '';
r = s.aceWorkAckWarning(nok, wl, wv + 1);
check('WL', 'Cannot acknowledge after appealing', !r.ok && r.error.code === 'INVALID_TRANSITION');
r = s.aceWorkDecideRequest(sa, appealId, 'APPROVE', 'ยืนยันว่าแจ้งแล้ว', 1);
check('WL', 'Appeal approved', r.ok && r.data.request.status === 'APPROVED', err(r));
r = s.aceWorkGetRequest(nok, wl);
check('WL', 'Warning marked withdrawn on appeal', r.ok && r.data.ackStatus === 'WITHDRAWN_ON_APPEAL');

// Cancel
r = s.aceWorkSubmitRequest(mint, { type: 'GENERAL', payload: { subject: 'ขอเปลี่ยนชุดยูนิฟอร์ม', detail: 'ไซซ์ไม่พอดี' } });
const gen = r.ok ? r.data.request.requestId : '';
r = s.aceWorkCancelRequest(mint, gen, 'ไม่ต้องแล้ว', 1);
check('CANCEL', 'Requester cancels pending request', r.ok && r.data.status === 'CANCELLED');
r = s.aceWorkDecideRequest(ad, gen, 'APPROVE', '', 2);
check('CANCEL', 'Cancelled request cannot be approved', !r.ok && r.error.code === 'INVALID_TRANSITION');

// Workflow versioning: new version does not re-route sent requests
r = s.aceWorkSubmitRequest(mint, { type: 'GENERAL', payload: { subject: 'ขอเอกสารรับรอง', detail: 'ใช้ยื่นธนาคาร' } });
const g2 = r.ok ? r.data.request.requestId : '';
r = s.aceWorkSaveWorkflow(ad, { type: 'GENERAL', steps: [{ approverType: 'USER', approvers: ['boss'] }] });
check('FLOW', 'Plain Admin cannot change workflows', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceWorkSaveWorkflow(sa, { type: 'GENERAL', steps: [{ name: 'Boss', approverType: 'USER', approvers: ['boss'] }], effectiveFrom: '2026-12-01' });
check('FLOW', 'Super Admin saves workflow v1', r.ok && r.data.version === 1, err(r));
r = s.aceWorkDecideRequest(ad, g2, 'APPROVE', '', 1);
check('FLOW', 'Request sent before keeps its old route (Admin may still approve)', r.ok && r.data.request.status === 'APPROVED', err(r));
const dlg = s.aceWorkListDelegations(boss).data.items[0];
r = s.aceWorkEndDelegation(ad, dlg.delegationId);
check('DEL', 'Delegate cannot end the delegation', !r.ok && r.error.code === 'NOT_FOUND');
r = s.aceWorkEndDelegation(boss, dlg.delegationId);
check('DEL', 'Delegator ends the delegation', r.ok && r.data.status === 'ENDED', err(r));
r = s.aceWorkSubmitRequest(mint, { type: 'GENERAL', payload: { subject: 'ขอเอกสาร 2', detail: 'x' } });
const g3 = r.ok ? r.data.request.requestId : '';
r = s.aceWorkDecideRequest(ad, g3, 'APPROVE', '', 1);
check('FLOW', 'New request follows new route (staff refused)', !r.ok && r.error.code === 'NOT_APPROVER');
r = s.aceWorkDecideRequest(boss, g3, 'APPROVE', '', 1);
check('FLOW', 'Named approver approves', r.ok && r.data.request.status === 'APPROVED', err(r));

// Announcements
r = s.aceWorkSaveAnnouncement(mint, { title: 'x', body: 'y' });
check('ANN', 'Employee cannot publish announcements', !r.ok && r.error.code === 'FORBIDDEN');
r = s.aceWorkSaveAnnouncement(ad, { title: 'ประชุมทีม T-ACE', body: 'วันศุกร์ 14:00', audience: 'TEAM:T-ACE', requireAck: true });
const annId = r.ok ? r.data.announcementId : '';
check('ANN', 'Admin publishes team announcement', r.ok, err(r));
r = s.aceWorkMyNotifications(bow);
const bowUnread = r.ok ? r.data.unread : -1;
check('ANN', 'Team member sees it as unread', r.ok && r.data.announcements.some(a => a.announcementId === annId && !a.ackedAt));
r = s.aceWorkMyNotifications(nok);
check('ANN', 'Other team does not see it', r.ok && !r.data.announcements.some(a => a.announcementId === annId));
r = s.aceWorkAckAnnouncement(nok, annId);
check('ANN', 'Other team cannot acknowledge it', !r.ok && r.error.code === 'NOT_FOUND');
r = s.aceWorkAckAnnouncement(bow, annId);
s.aceWorkAckAnnouncement(bow, annId);
r = s.aceWorkMyNotifications(bow);
check('ANN', 'Acknowledged once; unread count drops', r.ok && r.data.unread === bowUnread - 1 && r.data.announcements.find(a => a.announcementId === annId).ackedAt);
r = s.aceWorkListAnnouncements(ad);
check('ANN', 'Admin sees who acknowledged', r.ok && r.data.items.find(a => a.announcementId === annId).ackCount === 1);

// Mark read
r = s.aceWorkMyNotifications(mint);
const unreadBefore = r.data.items.filter(n => n.unread).length;
r = s.aceWorkMarkNotificationsRead(mint, 'ALL');
check('NOTIF', 'Mark all read', r.ok && r.data.marked === unreadBefore && unreadBefore > 0, r.ok ? r.data.marked + '/' + unreadBefore : err(r));
r = s.aceWorkMyNotifications(mint);
check('NOTIF', 'Unread count is zero after marking (no announcements for Mint pending)', r.ok && r.data.items.every(n => !n.unread));

// Schedule publish → MC notification (Phase 2 hook)
s.aceSetupSchedule();
const mcs = s.aceSchedBootstrap(sa).data.mcs;
const room = s.aceSaveRoom(sa, { name: 'Room A', capacity: 1 }).data.roomId;
s.aceSaveQueue(sa, { businessDate: '2026-12-24', roomId: room, start: '20:00', end: '23:00', people: [{ personId: mcs.find(m => m.stgeName === 'Nok').personId }] });
r = s.acePublishRange(sa, '2026-12-24', '2026-12-24', 'ALL');
check('SCHED', 'Publish ok', r.ok && r.data.published === 1, err(r));
r = s.aceWorkMyNotifications(nok);
check('SCHED', 'MC gets a schedule notification', r.ok && r.data.items.some(n => n.event === 'SCHEDULE_PUBLISHED' && /2026-12-24 20:00/.test(n.body)));
r = s.aceWorkBootstrap(nok);
check('SCHED', 'MC sees own queues for absence/swap form', r.ok && r.data.myQueues.length === 1 && r.data.myQueues[0].date === '2026-12-24');

// Pilot flag & audit
s.aceSetupWork(['Mint']);
check('FLAG', 'Pilot: listed employee in', s.aceWorkBootstrap(mint).ok);
check('FLAG', 'Pilot: others out', !s.aceWorkBootstrap(bow).ok && s.aceWorkBootstrap(bow).error.code === 'FEATURE_DISABLED');
s.aceDisableWork();
check('QA39', 'Disable → page include empty, data kept', s.aceWorkClientInclude_() === '' && env.db.getSheetByName('ACE_REQUESTS').data.length > 5);
const audit = env.db.getSheetByName('ACE_AUDIT_LOG').data;
check('QA38', 'Audit rows carry correlation ids', audit.length > 10 && audit.slice(1).every(a => /^C[0-9A-F]{15}$/.test(a[8])));
check('SELFTEST', 'Editor self-test passes', /^PASS/.test(s.aceWorkSelfTest()));

console.log(out.join('\n'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
