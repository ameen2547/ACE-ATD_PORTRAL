/* Unit tests for the pure approval engine in AceWork.gs. Run: node tests/ace-work.test.js */
const W = require('../AceWork.gs');
let pass = 0, fail = 0;
function check(id, name, cond, detail) { (cond ? pass++ : fail++); console.log((cond ? 'PASS' : 'FAIL') + '  ' + id + '  ' + name + (detail ? '  [' + detail + ']' : '')); }

const TODAY = '2026-12-20';
const two = [{ name: 'A', approverType: 'ROLE', approvers: ['Admin'], mode: 'ANY' }, { name: 'B', approverType: 'ROLE', approvers: ['Super Admin'], mode: 'ANY' }];
const base = () => ({ requestId: 'R1', status: 'SUBMITTED', requesterKey: 'EMP1', version: 1, currentStep: 0, stepApprovals: {}, steps: JSON.parse(JSON.stringify(two)) });
const admin = (u, role) => ({ type: 'ADMIN', key: 'ADMIN:' + u, username: u, role: role || 'Admin' });
const apply = (req, res) => Object.assign({}, req, { status: res.patch.status, currentStep: res.patch.currentStep, stepApprovals: res.patch.stepApprovals, version: res.patch.version });
const ctx = { today: TODAY };

// Transitions
check('WF', 'DRAFT → SUBMITTED allowed', W.aceWorkCanTransition_('DRAFT', 'SUBMITTED'));
check('WF', 'APPROVED is terminal', !W.aceWorkCanTransition_('APPROVED', 'REJECTED') && !W.aceWorkCanTransition_('APPROVED', 'CANCELLED'));
check('WF', 'RETURNED → SUBMITTED (resubmit) allowed, → APPROVED not', W.aceWorkCanTransition_('RETURNED', 'SUBMITTED') && !W.aceWorkCanTransition_('RETURNED', 'APPROVED'));

// Sequential two-step approval
let r = W.aceWorkDecide_(base(), admin('a'), 'APPROVE', '', 1, ctx);
check('MULTI', 'Step 1 approve → IN_REVIEW at step 2', r.patch && r.patch.status === 'IN_REVIEW' && r.patch.currentStep === 1 && r.patch.version === 2);
let req2 = apply(base(), r);
r = W.aceWorkDecide_(req2, admin('b'), 'APPROVE', '', 2, ctx);
check('MULTI', 'Plain Admin cannot approve Super Admin step', r.error && r.error.code === 'NOT_APPROVER');
r = W.aceWorkDecide_(req2, admin('s', 'Super Admin'), 'APPROVE', '', 2, ctx);
check('MULTI', 'Super Admin approves last step → APPROVED (closed)', r.patch && r.patch.status === 'APPROVED' && r.patch.closed === true);

// QA27 double approve / stale version
r = W.aceWorkDecide_(base(), admin('a'), 'APPROVE', '', 0, ctx);
check('QA27', 'Stale version rejected', r.error && r.error.code === 'STALE_VERSION');
const done = apply(req2, W.aceWorkDecide_(req2, admin('s', 'Super Admin'), 'APPROVE', '', 2, ctx));
r = W.aceWorkDecide_(done, admin('s2', 'Super Admin'), 'APPROVE', '', done.version, ctx);
check('QA27', 'Approving an APPROVED request is an invalid transition', r.error && r.error.code === 'INVALID_TRANSITION');
const allStep = Object.assign(base(), { steps: [{ name: 'P', approverType: 'USER', approvers: ['a', 'b'], mode: 'ALL' }] });
r = W.aceWorkDecide_(allStep, admin('a'), 'APPROVE', '', 1, ctx);
check('PAR', 'Parallel ALL: first of two approvers → still IN_REVIEW same step', r.patch && r.patch.status === 'IN_REVIEW' && r.patch.currentStep === 0);
const half = apply(allStep, r);
r = W.aceWorkDecide_(half, admin('a'), 'APPROVE', '', half.version, ctx);
check('QA27', 'Same approver twice on a step → DUPLICATE_DECISION', r.error && r.error.code === 'DUPLICATE_DECISION');
r = W.aceWorkDecide_(half, admin('b'), 'APPROVE', '', half.version, ctx);
check('PAR', 'Parallel ALL: second approver completes → APPROVED', r.patch && r.patch.status === 'APPROVED');
r = W.aceWorkDecide_(allStep, admin('c'), 'APPROVE', '', 1, ctx);
check('PAR', 'Admin not named in a USER step is refused', r.error && r.error.code === 'NOT_APPROVER');

