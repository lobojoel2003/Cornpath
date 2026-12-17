/**
 * Field-readiness checks: mower width everywhere, reachability, thin walls and the
 * solvability proof.
 */
import type { LonLat } from './geo.js';
import { CELL, type GridFrame } from './grid.js';
import { andNot, labelComponents, stampBoxes } from './morph.js';
import { gatePositions, searchAgent, tracePath, walkable } from './solve.js';

export type IssueCode =
  | 'unsolvable'
  | 'no-entrance'
  | 'no-exit'
  | 'narrow-path'
  | 'unreachable-path'
  | 'art-island'
  | 'thin-wall';

export interface Issue {
  severity: 'error' | 'warning';
  code: IssueCode;
  message: string;
  /** Representative locations (centre of each problem spot, largest first, at most 12). */
  where: LonLat[];
  /** Number of separate problem spots, when the issue is about spots. */
  count?: number;
}

export interface CheckReport {
  /**
   * True when the maze is solvable at mower width and every path is mower-wide and reachable
   * (art pieces that could not be joined only raise a warning).
   */
  passed: boolean;
  /** A mower-wide route exists from the entrance to the exit. */
  solvable: boolean;
  /** Every mowed cell is covered by a mower-wide pass. */
  mowerWidthOk: boolean;
  /** Every mowed cell can be reached from the entrance at mower width. */
  allReachable: boolean;
  /** Mower width checked against, meters. */
  mowerWidth: number;
  /** Designed path width, meters. */
  pathWidth: number;
  /** Narrowest corn wall between two different paths, meters (designed minimum). */
  wallWidth: number;
  /** Mowed area that is narrower than the mower, square meters. */
  narrowArea: number;
  /** Mowed area that cannot be reached from the entrance, square meters. */
  unreachableArea: number;
  issues: Issue[];
}

export interface CheckInput {
  frame: GridFrame;
  cells: Uint8Array;
  gates: Uint8Array;
  /** Mower box in cells. */
  mx: number;
  my: number;
  /** Requested wall width in cells. */
  wx: number;
  wy: number;
  pathWidth: number;
  mowerWidth: number;
  wallWidth: number;
  hasEntrance: boolean;
  hasExit: boolean;
  artIslands: number;
}

/** Centres of the larger connected spots of a mask, biggest first. */
function spots(
  mask: Uint8Array,
  frame: GridFrame,
  limit = 12,
): { where: LonLat[]; cells: number; count: number } {
  const { width: W, height: H } = frame;
  const { labels, count } = labelComponents(mask, W, H);
  const acc = new Float64Array(count * 3);
  let cells = 0;
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i] as number;
    if (l < 0) continue;
    cells++;
    const x = i % W;
    acc[l * 3] = (acc[l * 3] as number) + x + 0.5;
    acc[l * 3 + 1] = (acc[l * 3 + 1] as number) + (i - x) / W + 0.5;
    acc[l * 3 + 2] = (acc[l * 3 + 2] as number) + 1;
  }
  const order = Array.from({ length: count }, (_, i) => i).sort(
    (a, b) => (acc[b * 3 + 2] as number) - (acc[a * 3 + 2] as number),
  );
  const where = order.slice(0, limit).map((l) => {
    const n = acc[l * 3 + 2] as number;
    return frame.toLonLat((acc[l * 3] as number) / n, (acc[l * 3 + 1] as number) / n);
  });
  return { where, cells, count };
}

/** Corn cells in a run between two mowed cells that is shorter than the minimum wall. */
export function thinWalls(
  cells: Uint8Array,
  W: number,
  H: number,
  wx: number,
  wy: number,
): Uint8Array {
  const out = new Uint8Array(W * H);
  const mowed = (i: number): boolean => cells[i] === CELL.PATH || cells[i] === CELL.APRON;
  const scan = (len: number, stride: number, base: number, minRun: number): void => {
    let start = -1;
    let prevMowed = false;
    for (let k = 0; k <= len; k++) {
      const i = base + k * stride;
      const corn = k < len && cells[i] === CELL.CORN;
      if (corn) {
        if (start < 0) start = k;
        continue;
      }
      if (start >= 0) {
        const run = k - start;
        if (prevMowed && k < len && mowed(i) && run < minRun) {
          for (let r = start; r < k; r++) out[base + r * stride] = 1;
        }
        start = -1;
      }
      prevMowed = k < len && mowed(i);
    }
  };
  for (let y = 0; y < H; y++) scan(W, 1, y * W, wx);
  for (let x = 0; x < W; x++) scan(H, W, x, wy);
  return out;
}

