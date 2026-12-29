const { app, BrowserWindow, session, ipcMain, shell } = require('electron');
const path = require('path');

let mainWin = null;
let adblockEnabled = true;

const adBlockPatterns = [
  '*://*.doubleclick.net/*',
  '*://*.googlesyndication.com/*',
  '*://*.googleadservices.com/*',
  '*://*.google-analytics.com/*',
  '*://*.adnxs.com/*',
  '*://*.adsafeprotected.com/*',
  '*://*.taboola.com/*',
  '*://*.outbrain.com/*',
  '*://*.criteo.com/*',
  '*://*.pubmatic.com/*',
  '*://*.rubiconproject.com/*',
  '*://*.openx.net/*',
  '*://*.moatads.com/*',
  '*://*.popads.net/*',
  '*://*.propellerads.com/*',
  '*://an.yandex.ru/*',
  '*://ads.adfox.ru/*',
  '*://bs.yandex.ru/*',
  '*://mc.yandex.ru/watch/*'
];

function createWindow() {
  mainWin = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 850,
    minHeight: 600,
    title: 'Feixi Browser 1.1',
    icon: path.join(__dirname, 'icon.ico'),
    backgroundColor: '#121212',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webviewTag: true
    }
  });

  mainWin.loadFile('index.html');
}

app.whenReady().then(() => {
  // Блокировщик рекламы и трекеров
  session.defaultSession.webRequest.onBeforeRequest({ urls: adBlockPatterns }, (details, callback) => {
    if (adblockEnabled) {
      if (mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send('ad-blocked');
      }
      callback({ cancel: true });
    } else {
      callback({ cancel: false });
    }
  });

  // Снимаем ограничения X-Frame-Options / CSP для корректной загрузки любых сайтов
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = Object.assign({}, details.responseHeaders);
    delete headers['x-frame-options'];
    delete headers['X-Frame-Options'];
    delete headers['content-security-policy'];
    delete headers['Content-Security-Policy'];
    callback({ cancel: false, responseHeaders: headers });
  });

  // Менеджер загрузок
  session.defaultSession.on('will-download', (event, item) => {
    const id = Date.now().toString() + Math.random().toString(36).slice(2, 6);
    const filename = item.getFilename();
    const totalBytes = item.getTotalBytes();

    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('download-started', {
        id,
        filename,
        totalBytes,
        savePath: item.getSavePath()
      });
    }

    item.on('updated', (event, state) => {
      if (mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send('download-progress', {
          id,
          state,
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          savePath: item.getSavePath()
        });
      }
    });

    item.once('done', (event, state) => {
      if (mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send('download-done', {
          id,
          state,
          savePath: item.getSavePath()
        });
      }
    });
  });

  ipcMain.on('toggle-adblock', (event, enabled) => {
    adblockEnabled = Boolean(enabled);
  });

  ipcMain.on('open-file-location', (event, filePath) => {
    if (filePath) {
      shell.showItemInFolder(filePath);
    } else {
      shell.openPath(app.getPath('downloads'));
    }
  });

  ipcMain.on('toggle-fullscreen', () => {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.setFullScreen(!mainWin.isFullScreen());
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
