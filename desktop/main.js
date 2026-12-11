// ACE Content Portal desktop wrapper: opens the Apps Script web app in its own window.
const { app, BrowserWindow, shell, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const APP_URL = String(process.env.ACE_APP_URL || config.appUrl || '').trim();

// Hosts the web app itself needs (Apps Script runs inside a googleusercontent iframe).
const INTERNAL_HOSTS = [/(^|\.)script\.google\.com$/, /(^|\.)googleusercontent\.com$/, /(^|\.)accounts\.google\.com$/, /(^|\.)google\.com$/];
const isInternal = (url) => {
  try { const u = new URL(url); return u.protocol === 'about:' || u.protocol === 'blob:' || (u.protocol === 'https:' && INTERNAL_HOSTS.some((re) => re.test(u.hostname))); }
  catch (e) { return false; }
};

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366, height: 860, minWidth: 900, minHeight: 600,
    title: 'ACE Content Portal',
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#0f0e17',
    autoHideMenuBar: true,
    webPreferences: { partition: 'persist:ace', contextIsolation: true, sandbox: true, nodeIntegration: false }
  });

  // Reports open in a blank pop-up that the page fills in; keep those inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank' || isInternal(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 1200, height: 860, autoHideMenuBar: true, icon: path.join(__dirname, 'build', 'icon.png'), webPreferences: { partition: 'persist:ace', contextIsolation: true, sandbox: true } } };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isInternal(url)) { event.preventDefault(); shell.openExternal(url); }
  });

  if (!APP_URL) {
    dialog.showErrorBox('ACE Content Portal', 'ยังไม่ได้ตั้งค่าลิงก์ระบบ (appUrl) ในไฟล์ config.json');
    app.quit();
    return;
  }
  mainWindow.loadURL(APP_URL);
  mainWindow.on('closed', () => { mainWindow = null; });
}

const template = [
  ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
  { label: 'ไฟล์', submenu: [{ label: 'โหลดหน้าใหม่', accelerator: 'CmdOrCtrl+R', click: () => mainWindow && mainWindow.reload() }, { type: 'separator' }, process.platform === 'darwin' ? { role: 'close' } : { role: 'quit', label: 'ออก' }] },
  { role: 'editMenu', label: 'แก้ไข' },
  { label: 'มุมมอง', submenu: [{ role: 'zoomIn', label: 'ขยาย' }, { role: 'zoomOut', label: 'ย่อ' }, { role: 'resetZoom', label: 'ขนาดปกติ' }, { type: 'separator' }, { role: 'togglefullscreen', label: 'เต็มจอ' }] },
  { role: 'windowMenu', label: 'หน้าต่าง' }
];

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
