import type { Bitmap } from './bitmap.js';
import type { LonLat, Vec2 } from './geo.js';
import type { GridFrame } from './grid.js';
import { and, andNot, dilateRect, erodeBy, openRect, or } from './morph.js';

/** A picture placed on the field. */
export interface ArtLayer {
  /** Ink mask of the picture (see `bitmapFromRGBA`, `themeBitmap`, `textBitmap`). */
  bitmap: Bitmap;
  /** Where the centre of the picture goes. Default: centre of the field. */
  center?: LonLat;
  /** Width of the picture on the ground in meters. */
  width: number;
  /** Clockwise rotation in degrees (0 = picture's top faces north). */
  rotation?: number;
  /**
   * `fill`: inked areas are mowed (best for line drawings, text and sketches).
   * `outline`: the edge of each inked shape is mowed (best for solid logos and silhouettes).
   */
  mode?: 'fill' | 'outline';
  /** Outline mode: keep the inside of shapes as standing corn instead of filling it with maze. Default true. */
  solid?: boolean;
  /** Fraction of a grid cell that must be inked to count (0-1). Default 0.2. */
  coverage?: number;
}

/** Placement of a layer's corners in lon/lat, e.g. for a map overlay: [top-left, top-right, bottom-right, bottom-left]. */
export function artCorners(layer: ArtLayer, frame: GridFrame, fieldCenter: Vec2): LonLat[] {
  const { c, ax, ay, scale } = placement(layer, frame, fieldCenter);
  const hw = (layer.bitmap.width * scale) / 2;
  const hh = (layer.bitmap.height * scale) / 2;
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([x, y]) =>
    frame.local.toLonLat([
      c[0] + (x as number) * ax[0] + (y as number) * ay[0],
      c[1] + (x as number) * ax[1] + (y as number) * ay[1],
    ]),
  );
}

function placement(layer: ArtLayer, frame: GridFrame, fieldCenter: Vec2) {
  const c = layer.center ? frame.local.toLocal(layer.center) : fieldCenter;
  const theta = ((layer.rotation ?? 0) * Math.PI) / 180;
  // Picture x axis = east rotated clockwise by theta; picture y axis (down) = south rotated likewise.
  const ax: Vec2 = [Math.cos(theta), -Math.sin(theta)];
  const ay: Vec2 = [-Math.sin(theta), -Math.cos(theta)];
  const scale = layer.width / Math.max(1, layer.bitmap.width);
  return { c, ax, ay, scale };
}

