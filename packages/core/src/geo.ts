/**
 * Geodesy helpers. Field geometry is handled in a local East-North-Up (ENU) tangent plane
 * anchored at the field, computed exactly through Earth-centred coordinates on the WGS84
 * ellipsoid. Over a field-sized area the round trip error is far below a millimetre.
 */

/** [longitude, latitude] in decimal degrees (WGS84), the GeoJSON order. */
export type LonLat = [number, number];
/** [east, north] in meters in a local tangent plane. */
export type Vec2 = [number, number];

const WGS84_A = 6378137;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = WGS84_F * (2 - WGS84_F);
const DEG = Math.PI / 180;

function geodeticToEcef(lon: number, lat: number, h: number): [number, number, number] {
  const phi = lat * DEG;
  const lam = lon * DEG;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinPhi * sinPhi);
  return [
    (n + h) * cosPhi * Math.cos(lam),
    (n + h) * cosPhi * Math.sin(lam),
    (n * (1 - WGS84_E2) + h) * sinPhi,
  ];
}

function ecefToGeodetic(x: number, y: number, z: number): [number, number, number] {
  const lon = Math.atan2(y, x);
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - WGS84_E2));
  let h = 0;
  for (let i = 0; i < 6; i++) {
    const sinLat = Math.sin(lat);
    const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
    h = p / Math.cos(lat) - n;
    lat = Math.atan2(z, p * (1 - (WGS84_E2 * n) / (n + h)));
  }
  return [lon / DEG, lat / DEG, h];
}

/** A local tangent plane anchored at `origin`; converts between lon/lat and meters. */
export class LocalFrame {
  readonly origin: LonLat;
  readonly elevation: number;
  private readonly ecef0: [number, number, number];
  private readonly sinLat: number;
  private readonly cosLat: number;
  private readonly sinLon: number;
  private readonly cosLon: number;
  private readonly radius: number;

  constructor(origin: LonLat, elevation = 0) {
    this.origin = [origin[0], origin[1]];
    this.elevation = elevation;
    this.ecef0 = geodeticToEcef(origin[0], origin[1], elevation);
    this.sinLat = Math.sin(origin[1] * DEG);
    this.cosLat = Math.cos(origin[1] * DEG);
    this.sinLon = Math.sin(origin[0] * DEG);
    this.cosLon = Math.cos(origin[0] * DEG);
    // Gaussian mean radius of curvature at the origin, used to keep points on the surface.
    const w = Math.sqrt(1 - WGS84_E2 * this.sinLat * this.sinLat);
    const m = (WGS84_A * (1 - WGS84_E2)) / (w * w * w);
    const n = WGS84_A / w;
    this.radius = Math.sqrt(m * n) + elevation;
  }

  /** lon/lat (degrees) to [east, north] meters. */
  toLocal(p: LonLat): Vec2 {
    const [x, y, z] = geodeticToEcef(p[0], p[1], this.elevation);
    const dx = x - this.ecef0[0];
    const dy = y - this.ecef0[1];
    const dz = z - this.ecef0[2];
    const e = -this.sinLon * dx + this.cosLon * dy;
    const n = -this.sinLat * this.cosLon * dx - this.sinLat * this.sinLon * dy + this.cosLat * dz;
    return [e, n];
  }

  /** [east, north] meters to lon/lat (degrees), placing the point back on the surface. */
  toLonLat(v: Vec2): LonLat {
    const [e, n] = v;
    const u = -(e * e + n * n) / (2 * this.radius);
    const dx = -this.sinLon * e - this.sinLat * this.cosLon * n + this.cosLat * this.cosLon * u;
    const dy = this.cosLon * e - this.sinLat * this.sinLon * n + this.cosLat * this.sinLon * u;
    const dz = this.cosLat * n + this.sinLat * u;
    const [lon, lat] = ecefToGeodetic(this.ecef0[0] + dx, this.ecef0[1] + dy, this.ecef0[2] + dz);
    return [lon, lat];
  }
}

