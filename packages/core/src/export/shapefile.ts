/**
 * ESRI Shapefile writer (points, polylines, polygons + dBase attributes), packed into a ZIP.
 * Shapefiles are what most farm GPS and precision-ag software import.
 */
import type { MazeDesign } from '../design.js';
import { signedArea, type LonLat } from '../geo.js';
import { cutPolygons, fieldPolygon, roundLL, rowCutSheet } from './geometry.js';
import { zip, type ZipEntry } from './zip.js';

export const WGS84_PRJ =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

export type ShapeType = 'point' | 'polyline' | 'polygon';
const SHAPE_CODE: Record<ShapeType, number> = { point: 1, polyline: 3, polygon: 5 };

export interface DbfField {
  name: string;
  type: 'C' | 'N';
  length: number;
  decimals?: number;
}

export interface ShapeLayer {
  name: string;
  type: ShapeType;
  fields: DbfField[];
  /** One entry per record: point = [LonLat], polyline/polygon = list of parts (rings). */
  records: { parts: LonLat[][]; attributes: (string | number)[] }[];
}

const encoder = new TextEncoder();

function bbox(parts: LonLat[][]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const part of parts) {
    for (const [x, y] of part) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : [0, 0, 0, 0];
}

function header(
  view: DataView,
  fileBytes: number,
  type: number,
  box: [number, number, number, number],
): void {
  view.setInt32(0, 9994, false);
  view.setInt32(24, fileBytes / 2, false);
  view.setInt32(28, 1000, true);
  view.setInt32(32, type, true);
  view.setFloat64(36, box[0], true);
  view.setFloat64(44, box[1], true);
  view.setFloat64(52, box[2], true);
  view.setFloat64(60, box[3], true);
}

/** Encode the .shp and .shx files of a layer. */
export function encodeShp(layer: ShapeLayer): { shp: Uint8Array; shx: Uint8Array } {
  const code = SHAPE_CODE[layer.type];
  const contents = layer.records.map((rec) => {
    if (layer.type === 'point') {
      const p = rec.parts[0]?.[0] ?? [0, 0];
      const buf = new Uint8Array(20);
      const v = new DataView(buf.buffer);
      v.setInt32(0, 1, true);
      v.setFloat64(4, p[0], true);
      v.setFloat64(12, p[1], true);
      return buf;
    }
    const parts = rec.parts;
    const nPoints = parts.reduce((s, p) => s + p.length, 0);
    const buf = new Uint8Array(44 + 4 * parts.length + 16 * nPoints);
    const v = new DataView(buf.buffer);
    v.setInt32(0, code, true);
    const b = bbox(parts);
    b.forEach((value, i) => v.setFloat64(4 + i * 8, value, true));
    v.setInt32(36, parts.length, true);
    v.setInt32(40, nPoints, true);
    let index = 0;
    parts.forEach((part, i) => {
      v.setInt32(44 + i * 4, index, true);
      index += part.length;
    });
    let o = 44 + 4 * parts.length;
    for (const part of parts) {
      for (const [x, y] of part) {
        v.setFloat64(o, x, true);
        v.setFloat64(o + 8, y, true);
        o += 16;
      }
    }
    return buf;
  });
  const box = bbox(layer.records.flatMap((r) => r.parts));
  const shpBytes = 100 + contents.reduce((s, c) => s + 8 + c.length, 0);
  const shp = new Uint8Array(shpBytes);
  const shx = new Uint8Array(100 + 8 * contents.length);
  const sv = new DataView(shp.buffer);
  const xv = new DataView(shx.buffer);
  header(sv, shpBytes, code, box);
  header(xv, shx.length, code, box);
  let o = 100;
  contents.forEach((c, i) => {
    xv.setInt32(100 + i * 8, o / 2, false);
    xv.setInt32(104 + i * 8, c.length / 2, false);
    sv.setInt32(o, i + 1, false);
    sv.setInt32(o + 4, c.length / 2, false);
    shp.set(c, o + 8);
    o += 8 + c.length;
  });
  return { shp, shx };
}

