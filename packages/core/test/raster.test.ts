import { describe, expect, it } from 'vitest';
import {
  CELL,
  GridFrame,
  createRng,
  inches,
  rowCuts,
  traceRegions,
  decodeBitmap,
  encodeBitmap,
  base64ToBytes,
  bytesToBase64,
  bitmapFromRGBA,
  otsuThreshold,
  rasterizeVector,
  textArt,
  trimBitmap,
  GLYPHS,
  isTextSupported,
  THEMES,
  themeBitmap,
  textBitmap,
  getTheme,
} from '../src/index.js';
import { SummedArea, dilateRect, erodeRect, labelComponents, openRect } from '../src/morph.js';
import { rectangle } from './helpers.js';

function randomMask(seed: string, w: number, h: number, density = 0.5): Uint8Array {
  const r = createRng(seed);
  return Uint8Array.from({ length: w * h }, () => (r.next() < density ? 1 : 0));
}

describe('morphology', () => {
  const W = 23;
  const H = 17;
  it('dilates and erodes like the brute-force definition', () => {
    for (let t = 0; t < 12; t++) {
      const m = randomMask(`m${t}`, W, H, t % 2 ? 0.15 : 0.7);
      const k = [-(t % 3), t % 4, -((t + 1) % 3), (t + 2) % 3] as const;
      const dil = dilateRect(m, W, H, k[0], k[1], k[2], k[3]);
      const ero = erodeRect(m, W, H, k[0], k[1], k[2], k[3]);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let any = 0;
          let all = 1;
          for (let ky = k[2]; ky <= k[3]; ky++) {
            for (let kx = k[0]; kx <= k[1]; kx++) {
              const sx = x - kx;
              const sy = y - ky;
              if (sx >= 0 && sy >= 0 && sx < W && sy < H && m[sy * W + sx]) any = 1;
              const ex = x + kx;
              const ey = y + ky;
              if (!(ex >= 0 && ey >= 0 && ex < W && ey < H && m[ey * W + ex])) all = 0;
            }
          }
          expect(dil[y * W + x]).toBe(any);
          expect(ero[y * W + x]).toBe(all);
        }
      }
    }
  });
  it('opening keeps only cells covered by a fitting box', () => {
    const m = randomMask('open', W, H, 0.75);
    const o = openRect(m, W, H, 2, 3);
    for (let i = 0; i < m.length; i++) if (o[i]) expect(m[i]).toBe(1);
    expect(openRect(o, W, H, 2, 3)).toEqual(o);
  });
  it('labels 4-connected components and sums areas', () => {
    const m = Uint8Array.from([1, 1, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1]);
    const { labels, count } = labelComponents(m, 4, 3);
    expect(count).toBe(3);
    expect(labels[0]).toBe(labels[1]);
    expect(labels[3]).toBe(labels[7]);
    expect(labels[10]).toBe(labels[11]);
    const sat = new SummedArea(m, 4, 3);
    expect(sat.sum(0, 0, 4, 3)).toBe(7);
    expect(sat.sum(2, 1, 2, 2)).toBe(3);
  });
});

describe('planting grid', () => {
  it('centres a column on every planted row through the A point', () => {
    const boundary = rectangle(120, 80, 23);
    const origin = boundary[0];
    const frame = new GridFrame({ boundary }, { spacing: inches(30), heading: 23, origin }, 4);
    const g = frame.fromLonLat(origin);
    expect(g[0] - Math.floor(g[0])).toBeCloseTo(0.5, 6);
    const back = frame.toLonLat(g[0], g[1]);
    expect(back[0]).toBeCloseTo(origin[0], 9);
    expect(back[1]).toBeCloseTo(origin[1], 9);
    // Moving one row spacing across the rows moves exactly one column.
    const e = frame.toEnu(g[0] + 1, g[1]);
    const e0 = frame.toEnu(g[0], g[1]);
    expect(Math.hypot(e[0] - e0[0], e[1] - e0[1])).toBeCloseTo(inches(30), 9);
  });
  it('rasterises the field to its area', () => {
    const boundary = rectangle(150, 90, 37);
    const frame = new GridFrame({ boundary }, { spacing: 0.75 }, 3);
    const cells = frame.rasterizeField().reduce((s, v) => s + v, 0);
    expect(cells * frame.cellArea).toBeGreaterThan(150 * 90 * 0.97);
    expect(cells * frame.cellArea).toBeLessThan(150 * 90 * 1.03);
  });
  it('rejects bad input', () => {
    expect(
      () =>
        new GridFrame(
          {
            boundary: [
              [0, 0],
              [1, 1],
            ],
          },
          { spacing: 1 },
          1,
        ),
    ).toThrow(/3 points/);
    expect(() => new GridFrame({ boundary: rectangle(10, 10) }, { spacing: 0 }, 1)).toThrow(
      /spacing/,
    );
    expect(() => new GridFrame({ boundary: rectangle(5000, 5000) }, { spacing: 0.5 }, 1)).toThrow(
      /too large/,
    );
  });
});

