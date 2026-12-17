import { buildArtMasks, type ArtLayer } from './art.js';
import { runChecks, type CheckReport } from './checks.js';
import { cumulativeLengths, placeClueStations, type ClueStation } from './clues.js';
import { compassOf, bearingOf, type LonLat, type Vec2 } from './geo.js';
import { CELL, GridFrame, type FieldSpec, type RowSpec } from './grid.js';
import { DIFFICULTY, dirVector, generateMaze, type Difficulty, type Gate } from './maze.js';
import { connectedToBorder, erodeBy } from './morph.js';
import { createRng } from './rng.js';
import { gatePositions, searchAgent, smoothPath, tracePath, walkable } from './solve.js';
import { feet } from './units.js';
import { rowCuts } from './vectorize.js';
import { VERSION } from './version.js';

export interface MazeOptions {
  /** Path width in meters; rounded up to whole rows. Default 7 ft. */
  pathWidth?: number;
  /** Mower deck width in meters; every path must fit it. Default 5 ft (60 in deck). */
  mowerWidth?: number;
  /** Minimum standing corn between two paths in meters; rounded up to whole rows. Default 7.5 ft. */
  wallWidth?: number;
  /** Standing corn kept along the field edge in meters. Default: same as wallWidth. */
  borderWidth?: number;
  difficulty?: Difficulty;
  /** Any string or number. The same inputs and seed always give the same maze. */
  seed?: string | number;
  /** Number of clue stations along the solution. Default 6. */
  clueStations?: number;
  /** Preferred entrance location. Default: the southern edge. */
  entrance?: LonLat;
  /** Preferred exit location. Default: chosen by difficulty. */
  exit?: LonLat;
}

export interface DesignInput {
  /** Shown on the visitor map. */
  title?: string;
  subtitle?: string;
  field: FieldSpec;
  rows: RowSpec;
  art?: ArtLayer[];
  maze?: MazeOptions;
}

export interface GateInfo {
  /** Where the gate meets the outside of the field. */
  position: LonLat;
  /** Bearing pointing out of the maze, degrees. */
  heading: number;
}

export interface MazeStats {
  fieldArea: number;
  cutArea: number;
  standingArea: number;
  cutPercent: number;
  /** Approximate total length of trails (cut area / path width), meters. */
  trailLength: number;
  solutionLength: number;
  /** Straight-line entrance to exit distance, meters. */
  directDistance: number;
  deadEnds: number;
  junctions: number;
  /** Junctions passed on the way from entrance to exit. */
  decisions: number;
  /** Planted rows that cross the field. */
  rows: number;
  /** Rows that need at least one cut. */
  rowsCut: number;
  /** Number of separate row cuts (one per mower pass along a row). */
  rowCutCount: number;
  /** Sum of all row-cut lengths, meters. */
  rowCutLength: number;
  artPieces: number;
}

export interface ResolvedOptions {
  pathWidth: number;
  mowerWidth: number;
  wallWidth: number;
  borderWidth: number;
  difficulty: Difficulty;
  seed: string | number;
  clueStations: number;
  /** Sizes in grid cells (x = across rows, y = along rows). */
  cells: {
    path: [number, number];
    mower: [number, number];
    wall: [number, number];
    border: [number, number];
  };
}

/** A finished design. Plain data: safe to postMessage between workers. */
export interface MazeDesign {
  generator: string;
  input: DesignInput;
  options: ResolvedOptions;
  grid: {
    width: number;
    height: number;
    pad: number;
    /** Meters per column (row spacing) and per grid row. */
    sx: number;
    sy: number;
    heading: number;
    rowOffset: number;
  };
  /** Cell states (see CELL). */
  cells: Uint8Array;
  /** Cells that belong to the art. */
  art: Uint8Array;
  entrance: GateInfo | null;
  exit: GateInfo | null;
  /** Solution centre line in grid coordinates and lon/lat. */
  solution: { grid: Vec2[]; path: LonLat[]; length: number } | null;
  stations: ClueStation[];
  checks: CheckReport;
  stats: MazeStats;
  /** Milliseconds spent designing. */
  elapsed: number;
}

const cellsFor = (meters: number, step: number): number =>
  Math.max(1, Math.ceil(meters / step - 1e-6));

