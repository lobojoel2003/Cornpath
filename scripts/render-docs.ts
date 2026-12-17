/**
 * Regenerates the README images in docs/images from the real engine output.
 *
 *   npm run docs:images              # maps and diagrams
 *   npm run docs:images -- --app     # also a screenshot of the web app (needs `npm run build`)
 *
 * Needs Chromium for Playwright (`npx playwright install chromium`).
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from '@playwright/test';
import {
  CELL,
  GridFrame,
  designMaze,
  getFrame,
  inches,
  inkOnGrid,
  renderVisitorMap,
  textBitmap,
  themeBitmap,
  traceRegions,
  type DesignInput,
  type Difficulty,
  type LonLat,
  type MazeDesign,
  type Vec2,
} from '../packages/core/src/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = (name: string): string => join(root, 'docs', 'images', name);
const boundary: LonLat[] = JSON.parse(
  readFileSync(join(root, 'examples', 'field-iowa.geojson'), 'utf8'),
).features[0].geometry.coordinates[0];

const PAPER = '#fbf6ea';
const CORN = '#3f7d3a';
const CORN_DARK = '#23491f';
const GOLD = '#f3c96b';
const INK = '#2b2a24';

function sampleInput(difficulty: Difficulty = 'medium', seed = 'prairie-sky'): DesignInput {
  const frame = new GridFrame({ boundary }, { spacing: inches(30) }, 0);
  return {
    title: 'Prairie Sky Corn Maze',
    subtitle: 'Fall 2026 · Story County, Iowa',
    field: { boundary },
    rows: { spacing: inches(30) },
    art: [
      { bitmap: themeBitmap('pumpkin'), width: 118, center: frame.local.toLonLat([-2, 18]) },
      { bitmap: textBitmap('HARVEST 2026'), width: 150, center: frame.local.toLonLat([0, -82]) },
    ],
    maze: { difficulty, seed, clueStations: 6 },
  };
}

/** Projection of a design's local meters into a w x h box (north up). */
function projector(design: MazeDesign, w: number, h: number, pad = 18) {
  const frame = getFrame(design);
  const ring = frame.fieldEnu[0] as Vec2[];
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [minE, maxE, minN, maxN] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const k = Math.min((w - 2 * pad) / (maxE - minE), (h - 2 * pad) / (maxN - minN));
  const ox = (w - (maxE - minE) * k) / 2;
  const oy = (h - (maxN - minN) * k) / 2;
  return {
    frame,
    k,
    enu: (p: Vec2): Vec2 => [ox + (p[0] - minE) * k, oy + (maxN - p[1]) * k],
    grid(x: number, y: number): Vec2 {
      return this.enu(frame.toEnu(x, y));
    },
  };
}

const d = (pts: Vec2[]): string =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('') + 'Z';

function maskPath(mask: Uint8Array, design: MazeDesign, P: ReturnType<typeof projector>): string {
  return traceRegions(mask, design.grid.width, design.grid.height)
    .map((poly) => poly.map((ring) => d(ring.map(([x, y]) => P.grid(x, y)))).join(''))
    .join('');
}

/** Panel 1: the art as placed on the field. */
function artPanel(design: MazeDesign, w: number, h: number): string {
  const P = projector(design, w, h);
  const W = design.grid.width;
  const H = design.grid.height;
  const ink = new Uint8Array(W * H);
  for (const layer of design.input.art ?? []) {
    const m = inkOnGrid(layer, P.frame, [0, 0]);
    for (let i = 0; i < m.length; i++) if (m[i]) ink[i] = 1;
  }
  const field = d((P.frame.fieldEnu[0] as Vec2[]).map(P.enu));
  return `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="${PAPER}"/>
    <path d="${field}" fill="#f1e9d2" stroke="${CORN_DARK}" stroke-width="2" stroke-dasharray="6 4"/>
    <path d="${maskPath(ink, design, P)}" fill="${INK}" fill-rule="evenodd"/></svg>`;
}

/** Panel 2: a close-up of the planting grid; each stripe is a planted row, gaps are cuts. */
function gridPanel(design: MazeDesign, w: number, h: number): string {
  const W = design.grid.width;
  // Window in grid cells around the left side of the pumpkin.
  const frame = getFrame(design);
  const c = frame.fromLonLat(frame.local.toLonLat([-48, 30]));
  const span = 46;
  const x0 = Math.round(c[0] - span / 2);
  const y0 = Math.round(c[1] - span / 2);
  const cell = Math.min(w, h) / span;
  const parts: string[] = [];
  for (let x = 0; x < span; x++) {
    let start = -1;
    let state = -1;
    const flush = (y: number): void => {
      if (start < 0) return;
      const top = (start * cell).toFixed(1);
      const len = ((y - start) * cell).toFixed(1);
      const cx = (x * cell + cell / 2).toFixed(1);
      if (state === CELL.CORN) {
        parts.push(
          `<rect x="${(x * cell + cell * 0.18).toFixed(1)}" y="${top}" width="${(cell * 0.64).toFixed(1)}" height="${len}" rx="${(cell * 0.3).toFixed(1)}" fill="${CORN}"/>`,
        );
      } else if (state === CELL.PATH) {
        // A mowed stretch of this row: the row's stubble line.
        const art = design.art[(y0 + start) * W + x0 + x];
        parts.push(
          `<line x1="${cx}" y1="${top}" x2="${cx}" y2="${(Number(top) + Number(len)).toFixed(1)}" stroke="${art ? '#d99a1e' : '#c4a76a'}" stroke-width="${(cell * 0.16).toFixed(1)}" stroke-dasharray="${(cell * 0.3).toFixed(1)} ${(cell * 0.5).toFixed(1)}"/>`,
        );
      }
    };
    for (let y = 0; y <= span; y++) {
      const v = y < span ? (design.cells[(y0 + y) * W + x0 + x] ?? 0) : -2;
      if (v !== state) {
        flush(y);
        start = y;
        state = v;
      }
    }
  }
  return `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#e9d6a6"/>${parts.join('')}</svg>`;
}