describe('vectorize', () => {
  it('traces exact outlines with holes and keeps diagonal neighbours apart', () => {
    for (let t = 0; t < 8; t++) {
      const W = 19;
      const H = 13;
      const m = randomMask(`v${t}`, W, H, 0.55);
      const polys = traceRegions(m, W, H);
      const { count } = labelComponents(m, W, H);
      expect(polys.length).toBe(count);
      let area = 0;
      for (const poly of polys) {
        poly.forEach((ring, i) => {
          let a = 0;
          for (let k = 0; k < ring.length; k++) {
            const p = ring[k]!;
            const q = ring[(k + 1) % ring.length]!;
            a += p[0] * q[1] - q[0] * p[1];
          }
          if (i === 0) expect(a).toBeGreaterThan(0);
          else expect(a).toBeLessThan(0);
          area += a / 2;
        });
      }
      expect(area).toBe(m.reduce((s, v) => s + v, 0));
    }
    // A ring with a hole.
    const ring = Uint8Array.from([1, 1, 1, 1, 0, 1, 1, 1, 1]);
    const [poly] = traceRegions(ring, 3, 3);
    expect(poly).toHaveLength(2);
    expect(poly![0]).toHaveLength(4);
  });
  it('finds row cuts', () => {
    const m = Uint8Array.from([1, 0, 1, 1, 0, 1, 1, 1, 0]);
    expect(rowCuts(m, 3, 3)).toEqual([
      { column: 0, from: 0, to: 3 },
      { column: 1, from: 2, to: 3 },
      { column: 2, from: 0, to: 2 },
    ]);
  });
  it('exposes cell constants', () => {
    expect(CELL).toEqual({ OUTSIDE: 0, CORN: 1, PATH: 2, APRON: 3 });
  });
});

describe('bitmaps and art sources', () => {
  it('round-trips run-length encoding and base64', () => {
    const data = randomMask('rle', 37, 11, 0.3);
    const bmp = { width: 37, height: 11, data };
    expect(decodeBitmap(encodeBitmap(bmp))).toEqual(bmp);
    for (const n of [0, 1, 2, 3, 4, 200]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37) & 255);
      expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
    }
    expect(bytesToBase64(new TextEncoder().encode('corn'))).toBe('Y29ybg==');
    expect(() => decodeBitmap('nope')).toThrow();
  });
  it('traces images with an automatic threshold', () => {
    const w = 8;
    const h = 2;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const dark = i % w < 3;
      rgba.set(dark ? [20, 20, 20, 255] : [240, 230, 220, 255], i * 4);
    }
    const bmp = bitmapFromRGBA(rgba, w, h);
    expect(Array.from(bmp.data.slice(0, w))).toEqual([1, 1, 1, 0, 0, 0, 0, 0]);
    expect(bitmapFromRGBA(rgba, w, h, { invert: true }).data[0]).toBe(0);
    // Transparent pixels count as background.
    rgba.set([0, 0, 0, 0], 0);
    expect(bitmapFromRGBA(rgba, w, h).data[0]).toBe(0);
    const t = otsuThreshold([10, 10, 10, 200, 200, 200]);
    expect(t).toBeGreaterThan(10);
    expect(t).toBeLessThanOrEqual(200);
  });
  it('rasterises vector shapes and trims', () => {
    const bmp = rasterizeVector(
      {
        width: 10,
        height: 10,
        shapes: [
          {
            kind: 'fill',
            points: [
              [2, 2],
              [8, 2],
              [8, 8],
              [2, 8],
            ],
          },
        ],
      },
      10,
    );
    expect(bmp.data.reduce((s, v) => s + v, 0)).toBe(36);
    const trimmed = trimBitmap(bmp);
    expect([trimmed.width, trimmed.height]).toEqual([6, 6]);
    expect(trimBitmap({ width: 2, height: 2, data: new Uint8Array(4) }).width).toBe(1);
  });
  it('draws every glyph and theme', () => {
    expect(isTextSupported('HARVEST 2026!')).toBe(true);
    expect(isTextSupported('café')).toBe(false);
    for (const ch of Object.keys(GLYPHS)) {
      const b = textBitmap(ch);
      expect(b.data.some((v) => v === 1)).toBe(true);
    }
    const two = textArt('AB\nC');
    expect(two.height).toBeGreaterThan(textArt('AB').height);
    for (const t of THEMES) {
      const b = themeBitmap(t.id, 200);
      const ink = b.data.reduce((s, v) => s + v, 0);
      expect(ink).toBeGreaterThan(200);
      expect(ink).toBeLessThan(b.width * b.height * 0.5);
    }
    expect(() => getTheme('nope')).toThrow(/Unknown theme/);
  });
});
