import {
  LocalFrame,
  estimateRowHeading,
  openRing,
  polygonCentroid,
  type LonLat,
  type Vec2,
} from './geo.js';

/** Field outline as drawn on a satellite map. */
export interface FieldSpec {
  /** Outer boundary, lon/lat. Open or closed ring, any orientation. */
  boundary: LonLat[];
  /** Areas inside the field that must stay untouched (wet spots, poles, buildings). */
  holes?: LonLat[][];
  /** Approximate field elevation above the WGS84 ellipsoid in meters (default 0). */
  elevation?: number;
}

/** How the crop was planted. */
export interface RowSpec {
  /** Distance between planted rows in meters (30 in = 0.762 m). */
  spacing: number;
  /** Bearing the rows run along, degrees clockwise from north. Default: longest field edge. */
  heading?: number;
  /** Any point on a planted row (the GPS "A point"). Default: a vertex of the longest edge. */
  origin?: LonLat;
  /** Grid resolution along the rows in meters. Default: same as `spacing`. */
  alongStep?: number;
}

/** Raster cell states. */
export const CELL = {
  /** Not part of the field. */
  OUTSIDE: 0,
  /** Standing corn. */
  CORN: 1,
  /** Mowed path inside the field. */
  PATH: 2,
  /** Entrance/exit approach just outside the field edge. */
  APRON: 3,
} as const;
export type CellState = (typeof CELL)[keyof typeof CELL];

/** Largest raster Cornpath will build (about 850 acres at 30 in rows). */
export const MAX_GRID_CELLS = 6_000_000;

/**
 * The planting grid. Column `c` is centred on one planted row; grid row `r` is one step along
 * the rows. Grid coordinates are continuous: cell (c, r) covers [c, c+1) x [r, r+1).
 */
export class GridFrame {
  readonly local: LocalFrame;
  readonly heading: number;
  /** Meters per column (row spacing). */
  readonly sx: number;
  /** Meters per grid row (step along the rows). */
  readonly sy: number;
  readonly width: number;
  readonly height: number;
  /** Planting row index (relative to the A point's row) of column 0. */
  readonly rowOffset: number;
  private readonly a: Vec2;
  private readonly u: Vec2;
  private readonly v: Vec2;
  private readonly xOff: number;
  private readonly yOff: number;
  /** Field boundary rings (outer first, then holes) in local ENU meters. */
  readonly fieldEnu: Vec2[][];

  constructor(field: FieldSpec, rows: RowSpec, pad: number) {
    const boundary = openRing(field.boundary);
    if (boundary.length < 3) throw new Error('Field boundary needs at least 3 points.');
    if (!(rows.spacing > 0)) throw new Error('Row spacing must be a positive number of meters.');
    const avg: LonLat = [
      boundary.reduce((s, p) => s + p[0], 0) / boundary.length,
      boundary.reduce((s, p) => s + p[1], 0) / boundary.length,
    ];
    const rough = new LocalFrame(avg, field.elevation ?? 0);
    const c = polygonCentroid(boundary.map((p) => rough.toLocal(p)));
    this.local = new LocalFrame(rough.toLonLat(c), field.elevation ?? 0);
    const outer = boundary.map((p) => this.local.toLocal(p));
    const holes = (field.holes ?? []).map((h) => openRing(h).map((p) => this.local.toLocal(p)));
    this.fieldEnu = [outer, ...holes.filter((h) => h.length >= 3)];

    this.heading = (((rows.heading ?? estimateRowHeading(boundary)) % 360) + 360) % 360;
    this.sx = rows.spacing;
    this.sy = rows.alongStep && rows.alongStep > 0 ? rows.alongStep : rows.spacing;
    const h = (this.heading * Math.PI) / 180;
    this.u = [Math.sin(h), Math.cos(h)];
    this.v = [Math.cos(h), -Math.sin(h)];
    this.a = rows.origin ? this.local.toLocal(rows.origin) : defaultOrigin(outer);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of outer) {
      const [xr, yr] = this.rel(p);
      minX = Math.min(minX, xr);
      maxX = Math.max(maxX, xr);
      minY = Math.min(minY, yr);
      maxY = Math.max(maxY, yr);
    }
    this.xOff = Math.floor(minX + 0.5) - pad;
    this.yOff = Math.floor(minY) - pad;
    this.width = Math.ceil(maxX + 0.5 - this.xOff) + pad;
    this.height = Math.ceil(maxY - this.yOff) + pad;
    this.rowOffset = this.xOff;
    if (this.width * this.height > MAX_GRID_CELLS) {
      throw new Error(
        `Field is too large for this row spacing (${this.width} x ${this.height} cells). ` +
          'Split it into smaller mazes or use a coarser grid step along the rows.',
      );
    }
  }

  private rel(p: Vec2): Vec2 {
    const dx = p[0] - this.a[0];
    const dy = p[1] - this.a[1];
    return [
      (dx * this.v[0] + dy * this.v[1]) / this.sx,
      -(dx * this.u[0] + dy * this.u[1]) / this.sy,
    ];
  }

  /** Local ENU meters to continuous grid coordinates. */
  toGrid(p: Vec2): Vec2 {
    const [xr, yr] = this.rel(p);
    return [xr + 0.5 - this.xOff, yr - this.yOff];
  }

  /** Continuous grid coordinates to local ENU meters. */
  toEnu(gx: number, gy: number): Vec2 {
    const xr = (gx - 0.5 + this.xOff) * this.sx;
    const yr = (gy + this.yOff) * this.sy;
    return [
      this.a[0] + xr * this.v[0] - yr * this.u[0],
      this.a[1] + xr * this.v[1] - yr * this.u[1],
    ];
  }

  toLonLat(gx: number, gy: number): LonLat {
    return this.local.toLonLat(this.toEnu(gx, gy));
  }

  fromLonLat(p: LonLat): Vec2 {
    return this.toGrid(this.local.toLocal(p));
  }

  /** ENU direction (unit vector) of increasing grid x / y. */
  get axisX(): Vec2 {
    return [this.v[0], this.v[1]];
  }
  get axisY(): Vec2 {
    return [-this.u[0], -this.u[1]];
  }

  /** Area of one cell in square meters. */
  get cellArea(): number {
    return this.sx * this.sy;
  }

  /** Rasterise the field (cell centres inside the outer ring and outside every hole). */
  rasterizeField(): Uint8Array {
    const rings = this.fieldEnu.map((ring) => ring.map((p) => this.toGrid(p)));
    return rasterizeRings(rings, this.width, this.height);
  }
}

function defaultOrigin(outer: Vec2[]): Vec2 {
  let best = -1;
  let origin = outer[0] as Vec2;
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i] as Vec2;
    const b = outer[(i + 1) % outer.length] as Vec2;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > best) {
      best = len;
      origin = a;
    }
  }
  return [origin[0], origin[1]];
}

/** Even-odd scanline fill of polygon rings given in grid coordinates (cell centres tested). */
export function rasterizeRings(
  rings: readonly (readonly Vec2[])[],
  width: number,
  height: number,
): Uint8Array {
  const out = new Uint8Array(width * height);
  const xs: number[] = [];
  for (let r = 0; r < height; r++) {
    const y = r + 0.5;
    xs.length = 0;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i] as Vec2;
        const b = ring[j] as Vec2;
        if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.ceil((xs[k] as number) - 0.5));
      const x1 = Math.min(width - 1, Math.floor((xs[k + 1] as number) - 0.5));
      for (let x = x0; x <= x1; x++) out[r * width + x] = 1;
    }
  }
  return out;
}