/** Encode a dBase III attribute table (UTF-8 text, see the .cpg file). */
export function encodeDbf(
  fields: DbfField[],
  rows: (string | number)[][],
  date = new Date(),
): Uint8Array {
  const recordLength = 1 + fields.reduce((s, f) => s + f.length, 0);
  const headerLength = 32 + 32 * fields.length + 1;
  const out = new Uint8Array(headerLength + recordLength * rows.length + 1);
  const v = new DataView(out.buffer);
  out[0] = 0x03;
  out[1] = date.getFullYear() - 1900;
  out[2] = date.getMonth() + 1;
  out[3] = date.getDate();
  v.setUint32(4, rows.length, true);
  v.setUint16(8, headerLength, true);
  v.setUint16(10, recordLength, true);
  fields.forEach((f, i) => {
    const base = 32 + i * 32;
    out.set(encoder.encode(f.name.slice(0, 10)), base);
    out[base + 11] = f.type.charCodeAt(0);
    out[base + 16] = f.length;
    out[base + 17] = f.decimals ?? 0;
  });
  out[headerLength - 1] = 0x0d;
  rows.forEach((row, r) => {
    let o = headerLength + r * recordLength;
    out[o++] = 0x20;
    fields.forEach((f, i) => {
      const value = row[i];
      let text: string;
      if (f.type === 'N') {
        text =
          typeof value === 'number' && Number.isFinite(value) ? value.toFixed(f.decimals ?? 0) : '';
        text = text.slice(0, f.length).padStart(f.length, ' ');
      } else {
        text = String(value ?? '');
      }
      let bytes = encoder.encode(text);
      if (bytes.length > f.length) {
        // Trim by characters so multi-byte UTF-8 sequences are never split.
        let chars = [...text];
        while (encoder.encode(chars.join('')).length > f.length) chars = chars.slice(0, -1);
        bytes = encoder.encode(chars.join(''));
      }
      out.fill(0x20, o, o + f.length);
      out.set(bytes, o);
      o += f.length;
    });
  });
  out[out.length - 1] = 0x1a;
  return out;
}

/** All files of one layer: .shp .shx .dbf .prj .cpg */
export function shapefileEntries(layer: ShapeLayer, date = new Date()): ZipEntry[] {
  const { shp, shx } = encodeShp(layer);
  return [
    { name: `${layer.name}.shp`, data: shp },
    { name: `${layer.name}.shx`, data: shx },
    {
      name: `${layer.name}.dbf`,
      data: encodeDbf(
        layer.fields,
        layer.records.map((r) => r.attributes),
        date,
      ),
    },
    { name: `${layer.name}.prj`, data: WGS84_PRJ },
    { name: `${layer.name}.cpg`, data: 'UTF-8' },
  ];
}

/** Shapefile rings: outer clockwise, holes counter-clockwise. */
function shapefileRings(poly: LonLat[][]): LonLat[][] {
  return poly.map((ring, i) => {
    const cw = signedArea(ring) < 0;
    return cw === (i === 0) ? ring : ring.slice().reverse();
  });
}

