import { closeRing, signedArea, type LonLat, type Vec2 } from '../geo.js';
import { CELL, type GridFrame } from '../grid.js';
import { getFrame, type MazeDesign } from '../design.js';
import { compassOf } from '../geo.js';
import { rowCuts, traceRegions } from '../vectorize.js';

/** Round lon/lat to 7 decimals (about 1 cm). */
export const round7 = (v: number): number => Math.round(v * 1e7) / 1e7;
export const roundLL = (p: LonLat): LonLat => [round7(p[0]), round7(p[1])];

/** Mowed-area polygons ([outer, ...holes], closed rings) in lon/lat. Exterior rings counter-clockwise. */
export function cutPolygons(design: MazeDesign, options: { aprons?: boolean } = {}): LonLat[][][] {
  const frame = getFrame(design);
  const { width: W, height: H } = design.grid;
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < mask.length; i++) {
    const c = design.cells[i];
    mask[i] = c === CELL.PATH || (options.aprons && c === CELL.APRON) ? 1 : 0;
  }
  return traceRegions(mask, W, H).map((poly) => orientPolygon(poly, frame));
}

/** Rings in grid coordinates to closed lon/lat rings: exterior CCW, holes CW (RFC 7946). */
function orientPolygon(poly: Vec2[][], frame: GridFrame): LonLat[][] {
  return poly.map((ring, i) => {
    const enu = ring.map(([x, y]) => frame.toEnu(x, y));
    const ccw = signedArea(enu) > 0;
    const want = i === 0;
    const ordered = ccw === want ? enu : enu.slice().reverse();
    return closeRing(ordered.map((p) => roundLL(frame.local.toLonLat(p))));
  });
}

/** The field outline (and holes) as closed lon/lat rings, exterior CCW. */
export function fieldPolygon(design: MazeDesign): LonLat[][] {
  const frame = getFrame(design);
  return frame.fieldEnu.map((ring, i) => {
    const ccw = signedArea(ring) > 0;
    const ordered = ccw === (i === 0) ? ring : ring.slice().reverse();
    return closeRing(ordered.map((p) => roundLL(frame.local.toLonLat(p))));
  });
}

export interface RowCutLine {
  /** 1-based row number, counted across the field. */
  row: number;
  /** 1-based cut number within the row. */
  cut: number;
  start: LonLat;
  end: LonLat;
  /** Distance along the row from the field edge at the `edge` end, meters. */
  from: number;
  to: number;
  length: number;
}

export interface RowCutSheet {
  /** Compass direction of the end of each row that distances are measured from. */
  edge: string;
  cuts: RowCutLine[];
}

/** Every mowing pass along a planted row, with distances from the field edge. */
export function rowCutSheet(design: MazeDesign): RowCutSheet {
  const frame = getFrame(design);
  const { width: W, height: H } = design.grid;
  const mask = new Uint8Array(W * H);
  const field = new Uint8Array(W * H);
  for (let i = 0; i < mask.length; i++) {
    mask[i] = design.cells[i] === CELL.PATH ? 1 : 0;
    field[i] = design.cells[i] !== CELL.OUTSIDE && design.cells[i] !== CELL.APRON ? 1 : 0;
  }
  let firstColumn = -1;
  const rowStart = new Int32Array(W).fill(-1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      if (field[y * W + x]) {
        rowStart[x] = y;
        if (firstColumn < 0) firstColumn = x;
        break;
      }
    }
  }
  const perRow = new Map<number, number>();
  const cuts = rowCuts(mask, W, H).map((c) => {
    const n = (perRow.get(c.column) ?? 0) + 1;
    perRow.set(c.column, n);
    const start = rowStart[c.column] as number;
    return {
      row: c.column - firstColumn + 1,
      cut: n,
      start: roundLL(frame.toLonLat(c.column + 0.5, c.from)),
      end: roundLL(frame.toLonLat(c.column + 0.5, c.to)),
      from: Math.round((c.from - start) * frame.sy * 100) / 100,
      to: Math.round((c.to - start) * frame.sy * 100) / 100,
      length: Math.round((c.to - c.from) * frame.sy * 100) / 100,
    };
  });
  // Grid rows grow opposite to the row heading, so distances start at the heading end.
  return { edge: compassOf(design.grid.heading), cuts };
}
