#!/usr/bin/env node
/**
 * cornpath — design a corn maze from the command line.
 *
 *   cornpath generate --field field.geojson --theme pumpkin --text "HARVEST 2026" --out maze/
 */
import { realpathSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ArtLayer } from './art.js';
import { themeBitmap, textBitmap } from './art-sources.js';
import { designMaze, type DesignInput, type MazeDesign } from './design.js';
import { toCutSheetCSV } from './export/csv.js';
import { toGeoJSONString } from './export/geojson.js';
import { toKML } from './export/kml.js';
import { parseProject, serializeProject } from './export/project.js';
import { toShapefileZip } from './export/shapefile.js';
import { renderVisitorMap, type Paper } from './export/svg.js';
import { LocalFrame, openRing, type LonLat } from './geo.js';
import { parseFieldFile } from './import.js';
import type { Difficulty } from './maze.js';
import { readArtImage } from './node/index.js';
import { THEMES } from './themes.js';
import { formatArea, formatLength, parseLength, toFeet } from './units.js';
import { VERSION } from './version.js';

const HELP = `cornpath ${VERSION} — corn maze design on the real planting grid

Usage
  cornpath generate --field <field.geojson|kml> [options]
  cornpath generate --project <design.cornpath.json> [options]
  cornpath themes
  cornpath --version

Field and rows
  --field FILE            Field boundary (GeoJSON or KML polygon)
  --row-spacing LEN       Distance between planted rows (default 30in)
  --heading DEG           Bearing the rows run along (default: longest field edge)
  --ab-point LON,LAT      A point on a planted row, to line the grid up with the rows
  --along-step LEN        Grid step along the rows (default: row spacing)

Art (repeatable kinds, each may be combined)
  --theme NAME            Built-in line art: ${THEMES.map((t) => t.id).join(', ')}
  --theme-width LEN       Width of the theme on the ground (default 55% of field)
  --theme-at LON,LAT      Centre of the theme (default field centre)
  --text TEXT             Text to mow (use \\n for a new line)
  --text-width LEN        Width of the text (default 60% of field)
  --text-at LON,LAT       Centre of the text (default: below the field centre)
  --art FILE              Your own logo or sketch (PNG, PBM or PGM)
  --art-width LEN         Width of the image on the ground (default 60% of field)
  --art-at LON,LAT        Centre of the image (default field centre)
  --art-rotation DEG      Clockwise rotation of the image
  --art-mode MODE         fill (dark areas are mowed) or outline (edges are mowed)
  --art-threshold N       0-255 ink threshold (default automatic)
  --art-invert            Light areas are ink

Maze
  --difficulty LEVEL      easy | medium | hard (default medium)
  --seed TEXT             Same seed + same inputs = same maze (default "cornpath")
  --path-width LEN        Path width (default 7ft)
  --mower-width LEN       Mower deck width every path must fit (default 5ft)
  --wall-width LEN        Minimum corn between paths (default 7.5ft)
  --border LEN            Standing corn along the field edge (default = wall width)
  --stations N            Clue stations along the solution (default 6)
  --entrance LON,LAT      Preferred entrance location (default south side)
  --exit LON,LAT          Preferred exit location (default chosen by difficulty)

Output
  --out DIR               Output folder (default ./cornpath-out)
  --formats LIST          Any of geojson,kml,shp,csv,svg,staff,project,report (default all)
  --title TEXT            Title for the visitor map
  --subtitle TEXT         Subtitle for the visitor map
  --units SYSTEM          imperial | metric (default imperial)
  --paper SIZE            letter | tabloid | a4 | a3 (default letter)
  --quiet                 Only print errors

Lengths accept units: 30in, 0.76m, 8ft, 240cm. Exit code is 2 when a check fails.
`;

type Args = Map<string, string[]>;

function parseArgs(argv: string[]): { command: string; args: Args } {
  const args: Args = new Map();
  let command = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
      let value = eq > 0 ? a.slice(eq + 1) : 'true';
      if (eq < 0 && i + 1 < argv.length && !(argv[i + 1] as string).startsWith('--'))
        value = argv[++i] as string;
      args.set(key, [...(args.get(key) ?? []), value]);
    } else if (!command) command = a;
    else throw new Error(`Unexpected argument "${a}".`);
  }
  return { command, args };
}

const one = (args: Args, key: string): string | undefined => args.get(key)?.at(-1);

function length(args: Args, key: string): number | undefined {
  const v = one(args, key);
  if (v === undefined) return undefined;
  const m = parseLength(v);
  if (!(m > 0)) throw new Error(`--${key}: "${v}" is not a length (try 30in, 2.4m or 8ft).`);
  return m;
}

function number(args: Args, key: string): number | undefined {
  const v = one(args, key);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`--${key}: "${v}" is not a number.`);
  return n;
}

