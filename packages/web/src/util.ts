import { METERS_PER_FOOT, METERS_PER_INCH } from '@cornpath/core';

export type Units = 'imperial' | 'metric';

export const $ = <T extends HTMLElement = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T => {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
};

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string | number | boolean>> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key === 'class') el.className = String(value);
    else if (key === 'text') el.textContent = String(value);
    else if (key in el && typeof (el as unknown as Record<string, unknown>)[key] !== 'function') {
      (el as unknown as Record<string, unknown>)[key] = value;
    } else el.setAttribute(key, String(value));
  }
  for (const child of children)
    if (child !== null && child !== undefined && child !== false) el.append(child);
  return el;
}

/** Long lengths: feet or meters. */
export const lengthUnit = (u: Units): string => (u === 'imperial' ? 'ft' : 'm');
export const toDisplayLength = (m: number, u: Units): number =>
  u === 'imperial' ? m / METERS_PER_FOOT : m;
export const fromDisplayLength = (v: number, u: Units): number =>
  u === 'imperial' ? v * METERS_PER_FOOT : v;
/** Short lengths (row spacing): inches or centimetres. */
export const shortUnit = (u: Units): string => (u === 'imperial' ? 'in' : 'cm');
export const toDisplayShort = (m: number, u: Units): number =>
  u === 'imperial' ? m / METERS_PER_INCH : m * 100;
export const fromDisplayShort = (v: number, u: Units): number =>
  u === 'imperial' ? v * METERS_PER_INCH : v / 100;

export const round = (v: number, digits = 1): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

export function download(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function toast(message: string, kind: 'info' | 'error' = 'info'): void {
  const root = document.getElementById('toasts');
  if (!root) return;
  const el = h('div', {
    class: `toast ${kind === 'error' ? 'error' : ''}`,
    role: kind === 'error' ? 'alert' : 'status',
    text: message,
  });
  root.append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3500);
}

export function debounce<A extends unknown[]>(
  fn: (...args: A) => void,
  ms: number,
): (...args: A) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: A) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'corn-maze';

export function readFileText(file: File): Promise<string> {
  return file.text();
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image.'));
    img.src = src;
  });
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Could not read that file.'));
    r.readAsDataURL(file);
  });
}
