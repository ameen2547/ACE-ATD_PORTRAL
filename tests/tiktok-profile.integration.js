/* Integration tests: TikTok profile details (real Code.gs on the in-memory Sheets mock, TikTok answers simulated).
   Run: node tests/tiktok-profile.integration.js */
const { makeEnv, adminSession, employeeSession } = require('./gas-mock');
const { seed } = require('./ace-hub.seed');
const REPO = process.argv[2] || require('path').resolve(__dirname, '..');
let pass = 0, fail = 0;
const out = [];
function check(name, cond) { (cond ? pass++ : fail++); out.push((cond ? 'PASS' : 'FAIL') + '  ' + name); }
const env = makeEnv({ repo: REPO }), s = env.ctx;
seed(env);
const admin = adminSession(env, 'admin', 'Super Admin'), mint = employeeSession(env, 'Mint', 'T-ACE', 'EMP0001'), bow = employeeSession(env, 'Bow', 'T-ACE', 'EMP0002');
const roster = env.db.getSheetByName('vj mc all');
const setId = (id, v) => { const h = roster.data[0]; roster.data.find(r => r[h.indexOf('EMPLOYEE ID')] === id)[h.indexOf('IDTIKTOK')] = v; };
const sheet = () => env.db.getSheetByName('TikTok_Profiles');
const rows = () => (sheet() ? sheet().data.slice(1) : []);
const age = ms => { const r = rows()[0], j = JSON.parse(r[2]); j.at -= ms; r[2] = JSON.stringify(j); };

const user = (id, more) => Object.assign({ uniqueId: id, nickname: 'Mint 💜', signature: '=HYPERLINK("x")\n<b>live</b>', verified: true, avatarLarger: 'https://p16-sign-sg.tiktokcdn.com/a.jpeg?x=1' }, more);
const page = detail => '<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">' + JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.user-detail': detail } }) + '</script></html>';
let calls = [], answers = {};
s.UrlFetchApp = { fetch(url) { calls.push(url); const a = answers[url.includes('/api-live/') ? 'live' : 'page']; if (!a) throw new Error('offline'); return { getResponseCode: () => a.code || 200, getContentText: () => a.body }; } };
const good = (id, followers) => ({ body: page({ statusCode: 0, userInfo: { user: user(id), stats: { followerCount: 1, heartCount: -5 }, statsV2: { followerCount: String(followers), followingCount: '10', heartCount: '3000000000', videoCount: '0' } } }) });
const get = (u, id, refresh) => s.getTikTokProfile(u, id, refresh);

check('Visitor refused', get(null, 'mint').success === false && calls.length === 0);
check('No TikTok ID: nothing is fetched', get(mint).status === 'none' && calls.length === 0);
setId('EMP0001', ' https://www.tiktok.com/@Mint.Ace?lang=th ');
answers = { page: good('Mint.Ace', 12345) };
let r = get(mint, 'someone_else');
check('Employee gets only their own profile, whatever ID is sent', r.status === 'ok' && r.profile.handle === 'mint.ace' && calls.length === 1 && calls[0] === 'https://www.tiktok.com/@mint.ace');
check('Exact counts, also above 2^31 and zero', r.profile.followers === 12345 && r.profile.likes === 3000000000 && r.profile.videos === 0 && r.profile.following === 10);
check('Name, bio, tick and picture', r.profile.nickname === 'Mint 💜' && r.profile.bio.includes('<b>') && r.profile.verified && r.profile.avatar.startsWith('https://p16-sign-sg.tiktokcdn.com/'));
check('Saved once, and nothing is written as a formula', rows().length === 1 && !rows()[0].some(c => /^[=+@-]/.test(String(c))));
check('Second load comes from the sheet', get(mint).profile.followers === 12345 && calls.length === 1);
check('Employee cannot force a new read', get(mint, '', true).status === 'ok' && calls.length === 1);
check('Admin refresh waits a minute', get(admin, '@mint.ace', true).status === 'ok' && calls.length === 1);
age(2 * 60000); answers = { page: good('mint.ace', 20000) };
check('Admin refresh reads again and replaces the row', get(admin, '@mint.ace', true).profile.followers === 20000 && rows().length === 1);

// TikTok refuses
age(7 * 3600000); answers = { page: { code: 403, body: 'no' }, live: { code: 403, body: 'no' } }; calls = [];
r = get(mint);
check('Blocked: last data with its time', r.status === 'unavailable' && r.profile.followers === 20000 && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(r.updatedAt));
check('Blocked: does not ask again on the next load', calls.length === 2 && get(mint).status === 'unavailable' && calls.length === 2);
answers = { page: { body: '<html>challenge</html>' }, live: { body: JSON.stringify({ data: { user: user('mint.ace'), stats: { followerCount: 21000, followingCount: 11 } } }) } };
r = get(admin, 'mint.ace', true);
check('Page unreadable: live room gives name and followers, no invented likes', r.status === 'ok' && r.profile.followers === 21000 && r.profile.likes === null && r.profile.videos === null);

// 'saved' answers at once and leaves the reading of TikTok to a second call
age(7 * 3600000); calls = [];
r = get(admin, 'mint.ace', 'saved');
check('Saved copy first: old data, marked stale, TikTok not asked', r.profile.followers === 21000 && r.stale === true && calls.length === 0);
r = get(admin, 'never_read', 'saved');
check('Saved copy first: nothing stored yet', r.profile === null && r.stale === true && calls.length === 0);
get(admin, 'mint.ace');
check('Saved copy first: fresh data is not stale', !get(admin, 'mint.ace', 'saved').stale && calls.length > 0);

// Other answers
answers = { page: { body: page({ statusCode: 10221, userInfo: {} }) } };
check('Unknown account', get(admin, 'nobody_here').status === 'notFound' && rows().length === 1);
answers = { page: good('other', 5), live: { body: JSON.stringify({ data: { user: user('other') } }) } };
check('An answer for another account is not used', get(admin, 'wanted').status === 'unavailable' && rows().length === 1);
answers = { page: { body: page({ statusCode: 0, userInfo: { user: user('pic', { avatarLarger: 'https://evil.example/a.tiktokcdn.com/' }), stats: {} } }) } };
r = get(admin, 'pic');
check('Picture from another host dropped, missing counts stay empty', r.profile.avatar === '' && r.profile.followers === null);
calls = [];
check('Bad IDs never reach TikTok', ['a b', '../x', 'https://evil.example/@x', 'ชื่อ', 'x?y'].every(v => get(admin, v).status === 'notFound') && calls.length === 0);
answers = {};
check('Offline', get(admin, 'offline').status === 'unavailable');

// Developer mode
setId('EMP0002', 'bow.ace'); s.setDevMode(admin, true, '');
const v = s.startViewAs(admin, { employeeId: 'EMP0002', stgeName: 'Bow', team: 'T-ACE' }, '');
answers = { page: good('bow.ace', 77) }; calls = [];
const before = JSON.stringify(env.db.sheets.map(x => x.data));
r = s.viewAsCall(admin, v.viewId, 'getTikTokProfile', [null, '', true]);
check('Viewing as an employee fetches and saves nothing', r.success && !r.profile && calls.length === 0 && before === JSON.stringify(env.db.sheets.map(x => x.data)));
get(bow);
check('Viewing as an employee shows the saved profile', s.viewAsCall(admin, v.viewId, 'getTikTokProfile', [null, '']).profile.followers === 77);

console.log(out.join('\n') + '\n\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
