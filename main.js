const { app, BrowserWindow, session, ipcMain, shell, Menu, clipboard, dialog } = require('electron');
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

function setupSessionHooks(ses) {
  ses.webRequest.onBeforeRequest({ urls: adBlockPatterns }, (details, callback) => {
    if (adblockEnabled) {
      if (mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send('ad-blocked');
      }
      callback({ cancel: true });
    } else {
      callback({ cancel: false });
    }
  });

  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = Object.assign({}, details.responseHeaders);
    delete headers['x-frame-options'];
    delete headers['X-Frame-Options'];
    delete headers['content-security-policy'];
    delete headers['Content-Security-Policy'];
    callback({ cancel: false, responseHeaders: headers });
  });

  ses.on('will-download', (event, item) => {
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
}

function attachContextMenu(contents) {
  contents.on('context-menu', (event, params) => {
    const template = [];

    if (params.selectionText && params.selectionText.trim().length > 0) {
      template.push({
        label: 'Копировать',
        accelerator: 'CmdOrCtrl+C',
        click: () => contents.copy()
      });
      template.push({
        label: 'Найти в интернете: «' + params.selectionText.slice(0, 22) + '»',
        click: () => {
          if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('open-search-query', params.selectionText.trim());
          }
        }
      });
      template.push({ type: 'separator' });
    }

    if (params.isEditable) {
      template.push({
        label: 'Вырезать',
        accelerator: 'CmdOrCtrl+X',
        enabled: params.editFlags.canCut,
        click: () => contents.cut()
      });
      template.push({
        label: 'Вставить',
        accelerator: 'CmdOrCtrl+V',
        enabled: params.editFlags.canPaste,
        click: () => contents.paste()
      });
      template.push({
        label: 'Выделить всё',
        accelerator: 'CmdOrCtrl+A',
        click: () => contents.selectAll()
      });
      template.push({ type: 'separator' });
    }

    if (params.linkURL) {
      template.push({
        label: 'Открыть ссылку в новой вкладке',
        click: () => {
          if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('open-new-tab', { url: params.linkURL, incognito: false });
          }
        }
      });
      template.push({
        label: 'Открыть в окне Инкогнито',
        click: () => {
          if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('open-new-tab', { url: params.linkURL, incognito: true });
          }
        }
      });
      template.push({
        label: 'Копировать адрес ссылки',
        click: () => clipboard.writeText(params.linkURL)
      });
      template.push({ type: 'separator' });
    }

    if (params.mediaType === 'image' && params.srcURL) {
      template.push({
        label: 'Открыть картинку в новой вкладке',
        click: () => {
          if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('open-new-tab', { url: params.srcURL, incognito: false });
          }
        }
      });
      template.push({
        label: 'Копировать адрес картинки',
        click: () => clipboard.writeText(params.srcURL)
      });
      template.push({
        label: 'Сохранить картинку как...',
        click: () => contents.downloadURL(params.srcURL)
      });
      template.push({ type: 'separator' });
    }

    if (params.mediaType === 'video') {
      template.push({
        label: 'Картинка в картинке (PiP)',
        click: () => {
          contents.executeJavaScript(`
            (function() {
              const vids = Array.from(document.querySelectorAll('video'));
              const v = vids.find(el => !el.paused && el.readyState >= 2) || vids[0];
              if (v) {
                if (document.pictureInPictureElement) document.exitPictureInPicture();
                else v.requestPictureInPicture();
              }
            })();
          `).catch(() => {});
        }
      });
      template.push({ type: 'separator' });
    }

    template.push({
      label: 'Назад',
      enabled: contents.canGoBack(),
      click: () => contents.goBack()
    });
    template.push({
      label: 'Вперёд',
      enabled: contents.canGoForward(),
      click: () => contents.goForward()
    });
    template.push({
      label: 'Перезагрузить страницу',
      accelerator: 'CmdOrCtrl+R',
      click: () => contents.reload()
    });
    template.push({ type: 'separator' });
    template.push({
      label: 'Сохранить страницу как...',
      click: async () => {
        const res = await dialog.showSaveDialog(mainWin, {
          defaultPath: 'page.html',
          filters: [{ name: 'HTML страница', extensions: ['html'] }]
        });
        if (!res.canceled && res.filePath) {
          contents.savePage(res.filePath, 'HTMLComplete').catch(() => {});
        }
      }
    });
    template.push({
      label: 'Просмотреть код элемента',
      click: () => contents.inspectElement(params.x, params.y)
    });

    const menu = Menu.buildFromTemplate(template);
    menu.popup({ window: mainWin });
  });
}

function createWindow() {
  mainWin = new BrowserWindow({
    width: 1340,
    height: 850,
    minWidth: 860,
    minHeight: 600,
    title: 'Feixi Browser 1.2',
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
  setupSessionHooks(session.defaultSession);

  const incognitoSession = session.fromPartition('feixi-incognito');
  setupSessionHooks(incognitoSession);

  app.on('web-contents-created', (event, contents) => {
    attachContextMenu(contents);

    // Перехватываем все ссылки с target="_blank" и window.open внутри webview,
    // чтобы не создавалось отдельное системное окно Electron поверх браузера
    if (contents.getType() === 'webview') {
      contents.setWindowOpenHandler((details) => {
        if (details.url && details.url !== 'about:blank') {
          const isIncognito = contents.session === incognitoSession;
          if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('open-new-tab', {
              url: details.url,
              incognito: isIncognito
            });
          }
        }
        return { action: 'deny' };
      });
    }
  });

  ipcMain.on('toggle-adblock', (event, enabled) => {
    adblockEnabled = Boolean(enabled);
  });

  ipcMain.on('clear-incognito-data', async () => {
    try {
      await incognitoSession.clearStorageData();
      await incognitoSession.clearCache();
    } catch (e) {}
  });

  ipcMain.handle('load-unpacked-extension', async () => {
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Выберите папку распакованного расширения Chrome (с manifest.json)',
      properties: ['openDirectory']
    });
    if (res.canceled || !res.filePaths.length) return { ok: false };
    try {
      const ext = await session.defaultSession.loadExtension(res.filePaths[0], { allowFileAccess: true });
      return { ok: true, id: ext.id, name: ext.name, version: ext.version, path: res.filePaths[0] };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcRendererHandler = null;
  ipcMain.handle('remove-unpacked-extension', async (event, extId) => {
    try {
      session.defaultSession.removeExtension(extId);
      return true;
    } catch (e) {
      return false;
    }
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
