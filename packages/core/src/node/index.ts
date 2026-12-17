/**
 * Node-only helpers: read PNG / netpbm images from disk as ink bitmaps.
 */
import { readFile } from 'node:fs/promises';
import { bitmapFromGray, bitmapFromRGBA, type Bitmap, type TraceOptions } from '../bitmap.js';
import { decodePng, type RgbaImage } from './png.js';

export { decodePng, type RgbaImage };

/** Decode a binary netpbm image (P4 bitmap or P5 graymap) or its ASCII forms (P1, P2). */
export function decodeNetpbm(bytes: Uint8Array): {
  width: number;
  height: number;
  gray: Uint8Array;
} {
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 512)));
  const magic = text.slice(0, 2);
  const tokens: string[] = [];
  let pos = 2;
  const needed = magic === 'P1' || magic === 'P4' ? 2 : 3;
  while (tokens.length < needed && pos < bytes.length) {
    const ch = String.fromCharCode(bytes[pos] as number);
    if (ch === '#') {
      while (pos < bytes.length && bytes[pos] !== 10) pos++;
    } else if (/\s/.test(ch)) pos++;
    else {
      let t = '';
      while (pos < bytes.length && !/\s/.test(String.fromCharCode(bytes[pos] as number)))
        t += String.fromCharCode(bytes[pos++] as number);
      tokens.push(t);
    }
  }
  pos++;
  const width = Number(tokens[0]);
  const height = Number(tokens[1]);
  const max = needed === 3 ? Number(tokens[2]) : 1;
  const gray = new Uint8Array(width * height);
  if (magic === 'P4') {
    const stride = Math.ceil(width / 8);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = ((bytes[pos + y * stride + (x >> 3)] as number) >> (7 - (x & 7))) & 1;
        gray[y * width + x] = bit ? 0 : 255;
      }
    }
  } else if (magic === 'P5') {
    for (let i = 0; i < gray.length; i++)
      gray[i] = Math.round(((bytes[pos + i] as number) * 255) / max);
  } else if (magic === 'P1' || magic === 'P2') {
    const values =
      new TextDecoder('latin1')
        .decode(bytes.subarray(pos))
        .replace(/#.*$/gm, '')
        .match(magic === 'P1' ? /[01]/g : /\d+/g) ?? [];
    for (let i = 0; i < gray.length; i++) {
      const v = Number(values[i] ?? 0);
      gray[i] = magic === 'P1' ? (v ? 0 : 255) : Math.round((v * 255) / max);
    }
  } else {
    throw new Error('Unsupported netpbm image (use P1, P2, P4 or P5).');
  }
  return { width, height, gray };
}

/** Read an image file (PNG, PBM, PGM) and trace it into an ink bitmap. */
export async function readArtImage(path: string, options: TraceOptions = {}): Promise<Bitmap> {
  const bytes = new Uint8Array(await readFile(path));
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const img = decodePng(bytes);
    return bitmapFromRGBA(img.data, img.width, img.height, options);
  }
  if (bytes[0] === 0x50 && [0x31, 0x32, 0x34, 0x35].includes(bytes[1] as number)) {
    const { width, height, gray } = decodeNetpbm(bytes);
    return bitmapFromGray(gray, width, height, options);
  }
  throw new Error(
    `${path}: unsupported image format. Use PNG (or PBM/PGM). Convert SVG/JPEG to PNG first.`,
  );
}
