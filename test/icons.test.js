'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const { SteamIconResolver } = require('../src/main/steam/icons');
const { buildIco } = require('../src/main/ico');

const HASH = 'ab'.repeat(20);
const SMALL = 'cd'.repeat(20);
const ICO = buildIco([{ size: 256, png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) }]);

function fakeClient(apps) {
  const c = new EventEmitter();
  c.logins = 0;
  c.logOn = () => {
    c.logins++;
    setImmediate(() => {
      c.steamID = 'anon';
      c.emit('loggedOn');
    });
  };
  c.getProductInfo = async (ids) => ({ apps: Object.fromEntries(ids.map((id) => [id, { appinfo: { common: apps[id] || {} } }])) });
  c.logOff = () => {};
  return c;
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gih-icons-'));

test('descarga el clienticon oficial del CDN y cachea los metadatos', async () => {
  const dir = tmp();
  const client = fakeClient({ 524220: { name: 'NieR:Automata', clienticon: HASH, icon: SMALL } });
  const urls = [];
  const r = new SteamIconResolver({
    cacheFile: path.join(dir, 'cache.json'),
    createClient: () => client,
    fetchImpl: async (url) => {
      urls.push(url);
      return { ok: true, arrayBuffer: async () => ICO };
    },
  });

  const out = await r.fetchIcon('524220');
  assert.equal(out.source, 'clienticon');
  assert.equal(out.lowRes, false);
  assert.equal(urls[0], `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/524220/${HASH}.ico`);
  assert.equal(r.previewUrl('524220', r.cache['524220']), urls[0]);

  await r.getAppInfo(['524220']);
  assert.equal(client.logins, 1, 'segunda consulta sale de la caché');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'cache.json'), 'utf8'))['524220'].clienticon, HASH);
});

test('usa la caché local de Steam si el juego sigue instalado', async () => {
  const steam = tmp();
  fs.mkdirSync(path.join(steam, 'steam', 'games'), { recursive: true });
  fs.writeFileSync(path.join(steam, 'steam', 'games', `${HASH}.ico`), ICO);
  const r = new SteamIconResolver({
    cacheFile: path.join(tmp(), 'c.json'),
    createClient: () => fakeClient({ 1: { clienticon: HASH } }),
    fetchImpl: async () => assert.fail('no debería descargar'),
    getSteamPath: () => steam,
  });
  assert.equal((await r.fetchIcon('1')).source, 'local');
});

test('sin clienticon cae al icono pequeño y lo marca como baja resolución', async () => {
  const r = new SteamIconResolver({
    cacheFile: path.join(tmp(), 'c.json'),
    createClient: () => fakeClient({ 2: { icon: SMALL } }),
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => Buffer.from('jpg') }),
    imageToIco: () => ICO,
  });
  const out = await r.fetchIcon('2');
  assert.equal(out.source, 'community');
  assert.equal(out.lowRes, true);
});

test('sin ningún icono lanza NO_ICON y rechaza appids raros', async () => {
  const r = new SteamIconResolver({
    cacheFile: path.join(tmp(), 'c.json'),
    createClient: () => fakeClient({}),
    fetchImpl: async () => ({ ok: false, status: 404 }),
  });
  await assert.rejects(r.fetchIcon('3'), /NO_ICON/);
  await assert.rejects(r.fetchIcon('../etc'), /Invalid appid/);
});
