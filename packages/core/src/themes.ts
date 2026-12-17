import type { Point, Shape, VectorArt } from './bitmap.js';

/**
 * Built-in line-art themes. Lines become mowed paths, so every theme is drawn as strokes with
 * enough space between them for corn walls once widened to path width.
 */

const TAU = Math.PI * 2;
const STROKE = 3;

function ellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  from = 0,
  to = TAU,
  n = 64,
): Point[] {
  const pts: Point[] = [];
  const steps = Math.max(2, Math.ceil((n * Math.abs(to - from)) / TAU));
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps;
    pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return pts;
}

const line = (points: Point[], width = STROKE): Shape => ({ kind: 'line', points, width });

function pumpkin(): VectorArt {
  return {
    width: 100,
    height: 88,
    shapes: [
      line(ellipse(50, 52, 46, 33)),
      ...[13, 30].flatMap((rx) => {
        const rib = ellipse(50, 52, rx, 33, -Math.PI / 2, Math.PI / 2);
        return [line(rib), line(rib.map(([x, y]) => [100 - x, y] as Point))];
      }),
      line([
        [45, 20],
        [43, 8],
        [50, 4],
        [56, 9],
        [55, 20],
      ]),
      line([
        [57, 10],
        [66, 6],
        [74, 9],
        [76, 16],
        [70, 18],
      ]),
    ],
  };
}

function sunflower(): VectorArt {
  const shapes: Shape[] = [{ kind: 'circle', center: [50, 36], radius: 12, width: STROKE }];
  const petals = 12;
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * TAU;
    const spread = 0.2;
    const r0 = 16;
    const r1 = 32;
    shapes.push(
      line([
        [50 + r0 * Math.cos(a - spread), 36 + r0 * Math.sin(a - spread)],
        [50 + r1 * Math.cos(a), 36 + r1 * Math.sin(a)],
        [50 + r0 * Math.cos(a + spread), 36 + r0 * Math.sin(a + spread)],
      ]),
    );
  }
  shapes.push(
    line([
      [50, 70],
      [50, 108],
    ]),
  );
  shapes.push(
    line([
      [50, 92],
      [62, 82],
      [76, 80],
      [70, 92],
      [50, 96],
    ]),
  );
  return { width: 100, height: 110, shapes };
}

function star(): VectorArt {
  const pts: Point[] = [];
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 48 : 20;
    pts.push([50 + r * Math.cos(a), 52 + r * Math.sin(a)]);
  }
  return { width: 100, height: 96, shapes: [line(pts)] };
}

function barn(): VectorArt {
  return {
    width: 100,
    height: 92,
    shapes: [
      line([
        [6, 44],
        [20, 22],
        [50, 6],
        [80, 22],
        [94, 44],
      ]),
      line([
        [14, 34],
        [14, 90],
        [86, 90],
        [86, 34],
      ]),
      line([
        [34, 90],
        [34, 58],
        [66, 58],
        [66, 90],
      ]),
      line([
        [34, 58],
        [66, 90],
      ]),
      line([
        [66, 58],
        [34, 90],
      ]),
      line([
        [43, 24],
        [57, 24],
        [57, 38],
        [43, 38],
        [43, 24],
      ]),
    ],
  };
}

function heart(): VectorArt {
  const pts: Point[] = [];
  for (let i = 0; i <= 96; i++) {
    const t = (i / 96) * TAU;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([50 + x * 2.8, 40 - y * 2.8]);
  }
  return { width: 100, height: 90, shapes: [line(pts)] };
}

function tractor(): VectorArt {
  return {
    width: 124,
    height: 84,
    shapes: [
      { kind: 'circle', center: [34, 58], radius: 23, width: STROKE },
      { kind: 'circle', center: [34, 58], radius: 6, width: STROKE },
      { kind: 'circle', center: [100, 68], radius: 13, width: STROKE },
      line([
        [16, 36],
        [16, 6],
        [50, 6],
        [50, 36],
      ]),
      line([
        [22, 12],
        [44, 12],
        [44, 28],
        [22, 28],
        [22, 12],
      ]),
      line([
        [50, 36],
        [112, 36],
        [116, 52],
        [114, 55],
      ]),
      line([
        [58, 56],
        [86, 56],
      ]),
      line([
        [90, 36],
        [90, 16],
        [96, 12],
      ]),
    ],
  };
}

function corn(): VectorArt {
  const shapes: Shape[] = [line(ellipse(40, 44, 17, 38))];
  for (let y = 18; y <= 72; y += 9) {
    const half = 17 * Math.sqrt(Math.max(0, 1 - ((y - 44) / 38) ** 2)) - 2;
    shapes.push(
      line([
        [40 - half, y],
        [40 + half, y],
      ]),
    );
  }
  shapes.push(line(ellipse(40, 44, 6, 36, -Math.PI / 2, Math.PI / 2)));
  shapes.push(
    line([
      [40, 84],
      [22, 74],
      [10, 54],
      [8, 30],
      [16, 46],
    ]),
  );
  shapes.push(
    line([
      [40, 84],
      [58, 74],
      [70, 54],
      [72, 30],
      [64, 46],
    ]),
  );
  shapes.push(
    line([
      [40, 84],
      [40, 104],
    ]),
  );
  return { width: 80, height: 106, shapes };
}

export interface Theme {
  id: string;
  label: string;
  art: () => VectorArt;
}

export const THEMES: readonly Theme[] = [
  { id: 'pumpkin', label: 'Pumpkin', art: pumpkin },
  { id: 'sunflower', label: 'Sunflower', art: sunflower },
  { id: 'tractor', label: 'Tractor', art: tractor },
  { id: 'barn', label: 'Barn', art: barn },
  { id: 'corn', label: 'Ear of corn', art: corn },
  { id: 'star', label: 'Star', art: star },
  { id: 'heart', label: 'Heart', art: heart },
];

export function getTheme(id: string): Theme {
  const theme = THEMES.find((t) => t.id === id);
  if (!theme)
    throw new Error(`Unknown theme "${id}". Try one of: ${THEMES.map((t) => t.id).join(', ')}.`);
  return theme;
}