/** The maze's layers as shapefile layers. */
export function shapefileLayers(design: MazeDesign): ShapeLayer[] {
  const layers: ShapeLayer[] = [];
  layers.push({
    name: 'cornpath_field',
    type: 'polygon',
    fields: [
      { name: 'NAME', type: 'C', length: 80 },
      { name: 'AREA_M2', type: 'N', length: 14, decimals: 1 },
      { name: 'ROW_SP_M', type: 'N', length: 10, decimals: 4 },
      { name: 'ROW_HDG', type: 'N', length: 8, decimals: 2 },
    ],
    records: [
      {
        parts: shapefileRings(fieldPolygon(design)),
        attributes: [
          design.input.title ?? 'Cornpath maze',
          design.stats.fieldArea,
          design.grid.sx,
          design.grid.heading,
        ],
      },
    ],
  });
  const polys = cutPolygons(design);
  layers.push({
    name: 'cornpath_paths',
    type: 'polygon',
    fields: [
      { name: 'ID', type: 'N', length: 8 },
      { name: 'AREA_M2', type: 'N', length: 14, decimals: 1 },
    ],
    records: polys.map((poly, i) => ({
      parts: shapefileRings(poly),
      attributes: [i + 1, Math.abs(areaOf(poly))],
    })),
  });
  const sheet = rowCutSheet(design);
  layers.push({
    name: 'cornpath_row_cuts',
    type: 'polyline',
    fields: [
      { name: 'ROW', type: 'N', length: 6 },
      { name: 'CUT', type: 'N', length: 4 },
      { name: 'FROM_M', type: 'N', length: 10, decimals: 2 },
      { name: 'TO_M', type: 'N', length: 10, decimals: 2 },
      { name: 'LENGTH_M', type: 'N', length: 10, decimals: 2 },
      { name: 'FROM_EDGE', type: 'C', length: 4 },
    ],
    records: sheet.cuts.map((c) => ({
      parts: [[c.start, c.end]],
      attributes: [c.row, c.cut, c.from, c.to, c.length, sheet.edge],
    })),
  });
  if (design.solution) {
    layers.push({
      name: 'cornpath_solution',
      type: 'polyline',
      fields: [{ name: 'LENGTH_M', type: 'N', length: 12, decimals: 1 }],
      records: [
        { parts: [design.solution.path.map(roundLL)], attributes: [design.solution.length] },
      ],
    });
  }
  const points: ShapeLayer['records'] = [];
  if (design.entrance)
    points.push({
      parts: [[roundLL(design.entrance.position)]],
      attributes: ['entrance', 0, '', design.entrance.heading],
    });
  if (design.exit)
    points.push({
      parts: [[roundLL(design.exit.position)]],
      attributes: ['exit', 0, '', design.exit.heading],
    });
  for (const s of design.stations) {
    points.push({
      parts: [[roundLL(s.position)]],
      attributes: ['clue', s.number, s.direction, s.heading],
    });
  }
  layers.push({
    name: 'cornpath_points',
    type: 'point',
    fields: [
      { name: 'KIND', type: 'C', length: 10 },
      { name: 'NUMBER', type: 'N', length: 4 },
      { name: 'CORRECT', type: 'C', length: 3 },
      { name: 'HEADING', type: 'N', length: 7, decimals: 1 },
    ],
    records: points,
  });
  return layers;
}

function areaOf(poly: LonLat[][]): number {
  // Rough planar area in square meters from lon/lat (fine for an attribute).
  const lat = ((poly[0]?.[0]?.[1] ?? 0) * Math.PI) / 180;
  const kx = 111320 * Math.cos(lat);
  const ky = 110574;
  return poly.reduce((sum, ring, i) => {
    const a = Math.abs(signedArea(ring.map(([x, y]) => [x * kx, y * ky])));
    return sum + (i === 0 ? a : -a);
  }, 0);
}

/** A ZIP with one shapefile per layer (field, paths, row cuts, solution, points). */
export function toShapefileZip(design: MazeDesign, date = new Date()): Uint8Array {
  const entries = shapefileLayers(design).flatMap((layer) => shapefileEntries(layer, date));
  entries.push({
    name: 'README.txt',
    data:
      `Cornpath cut file — ${design.input.title ?? 'Cornpath maze'}\n` +
      `Generated by ${design.generator}. Coordinates: WGS84 longitude/latitude (EPSG:4326).\n\n` +
      'cornpath_field      field outline\n' +
      'cornpath_paths      areas to mow (polygons)\n' +
      `cornpath_row_cuts   one line per mowing pass along a planted row; FROM_M/TO_M are measured along the row from the ${rowCutSheet(design).edge} edge of the field\n` +
      'cornpath_solution   the route from entrance to exit (staff only)\n' +
      'cornpath_points     entrance, exit and clue stations (CORRECT = compass direction of the right way on)\n',
  });
  return zip(entries, date);
}
