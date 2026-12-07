const { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, Tray } = require('electron');
const path = require('node:path');

const SERVER_URL = process.env.TANDEM_DESKTOP_URL || 'http://127.0.0.1:5180';

let mainWindow = null;
let hudWindow = null;
let tray = null;

async function triggerKillSwitch(reason = 'desktop_global_hotkey') {
  try {
    await fetch(`${SERVER_URL}/api/tools/kill-switch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ active: true, reason }),
    });
  } catch (err) {
    console.error('Kill switch request failed:', err);
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'Tandem — Autonomous Avatar & Computer-Use Workspace',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(SERVER_URL);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function toggleAmbientHud() {
  if (hudWindow) {
    hudWindow.close();
    hudWindow = null;
    return false;
  }
  hudWindow = new BrowserWindow({
    width: 380,
    height: 290,
    alwaysOnTop: true,
    frame: true,
    resizable: true,
    title: 'Tandem Ambient HUD',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  hudWindow.loadURL(`${SERVER_URL}/?mode=ambient_hud`);
  hudWindow.on('closed', () => {
    hudWindow = null;
  });
  return true;
}

function setupTray() {
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open Tandem Workspace',
      click: () => {
        if (mainWindow) mainWindow.show();
        else createMainWindow();
      },
    },
    {
      label: 'Toggle Ambient HUD Overlay',
      click: () => toggleAmbientHud(),
    },
    { type: 'separator' },
    {
      label: 'Emergency Kill Switch (Ctrl+Shift+K)',
      click: () => void triggerKillSwitch('desktop_tray_menu'),
    },
    { type: 'separator' },
    { label: 'Quit Tandem', click: () => app.quit() },
  ]);
  tray.setToolTip('Tandem Desktop Agent Platform');
  tray.setContextMenu(contextMenu);
}

app.whenReady().then(() => {
  createMainWindow();
  setupTray();

  globalShortcut.register('CommandOrControl+Shift+K', () => {
    void triggerKillSwitch('desktop_global_hotkey');
  });

  ipcMain.handle('tandem:toggle-hud', () => toggleAmbientHud());
  ipcMain.handle('tandem:kill-switch', async (_event, reason) => {
    await triggerKillSwitch(reason || 'desktop_ipc');
    return true;
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
