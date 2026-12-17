import { describe, expect, it } from 'vitest';
import {
  CELL,
  DIFFICULTY,
  bitmapFromGray,
  createRng,
  designMaze,
  generateMaze,
  getFrame,
  inches,
  rasterizeVector,
  resolveOptions,
  textBitmap,
  themeBitmap,
  thinWalls,
  type DesignInput,
  type Difficulty,
} from '../src/index.js';
import { dilateBy } from '../src/morph.js';
import { SAMPLE_FIELD, randomField, rectangle } from './helpers.js';

const base = (over: Partial<DesignInput> = {}): DesignInput => ({
  field: { boundary: SAMPLE_FIELD },
  rows: { spacing: inches(30) },
  ...over,
});

describe('designMaze', () => {
  it('designs a solvable, mower-ready maze with art and clue stations', () => {
    const d = designMaze(
      base({
        art: [
          { bitmap: themeBitmap('pumpkin'), width: 110 },
          { bitmap: textBitmap('CORN 2026'), width: 120, center: [-93.70262, 42.00806] },
        ],
        maze: { seed: 'test', clueStations: 5 },
      }),
    );
    expect(d.checks.passed).toBe(true);
    expect(d.checks.solvable).toBe(true);
    expect(d.checks.mowerWidthOk).toBe(true);
    expect(d.checks.allReachable).toBe(true);
    expect(d.checks.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(d.entrance).not.toBeNull();
    expect(d.exit).not.toBeNull();
    expect(d.solution!.length).toBeGreaterThan(d.stats.directDistance);
    expect(d.stations).toHaveLength(5);
    // Stations are numbered in order along the solution.
    for (let i = 1; i < d.stations.length; i++) {
      expect(d.stations[i]!.distance).toBeGreaterThan(d.stations[i - 1]!.distance);
    }
    expect(d.stats.artPieces).toBeGreaterThan(5);
    expect(d.stats.cutPercent).toBeGreaterThan(20);
    expect(d.stats.cutPercent).toBeLessThan(75);
    expect(d.stats.rowCutCount).toBeGreaterThan(100);
    expect(d.generator).toMatch(/^cornpath \d/);
  });

  it('is deterministic for a seed and varies across seeds', () => {
    const a = designMaze(base({ maze: { seed: 'same' } }));
    const b = designMaze(base({ maze: { seed: 'same' } }));
    const c = designMaze(base({ maze: { seed: 'different' } }));
    expect(b.cells).toEqual(a.cells);
    expect(b.solution).toEqual(a.solution);
    expect(c.cells).not.toEqual(a.cells);
  });

  it('places the entrance near the requested spot', () => {
    const corner: [number, number] = [-93.70118, 42.00986];
    const d = designMaze(base({ maze: { entrance: corner, seed: 'gate' } }));
    const frame = getFrame(d);
    const e = frame.local.toLocal(d.entrance!.position);
    const c = frame.local.toLocal(corner);
    expect(Math.hypot(e[0] - c[0], e[1] - c[1])).toBeLessThan(30);
  });

  it('honours the requested exit', () => {
    const spot: [number, number] = [-93.70412, 42.0095];
    const d = designMaze(base({ maze: { exit: spot, seed: 'exit' } }));
    const frame = getFrame(d);
    const e = frame.local.toLocal(d.exit!.position);
    const c = frame.local.toLocal(spot);
    expect(Math.hypot(e[0] - c[0], e[1] - c[1])).toBeLessThan(30);
  });

  it('makes harder mazes longer than easy ones', () => {
    const lengths = (['easy', 'hard'] as Difficulty[]).map((difficulty) => {
      let total = 0;
      for (const seed of ['a', 'b', 'c']) {
        total += designMaze(base({ maze: { difficulty, seed } })).stats.solutionLength;
      }
      return total;
    });
    expect(lengths[1]).toBeGreaterThan(lengths[0]! * 1.5);
  });

  it('rounds widths up to whole rows and never cuts paths narrower than the mower', () => {
    const o = resolveOptions(base({ maze: { pathWidth: 1, mowerWidth: 2 } }));
    expect(o.pathWidth).toBe(2);
    expect(o.cells.path[0]).toBe(3);
    expect(o.cells.mower[0]).toBe(3);
  });

  it('keeps walls between unrelated paths at least the wall width when there is no art', () => {
    const d = designMaze(base({ maze: { seed: 'walls', difficulty: 'easy' } }));
    const [wx, wy] = d.options.cells.wall;
    const thin = thinWalls(d.cells, d.grid.width, d.grid.height, wx, wy);
    expect(thin.reduce((s, v) => s + v, 0)).toBe(0);
    expect(d.checks.issues).toEqual([]);
  });

  it('supports holes in the field, outline art and rotated art', () => {
    const boundary = rectangle(180, 140, 12);
    const hole = rectangle(14, 14, 0, [-93.7003, 42.0003]);
    const logo = new Uint8Array(60 * 60);
    for (let y = 0; y < 60; y++)
      for (let x = 0; x < 60; x++)
        logo[y * 60 + x] = (x - 30) ** 2 + (y - 30) ** 2 < 26 ** 2 ? 0 : 255;
    const d = designMaze({
      field: { boundary, holes: [hole] },
      rows: { spacing: 0.76, heading: 12 },
      art: [{ bitmap: bitmapFromGray(logo, 60, 60), width: 60, mode: 'outline', rotation: 30 }],
      maze: { seed: 'holes', difficulty: 'hard' },
    });
    expect(d.checks.passed).toBe(true);
    const frame = getFrame(d);
    const h = frame.fromLonLat([-93.7003, 42.0003]);
    expect(d.cells[Math.floor(h[1]) * d.grid.width + Math.floor(h[0])]).toBe(CELL.OUTSIDE);
    // Solid interior of the outlined disc stays standing corn.
    const c = frame.fromLonLat(frame.local.toLonLat([0, 0]));
    expect(d.cells[Math.floor(c[1]) * d.grid.width + Math.floor(c[0])]).toBe(CELL.CORN);
  });

  it('joins art that is enclosed by other art (a hub inside a wheel)', () => {
    const wheel = rasterizeVector(
      {
        width: 100,
        height: 100,
        shapes: [
          { kind: 'circle', center: [50, 50], radius: 44, width: 3 },
          { kind: 'circle', center: [50, 50], radius: 30, width: 3 },
        ],
      },
      400,
    );
    const d = designMaze({
      field: { boundary: rectangle(200, 200) },
      rows: { spacing: 0.762, heading: 0 },
      art: [{ bitmap: wheel, width: 50 }],
      maze: { seed: 'wheel' },
    });
    expect(d.checks.issues.map((i) => i.code)).not.toContain('art-island');
    expect(d.checks.passed).toBe(true);
    expect(d.stats.artPieces).toBe(2);
  });

  it('reports a field that is too small', () => {
    expect(() =>
      designMaze({ field: { boundary: rectangle(8, 8) }, rows: { spacing: 0.76 } }),
    ).toThrow(/too small/);
  });

  it('passes every check on random fields, seeds and difficulties', () => {
    const rng = createRng('property');
    for (let t = 0; t < 18; t++) {
      const difficulty = (['easy', 'medium', 'hard'] as Difficulty[])[t % 3]!;
      const boundary = randomField(`field-${t}`, 120 + rng.int(120));
      const withArt = t % 2 === 0;
      const d = designMaze({
        field: { boundary },
        rows: { spacing: [0.762, 0.5, 0.965][t % 3]!, heading: rng.next() * 180 },
        art: withArt
          ? [
              {
                bitmap: themeBitmap(
                  ['star', 'heart', 'barn', 'tractor', 'corn', 'sunflower'][t % 6]!,
                ),
                width: 70,
                rotation: rng.int(360),
              },
            ]
          : [],
        maze: { difficulty, seed: `seed-${t}`, clueStations: 4 },
      });
      const msg = `case ${t}: ${JSON.stringify(d.checks.issues.map((i) => i.code))}`;
      expect(d.checks.solvable, msg).toBe(true);
      expect(d.checks.mowerWidthOk, msg).toBe(true);
      expect(d.checks.passed, msg).toBe(true);
      expect(d.stations.length, msg).toBeGreaterThan(0);
    }
  });
});

describe('generateMaze', () => {
  it('builds a perfect maze (a spanning tree) at hard difficulty without art', () => {
    const W = 80;
    const H = 60;
    const field = new Uint8Array(W * H);
    for (let y = 5; y < H - 5; y++) for (let x = 5; x < W - 5; x++) field[y * W + x] = 1;
    const exterior = new Uint8Array(W * H);
    for (let i = 0; i < field.length; i++) exterior[i] = field[i] ? 0 : 1;
    const inner = dilateBy(new Uint8Array(W * H), W, H, 0, 0);
    for (let y = 8; y < H - 8; y++) for (let x = 8; x < W - 8; x++) inner[y * W + x] = 1;
    const result = generateMaze({
      width: W,
      height: H,
      field,
      inner,
      exterior,
      art: new Uint8Array(W * H),
      reserved: new Uint8Array(W * H),
      px: 3,
      py: 3,
      wx: 2,
      wy: 2,
      apron: 3,
      profile: DIFFICULTY.hard,
      rng: createRng('tree'),
      entranceTarget: [40, 1000],
    });
    const visited = result.visited.reduce((s, v) => s + v, 0);
    expect(visited).toBe(result.lattice.nodes);
    expect(result.open.length).toBe(visited - 1);
    expect(result.entrance).not.toBeNull();
    expect(result.exit).not.toBeNull();
    expect(result.route[0]).toBe(result.entrance!.node);
    expect(result.route.at(-1)).toBe(result.exit!.node);
  });
});
