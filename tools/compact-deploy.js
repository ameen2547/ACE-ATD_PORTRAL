/* Writes compact copies of the Apps Script files to dist/ for pasting into the editor.
   The editor refuses to save once the whole project passes about 1.6 MB, so the deploy copy drops
   indentation, trailing spaces, blank lines and (in .gs files) lines that are only a // comment.
   Code is not otherwise changed. The readable source in the repository stays the reference.
   Run:  node tools/compact-deploy.js   then deploy the files in dist/. */
const fs = require('fs'); const path = require('path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist');
const FILES = ['Code.gs', 'Index.html', 'AceHub.gs', 'AceHubUI.html', 'AceSchedule.gs', 'AceScheduleUI.html', 'AceWork.gs', 'AceWorkUI.html', 'AcePay.gs', 'AcePayUI.html', 'AceLine.gs', 'AceOps.gs', 'AceApply.gs', 'AceShortLink.gs', 'AceDataSync.gs', 'AceConnectEdit.gs', 'AceHr.gs', 'AceHrDesk.gs'];
function compact(name, text) {
  const gs = /\.gs$/.test(name);
  const lines = text.replace(/^\uFEFF/, '').split('\n');
  const kept = [];
  let inPre = false;
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (!gs && /<(pre|textarea)\b/i.test(line) && !/<\/(pre|textarea)>/i.test(line)) { inPre = true; kept.push(line); continue; }
    if (inPre) { kept.push(line); if (/<\/(pre|textarea)>/i.test(line)) inPre = false; continue; }
    const t = line.trim();
    if (!t) continue;
    if (gs && t.startsWith('//')) continue;
    kept.push(t);
  }
  return kept.join('\n') + '\n';
}
fs.mkdirSync(out, { recursive: true });
let before = 0, after = 0;
for (const f of FILES) {
  const p = path.join(root, f);
  if (!fs.existsSync(p)) continue;
  const src = fs.readFileSync(p, 'utf8');
  const c = compact(f, src);
  fs.writeFileSync(path.join(out, f), c);
  before += Buffer.byteLength(src); after += Buffer.byteLength(c);
}
for (const f of ['version.json', 'appsscript.json']) if (fs.existsSync(path.join(root, f))) fs.copyFileSync(path.join(root, f), path.join(out, f));
console.log('bytes', before, '→', after, '(saved ' + (before - after) + ')');