export interface CheckResult {
  report: CheckReport;
  /** Agent route (positions) for the mower, if solvable. */
  mowerRoute: number[] | null;
}

export function runChecks(input: CheckInput): CheckResult {
  const { frame, cells, gates, mx, my } = input;
  const { width: W, height: H } = frame;
  const cellArea = frame.cellArea;
  const issues: Issue[] = [];
  const walk = walkable(cells);

  // 1. Mower width: every mowed cell must be swept by some mower-sized box of mowed cells.
  const starts = gatePositions(gates, 1, W, H, mx, my);
  const goals = gatePositions(gates, 2, W, H, mx, my);
  const search = searchAgent(walk, W, H, mx, my, starts);
  const sweepable = stampBoxes(search.free, W, H, mx, my);
  const pathCells = new Uint8Array(W * H);
  for (let i = 0; i < cells.length; i++) pathCells[i] = cells[i] === CELL.PATH ? 1 : 0;
  const narrow = andNot(pathCells, sweepable);
  const narrowSpots = spots(narrow, frame);
  const mowerWidthOk = narrowSpots.cells === 0;
  if (!mowerWidthOk) {
    issues.push({
      severity: 'error',
      code: 'narrow-path',
      message: `${narrowSpots.cells} grid cells (${Math.round(narrowSpots.cells * cellArea)} m²) are narrower than the mower.`,
      where: narrowSpots.where,
      count: narrowSpots.count,
    });
  }

  // 2. Reachability at mower width.
  const reachedCover = stampBoxes(search.reached, W, H, mx, my);
  const unreachable = andNot(andNot(pathCells, reachedCover), narrow);
  const unreachableSpots = spots(unreachable, frame);
  const allReachable = unreachableSpots.cells === 0 && input.hasEntrance;
  if (unreachableSpots.cells > 0) {
    issues.push({
      severity: input.artIslands > 0 ? 'warning' : 'error',
      code: input.artIslands > 0 ? 'art-island' : 'unreachable-path',
      message:
        input.artIslands > 0
          ? `${input.artIslands} piece(s) of art could not be joined to the maze; they are mowed but closed off (${Math.round(unreachableSpots.cells * cellArea)} m²).`
          : `${Math.round(unreachableSpots.cells * cellArea)} m² of path cannot be reached from the entrance.`,
      where: unreachableSpots.where,
      count: unreachableSpots.count,
    });
  }

  // 3. Solvability proof.
  if (!input.hasEntrance) {
    issues.push({
      severity: 'error',
      code: 'no-entrance',
      message:
        'No entrance could be cut through the field edge. Try a wider border or a different entrance spot.',
      where: [],
    });
  }
  if (input.hasEntrance && !input.hasExit) {
    issues.push({
      severity: 'error',
      code: 'no-exit',
      message:
        'No exit could be cut through the field edge: the art or the border leaves no room near the edge. Try smaller art, a narrower border or another exit spot.',
      where: [],
    });
  }
  const mowerRoute = input.hasEntrance && input.hasExit ? tracePath(search, goals) : null;
  const solvable = mowerRoute !== null;
  if (input.hasEntrance && input.hasExit && !solvable) {
    issues.push({
      severity: 'error',
      code: 'unsolvable',
      message: 'There is no mower-wide route from the entrance to the exit.',
      where: [],
    });
  }

  // 4. Thin walls (warning only: one row of corn still blocks, but visitors can see through).
  const thin = thinWalls(cells, W, H, input.wx, input.wy);
  const thinSpots = spots(thin, frame);
  if (thinSpots.cells > 0) {
    issues.push({
      severity: 'warning',
      code: 'thin-wall',
      message: `${thinSpots.count} spot(s) where the corn between two paths is thinner than ${input.wallWidth.toFixed(2)} m (usually inside the art).`,
      where: thinSpots.where,
      count: thinSpots.count,
    });
  }

  return {
    report: {
      passed: solvable && mowerWidthOk && (allReachable || input.artIslands > 0),
      solvable,
      mowerWidthOk,
      allReachable,
      mowerWidth: input.mowerWidth,
      pathWidth: input.pathWidth,
      wallWidth: input.wallWidth,
      narrowArea: narrowSpots.cells * cellArea,
      unreachableArea: unreachableSpots.cells * cellArea,
      issues,
    },
    mowerRoute,
  };
}