function barePanel(design: MazeDesign, solution: boolean, stations: boolean): string {
  return renderVisitorMap(design, {
    bare: true,
    width: 900,
    showSolution: solution,
    showStations: stations,
  }).replace(/<svg [^>]*>/, (m) => m.replace(/ width="\d+" height="\d+"/, ''));
}

async function shoot(
  browser: Browser,
  html: string,
  file: string,
  width: number,
  height: number,
  scale = 2,
): Promise<void> {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
  console.log(`wrote ${file}`);
}

const FONT = `font-family: Inter, 'Helvetica Neue', Arial, sans-serif;`;
const card = (n: number, title: string, text: string, svg: string): string => `
  <figure><div class="art">${svg}</div><figcaption><b><span>${n}</span>${title}</b>${text}</figcaption></figure>`;
const page = (body: string, columns: number): string => `<!doctype html><html><head><style>
  body{margin:0;background:${PAPER};${FONT}color:${INK}}
  .grid{display:grid;grid-template-columns:repeat(${columns},1fr);gap:22px;padding:26px}
  figure{margin:0;background:#fffdf7;border:1px solid #e6dcc3;border-radius:16px;overflow:hidden;box-shadow:0 6px 18px rgb(31 77 36/8%)}
  .art svg{display:block;width:100%;height:auto;aspect-ratio:1/1;}
  figcaption{padding:12px 16px 16px;font-size:15px;line-height:1.45;color:#5d5848}
  figcaption b{display:flex;align-items:center;gap:8px;color:#1f4d24;font-size:17px;margin-bottom:4px}
  figcaption span{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;background:${GOLD};font-size:13px}
</style></head><body><div class="grid">${body}</div></body></html>`;

async function appScreenshot(browser: Browser): Promise<void> {
  const server = spawn('npx', ['vite', 'preview', '--port', '4178', '--strictPort'], {
    cwd: join(root, 'packages', 'web'),
    stdio: 'ignore',
  });
  try {
    await new Promise((r) => setTimeout(r, 2500));
    const p = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    await p.route(/arcgisonline\.com/, (r) => r.abort());
    await p.goto('http://localhost:4178/');
    await p.click('#empty-sample');
    await p.waitForFunction(
      () => (window as unknown as { cornpath: { design: unknown } }).cornpath.design,
    );
    await p.click('#basemap button[data-value="plain"]');
    await p.waitForTimeout(2500);
    await p.screenshot({ path: out('app.png') });
    console.log(`wrote ${out('app.png')}`);
  } finally {
    server.kill();
  }
}

async function main(): Promise<void> {
  const design = designMaze(sampleInput());
  console.log(`sample: passed=${design.checks.passed} solution=${design.stats.solutionLength} m`);
  writeFileSync(out('visitor-map.svg'), renderVisitorMap(design));
  const browser = await chromium.launch({
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });
  try {
    await shoot(
      browser,
      `<html><body style="margin:0">${renderVisitorMap(design)}</body></html>`,
      out('visitor-map.png'),
      1100,
      850,
      1.6,
    );
    await shoot(
      browser,
      `<html><body style="margin:0">${renderVisitorMap(design, { showSolution: true })}</body></html>`,
      out('staff-map.png'),
      1100,
      850,
      1.2,
    );
    const s = design.stats;
    await shoot(
      browser,
      page(
        card(
          1,
          'Art on the field',
          'A logo, sketch, theme or text is placed and scaled on the traced field.',
          artPanel(design, 600, 600),
        ) +
          card(
            2,
            'Cut on the real rows',
            'Every cut follows a planted row (stripes), at mower-ready width.',
            gridPanel(design, 600, 600),
          ) +
          card(
            3,
            'Maze fills the rest',
            `A ${design.options.difficulty} maze joins every piece of art: ${s.deadEnds} dead ends, ${Math.round((s.trailLength / 1609.344) * 10) / 10} mi of trails.`,
            barePanel(design, false, false),
          ) +
          card(
            4,
            'Proven solvable',
            `A mower-wide route exists (${Math.round(s.solutionLength * 3.28084)} ft). ${design.stations.length} clue stations sit on it.`,
            barePanel(design, true, true),
          ),
        4,
      ),
      out('pipeline.png'),
      1800,
      600,
      1.4,
    );
    const levels = (['easy', 'medium', 'hard'] as Difficulty[]).map((level) => {
      const dsg = designMaze({ ...sampleInput(level, `level-${level}`), art: [] });
      return card(
        ['easy', 'medium', 'hard'].indexOf(level) + 1,
        level[0]!.toUpperCase() + level.slice(1),
        `${Math.round(dsg.stats.solutionLength * 3.28084).toLocaleString('en-US')} ft to the exit · ${dsg.stats.deadEnds} dead ends · ${dsg.stats.decisions} decisions`,
        barePanel(dsg, true, false),
      );
    });
    await shoot(browser, page(levels.join(''), 3), out('difficulty.png'), 1500, 600, 1.4);
    if (process.argv.includes('--app')) await appScreenshot(browser);
  } finally {
    await browser.close();
  }
}

await main();
