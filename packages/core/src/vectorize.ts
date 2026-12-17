/**
 * Raster to vector: exact cell-edge outlines of mowed areas, and per-row cut segments.
 */
import type { Vec2 } from './geo.js';
import { labelComponents } from './morph.js';

/** A polygon as rings in grid coordinates: [outer, ...holes]. Rings are open (no repeated vertex). */
export type GridPolygon = Vec2[][];

/**
 * Trace the outlines of every 4-connected region of set cells. Outer rings run clockwise on
 * screen (y down), holes counter-clockwise. Collinear vertices are removed.
 */
export function traceRegions(mask: Uint8Array, W: number, H: number): GridPolygon[] {
  const V = W + 1;
  const set = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
  // Directed boundary edges with the region on the right (screen coordinates).
  const from: number[] = [];
  const to: number[] = [];
  const dir: number[] = []; // 0 right, 1 down, 2 left, 3 up
  const out = new Map<number, number[]>();
  const add = (x0: number, y0: number, x1: number, y1: number, d: number): void => {
    const e = from.length;
    const a = y0 * V + x0;
    from.push(a);
    to.push(y1 * V + x1);
    dir.push(d);
    const list = out.get(a);
    if (list) list.push(e);
    else out.set(a, [e]);
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!set(x, y)) continue;
      if (!set(x, y - 1)) add(x, y, x + 1, y, 0);
      if (!set(x + 1, y)) add(x + 1, y, x + 1, y + 1, 1);
      if (!set(x, y + 1)) add(x + 1, y + 1, x, y + 1, 2);
      if (!set(x - 1, y)) add(x, y + 1, x, y, 3);
    }
  }
  const used = new Uint8Array(from.length);
  const { labels } = labelComponents(mask, W, H);
  const outers = new Map<number, Vec2[]>();
  const holes = new Map<number, Vec2[][]>();
  const order: number[] = [];
  for (let start = 0; start < from.length; start++) {
    if (used[start]) continue;
    const ring: Vec2[] = [];
    let e = start;
    let prevDir = -1;
    for (;;) {
      used[e] = 1;
      const d = dir[e] as number;
      if (d !== prevDir) {
        const v = from[e] as number;
        ring.push([v % V, Math.floor(v / V)]);
        prevDir = d;
      }
      const candidates = (out.get(to[e] as number) ?? []).filter((c) => !used[c] || c === start);
      // At a saddle vertex, always turn right so diagonal neighbours stay separate regions.
      const next =
        candidates.length > 1 ? candidates.find((c) => dir[c] === (d + 1) % 4) : candidates[0];
      if (next === undefined || next === start) break;
      e = next;
    }
    // Drop a duplicate first/last vertex created by a straight run across the start.
    if (ring.length > 1 && dir[start] === prevDir) ring.shift();
    // Which region is this ring around? The cell to the right of the first edge.
    const fe = start;
    const fv = from[fe] as number;
    const fx = fv % V;
    const fy = Math.floor(fv / V);
    const d = dir[fe] as number;
    const cell =
      d === 0 ? [fx, fy] : d === 1 ? [fx - 1, fy] : d === 2 ? [fx - 1, fy - 1] : [fx, fy - 1];
    const label = labels[(cell[1] as number) * W + (cell[0] as number)] as number;
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i] as Vec2;
      const q = ring[(i + 1) % ring.length] as Vec2;
      area += p[0] * q[1] - q[0] * p[1];
    }
    if (area > 0) {
      outers.set(label, ring);
      order.push(label);
    } else {
      const list = holes.get(label);
      if (list) list.push(ring);
      else holes.set(label, [ring]);
    }
  }
  return order.map((label) => [outers.get(label) as Vec2[], ...(holes.get(label) ?? [])]);
}

/** A cut along one planted row. */
export interface RowCut {
  /** Column index in the grid. */
  column: number;
  /** First and last+1 grid row of the cut. */
  from: number;
  to: number;
}

/** Runs of set cells down each column (each column is one planted row). */
export function rowCuts(mask: Uint8Array, W: number, H: number): RowCut[] {
  const cuts: RowCut[] = [];
  for (let x = 0; x < W; x++) {
    let start = -1;
    for (let y = 0; y <= H; y++) {
      const on = y < H && mask[y * W + x] === 1;
      if (on && start < 0) start = y;
      else if (!on && start >= 0) {
        cuts.push({ column: x, from: start, to: y });
        start = -1;
      }
    }
  }
  return cuts;
}
