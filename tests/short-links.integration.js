/* Integration tests: short links through ACE Connect, on the real .gs files with the in-memory mock and a fake API
   that follows https://go.acecn.workers.dev/openapi.json. Run: node tests/short-links.integration.js */
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const fs = require('fs'); const path = require('path');
const REPO = process.argv[2] || path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function check(name, cond, detail) { (cond ? pass++ : fail++); console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (cond || !detail ? '' : '  [' + detail + ']')); }
const J = v => JSON.stringify(v);
const env = makeEnv({ repo: REPO });
const s = env.ctx;
seed(env);
env.db.getSheetByName('Admin_Users').data.push(['staff', 'x', 'Staff One', 'Admin', '', '']);
const sa = adminSession(env, 'admin', 'Super Admin'), staff = adminSession(env, 'staff', 'Admin'), mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001');

const KEY = 'ace_test_0123456789abcdef', calls = [], links = [], idem = {};
let failNext = '';
const err = (code, error) => [code, { success: false, error: { code: error, message: 'x' }, meta: { request_id: 'r' } }];
function api(url, o) {
  if (o.headers.Authorization !== 'Bearer ' + KEY) return err(401, 'INVALID_API_KEY');
  const one = url.match(/\/links\/(lnk_\w+)$/);
  if (one) { const l = links.find(x => x.id === one[1] && x.status !== 'deleted'); return l ? [200, { success: true, data: l, meta: { request_id: 'r' } }] : err(404, 'NOT_FOUND'); }
  if (o.method === 'get') return [200, { success: true, data: links.filter(l => l.status !== 'deleted'), meta: { request_id: 'r', next_cursor: null } }];
  const b = JSON.parse(o.payload), k = o.headers['Idempotency-Key'];
  if (Object.keys(b).some(x => !['url', 'title', 'alias', 'redirect_type', 'forward_query', 'tags'].includes(x))) return err(422, 'VALIDATION_ERROR');
  if (idem[k]) return [201, idem[k]];
  if (b.alias && links.some(l => l.slug === b.alias)) return err(409, 'ALIAS_ALREADY_EXISTS');
  const slug = b.alias || 'rand' + links.length;
  const l = { id: 'lnk_' + String(links.length).padStart(10, '0'), slug, short_url: 'https://go.acecn.workers.dev/' + slug, destination_url: b.url, title: b.title, status: 'active', clicks: 7, tags: b.tags };
  links.push(l);
  return [201, idem[k] = { success: true, data: l, meta: { request_id: 'r' } }];
}
s.UrlFetchApp = { fetch(url, o) {
  calls.push({ url, o });
  const [code, body] = api(url, o), f = failNext; failNext = '';
  if (f === 'lost') throw new Error('timeout');
  if (f === 'html') return { getResponseCode: () => 502, getContentText: () => '<html>' };
  return { getResponseCode: () => code, getContentText: () => J(body) };
} };
const URL1 = 'https://example.com/a?b=1';
let r;

check('Only admins can use it', [mint, null].every(u => !s.getShortLinks(u).success && !s.createShortLink(u, { url: URL1 }, '').success));
check('Only a Super Admin can set the key', [staff, mint, null].every(u => !s.saveShortLinkKey(u, KEY, '').success));
check('Not connected: refused without a call', !s.createShortLink(staff, { url: URL1 }, '').success && s.getShortLinks(staff).ready === false && calls.length === 0);
check('A wrong key is not saved', !s.saveShortLinkKey(sa, 'ace_wrong_key_123', '').success && !s.saveShortLinkKey(sa, 'abc', '').success && !env.props.ACE_CONNECT_API_KEY);
check('A working key is saved', s.saveShortLinkKey(sa, KEY, '').success && s.getShortLinks(staff).ready === true);

r = s.createShortLink(staff, { url: URL1, title: '=1+1' }, '');
check('Short link made', r.success && r.shortUrl === 'https://go.acecn.workers.dev/rand0', J(r));
const sent = JSON.parse(calls[calls.length - 1].o.payload);
check('Our ?qr= sign-in is never reached by the QR mark', sent.forward_query === false && sent.redirect_type === 302);
check('Called on the documented address', calls[calls.length - 1].url === 'https://go.acecn.workers.dev/api/v1/links' && !!calls[calls.length - 1].o.headers['Idempotency-Key']);
r = s.createShortLink(sa, { url: URL1 }, '');
check('Same address gets the same short link', r.reused && r.shortUrl === links[0].short_url && links.length === 1);
r = s.createShortLink(sa, { url: URL1, alias: 'vj-apply' }, '');
check('Own alias', r.success && r.shortUrl.endsWith('/vj-apply'));
check('Alias already used is explained', /มีคนใช้แล้ว/.test(s.createShortLink(sa, { url: URL1, alias: 'vj-apply' }, '').message));
let n = links.length;
failNext = 'lost';
check('A lost answer is retried without a second link', s.createShortLink(sa, { url: 'https://example.com/lost' }, '').success && links.length === n + 1);
failNext = 'html';
check('A bad gateway page is retried', s.getShortLinks(sa).notice === '');

