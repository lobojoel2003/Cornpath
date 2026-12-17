/**
 * Clue stations: numbered posts at decision points along the solution, evenly spread, each
 * recording which way is correct (for trivia boards: "right answer points the way").
 */
import { bearingOf, compassOf, type Compass, type LonLat, type Vec2 } from './geo.js';
import type { GridFrame } from './grid.js';
import { dirVector, type Dir, type MazeGenResult, type MazeNode } from './maze.js';

export interface ClueStation {
  /** 1-based station number, in solution order. */
  number: number;
  position: LonLat;
  /** Position in grid coordinates. */
  grid: Vec2;
  /** Distance along the solution from the entrance, meters. */
  distance: number;
  /** Bearing of the correct way on, degrees clockwise from north. */
  heading: number;
  /** Eight-point compass label of the correct way on. */
  direction: Compass;
  /** Number of ways on from here, not counting the way you came in. */
  choices: number;
}

/** Cumulative lengths in meters along a grid polyline. */
export function cumulativeLengths(points: readonly Vec2[], frame: GridFrame): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Vec2;
    const b = points[i] as Vec2;
    out.push(
      (out[i - 1] as number) + Math.hypot((b[0] - a[0]) * frame.sx, (b[1] - a[1]) * frame.sy),
    );
  }
  return out;
}

function projectOnto(
  p: Vec2,
  points: readonly Vec2[],
  cum: readonly number[],
  frame: GridFrame,
): number {
  let best = Infinity;
  let along = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Vec2;
    const b = points[i] as Vec2;
    const ax = (b[0] - a[0]) * frame.sx;
    const ay = (b[1] - a[1]) * frame.sy;
    const qx = (p[0] - a[0]) * frame.sx;
    const qy = (p[1] - a[1]) * frame.sy;
    const len2 = ax * ax + ay * ay;
    const t = len2 > 0 ? Math.max(0, Math.min(1, (qx * ax + qy * ay) / len2)) : 0;
    const d = Math.hypot(qx - t * ax, qy - t * ay);
    if (d < best) {
      best = d;
      along = (cum[i - 1] as number) + t * Math.sqrt(len2);
    }
  }
  return along;
}

export function placeClueStations(
  maze: MazeGenResult,
  solution: readonly Vec2[],
  frame: GridFrame,
  count: number,
): ClueStation[] {
  if (count <= 0 || solution.length < 2) return [];
  const W = frame.width;
  const H = frame.height;
  const degree = new Map<number, number>();
  const bump = (n: number): void => {
    degree.set(n, (degree.get(n) ?? 0) + 1);
  };
  for (const e of maze.open) {
    const edge = maze.edges[e];
    if (!edge) continue;
    bump(edge.a);
    bump(edge.b);
  }
  if (maze.entrance) bump(maze.entrance.node);
  if (maze.exit) bump(maze.exit.node);

  // Which lattice block owns each cell.
  const owner = new Int32Array(W * H).fill(-1);
  const blockW = maze.lattice.px;
  const blockH = maze.lattice.py;
  maze.nodes.forEach((node, n) => {
    if (node.kind !== 'cell' || !maze.visited[n]) return;
    for (let y = node.y; y < node.y + blockH; y++)
      for (let x = node.x; x < node.x + blockW; x++) owner[y * W + x] = n;
  });

  // Walk the solution and record the blocks it passes through, in order.
  const cum = cumulativeLengths(solution, frame);
  const total = cum[cum.length - 1] as number;
  interface Visit {
    node: number;
    along: number;
    exit: Vec2 | null;
  }
  const visits: Visit[] = [];
  const seen = new Set<number>();
  for (let i = 1; i < solution.length; i++) {
    const a = solution[i - 1] as Vec2;
    const b = solution[i] as Vec2;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len * 2));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      const n = cx >= 0 && cy >= 0 && cx < W && cy < H ? (owner[cy * W + cx] as number) : -1;
      const cur = visits[visits.length - 1];
      if (cur && n !== cur.node && !cur.exit) cur.exit = [x, y];
      if (n >= 0 && n !== cur?.node && !seen.has(n)) {
        const node = maze.nodes[n] as MazeNode;
        seen.add(n);
        visits.push({ node: n, along: projectOnto(node.center, solution, cum, frame), exit: null });
      }
    }
  }

  interface Candidate {
    node: number;
    dir: Dir;
    along: number;
    choices: number;
    order: number;
  }
  const candidates: Candidate[] = [];
  visits.forEach((v, order) => {
    if (!v.exit || v.node === maze.entrance?.node || v.node === maze.exit?.node) return;
    const node = maze.nodes[v.node] as MazeNode;
    const dx = v.exit[0] - node.center[0];
    const dy = v.exit[1] - node.center[1];
    const dir: Dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy >= 0 ? 1 : 3;
    candidates.push({
      node: v.node,
      dir,
      along: v.along,
      choices: (degree.get(v.node) ?? 1) - 1,
      order,
    });
  });

  const chosen: Candidate[] = [];
  const spacing = total / (count + 1);
  let lastOrder = -1;
  for (let s = 1; s <= count; s++) {
    const target = s * spacing;
    let best: Candidate | undefined;
    let bestScore = Infinity;
    for (const c of candidates) {
      if (c.order <= lastOrder) continue;
      const score = Math.abs(c.along - target) + (c.choices >= 2 ? 0 : spacing * 0.6);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) break;
    chosen.push(best);
    lastOrder = best.order;
  }
  return chosen.map((c, i) => {
    const node = maze.nodes[c.node] as MazeNode;
    const [dx, dy] = dirVector(c.dir);
    const ax = frame.axisX;
    const ay = frame.axisY;
    const heading = bearingOf([dx * ax[0] + dy * ay[0], dx * ax[1] + dy * ay[1]]);
    return {
      number: i + 1,
      position: frame.toLonLat(node.center[0], node.center[1]),
      grid: [node.center[0], node.center[1]] as Vec2,
      distance: Math.round(c.along * 10) / 10,
      heading: Math.round(heading * 10) / 10,
      direction: compassOf(heading),
      choices: c.choices,
    };
  });
}