export function resolveOptions(input: DesignInput): ResolvedOptions {
  const o = input.maze ?? {};
  const s = input.rows.spacing;
  const t = input.rows.alongStep && input.rows.alongStep > 0 ? input.rows.alongStep : s;
  const mowerWidth = o.mowerWidth ?? feet(5);
  const pathWidth = Math.max(o.pathWidth ?? feet(7), mowerWidth);
  const wallWidth = o.wallWidth ?? feet(7.5);
  const borderWidth = o.borderWidth ?? wallWidth;
  return {
    pathWidth,
    mowerWidth,
    wallWidth,
    borderWidth,
    difficulty: o.difficulty ?? 'medium',
    seed: o.seed ?? 'cornpath',
    clueStations: Math.max(0, Math.min(40, Math.round(o.clueStations ?? 6))),
    cells: {
      path: [cellsFor(pathWidth, s), cellsFor(pathWidth, t)],
      mower: [cellsFor(mowerWidth, s), cellsFor(mowerWidth, t)],
      wall: [cellsFor(wallWidth, s), cellsFor(wallWidth, t)],
      border: [cellsFor(borderWidth, s), cellsFor(borderWidth, t)],
    },
  };
}

const frames = new WeakMap<MazeDesign, GridFrame>();

/** Rebuild (and cache) the planting grid of a design. */
export function getFrame(design: MazeDesign): GridFrame {
  let frame = frames.get(design);
  if (!frame) {
    frame = new GridFrame(design.input.field, design.input.rows, design.grid.pad);
    frames.set(design, frame);
  }
  return frame;
}

function gateInfo(gate: Gate | null, frame: GridFrame): GateInfo | null {
  if (!gate) return null;
  const [dx, dy] = dirVector(gate.dir);
  const ax = frame.axisX;
  const ay = frame.axisY;
  return {
    position: frame.toLonLat(gate.outer[0], gate.outer[1]),
    heading: Math.round(bearingOf([dx * ax[0] + dy * ay[0], dx * ax[1] + dy * ay[1]]) * 10) / 10,
  };
}

/**
 * Design a corn maze: lay the art on the planting grid, fill the rest with a maze, cut an
 * entrance and exit, prove it solvable at mower width and place clue stations.
 */
