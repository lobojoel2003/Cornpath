import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { XMLValidator } from 'fast-xml-parser';
import * as shapefile from 'shapefile';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CELL,
  crc32,
  designMaze,
  encodeDbf,
  inches,
  parseFieldFile,
  parseProject,
  renderVisitorMap,
  rowCuts,
  serializeProject,
  signedArea,
  textBitmap,
  themeBitmap,
  toCutSheetCSV,
  toGeoJSON,
  toKML,
  toShapefileZip,
  zip,
  type MazeDesign,
} from '../src/index.js';
import { main } from '../src/cli.js';
import { SAMPLE_FIELD } from './helpers.js';

let design: MazeDesign;
beforeAll(() => {
  design = designMaze({
    title: 'Test & "Maze" <2026>',
    field: { boundary: SAMPLE_FIELD },
    rows: { spacing: inches(30) },
    art: [
      { bitmap: themeBitmap('star'), width: 90 },
      { bitmap: textBitmap('HI'), width: 40, center: [-93.7026, 42.0081] },
    ],
    maze: { seed: 'exports', clueStations: 4 },
  });
});

describe('GeoJSON', () => {
  it('has every layer with RFC 7946 ring orientation', () => {
    const fc = toGeoJSON(design);
    const layers = new Set(fc.features.map((f) => f.properties.layer));
    expect([...layers].sort()).toEqual([
      'clue-station',
      'entrance',
      'exit',
      'field',
      'paths',
      'row-cut',
      'solution',
    ]);
    const paths = fc.features.find((f) => f.properties.layer === 'paths')!;
    expect(paths.geometry.type).toBe('MultiPolygon');
    for (const poly of paths.geometry.coordinates as [number, number][][][]) {
      poly.forEach((ring, i) => {
        expect(ring[0]).toEqual(ring[ring.length - 1]);
        if (i === 0) expect(signedArea(ring)).toBeGreaterThan(0);
        else expect(signedArea(ring)).toBeLessThan(0);
      });
    }
    const stations = fc.features.filter((f) => f.properties.layer === 'clue-station');
    expect(stations).toHaveLength(4);
    expect(
      toGeoJSON(design, { rowCuts: false, solution: false }).features.some(
        (f) => f.properties.layer === 'row-cut',
      ),
    ).toBe(false);
  });
  it('round-trips through parseFieldFile', () => {
    const field = parseFieldFile(JSON.stringify(toGeoJSON(design)));
    expect(field.boundary.length).toBeGreaterThanOrEqual(5);
  });
});

describe('KML', () => {
  it('is well-formed XML with escaped text and every folder', () => {
    const kml = toKML(design);
    expect(XMLValidator.validate(kml)).toBe(true);
    expect(kml).toContain('Test &amp; &quot;Maze&quot; &lt;2026&gt;');
    for (const name of [
      'Field',
      'Mowed paths',
      'Row cuts',
      'Solution',
      'Entrance and exit',
      'Clue stations',
    ]) {
      expect(kml).toContain(`<name>${name}</name>`);
    }
    const field = parseFieldFile(kml);
    expect(field.boundary.length).toBeGreaterThanOrEqual(5);
  });
});

