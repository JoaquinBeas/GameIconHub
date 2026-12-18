'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// API mínima y explícita expuesta al renderer (sin acceso a Node).
const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('gih', {
  appInfo: call('app:info'),
  setLang: call('app:setLang'),

  minimize: call('win:minimize'),
  toggleMaximize: call('win:toggleMaximize'),
  close: call('win:close'),
  onMaximized: (cb) => ipcRenderer.on('win:maximized', (_e, v) => cb(Boolean(v))),

  search: call('steam:search'),
  installed: call('steam:installed'),
  previews: call('steam:previews'),

  listMedals: call('medals:list'),
  createSteamMedal: call('medals:createSteam'),
  createCustomMedal: call('medals:createCustom'),
  toDesktop: call('medals:toDesktop'),
  removeFromDesktop: call('medals:removeFromDesktop'),
  updateMedal: call('medals:update'),
  deleteMedal: call('medals:delete'),

  pickImage: call('dialog:pickImage'),
  pickTarget: call('dialog:pickTarget'),
});
