/* Integration tests: ACE CENTRAL signed tickets for Portal, Live Tracking, Tracking and TikTok (real Code.gs on the in-memory Sheets mock).
   Run: node tests/sso.integration.js */
const crypto = require('crypto');
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
function check(name, cond, detail) { (cond ? pass++ : fail++); console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (cond || !detail ? '' : '  [' + detail + ']')); }
const env = makeEnv({ repo: REPO });
const s = env.ctx;
seed(env);
env.db.getSheetByName('Admin_Users').data.push(['staff', 'x', 'Staff One', 'Admin', '', '']);
const sa = adminSession(env, 'admin', 'Super Admin');
const staff = adminSession(env, 'staff', 'Admin');
const mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');
const roster = env.db.getSheetByName('vj mc all');
const cell = (id, col, v) => { const h = roster.data[0]; roster.data.find(r => r[h.indexOf('EMPLOYEE ID')] === id)[h.indexOf(col)] = v; };
const PORTAL = 'https://script.google.com/macros/s/PORTAL/exec', LIVE = 'https://script.google.com/macros/s/LIVE/exec?x=1';
const TRACKING = 'https://script.google.com/macros/s/TRACKING/exec', TIKTOK = 'https://script.google.com/a/macros/example.com/s/TIKTOK/exec';
const read = (url, secret) => {
  const [body, sig] = new URL(url).searchParams.get('sso').split('.');
  return { ok: sig === crypto.createHmac('sha256', secret).update(body).digest('base64url'), data: JSON.parse(Buffer.from(body, 'base64url')) };
};

const start = s.getQrAccess(mint).links;
check('ACE CENTRAL lists every system', start.map(l => l.key).join() === 'portal,live,tracking,tiktok,shortlink,health');
check('ACE Connect is filled in from the start', start.some(l => l.key === 'shortlink' && l.url === 'https://go.acecn.workers.dev/login'));
check('Portal and Live are filled in from the start', start.filter(l => l.key === 'portal' || l.key === 'live').every(l => /^https:\/\/script\.google\.com\/macros\/s\/AKfycb[\w-]+\/exec$/.test(l.url)));
check('Systems without a default address wait for a Super Admin', start.filter(l => ['portal', 'live', 'shortlink'].indexOf(l.key) < 0).every(l => l.url === ''));
check('Not set yet: refused', !s.openLinkedSystem(mint, 'tracking', '').success);
s.saveSystemLinks(sa, { portal: '', live: '' }, '');
check('Link cleared: refused', !s.openLinkedSystem(mint, 'portal', '').success);
s.saveSystemLinks(sa, { portal: PORTAL, live: LIVE, tracking: TRACKING, tiktok: TIKTOK }, '');
let r = s.openLinkedSystem(mint, 'portal', '');
check('No shared code yet: plain link', r.success && r.sso === false && r.url === PORTAL);
check('Only a Super Admin can make the shared code', [staff, mint, null].every(u => !s.createSsoSecret(u, '').success));
const secret = s.createSsoSecret(sa, '').secret;
check('The code is long and never returned again', secret.length === 96 && JSON.stringify(s.getQrAccess(sa)).indexOf(secret) < 0 && s.getQrAccess(sa).ssoReady === true);
check('Others are not told about the setup', !('ssoReady' in s.getQrAccess(mint)));
check('The code is not written to the logs', env.db.getSheets().every(x => JSON.stringify(x.data).indexOf(secret) < 0));

r = s.openLinkedSystem(mint, 'portal', '');
let t = read(r.url, secret);
check('Employee ticket: signed, for Portal, 2 minutes', r.sso && t.ok && t.data.aud === 'portal' && t.data.sub === 'E:EMP0001' && t.data.stageName === 'Mint' && t.data.exp - Date.now() <= 120000 && t.data.exp > Date.now());
check('No password or session in the ticket', Object.keys(t.data).sort().join() === 'aud,employeeId,exp,iss,jti,name,stageName,sub,v' && r.url.indexOf(mint.sessionToken) < 0);
r = s.openLinkedSystem(mint, 'live', '');
check('Live Tracking keeps its own parameters', /exec\?x=1&sso=/.test(r.url) && read(r.url, secret).data.aud === 'live');
['tracking', 'tiktok'].forEach(k => {
  const x = s.openLinkedSystem(mint, k, ''), d = read(x.url, secret);
  check('Ticket for ' + k + ' names only ' + k, x.sso && d.ok && d.data.aud === k && d.data.sub === 'E:EMP0001');
});
check('Every ticket is different', read(s.openLinkedSystem(mint, 'live', '').url, secret).data.jti !== read(r.url, secret).data.jti);
t = read(s.openLinkedSystem(staff, 'portal', '').url, secret);
check('Admin ticket carries no employee ID', t.data.sub === 'A:staff' && t.data.employeeId === '');
check('Unknown system or signed-out visitor refused', !s.openLinkedSystem(mint, 'other', '').success && !s.openLinkedSystem(null, 'portal', '').success);

const HEALTH = 'https://script.google.com/a/macros/example.com/s/HEALTH/exec';
s.saveSystemLinks(sa, { portal: PORTAL, shortlink: 'https://go.example.com/dashboard?x=1#y', health: HEALTH }, '');
check('ACE Connect address always becomes its sign-in page', s.getQrAccess(sa).links.filter(l => l.key === 'shortlink')[0].url === 'https://go.example.com/login');
r = s.openLinkedSystem(mint, 'shortlink', '');
const parts = r.url.split('#sso='), [slBody, slSig] = (parts[1] || '').split('.');
check('ACE Connect ticket travels in the fragment and names only ACE Connect', r.sso && parts[0] === 'https://go.example.com/login' && slSig === crypto.createHmac('sha256', secret).update(slBody).digest('base64url') && JSON.parse(Buffer.from(slBody, 'base64url')).aud === 'shortlink');
r = s.openLinkedSystem(mint, 'health', '');
check('Monitoring uses Google sign-in and gets no ticket', r.success && r.sso === false && r.url === HEALTH);

cell('EMP0001', 'STATUS', 'Locked');
check('Locked account gets no ticket', s.openLinkedSystem(mint, 'portal', '').sso === false);
cell('EMP0001', 'STATUS', 'Active');
env.db.getSheetByName('Admin_Users').data.pop();
check('Deleted admin gets no ticket', s.openLinkedSystem(staff, 'portal', '').sso === false);
s.saveSystemLinks(sa, { portal: 'https://portal.example.com/exec', live: 'https://script.google.com.evil.example/macros/s/x/exec' }, '');
check('A ticket is never sent to another site', ['portal', 'live'].every(k => s.openLinkedSystem(mint, k, '').sso === false));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
