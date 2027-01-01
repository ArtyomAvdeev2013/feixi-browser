const { app, BrowserWindow, session, ipcMain, shell, Menu, clipboard, dialog } = require('electron');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const EXT_DIR = path.join(app.getPath('userData'), 'feixi-extensions');

function loadSavedChromeExtensions() {
    if (!fs.existsSync(EXT_DIR)) return;
    fs.readdirSync(EXT_DIR).forEach(folder => {
        const fullPath = path.join(EXT_DIR, folder);
        if (fs.existsSync(path.join(fullPath, 'manifest.json'))) {
            session.defaultSession.loadExtension(fullPath, { allowFileAccess: true }).catch(() => {});
        }
    });
}
const path = require('path');

let mainWin = null;
let adblockEnabled = true;

const CHROME_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 FeixiBrowser/1.4';
const SEC_CH_UA = '"Chromium";v="130", "Google Chrome";v="130", "FeixiBrowser";v="1.4"';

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
  ses.setUserAgent(CHROME_USER_AGENT);

  // Полная маскировка заголовков Client Hints под обычный Google Chrome
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = Object.assign({}, details.requestHeaders);
    headers['User-Agent'] = CHROME_USER_AGENT;
    headers['Sec-CH-UA'] = SEC_CH_UA;
    headers['Sec-CH-UA-Mobile'] = '?0';
    headers['Sec-CH-UA-Platform'] = '"Windows"';
    callback({ cancel: false, requestHeaders: headers });
  });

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
    title: 'Feixi Browser 1.4',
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
  app.userAgentFallback = CHROME_USER_AGENT;

  setupSessionHooks(session.defaultSession);

  const incognitoSession = session.fromPartition('feixi-incognito');
  setupSessionHooks(incognitoSession);

  app.on('web-contents-created', (event, contents) => {
    attachContextMenu(contents);

    if (contents.getType() === 'webview') {
      contents.setUserAgent(CHROME_USER_AGENT);

      contents.setWindowOpenHandler(({ url }) => {
        const isIncognito = contents.session === incognitoSession;

        if (url && url !== 'about:blank' && !url.startsWith('javascript:')) {
          if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('open-new-tab', {
              url: url,
              incognito: isIncognito
            });
          }
          return { action: 'deny' };
        }

        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            show: false,
            width: 10,
            height: 10,
            skipTaskbar: true,
            webPreferences: {
              session: contents.session
            }
          }
        };
      });

      contents.on('did-create-window', (childWin) => {
        const isIncognito = contents.session === incognitoSession;
        let handled = false;

        const handleRedirect = (targetUrl) => {
          if (handled) return;
          if (targetUrl && targetUrl !== 'about:blank' && !targetUrl.startsWith('javascript:')) {
            handled = true;
            if (mainWin && !mainWin.isDestroyed()) {
              mainWin.webContents.send('open-new-tab', {
                url: targetUrl,
                incognito: isIncognito
              });
            }
            if (!childWin.isDestroyed()) {
              childWin.close();
            }
          }
        };

        childWin.webContents.on('will-redirect', (e, url) => handleRedirect(url));
        childWin.webContents.on('will-navigate', (e, url) => handleRedirect(url));
        childWin.webContents.on('did-navigate', (e, url) => handleRedirect(url));

        setTimeout(() => {
          if (!childWin.isDestroyed()) {
            childWin.close();
          }
        }, 5000);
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
  ipcMain.handle('install-chrome-store-ext', async (event, rawInput) => {
    try {
        const match = rawInput.match(/([a-p]{32})/i);
        if (!match) return { ok: false, error: 'Не найден ID расширения в ссылке' };
        const extId = match[1].toLowerCase();
        const crxUrl = 'https://clients2.' + 'https://google.com' + extId + '%26uc';

        const downloadBuffer = (url) => new Promise((resolve, reject) => {
            https.get(url, (res) => {
                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                    return resolve(downloadBuffer(res.headers.location));
                }
                if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
                const chunks = new Array();
                res.on('data', c => chunks.push(c));
                res.on('end', () => resolve(Buffer.concat(chunks)));
            }).on('error', reject);
        });

        const buf = await downloadBuffer(crxUrl);
        const zipStart = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
        if (zipStart === -1) return { ok: false, error: 'Не удалось извлечь архив CRX' };

        fs.mkdirSync(EXT_DIR, { recursive: true });
        const zipPath = path.join(EXT_DIR, extId + '.zip');
        const targetDir = path.join(EXT_DIR, extId);
        if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true, force: true });

        fs.writeFileSync(zipPath, buf.subarray(zipStart));
        execSync(`powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${targetDir}' -Force"`);
        fs.unlinkSync(zipPath);

        const ext = await session.defaultSession.loadExtension(targetDir, { allowFileAccess: true });
        return { ok: true, id: ext.id, name: ext.name, version: ext.version };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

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
loadSavedChromeExtensions();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