export function designMaze(input: DesignInput): MazeDesign {
  const started = Date.now();
  const options = resolveOptions(input);
  const [px, py] = options.cells.path;
  const [mx, my] = options.cells.mower;
  const [wx, wy] = options.cells.wall;
  const [bx, by] = options.cells.border;
  const apron = Math.max(px, py);
  const pad = apron + 3;
  const frame = new GridFrame(input.field, input.rows, pad);
  const W = frame.width;
  const H = frame.height;

  const field = frame.rasterizeField();
  const inner = erodeBy(field, W, H, bx, by);
  const outside = new Uint8Array(W * H);
  for (let i = 0; i < outside.length; i++) outside[i] = field[i] ? 0 : 1;
  const exterior = connectedToBorder(outside, W, H);

  // The local frame is anchored at the field centroid, so the field centre is (0, 0).
  const centerEnu: Vec2 = [0, 0];
  const art = buildArtMasks(input.art ?? [], frame, centerEnu, inner, px, py);

  // Default entrance: the southern-most point of the field boundary.
  const outer = frame.fieldEnu[0] as Vec2[];
  const south = outer.reduce((a, b) => (b[1] < a[1] ? b : a));
  const entranceTarget = frame.toGrid(
    input.maze?.entrance ? frame.local.toLocal(input.maze.entrance) : [south[0], south[1] - 1000],
  );
  const exitTarget = input.maze?.exit ? frame.fromLonLat(input.maze.exit) : undefined;

  const rng = createRng(options.seed);
  const maze = generateMaze({
    width: W,
    height: H,
    field,
    inner,
    exterior,
    art: art.path,
    reserved: art.reserved,
    px,
    py,
    wx,
    wy,
    apron,
    profile: DIFFICULTY[options.difficulty],
    rng,
    entranceTarget,
    ...(exitTarget ? { exitTarget } : {}),
  });

  const { report, mowerRoute } = runChecks({
    frame,
    cells: maze.cells,
    gates: maze.gates,
    mx,
    my,
    wx,
    wy,
    pathWidth: px * frame.sx,
    mowerWidth: options.mowerWidth,
    wallWidth: wx * frame.sx,
    hasEntrance: maze.entrance !== null,
    hasExit: maze.exit !== null,
    artIslands: maze.artIslands,
  });

  // Solution centre line: a path-wide walker keeps to the middle of every corridor.
  let solution: MazeDesign['solution'] = null;
  if (maze.entrance && maze.exit) {
    const walk = walkable(maze.cells);
    let sx = px;
    let sy = py;
    let search = searchAgent(walk, W, H, sx, sy, gatePositions(maze.gates, 1, W, H, sx, sy));
    let route = tracePath(search, gatePositions(maze.gates, 2, W, H, sx, sy));
    if (!route && mowerRoute) {
      sx = mx;
      sy = my;
      search = searchAgent(walk, W, H, sx, sy, gatePositions(maze.gates, 1, W, H, sx, sy));
      route = mowerRoute;
    }
    if (route) {
      const grid = smoothPath(route, search.free, W, sx, sy);
      const cum = cumulativeLengths(grid, frame);
      solution = {
        grid,
        path: grid.map(([x, y]) => frame.toLonLat(x, y)),
        length: Math.round((cum[cum.length - 1] as number) * 10) / 10,
      };
    }
  }

  const stations = solution
    ? placeClueStations(maze, solution.grid, frame, options.clueStations)
    : [];

  // Stats.
  let fieldCells = 0;
  let cutCells = 0;
  const cutMask = new Uint8Array(W * H);
  for (let i = 0; i < maze.cells.length; i++) {
    if (maze.cells[i] !== CELL.OUTSIDE && maze.cells[i] !== CELL.APRON) fieldCells++;
    if (maze.cells[i] === CELL.PATH) {
      cutCells++;
      cutMask[i] = 1;
    }
  }
  const cuts = rowCuts(cutMask, W, H);
  let rows = 0;
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      if (field[y * W + x]) {
        rows++;
        break;
      }
    }
  }
  const cellArea = frame.cellArea;
  const entrance = gateInfo(maze.entrance, frame);
  const exit = gateInfo(maze.exit, frame);
  const directDistance =
    maze.entrance && maze.exit
      ? Math.hypot(
          (maze.entrance.outer[0] - maze.exit.outer[0]) * frame.sx,
          (maze.entrance.outer[1] - maze.exit.outer[1]) * frame.sy,
        )
      : 0;
  const decisions = maze.route.filter((n) => {
    let d = 0;
    for (const e of maze.open) {
      const edge = maze.edges[e];
      if (edge && (edge.a === n || edge.b === n)) d++;
    }
    return d >= 3;
  }).length;

  const stats: MazeStats = {
    fieldArea: Math.round(fieldCells * cellArea),
    cutArea: Math.round(cutCells * cellArea),
    standingArea: Math.round((fieldCells - cutCells) * cellArea),
    cutPercent: fieldCells ? Math.round((1000 * cutCells) / fieldCells) / 10 : 0,
    trailLength: Math.round((cutCells * cellArea) / (px * frame.sx)),
    solutionLength: solution?.length ?? 0,
    directDistance: Math.round(directDistance),
    deadEnds: maze.deadEnds,
    junctions: maze.junctions,
    decisions,
    rows,
    rowsCut: new Set(cuts.map((c) => c.column)).size,
    rowCutCount: cuts.length,
    rowCutLength: Math.round(cuts.reduce((s, c) => s + (c.to - c.from) * frame.sy, 0)),
    artPieces: maze.artComponents,
  };

  return {
    generator: `cornpath ${VERSION}`,
    input,
    options,
    grid: {
      width: W,
      height: H,
      pad,
      sx: frame.sx,
      sy: frame.sy,
      heading: frame.heading,
      rowOffset: frame.rowOffset,
    },
    cells: maze.cells,
    art: art.path,
    entrance,
    exit,
    solution,
    stations,
    checks: report,
    stats,
    elapsed: Date.now() - started,
  };
}

/** Compass label for a gate heading, e.g. "S". */
export function gateDirection(gate: GateInfo): string {
  return compassOf(gate.heading);
}