function lonLat(args: Args, key: string): LonLat | undefined {
  const v = one(args, key);
  if (v === undefined) return undefined;
  const parts = v.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 2 || parts.some((p) => !Number.isFinite(p))) {
    throw new Error(`--${key}: expected LON,LAT (for example -93.7025,42.0088).`);
  }
  return [parts[0] as number, parts[1] as number];
}

function fieldSpan(boundary: LonLat[]): { width: number; height: number; south: number } {
  const pts = openRing(boundary);
  const frame = new LocalFrame(pts[0] as LonLat);
  const local = pts.map((p) => frame.toLocal(p));
  const xs = local.map((p) => p[0]);
  const ys = local.map((p) => p[1]);
  return {
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
    south: Math.min(...ys),
  };
}

async function buildInput(args: Args): Promise<DesignInput> {
  const projectPath = one(args, 'project');
  let input: DesignInput;
  if (projectPath) {
    input = parseProject(await readFile(projectPath, 'utf8'));
  } else {
    const fieldPath = one(args, 'field');
    if (!fieldPath)
      throw new Error('Missing --field <file> (GeoJSON or KML with the field outline).');
    input = { field: parseFieldFile(await readFile(fieldPath, 'utf8')), rows: { spacing: 0.762 } };
  }
  const field = input.field;
  const span = fieldSpan(field.boundary);
  const size = Math.min(span.width, span.height);

  const rows = { ...input.rows };
  const spacing = length(args, 'row-spacing');
  if (spacing !== undefined) rows.spacing = spacing;
  const heading = number(args, 'heading');
  if (heading !== undefined) rows.heading = heading;
  const ab = lonLat(args, 'ab-point');
  if (ab) rows.origin = ab;
  const along = length(args, 'along-step');
  if (along !== undefined) rows.alongStep = along;

  const art: ArtLayer[] = [...(input.art ?? [])];
  const theme = one(args, 'theme');
  if (theme) {
    const at = lonLat(args, 'theme-at');
    art.push({
      bitmap: themeBitmap(theme),
      width: length(args, 'theme-width') ?? size * 0.55,
      ...(at ? { center: at } : {}),
      mode: 'fill',
    });
  }
  const text = one(args, 'text');
  if (text) {
    const at = lonLat(args, 'text-at');
    const pts = openRing(field.boundary);
    const frame = new LocalFrame(pts[0] as LonLat);
    const local = pts.map((p) => frame.toLocal(p));
    const cx = (Math.max(...local.map((p) => p[0])) + Math.min(...local.map((p) => p[0]))) / 2;
    const fallback = frame.toLonLat([cx, span.south + span.height * 0.17]);
    art.push({
      bitmap: textBitmap(text.replace(/\\n/g, '\n')),
      width: length(args, 'text-width') ?? span.width * 0.6,
      ...(at || theme ? { center: at ?? fallback } : {}),
      mode: 'fill',
    });
  }
  const image = one(args, 'art');
  if (image) {
    const at = lonLat(args, 'art-at');
    const threshold = number(args, 'art-threshold');
    const rotation = number(args, 'art-rotation');
    const mode = one(args, 'art-mode') ?? 'fill';
    if (mode !== 'fill' && mode !== 'outline')
      throw new Error('--art-mode must be fill or outline.');
    art.push({
      bitmap: await readArtImage(resolve(image), {
        ...(threshold !== undefined ? { threshold } : {}),
        invert: args.has('art-invert'),
      }),
      width: length(args, 'art-width') ?? size * 0.6,
      ...(at ? { center: at } : {}),
      ...(rotation !== undefined ? { rotation } : {}),
      mode,
    });
  }

  const maze = { ...(input.maze ?? {}) };
  const difficulty = one(args, 'difficulty');
  if (difficulty) {
    if (!['easy', 'medium', 'hard'].includes(difficulty))
      throw new Error('--difficulty must be easy, medium or hard.');
    maze.difficulty = difficulty as Difficulty;
  }
  const seed = one(args, 'seed');
  if (seed !== undefined) maze.seed = seed;
  const pathWidth = length(args, 'path-width');
  if (pathWidth !== undefined) maze.pathWidth = pathWidth;
  const mowerWidth = length(args, 'mower-width');
  if (mowerWidth !== undefined) maze.mowerWidth = mowerWidth;
  const wallWidth = length(args, 'wall-width');
  if (wallWidth !== undefined) maze.wallWidth = wallWidth;
  const border = length(args, 'border');
  if (border !== undefined) maze.borderWidth = border;
  const stations = number(args, 'stations');
  if (stations !== undefined) maze.clueStations = stations;
  const entrance = lonLat(args, 'entrance');
  if (entrance) maze.entrance = entrance;
  const exit = lonLat(args, 'exit');
  if (exit) maze.exit = exit;

  const title = one(args, 'title');
  const subtitle = one(args, 'subtitle');
  return {
    ...input,
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    rows,
    art,
    maze,
  };
}