n = calls.length;
const app = s.getShortLinks(sa).presets;
const base = app.find(p => p.name === 'หน้าเข้าสู่ระบบ').url;
n = calls.length;
check('Bad addresses refused', ['', 'javascript:alert(1)', 'ftp://x.y', 'https://a b', 'https://x"y'].every(u => !s.createShortLink(sa, { url: u }, '').success));
check('Personal sign-in links refused', [base + '?qr=pabc', base + '?x=1&qr=abc', base + '?q%72=pabc', base + '?sso=a.b', 'https://go.acecn.workers.dev/login#sso=a.b', base + '?qr=registerx'].every(u => !s.createShortLink(sa, { url: u }, '').success));
check('Bad alias refused', ['a b', 'a?b', 'a#b'].every(a => !s.createShortLink(sa, { url: URL1, alias: a }, '').success));
check('None of these reached ACE Connect', calls.length === n);
check('Every suggested link can be shortened', app.length === 3 && app.every(p => s.createShortLink(sa, { url: p.url, title: p.name }, '').success));

const applyUrl = app.find(p => /apply=1/.test(p.url)).url;
s.aceSetupOps();
check('Application dialog gets the short link', s.aceOpsBootstrap(sa).data.apply.shortUrl === s.aceShortUrlFor_(applyUrl) && !!s.aceShortUrlFor_(applyUrl));
check('Clicks are shown', s.getShortLinks(staff).links.every(l => l.clicks === 7));
links.find(l => l.destination_url === applyUrl).status = 'disabled';
links[0].destination_url = 'https://other.example/';
links[1].status = 'deleted';
r = s.getShortLinks(sa).links;
check('Closed, changed and deleted links are marked', ['disabled', 'changed', 'deleted'].every(x => r.some(l => l.status === x)), J(r.map(l => l.status)));
check('They are no longer handed out', s.aceShortUrlFor_(applyUrl) === '' && s.aceOpsBootstrap(sa).data.apply.shortUrl === '' && !s.createShortLink(sa, { url: URL1 }, '').reused);
check('ACE Connect may normalise an address', s.aceShortSameUrl_('https://Example.com/?a=%E0%B8%81', 'https://example.com?a=ก') && !s.aceShortSameUrl_('https://example.com/a', 'https://example.com/b'));

/* Sharing: automatic, for every signed-in user, fixed targets only */
const share = (u, k) => s.getShareLink(u, k, '');
const nav = fs.readFileSync(path.join(REPO, 'Index.html'), 'utf8');
const tabs = [...new Set([...nav.matchAll(/class="(?:nav-link|mobile-nav-item)[^"]*" data-tab="([^"]+)"/g)].map(m => m[1]))];
check('Every menu page can be shared', tabs.length > 20 && tabs.every(t => s.aceShareTarget_('page:' + t) || s.aceShareTarget_('hr:' + t)), tabs.filter(t => !s.aceShareTarget_('page:' + t) && !s.aceShareTarget_('hr:' + t)).join());
const modules = [...nav.match(/SHARE_MODULE_PAGES = \{(.*?)\}/)[1].matchAll(/(\w+): '([^']+)'/g)];
check('Every module page can be shared', modules.length === 6 && modules.every(m => s.aceShareTarget_('page:' + m[2]) && fs.readdirSync(REPO).some(f => /UI\.html$/.test(f) && fs.readFileSync(path.join(REPO, f), 'utf8').includes("link.id = '" + m[1] + "'"))));
n = links.length;
r = share(mint, 'page:emp-leave');
check('Employee gets a short link with no extra step', r.success && r.short && links.length === n + 1 && links[n].destination_url.endsWith('/exec?page=emp-leave'), J(r));
check('Next person gets the same one', share(sa, 'page:emp-leave').url === r.url && links.length === n + 1);
check('Register and application links are shortened', share(sa, 'register').short && share(mint, 'work').short);
check('Unknown targets and signed-out visitors refused', ['page:x', 'page:constructor', 'page:', 'sys:none', 'https://evil.example', '', null].every(k => !share(sa, k).success) && !share(null, 'work').success);
n = links.length;
const leave = links.find(l => /page=emp-leave/.test(l.destination_url)), clear = () => Object.keys(env.cache).filter(k => k.startsWith('SHORT_OK_')).forEach(k => delete env.cache[k]);
clear(); leave.status = 'deleted';
check('Deleted in ACE Connect: a new one is made', share(mint, 'page:emp-leave').short && share(mint, 'page:emp-leave').url !== leave.short_url && links.length === n + 1);
clear(); links[n].status = 'disabled';
r = share(mint, 'page:emp-leave');
check('Closed on purpose: full link, no new short link', r.success && !r.short && /page=emp-leave$/.test(r.url) && links.length === n + 1);
clear(); const okFetch = s.UrlFetchApp; s.UrlFetchApp = { fetch() { throw new Error('down'); } };
check('ACE Connect down: known short link stays, new page gets the full link', share(mint, 'work').short && share(mint, 'page:emp-history').success && !share(mint, 'page:emp-history').short);
s.UrlFetchApp = okFetch;

check('Key is not in any sheet or answer', env.db.getSheets().every(x => J(x.data).indexOf(KEY) < 0) && J([s.getShortLinks(sa), s.aceOpsBootstrap(sa)]).indexOf(KEY) < 0);
s.saveSystemLinks(sa, { shortlink: 'https://links.example.com/dashboard' }, '');
s.getShortLinks(sa);
check('API follows the ACE Connect address saved in QR & ACE systems', calls[calls.length - 1].url.indexOf('https://links.example.com/api/v1/links') === 0);
check('Disconnect', s.saveShortLinkKey(sa, '', '').success && !('ACE_CONNECT_API_KEY' in env.props) && s.getShortLinks(sa).ready === false && s.getShortLinks(sa).links.length > 0);
check('Not connected: sharing still gives the full link', share(mint, 'work').success && !share(mint, 'work').short);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
