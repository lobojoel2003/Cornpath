/**
 * Art-aware maze generation on the planting grid.
 *
 * The maze lives on a lattice of path blocks (px x py cells) separated by corn walls (wx x wy
 * cells). Each connected piece of art becomes a single "room" node of the maze graph; short
 * straight connectors join lattice blocks to the art. A growing-tree spanning tree over this
 * graph is a perfect maze; braiding then adds loops for easier difficulties. Every carving is
 * kept at least one wall width away from any carving it is not supposed to join, so the walls
 * between unrelated corridors are never thinner than the requested wall width.
 */
import type { Vec2 } from './geo.js';
import { CELL } from './grid.js';
import { SummedArea, fitPositions, labelComponents } from './morph.js';
import { searchAgent } from './solve.js';
import type { Rng } from './rng.js';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface DifficultyProfile {
  /** Growing-tree: probability of continuing from the newest cell (long winding corridors). */
  newest: number;
  /** Fraction of dead ends opened into loops. */
  braid: number;
  /** Fraction of possible connections into each art room that are used. */
  artLinks: number;
  /** Where the exit goes, as a fraction of the longest possible route. */
  exitQuantile: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyProfile> = {
  easy: { newest: 0.3, braid: 0.45, artLinks: 0.6, exitQuantile: 0.55 },
  medium: { newest: 0.65, braid: 0.15, artLinks: 0.3, exitQuantile: 0.85 },
  hard: { newest: 0.92, braid: 0, artLinks: 0.12, exitQuantile: 1 },
};

export interface MazeGenInput {
  width: number;
  height: number;
  /** Field cells. */
  field: Uint8Array;
  /** Field cells far enough from the edge to hold maze paths. */
  inner: Uint8Array;
  /** Outside cells connected to the raster border (not holes inside the field). */
  exterior: Uint8Array;
  /** Art cells to mow. */
  art: Uint8Array;
  /** Cells that must stay standing corn. */
  reserved: Uint8Array;
  px: number;
  py: number;
  wx: number;
  wy: number;
  /** Apron length (cells) outside the field at entrance and exit. */
  apron: number;
  profile: DifficultyProfile;
  rng: Rng;
  /** Preferred entrance location (grid coordinates). */
  entranceTarget: Vec2;
  /** Required exit location (grid coordinates), or undefined to choose by difficulty. */
  exitTarget?: Vec2;
}

/** Directions: 0 = +x, 1 = +y, 2 = -x, 3 = -y (grid axes). */
export type Dir = 0 | 1 | 2 | 3;
const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;

export interface MazeNode {
  kind: 'cell' | 'art';
  /** Lattice block top-left (cell nodes) or a representative art cell (art nodes). */
  x: number;
  y: number;
  /** Centre of the block / art piece in grid coordinates. */
  center: Vec2;
  /** Art component index for art nodes. */
  art?: number;
}

export interface MazeEdge {
  a: number;
  b: number;
  kind: 'lattice' | 'link';
  /** Direction from a to b (lattice edges and links leave cell node `a` this way). */
  dir: Dir;
  /** Cells to carve for this edge. */
  cells: Int32Array;
}

export interface Gate {
  node: number;
  dir: Dir;
  /** Cells inside the field to carve. */
  cells: Int32Array;
  /** Cells just outside the field to carve. */
  apron: Int32Array;
  /** Grid point at the outer end of the gate. */
  outer: Vec2;
}

export interface MazeGenResult {
  cells: Uint8Array;
  /** 1 for entrance-apron cells, 2 for exit-apron cells. */
  gates: Uint8Array;
  nodes: MazeNode[];
  edges: MazeEdge[];
  /** Indices of edges that are carved. */
  open: number[];
  visited: Uint8Array;
  entrance: Gate | null;
  exit: Gate | null;
  /** Maze-graph route from entrance node to exit node. */
  route: number[];
  artComponents: number;
  /** Art pieces a path-wide walker can cross (maze-graph rooms). */
  artRooms: number;
  /** Art components with no carved connection to the rest of the maze. */
  artIslands: number;
  lattice: {
    ox: number;
    oy: number;
    ni: number;
    nj: number;
    nodes: number;
    px: number;
    py: number;
  };
  deadEnds: number;
  junctions: number;
}

const NONE = -1;
const MULTI = -2;

/** For each cell: the single art component within the wall clearance, NONE, or MULTI. */
function artProximity(
  labels: Int32Array,
  W: number,
  H: number,
  rx: number,
  ry: number,
): Int32Array {
  const merge = (a: number, b: number): number =>
    a === NONE ? b : b === NONE ? a : a === b ? a : MULTI;
  const h = new Int32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let v = NONE;
      for (let k = Math.max(0, x - rx); k <= Math.min(W - 1, x + rx) && v !== MULTI; k++) {
        v = merge(v, labels[y * W + k] as number);
      }
      h[y * W + x] = v;
    }
  }
  const out = new Int32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let v = NONE;
      for (let k = Math.max(0, y - ry); k <= Math.min(H - 1, y + ry) && v !== MULTI; k++) {
        v = merge(v, h[k * W + x] as number);
      }
      out[y * W + x] = v;
    }
  }
  return out;
}

