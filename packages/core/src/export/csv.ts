import type { MazeDesign } from '../design.js';
import { toFeet } from '../units.js';
import { rowCutSheet } from './geometry.js';

const csvCell = (v: string | number): string => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * The cut sheet: one line per mowing pass along a planted row, with GPS end points and
 * distances from the field edge, for marking cuts by hand with a measuring wheel.
 */
export function toCutSheetCSV(design: MazeDesign): string {
  const sheet = rowCutSheet(design);
  const edge = sheet.edge;
  const head = [
    'row',
    'cut',
    `from_${edge}_edge_m`,
    `to_${edge}_edge_m`,
    'length_m',
    `from_${edge}_edge_ft`,
    `to_${edge}_edge_ft`,
    'length_ft',
    'start_lon',
    'start_lat',
    'end_lon',
    'end_lat',
  ];
  const lines = [head.join(',')];
  for (const c of sheet.cuts) {
    lines.push(
      [
        c.row,
        c.cut,
        c.from.toFixed(2),
        c.to.toFixed(2),
        c.length.toFixed(2),
        toFeet(c.from).toFixed(1),
        toFeet(c.to).toFixed(1),
        toFeet(c.length).toFixed(1),
        c.start[0],
        c.start[1],
        c.end[0],
        c.end[1],
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n') + '\n';
}