/** Sample a layer's ink onto the planting grid (area sampling, so thin lines are not lost). */
export function inkOnGrid(layer: ArtLayer, frame: GridFrame, fieldCenter: Vec2): Uint8Array {
  const { width: W, height: H } = frame;
  const out = new Uint8Array(W * H);
  const bmp = layer.bitmap;
  if (!(layer.width > 0) || bmp.width < 1 || bmp.height < 1) return out;
  const { c, ax, ay, scale } = placement(layer, frame, fieldCenter);
  const e0 = frame.toEnu(0, 0);
  const ex = frame.toEnu(1, 0);
  const ey = frame.toEnu(0, 1);
  const dx: Vec2 = [ex[0] - e0[0], ex[1] - e0[1]];
  const dy: Vec2 = [ey[0] - e0[0], ey[1] - e0[1]];
  // Affine map grid -> picture pixels.
  const ox = e0[0] - c[0];
  const oy = e0[1] - c[1];
  const u0 = (ox * ax[0] + oy * ax[1]) / scale + bmp.width / 2;
  const v0 = (ox * ay[0] + oy * ay[1]) / scale + bmp.height / 2;
  const ux = (dx[0] * ax[0] + dx[1] * ax[1]) / scale;
  const uy = (dy[0] * ax[0] + dy[1] * ax[1]) / scale;
  const vx = (dx[0] * ay[0] + dx[1] * ay[1]) / scale;
  const vy = (dy[0] * ay[0] + dy[1] * ay[1]) / scale;

  // Grid bounding box of the picture.
  const hw = (bmp.width * scale) / 2;
  const hh = (bmp.height * scale) / 2;
  let gx0 = Infinity;
  let gx1 = -Infinity;
  let gy0 = Infinity;
  let gy1 = -Infinity;
  for (const [x, y] of [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ] as Vec2[]) {
    const g = frame.toGrid([c[0] + x * ax[0] + y * ay[0], c[1] + x * ax[1] + y * ay[1]]);
    gx0 = Math.min(gx0, g[0]);
    gx1 = Math.max(gx1, g[0]);
    gy0 = Math.min(gy0, g[1]);
    gy1 = Math.max(gy1, g[1]);
  }
  const x0 = Math.max(0, Math.floor(gx0) - 1);
  const x1 = Math.min(W - 1, Math.ceil(gx1) + 1);
  const y0 = Math.max(0, Math.floor(gy0) - 1);
  const y1 = Math.min(H - 1, Math.ceil(gy1) + 1);

  // Sub-samples per cell, enough for about 2 samples per picture pixel.
  const cellPx = Math.max(Math.hypot(ux, vx), Math.hypot(uy, vy));
  const n = Math.min(6, Math.max(3, Math.ceil(cellPx * 2)));
  const need = Math.max(1, Math.round((layer.coverage ?? 0.2) * n * n));
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      let hits = 0;
      for (let sy = 0; sy < n && hits < need; sy++) {
        const fy = gy + (sy + 0.5) / n;
        for (let sx = 0; sx < n; sx++) {
          const fx = gx + (sx + 0.5) / n;
          const u = Math.floor(u0 + fx * ux + fy * uy);
          const v = Math.floor(v0 + fx * vx + fy * vy);
          if (u >= 0 && v >= 0 && u < bmp.width && v < bmp.height && bmp.data[v * bmp.width + u]) {
            if (++hits >= need) break;
          }
        }
      }
      if (hits >= need) out[gy * W + gx] = 1;
    }
  }
  return out;
}

export interface ArtMasks {
  /** Cells that must be mowed for the art (already at least path-wide everywhere). */
  path: Uint8Array;
  /** Cells that must stay standing corn (solid outline interiors). */
  reserved: Uint8Array;
  /** Raw sampled ink of all layers. */
  ink: Uint8Array;
}

/** Turn art layers into mowed-path and keep-standing masks on the grid. */
export function buildArtMasks(
  layers: readonly ArtLayer[],
  frame: GridFrame,
  fieldCenter: Vec2,
  inner: Uint8Array,
  px: number,
  py: number,
): ArtMasks {
  const { width: W, height: H } = frame;
  let path: Uint8Array = new Uint8Array(W * H);
  let reserved: Uint8Array = new Uint8Array(W * H);
  let ink: Uint8Array = new Uint8Array(W * H);
  const bx0 = -Math.floor((px - 1) / 2);
  const bx1 = Math.ceil((px - 1) / 2);
  const by0 = -Math.floor((py - 1) / 2);
  const by1 = Math.ceil((py - 1) / 2);
  for (const layer of layers) {
    const layerInk = inkOnGrid(layer, frame, fieldCenter);
    ink = or(ink, layerInk);
    if ((layer.mode ?? 'fill') === 'outline') {
      const edge = andNot(layerInk, erodeBy(layerInk, W, H, 1, 1));
      const band = dilateRect(edge, W, H, bx0, bx1, by0, by1);
      path = or(path, band);
      if (layer.solid ?? true) reserved = or(reserved, andNot(layerInk, band));
    } else {
      path = or(path, dilateRect(layerInk, W, H, bx0, bx1, by0, by1));
    }
  }
  path = openRect(and(path, inner), W, H, px, py);
  reserved = andNot(and(reserved, inner), path);
  return { path, reserved, ink };
}