export function generateMaze(input: MazeGenInput): MazeGenResult {
  const { width: W, height: H, px, py, wx, wy, rng, profile } = input;
  const Px = px + wx;
  const Py = py + wy;

  // --- Art rooms ---------------------------------------------------------------------------
  const { labels: artLabel, count: artCount } = labelComponents(input.art, W, H);
  const near = artProximity(artLabel, W, H, wx, wy);
  const allowed = new Uint8Array(W * H);
  for (let i = 0; i < allowed.length; i++) {
    allowed[i] = input.inner[i] && near[i] === NONE && !input.reserved[i] ? 1 : 0;
  }
  const sat = new SummedArea(allowed, W, H);

  // --- Lattice placement: the offset that fits the most blocks ----------------------------
  let best = { ox: 0, oy: 0, count: -1 };
  for (let oy = 0; oy < Py; oy++) {
    for (let ox = 0; ox < Px; ox++) {
      let n = 0;
      for (let y = oy; y + py <= H; y += Py) {
        for (let x = ox; x + px <= W; x += Px) if (sat.sum(x, y, px, py) === px * py) n++;
      }
      if (n > best.count) best = { ox, oy, count: n };
    }
  }
  const { ox, oy } = best;
  const ni = Math.max(0, Math.floor((W - ox - px) / Px) + 1);
  const nj = Math.max(0, Math.floor((H - oy - py) / Py) + 1);

  const nodes: MazeNode[] = [];
  const latticeId = new Int32Array(ni * nj).fill(NONE);
  for (let j = 0; j < nj; j++) {
    for (let i = 0; i < ni; i++) {
      const x = ox + i * Px;
      const y = oy + j * Py;
      if (sat.sum(x, y, px, py) === px * py) {
        latticeId[j * ni + i] = nodes.length;
        nodes.push({ kind: 'cell', x, y, center: [x + px / 2, y + py / 2] });
      }
    }
  }
  const cellNodeCount = nodes.length;
  if (cellNodeCount < 2) {
    throw new Error(
      'The field is too small (or too covered by art) for a maze at this path and wall width.',
    );
  }
  // Art rooms: pieces of art a path-wide walker can cross without squeezing (8-connected box
  // positions). Each piece is one node of the maze graph.
  const artFit = fitPositions(input.art, W, H, px, py);
  const { labels: fragOf, count: fragCount } = labelComponents(artFit, W, H, true);
  const fragNode = new Int32Array(fragCount).fill(NONE);
  {
    const sums = new Float64Array(fragCount * 3);
    const first = new Int32Array(fragCount).fill(NONE);
    for (let i = 0; i < fragOf.length; i++) {
      const l = fragOf[i] as number;
      if (l < 0) continue;
      const x = i % W;
      const y = (i - x) / W;
      sums[l * 3] = (sums[l * 3] as number) + x + px / 2;
      sums[l * 3 + 1] = (sums[l * 3 + 1] as number) + y + py / 2;
      sums[l * 3 + 2] = (sums[l * 3 + 2] as number) + 1;
      if (first[l] === NONE) first[l] = i;
    }
    for (let l = 0; l < fragCount; l++) {
      const n = sums[l * 3 + 2] as number;
      const f = first[l] as number;
      fragNode[l] = nodes.length;
      nodes.push({
        kind: 'art',
        art: artLabel[f] as number,
        x: f % W,
        y: Math.floor(f / W),
        center: [(sums[l * 3] as number) / n, (sums[l * 3 + 1] as number) / n],
      });
    }
  }

  // --- Ownership map: which node / lattice edge a cell would belong to ---------------------
  const edges: MazeEdge[] = [];
  const owner = new Int32Array(W * H).fill(NONE);
  for (let n = 0; n < cellNodeCount; n++) {
    const { x, y } = nodes[n] as MazeNode;
    for (let yy = y; yy < y + py; yy++) for (let xx = x; xx < x + px; xx++) owner[yy * W + xx] = n;
  }
  const edgeOwner = (e: number): number => -10 - e;
  const latticeEdgeAt = new Map<string, number>();
  for (let j = 0; j < nj; j++) {
    for (let i = 0; i < ni; i++) {
      const a = latticeId[j * ni + i] as number;
      if (a === NONE) continue;
      const { x, y } = nodes[a] as MazeNode;
      // +x neighbour
      if (i + 1 < ni) {
        const b = latticeId[j * ni + i + 1] as number;
        if (b !== NONE && sat.sum(x + px, y, wx, py) === wx * py) {
          const cells: number[] = [];
          for (let yy = y; yy < y + py; yy++)
            for (let xx = x + px; xx < x + Px; xx++) cells.push(yy * W + xx);
          latticeEdgeAt.set(`${a}:0`, edges.length);
          latticeEdgeAt.set(`${b}:2`, edges.length);
          edges.push({ a, b, kind: 'lattice', dir: 0, cells: Int32Array.from(cells) });
        }
      }
      // +y neighbour
      if (j + 1 < nj) {
        const b = latticeId[(j + 1) * ni + i] as number;
        if (b !== NONE && sat.sum(x, y + py, px, wy) === px * wy) {
          const cells: number[] = [];
          for (let yy = y + py; yy < y + Py; yy++)
            for (let xx = x; xx < x + px; xx++) cells.push(yy * W + xx);
          latticeEdgeAt.set(`${a}:1`, edges.length);
          latticeEdgeAt.set(`${b}:3`, edges.length);
          edges.push({ a, b, kind: 'lattice', dir: 1, cells: Int32Array.from(cells) });
        }
      }
    }
  }
  for (let e = 0; e < edges.length; e++) {
    for (const c of (edges[e] as MazeEdge).cells) owner[c] = edgeOwner(e);
  }

  /** Is `cell` within the wall clearance of a carving that does not involve node n? */
  const clashesWithOthers = (cell: number, n: number): boolean => {
    const x = cell % W;
    const y = (cell - x) / W;
    for (let yy = Math.max(0, y - wy); yy <= Math.min(H - 1, y + wy); yy++) {
      for (let xx = Math.max(0, x - wx); xx <= Math.min(W - 1, x + wx); xx++) {
        const o = owner[yy * W + xx] as number;
        if (o === NONE || o === n) continue;
        if (o >= 0) return true;
        const e = edges[-10 - o] as MazeEdge;
        if (e.a !== n && e.b !== n) return true;
      }
    }
    return false;
  };

  const sliceCells = (n: number, dir: Dir, t: number, out: number[]): boolean => {
    const { x, y } = nodes[n] as MazeNode;
    out.length = 0;
    if (dir === 0 || dir === 2) {
      const col = dir === 0 ? x + px - 1 + t : x - t;
      if (col < 0 || col >= W) return false;
      for (let yy = y; yy < y + py; yy++) out.push(yy * W + col);
    } else {
      const row = dir === 1 ? y + py - 1 + t : y - t;
      if (row < 0 || row >= H) return false;
      for (let xx = x; xx < x + px; xx++) out.push(row * W + xx);
    }
    return true;
  };

  /**
   * After slice t, can a path-wide walker step from the beam into a full art box of component
   * `target`? Either straight ahead, or sideways from a beam position where an art box overlaps
   * the beam. Returns the art room (fragment) reached, or NONE.
   */
  const reachableArtBox = (n: number, dir: Dir, t: number, target: number): number => {
    const { x, y } = nodes[n] as MazeNode;
    const probe = (qx: number, qy: number): number => {
      if (qx < 0 || qy < 0 || qx + px > W || qy + py > H) return NONE;
      const q = qy * W + qx;
      if (!artFit[q] || artLabel[q] !== target) return NONE;
      return fragNode[fragOf[q] as number] as number;
    };
    const horizontal = dir === 0 || dir === 2;
    const sign = dir === 0 || dir === 1 ? 1 : -1;
    const span = horizontal ? py : px;
    // Straight ahead, one step past the beam.
    const ahead = horizontal ? probe(x + sign * (t + 1), y) : probe(x, y + sign * (t + 1));
    if (ahead !== NONE) return ahead;
    // Sideways at the beam end (nearest offsets first).
    for (let k = 0; k < span; k++) {
      for (const j of k === 0 ? [0] : [k, -k]) {
        const hit = horizontal ? probe(x + sign * t, y + j) : probe(x + j, y + sign * t);
        if (hit !== NONE) return hit;
      }
    }
    return NONE;
  };

  const hasLatticeEdge = (n: number, dir: Dir): boolean => latticeEdgeAt.has(`${n}:${dir}`);

  // --- Links from lattice blocks into art rooms ------------------------------------------
  interface Link {
    node: number;
    art: number;
    dir: Dir;
    cells: number[];
  }
  const linkCandidates: Link[] = [];
  const slice: number[] = [];
  const maxLinkLength = 2 * Math.max(Px, Py) + Math.max(px, py);
  if (fragCount > 0) {
    for (let n = 0; n < cellNodeCount; n++) {
      for (const dir of [0, 1, 2, 3] as Dir[]) {
        if (hasLatticeEdge(n, dir)) continue;
        let target = NONE;
        let room = NONE;
        const cells: number[] = [];
        for (let t = 1; t <= maxLinkLength; t++) {
          if (!sliceCells(n, dir, t, slice)) break;
          let bad = false;
          for (const c of slice) {
            const p = near[c] as number;
            if (!input.inner[c] || input.reserved[c] || p === MULTI) bad = true;
            else if (p !== NONE) {
              if (target === NONE) target = p;
              else if (target !== p) bad = true;
            }
            if (!bad && clashesWithOthers(c, n)) bad = true;
            if (bad) break;
          }
          if (bad) break;
          for (const c of slice) if (!input.art[c]) cells.push(c);
          if (target !== NONE) {
            room = reachableArtBox(n, dir, t, target);
            if (room !== NONE) break;
          }
        }
        if (room !== NONE) linkCandidates.push({ node: n, art: room, dir, cells });
      }
    }
  }

  // --- Gates (entrance / exit) -------------------------------------------------------------
  const maxGateLength = 3 * Math.max(Px, Py) + input.apron + 2;
  const gateCandidates: Gate[] = [];
  for (let n = 0; n < cellNodeCount; n++) {
    for (const dir of [0, 1, 2, 3] as Dir[]) {
      if (hasLatticeEdge(n, dir)) continue;
      const inside: number[] = [];
      const apron: number[] = [];
      let outsideRun = 0;
      let ok = false;
      let lastT = 0;
      for (let t = 1; t <= maxGateLength; t++) {
        if (!sliceCells(n, dir, t, slice)) break;
        let bad = false;
        let allOut = true;
        for (const c of slice) {
          if (input.reserved[c] || near[c] !== NONE) bad = true;
          else if (!input.field[c] && !input.exterior[c]) bad = true;
          else if (input.field[c]) allOut = false;
          if (!bad && clashesWithOthers(c, n)) bad = true;
          if (bad) break;
        }
        if (bad) break;
        for (const c of slice) (input.field[c] ? inside : apron).push(c);
        lastT = t;
        if (allOut) outsideRun++;
        if (outsideRun >= input.apron) {
          ok = true;
          break;
        }
      }
      if (!ok) continue;
      const node = nodes[n] as MazeNode;
      const along = dir === 0 || dir === 2 ? px : py;
      const reach = along / 2 + lastT;
      const outer: Vec2 = [node.center[0] + DX[dir] * reach, node.center[1] + DY[dir] * reach];
      gateCandidates.push({
        node: n,
        dir,
        cells: Int32Array.from(inside),
        apron: Int32Array.from(apron),
        outer,
      });
    }
  }

  // --- Conflict bookkeeping for carvings that are not on the lattice ----------------------
  const claim = new Int32Array(W * H).fill(NONE);
  let inMaze: Uint8Array = new Uint8Array(0);
  const claimEnds: [number, number][] = [];
  /** Edge index of each claim (links), or NONE for gates. */
  const claimEdge: number[] = [];
  let onlyOpenLinks = false;
  const OUT_ENTRANCE = -100;
  const OUT_EXIT = -101;
  const conflicts = (cells: ArrayLike<number>, ends: [number, number]): boolean => {
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k] as number;
      const x = c % W;
      const y = (c - x) / W;
      for (let yy = Math.max(0, y - wy); yy <= Math.min(H - 1, y + wy); yy++) {
        for (let xx = Math.max(0, x - wx); xx <= Math.min(W - 1, x + wx); xx++) {
          const r = claim[yy * W + xx] as number;
          if (r === NONE) continue;
          const edge = claimEdge[r] as number;
          if (onlyOpenLinks && edge !== NONE && !inMaze[edge]) continue;
          const [a, b] = claimEnds[r] as [number, number];
          if (a !== ends[0] && a !== ends[1] && b !== ends[0] && b !== ends[1]) return true;
        }
      }
    }
    return false;
  };
  const stake = (cells: ArrayLike<number>, ends: [number, number], edge = NONE): void => {
    const r = claimEnds.length;
    claimEnds.push(ends);
    claimEdge.push(edge);
    for (let k = 0; k < cells.length; k++) claim[cells[k] as number] = r;
  };

  // Entrance: the gate nearest the preferred spot.
  const dist2 = (a: Vec2, b: Vec2): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  const byDistance = (target: Vec2) =>
    gateCandidates.slice().sort((g, h) => dist2(g.outer, target) - dist2(h.outer, target));
  const entrance = byDistance(input.entranceTarget)[0] ?? null;
  if (entrance) stake([...entrance.cells, ...entrance.apron], [entrance.node, OUT_ENTRANCE]);

  // Accept links in random order, skipping ones that would merge unrelated carvings.
  rng.shuffle(linkCandidates);
  for (const link of linkCandidates) {
    if (link.cells.length && conflicts(link.cells, [link.node, link.art])) continue;
    stake(link.cells, [link.node, link.art], edges.length);
    edges.push({
      a: link.node,
      b: link.art,
      kind: 'link',
      dir: link.dir,
      cells: Int32Array.from(link.cells),
    });
  }

  // --- Spanning tree (growing tree) ----------------------------------------------------------
  inMaze = new Uint8Array(edges.length);
  const adj: number[][] = nodes.map(() => []);
  for (let e = 0; e < edges.length; e++) {
    const edge = edges[e] as MazeEdge;
    adj[edge.a]?.push(e);
    adj[edge.b]?.push(e);
  }
  const visited = new Uint8Array(nodes.length);
  const degree = new Int32Array(nodes.length);
  const linkCount = new Int32Array(nodes.length);
  for (const e of edges) if (e.kind === 'link') linkCount[e.b] = (linkCount[e.b] as number) + 1;
  const cap = new Int32Array(nodes.length);
  for (let n = cellNodeCount; n < nodes.length; n++) {
    cap[n] = Math.max(2, Math.round((linkCount[n] as number) * profile.artLinks));
  }
  const open = (e: number): void => {
    const edge = edges[e] as MazeEdge;
    inMaze[e] = 1;
    degree[edge.a] = (degree[edge.a] as number) + 1;
    degree[edge.b] = (degree[edge.b] as number) + 1;
  };
  const other = (e: number, n: number): number => {
    const edge = edges[e] as MazeEdge;
    return edge.a === n ? edge.b : edge.a;
  };
  const canGrowFrom = (n: number): boolean =>
    (nodes[n] as MazeNode).kind === 'cell' || (degree[n] as number) < (cap[n] as number);

  const start = entrance ? entrance.node : 0;
  visited[start] = 1;
  const active: number[] = [start];
  const grow = (): void => {
    while (active.length) {
      const idx = rng.next() < profile.newest ? active.length - 1 : rng.int(active.length);
      const n = active[idx] as number;
      const options = canGrowFrom(n)
        ? (adj[n] as number[]).filter((e) => !visited[other(e, n)])
        : [];
      if (options.length === 0) {
        active.splice(idx, 1);
        continue;
      }
      const e = rng.pick(options);
      const m = other(e, n);
      open(e);
      visited[m] = 1;
      active.push(m);
    }
  };
  grow();
  // If capped art rooms are the only way onward, let them take one more connection at a time.
  for (;;) {
    let resumed = false;
    for (let n = cellNodeCount; n < nodes.length; n++) {
      if (!visited[n]) continue;
      if ((adj[n] as number[]).some((e) => !visited[other(e, n)])) {
        cap[n] = (degree[n] as number) + 1;
        active.push(n);
        resumed = true;
        grow();
      }
    }
    // Reach unvisited nodes adjacent through any open-able edge.
    if (!resumed) break;
  }

  // --- Braiding: open some dead ends into loops ----------------------------------------------
  if (profile.braid > 0) {
    const deadEnds: number[] = [];
    for (let n = 0; n < cellNodeCount; n++) {
      if (visited[n] && degree[n] === 1 && n !== start) deadEnds.push(n);
    }
    rng.shuffle(deadEnds);
    for (const n of deadEnds) {
      if (degree[n] !== 1 || rng.next() >= profile.braid) continue;
      const options = (adj[n] as number[]).filter((e) => !inMaze[e] && visited[other(e, n)]);
      if (!options.length) continue;
      const preferred = options.filter((e) => degree[other(e, n)] === 1);
      open(rng.pick(preferred.length ? preferred : options));
    }
  }

  // --- Exit ----------------------------------------------------------------------------------
  const hops = new Int32Array(nodes.length).fill(-1);
  const prev = new Int32Array(nodes.length).fill(-1);
  {
    const queue = [start];
    hops[start] = 0;
    for (let q = 0; q < queue.length; q++) {
      const n = queue[q] as number;
      for (const e of adj[n] as number[]) {
        if (!inMaze[e]) continue;
        const m = other(e, n);
        if (hops[m] !== -1) continue;
        hops[m] = (hops[n] as number) + 1;
        prev[m] = n;
        queue.push(m);
      }
    }
  }
  let exit: Gate | null = null;
  onlyOpenLinks = true;
  if (entrance) {
    const usable = gateCandidates.filter(
      (g) =>
        g.node !== entrance.node &&
        (hops[g.node] as number) > 0 &&
        !conflicts([...g.cells, ...g.apron], [g.node, OUT_EXIT]),
    );
    if (input.exitTarget) {
      const target = input.exitTarget;
      usable.sort((g, h) => dist2(g.outer, target) - dist2(h.outer, target));
      exit = usable[0] ?? null;
    } else if (usable.length) {
      // Keep the exit well away from the entrance on the ground, not just in the maze.
      const span = (g: Gate): number => dist2(g.outer, entrance.outer);
      const widest = Math.max(...usable.map(span));
      const apart = usable.filter((g) => span(g) >= widest * 0.36);
      if (apart.length) usable.splice(0, usable.length, ...apart);
      const far = Math.max(...usable.map((g) => hops[g.node] as number));
      const goal = far * profile.exitQuantile;
      usable.sort(
        (g, h) =>
          Math.abs((hops[g.node] as number) - goal) - Math.abs((hops[h.node] as number) - goal) ||
          (hops[h.node] as number) - (hops[g.node] as number),
      );
      exit = usable[0] ?? null;
    }
  }

  // --- Carve -------------------------------------------------------------------------------
  const cells = new Uint8Array(W * H);
  for (let i = 0; i < cells.length; i++) cells[i] = input.field[i] ? CELL.CORN : CELL.OUTSIDE;
  const gates = new Uint8Array(W * H);
  for (let n = 0; n < cellNodeCount; n++) {
    if (!visited[n]) continue;
    const { x, y } = nodes[n] as MazeNode;
    for (let yy = y; yy < y + py; yy++)
      for (let xx = x; xx < x + px; xx++) cells[yy * W + xx] = CELL.PATH;
  }
  const openEdges: number[] = [];
  for (let e = 0; e < edges.length; e++) {
    if (!inMaze[e]) continue;
    openEdges.push(e);
    for (const c of (edges[e] as MazeEdge).cells) cells[c] = CELL.PATH;
  }
  for (let i = 0; i < cells.length; i++) if (input.art[i]) cells[i] = CELL.PATH;
  for (const [gate, mark] of [
    [entrance, 1],
    [exit, 2],
  ] as const) {
    if (!gate) continue;
    for (const c of gate.cells) cells[c] = CELL.PATH;
    for (const c of gate.apron) {
      cells[c] = CELL.APRON;
      gates[c] = mark;
    }
  }

  // --- Join enclosed art -------------------------------------------------------------------
  // Art pieces with no room for maze blocks around them (a hub inside a wheel, the inside of a
  // letter) get a short straight cut to the nearest reachable path.
  if (entrance && fragCount > 0) {
    const gateNear = new Uint8Array(W * H);
    for (const gate of [entrance, exit]) {
      if (!gate) continue;
      for (const c of [...gate.cells, ...gate.apron]) {
        const gx = c % W;
        const gy = (c - gx) / W;
        for (let yy = Math.max(0, gy - wy); yy <= Math.min(H - 1, gy + wy); yy++) {
          for (let xx = Math.max(0, gx - wx); xx <= Math.min(W - 1, gx + wx); xx++)
            gateNear[yy * W + xx] = 1;
        }
      }
    }
    const walk = new Uint8Array(W * H);
    const starts = new Uint8Array(W * H);
    const fragPositions: number[][] = Array.from({ length: fragCount }, () => []);
    for (let i = 0; i < fragOf.length; i++)
      if ((fragOf[i] as number) >= 0) fragPositions[fragOf[i] as number]!.push(i);
    for (let pass = 0; pass < Math.min(64, fragCount); pass++) {
      for (let i = 0; i < cells.length; i++)
        walk[i] = cells[i] === CELL.PATH || cells[i] === CELL.APRON ? 1 : 0;
      starts.fill(0);
      starts[nodes[entrance.node]!.y * W + nodes[entrance.node]!.x] = 1;
      const reach = searchAgent(walk, W, H, px, py, starts).reached;
      const islands: number[] = [];
      for (let l = 0; l < fragCount; l++) islands.push(l);
      const reachedFrag = new Uint8Array(fragCount);
      for (let i = 0; i < fragOf.length; i++)
        if ((fragOf[i] as number) >= 0 && reach[i]) reachedFrag[fragOf[i] as number] = 1;
      let best: { cells: number[]; frag: number; length: number } | null = null;
      for (const l of islands) {
        if (reachedFrag[l]) {
          visited[fragNode[l] as number] = 1;
          continue;
        }
        const positions = fragPositions[l] as number[];
        const stride = Math.max(1, Math.floor(positions.length / 400));
        for (let k = 0; k < positions.length; k += stride) {
          const p = positions[k] as number;
          const fx = p % W;
          const fy = (p - fx) / W;
          for (const dir of [0, 1, 2, 3] as Dir[]) {
            const carved: number[] = [];
            const horizontal = dir === 0 || dir === 2;
            const sign = dir === 0 || dir === 1 ? 1 : -1;
            const span = horizontal ? py : px;
            const probe = (qx: number, qy: number): boolean =>
              qx >= 0 && qy >= 0 && qx + px <= W && qy + py <= H && reach[qy * W + qx] === 1;
            for (let t = 1; t <= maxLinkLength && (!best || t < best.length); t++) {
              const col = dir === 0 ? fx + px - 1 + t : fx - t;
              const row = dir === 1 ? fy + py - 1 + t : fy - t;
              let bad = false;
              for (let k2 = 0; k2 < span && !bad; k2++) {
                const cx = horizontal ? col : fx + k2;
                const cy = horizontal ? fy + k2 : row;
                if (cx < 0 || cy < 0 || cx >= W || cy >= H) bad = true;
                else {
                  const c = cy * W + cx;
                  if (!input.inner[c] || input.reserved[c] || gateNear[c]) bad = true;
                  else if (cells[c] !== CELL.PATH) carved.push(c);
                }
              }
              if (bad) break;
              let hit = horizontal
                ? probe(fx + sign * (t + 1), fy)
                : probe(fx, fy + sign * (t + 1));
              for (let j = 0; j < span && !hit; j++) {
                for (const o of j === 0 ? [0] : [j, -j]) {
                  if (horizontal ? probe(fx + sign * t, fy + o) : probe(fx + o, fy + sign * t))
                    hit = true;
                }
              }
              if (hit) {
                if (!best || t < best.length) best = { cells: carved.slice(), frag: l, length: t };
                break;
              }
            }
          }
        }
      }
      if (!best) break;
      for (const c of best.cells) cells[c] = CELL.PATH;
      visited[fragNode[best.frag] as number] = 1;
    }
  }

  // Route through the maze graph.
  const route: number[] = [];
  if (exit) {
    for (let n = exit.node; n !== -1; n = prev[n] as number) route.push(n);
    route.reverse();
  }

  let deadEnds = 0;
  let junctions = 0;
  for (let n = 0; n < cellNodeCount; n++) {
    if (!visited[n]) continue;
    const d = (degree[n] as number) + (n === entrance?.node ? 1 : 0) + (n === exit?.node ? 1 : 0);
    if (d === 1) deadEnds++;
    else if (d >= 3) junctions++;
  }
  let artIslands = 0;
  for (let n = cellNodeCount; n < nodes.length; n++) if (!visited[n]) artIslands++;

  return {
    cells,
    gates,
    nodes,
    edges,
    open: openEdges,
    visited,
    entrance,
    exit,
    route,
    artComponents: artCount,
    artRooms: fragCount,
    artIslands,
    lattice: { ox, oy, ni, nj, nodes: cellNodeCount, px, py },
    deadEnds,
    junctions,
  };
}

/** Grid direction vector for a Dir. */
export function dirVector(dir: Dir): Vec2 {
  return [DX[dir], DY[dir]];
}
