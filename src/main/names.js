'use strict';

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Convierte un nombre de juego en un nombre de archivo válido en Windows. */
function safeFileName(name, fallback = 'Juego') {
  let out = String(name ?? '')
    .replace(/[™®©]/g, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, ''); // Windows no admite punto/espacio final
  if (!out) out = fallback;
  if (RESERVED.test(out)) out = `_${out}`;
  if (out.length > 120) out = out.slice(0, 120).trim();
  return out;
}

/** Devuelve true si el id es un appid de Steam razonable. */
function isAppId(value) {
  return /^\d{1,10}$/.test(String(value));
}

/** Los hashes de icono de Steam son 40 caracteres hexadecimales (SHA-1). */
function isIconHash(value) {
  return typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);
}

module.exports = { safeFileName, isAppId, isIconHash };