describe('Shapefile', () => {
  it('writes a valid zip of readable shapefiles', async () => {
    const files = unzipSync(toShapefileZip(design));
    const names = Object.keys(files).sort();
    for (const layer of [
      'cornpath_field',
      'cornpath_paths',
      'cornpath_row_cuts',
      'cornpath_solution',
      'cornpath_points',
    ]) {
      for (const ext of ['shp', 'shx', 'dbf', 'prj', 'cpg'])
        expect(names).toContain(`${layer}.${ext}`);
    }
    expect(names).toContain('README.txt');
    const read = (layer: string) =>
      shapefile.read(files[`${layer}.shp`]!.slice().buffer, files[`${layer}.dbf`]!.slice().buffer);
    const field = await read('cornpath_field');
    expect(field.features[0]!.geometry.type).toBe('Polygon');
    expect(field.features[0]!.properties.NAME).toBe('Test & "Maze" <2026>');
    const paths = await read('cornpath_paths');
    expect(paths.features.length).toBeGreaterThan(0);
    expect(
      paths.features.every(
        (f) => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon',
      ),
    ).toBe(true);
    const cuts = await read('cornpath_row_cuts');
    expect(cuts.features.length).toBe(design.stats.rowCutCount);
    expect(cuts.features[0]!.properties.ROW).toBeGreaterThan(0);
    const points = await read('cornpath_points');
    const kinds = points.features.map((f) => f.properties.KIND);
    expect(kinds.filter((k) => k === 'clue')).toHaveLength(4);
    expect(kinds).toContain('entrance');
    expect(kinds).toContain('exit');
    const shx = files['cornpath_paths.shx']!;
    expect(shx.length).toBe(100 + 8 * paths.features.length);
  });
  it('encodes dBase text and numbers without splitting UTF-8', () => {
    const dbf = encodeDbf(
      [
        { name: 'T', type: 'C', length: 5 },
        { name: 'N', type: 'N', length: 6, decimals: 1 },
      ],
      [['héllo wörld', 3.14159]],
    );
    const record = new TextDecoder().decode(dbf.subarray(32 + 64 + 1 + 1, 32 + 64 + 1 + 1 + 11));
    expect(record.startsWith('héll')).toBe(true);
    expect(record.endsWith('   3.1')).toBe(true);
    expect(dbf[dbf.length - 1]).toBe(0x1a);
  });
  it('computes CRC-32 and stores files', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const z = zip([{ name: 'a.txt', data: 'corn' }]);
    expect(new TextDecoder().decode(unzipSync(z)['a.txt'])).toBe('corn');
  });
});

describe('cut sheet', () => {
  it('lists every row cut with distances from the field edge', () => {
    const csv = toCutSheetCSV(design).trim().split('\n');
    expect(csv[0]).toMatch(/^row,cut,from_[NESW]{1,2}_edge_m,to_[NESW]{1,2}_edge_m,length_m,/);
    expect(csv.length - 1).toBe(design.stats.rowCutCount);
    const [row, cut, from, to, len] = csv[1]!.split(',').map(Number);
    expect(row).toBeGreaterThan(0);
    expect(cut).toBe(1);
    expect(to! - from!).toBeCloseTo(len!, 1);
    const total = csv.slice(1).reduce((s, l) => s + Number(l.split(',')[4]), 0);
    // Each length is rounded to the centimetre, so allow 0.1 % drift in the sum.
    expect(Math.abs(total - design.stats.rowCutLength)).toBeLessThan(
      design.stats.rowCutLength * 0.001,
    );
    // Every mowed cell is covered by exactly one row cut.
    const mask = Uint8Array.from(design.cells, (c) => (c === CELL.PATH ? 1 : 0));
    const covered = rowCuts(mask, design.grid.width, design.grid.height).reduce(
      (s, c) => s + c.to - c.from,
      0,
    );
    expect(covered).toBe(mask.reduce((s, v) => s + v, 0));
  });
});

describe('visitor map', () => {
  it('renders well-formed SVG for visitors and staff', () => {
    for (const options of [
      {},
      { showSolution: true, units: 'metric' as const, paper: 'a4' as const },
      { bare: true },
      { orientation: 'portrait' as const },
    ]) {
      const svg = renderVisitorMap(design, options);
      expect(XMLValidator.validate(svg)).toBe(true);
      expect(svg.startsWith('<svg')).toBe(true);
    }
    expect(renderVisitorMap(design, { showSolution: true })).toContain('ANSWER KEY');
    expect(renderVisitorMap(design)).not.toContain('ANSWER KEY');
  });
});

describe('project files', () => {
  it('round-trips the design input including art', () => {
    const text = serializeProject(design.input);
    const input = parseProject(text);
    expect(input.art[0]!.bitmap).toEqual(design.input.art![0]!.bitmap);
    const again = designMaze(input);
    expect(again.cells).toEqual(design.cells);
  });
  it('rejects other files', () => {
    expect(() => parseProject('nope')).toThrow(/valid JSON/);
    expect(() => parseProject('{}')).toThrow(/Not a Cornpath project/);
    expect(() => parseProject(JSON.stringify({ format: 'cornpath-project', version: 99 }))).toThrow(
      /newer/,
    );
  });
});