// Self approval & distinct approvers
r = W.aceWorkDecide_(Object.assign(base(), { requesterKey: 'ADMIN:a' }), admin('a'), 'APPROVE', '', 1, ctx);
check('SELF', 'Requester cannot approve own request', r.error && r.error.code === 'SELF_APPROVAL');
const afterSa = apply(base(), W.aceWorkDecide_(base(), admin('s', 'Super Admin'), 'APPROVE', '', 1, ctx));
r = W.aceWorkDecide_(afterSa, admin('s', 'Super Admin'), 'APPROVE', '', afterSa.version, ctx);
check('SELF', 'Same person cannot approve two levels (distinctApprovers on)', r.error && r.error.code === 'SAME_APPROVER');
r = W.aceWorkDecide_(afterSa, admin('s', 'Super Admin'), 'APPROVE', '', afterSa.version, Object.assign({ distinctApprovers: false }, ctx));
check('SELF', 'Setting distinctApprovers=false allows it', r.patch && r.patch.status === 'APPROVED');

// Reject / return
r = W.aceWorkDecide_(base(), admin('a'), 'REJECT', '', 1, ctx);
check('RJ', 'Reject needs a reason', r.error && r.error.code === 'BAD_INPUT');
r = W.aceWorkDecide_(base(), admin('a'), 'REJECT', 'ไม่ผ่าน', 1, ctx);
check('RJ', 'Reject closes the request', r.patch && r.patch.status === 'REJECTED' && r.patch.closed);
r = W.aceWorkDecide_(req2, admin('s', 'Super Admin'), 'RETURN', 'แนบใบเสร็จ', 2, ctx);
check('RJ', 'Return resets to step 1 with no approvals', r.patch && r.patch.status === 'RETURNED' && r.patch.currentStep === 0 && Object.keys(r.patch.stepApprovals).length === 0);
r = W.aceWorkDecide_(base(), { type: 'EMPLOYEE', key: 'EMP9', username: 'x' }, 'APPROVE', '', 1, ctx);
check('RBAC', 'Employee cannot decide', r.error && r.error.code === 'FORBIDDEN');

// Delegation
const dele = [{ fromUser: 's', toUser: 'a', startDate: '2026-12-18', endDate: '2026-12-25', status: 'ACTIVE' }];
r = W.aceWorkDecide_(req2, admin('b'), 'APPROVE', '', 2, { today: TODAY, delegations: dele, adminRoles: { s: 'Super Admin' } });
check('DEL', 'Delegation only helps the delegate', r.error && r.error.code === 'NOT_APPROVER');
const req2b = apply(Object.assign(base(), { stepApprovals: {} }), W.aceWorkDecide_(base(), admin('b'), 'APPROVE', '', 1, ctx));
r = W.aceWorkDecide_(req2b, admin('a'), 'APPROVE', '', req2b.version, { today: TODAY, delegations: dele, adminRoles: { s: 'Super Admin' } });
check('DEL', 'Active delegate approves Super Admin step on behalf', r.patch && r.patch.status === 'APPROVED' && r.action.onBehalfOf === 's');
r = W.aceWorkDecide_(req2b, admin('a'), 'APPROVE', '', req2b.version, { today: '2026-12-26', delegations: dele, adminRoles: { s: 'Super Admin' } });
check('DEL', 'Expired delegation is refused', r.error && r.error.code === 'NOT_APPROVER');

// Workflow definitions
check('FLOW', 'Default workflow when none saved', W.aceWorkActiveFlow_([], 'EXPENSE', TODAY).version === 0 && W.aceWorkActiveFlow_([], 'EXPENSE', TODAY).steps.length === 2);
const rows = [
  { workflowId: 'W1', requestType: 'EXPENSE', version: 1, effectiveFrom: '2026-12-01', steps: [two[0]], status: 'ACTIVE' },
  { workflowId: 'W2', requestType: 'EXPENSE', version: 2, effectiveFrom: '2027-01-01', steps: two, status: 'ACTIVE' }];
