/**
 * Printable visitor map: the maze as it looks from the air, north up, with entrance, exit,
 * clue stations, scale bar and north arrow. With `showSolution` it becomes the staff copy.
 */
import { getFrame, type MazeDesign } from '../design.js';
import { compassOf, type Vec2 } from '../geo.js';
import { CELL } from '../grid.js';
import { formatArea, formatLength, toFeet } from '../units.js';
import { traceRegions } from '../vectorize.js';
import { escapeXml } from './kml.js';

export type Paper = 'letter' | 'tabloid' | 'a4' | 'a3';

export interface VisitorMapOptions {
  title?: string;
  subtitle?: string;
  /** Units for the scale bar and stats. Default imperial. */
  units?: 'imperial' | 'metric';
  /** Draw the solution and an answer key (staff copy). Default false. */
  showSolution?: boolean;
  /** Draw clue stations. Default true. */
  showStations?: boolean;
  paper?: Paper;
  orientation?: 'auto' | 'landscape' | 'portrait';
  /** Only the map, cropped to the field (for thumbnails and overlays). */
  bare?: boolean;
  /** Footer line. */
  footer?: string;
  /** Pixel width for `bare` maps. Default 1200. */
  width?: number;
}

export const MAP_COLORS = {
  paper: '#fbf6ea',
  ink: '#2b2a24',
  corn: '#3f7d3a',
  cornStripe: '#356b31',
  cornEdge: '#23491f',
  path: '#ecd9ab',
  pathArt: '#f3c96b',
  hole: '#d9d2c1',
  title: '#1f4d24',
  accent: '#a0522d',
  entrance: '#2f8f46',
  exit: '#c0392b',
  station: '#f4b41a',
  stationEdge: '#7a4b00',
  solution: '#d62828',
} as const;

const PAPER_SIZE: Record<Paper, [number, number]> = {
  letter: [1100, 850],
  tabloid: [1700, 1100],
  a4: [1169, 827],
  a3: [1654, 1169],
};

const fmt = (v: number): string => (Math.round(v * 10) / 10).toString();

/** Nice round scale-bar length (meters) for roughly `target` meters. */
function niceLength(
  target: number,
  units: 'imperial' | 'metric',
): { meters: number; label: string } {
  const unit = units === 'imperial' ? 0.3048 : 1;
  const raw = target / unit;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= raw * 0.75) ?? 10;
  const value = step * pow;
  return {
    meters: value * unit,
    label:
      units === 'imperial'
        ? `${value.toLocaleString('en-US')} ft`
        : `${value.toLocaleString('en-US')} m`,
  };
}

interface MapGeometry {
  pathsD: string;
  artD: string;
  fieldD: string;
  holesD: string;
  project: (e: Vec2) => Vec2;
  scale: number;
}

