import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  LocalFrame,
  VERSION,
  bearingOf,
  compassOf,
  createRng,
  estimateRowHeading,
  feet,
  formatArea,
  formatLength,
  hashSeed,
  inches,
  lonLatArea,
  parseLength,
  pointInRings,
  signedArea,
  toAcres,
} from '../src/index.js';
import { rectangle } from './helpers.js';

describe('version', () => {
  it('matches package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(VERSION).toBe(pkg.version);
  });
});

describe('rng', () => {
  it('is deterministic per seed', () => {
    const a = createRng('harvest');
    const b = createRng('harvest');
    const c = createRng('other');
    const sa = Array.from({ length: 20 }, () => a.next());
    expect(Array.from({ length: 20 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 20 }, () => c.next())).not.toEqual(sa);
    expect(hashSeed(1)).not.toBe(hashSeed('1'));
  });
  it('is roughly uniform and in range', () => {
    const r = createRng(7);
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 20000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      buckets[Math.floor(v * 10)]++;
    }
    for (const b of buckets) expect(b).toBeGreaterThan(1800);
    expect(r.shuffle([1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(() => r.pick([])).toThrow();
  });
});

describe('units', () => {
  it('parses lengths', () => {
    expect(parseLength('30in')).toBeCloseTo(0.762, 6);
    expect(parseLength('30"')).toBeCloseTo(0.762, 6);
    expect(parseLength('8 ft')).toBeCloseTo(2.4384, 6);
    expect(parseLength("8'")).toBeCloseTo(2.4384, 6);
    expect(parseLength('240cm')).toBeCloseTo(2.4, 6);
    expect(parseLength('2.5')).toBe(2.5);
    expect(parseLength('1yd')).toBeCloseTo(0.9144, 6);
    expect(parseLength('abc')).toBeNaN();
  });
  it('formats', () => {
    expect(formatLength(1500)).toBe('1.50 km');
    expect(formatLength(feet(100), 'imperial')).toBe('100 ft');
    expect(formatLength(feet(5280 * 2), 'imperial')).toBe('2.00 mi');
    expect(formatArea(40468.564224, 'imperial')).toBe('10.0 acres');
    expect(formatArea(20000)).toBe('2.00 ha');
    expect(inches(12)).toBeCloseTo(feet(1), 9);
  });
});

describe('geo', () => {
  it('round-trips lon/lat through the local frame to well under a millimetre', () => {
    const f = new LocalFrame([-93.7, 42.0], 300);
    for (const [e, n] of [
      [0, 0],
      [500, -300],
      [-1200, 800],
      [2000, 2000],
    ] as [number, number][]) {
      const ll = f.toLonLat([e, n]);
      const back = f.toLocal(ll);
      expect(Math.abs(back[0] - e)).toBeLessThan(1e-4);
      expect(Math.abs(back[1] - n)).toBeLessThan(1e-4);
    }
  });
  it('measures ground distances correctly', () => {
    const f = new LocalFrame([-93.7, 42.0]);
    // One degree of latitude near 42N is about 111,050 m.
    const p = f.toLocal([-93.7, 42.01]);
    expect(p[1]).toBeGreaterThan(1110.0);
    expect(p[1]).toBeLessThan(1111.2);
    expect(Math.abs(p[0])).toBeLessThan(1e-6);
  });
  it('computes areas and orientation', () => {
    const rect = rectangle(200, 100, 17);
    expect(lonLatArea(rect)).toBeCloseTo(20000, -1);
    expect(toAcres(lonLatArea(rect))).toBeCloseTo(4.94, 1);
    expect(
      signedArea([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]),
    ).toBe(1);
    expect(
      pointInRings(
        [0.5, 0.5],
        [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
        ],
      ),
    ).toBe(true);
    expect(
      pointInRings(
        [1.5, 0.5],
        [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
        ],
      ),
    ).toBe(false);
  });
  it('estimates row heading from the longest edge', () => {
    expect(estimateRowHeading(rectangle(300, 100, 0))).toBeCloseTo(90, 0);
    expect(estimateRowHeading(rectangle(100, 300, 0))).toBeCloseTo(0, 0);
    const h = estimateRowHeading(rectangle(300, 100, 30));
    expect(Math.min(Math.abs(h - 60), Math.abs(h - 240))).toBeLessThan(0.5);
  });
  it('labels bearings', () => {
    expect(bearingOf([1, 0])).toBeCloseTo(90);
    expect(bearingOf([0, -1])).toBeCloseTo(180);
    expect(compassOf(359)).toBe('N');
    expect(compassOf(44)).toBe('NE');
    expect(compassOf(-90)).toBe('W');
  });
});
