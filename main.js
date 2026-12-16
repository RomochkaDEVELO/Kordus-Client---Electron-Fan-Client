const {
  app, BrowserWindow, Tray, Menu, Notification, shell, ipcMain, nativeImage, screen,
} = require('electron');
const path = require('path');
const fs = require('fs');

const HOME = 'https://kordusclient.com/';
const ICON = path.join(__dirname, 'icon.png');
const TOAST_W = 360;
const MODES = ['custom', 'system', 'both'];
const DEFAULTS = {
  names: [],               // What counts as a mention, e.g. "@nick"
  notifyMode: 'both',      // custom = popup only (no sound), system = Windows, both = both
  toastSeconds: 7,         // How long the popup stays visible
  onlyWhenUnfocused: true, // Do not notify while the window is focused
  sound: true,
  autostart: false,
  startHidden: false,      // Start minimized to the tray
  refreshMinutes: 0,       // 0 = do not refresh the page in the background
};

let win = null, settingsWin = null, toastWin = null, tray = null, refreshTimer = null;
let toastReady = false;
let toastQueue = [];
let settings = { ...DEFAULTS };
let unread = 0;
app.isQuitting = false;

// ---------- settings ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function sanitize(s = {}) {
  return {
    names: Array.isArray(s.names)
      ? s.names.map((x) => String(x).trim()).filter(Boolean).slice(0, 20)
      : [],
    notifyMode: MODES.includes(s.notifyMode) ? s.notifyMode : DEFAULTS.notifyMode,
    toastSeconds: Math.min(30, Math.max(2, parseInt(s.toastSeconds, 10) || DEFAULTS.toastSeconds)),
    onlyWhenUnfocused: !!s.onlyWhenUnfocused,
    sound: !!s.sound,
    autostart: !!s.autostart,
    startHidden: !!s.startHidden,
    refreshMinutes: Math.min(120, Math.max(0, parseInt(s.refreshMinutes, 10) || 0)),
  };
}

function loadSettings() {
  try {
    settings = sanitize({ ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) });
  } catch { settings = { ...DEFAULTS }; }
}

function applySettings() {
  // Launch at startup: Windows and macOS. Electron does not support this on Linux.
  app.setLoginItemSettings({
    openAtLogin: settings.autostart,
    args: settings.startHidden ? ['--hidden'] : [],
  });

  clearInterval(refreshTimer);
  refreshTimer = null;
  if (settings.refreshMinutes > 0) {
    // Refresh only while the window is hidden to avoid interrupting input
    refreshTimer = setInterval(() => {
      if (win && !win.isVisible()) win.webContents.reload();
    }, settings.refreshMinutes * 60 * 1000);
  }
  if (win) win.webContents.send('settings-changed', settings);
}

// ---------- windows ----------
function showWin() {
  if (!win) return;
  win.show();
  win.focus();
  unread = 0;
  updateTray();
}

