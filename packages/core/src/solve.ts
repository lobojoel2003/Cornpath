/**
 * Solvability proofs. A rectangular "agent" (a mower deck or a path-wide walker) moves cell by
 * cell, including diagonally, through mowed cells only. If it can travel from the entrance apron
 * to the exit apron, the maze is solvable at that width; the route it takes is the solution.
 */
import type { Vec2 } from './geo.js';
import { CELL } from './grid.js';
import { fitPositions } from './morph.js';

/** Cells an agent can stand on: mowed paths and the entrance/exit aprons. */
export function walkable(cells: Uint8Array): Uint8Array {
  const out = new Uint8Array(cells.length);
  for (let i = 0; i < cells.length; i++)
    out[i] = cells[i] === CELL.PATH || cells[i] === CELL.APRON ? 1 : 0;
  return out;
}

const STEPS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export interface AgentSearch {
  /** Positions (top-left of the agent box) where the agent fits. */
  free: Uint8Array;
  /** BFS parent for every reached position (-1 = start, -2 = unreached). */
  parent: Int32Array;
  /** Reached positions. */
  reached: Uint8Array;
}

/** Breadth-first search of agent positions from every start position. */
export function searchAgent(
  walk: Uint8Array,
  W: number,
  H: number,
  ax: number,
  ay: number,
  starts: Uint8Array,
): AgentSearch {
  const free = fitPositions(walk, W, H, ax, ay);
  const parent = new Int32Array(W * H).fill(-2);
  const reached = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] && free[i]) {
      parent[i] = -1;
      reached[i] = 1;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const p = queue[head++] as number;
    const x = p % W;
    const y = (p - x) / W;
    for (const [dx, dy] of STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const q = ny * W + nx;
      if (!free[q] || reached[q]) continue;
      reached[q] = 1;
      parent[q] = p;
      queue[tail++] = q;
    }
  }
  return { free, parent, reached };
}

/** Agent positions whose box lies entirely inside the marked gate cells. */
export function gatePositions(
  gates: Uint8Array,
  mark: number,
  W: number,
  H: number,
  ax: number,
  ay: number,
): Uint8Array {
  const m = new Uint8Array(gates.length);
  for (let i = 0; i < gates.length; i++) m[i] = gates[i] === mark ? 1 : 0;
  return fitPositions(m, W, H, ax, ay);
}

/** Path of agent positions to the first reached goal, or null. */
export function tracePath(search: AgentSearch, goals: Uint8Array): number[] | null {
  for (let i = 0; i < goals.length; i++) {
    if (goals[i] && search.reached[i]) {
      const path: number[] = [];
      for (let p = i; p >= 0; p = search.parent[p] as number) path.push(p);
      return path.reverse();
    }
  }
  return null;
}

/**
 * Shortcut a staircase path into straight segments while every intermediate agent position
 * stays free (string pulling), then return box centres in grid coordinates.
 */
export function smoothPath(
  path: readonly number[],
  free: Uint8Array,
  W: number,
  ax: number,
  ay: number,
): Vec2[] {
  if (path.length === 0) return [];
  const xy = (p: number): Vec2 => [p % W, Math.floor(p / W)];
  const isFree = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < W && free[y * W + x] === 1;
  const visible = (a: Vec2, b: Vec2): boolean => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 3;
    for (let s = 1; s < steps; s++) {
      const x = a[0] + (dx * s) / steps;
      const y = a[1] + (dy * s) / steps;
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const x1 = Math.ceil(x);
      const y1 = Math.ceil(y);
      if (!isFree(x0, y0) || !isFree(x1, y0) || !isFree(x0, y1) || !isFree(x1, y1)) return false;
    }
    return true;
  };
  const pts = path.map(xy);
  const out: Vec2[] = [pts[0] as Vec2];
  let i = 0;
  while (i < pts.length - 1) {
    let j = i + 1;
    while (j + 1 < pts.length && visible(pts[i] as Vec2, pts[j + 1] as Vec2)) j++;
    out.push(pts[j] as Vec2);
    i = j;
  }
  return out.map(([x, y]) => [x + ax / 2, y + ay / 2]);
}