function mapGeometry(
  design: MazeDesign,
  box: { x: number; y: number; w: number; h: number },
): MapGeometry {
  const frame = getFrame(design);
  const { width: W, height: H } = design.grid;
  const outer = frame.fieldEnu[0] as Vec2[];
  const pts: Vec2[] = [...outer];
  for (const gate of [design.entrance, design.exit])
    if (gate) pts.push(frame.local.toLocal(gate.position));
  const minE = Math.min(...pts.map((p) => p[0]));
  const maxE = Math.max(...pts.map((p) => p[0]));
  const minN = Math.min(...pts.map((p) => p[1]));
  const maxN = Math.max(...pts.map((p) => p[1]));
  // Leave room around the field for the ENTER / EXIT labels.
  const inset = Math.min(46, box.w * 0.08, box.h * 0.08);
  box = { x: box.x + inset, y: box.y + inset, w: box.w - 2 * inset, h: box.h - 2 * inset };
  const scale = Math.min(box.w / Math.max(1, maxE - minE), box.h / Math.max(1, maxN - minN));
  const ox = box.x + (box.w - (maxE - minE) * scale) / 2;
  const oy = box.y + (box.h - (maxN - minN) * scale) / 2;
  const project = (e: Vec2): Vec2 => [ox + (e[0] - minE) * scale, oy + (maxN - e[1]) * scale];
  const ringD = (ring: Vec2[]): string =>
    ring
      .map((p, i) => {
        const [x, y] = project(p);
        return `${i ? 'L' : 'M'}${fmt(x)} ${fmt(y)}`;
      })
      .join('') + 'Z';
  const gridRingD = (ring: Vec2[]): string => ringD(ring.map(([x, y]) => frame.toEnu(x, y)));
  const mowed = new Uint8Array(W * H);
  const art = new Uint8Array(W * H);
  for (let i = 0; i < mowed.length; i++) {
    const c = design.cells[i];
    mowed[i] = c === CELL.PATH || c === CELL.APRON ? 1 : 0;
    art[i] = design.art[i] && c === CELL.PATH ? 1 : 0;
  }
  const pathsD = traceRegions(mowed, W, H)
    .map((poly) => poly.map(gridRingD).join(''))
    .join('');
  const artD = traceRegions(art, W, H)
    .map((poly) => poly.map(gridRingD).join(''))
    .join('');
  return {
    pathsD,
    artD,
    fieldD: ringD(outer),
    holesD: frame.fieldEnu.slice(1).map(ringD).join(''),
    project,
    scale,
  };
}

