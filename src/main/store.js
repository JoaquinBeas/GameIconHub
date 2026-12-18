'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * Persistencia local en un JSON dentro de %APPDATA%/Game Icon Hub.
 * { settings: { lang }, medals: Medal[] }
 */
class JsonStore {
  constructor(file) {
    this.file = file;
    this.data = { settings: { lang: null }, medals: [] };
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && typeof raw === 'object') {
        this.data.settings = { ...this.data.settings, ...(raw.settings || {}) };
        this.data.medals = Array.isArray(raw.medals) ? raw.medals : [];
      }
    } catch {
      /* primera ejecución */
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get medals() {
    return this.data.medals;
  }

  getMedal(id) {
    return this.data.medals.find((m) => m.id === id) || null;
  }

  upsertMedal(medal) {
    const idx = this.data.medals.findIndex((m) => m.id === medal.id);
    if (idx >= 0) this.data.medals[idx] = medal;
    else this.data.medals.unshift(medal);
    this.save();
    return medal;
  }

  removeMedal(id) {
    this.data.medals = this.data.medals.filter((m) => m.id !== id);
    this.save();
  }

  getSetting(key) {
    return this.data.settings[key];
  }

  setSetting(key, value) {
    this.data.settings[key] = value;
    this.save();
  }
}

module.exports = { JsonStore };
