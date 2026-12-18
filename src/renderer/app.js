'use strict';

/* global I18N */
const api = window.gih;
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const state = {
  lang: 'es',
  medals: [],
  previews: {}, // appid -> url | null
  installed: null,
  steamFound: true,
  modal: null, // { mode: 'new' | 'medal', game?, medal?, targetPath? }
};

// ------------------------------------------------------------------ utilidades

function t(key, vars = {}) {
  const dict = I18N[state.lang] || I18N.es;
  return (dict[key] ?? I18N.es[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}

function applyI18n() {
  document.documentElement.lang = state.lang;
  $$('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
  $$('[data-i18n-placeholder]').forEach((el) => (el.placeholder = t(el.dataset.i18nPlaceholder)));
  $$('.lang-switch button').forEach((b) => b.classList.toggle('active', b.dataset.lang === state.lang));
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}

function toast(message, type = 'ok') {
  const node = el('div', { class: `toast ${type === 'error' ? 'error' : ''}`, text: message });
  $('#toasts').append(node);
  setTimeout(() => node.remove(), type === 'error' ? 6000 : 3500);
}

function errorText(error) {
  if (!error) return t('errorGeneric', { msg: '?' });
  if (error.includes('NO_ICON')) return t('noIcon');
  if (/NO_INFO|timeout|ECONN|ENOTFOUND|net::|network|Steam/i.test(error)) return t('steamOffline');
  return t('errorGeneric', { msg: error });
}

async function run(promise, { loading = false } = {}) {
  if (loading) $('#loading').hidden = false;
  try {
    const res = await promise;
    if (!res || !res.ok) {
      toast(errorText(res && res.error), 'error');
      return null;
    }
    return res.data;
  } finally {
    if (loading) $('#loading').hidden = true;
  }
}

function formatBytes(n) {
  if (!n) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i >= 3 ? 1 : 0)} ${units[i]}`;
}

const medalForApp = (appid) => state.medals.find((m) => m.kind === 'steam' && m.appid === String(appid));

// ------------------------------------------------------------------ sidebar

function renderMedals() {
  const list = $('#medalList');
  list.replaceChildren(
    ...state.medals.map((m) =>
      el('li', { class: 'medal-item', title: m.name, onclick: () => openMedalModal(m) }, [
        el('img', { src: m.iconUrl, alt: '' }),
        el('div', { class: 'meta' }, [
          el('div', { class: 'title', text: m.name }),
          el('div', { class: 'state' }, [
            el('span', { class: `dot ${m.onDesktop ? 'on' : ''}` }),
            el('span', { text: m.onDesktop ? t('onDesktop') : t('notOnDesktop') }),
          ]),
        ]),
      ]),
    ),
  );
  $('#medalCount').textContent = state.medals.length;
  $('#medalEmpty').hidden = state.medals.length > 0;
}

async function refreshMedals() {
  const medals = await run(api.listMedals());
  if (medals) {
    state.medals = medals;
    renderMedals();
    refreshBadges();
  }
}

function upsertLocalMedal(m) {
  const idx = state.medals.findIndex((x) => x.id === m.id);
  if (idx >= 0) state.medals[idx] = m;
  else state.medals.unshift(m);
  renderMedals();
  refreshBadges();
}

// ------------------------------------------------------------------ tarjetas de juego

function gameCard(game) {
  const wrap = el('div', { class: 'icon-wrap pending', 'data-appid': game.appid });
  const card = el('button', { class: 'card', 'data-appid': game.appid, onclick: () => openGame(game) }, [
    wrap,
    el('div', { class: 'name', text: game.name }),
    game.sizeOnDisk ? el('div', { class: 'sub', text: t('sizeOnDisk', { size: formatBytes(game.sizeOnDisk) }) }) : null,
  ]);
  paintCardIcon(wrap, game);
  if (medalForApp(game.appid)) card.append(el('span', { class: 'badge', text: t('alreadyMedal') }));
  return card;
}

function paintCardIcon(wrap, game) {
  const known = Object.prototype.hasOwnProperty.call(state.previews, game.appid);
  const url = state.previews[game.appid];
  wrap.replaceChildren();
  if (url) {
    wrap.classList.remove('pending');
    wrap.append(el('img', { src: url, alt: '' }));
  } else if (known) {
    wrap.classList.remove('pending');
    if (game.capsule) wrap.append(el('img', { src: game.capsule, class: 'capsule', alt: '' }));
  }
}

function refreshBadges() {
  $$('.card[data-appid]').forEach((card) => {
    const has = Boolean(medalForApp(card.dataset.appid));
    const badge = card.querySelector('.badge');
    if (has && !badge) card.append(el('span', { class: 'badge', text: t('alreadyMedal') }));
    if (!has && badge) badge.remove();
  });
}

async function loadPreviews(games, grid) {
  const missing = games.map((g) => g.appid).filter((id) => !(id in state.previews));
  for (let i = 0; i < missing.length; i += 100) {
    const res = await api.previews(missing.slice(i, i + 100));
    const data = res && res.ok ? res.data : Object.fromEntries(missing.slice(i, i + 100).map((id) => [id, null]));
    Object.assign(state.previews, data);
    for (const g of games) {
      const wrap = grid.querySelector(`.icon-wrap[data-appid="${g.appid}"]`);
      if (wrap && wrap.classList.contains('pending')) paintCardIcon(wrap, g);
    }
  }
}

// ------------------------------------------------------------------ buscar

let searchSeq = 0;
let searchTimer = null;

async function doSearch(term) {
  const seq = ++searchSeq;
  const grid = $('#searchGrid');
  const status = $('#searchStatus');
  if (term.trim().length < 2) {
    grid.replaceChildren();
    status.textContent = t('searchHint');
    return;
  }
  status.textContent = t('loading');
  const res = await api.search(term);
  if (seq !== searchSeq) return;
  if (!res.ok) {
    status.textContent = errorText(res.error);
    return;
  }
  const games = res.data;
  status.textContent = games.length ? t('loadingIcons') : t('noResults');
  grid.replaceChildren(...games.map(gameCard));
  await loadPreviews(games, grid);
  if (seq === searchSeq && games.length) status.textContent = '';
}

// ------------------------------------------------------------------ instalados

function renderInstalled() {
  const grid = $('#installedGrid');
  const status = $('#installedStatus');
  if (!state.steamFound && !state.installed?.length) {
    status.textContent = t('steamNotFound');
    grid.replaceChildren();
    return;
  }
  const q = $('#installedFilter').value.trim().toLowerCase();
  const games = (state.installed || []).filter((g) => !q || g.name.toLowerCase().includes(q));
  if ($('#installedSort').value === 'size') games.sort((a, b) => b.sizeOnDisk - a.sizeOnDisk);
  status.textContent = state.installed && !state.installed.length ? t('noInstalled') : t('installedHint');
  grid.replaceChildren(...games.map(gameCard));
  loadPreviews(games, grid);
}

async function loadInstalled() {
  if (state.installed) return renderInstalled();
  $('#installedStatus').textContent = t('loading');
  const games = await run(api.installed());
  state.installed = games || [];
  renderInstalled();
}

// ------------------------------------------------------------------ modal

const modal = $('#gameModal');

function fillActions(select, kind, current) {
  const opts = kind === 'steam' ? ['play', 'store', 'icon'] : ['icon', 'file'];
  const label = { play: 'actionPlay', store: 'actionStore', icon: 'actionIcon', file: 'actionFile' };
  select.replaceChildren(...opts.map((v) => el('option', { value: v, text: t(label[v]) })));
  select.value = opts.includes(current) ? current : opts[0];
}

function syncTargetRow() {
  const show = $('#modalAction').value === 'file';
  $('#modalTargetRow').hidden = !show;
  const path = state.modal.targetPath || state.modal.medal?.target;
  $('#modalTargetName').textContent = path || '';
}

function button(text, cls, onclick) {
  return el('button', { type: 'button', class: `btn ${cls}`, text, onclick });
}

function openGame(game) {
  const existing = medalForApp(game.appid);
  if (existing) return openMedalModal(existing);

  state.modal = { mode: 'new', game };
  const preview = state.previews[game.appid];
  $('#modalIcon').src = preview || game.capsule || 'logo.ico';
  $('#modalSub').textContent = preview ? `${t('officialIcon')} · App ${game.appid}` : `App ${game.appid}`;
  $('#modalName').value = game.name;
  fillActions($('#modalAction'), 'steam', 'play');
  syncTargetRow();
  $('#modalWarn').hidden = true;
  $('#modalActions').replaceChildren(button(t('createMedal'), 'primary', createFromModal));
  modal.showModal();
}

function openMedalModal(medal) {
  state.modal = { mode: 'medal', medal };
  $('#modalIcon').src = medal.iconUrl;
  $('#modalSub').textContent = medal.kind === 'steam' ? `Steam · App ${medal.appid}` : t('customTitle');
  $('#modalName').value = medal.name;
  fillActions($('#modalAction'), medal.kind, medal.action);
  syncTargetRow();
  $('#modalWarn').hidden = !medal.lowRes;
  $('#modalWarn').textContent = t('lowRes');
  $('#modalActions').replaceChildren(
    button(t('save'), 'primary', saveMedal),
    medal.onDesktop
      ? button(t('removeFromDesktop'), 'link', () => medalOp(api.removeFromDesktop(medal.id), 'removed'))
      : button(t('sendToDesktop'), 'link', () => medalOp(api.toDesktop(medal.id), 'updated')),
    button(t('changeIcon'), 'link', changeIcon),
    button(t('delete'), 'link danger', deleteMedal),
  );
  if (!modal.open) modal.showModal();
}

async function createFromModal() {
  const { game } = state.modal;
  const name = $('#modalName').value.trim();
  if (!name) return $('#modalName').focus();
  const medal = await run(api.createSteamMedal({ appid: game.appid, name, action: $('#modalAction').value }), { loading: true });
  if (!medal) return;
  upsertLocalMedal(medal);
  toast(t('created', { name: medal.name }));
  if (medal.lowRes) toast(t('lowRes'), 'error');
  modal.close();
}

async function medalOp(promise, okKey) {
  const medal = await run(promise, { loading: true });
  if (!medal) return null;
  upsertLocalMedal(medal);
  toast(t(okKey));
  openMedalModal(medal);
  return medal;
}

async function saveMedal() {
  const { medal, targetPath } = state.modal;
  const action = $('#modalAction').value;
  if (action === 'file' && !targetPath && !medal.target) return toast(t('chooseFile'), 'error');
  await medalOp(api.updateMedal(medal.id, { name: $('#modalName').value, action, targetPath }), 'updated');
}

async function changeIcon() {
  const img = await run(api.pickImage());
  if (!img) return;
  await medalOp(api.updateMedal(state.modal.medal.id, { imagePath: img.path }), 'updated');
}

async function deleteMedal() {
  const { medal } = state.modal;
  if (!window.confirm(t('deleteConfirm', { name: medal.name }))) return;
  const ok = await run(api.deleteMedal(medal.id), { loading: true });
  if (!ok) return;
  state.medals = state.medals.filter((m) => m.id !== medal.id);
  renderMedals();
  refreshBadges();
  toast(t('deleted'));
  modal.close();
}

// ------------------------------------------------------------------ personalizado

const custom = { imagePath: null, targetPath: null };

function syncCustom() {
  $('#customTargetRow').hidden = $('#customAction').value !== 'file';
  $('#customTargetName').textContent = custom.targetPath || '';
  const ready = custom.imagePath && $('#customName').value.trim() && ($('#customAction').value !== 'file' || custom.targetPath);
  $('#customCreate').disabled = !ready;
}

async function pickCustomImage() {
  const img = await run(api.pickImage());
  if (!img) return;
  custom.imagePath = img.path;
  $('#customPreview').src = img.preview;
  $('#customPreview').hidden = false;
  if (!$('#customName').value.trim()) $('#customName').value = img.name;
  syncCustom();
}

async function createCustom() {
  const medal = await run(
    api.createCustomMedal({
      name: $('#customName').value,
      imagePath: custom.imagePath,
      action: $('#customAction').value,
      targetPath: custom.targetPath,
    }),
    { loading: true },
  );
  if (!medal) return;
  upsertLocalMedal(medal);
  toast(t('created', { name: medal.name }));
  custom.imagePath = null;
  custom.targetPath = null;
  $('#customPreview').hidden = true;
  $('#customName').value = '';
  syncCustom();
}

// ------------------------------------------------------------------ arranque

function switchTab(name) {
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('.panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === name));
  if (name === 'installed') loadInstalled();
  if (name === 'search') $('#searchInput').focus();
}

function bindEvents() {
  $('#winMin').onclick = () => api.minimize();
  $('#winMax').onclick = () => api.toggleMaximize();
  $('#winClose').onclick = () => api.close();

  $$('.lang-switch button').forEach((b) => {
    b.onclick = async () => {
      state.lang = b.dataset.lang;
      await api.setLang(state.lang);
      applyI18n();
      renderMedals();
      if (state.installed) renderInstalled();
      const term = $('#searchInput').value;
      if (term.trim()) doSearch(term);
    };
  });

  $$('.tab').forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));

  $('#searchForm').onsubmit = (e) => {
    e.preventDefault();
    clearTimeout(searchTimer);
    doSearch($('#searchInput').value);
  };
  $('#searchInput').oninput = (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => doSearch(e.target.value), 350);
  };
  $('#installedFilter').oninput = renderInstalled;
  $('#installedSort').onchange = renderInstalled;

  $('#modalAction').onchange = syncTargetRow;
  $('#modalTargetBtn').onclick = async () => {
    const f = await run(api.pickTarget());
    if (f) {
      state.modal.targetPath = f.path;
      syncTargetRow();
    }
  };
  modal.addEventListener('close', () => (state.modal = null));

  $('#customPick').onclick = pickCustomImage;
  $('#customName').oninput = syncCustom;
  $('#customAction').onchange = syncCustom;
  $('#customTargetBtn').onclick = async () => {
    const f = await run(api.pickTarget());
    if (f) {
      custom.targetPath = f.path;
      syncCustom();
    }
  };
  $('#customCreate').onclick = createCustom;
}

async function init() {
  const info = await run(api.appInfo());
  if (info) {
    state.lang = info.lang;
    state.steamFound = info.steamFound;
  }
  applyI18n();
  bindEvents();
  await refreshMedals();
  if (info && info.platform !== 'win32') toast(t('windowsOnly'), 'error');
  $('#searchInput').focus();
}

init();
