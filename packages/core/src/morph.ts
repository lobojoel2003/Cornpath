/**
 * Binary raster helpers (masks are Uint8Array with 0/1 values, row-major, width x height).
 */

/** out[x] = 1 iff src[x - k] is set for some k in [k0, k1] (1-D dilation along rows). */
function dilateH(src: Uint8Array, w: number, h: number, k0: number, k1: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let last = -Infinity;
    let j = 0;
    for (let x = 0; x < w; x++) {
      const hi = x - k0;
      while (j <= hi && j < w) {
        if (src[row + j]) last = j;
        j++;
      }
      if (last >= x - k1) out[row + x] = 1;
    }
  }
  return out;
}

/** Same as dilateH, along columns. */
function dilateV(src: Uint8Array, w: number, h: number, k0: number, k1: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let last = -Infinity;
    let j = 0;
    for (let y = 0; y < h; y++) {
      const hi = y - k0;
      while (j <= hi && j < h) {
        if (src[j * w + x]) last = j;
        j++;
      }
      if (last >= y - k1) out[y * w + x] = 1;
    }
  }
  return out;
}

/**
 * Dilate by the rectangle of offsets [kx0..kx1] x [ky0..ky1]:
 * out = union over offsets k of (mask shifted by k).
 */
export function dilateRect(
  mask: Uint8Array,
  w: number,
  h: number,
  kx0: number,
  kx1: number,
  ky0: number,
  ky1: number,
): Uint8Array {
  return dilateV(dilateH(mask, w, h, kx0, kx1), w, h, ky0, ky1);
}

/**
 * Erode by the rectangle of offsets [kx0..kx1] x [ky0..ky1]:
 * out(p) = 1 iff mask(p + k) for every offset k (cells outside the raster count as 0).
 */
export function erodeRect(
  mask: Uint8Array,
  w: number,
  h: number,
  kx0: number,
  kx1: number,
  ky0: number,
  ky1: number,
): Uint8Array {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < inv.length; i++) inv[i] = mask[i] ? 0 : 1;
  // A cell fails if any cell p + k is unset. Treat the outside as unset via padding check below.
  const bad = dilateRect(inv, w, h, -kx1, -kx0, -ky1, -ky0);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    if (y + ky0 < 0 || y + ky1 >= h) continue;
    for (let x = 0; x < w; x++) {
      if (x + kx0 < 0 || x + kx1 >= w) continue;
      const i = y * w + x;
      if (!bad[i]) out[i] = 1;
    }
  }
  return out;
}

/** Positions where a bw x bh box (anchored at its top-left cell) fits entirely inside the mask. */
export function fitPositions(
  mask: Uint8Array,
  w: number,
  h: number,
  bw: number,
  bh: number,
): Uint8Array {
  return erodeRect(mask, w, h, 0, bw - 1, 0, bh - 1);
}

/** Union of bw x bh boxes placed at every set position (the inverse of fitPositions). */
export function stampBoxes(
  pos: Uint8Array,
  w: number,
  h: number,
  bw: number,
  bh: number,
): Uint8Array {
  return dilateRect(pos, w, h, 0, bw - 1, 0, bh - 1);
}

/** Morphological opening by a bw x bh box: keeps only cells covered by a box that fits. */
export function openRect(
  mask: Uint8Array,
  w: number,
  h: number,
  bw: number,
  bh: number,
): Uint8Array {
  return stampBoxes(fitPositions(mask, w, h, bw, bh), w, h, bw, bh);
}

/** Chebyshev dilation by radius rx (columns) and ry (rows). */
export function dilateBy(
  mask: Uint8Array,
  w: number,
  h: number,
  rx: number,
  ry: number,
): Uint8Array {
  return dilateRect(mask, w, h, -rx, rx, -ry, ry);
}

/** Chebyshev erosion by radius rx (columns) and ry (rows). */
export function erodeBy(
  mask: Uint8Array,
  w: number,
  h: number,
  rx: number,
  ry: number,
): Uint8Array {
  return erodeRect(mask, w, h, -rx, rx, -ry, ry);
}

export function and(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] && b[i] ? 1 : 0;
  return out;
}

export function or(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] || b[i] ? 1 : 0;
  return out;
}

export function andNot(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] && !b[i] ? 1 : 0;
  return out;
}

export function count(mask: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) n++;
  return n;
}

/** Summed-area table with a one-cell zero border: size (w + 1) x (h + 1). */
export class SummedArea {
  private readonly sat: Int32Array;
  private readonly w1: number;
  constructor(mask: Uint8Array, w: number, h: number) {
    this.w1 = w + 1;
    this.sat = new Int32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      for (let x = 0; x < w; x++) {
        rowSum += mask[y * w + x] ? 1 : 0;
        this.sat[(y + 1) * this.w1 + x + 1] = (this.sat[y * this.w1 + x + 1] as number) + rowSum;
      }
    }
  }
  /** Number of set cells in the rectangle [x, x + bw) x [y, y + bh). */
  sum(x: number, y: number, bw: number, bh: number): number {
    const s = this.sat;
    const w1 = this.w1;
    return (
      (s[(y + bh) * w1 + x + bw] as number) -
      (s[y * w1 + x + bw] as number) -
      (s[(y + bh) * w1 + x] as number) +
      (s[y * w1 + x] as number)
    );
  }
}

const DIAGONALS: readonly [number, number][] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * Label 4-connected (or, with `diagonal`, 8-connected) components of set cells. Returns labels (-1 = unset) and the number of
 * components; labels are assigned in scan order so they are deterministic.
 */
export function labelComponents(
  mask: Uint8Array,
  w: number,
  h: number,
  diagonal = false,
): { labels: Int32Array; count: number } {
  const labels = new Int32Array(w * h).fill(-1);
  const stack: number[] = [];
  let n = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || labels[i] !== -1) continue;
    labels[i] = n;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop() as number;
      const x = j % w;
      const y = (j - x) / w;
      if (x > 0 && mask[j - 1] && labels[j - 1] === -1) {
        labels[j - 1] = n;
        stack.push(j - 1);
      }
      if (x < w - 1 && mask[j + 1] && labels[j + 1] === -1) {
        labels[j + 1] = n;
        stack.push(j + 1);
      }
      if (y > 0 && mask[j - w] && labels[j - w] === -1) {
        labels[j - w] = n;
        stack.push(j - w);
      }
      if (y < h - 1 && mask[j + w] && labels[j + w] === -1) {
        labels[j + w] = n;
        stack.push(j + w);
      }
      if (diagonal) {
        for (const [dx, dy] of DIAGONALS) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const k = ny * w + nx;
          if (mask[k] && labels[k] === -1) {
            labels[k] = n;
            stack.push(k);
          }
        }
      }
    }
    n++;
  }
  return { labels, count: n };
}

/** Cells of `mask` that are 4-connected to the raster border. */
export function connectedToBorder(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const stack: number[] = [];
  const seed = (i: number): void => {
    if (mask[i] && !out[i]) {
      out[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (stack.length) {
    const j = stack.pop() as number;
    const x = j % w;
    const y = (j - x) / w;
    if (x > 0) seed(j - 1);
    if (x < w - 1) seed(j + 1);
    if (y > 0) seed(j - w);
    if (y < h - 1) seed(j + w);
  }
  return out;
}
