import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32 } from '../src/index.js';
import { decodeNetpbm, decodePng, readArtImage } from '../src/node/index.js';

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Encode raw scanlines (already including filter bytes) as a PNG. */
function png(
  width: number,
  height: number,
  depth: number,
  colorType: number,
  raw: Uint8Array,
  extra: Uint8Array[] = [],
): Uint8Array {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr[8] = depth;
  ihdr[9] = colorType;
  const parts = [
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    ...extra,
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe('PNG decoder', () => {
  it('decodes RGBA with every filter type', () => {
    const w = 3;
    const pixels = [
      [10, 20, 30, 255],
      [40, 50, 60, 128],
      [70, 80, 90, 0],
    ];
    const rows: number[] = [];
    const lines: number[][] = [];
    for (let y = 0; y < 5; y++) lines.push(pixels.flat().map((v, i) => (v + y * 7 + i) & 255));
    lines.forEach((line, y) => {
      const prev = y > 0 ? lines[y - 1]! : new Array(line.length).fill(0);
      const filter = y;
      rows.push(filter);
      line.forEach((v, i) => {
        const a = i >= 4 ? line[i - 4]! : 0;
        const b = prev[i]!;
        const c = i >= 4 ? prev[i - 4]! : 0;
        let pred = 0;
        if (filter === 1) pred = a;
        else if (filter === 2) pred = b;
        else if (filter === 3) pred = (a + b) >> 1;
        else if (filter === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        rows.push((v - pred) & 255);
      });
    });
    const img = decodePng(png(w, 5, 8, 6, Uint8Array.from(rows)));
    expect(img.width).toBe(3);
    expect(Array.from(img.data)).toEqual(lines.flat());
  });
  it('decodes 1-bit grayscale and palettes with transparency', () => {
    const gray = decodePng(png(10, 1, 1, 0, Uint8Array.from([0, 0b10110000, 0b01000000])));
    expect(Array.from({ length: 10 }, (_, i) => gray.data[i * 4])).toEqual([
      255, 0, 255, 255, 0, 0, 0, 0, 0, 255,
    ]);
    const plte = chunk('PLTE', Uint8Array.from([255, 0, 0, 0, 255, 0]));
    const trns = chunk('tRNS', Uint8Array.from([255, 0]));
    const pal = decodePng(png(2, 1, 8, 3, Uint8Array.from([0, 0, 1]), [plte, trns]));
    expect(Array.from(pal.data)).toEqual([255, 0, 0, 255, 0, 255, 0, 0]);
    const rgb16 = decodePng(
      png(1, 1, 16, 2, Uint8Array.from([0, 0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc])),
    );
    expect(Array.from(rgb16.data)).toEqual([0x12, 0x56, 0x9a, 255]);
    expect(() => decodePng(new Uint8Array(10))).toThrow(/Not a PNG/);
  });
  it('decodes Adam7 interlaced images', () => {
    // 1x1 grayscale interlaced: only the first pass has data.
    const img = decodePng(
      (() => {
        const p = png(1, 1, 8, 0, Uint8Array.from([0, 77]));
        // Set the interlace byte in IHDR (offset 8 + 8 + 12).
        p[28] = 1;
        const v = new DataView(p.buffer);
        v.setUint32(29, crc32(p.subarray(12, 29)));
        return p;
      })(),
    );
    expect(img.data[0]).toBe(77);
  });
  it('reads images from disk as ink bitmaps', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cornpath-png-'));
    const file = join(dir, 'logo.png');
    writeFileSync(file, png(4, 1, 8, 0, Uint8Array.from([0, 0, 255, 0, 255])));
    const bmp = await readArtImage(file);
    expect(Array.from(bmp.data)).toEqual([1, 0, 1, 0]);
    const pbm = join(dir, 'logo.pbm');
    writeFileSync(pbm, 'P1\n# comment\n4 1\n1010\n');
    expect(Array.from((await readArtImage(pbm)).data)).toEqual([1, 0, 1, 0]);
    const pgm = join(dir, 'logo.pgm');
    writeFileSync(pgm, Buffer.concat([Buffer.from('P5 2 1 255\n'), Buffer.from([0, 255])]));
    expect(
      decodeNetpbm(
        new Uint8Array(Buffer.concat([Buffer.from('P5 2 1 255\n'), Buffer.from([0, 255])])),
      ).gray,
    ).toEqual(Uint8Array.from([0, 255]));
    expect(Array.from((await readArtImage(pgm)).data)).toEqual([1, 0]);
    const bad = join(dir, 'logo.gif');
    writeFileSync(bad, 'GIF89a');
    await expect(readArtImage(bad)).rejects.toThrow(/unsupported/);
  });
});