/** Remove a duplicated closing vertex, if present. */
export function openRing<T extends readonly number[]>(ring: readonly T[]): T[] {
  const out = ring.slice();
  if (out.length > 1) {
    const a = out[0] as T;
    const b = out[out.length - 1] as T;
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
  }
  return out;
}

/** Return a ring with the first vertex repeated at the end (GeoJSON/KML convention). */
export function closeRing<T extends readonly number[]>(ring: readonly T[]): T[] {
  const out = openRing(ring);
  if (out.length > 0) out.push(out[0] as T);
  return out;
}

/** Signed shoelace area of an (open or closed) ring. Positive = counter-clockwise (x east, y north). */
export function signedArea(ring: readonly (readonly number[])[]): number {
  const pts = openRing(ring);
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] as readonly number[];
    const b = pts[(i + 1) % pts.length] as readonly number[];
    sum += (a[0] as number) * (b[1] as number) - (b[0] as number) * (a[1] as number);
  }
  return sum / 2;
}

export function polygonCentroid(ring: readonly Vec2[]): Vec2 {
  const pts = openRing(ring);
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i] as Vec2;
    const q = pts[(i + 1) % pts.length] as Vec2;
    const cross = p[0] * q[1] - q[0] * p[1];
    a += cross;
    cx += (p[0] + q[0]) * cross;
    cy += (p[1] + q[1]) * cross;
  }
  if (Math.abs(a) < 1e-12) {
    const n = Math.max(1, pts.length);
    return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/** Even-odd point in polygon test against any number of rings. */
export function pointInRings(p: Vec2, rings: readonly (readonly Vec2[])[]): boolean {
  let inside = false;
  for (const ring of rings) {
    const pts = openRing(ring);
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i] as Vec2;
      const b = pts[j] as Vec2;
      if (a[1] > p[1] !== b[1] > p[1]) {
        const x = ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0];
        if (p[0] < x) inside = !inside;
      }
    }
  }
  return inside;
}

/** Bearing in degrees clockwise from north of an ENU vector, in [0, 360). */
export function bearingOf(v: Vec2): number {
  const b = (Math.atan2(v[0], v[1]) * 180) / Math.PI;
  return (b + 360) % 360;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Compass = (typeof COMPASS)[number];

/** Eight-point compass label for a bearing. */
export function compassOf(bearing: number): Compass {
  return COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8] as Compass;
}

/**
 * Planters usually run parallel to a straight field edge, so the default row heading is the
 * bearing of the longest boundary edge, folded into [0, 180).
 */
export function estimateRowHeading(boundary: readonly LonLat[]): number {
  const pts = openRing(boundary);
  if (pts.length < 2) return 0;
  const frame = new LocalFrame(pts[0] as LonLat);
  const local = pts.map((p) => frame.toLocal(p));
  let best = 0;
  let heading = 0;
  for (let i = 0; i < local.length; i++) {
    const a = local[i] as Vec2;
    const b = local[(i + 1) % local.length] as Vec2;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > best + 1e-9) {
      best = len;
      heading = bearingOf([b[0] - a[0], b[1] - a[1]]) % 180;
    }
  }
  return (Math.round(heading * 100) / 100) % 180;
}

/** Area in square meters of a lon/lat polygon (outer ring minus holes). */
export function lonLatArea(
  boundary: readonly LonLat[],
  holes: readonly (readonly LonLat[])[] = [],
): number {
  const pts = openRing(boundary);
  if (pts.length < 3) return 0;
  const frame = new LocalFrame(pts[0] as LonLat);
  let area = Math.abs(signedArea(pts.map((p) => frame.toLocal(p))));
  for (const hole of holes)
    area -= Math.abs(signedArea(openRing(hole).map((p) => frame.toLocal(p))));
  return Math.max(0, area);
}
