'use strict';

const { buildIco, readIcoSizes, ICO_SIZES } = require('./ico');

/**
 * Convierte png/jpg/bmp (o un .ico ya válido) en un .ico multi-tamaño,
 * encajando la imagen en un cuadrado transparente para no recortarla.
 * @param {Buffer} buf
 * @param {Electron.NativeImage} nativeImage módulo nativeImage de Electron
 */
function imageBufferToIco(buf, nativeImage) {
  if (readIcoSizes(buf)) return buf;
  let img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) throw new Error('BAD_IMAGE');

  let { width, height } = img.getSize();
  const max = Math.max(width, height);
  if (max > 512) {
    img = img.resize({ width: Math.round((width * 512) / max), height: Math.round((height * 512) / max), quality: 'best' });
    ({ width, height } = img.getSize());
  }

  if (width !== height) {
    // El orden de canales del bitmap depende de la plataforma, pero da igual: se copia tal cual.
    const side = Math.max(width, height);
    const src = img.toBitmap();
    const dst = Buffer.alloc(side * side * 4, 0);
    const ox = Math.floor((side - width) / 2);
    const oy = Math.floor((side - height) / 2);
    for (let y = 0; y < height; y++) {
      src.copy(dst, ((y + oy) * side + ox) * 4, y * width * 4, (y + 1) * width * 4);
    }
    img = nativeImage.createFromBitmap(dst, { width: side, height: side });
  }

  return buildIco(ICO_SIZES.map((size) => ({ size, png: img.resize({ width: size, height: size, quality: 'best' }).toPNG() })));
}

module.exports = { imageBufferToIco };
