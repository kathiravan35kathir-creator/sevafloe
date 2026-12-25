// Maiyam Desk — main process
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, Menu, Tray, Notification, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const isPortable = !!process.env.PORTABLE_EXECUTABLE_DIR;
// Keep data next to the portable exe if possible (USB-friendly), else in userData.
function dataDir() {
  if (isPortable) {
    const d = path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'MaiyamDesk-Data');
    try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); return d; } catch (_) { /* fall through */ }
  }
  const d = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

let DATA_DIR, DATA_FILE, BACKUP_DIR;
let win, tray;
let quitting = false;
const prefs = { runInBackground: true }; // updated from renderer settings
const startHidden = process.argv.includes('--hidden');
const ICON = path.join(__dirname, 'renderer', 'icon.png');

function showWindow(route) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (route) win.webContents.send('nav', route);
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Maiyam Desk — நினைவூட்டல்கள் இயங்குகின்றன');
  const menu = Menu.buildFromTemplate([
    { label: 'Maiyam Desk திற', click: () => showWindow() },
    { label: 'நினைவூட்டல்கள்', click: () => showWindow('reminders') },
    { type: 'separator' },
    { label: 'முழுமையாக மூடு (Quit)', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => showWindow());
}

function setTrayCount(n) {
  if (!tray) return;
  tray.setToolTip(n ? `Maiyam Desk — ${n} நினைவூட்டல்கள் due` : 'Maiyam Desk — நினைவூட்டல்கள் இயங்குகின்றன');
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1040,
    minHeight: 640,
    backgroundColor: '#f5f3ee',
    title: 'Maiyam Desk',
    icon: ICON,
    show: !startHidden,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false, // keep the reminder checker running while hidden in the tray
    },
  });
  Menu.setApplicationMenu(null);
  win.on('close', (e) => {
    if (!quitting && prefs.runInBackground) {
      e.preventDefault();
      win.hide();
      if (!prefs.trayHintShown && Notification.isSupported()) {
        prefs.trayHintShown = true;
        new Notification({ title: 'Maiyam Desk பின்னணியில் இயங்குகிறது', body: 'Due date நினைவூட்டல்கள் தொடர்ந்து வரும். முழுமையாக மூட tray icon → Quit.', icon: ICON }).show();
      }
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
  });
}

// ---------- data persistence ----------
function readData() {
  try {
    if (fs.existsSync(DATA_FILE)) return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (err) {
    // Corrupt main file: try the newest backup.
    const files = fs.existsSync(BACKUP_DIR) ? fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.json')).sort().reverse() : [];
    for (const f of files) {
      try { return JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, f), 'utf8')); } catch (_) { /* next */ }
    }
  }
  return null;
}

function dailyBackup() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 10);
    const target = path.join(BACKUP_DIR, `auto-${stamp}.json`);
    if (!fs.existsSync(target)) fs.copyFileSync(DATA_FILE, target);
    const autos = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith('auto-')).sort();
    while (autos.length > 14) fs.unlinkSync(path.join(BACKUP_DIR, autos.shift()));
  } catch (_) { /* ignore */ }
}

function writeData(obj) {
  dailyBackup();
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
  return true;
}

ipcMain.handle('db:load', () => readData());
ipcMain.handle('db:save', (_e, obj) => writeData(obj));
ipcMain.handle('db:info', () => ({ dataDir: DATA_DIR, file: DATA_FILE, portable: isPortable, version: app.getVersion() }));

ipcMain.handle('db:export', async (_e, obj) => {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Backup save',
    defaultPath: `MaiyamDesk-backup-${stamp}.json`,
    filters: [{ name: 'Maiyam Desk backup', extensions: ['json'] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 1), 'utf8');
  return filePath;
});

ipcMain.handle('db:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Backup restore',
    filters: [{ name: 'Maiyam Desk backup', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return null;
  return JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
});

ipcMain.handle('file:saveText', async (_e, { name, text, ext }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, '\ufeff' + text, 'utf8');
  return filePath;
});

ipcMain.handle('file:pickImage', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }], properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return null;
  const buf = fs.readFileSync(filePaths[0]);
  if (buf.length > 600 * 1024) return { error: 'Logo 600KB-க்கு குறைவாக இருக்க வேண்டும்' };
  const ext = path.extname(filePaths[0]).slice(1).toLowerCase().replace('jpg', 'jpeg');
  return { dataUrl: `data:image/${ext};base64,${buf.toString('base64')}` };
});

// ---------- secrets (portal passwords) ----------
ipcMain.handle('secret:encrypt', (_e, text) => {
  if (!text) return '';
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(text).toString('base64');
  return 'b64:' + Buffer.from(text, 'utf8').toString('base64');
});
ipcMain.handle('secret:decrypt', (_e, blob) => {
  if (!blob) return '';
  try {
    if (blob.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(blob.slice(4), 'base64'));
    if (blob.startsWith('b64:')) return Buffer.from(blob.slice(4), 'base64').toString('utf8');
  } catch (_) { return null; }
  return blob;
});

// ---------- reminders: notifications, background, auto-start ----------
const liveNotes = new Set(); // keep references so Windows click events still fire
ipcMain.handle('notify', (_e, { title, body, route, urgent }) => {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title, body, icon: ICON, urgency: urgent ? 'critical' : 'normal', timeoutType: urgent ? 'never' : 'default' });
  liveNotes.add(n);
  n.on('click', () => { showWindow(route || 'reminders'); liveNotes.delete(n); });
  n.on('close', () => liveNotes.delete(n));
  n.show();
  if (urgent && win && !win.isFocused()) win.flashFrame(true);
  return true;
});
ipcMain.handle('reminder:count', (_e, n) => { setTrayCount(n); if (win) win.setOverlayIcon(null, ''); return true; });
ipcMain.handle('prefs:set', (_e, p) => {
  Object.assign(prefs, p);
  if ('autoStart' in p) {
    const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    try { app.setLoginItemSettings({ openAtLogin: !!p.autoStart, path: exe, args: ['--hidden'] }); } catch (_) { /* ignore */ }
  }
  return true;
});

// ---------- misc ----------
ipcMain.handle('shell:open', (_e, url) => {
  if (/^(https?:|mailto:|tel:)/i.test(url)) return shell.openExternal(url);
  return false;
});
ipcMain.handle('shell:showData', () => shell.openPath(DATA_DIR));

ipcMain.handle('print:pdf', async (_e, { name, pageSize, landscape }) => {
  const pdf = await win.webContents.printToPDF({ pageSize: pageSize || 'A4', landscape: !!landscape, printBackground: true, margins: { marginType: 'none' } });
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: name || 'receipt.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, pdf);
  return filePath;
});
ipcMain.handle('print:dialog', () => new Promise((resolve) => {
  win.webContents.print({ printBackground: true }, (ok, reason) => resolve({ ok, reason }));
}));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(() => {
    app.setAppUserModelId('in.maiyamdesk.app'); // required for Windows toast notifications
    DATA_DIR = dataDir();
    DATA_FILE = path.join(DATA_DIR, 'maiyam-data.json');
    BACKUP_DIR = path.join(DATA_DIR, 'backups');
    createWindow();
    createTray();
  });
  app.on('window-all-closed', () => app.quit());
}