describe('field import', () => {
  it('reads KML and GeoJSON polygons with holes and picks the largest', () => {
    const kml = `<?xml version="1.0"?><kml><Document><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>
      0,0,0 0.01,0,0 0.01,0.01,0 0,0.01,0 0,0,0</coordinates></LinearRing></outerBoundaryIs>
      <innerBoundaryIs><LinearRing><coordinates>0.004,0.004 0.005,0.004 0.005,0.005 0.004,0.004</coordinates></LinearRing></innerBoundaryIs>
      </Polygon></Placemark><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>1,1 1.001,1 1.001,1.001 1,1</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
    const field = parseFieldFile(kml);
    expect(field.boundary[1]).toEqual([0.01, 0]);
    expect(field.holes).toHaveLength(1);
    const gj = parseFieldFile(
      JSON.stringify({
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 0],
            ],
          ],
        ],
      }),
    );
    expect(gj.boundary).toHaveLength(4);
    expect(() => parseFieldFile('hello')).toThrow(/Unrecognised/);
    expect(() => parseFieldFile('{"type":"Point","coordinates":[0,0]}')).toThrow(/No polygon/);
    expect(() => parseFieldFile('{bad json')).toThrow(/not valid GeoJSON/);
  });
});

describe('cli', () => {
  it('generates every output and reports success', async () => {
    const out = mkdtempSync(join(tmpdir(), 'cornpath-'));
    const field = new URL('../../../examples/field-iowa.geojson', import.meta.url).pathname;
    const logs: string[] = [];
    const log = console.log;
    console.log = (...a: unknown[]) => logs.push(a.join(' '));
    try {
      const code = await main([
        'generate',
        '--field',
        field,
        '--theme',
        'barn',
        '--text',
        'HELLO',
        '--seed',
        'cli',
        '--out',
        out,
        '--difficulty',
        'hard',
        '--units',
        'metric',
      ]);
      expect(code).toBe(0);
    } finally {
      console.log = log;
    }
    expect(readdirSync(out).sort()).toEqual([
      'cut-sheet.csv',
      'design.cornpath.json',
      'maze-shapefile.zip',
      'maze.geojson',
      'maze.kml',
      'report.json',
      'staff-map.svg',
      'visitor-map.svg',
    ]);
    expect(logs.join('\n')).toContain('solvable at mower width');
    const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
    expect(report.checks.passed).toBe(true);
    expect(report.difficulty).toBe('hard');
    // Re-running from the saved project gives the same maze.
    const out2 = mkdtempSync(join(tmpdir(), 'cornpath-'));
    console.log = () => {};
    try {
      expect(
        await main([
          'generate',
          '--project',
          join(out, 'design.cornpath.json'),
          '--out',
          out2,
          '--formats',
          'geojson',
        ]),
      ).toBe(0);
    } finally {
      console.log = log;
    }
    expect(readFileSync(join(out2, 'maze.geojson'), 'utf8')).toBe(
      readFileSync(join(out, 'maze.geojson'), 'utf8'),
    );
  });
  it('validates arguments', async () => {
    const log = console.log;
    console.log = () => {};
    try {
      expect(await main(['--version'])).toBe(0);
      expect(await main(['themes'])).toBe(0);
      expect(await main([])).toBe(0);
    } finally {
      console.log = log;
    }
    await expect(main(['generate'])).rejects.toThrow(/--field/);
    await expect(main(['explode'])).rejects.toThrow(/Unknown command/);
    const field = new URL('../../../examples/field-iowa.geojson', import.meta.url).pathname;
    await expect(main(['generate', '--field', field, '--row-spacing', 'wide'])).rejects.toThrow(
      /not a length/,
    );
    await expect(main(['generate', '--field', field, '--difficulty', 'insane'])).rejects.toThrow(
      /difficulty/,
    );
    await expect(main(['generate', '--field', field, '--entrance', '5'])).rejects.toThrow(
      /LON,LAT/,
    );
  });
});
