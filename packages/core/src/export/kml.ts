import type { MazeDesign } from '../design.js';
import type { LonLat } from '../geo.js';
import { cutPolygons, fieldPolygon, roundLL, rowCutSheet } from './geometry.js';

export interface KMLOptions {
  /** Include one line per mowing pass along a row. Default true. */
  rowCuts?: boolean;
  /** Include the solution line. Default true. */
  solution?: boolean;
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const coords = (pts: LonLat[]): string => pts.map((p) => `${p[0]},${p[1]},0`).join(' ');

function polygonXml(rings: LonLat[][]): string {
  const [outer, ...holes] = rings;
  return (
    `<Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>${coords(outer ?? [])}</coordinates></LinearRing></outerBoundaryIs>` +
    holes
      .map(
        (h) =>
          `<innerBoundaryIs><LinearRing><coordinates>${coords(h)}</coordinates></LinearRing></innerBoundaryIs>`,
      )
      .join('') +
    `</Polygon>`
  );
}

/** KML 2.2 document with folders for the field, paths, row cuts, solution, gates and clue stations. */
export function toKML(design: MazeDesign, options: KMLOptions = {}): string {
  const title = escapeXml(design.input.title ?? 'Cornpath maze');
  const parts: string[] = [];
  parts.push('<?xml version="1.0" encoding="UTF-8"?>');
  parts.push('<kml xmlns="http://www.opengis.net/kml/2.2">');
  parts.push(`<Document><name>${title}</name>`);
  parts.push(
    `<description>${escapeXml(
      `${design.generator} · seed ${design.options.seed} · ${design.options.difficulty} · path ${design.checks.pathWidth.toFixed(2)} m · rows ${design.grid.sx.toFixed(3)} m apart at ${design.grid.heading.toFixed(1)}°`,
    )}</description>`,
  );
  parts.push(
    '<Style id="field"><LineStyle><color>ff1f6b2e</color><width>3</width></LineStyle><PolyStyle><color>402e8b57</color></PolyStyle></Style>',
    '<Style id="paths"><LineStyle><color>ff3c8cd6</color><width>1</width></LineStyle><PolyStyle><color>cc8cc4e8</color></PolyStyle></Style>',
    '<Style id="rowcut"><LineStyle><color>ff2a6fdb</color><width>1</width></LineStyle></Style>',
    '<Style id="solution"><LineStyle><color>ff2020d0</color><width>3</width></LineStyle></Style>',
    '<Style id="gate"><IconStyle><scale>1.2</scale><Icon><href>http://maps.google.com/mapfiles/kml/paddle/grn-stars.png</href></Icon></IconStyle></Style>',
    '<Style id="station"><IconStyle><scale>1.0</scale><Icon><href>http://maps.google.com/mapfiles/kml/paddle/ylw-circle.png</href></Icon></IconStyle></Style>',
  );

  parts.push(
    `<Folder><name>Field</name><Placemark><name>${title}</name><styleUrl>#field</styleUrl>`,
  );
  parts.push(polygonXml(fieldPolygon(design)));
  parts.push('</Placemark></Folder>');

  parts.push(
    '<Folder><name>Mowed paths</name><Placemark><name>Paths</name><styleUrl>#paths</styleUrl><MultiGeometry>',
  );
  for (const poly of cutPolygons(design)) parts.push(polygonXml(poly));
  parts.push('</MultiGeometry></Placemark></Folder>');

  if (options.rowCuts ?? true) {
    const sheet = rowCutSheet(design);
    parts.push(
      `<Folder><name>Row cuts</name><description>Distances measured from the ${sheet.edge} edge</description><visibility>0</visibility>`,
    );
    for (const c of sheet.cuts) {
      parts.push(
        `<Placemark><name>Row ${c.row} cut ${c.cut}</name><visibility>0</visibility><description>${c.from.toFixed(2)}–${c.to.toFixed(2)} m from ${sheet.edge} edge (${c.length.toFixed(2)} m)</description><styleUrl>#rowcut</styleUrl><LineString><coordinates>${coords([c.start, c.end])}</coordinates></LineString></Placemark>`,
      );
    }
    parts.push('</Folder>');
  }

  if (design.solution && (options.solution ?? true)) {
    parts.push(
      `<Folder><name>Solution</name><visibility>0</visibility><Placemark><name>Solution (${Math.round(design.solution.length)} m)</name><visibility>0</visibility><styleUrl>#solution</styleUrl><LineString><tessellate>1</tessellate><coordinates>${coords(design.solution.path.map(roundLL))}</coordinates></LineString></Placemark></Folder>`,
    );
  }

  parts.push('<Folder><name>Entrance and exit</name>');
  for (const [name, gate] of [
    ['Entrance', design.entrance],
    ['Exit', design.exit],
  ] as const) {
    if (!gate) continue;
    parts.push(
      `<Placemark><name>${name}</name><styleUrl>#gate</styleUrl><Point><coordinates>${coords([roundLL(gate.position)])}</coordinates></Point></Placemark>`,
    );
  }
  parts.push('</Folder>');

  parts.push('<Folder><name>Clue stations</name>');
  for (const s of design.stations) {
    parts.push(
      `<Placemark><name>${s.number}</name><description>Clue station ${s.number}: correct way is ${s.direction} (${s.heading}°), ${s.choices} way(s) on, ${Math.round(s.distance)} m along the solution</description><styleUrl>#station</styleUrl><Point><coordinates>${coords([roundLL(s.position)])}</coordinates></Point></Placemark>`,
    );
  }
  parts.push('</Folder>');
  parts.push('</Document></kml>');
  return parts.join('\n');
}
