import type { Point, Shape, VectorArt } from './bitmap.js';

/**
 * A single-stroke block font. Each glyph is a set of polylines on a 4 x 6 grid (y down), so
 * letters become clean, walkable paths once they are widened to the mower's path width.
 */
const O: Point[] = [
  [1, 0],
  [3, 0],
  [4, 1],
  [4, 5],
  [3, 6],
  [1, 6],
  [0, 5],
  [0, 1],
  [1, 0],
];
const P: Point[] = [
  [0, 6],
  [0, 0],
  [3, 0],
  [4, 1],
  [4, 2],
  [3, 3],
  [0, 3],
];
const DOT: Point[] = [
  [2, 5.7],
  [2, 6],
];

export const GLYPHS: Record<string, Point[][]> = {
  A: [
    [
      [0, 6],
      [0, 2],
      [2, 0],
      [4, 2],
      [4, 6],
    ],
    [
      [0, 3.6],
      [4, 3.6],
    ],
  ],
  B: [
    [
      [0, 3],
      [3, 3],
      [4, 2],
      [4, 1],
      [3, 0],
      [0, 0],
      [0, 6],
      [3, 6],
      [4, 5],
      [4, 4],
      [3, 3],
    ],
  ],
  C: [
    [
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
    ],
  ],
  D: [
    [
      [0, 0],
      [0, 6],
      [2.5, 6],
      [4, 4.5],
      [4, 1.5],
      [2.5, 0],
      [0, 0],
    ],
  ],
  E: [
    [
      [4, 0],
      [0, 0],
      [0, 6],
      [4, 6],
    ],
    [
      [0, 3],
      [3, 3],
    ],
  ],
  F: [
    [
      [4, 0],
      [0, 0],
      [0, 6],
    ],
    [
      [0, 3],
      [3, 3],
    ],
  ],
  G: [
    [
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 3.5],
      [2.4, 3.5],
    ],
  ],
  H: [
    [
      [0, 0],
      [0, 6],
    ],
    [
      [4, 0],
      [4, 6],
    ],
    [
      [0, 3],
      [4, 3],
    ],
  ],
  I: [
    [
      [0.6, 0],
      [3.4, 0],
    ],
    [
      [2, 0],
      [2, 6],
    ],
    [
      [0.6, 6],
      [3.4, 6],
    ],
  ],
  J: [
    [
      [1.5, 0],
      [4, 0],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
    ],
  ],
  K: [
    [
      [0, 0],
      [0, 6],
    ],
    [
      [4, 0],
      [0, 4],
    ],
    [
      [1.6, 2.4],
      [4, 6],
    ],
  ],
  L: [
    [
      [0, 0],
      [0, 6],
      [4, 6],
    ],
  ],
  M: [
    [
      [0, 6],
      [0, 0],
      [2, 3],
      [4, 0],
      [4, 6],
    ],
  ],
  N: [
    [
      [0, 6],
      [0, 0],
      [4, 6],
      [4, 0],
    ],
  ],
  O: [O],
  P: [P],
  Q: [
    O,
    [
      [2.4, 4.4],
      [4, 6],
    ],
  ],
  R: [
    P,
    [
      [2, 3],
      [4, 6],
    ],
  ],
  S: [
    [
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
      [0, 2],
      [1, 3],
      [3, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
    ],
  ],
  T: [
    [
      [0, 0],
      [4, 0],
    ],
    [
      [2, 0],
      [2, 6],
    ],
  ],
  U: [
    [
      [0, 0],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 0],
    ],
  ],
  V: [
    [
      [0, 0],
      [2, 6],
      [4, 0],
    ],
  ],
  W: [
    [
      [0, 0],
      [1, 6],
      [2, 2.5],
      [3, 6],
      [4, 0],
    ],
  ],
  X: [
    [
      [0, 0],
      [4, 6],
    ],
    [
      [4, 0],
      [0, 6],
    ],
  ],
  Y: [
    [
      [0, 0],
      [2, 3],
      [4, 0],
    ],
    [
      [2, 3],
      [2, 6],
    ],
  ],
  Z: [
    [
      [0, 0],
      [4, 0],
      [0, 6],
      [4, 6],
    ],
  ],
  '0': [O],
  '1': [
    [
      [0.8, 1.2],
      [2, 0],
      [2, 6],
    ],
    [
      [0.6, 6],
      [3.4, 6],
    ],
  ],
  '2': [
    [
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2.2],
      [0, 6],
      [4, 6],
    ],
  ],
  '3': [
    [
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
      [1.5, 3],
    ],
    [
      [3, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
    ],
  ],
  '4': [
    [
      [3, 6],
      [3, 0],
      [0, 4],
      [4, 4],
    ],
  ],
  '5': [
    [
      [4, 0],
      [0, 0],
      [0, 3],
      [3, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
    ],
  ],
  '6': [
    [
      [3.5, 0],
      [1, 0],
      [0, 1],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 4],
      [3, 3],
      [0, 3],
    ],
  ],
  '7': [
    [
      [0, 0],
      [4, 0],
      [1.4, 6],
    ],
  ],
  '8': [
    [
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
      [1, 3],
      [0, 2],
      [0, 1],
      [1, 0],
    ],
    [
      [1, 3],
      [0, 4],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 4],
      [3, 3],
    ],
  ],
  '9': [
    [
      [4, 3],
      [1, 3],
      [0, 2],
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 5],
      [3, 6],
      [0.5, 6],
    ],
  ],
  '-': [
    [
      [0.8, 3],
      [3.2, 3],
    ],
  ],
  '.': [DOT],
  ',': [
    [
      [2, 5.2],
      [1.4, 6.6],
    ],
  ],
  '!': [
    [
      [2, 0],
      [2, 4],
    ],
    DOT,
  ],
  '?': [
    [
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [2, 3.4],
      [2, 4.2],
    ],
    DOT,
  ],
  "'": [
    [
      [2, 0],
      [2, 1.6],
    ],
  ],
  '/': [
    [
      [0, 6],
      [4, 0],
    ],
  ],
  ':': [
    [
      [2, 1.7],
      [2, 2],
    ],
    DOT,
  ],
  '&': [
    [
      [4, 6],
      [1, 2],
      [1, 1],
      [2, 0],
      [3, 1],
      [3, 2],
      [0, 4.5],
      [0, 5],
      [1, 6],
      [2.5, 6],
      [4, 4],
    ],
  ],
  '+': [
    [
      [2, 1.5],
      [2, 4.5],
    ],
    [
      [0.5, 3],
      [3.5, 3],
    ],
  ],
  '#': [
    [
      [1.4, 0.5],
      [1, 5.5],
    ],
    [
      [3, 0.5],
      [2.6, 5.5],
    ],
    [
      [0, 2],
      [4, 2],
    ],
    [
      [0, 4],
      [4, 4],
    ],
  ],
};

