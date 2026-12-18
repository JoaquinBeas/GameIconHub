'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage, protocol, net } = require('electron');

const { JsonStore } = require('./store');
const { ShortcutManager, ACTIONS } = require('./shortcuts');
const { SteamIconResolver } = require('./steam/icons');
const { searchGames, parseAppRef } = require('./steam/search');
const { findSteamPath, listInstalledGames } = require('./steam/library');
const { imageBufferToIco } = require('./image');
const { isAppId } = require('./names');

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'ico', 'bmp'];

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

protocol.registerSchemesAsPrivileged([{ scheme: 'gih', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win = null;
let store;
let shortcuts;
let icons;
let steamPath = null;
const approvedPaths = new Set(); // rutas elegidas por el usuario en diálogos nativos

const userDir = () => app.getPath('userData');
const iconsDir = () => path.join(userDir(), 'icons');

// ---------------------------------------------------------------- imágenes

const imageToIco = (buf) => imageBufferToIco(buf, nativeImage);

/**
 * Guarda el icono de la medalla con un nombre nuevo cada vez: Windows cachea
 * los iconos por ruta, así que sobrescribir el mismo archivo no se vería.
 */
function setMedalIcon(medal, ico) {
  fs.mkdirSync(iconsDir(), { recursive: true });
  const file = path.join(iconsDir(), `${medal.id}-${Date.now().toString(36)}.ico`);
  fs.writeFileSync(file, ico);
  const old = medal.iconFile;
  medal.iconFile = file;
  if (old && old !== file && path.dirname(old) === iconsDir()) {
    fs.rm(old, { force: true }, () => {});
  }
}

// ---------------------------------------------------------------- medallas

function publicMedal(m) {
  let version = 0;
  try {
    version = Math.round(fs.statSync(m.iconFile).mtimeMs);
  } catch {
    /* icono perdido */
  }
  return {
    id: m.id,
    kind: m.kind,
    appid: m.appid || null,
    name: m.name,
    action: m.action,
    target: m.target || null,
    lowRes: Boolean(m.lowRes),
    createdAt: m.createdAt,
    onDesktop: shortcuts.exists(m),
    iconUrl: `gih://icon/${encodeURIComponent(m.id)}?v=${version}`,
  };
}

function requireMedal(id) {
  const m = store.getMedal(String(id));
  if (!m) throw new Error('NOT_FOUND');
  return m;
}

function cleanName(name) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!n) throw new Error('EMPTY_NAME');
  return n;
}

function requireApproved(p) {
  if (!p || !approvedPaths.has(p) || !fs.existsSync(p)) throw new Error('PATH_NOT_ALLOWED');
  return p;
}

async function createSteamMedal({ appid, name, action }) {
  if (!isAppId(appid)) throw new Error('BAD_APPID');
  if (!['play', 'store', 'icon'].includes(action)) action = 'play';

  const existing = store.medals.find((m) => m.kind === 'steam' && m.appid === String(appid));
  const { ico, lowRes, name: steamName } = await icons.fetchIcon(String(appid));
  const medal = existing || {
    id: crypto.randomUUID(),
    kind: 'steam',
    appid: String(appid),
    createdAt: new Date().toISOString(),
  };
  medal.name = cleanName(name || steamName || `Steam ${appid}`);
  medal.action = action;
  medal.lowRes = lowRes;
  setMedalIcon(medal, ico);
  if (existing) shortcuts.remove(medal); // evita duplicados si cambia el nombre
  medal.shortcutFile = shortcuts.create(medal);
  store.upsertMedal(medal);
  return publicMedal(medal);
}

function createCustomMedal({ name, imagePath, action, targetPath }) {
  const ico = imageToIco(fs.readFileSync(requireApproved(imagePath)));
  const medal = {
    id: crypto.randomUUID(),
    kind: 'custom',
    name: cleanName(name),
    action: action === 'file' ? 'file' : 'icon',
    createdAt: new Date().toISOString(),
  };
  if (medal.action === 'file') medal.target = requireApproved(targetPath);
  setMedalIcon(medal, ico);
  medal.shortcutFile = shortcuts.create(medal);
  store.upsertMedal(medal);
  return publicMedal(medal);
}

// ---------------------------------------------------------------- IPC

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!win || event.sender !== win.webContents) throw new Error('FORBIDDEN');
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      console.error(`[${channel}]`, err);
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  });
}