const ALL_FORMATS = ['geojson', 'kml', 'shp', 'csv', 'svg', 'staff', 'project', 'report'];

async function writeOutputs(design: MazeDesign, args: Args): Promise<string[]> {
  const dir = resolve(one(args, 'out') ?? 'cornpath-out');
  await mkdir(dir, { recursive: true });
  const formats = (one(args, 'formats') ?? ALL_FORMATS.join(','))
    .split(',')
    .map((f) => f.trim().toLowerCase())
    .filter(Boolean);
  for (const f of formats) if (!ALL_FORMATS.includes(f)) throw new Error(`Unknown format "${f}".`);
  const units = one(args, 'units') === 'metric' ? 'metric' : 'imperial';
  const paper = (one(args, 'paper') ?? 'letter') as Paper;
  const written: string[] = [];
  const put = async (name: string, data: string | Uint8Array): Promise<void> => {
    await writeFile(join(dir, name), data);
    written.push(join(dir, name));
  };
  if (formats.includes('geojson')) await put('maze.geojson', toGeoJSONString(design));
  if (formats.includes('kml')) await put('maze.kml', toKML(design));
  if (formats.includes('shp')) await put('maze-shapefile.zip', toShapefileZip(design));
  if (formats.includes('csv')) await put('cut-sheet.csv', toCutSheetCSV(design));
  if (formats.includes('svg'))
    await put('visitor-map.svg', renderVisitorMap(design, { units, paper }));
  if (formats.includes('staff'))
    await put('staff-map.svg', renderVisitorMap(design, { units, paper, showSolution: true }));
  if (formats.includes('project'))
    await put('design.cornpath.json', serializeProject(design.input));
  if (formats.includes('report')) {
    const report = {
      generator: design.generator,
      seed: design.options.seed,
      difficulty: design.options.difficulty,
      options: design.options,
      checks: design.checks,
      stats: design.stats,
      entrance: design.entrance,
      exit: design.exit,
      stations: design.stations.map(({ grid: _grid, ...s }) => s),
    };
    await put('report.json', JSON.stringify(report, null, 2));
  }
  return written;
}

export async function main(argv: string[]): Promise<number> {
  const { command, args } = parseArgs(argv);
  if (args.has('version') || command === 'version') {
    console.log(VERSION);
    return 0;
  }
  if (!command || command === 'help' || args.has('help')) {
    console.log(HELP);
    return 0;
  }
  if (command === 'themes') {
    for (const t of THEMES) console.log(`${t.id.padEnd(12)}${t.label}`);
    return 0;
  }
  if (command !== 'generate')
    throw new Error(`Unknown command "${command}". Run "cornpath --help".`);
  const quiet = args.has('quiet');
  const input = await buildInput(args);
  const design = designMaze(input);
  const files = await writeOutputs(design, args);
  if (!quiet) {
    const s = design.stats;
    const c = design.checks;
    const units = one(args, 'units') === 'metric' ? 'metric' : 'imperial';
    const mark = (ok: boolean): string => (ok ? '✔' : '✘');
    console.log(
      `cornpath ${VERSION} · seed ${String(design.options.seed)} · ${design.options.difficulty} · ${design.elapsed} ms`,
    );
    console.log(
      `  field      ${formatArea(s.fieldArea, units)}, ${s.rows} rows, ${s.cutPercent}% mowed`,
    );
    console.log(
      `  trails     ${formatLength(s.trailLength, units)} · solution ${formatLength(s.solutionLength, units)} · ${s.deadEnds} dead ends`,
    );
    console.log(`  ${mark(c.solvable)} solvable at mower width`);
    console.log(
      `  ${mark(c.mowerWidthOk)} every path fits a ${c.mowerWidth.toFixed(2)} m (${toFeet(c.mowerWidth).toFixed(1)} ft) mower`,
    );
    console.log(`  ${mark(c.allReachable)} every path reachable from the entrance`);
    const short = (m: number): string =>
      units === 'imperial' ? `${toFeet(m).toFixed(1)} ft` : `${m.toFixed(2)} m`;
    for (const issue of c.issues) {
      const text =
        issue.code === 'thin-wall'
          ? `${issue.count ?? issue.where.length} spot(s) where the corn between two paths is thinner than ${short(c.wallWidth)} (usually inside the art)`
          : issue.message;
      console.log(`  ${issue.severity === 'error' ? '✘' : '!'} ${text}`);
    }
    console.log(`  ${design.stations.length} clue stations · ${s.rowCutCount} row cuts`);
    for (const f of files) console.log(`  → ${f}`);
  }
  return design.checks.passed ? 0 : 2;
}

const isEntry = (() => {
  try {
    return (
      !!process.argv[1] &&
      realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
})();

if (isEntry) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(`cornpath: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    },
  );
}
