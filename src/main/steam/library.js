'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { parseVdf } = require('../vdf');
const { isAppId } = require('../names');

// Herramientas de Steam que no son juegos (redistribuibles, Proton, SDKs...).
const NOT_GAMES = new Set(['228980', '1070560', '1391110', '1628350', '1493710', '1826330', '2180100', '961940', '1580130', '1887720', '250820']);
const NOT_GAMES_RE = /(redistributable|steamworks|proton|steam linux runtime|dedicated server|\bsdk\b)/i;

function queryRegistry(key, value) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    execFile('reg', ['query', key, '/v', value], { windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      const m = stdout.match(new RegExp(`${value}\\s+REG_\\w+\\s+(.+)`, 'i'));
      resolve(m ? m[1].trim() : null);
    });
  });
}

/** Localiza la carpeta de Steam (registro de Windows, con rutas típicas como respaldo). */
async function findSteamPath() {
  const candidates = [
    await queryRegistry('HKCU\\Software\\Valve\\Steam', 'SteamPath'),
    await queryRegistry('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Steam'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Steam'),
  ].filter(Boolean);

  for (const c of candidates) {
    const p = path.normalize(c);
    if (fs.existsSync(path.join(p, 'steamapps'))) return p;
  }
  return null;
}

/** Lee libraryfolders.vdf y devuelve las rutas de todas las bibliotecas. */
function listLibraryFolders(steamPath) {
  const folders = new Set([path.normalize(steamPath)]);
  try {
    const text = fs.readFileSync(path.join(steamPath, 'steamapps', 'libraryfolders.vdf'), 'utf8');
    const root = parseVdf(text);
    const lf = root.libraryfolders || root.LibraryFolders || {};
    for (const [key, val] of Object.entries(lf)) {
      if (!/^\d+$/.test(key)) continue;
      const p = typeof val === 'string' ? val : val && val.path;
      if (p) folders.add(path.normalize(p));
    }
  } catch {
    /* sin bibliotecas extra */
  }
  return [...folders];
}

/** Juegos instalados según los appmanifest_*.acf de cada biblioteca. */
function listInstalledGames(steamPath) {
  if (!steamPath) return [];
  const games = new Map();
  for (const lib of listLibraryFolders(steamPath)) {
    const appsDir = path.join(lib, 'steamapps');
    let files = [];
    try {
      files = fs.readdirSync(appsDir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f));
    } catch {
      continue;
    }
    for (const f of files) {
      try {
        const { AppState: s } = parseVdf(fs.readFileSync(path.join(appsDir, f), 'utf8'));
        if (!s || !isAppId(s.appid) || !s.name) continue;
        if (NOT_GAMES.has(s.appid) || NOT_GAMES_RE.test(s.name)) continue;
        games.set(s.appid, {
          appid: s.appid,
          name: s.name,
          sizeOnDisk: Number(s.SizeOnDisk) || 0,
          library: lib,
        });
      } catch {
        /* manifiesto corrupto: lo saltamos */
      }
    }
  }
  return [...games.values()].sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { findSteamPath, listLibraryFolders, listInstalledGames };