function arrowHead(x: number, y: number, bearing: number, size: number, fill: string): string {
  const a = (bearing * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const tip: Vec2 = [x + dx * size, y + dy * size];
  const left: Vec2 = [x - dx * size * 0.6 - dy * size * 0.7, y - dy * size * 0.6 + dx * size * 0.7];
  const right: Vec2 = [
    x - dx * size * 0.6 + dy * size * 0.7,
    y - dy * size * 0.6 - dx * size * 0.7,
  ];
  return `<path d="M${fmt(tip[0])} ${fmt(tip[1])}L${fmt(left[0])} ${fmt(left[1])}L${fmt(right[0])} ${fmt(right[1])}Z" fill="${fill}"/>`;
}

function mapBody(
  design: MazeDesign,
  g: MapGeometry,
  options: VisitorMapOptions,
  id: string,
): string {
  const C = MAP_COLORS;
  const frame = getFrame(design);
  const stripe = Math.max(3, design.grid.sx * g.scale * 2);
  const out: string[] = [];
  out.push(
    `<defs><pattern id="${id}-rows" patternUnits="userSpaceOnUse" width="${fmt(stripe)}" height="${fmt(stripe)}" patternTransform="rotate(${fmt(design.grid.heading - 90)})">` +
      `<rect width="${fmt(stripe)}" height="${fmt(stripe)}" fill="${C.corn}"/><rect width="${fmt(stripe)}" height="${fmt(stripe * 0.42)}" fill="${C.cornStripe}"/></pattern>` +
      `<filter id="${id}-shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.5" stdDeviation="1.5" flood-opacity="0.35"/></filter></defs>`,
  );
  out.push(
    `<path d="${g.fieldD}" fill="url(#${id}-rows)" stroke="${C.cornEdge}" stroke-width="2.5" stroke-linejoin="round"/>`,
  );
  if (g.holesD)
    out.push(
      `<path d="${g.holesD}" fill="${C.hole}" stroke="${C.cornEdge}" stroke-width="1.5" stroke-dasharray="4 3"/>`,
    );
  out.push(`<path d="${g.pathsD}" fill="${C.path}" fill-rule="evenodd"/>`);
  if (g.artD)
    out.push(`<path d="${g.artD}" fill="${C.pathArt}" fill-rule="evenodd" opacity="0.55"/>`);
  if (options.showSolution && design.solution) {
    const d = design.solution.grid
      .map(([x, y], i) => {
        const [px, py] = g.project(frame.toEnu(x, y));
        return `${i ? 'L' : 'M'}${fmt(px)} ${fmt(py)}`;
      })
      .join('');
    out.push(
      `<path d="${d}" fill="none" stroke="${C.solution}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="7 5"/>`,
    );
  }
  const r = 14;
  for (const [label, gate, color, inward] of [
    ['ENTER', design.entrance, C.entrance, true],
    ['EXIT', design.exit, C.exit, false],
  ] as const) {
    if (!gate) continue;
    const [x, y] = g.project(frame.local.toLocal(gate.position));
    const a = (gate.heading * Math.PI) / 180;
    const lx = x + Math.sin(a) * (r + 22);
    const ly = y - Math.cos(a) * (r + 22) + 5;
    out.push(
      `<g filter="url(#${id}-shadow)"><circle cx="${fmt(x)}" cy="${fmt(y)}" r="${r}" fill="${color}" stroke="#fff" stroke-width="2.5"/>`,
    );
    out.push(arrowHead(x, y, inward ? gate.heading + 180 : gate.heading, 8, '#fff') + '</g>');
    out.push(
      `<text x="${fmt(lx)}" y="${fmt(ly)}" text-anchor="middle" font-family="Inter, 'Helvetica Neue', Arial, sans-serif" font-size="15" font-weight="800" fill="${color}" stroke="${C.paper}" stroke-width="4" paint-order="stroke" letter-spacing="1">${label}</text>`,
    );
  }
  if (options.showStations ?? true) {
    for (const s of design.stations) {
      const [x, y] = g.project(frame.toEnu(s.grid[0], s.grid[1]));
      out.push(
        `<g filter="url(#${id}-shadow)"><circle cx="${fmt(x)}" cy="${fmt(y)}" r="11" fill="${C.station}" stroke="${C.stationEdge}" stroke-width="2"/>` +
          `<text x="${fmt(x)}" y="${fmt(y + 4.5)}" text-anchor="middle" font-family="Inter, 'Helvetica Neue', Arial, sans-serif" font-size="13" font-weight="800" fill="${C.ink}">${s.number}</text></g>`,
      );
    }
  }
  return out.join('\n');
}

/** Render the visitor map (or, with `showSolution`, the staff copy) as an SVG document. */
export function renderVisitorMap(design: MazeDesign, options: VisitorMapOptions = {}): string {
  const C = MAP_COLORS;
  const units = options.units ?? 'imperial';
  const id = 'cp';
  const sans = `font-family="Inter, 'Helvetica Neue', Arial, sans-serif"`;
  const serif = `font-family="Georgia, 'Times New Roman', serif"`;

  if (options.bare) {
    const frame = getFrame(design);
    const outer = frame.fieldEnu[0] as Vec2[];
    const spanE = Math.max(...outer.map((p) => p[0])) - Math.min(...outer.map((p) => p[0]));
    const spanN = Math.max(...outer.map((p) => p[1])) - Math.min(...outer.map((p) => p[1]));
    const width = options.width ?? 1200;
    const pad = 40;
    const height = Math.round(((width - 2 * pad) * spanN) / Math.max(1, spanE) + 2 * pad);
    const g = mapGeometry(design, { x: pad, y: pad, w: width - 2 * pad, h: height - 2 * pad });
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">` +
      `<rect width="100%" height="100%" fill="${C.paper}"/>${mapBody(design, g, options, id)}</svg>`
    );
  }

  const frame = getFrame(design);
  const outer = frame.fieldEnu[0] as Vec2[];
  const spanE = Math.max(...outer.map((p) => p[0])) - Math.min(...outer.map((p) => p[0]));
  const spanN = Math.max(...outer.map((p) => p[1])) - Math.min(...outer.map((p) => p[1]));
  let [W, H] = PAPER_SIZE[options.paper ?? 'letter'];
  const orientation = options.orientation ?? 'auto';
  const portrait = orientation === 'portrait' || (orientation === 'auto' && spanN > spanE * 1.15);
  if (portrait) [W, H] = [H, W];

  const m = 40;
  const header = 118;
  const footer = 34;
  const side = portrait ? 0 : 280;
  const bottom = portrait ? 210 : 0;
  const mapBox = { x: m, y: header, w: W - 2 * m - side, h: H - header - footer - bottom - m / 2 };
  const g = mapGeometry(design, mapBox);

  const title = escapeXml(options.title ?? design.input.title ?? 'Corn Maze');
  const subtitle = escapeXml(
    options.subtitle ?? design.input.subtitle ?? 'Find your way through the corn!',
  );
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `<rect width="${W}" height="${H}" fill="${C.paper}"/>`,
    `<rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="18" fill="none" stroke="${C.title}" stroke-width="3"/>`,
    `<rect x="22" y="22" width="${W - 44}" height="${H - 44}" rx="13" fill="none" stroke="${C.accent}" stroke-width="1" stroke-dasharray="2 4"/>`,
    `<text x="${W / 2}" y="80" text-anchor="middle" ${serif} font-size="46" font-weight="700" fill="${C.title}">${title}</text>`,
    `<text x="${W / 2}" y="106" text-anchor="middle" ${sans} font-size="17" fill="${C.accent}" letter-spacing="0.5">${subtitle}</text>`,
  );
  out.push(mapBody(design, g, options, id));

  // Legend panel.
  const panel = portrait
    ? { x: m, y: H - footer - bottom - 4, w: W - 2 * m, h: bottom - 8 }
    : { x: W - m - side + 24, y: header, w: side - 24, h: H - header - footer - m / 2 };
  out.push(
    `<rect x="${panel.x}" y="${panel.y}" width="${panel.w}" height="${panel.h}" rx="12" fill="#fffdf7" stroke="#e3d6b5"/>`,
  );
  const items: string[] = [];
  let lx = panel.x + 20;
  let ly = panel.y + 34;
  const colW = portrait ? panel.w / 3 : panel.w;
  const nextColumn = (): void => {
    if (portrait) {
      lx += colW;
      ly = panel.y + 34;
    }
  };
  const line = (text: string, size = 14, weight = 400, color: string = C.ink): void => {
    items.push(
      `<text x="${fmt(lx)}" y="${fmt(ly)}" ${sans} font-size="${size}" font-weight="${weight}" fill="${color}">${text}</text>`,
    );
    ly += size + 10;
  };
  line('MAP KEY', 13, 800, C.accent);
  const swatch = (
    fill: string,
    text: string,
    shape: 'rect' | 'circle' = 'rect',
    label = '',
  ): void => {
    if (shape === 'rect')
      items.push(
        `<rect x="${fmt(lx)}" y="${fmt(ly - 13)}" width="22" height="16" rx="3" fill="${fill}" stroke="#00000022"/>`,
      );
    else {
      items.push(
        `<circle cx="${fmt(lx + 11)}" cy="${fmt(ly - 5)}" r="10" fill="${fill}" stroke="#fff" stroke-width="2"/>`,
      );
      if (label)
        items.push(
          `<text x="${fmt(lx + 11)}" y="${fmt(ly - 1)}" text-anchor="middle" ${sans} font-size="11" font-weight="800" fill="${C.ink}">${label}</text>`,
        );
    }
    items.push(
      `<text x="${fmt(lx + 32)}" y="${fmt(ly)}" ${sans} font-size="14" fill="${C.ink}">${text}</text>`,
    );
    ly += 26;
  };
  swatch(C.path, 'Path');
  swatch(C.corn, 'Corn — stay on the paths');
  swatch(C.entrance, 'Entrance', 'circle');
  swatch(C.exit, 'Exit', 'circle');
  if ((options.showStations ?? true) && design.stations.length)
    swatch(C.station, `Clue station (${design.stations.length})`, 'circle', '1');
  if (options.showSolution && design.solution) {
    items.push(
      `<path d="M${fmt(lx)} ${fmt(ly - 5)}h22" stroke="${C.solution}" stroke-width="3" stroke-dasharray="6 4"/>`,
    );
    items.push(
      `<text x="${fmt(lx + 32)}" y="${fmt(ly)}" ${sans} font-size="14" fill="${C.ink}">Solution (staff only)</text>`,
    );
    ly += 26;
  }
  nextColumn();
  ly += portrait ? 0 : 8;
  line('THE MAZE', 13, 800, C.accent);
  const s = design.stats;
  line(`${formatArea(s.fieldArea, units)} of corn`);
  line(`${formatLength(s.trailLength, units)} of trails`);
  line(`${formatLength(s.solutionLength, units)} to the exit`);
  if (options.showSolution && design.stations.length) {
    nextColumn();
    ly += portrait ? 0 : 8;
    line('ANSWER KEY', 13, 800, C.accent);
    design.stations.forEach((st, i) => {
      const x = lx + (i % 3) * 72;
      const y = ly + Math.floor(i / 3) * 22;
      items.push(
        `<text x="${fmt(x)}" y="${fmt(y)}" ${sans} font-size="13" fill="${C.ink}"><tspan font-weight="800">${st.number}</tspan> → ${st.direction}</text>`,
      );
    });
    ly += Math.ceil(design.stations.length / 3) * 22;
  } else if (!portrait) {
    ly += 8;
    line('HOW TO PLAY', 13, 800, C.accent);
    line(`Find all ${design.stations.length || 'the'} clue stations.`, 13);
    line('Answer right to learn', 13);
    line('which way to turn!', 13);
  }

  // North arrow and scale bar at the bottom of the panel (or bottom-right in portrait).
  const baseY = panel.y + panel.h - 30;
  const nx = portrait ? panel.x + panel.w - 60 : panel.x + panel.w - 44;
  const ny = baseY - 26;
  items.push(
    `<g transform="translate(${fmt(nx)} ${fmt(ny)})"><path d="M0 -26 L11 10 L0 3 L-11 10 Z" fill="${C.title}"/><path d="M0 -26 L0 3 L-11 10 Z" fill="${C.cornStripe}"/>` +
      `<text x="0" y="28" text-anchor="middle" ${serif} font-size="16" font-weight="700" fill="${C.title}">N</text></g>`,
  );
  const target = 140 / g.scale;
  const bar = niceLength(target, units);
  const barPx = bar.meters * g.scale;
  const bx = portrait ? panel.x + panel.w - 120 - barPx : panel.x + 20;
  const by = baseY;
  items.push(
    `<rect x="${fmt(bx)}" y="${fmt(by)}" width="${fmt(barPx / 2)}" height="7" fill="${C.ink}"/>` +
      `<rect x="${fmt(bx + barPx / 2)}" y="${fmt(by)}" width="${fmt(barPx / 2)}" height="7" fill="#fff" stroke="${C.ink}" stroke-width="1"/>` +
      `<text x="${fmt(bx)}" y="${fmt(by - 6)}" ${sans} font-size="12" fill="${C.ink}">0</text>` +
      `<text x="${fmt(bx + barPx)}" y="${fmt(by - 6)}" text-anchor="end" ${sans} font-size="12" fill="${C.ink}">${bar.label}</text>`,
  );
  out.push(...items);

  const footerText = escapeXml(
    options.footer ??
      `Made with Cornpath · ${compassOf(design.grid.heading)}–${compassOf(design.grid.heading + 180)} rows ${units === 'imperial' ? `${Math.round(toFeet(design.grid.sx) * 12)} in` : `${Math.round(design.grid.sx * 100)} cm`} apart · design ${String(design.options.seed)}`,
  );
  out.push(
    `<text x="${W / 2}" y="${H - 28}" text-anchor="middle" ${sans} font-size="12" fill="#7a735f">${footerText}</text>`,
  );
  out.push('</svg>');
  return out.join('\n');
}