check('FLOW', 'Version with future effective date not used yet', W.aceWorkActiveFlow_(rows, 'EXPENSE', TODAY).workflowId === 'W1');
check('FLOW', 'Newest effective version used after its date', W.aceWorkActiveFlow_(rows, 'EXPENSE', '2027-01-02').workflowId === 'W2');
check('FLOW', 'Unknown admin in USER step rejected', !!W.aceWorkCleanSteps_([{ approverType: 'USER', approvers: ['ghost'] }], ['a']).error);
check('FLOW', 'ROLE step must be Admin / Super Admin', !!W.aceWorkCleanSteps_([{ approverType: 'ROLE', approvers: ['Finance'] }], []).error);
check('FLOW', 'More than 5 steps rejected', !!W.aceWorkCleanSteps_(new Array(6).fill({ approverType: 'ROLE', approvers: ['Admin'] }), []).error);

// Payload validation
const people = { E2: { key: 'E2', stgeName: 'Bow', team: 'T' }, E7: { key: 'E7', stgeName: 'Nok', team: 'MC' } };
const look = k => people[k] || null;
let v = W.aceWorkValidatePayload_('EXPENSE', { amount: '1,250.555', category: 'เดินทาง', date: '2026-12-19', description: 'แท็กซี่' }, look, TODAY);
check('PAY', 'Expense amount parsed and rounded', v.clean && v.clean.amount === 1250.56);
v = W.aceWorkValidatePayload_('EXPENSE', { amount: 0, category: 'เดินทาง', date: '2026-12-19', description: 'x' }, look, TODAY);
check('PAY', 'Zero amount rejected', !!v.error);
v = W.aceWorkValidatePayload_('EXPENSE', { amount: 10, category: 'เดินทาง', date: '2026-12-19', description: 'x', receiptUrl: 'javascript:alert(1)' }, look, TODAY);
check('SEC', 'Non-https receipt link rejected', !!v.error);
v = W.aceWorkValidatePayload_('QUEUE_SWAP', { date: '2026-12-22', withKey: 'EVIL', reason: 'x' }, look, TODAY);
check('QA28', 'Swap with a person not on the roster rejected', !!v.error);
v = W.aceWorkValidatePayload_('QUEUE_SWAP', { date: '2026-12-22', withKey: 'E2', reason: 'ติดธุระ' }, look, TODAY);
check('PAY', 'Swap with roster coworker ok, name from server', v.clean && v.clean.withName === 'Bow (T)');
v = W.aceWorkValidatePayload_('WARNING_LETTER', { level: 'WRITTEN_1', subjectKey: 'E7', incidentDate: '2026-12-18', detail: 'มาสาย 3 ครั้ง', deduction: 5000 }, look, TODAY);
check('HR', 'Warning letter has no pay deduction field', v.clean && !('deduction' in v.clean) && v.subject.key === 'E7');
v = W.aceWorkValidatePayload_('WORKDAY_SWAP', { fromDate: '2026-12-22', toDate: '2026-12-22', reason: 'x' }, look, TODAY);
check('PAY', 'Workday swap to the same day rejected', !!v.error);
v = W.aceWorkValidatePayload_('GENERAL', { subject: '  ', detail: 'x' }, look, TODAY);
check('PAY', 'General request needs a subject', !!v.error);

// Announcements audience
check('ANN', 'Team audience reaches only that team', W.aceWorkAudienceMatch_('TEAM:T-ACE', { type: 'EMPLOYEE', team: 't-ace' }) && !W.aceWorkAudienceMatch_('TEAM:T-ACE', { type: 'EMPLOYEE', team: 'T-STAR' }) && !W.aceWorkAudienceMatch_('TEAM:T-ACE', { type: 'ADMIN' }));
check('ANN', 'ADMINS audience hides from employees', !W.aceWorkAudienceMatch_('ADMINS', { type: 'EMPLOYEE' }) && W.aceWorkAudienceMatch_('ADMINS', { type: 'ADMIN' }));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
