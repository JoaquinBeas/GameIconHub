'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readIcoSizes } = require('../ico');
const { isAppId, isIconHash } = require('../names');

const CDN_HOSTS = ['cdn.cloudflare.steamstatic.com', 'cdn.akamai.steamstatic.com'];
const MAX_ICON_BYTES = 4 * 1024 * 1024;
const LOGIN_TIMEOUT_MS = 20000;
const PICS_TIMEOUT_MS = 20000;
const PICS_BATCH = 50;

function communityImageUrl(host, appid, hash, ext) {
  return `https://${host}/steamcommunity/public/images/apps/${appid}/${hash}.${ext}`;
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label}: timeout`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Obtiene el icono oficial (.ico) de un juego de Steam.
 *
 * Steam guarda para cada app un hash "clienticon": es el .ico multi-resolución
 * que usa el propio cliente para los accesos directos del escritorio. Ese hash
 * se consulta por PICS (el sistema de metadatos del cliente) con una sesión
 * anónima de steam-user — no hace falta cuenta, clave de API ni scraping.
 */
class SteamIconResolver {
  /**
   * @param {object} opts
   * @param {string} opts.cacheFile        JSON donde se cachean los metadatos
   * @param {() => any} [opts.createClient] fábrica del cliente steam-user (inyectable en tests)
   * @param {typeof fetch} [opts.fetchImpl]
   * @param {() => (string|null)} [opts.getSteamPath] carpeta de instalación de Steam
   * @param {(buf: Buffer) => Buffer} [opts.imageToIco] convierte jpg/png a .ico
   */
  constructor({ cacheFile, createClient, fetchImpl = fetch, getSteamPath = () => null, imageToIco }) {
    this.cacheFile = cacheFile;
    this.createClient = createClient || (() => {
      const SteamUser = require('steam-user');
      return new SteamUser({ enablePicsCache: false, autoRelogin: true, renewRefreshTokens: false });
    });
    this.fetchImpl = fetchImpl;
    this.getSteamPath = getSteamPath;
    this.imageToIco = imageToIco;
    this.client = null;
    this.loginPromise = null;
    this.cache = this.#loadCache();
  }

  #loadCache() {
    try {
      const data = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      return data && typeof data === 'object' ? data : {};
    } catch {
      return {};
    }
  }

  #saveCache() {
    try {
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
      fs.writeFileSync(this.cacheFile, JSON.stringify(this.cache));
    } catch {
      /* la caché es opcional */
    }
  }

  async #ensureLoggedIn() {
    if (this.client && this.client.steamID) return this.client;
    if (this.loginPromise) return this.loginPromise;

    this.loginPromise = withTimeout(
      new Promise((resolve, reject) => {
        let client = this.client;
        if (!client) {
          client = this.createClient();
          // Un 'error' sin listener tumbaría el proceso principal: lo capturamos siempre.
          client.on('error', () => {
            if (this.client === client) this.client = null;
          });
          this.client = client;
        }
        const onOk = () => {
          client.removeListener('error', onErr);
          resolve(client);
        };
        const onErr = (err) => {
          client.removeListener('loggedOn', onOk);
          reject(err);
        };
        client.once('loggedOn', onOk);
        client.once('error', onErr);
        client.logOn({ anonymous: true });
      }),
      LOGIN_TIMEOUT_MS,
      'Steam login',
    ).finally(() => {
      this.loginPromise = null;
    });

    try {
      return await this.loginPromise;
    } catch (err) {
      this.dispose();
      throw err;
    }
  }

  /**
   * Devuelve { [appid]: { name, clienticon, icon } } para los appids pedidos,
   * usando la caché y pidiendo a Steam sólo lo que falta (en lotes).
   */
  async getAppInfo(appids) {
    const ids = [...new Set(appids.map(String))].filter(isAppId);
    const missing = ids.filter((id) => !this.cache[id]);

    if (missing.length) {
      const client = await this.#ensureLoggedIn();
      for (let k = 0; k < missing.length; k += PICS_BATCH) {
        const batch = missing.slice(k, k + PICS_BATCH).map(Number);
        const result = await withTimeout(client.getProductInfo(batch, [], true), PICS_TIMEOUT_MS, 'Steam PICS');
        for (const id of batch) {
          const common = result?.apps?.[id]?.appinfo?.common || {};
          this.cache[String(id)] = {
            name: typeof common.name === 'string' ? common.name : null,
            clienticon: isIconHash(common.clienticon) ? common.clienticon.toLowerCase() : null,
            icon: isIconHash(common.icon) ? common.icon.toLowerCase() : null,
          };
        }
      }
      this.#saveCache();
    }

    const out = {};
    for (const id of ids) out[id] = this.cache[id] || null;
    return out;
  }

  /** URL de vista previa: el .ico oficial si existe, o el icono jpg pequeño. */
  previewUrl(appid, info) {
    if (!info) return null;
    if (info.clienticon) return communityImageUrl(CDN_HOSTS[0], appid, info.clienticon, 'ico');
    if (info.icon) return communityImageUrl(CDN_HOSTS[0], appid, info.icon, 'jpg');
    return null;
  }

  async #download(url) {
    const res = await this.fetchImpl(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_ICON_BYTES) throw new Error('Icon too large');
    return buf;
  }

  /**
   * Descarga el mejor icono disponible para el juego.
   * Orden: caché local del cliente de Steam → .ico oficial del CDN → jpg pequeño (baja resolución).
   * @returns {Promise<{ ico: Buffer, source: 'local'|'clienticon'|'community', lowRes: boolean, name: string|null }>}
   */
  async fetchIcon(appid) {
    if (!isAppId(appid)) throw new Error('Invalid appid');
    const info = (await this.getAppInfo([appid]))[String(appid)];
    if (!info) throw new Error('NO_INFO');

    if (info.clienticon) {
      const steamPath = this.getSteamPath();
      if (steamPath) {
        const local = path.join(steamPath, 'steam', 'games', `${info.clienticon}.ico`);
        try {
          const buf = fs.readFileSync(local);
          if (readIcoSizes(buf)) return { ico: buf, source: 'local', lowRes: false, name: info.name };
        } catch {
          /* no está en la caché local, seguimos */
        }
      }
      for (const host of CDN_HOSTS) {
        try {
          const buf = await this.#download(communityImageUrl(host, appid, info.clienticon, 'ico'));
          if (readIcoSizes(buf)) return { ico: buf, source: 'clienticon', lowRes: false, name: info.name };
        } catch {
          /* probamos el siguiente host */
        }
      }
    }

    if (info.icon && this.imageToIco) {
      for (const host of CDN_HOSTS) {
        try {
          const jpg = await this.#download(communityImageUrl(host, appid, info.icon, 'jpg'));
          return { ico: this.imageToIco(jpg), source: 'community', lowRes: true, name: info.name };
        } catch {
          /* siguiente */
        }
      }
    }

    throw new Error('NO_ICON');
  }

  dispose() {
    if (this.client) {
      try {
        this.client.logOff();
      } catch {
        /* ignorado */
      }
      this.client.removeAllListeners?.();
      this.client.on?.('error', () => {});
    }
    this.client = null;
  }
}

module.exports = { SteamIconResolver, CDN_HOSTS };
