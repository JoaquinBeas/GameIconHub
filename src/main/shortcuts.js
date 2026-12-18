'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { safeFileName, isAppId } = require('./names');

const ACTIONS = ['play', 'store', 'icon', 'file'];

/**
 * Crea y gestiona los accesos directos (.lnk) del escritorio.
 * `writeShortcutLink` es shell.writeShortcutLink de Electron (inyectado para poder testear).
 */
class ShortcutManager {
  constructor({ desktopDir, writeShortcutLink, systemRoot = process.env.SystemRoot || 'C:\\Windows' }) {
    this.desktopDir = desktopDir;
    this.writeShortcutLink = writeShortcutLink;
    this.explorer = path.join(systemRoot, 'explorer.exe');
  }

  /** Qué hace el acceso directo al hacer doble clic. */
  linkFor(medal) {
    const base = {
      icon: medal.iconFile,
      iconIndex: 0,
      description: medal.name,
    };
    switch (medal.action) {
      case 'play':
        if (!isAppId(medal.appid)) throw new Error('play requires appid');
        // Si el juego está instalado lo lanza; si no, Steam ofrece instalarlo.
        return { ...base, target: this.explorer, args: `steam://rungameid/${medal.appid}` };
      case 'store':
        if (!isAppId(medal.appid)) throw new Error('store requires appid');
        return { ...base, target: this.explorer, args: `steam://store/${medal.appid}` };
      case 'file':
        if (!medal.target) throw new Error('file requires target');
        return { ...base, target: medal.target, cwd: path.dirname(medal.target) };
      case 'icon':
      default:
        // "Sólo medalla": abre la propia imagen del icono.
        return { ...base, target: this.explorer, args: `"${medal.iconFile}"` };
    }
  }

  /** Elige un nombre libre en el escritorio (o reutiliza el actual del mismo acceso). */
  #pickPath(name, currentFile) {
    const base = safeFileName(name);
    for (let n = 1; n < 100; n++) {
      const file = path.join(this.desktopDir, `${base}${n > 1 ? ` (${n})` : ''}.lnk`);
      if (file === currentFile || !fs.existsSync(file)) return file;
    }
    throw new Error('No free shortcut name');
  }

  /** Crea (o recrea) el acceso directo. Devuelve la ruta del .lnk. */
  create(medal) {
    const file = this.#pickPath(medal.name, medal.shortcutFile && path.dirname(medal.shortcutFile) === this.desktopDir ? medal.shortcutFile : null);
    const ok = this.writeShortcutLink(file, fs.existsSync(file) ? 'replace' : 'create', this.linkFor(medal));
    if (!ok) throw new Error('writeShortcutLink failed');
    return file;
  }

  exists(medal) {
    return Boolean(medal.shortcutFile) && fs.existsSync(medal.shortcutFile);
  }

  remove(medal) {
    if (!medal.shortcutFile) return false;
    // Sólo borramos .lnk que estén en el escritorio: nunca otra cosa.
    if (path.dirname(medal.shortcutFile) !== this.desktopDir || path.extname(medal.shortcutFile).toLowerCase() !== '.lnk') {
      return false;
    }
    try {
      fs.unlinkSync(medal.shortcutFile);
      return true;
    } catch {
      return false;
    }
  }
}

module.exports = { ShortcutManager, ACTIONS };
