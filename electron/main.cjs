const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

const isWindows = process.platform === 'win32';
const appTitle = 'TaskFlow';

if (isWindows) {
  app.setAppUserModelId('com.taskflow.personal');
}

function getStartupState() {
  if (!app.isPackaged || !isWindows) {
    return { available: false, enabled: false };
  }

  const { openAtLogin } = app.getLoginItemSettings({
    path: app.getPath('exe')
  });
  return { available: true, enabled: openAtLogin };
}

ipcMain.handle('taskflow:get-startup-state', getStartupState);

ipcMain.handle('taskflow:set-startup', (_event, enabled) => {
  if (typeof enabled !== 'boolean') {
    throw new TypeError('Giá trị tự khởi động không hợp lệ.');
  }
  if (!app.isPackaged || !isWindows) {
    throw new Error('Tùy chọn này chỉ dùng được trong bản cài Windows.');
  }

  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: app.getPath('exe')
  });
  return getStartupState();
});

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 360,
    minHeight: 560,
    title: appTitle,
    icon: path.join(__dirname, '..', 'assets', 'logo.ico'),
    frame: true,
    backgroundColor: '#EDF7FF',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.on('page-title-updated', event => {
    event.preventDefault();
    mainWindow.setTitle(appTitle);
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadFile(path.join(__dirname, '..', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
