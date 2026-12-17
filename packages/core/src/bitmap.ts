/**
 * Bitmaps (ink masks) and a tiny vector rasteriser used for themes and text.
 */

/** A binary image: `data[y * width + x]` is 1 for ink, 0 for background. */
export interface Bitmap {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface TraceOptions {
  /** Luminance threshold 0-255; darker pixels are ink. Default: automatic (Otsu). */
  threshold?: number;
  /** Treat light pixels as ink instead (for light art on a dark background). */
  invert?: boolean;
}

/** Luminance (0-255) of RGBA pixels composited over white. */
export function grayscaleFromRGBA(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = rgba[i * 4] as number;
    const g = rgba[i * 4 + 1] as number;
    const b = rgba[i * 4 + 2] as number;
    const a = (rgba[i * 4 + 3] as number) / 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    out[i] = Math.round(a * lum + (1 - a) * 255);
  }
  return out;
}

/** Otsu's method: the threshold that best separates ink from background. */
export function otsuThreshold(gray: ArrayLike<number>): number {
  const hist = new Float64Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i] as number]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * (hist[t] as number);
  let sumB = 0;
  let wB = 0;
  let best = -1;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t] as number;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * (hist[t] as number);
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = t + 1;
    }
  }
  return threshold;
}

/** Threshold a grayscale image into an ink bitmap. */
export function bitmapFromGray(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  options: TraceOptions = {},
): Bitmap {
  const threshold = options.threshold ?? otsuThreshold(gray);
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) {
    const dark = (gray[i] as number) < threshold;
    data[i] = (options.invert ? !dark : dark) ? 1 : 0;
  }
  return { width, height, data };
}

/** Trace an RGBA image (e.g. canvas ImageData) into an ink bitmap. */
export function bitmapFromRGBA(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  options: TraceOptions = {},
): Bitmap {
  return bitmapFromGray(grayscaleFromRGBA(rgba, width, height), width, height, options);
}

