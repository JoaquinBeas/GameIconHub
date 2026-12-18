'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { parseVdf } = require('../src/main/vdf');
const { buildIco, readIcoSizes } = require('../src/main/ico');
const { safeFileName, isAppId, isIconHash } = require('../src/main/names');
const { ShortcutManager } = require('../src/main/shortcuts');
const { JsonStore } = require('../src/main/store');
const { listInstalledGames } = require('../src/main/steam/library');
const { searchGames } = require('../src/main/steam/search');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gih-'));

test('parseVdf lee libraryfolders y appmanifest', () => {
  const vdf = `
    // comentario
    "libraryfolders"
    {
      "0" { "path" "C:\\\\Program Files (x86)\\\\Steam" "apps" { "524220" "123" } }
      "1" { "path" "D:\\\\SteamLibrary" }
    }`;
  const r = parseVdf(vdf);
  assert.equal(r.libraryfolders['0'].path, 'C:\\Program Files (x86)\\Steam');
  assert.equal(r.libraryfolders['1'].path, 'D:\\SteamLibrary');
  assert.equal(r.libraryfolders['0'].apps['524220'], '123');
});

test('buildIco genera un .ico válido con PNG embebidos', () => {
  const fakePng = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(n)]);
  const ico = buildIco([
    { size: 16, png: fakePng(10) },
    { size: 256, png: fakePng(50) },
  ]);
  assert.deepEqual(readIcoSizes(ico), [16, 256]);
  assert.equal(readIcoSizes(Buffer.from('nope')), null);
  // offset del segundo PNG apunta justo detrás del primero
  assert.equal(ico.readUInt32LE(6 + 16 + 12), 6 + 32 + 14);
});

test('safeFileName limpia nombres para Windows', () => {
  assert.equal(safeFileName('NieR:Automata™'), 'NieR Automata');
  assert.equal(safeFileName('  What/If? <Game>.  '), 'What If Game');
  assert.equal(safeFileName('CON'), '_CON');
  assert.equal(safeFileName('???'), 'Juego');
  assert.ok(isAppId('524220') && !isAppId('12a') && !isAppId('../x'));
  assert.ok(isIconHash('a'.repeat(40)) && !isIconHash('zz'));
});

test('ShortcutManager crea, evita colisiones y sólo borra .lnk del escritorio', () => {
  const desktop = tmp();
  const calls = [];
  const sm = new ShortcutManager({
    desktopDir: desktop,
    systemRoot: 'C:\\Windows',
    writeShortcutLink: (file, op, opts) => {
      calls.push({ file, op, opts });
      fs.writeFileSync(file, 'lnk');
      return true;
    },
  });

  fs.writeFileSync(path.join(desktop, 'Hades.lnk'), 'ajeno'); // acceso directo que no es nuestro
  const medal = { name: 'Hades', appid: '1145360', action: 'play', iconFile: 'C:\\i.ico' };
  medal.shortcutFile = sm.create(medal);
  assert.equal(path.basename(medal.shortcutFile), 'Hades (2).lnk');
  assert.match(calls[0].opts.args, /^steam:\/\/rungameid\/1145360$/);
  assert.equal(calls[0].opts.icon, 'C:\\i.ico');

  // recrearlo reutiliza su propio archivo
  assert.equal(sm.create(medal), medal.shortcutFile);
  assert.equal(calls[1].op, 'replace');

  assert.equal(sm.linkFor({ ...medal, action: 'store' }).args, 'steam://store/1145360');
  assert.throws(() => sm.linkFor({ ...medal, appid: '1;calc', action: 'play' }));

  assert.equal(sm.remove({ shortcutFile: path.join(os.tmpdir(), 'x.lnk') }), false);
  assert.equal(sm.remove(medal), true);
  assert.ok(fs.existsSync(path.join(desktop, 'Hades.lnk')), 'no toca el acceso ajeno');
});

test('JsonStore persiste medallas y ajustes', () => {
  const file = path.join(tmp(), 'data.json');
  const s = new JsonStore(file);
  s.upsertMedal({ id: 'a', name: 'A' });
  s.setSetting('lang', 'en');
  const s2 = new JsonStore(file);
  assert.equal(s2.getMedal('a').name, 'A');
  assert.equal(s2.getSetting('lang'), 'en');
  s2.removeMedal('a');
  assert.equal(new JsonStore(file).medals.length, 0);
});

test('listInstalledGames lee las bibliotecas y descarta herramientas', () => {
  const steam = tmp();
  const lib2 = tmp();
  fs.mkdirSync(path.join(steam, 'steamapps'));
  fs.mkdirSync(path.join(lib2, 'steamapps'));
  fs.writeFileSync(
    path.join(steam, 'steamapps', 'libraryfolders.vdf'),
    `"libraryfolders" { "0" { "path" "${steam.replace(/\\/g, '\\\\')}" } "1" { "path" "${lib2.replace(/\\/g, '\\\\')}" } }`,
  );
  const manifest = (id, name, size) => `"AppState" { "appid" "${id}" "name" "${name}" "SizeOnDisk" "${size}" }`;
  fs.writeFileSync(path.join(steam, 'steamapps', 'appmanifest_524220.acf'), manifest(524220, 'NieR:Automata', 50e9));
  fs.writeFileSync(path.join(steam, 'steamapps', 'appmanifest_228980.acf'), manifest(228980, 'Steamworks Common Redistributables', 1));
  fs.writeFileSync(path.join(lib2, 'steamapps', 'appmanifest_367520.acf'), manifest(367520, 'Hollow Knight', 9e9));
  fs.writeFileSync(path.join(lib2, 'steamapps', 'appmanifest_1.acf'), 'basura {{{');

  const games = listInstalledGames(steam);
  assert.deepEqual(games.map((g) => g.name), ['Hollow Knight', 'NieR:Automata']);
  assert.equal(games[1].sizeOnDisk, 50e9);
});

test('searchGames usa el JSON de la tienda y filtra no-juegos', async () => {
  let calledUrl;
  const fetchImpl = async (url) => {
    calledUrl = url;
    return {
      ok: true,
      json: async () => ({
        items: [
          { type: 'app', id: 524220, name: 'NieR:Automata™', tiny_image: 'https://x/capsule.jpg' },
          { type: 'sub', id: 1, name: 'Bundle' },
        ],
      }),
    };
  };
  const r = await searchGames('nier', { fetchImpl });
  assert.match(calledUrl, /storesearch\/\?term=nier&l=spanish&cc=ES/);
  assert.deepEqual(r, [{ appid: '524220', name: 'NieR:Automata™', capsule: 'https://x/capsule.jpg' }]);
  assert.deepEqual(await searchGames('n', { fetchImpl }), []);
});

test('parseAppRef acepta número o enlace de Steam/SteamDB', () => {
  const { parseAppRef } = require('../src/main/steam/search');
  assert.equal(parseAppRef('24870'), '24870');
  assert.equal(parseAppRef('https://store.steampowered.com/app/17430/Need_for_Speed_Undercover/'), '17430');
  assert.equal(parseAppRef('steamdb.info/app/24870/'), '24870');
  assert.equal(parseAppRef('need for speed'), null);
});
