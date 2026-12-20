// Desktop auto-update.
// Windows: electron-updater downloads the new installer from the latest GitHub release in the
// background and installs it when the user restarts (or quits) the app.
// macOS: the app is not code-signed, so macOS will not let it replace itself; instead it checks
// the latest GitHub release and offers to download the new .dmg.
const { app, dialog, shell, net, BrowserWindow } = require('electron');

const REPO = 'ameen2547/ACE-ATD_PORTRAL';
const FEED_URL = 'https://github.com/' + REPO + '/releases/latest/download';
const MAC_DMG_URL = FEED_URL + '/ACE-Work-Attendance.dmg';
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

let autoUpdater = null;
let manualCheck = false;
let downloadedVersion = '';
let statusListener = () => {};

const win = () => BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
const showBox = (opts) => (win() ? dialog.showMessageBox(win(), opts) : dialog.showMessageBox(opts));

function compareVersions(a, b) {
  const pa = String(a || '0').replace(/^[^\d]*/, '').split('.').map(Number);
  const pb = String(b || '0').replace(/^[^\d]*/, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function setStatus(text) { try { statusListener(text); } catch (e) {} }

function promptRestart(version) {
  showBox({
    type: 'info', buttons: ['รีสตาร์ทและอัปเดตเลย', 'ภายหลัง'], defaultId: 0, cancelId: 1,
    title: 'อัปเดตพร้อมติดตั้ง',
    message: 'ดาวน์โหลด ACE WORK ATTENDANCE เวอร์ชัน ' + version + ' เรียบร้อยแล้ว',
    detail: 'กดรีสตาร์ทเพื่อติดตั้งตอนนี้ (ใช้เวลาไม่กี่วินาที) หรือเลือกภายหลัง ระบบจะติดตั้งให้เองตอนปิดโปรแกรม'
  }).then(({ response }) => { if (response === 0) setImmediate(() => autoUpdater.quitAndInstall(false, true)); });
}

function setupWindowsUpdater() {
  try { autoUpdater = require('electron-updater').autoUpdater; } catch (e) { return false; }
  autoUpdater.setFeedURL({ provider: 'generic', url: FEED_URL });
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => setStatus('กำลังตรวจหาอัปเดต...'));
  autoUpdater.on('update-not-available', () => {
    setStatus('เป็นเวอร์ชันล่าสุดแล้ว');
    if (manualCheck) showBox({ type: 'info', title: 'ตรวจหาอัปเดต', message: 'คุณใช้เวอร์ชันล่าสุดแล้ว (' + app.getVersion() + ')' });
    manualCheck = false;
  });
  autoUpdater.on('update-available', (info) => {
    setStatus('กำลังดาวน์โหลดเวอร์ชัน ' + info.version + '...');
    if (manualCheck) showBox({ type: 'info', title: 'พบเวอร์ชันใหม่', message: 'พบเวอร์ชัน ' + info.version + ' กำลังดาวน์โหลดอยู่เบื้องหลัง', detail: 'ใช้งานต่อได้ตามปกติ เมื่อดาวน์โหลดเสร็จจะถามให้รีสตาร์ท' });
    manualCheck = false;
  });
  autoUpdater.on('download-progress', (p) => setStatus('กำลังดาวน์โหลดอัปเดต ' + Math.round(p.percent || 0) + '%'));
  autoUpdater.on('update-downloaded', (info) => {
    downloadedVersion = info.version;
    setStatus('อัปเดต ' + info.version + ' พร้อมติดตั้ง');
    promptRestart(info.version);
  });
  autoUpdater.on('error', (err) => {
    setStatus('');
    if (manualCheck) showBox({ type: 'warning', title: 'ตรวจหาอัปเดตไม่สำเร็จ', message: 'ตรวจหาอัปเดตไม่สำเร็จ ลองใหม่อีกครั้งภายหลัง', detail: String(err && err.message || err).slice(0, 300) });
    manualCheck = false;
  });
  return true;
}

async function checkMac() {
  setStatus('กำลังตรวจหาอัปเดต...');
  try {
    const res = await net.fetch('https://api.github.com/repos/' + REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ACE-Work-Attendance' } });
    if (!res.ok) throw new Error('GitHub ' + res.status);
    const rel = await res.json();
    const latest = String(rel.tag_name || '').replace(/^[^\d]*/, '');
    if (!latest || compareVersions(latest, app.getVersion()) <= 0) {
      setStatus('เป็นเวอร์ชันล่าสุดแล้ว');
      if (manualCheck) showBox({ type: 'info', title: 'ตรวจหาอัปเดต', message: 'คุณใช้เวอร์ชันล่าสุดแล้ว (' + app.getVersion() + ')' });
      return;
    }
    const dmg = (rel.assets || []).find((a) => /\.dmg$/i.test(a.name));
    setStatus('มีเวอร์ชันใหม่ ' + latest);
    const { response } = await showBox({
      type: 'info', buttons: ['ดาวน์โหลดเวอร์ชันใหม่', 'ภายหลัง'], defaultId: 0, cancelId: 1,
      title: 'มีเวอร์ชันใหม่', message: 'ACE WORK ATTENDANCE เวอร์ชัน ' + latest + ' พร้อมแล้ว (ตอนนี้ใช้ ' + app.getVersion() + ')',
      detail: 'ดาวน์โหลดไฟล์ .dmg แล้วลากแอปไปวางทับใน Applications ข้อมูลการเข้าสู่ระบบยังอยู่ครบ'
    });
    if (response === 0) shell.openExternal(dmg ? dmg.browser_download_url : MAC_DMG_URL);
  } catch (err) {
    setStatus('');
    if (manualCheck) showBox({ type: 'warning', title: 'ตรวจหาอัปเดตไม่สำเร็จ', message: 'ตรวจหาอัปเดตไม่สำเร็จ ลองใหม่อีกครั้งภายหลัง', detail: String(err && err.message || err).slice(0, 300) });
  } finally { manualCheck = false; }
}

function check(manual) {
  if (!app.isPackaged) {
    if (manual) showBox({ type: 'info', title: 'ตรวจหาอัปเดต', message: 'โหมดทดสอบ (ยังไม่ได้ติดตั้ง) ไม่ตรวจหาอัปเดต' });
    return;
  }
  manualCheck = !!manual;
  if (downloadedVersion && manual) { promptRestart(downloadedVersion); manualCheck = false; return; }
  if (process.platform === 'darwin') { checkMac(); return; }
  if (autoUpdater) autoUpdater.checkForUpdates().catch(() => {});
}

function init(onStatus) {
  if (onStatus) statusListener = onStatus;
  if (process.platform !== 'darwin') setupWindowsUpdater();
  setTimeout(() => check(false), 15000);
  setInterval(() => check(false), CHECK_EVERY_MS);
}

module.exports = { init, check, compareVersions };