/** Crop a bitmap to the bounding box of its ink (returns a 1x1 empty bitmap if there is none). */
export function trimBitmap(bmp: Bitmap, margin = 0): Bitmap {
  let x0 = bmp.width;
  let y0 = bmp.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < bmp.height; y++) {
    for (let x = 0; x < bmp.width; x++) {
      if (bmp.data[y * bmp.width + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return { width: 1, height: 1, data: new Uint8Array(1) };
  x0 = Math.max(0, x0 - margin);
  y0 = Math.max(0, y0 - margin);
  x1 = Math.min(bmp.width - 1, x1 + margin);
  y1 = Math.min(bmp.height - 1, y1 + margin);
  const width = x1 - x0 + 1;
  const height = y1 - y0 + 1;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    data.set(
      bmp.data.subarray((y + y0) * bmp.width + x0, (y + y0) * bmp.width + x0 + width),
      y * width,
    );
  }
  return { width, height, data };
}

// ---------------------------------------------------------------------------------------------
// Vector art

export type Point = [number, number];

export type Shape =
  /** A stroked line through the points. */
  | { kind: 'line'; points: Point[]; width: number; closed?: boolean }
  /** A filled polygon (even-odd). */
  | { kind: 'fill'; points: Point[] }
  /** A filled disc, or a ring when `width` is given. */
  | { kind: 'circle'; center: Point; radius: number; width?: number };

/** Vector art in its own units; (0, 0) is the top-left corner, y grows downwards. */
export interface VectorArt {
  width: number;
  height: number;
  shapes: Shape[];
}

function distToSegmentSq(px: number, py: number, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - a[0]) * dx + (py - a[1]) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = a[0] + t * dx - px;
  const qy = a[1] + t * dy - py;
  return qx * qx + qy * qy;
}

/** Rasterise vector art to a bitmap `pixelWidth` pixels wide. */
export function rasterizeVector(art: VectorArt, pixelWidth: number): Bitmap {
  const scale = pixelWidth / art.width;
  const width = Math.max(1, Math.round(art.width * scale));
  const height = Math.max(1, Math.round(art.height * scale));
  const data = new Uint8Array(width * height);
  const plot = (x: number, y: number): void => {
    if (x >= 0 && y >= 0 && x < width && y < height) data[y * width + x] = 1;
  };
  for (const shape of art.shapes) {
    if (shape.kind === 'line') {
      const pts = shape.points.map((p) => [p[0] * scale, p[1] * scale] as Point);
      if (shape.closed && pts.length > 2) pts.push(pts[0] as Point);
      const r = Math.max(0.5, (shape.width * scale) / 2);
      const segs = pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(1).map((p, i) => [pts[i], p]);
      for (const [a, b] of segs as [Point, Point][]) {
        const x0 = Math.floor(Math.min(a[0], b[0]) - r);
        const x1 = Math.ceil(Math.max(a[0], b[0]) + r);
        const y0 = Math.floor(Math.min(a[1], b[1]) - r);
        const y1 = Math.ceil(Math.max(a[1], b[1]) + r);
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            if (distToSegmentSq(x + 0.5, y + 0.5, a, b) <= r * r) plot(x, y);
          }
        }
      }
    } else if (shape.kind === 'circle') {
      const cx = shape.center[0] * scale;
      const cy = shape.center[1] * scale;
      const rad = shape.radius * scale;
      const half = shape.width ? Math.max(0.5, (shape.width * scale) / 2) : 0;
      const outer = rad + half;
      for (let y = Math.floor(cy - outer); y <= Math.ceil(cy + outer); y++) {
        for (let x = Math.floor(cx - outer); x <= Math.ceil(cx + outer); x++) {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          if (shape.width ? Math.abs(d - rad) <= half : d <= rad) plot(x, y);
        }
      }
    } else {
      const pts = shape.points.map((p) => [p[0] * scale, p[1] * scale] as Point);
      const xs: number[] = [];
      for (let y = 0; y < height; y++) {
        const cy = y + 0.5;
        xs.length = 0;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const a = pts[i] as Point;
          const b = pts[j] as Point;
          if (a[1] > cy !== b[1] > cy)
            xs.push(a[0] + ((cy - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          for (
            let x = Math.ceil((xs[k] as number) - 0.5);
            x <= Math.floor((xs[k + 1] as number) - 0.5);
            x++
          )
            plot(x, y);
        }
      }
    }
  }
  return { width, height, data };
}

// ---------------------------------------------------------------------------------------------
// Compact serialisation (run-length + base64) for project files.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] as number;
    const b = i + 1 < bytes.length ? (bytes[i + 1] as number) : 0;
    const c = i + 2 < bytes.length ? (bytes[i + 2] as number) : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63];
    out += B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return out;
}

export function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i] ?? 'A') << 18) |
      (B64.indexOf(clean[i + 1] ?? 'A') << 12) |
      (Math.max(0, B64.indexOf(clean[i + 2] ?? 'A')) << 6) |
      Math.max(0, B64.indexOf(clean[i + 3] ?? 'A'));
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** Encode a bitmap as "WxH:base64(varint run lengths, starting with background)". */
export function encodeBitmap(bmp: Bitmap): string {
  const bytes: number[] = [];
  const push = (n: number): void => {
    while (n >= 128) {
      bytes.push((n & 127) | 128);
      n = Math.floor(n / 128);
    }
    bytes.push(n);
  };
  let current = 0;
  let run = 0;
  for (let i = 0; i < bmp.data.length; i++) {
    const v = bmp.data[i] ? 1 : 0;
    if (v === current) run++;
    else {
      push(run);
      current = v;
      run = 1;
    }
  }
  push(run);
  return `${bmp.width}x${bmp.height}:${bytesToBase64(Uint8Array.from(bytes))}`;
}

export function decodeBitmap(text: string): Bitmap {
  const m = /^(\d+)x(\d+):(.*)$/s.exec(text.trim());
  if (!m) throw new Error('Invalid bitmap encoding.');
  const width = Number(m[1]);
  const height = Number(m[2]);
  const bytes = base64ToBytes(m[3] as string);
  const data = new Uint8Array(width * height);
  let i = 0;
  let o = 0;
  let value = 0;
  while (i < bytes.length && o <= data.length) {
    let n = 0;
    let mul = 1;
    for (;;) {
      const b = bytes[i++] as number;
      n += (b & 127) * mul;
      if (b < 128 || i >= bytes.length) break;
      mul *= 128;
    }
    if (value) data.fill(1, o, Math.min(data.length, o + n));
    o += n;
    value ^= 1;
  }
  return { width, height, data };
}