function registerIpc() {
  handle('app:info', async () => ({
    lang: store.getSetting('lang') || (app.getLocale().toLowerCase().startsWith('es') ? 'es' : 'en'),
    steamFound: Boolean(steamPath),
    platform: process.platform,
    version: app.getVersion(),
  }));
  handle('app:setLang', (lang) => store.setSetting('lang', lang === 'en' ? 'en' : 'es'));

  handle('win:minimize', () => win.minimize());
  handle('win:toggleMaximize', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
  handle('win:close', () => win.close());

  handle('steam:search', async (term) => {
    // Enlace o número de juego: se resuelve directamente (vale para juegos retirados de la tienda).
    const ref = parseAppRef(term);
    if (ref) {
      const info = (await icons.getAppInfo([ref]))[ref];
      return info && info.name ? [{ appid: ref, name: info.name, capsule: null }] : [];
    }
    return searchGames(term, { fetchImpl: net.fetch, lang: store.getSetting('lang') || 'es' });
  });
  handle('steam:installed', async () => {
    steamPath = steamPath || (await findSteamPath());
    return listInstalledGames(steamPath);
  });
  handle('steam:previews', async (appids) => {
    const ids = (Array.isArray(appids) ? appids : []).map(String).filter(isAppId).slice(0, 200);
    const info = await icons.getAppInfo(ids);
    const out = {};
    for (const id of ids) out[id] = icons.previewUrl(id, info[id]);
    return out;
  });

  handle('medals:list', () => store.medals.map(publicMedal));
  handle('medals:createSteam', (opts) => createSteamMedal(opts || {}));
  handle('medals:createCustom', (opts) => createCustomMedal(opts || {}));
  handle('medals:toDesktop', (id) => {
    const m = requireMedal(id);
    m.shortcutFile = shortcuts.create(m);
    store.upsertMedal(m);
    return publicMedal(m);
  });
  handle('medals:removeFromDesktop', (id) => {
    const m = requireMedal(id);
    shortcuts.remove(m);
    return publicMedal(m);
  });
  handle('medals:update', (id, changes = {}) => {
    const m = requireMedal(id);
    const wasOnDesktop = shortcuts.exists(m);
    if (changes.name !== undefined) m.name = cleanName(changes.name);
    if (changes.action !== undefined && ACTIONS.includes(changes.action)) {
      if (m.kind === 'steam' && changes.action !== 'file') m.action = changes.action;
      if (m.kind === 'custom' && changes.action === 'icon') {
        m.action = 'icon';
        delete m.target;
      }
      if (m.kind === 'custom' && changes.action === 'file' && changes.targetPath) {
        m.action = 'file';
        m.target = requireApproved(changes.targetPath);
      }
    }
    if (changes.imagePath) {
      setMedalIcon(m, imageToIco(fs.readFileSync(requireApproved(changes.imagePath))));
      m.lowRes = false;
    }
    if (wasOnDesktop) {
      shortcuts.remove(m);
      m.shortcutFile = shortcuts.create(m);
    }
    store.upsertMedal(m);
    return publicMedal(m);
  });
  handle('medals:delete', (id) => {
    const m = requireMedal(id);
    shortcuts.remove(m);
    try {
      if (path.dirname(m.iconFile) === iconsDir()) fs.unlinkSync(m.iconFile);
    } catch {
      /* ya no existía */
    }
    store.removeMedal(m.id);
    return true;
  });

  handle('dialog:pickImage', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: IMAGE_EXT }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const p = r.filePaths[0];
    const ico = imageToIco(fs.readFileSync(p)); // valida que se puede convertir
    approvedPaths.add(p);
    return { path: p, name: path.parse(p).name, preview: `data:image/x-icon;base64,${ico.toString('base64')}` };
  });
  handle('dialog:pickTarget', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Programs', extensions: ['exe', 'lnk', 'url', 'bat', 'cmd'] }, { name: '*', extensions: ['*'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    approvedPaths.add(r.filePaths[0]);
    return { path: r.filePaths[0], name: path.parse(r.filePaths[0]).name };
  });
}

// ---------------------------------------------------------------- ventana

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 860,
    minHeight: 560,
    frame: false,
    backgroundColor: '#17141f',
    icon: path.join(__dirname, '..', 'renderer', 'logo.ico'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.on('maximize', () => win.webContents.send('win:maximized', true));
  win.on('unmaximize', () => win.webContents.send('win:maximized', false));
  win.on('closed', () => {
    win = null;
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(async () => {
  store = new JsonStore(path.join(userDir(), 'data.json'));
  shortcuts = new ShortcutManager({ desktopDir: app.getPath('desktop'), writeShortcutLink: shell.writeShortcutLink });
  steamPath = await findSteamPath();
  icons = new SteamIconResolver({
    cacheFile: path.join(userDir(), 'steam-cache.json'),
    fetchImpl: net.fetch,
    getSteamPath: () => steamPath,
    imageToIco,
  });

  // gih://icon/<id> sirve los .ico guardados de cada medalla
  protocol.handle('gih', (req) => {
    const url = new URL(req.url);
    const id = decodeURIComponent(url.pathname.replace(/^\//, ''));
    const m = url.host === 'icon' ? store.getMedal(id) : null;
    if (!m || !fs.existsSync(m.iconFile)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(m.iconFile).toString());
  });

  registerIpc();
  createWindow();
});

app.on('window-all-closed', () => {
  if (icons) icons.dispose();
  app.quit();
});
