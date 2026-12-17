import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LocalFrame, createRng, type LonLat } from '../src/index.js';

export const SAMPLE_FIELD: LonLat[] = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../examples/field-iowa.geojson', import.meta.url)),
    'utf8',
  ),
).features[0].geometry.coordinates[0];

/** A rectangle of `w` x `h` meters centred on `center`, rotated by `angle` degrees. */
export function rectangle(w: number, h: number, angle = 0, center: LonLat = [-93.7, 42]): LonLat[] {
  const f = new LocalFrame(center);
  const a = (angle * Math.PI) / 180;
  return [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ].map(([x, y]) =>
    f.toLonLat([
      (x as number) * Math.cos(a) - (y as number) * Math.sin(a),
      (x as number) * Math.sin(a) + (y as number) * Math.cos(a),
    ]),
  );
}

/** A random star-shaped (possibly concave) field of roughly `size` meters across. */
export function randomField(seed: string, size = 160): LonLat[] {
  const rng = createRng(seed);
  const f = new LocalFrame([-90 + rng.next() * 10, 35 + rng.next() * 10]);
  const n = 5 + rng.int(6);
  const pts: LonLat[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2 + rng.next() * 0.3;
    const r = (size / 2) * (0.65 + rng.next() * 0.35);
    pts.push(f.toLonLat([r * Math.cos(t), r * Math.sin(t)]));
  }
  return pts;
}
