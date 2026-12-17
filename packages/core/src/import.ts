/**
 * Read a field boundary from GeoJSON or KML text (browser and Node).
 */
import type { LonLat } from './geo.js';
import type { FieldSpec } from './grid.js';

type Json = Record<string, unknown>;

function polygonsFromGeoJSON(node: unknown, out: LonLat[][][]): void {
  if (!node || typeof node !== 'object') return;
  const obj = node as Json;
  switch (obj.type) {
    case 'FeatureCollection':
      for (const f of (obj.features as unknown[]) ?? []) polygonsFromGeoJSON(f, out);
      break;
    case 'Feature':
      polygonsFromGeoJSON(obj.geometry, out);
      break;
    case 'GeometryCollection':
      for (const g of (obj.geometries as unknown[]) ?? []) polygonsFromGeoJSON(g, out);
      break;
    case 'Polygon':
      out.push(obj.coordinates as LonLat[][]);
      break;
    case 'MultiPolygon':
      for (const p of obj.coordinates as LonLat[][][]) out.push(p);
      break;
    default:
      break;
  }
}

function parseKmlCoordinates(text: string): LonLat[] {
  return text
    .trim()
    .split(/\s+/)
    .map((t) => t.split(',').map(Number))
    .filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map((p) => [p[0] as number, p[1] as number]);
}

function polygonsFromKml(text: string): LonLat[][][] {
  const polygons: LonLat[][][] = [];
  const polyRe = /<(?:\w+:)?Polygon\b[\s\S]*?<\/(?:\w+:)?Polygon>/g;
  for (const match of text.match(polyRe) ?? []) {
    const outer =
      /<(?:\w+:)?outerBoundaryIs>[\s\S]*?<(?:\w+:)?coordinates>([\s\S]*?)<\/(?:\w+:)?coordinates>/.exec(
        match,
      );
    if (!outer) continue;
    const rings = [parseKmlCoordinates(outer[1] as string)];
    const innerRe =
      /<(?:\w+:)?innerBoundaryIs>[\s\S]*?<(?:\w+:)?coordinates>([\s\S]*?)<\/(?:\w+:)?coordinates>/g;
    let inner: RegExpExecArray | null;
    while ((inner = innerRe.exec(match))) rings.push(parseKmlCoordinates(inner[1] as string));
    polygons.push(rings);
  }
  return polygons;
}

/** Ring area in squared degrees (only used to pick the largest polygon). */
function roughArea(ring: LonLat[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] as LonLat;
    const b = ring[(i + 1) % ring.length] as LonLat;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s / 2);
}

/**
 * Parse a field boundary from GeoJSON or KML. When the file holds several polygons the largest
 * one is used; its inner rings become holes.
 */
export function parseFieldFile(text: string): FieldSpec {
  const trimmed = text.trim();
  let polygons: LonLat[][][] = [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let json: unknown;
    try {
      json = JSON.parse(trimmed);
    } catch {
      throw new Error('The field file is not valid GeoJSON.');
    }
    polygonsFromGeoJSON(json, polygons);
  } else if (/<kml|<\?xml/i.test(trimmed)) {
    polygons = polygonsFromKml(trimmed);
  } else {
    throw new Error('Unrecognised field file. Use GeoJSON or KML with a polygon.');
  }
  polygons = polygons.filter((p) => (p[0]?.length ?? 0) >= 3);
  if (!polygons.length) throw new Error('No polygon found in the field file.');
  polygons.sort((a, b) => roughArea(b[0] as LonLat[]) - roughArea(a[0] as LonLat[]));
  const [outer, ...holes] = polygons[0] as LonLat[][];
  const clean = (ring: LonLat[]): LonLat[] =>
    ring.map((p) => [Number(p[0]), Number(p[1])] as LonLat);
  return {
    boundary: clean(outer as LonLat[]),
    holes: holes.filter((h) => h.length >= 3).map(clean),
  };
}