export interface TextArtOptions {
  /** Stroke width in glyph units (a glyph is 4 wide, 6 tall). Default 0.8. */
  stroke?: number;
  /** Gap between letters in glyph units. Default 2. */
  letterSpacing?: number;
  /** Gap between lines in glyph units. Default 3. */
  lineSpacing?: number;
}

/** True when every character can be drawn by the stroke font. */
export function isTextSupported(text: string): boolean {
  return [...text.toUpperCase()].every((ch) => ch === ' ' || ch === '\n' || ch in GLYPHS);
}

/** Lay out (multi-line, centred) text as stroke-font vector art. Unknown characters are skipped. */
export function textArt(text: string, options: TextArtOptions = {}): VectorArt {
  const stroke = options.stroke ?? 0.8;
  const spacing = options.letterSpacing ?? 2;
  const lineGap = options.lineSpacing ?? 3;
  const lines = text
    .toUpperCase()
    .split('\n')
    .map((l) => l.trim())
    .filter((l, i, all) => l.length > 0 || all.length === 1);
  const advance = 4 + spacing;
  const lineWidth = (line: string): number => Math.max(0, [...line].length * advance - spacing);
  const maxWidth = Math.max(1, ...lines.map(lineWidth));
  const pad = stroke;
  const shapes: Shape[] = [];
  lines.forEach((line, row) => {
    const x0 = pad + (maxWidth - lineWidth(line)) / 2;
    const y0 = pad + row * (6 + lineGap);
    [...line].forEach((ch, i) => {
      const glyph = GLYPHS[ch];
      if (!glyph) return;
      for (const poly of glyph) {
        shapes.push({
          kind: 'line',
          width: stroke,
          points: poly.map(([x, y]) => [x0 + i * advance + x, y0 + y] as Point),
        });
      }
    });
  });
  return {
    width: maxWidth + 2 * pad,
    height: lines.length * 6 + (lines.length - 1) * lineGap + 2 * pad,
    shapes,
  };
}
