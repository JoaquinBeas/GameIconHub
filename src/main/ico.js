'use strict';

/**
 * Utilidades para el formato .ico.
 * Windows Vista+ acepta entradas PNG dentro de un .ico, así que basta con
 * empaquetar varios PNG (16..256 px) con su cabecera y directorio.
 */

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

/** @param {{size:number, png:Buffer}[]} images */
function buildIco(images) {
  if (!images.length) throw new Error('buildIco: no images');
  const count = images.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reservado
  header.writeUInt16LE(1, 2); // tipo 1 = icono
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  images.forEach(({ size, png }, idx) => {
    const o = idx * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o); // 0 significa 256
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2); // paleta
    dir.writeUInt8(0, o + 3); // reservado
    dir.writeUInt16LE(1, o + 4); // planos
    dir.writeUInt16LE(32, o + 6); // bpp
    dir.writeUInt32LE(png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });

  return Buffer.concat([header, dir, ...images.map((im) => im.png)]);
}

/** Comprueba la cabecera y devuelve los tamaños que contiene, o null si no es un .ico válido. */
function readIcoSizes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 6) return null;
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const count = buf.readUInt16LE(4);
  if (count === 0 || buf.length < 6 + count * 16) return null;
  const sizes = [];
  for (let k = 0; k < count; k++) {
    const w = buf.readUInt8(6 + k * 16);
    const dataSize = buf.readUInt32LE(6 + k * 16 + 8);
    const dataOffset = buf.readUInt32LE(6 + k * 16 + 12);
    if (dataOffset + dataSize > buf.length) return null;
    sizes.push(w === 0 ? 256 : w);
  }
  return sizes;
}

function isPng(buf) {
  return Buffer.isBuffer(buf) && buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47;
}

module.exports = { buildIco, readIcoSizes, isPng, ICO_SIZES };