function createWindow(startHidden) {
  win = new BrowserWindow({
    width: 1100,
    height: 800,
    show: false,
    title: 'Kordus Client (fan)',
    icon: ICON,
    autoHideMenuBar: true,
    webPreferences: {
      partition: 'persist:kordus',      // Persist the session (including Steam login)
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,      // Keep the page running while the window is hidden
    },
  });
  win.loadURL(HOME);
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });

  win.webContents.setWindowOpenHandler(({ url }) => {
    let host = '';
    try { host = new URL(url).hostname; } catch { return { action: 'deny' }; }
    if (host.endsWith('kordusclient.com') || host === 'steamcommunity.com') {
      return { action: 'allow' };
    }
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('focus', () => { unread = 0; updateTray(); });
  win.on('close', (e) => {
    if (!app.isQuitting) { e.preventDefault(); win.hide(); }
  });
}

function openSettings() {
  if (settingsWin) { settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 460,
    height: 680,
    resizable: false,
    title: 'Settings',
    icon: ICON,
    webPreferences: {
      preload: path.join(__dirname, 'settings-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.setMenu(null);
  settingsWin.loadFile(path.join(__dirname, 'settings.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
}

// ---------- toast popup (like Discord) ----------
function ensureToast() {
  if (toastWin && !toastWin.isDestroyed()) return toastWin;
  toastReady = false;
  toastWin = new BrowserWindow({
    width: TOAST_W,
    height: 10,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,     // Do not steal focus from other apps, such as a game
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'toast-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  toastWin.setAlwaysOnTop(true, 'screen-saver'); // Keep above other windows, including games
  toastWin.loadFile(path.join(__dirname, 'toast.html'));
  toastWin.webContents.once('did-finish-load', () => {
    toastReady = true;
    toastQueue.splice(0).forEach((p) => toastWin.webContents.send('toast', p));
  });
  toastWin.on('closed', () => { toastWin = null; toastReady = false; });
  return toastWin;
}

function showToast(title, body) {
  const w = ensureToast();
  const payload = { title, body, seconds: settings.toastSeconds };
  if (toastReady) w.webContents.send('toast', payload);
  else toastQueue.push(payload);
}

ipcMain.on('toast-size', (e, h) => {
  if (!toastWin || e.sender !== toastWin.webContents) return;
  const height = Math.max(0, Math.min(700, Math.round(Number(h) || 0)));
  if (height === 0) { toastWin.hide(); return; }
  // Show on the monitor currently containing the cursor
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const wa = display.workArea;
  toastWin.setBounds({
    x: wa.x + wa.width - TOAST_W - 4,
    y: wa.y + wa.height - height - 4,
    width: TOAST_W,
    height,
  });
  if (!toastWin.isVisible()) toastWin.showInactive();
});

ipcMain.on('toast-click', (e) => {
  if (!toastWin || e.sender !== toastWin.webContents) return;
  showWin();
});

// ---------- system tray ----------
function updateTray() {
  if (!tray) return;
  tray.setToolTip(unread > 0 ? `Kordus Client — mentions: ${unread}` : 'Kordus Client');
}

function createTray() {
  const img = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: showWin },
    { label: 'Reload page', click: () => win && win.webContents.reload() },
    { label: 'Settings…', click: openSettings },
    { label: 'Test notification', click: () => notify('Kordus Client', 'This is what notifications look like', true) },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
  tray.on('click', showWin);
  updateTray();
}

// ---------- notifications ----------
function notify(title, body, force = false) {
  const active = win && win.isVisible() && win.isFocused();
  if (!force && settings.onlyWhenUnfocused && active) return;

  const mode = settings.notifyMode;

  if (mode === 'custom' || mode === 'both') {
    showToast(title, body); // The popup is silent; system notifications provide sound
  }
  if ((mode === 'system' || mode === 'both') && Notification.isSupported()) {
    const n = new Notification({ title, body, icon: ICON, silent: !settings.sound });
    n.on('click', showWin);
    n.show();
  }

  if (!force) {
    unread += 1;
    updateTray();
    if (win && !win.isFocused()) win.flashFrame(true); // Flash the taskbar icon
  }
}

// ---------- IPC ----------
ipcMain.handle('get-settings', () => settings);

ipcMain.handle('set-settings', (e, s) => {
  if (!settingsWin || e.sender !== settingsWin.webContents) return settings;
  settings = sanitize(s);
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  applySettings();
  return settings;
});

ipcMain.on('test-notification', (e) => {
  if (!settingsWin || e.sender !== settingsWin.webContents) return;
  notify('Kordus Client', 'This is what notifications look like', true);
});

ipcMain.on('mention', (e, payload) => {
  if (!win || e.sender !== win.webContents) return;
  const text = String((payload && payload.text) || '').slice(0, 200);
  notify('Kordus: You were mentioned', text);
});

// ---------- startup ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWin);
  app.on('window-all-closed', () => { /* Keep running in the system tray */ });
  app.on('before-quit', () => { app.isQuitting = true; });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.fan.kordusclient'); // Required for Windows notifications
    loadSettings();
    createWindow(process.argv.includes('--hidden'));
    createTray();
    applySettings();
  });
}
