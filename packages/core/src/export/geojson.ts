import type { MazeDesign } from '../design.js';
import type { LonLat } from '../geo.js';
import { cutPolygons, fieldPolygon, roundLL, rowCutSheet } from './geometry.js';

export interface GeoJSONOptions {
  /** Include one LineString per mowing pass along a row. Default true. */
  rowCuts?: boolean;
  /** Include the solution line. Default true. */
  solution?: boolean;
}

type Geometry =
  | { type: 'Point'; coordinates: LonLat }
  | { type: 'LineString'; coordinates: LonLat[] }
  | { type: 'Polygon'; coordinates: LonLat[][] }
  | { type: 'MultiPolygon'; coordinates: LonLat[][][] };

export interface Feature {
  type: 'Feature';
  properties: Record<string, string | number | boolean | null>;
  geometry: Geometry;
}

export interface FeatureCollection {
  type: 'FeatureCollection';
  name: string;
  features: Feature[];
}

/**
 * The cut file as GeoJSON (RFC 7946, WGS84 lon/lat). Every feature has a `layer` property:
 * field, paths, row-cut, solution, entrance, exit, clue-station.
 */
export function toGeoJSON(design: MazeDesign, options: GeoJSONOptions = {}): FeatureCollection {
  const features: Feature[] = [];
  const title = design.input.title ?? 'Cornpath maze';
  features.push({
    type: 'Feature',
    properties: {
      layer: 'field',
      name: title,
      area_m2: design.stats.fieldArea,
      row_spacing_m: design.grid.sx,
      row_heading_deg: Math.round(design.grid.heading * 100) / 100,
      seed: String(design.options.seed),
      difficulty: design.options.difficulty,
      generator: design.generator,
    },
    geometry: { type: 'Polygon', coordinates: fieldPolygon(design) },
  });
  features.push({
    type: 'Feature',
    properties: {
      layer: 'paths',
      name: 'Mowed paths',
      area_m2: design.stats.cutArea,
      path_width_m: Math.round(design.checks.pathWidth * 1000) / 1000,
    },
    geometry: { type: 'MultiPolygon', coordinates: cutPolygons(design) },
  });
  if (options.rowCuts ?? true) {
    const sheet = rowCutSheet(design);
    for (const c of sheet.cuts) {
      features.push({
        type: 'Feature',
        properties: {
          layer: 'row-cut',
          row: c.row,
          cut: c.cut,
          from_m: c.from,
          to_m: c.to,
          length_m: c.length,
          measured_from: `${sheet.edge} edge`,
        },
        geometry: { type: 'LineString', coordinates: [c.start, c.end] },
      });
    }
  }
  if (design.solution && (options.solution ?? true)) {
    features.push({
      type: 'Feature',
      properties: { layer: 'solution', name: 'Solution', length_m: design.solution.length },
      geometry: { type: 'LineString', coordinates: design.solution.path.map(roundLL) },
    });
  }
  for (const [layer, gate] of [
    ['entrance', design.entrance],
    ['exit', design.exit],
  ] as const) {
    if (!gate) continue;
    features.push({
      type: 'Feature',
      properties: {
        layer,
        name: layer === 'entrance' ? 'Entrance' : 'Exit',
        heading_deg: gate.heading,
      },
      geometry: { type: 'Point', coordinates: roundLL(gate.position) },
    });
  }
  for (const s of design.stations) {
    features.push({
      type: 'Feature',
      properties: {
        layer: 'clue-station',
        name: `Clue station ${s.number}`,
        number: s.number,
        correct_direction: s.direction,
        heading_deg: s.heading,
        distance_m: s.distance,
        choices: s.choices,
      },
      geometry: { type: 'Point', coordinates: roundLL(s.position) },
    });
  }
  return { type: 'FeatureCollection', name: title, features };
}

/** GeoJSON as a string (compact by default). */
export function toGeoJSONString(
  design: MazeDesign,
  options: GeoJSONOptions & { pretty?: boolean } = {},
): string {
  return JSON.stringify(toGeoJSON(design, options), null, options.pretty ? 2 : undefined);
}
