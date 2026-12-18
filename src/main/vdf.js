'use strict';

/**
 * Parser mínimo del formato KeyValues de texto de Valve
 * (libraryfolders.vdf, appmanifest_*.acf, ...).
 * Devuelve objetos planos; las claves se guardan tal cual.
 */
function parseVdf(text) {
  let i = 0;
  const len = text.length;

  function skipWhitespaceAndComments() {
    while (i < len) {
      const ch = text[i];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\uFEFF') {
        i++;
      } else if (ch === '/' && text[i + 1] === '/') {
        while (i < len && text[i] !== '\n') i++;
      } else {
        break;
      }
    }
  }

  function readString() {
    if (text[i] === '"') {
      i++;
      let out = '';
      while (i < len && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < len) {
          const next = text[i + 1];
          out += next === 'n' ? '\n' : next === 't' ? '\t' : next;
          i += 2;
        } else {
          out += text[i++];
        }
      }
      i++; // comilla de cierre
      return out;
    }
    // token sin comillas
    let out = '';
    while (i < len && !/[\s{}"]/.test(text[i])) out += text[i++];
    return out;
  }

  function readObject() {
    const obj = {};
    for (;;) {
      skipWhitespaceAndComments();
      if (i >= len) return obj;
      if (text[i] === '}') {
        i++;
        return obj;
      }
      const key = readString();
      skipWhitespaceAndComments();
      if (text[i] === '{') {
        i++;
        obj[key] = readObject();
      } else {
        obj[key] = readString();
      }
    }
  }

  return readObject();
}

module.exports = { parseVdf };
