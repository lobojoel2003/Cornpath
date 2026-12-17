/**
 * Minimal PNG decoder for Node (uses node:zlib). Supports all non-interlaced and Adam7
 * interlaced PNGs with bit depths 1-16 and every colour type. Returns 8-bit RGBA.
 */
import { inflateSync } from 'node:zlib';

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodePng(bytes: Uint8Array): RgbaImage {
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIGNATURE[i]) throw new Error('Not a PNG file.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  let depth = 8;
  let colorType = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (pos + 8 <= bytes.length) {
    const len = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    const data = bytes.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
      depth = data[8] as number;
      colorType = data[9] as number;
      interlace = data[12] as number;
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const channels = CHANNELS[colorType];
  if (!width || !height || channels === undefined) throw new Error('Unsupported or corrupt PNG.');
  const total = idat.reduce((s, c) => s + c.length, 0);
  const compressed = new Uint8Array(total);
  let o = 0;
  for (const c of idat) {
    compressed.set(c, o);
    o += c.length;
  }
  const raw = new Uint8Array(inflateSync(compressed));
  const bpp = Math.max(1, (channels * depth) / 8);
  const out = new Uint8Array(width * height * 4);
  const maxVal = (1 << depth) - 1;

  const passes =
    interlace === 1
      ? [
          [0, 0, 8, 8],
          [4, 0, 8, 8],
          [0, 4, 4, 8],
          [2, 0, 4, 4],
          [0, 2, 2, 4],
          [1, 0, 2, 2],
          [0, 1, 1, 2],
        ]
      : [[0, 0, 1, 1]];
  let offset = 0;
  for (const [x0, y0, dx, dy] of passes as [number, number, number, number][]) {
    const pw = Math.ceil((width - x0) / dx);
    const ph = Math.ceil((height - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil((pw * channels * depth) / 8);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const filter = raw[offset] as number;
      const line = raw.slice(offset + 1, offset + 1 + stride);
      offset += 1 + stride;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? (line[i - Math.floor(bpp)] as number) : 0;
        const b = prev[i] as number;
        const c = i >= bpp ? (prev[i - Math.floor(bpp)] as number) : 0;
        let v = line[i] as number;
        if (filter === 1) v += a;
        else if (filter === 2) v += b;
        else if (filter === 3) v += (a + b) >> 1;
        else if (filter === 4) v += paeth(a, b, c);
        line[i] = v & 255;
      }
      prev = line;
      const sample = (index: number): number => {
        if (depth === 8) return line[index] as number;
        if (depth === 16) return line[index * 2] as number;
        const bit = index * depth;
        const byte = line[bit >> 3] as number;
        return (byte >> (8 - depth - (bit & 7))) & maxVal;
      };
      for (let x = 0; x < pw; x++) {
        const px = x0 + x * dx;
        const py = y0 + y * dy;
        const t = (py * width + px) * 4;
        const scale = (v: number): number =>
          depth === 16 || depth === 8 ? v : Math.round((v * 255) / maxVal);
        if (colorType === 3) {
          const idx = sample(x);
          out[t] = palette?.[idx * 3] ?? 0;
          out[t + 1] = palette?.[idx * 3 + 1] ?? 0;
          out[t + 2] = palette?.[idx * 3 + 2] ?? 0;
          out[t + 3] = trns && idx < trns.length ? (trns[idx] as number) : 255;
        } else if (colorType === 0 || colorType === 4) {
          const g = scale(sample(x * channels));
          out[t] = out[t + 1] = out[t + 2] = g;
          out[t + 3] = colorType === 4 ? scale(sample(x * channels + 1)) : 255;
          if (colorType === 0 && trns && trns.length >= 2) {
            const key = ((trns[0] as number) << 8) | (trns[1] as number);
            const rawV =
              depth === 16
                ? ((line[x * 2] as number) << 8) | (line[x * 2 + 1] as number)
                : sample(x);
            if (rawV === key) out[t + 3] = 0;
          }
        } else {
          out[t] = scale(sample(x * channels));
          out[t + 1] = scale(sample(x * channels + 1));
          out[t + 2] = scale(sample(x * channels + 2));
          out[t + 3] = colorType === 6 ? scale(sample(x * channels + 3)) : 255;
        }
      }
    }
  }
  return { width, height, data: out };
}
