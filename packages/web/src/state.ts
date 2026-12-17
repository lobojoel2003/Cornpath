import {
  GridFrame,
  bitmapFromRGBA,
  feet,
  inches,
  parseProject,
  randomSeed,
  serializeProject,
  textBitmap,
  themeBitmap,
  trimBitmap,
  type ArtLayer,
  type Bitmap,
  type DesignInput,
  type Difficulty,
  type LonLat,
} from '@cornpath/core';
import type { Units } from './util.js';

export type ArtSource =
  | { kind: 'theme'; id: string }
  | { kind: 'text'; text: string }
  | { kind: 'image'; name: string; dataUrl: string; threshold: number | null; invert: boolean };

export interface LayerState {
  id: string;
  source: ArtSource;
  bitmap: Bitmap;
  /** Width on the ground, meters. */
  width: number;
  rotation: number;
  /** Offset of the picture centre from the field centre, meters [east, north]. */
  offset: [number, number];
  mode: 'fill' | 'outline';
  solid: boolean;
}

export interface FieldState {
  boundary: LonLat[];
  holes: LonLat[][];
}

export interface AppState {
  units: Units;
  field: FieldState | null;
  rowSpacing: number;
  /** null = follow the longest field edge. */
  rowHeading: number | null;
  layers: LayerState[];
  selected: string | null;
  difficulty: Difficulty;
  pathWidth: number;
  mowerWidth: number;
  wallWidth: number;
  stations: number;
  seed: string;
  entrance: LonLat | null;
  exit: LonLat | null;
  title: string;
  subtitle: string;
  paper: 'letter' | 'tabloid' | 'a4' | 'a3';
  basemap: 'satellite' | 'plain';
  autoGenerate: boolean;
  showSolution: boolean;
  showStations: boolean;
  showArt: boolean;
}

export function defaultState(): AppState {
  return {
    units: 'imperial',
    field: null,
    rowSpacing: inches(30),
    rowHeading: null,
    layers: [],
    selected: null,
    difficulty: 'medium',
    pathWidth: feet(7),
    mowerWidth: feet(5),
    wallWidth: feet(7.5),
    stations: 6,
    seed: randomSeed(),
    entrance: null,
    exit: null,
    title: '',
    subtitle: '',
    paper: 'letter',
    basemap: 'satellite',
    autoGenerate: true,
    showSolution: false,
    showStations: true,
    showArt: true,
  };
}

let counter = 0;
export const newId = (): string => `layer-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Grid frame for the current field (cheap; used for placement maths). */
export function fieldFrame(state: AppState): GridFrame | null {
  if (!state.field || state.field.boundary.length < 3) return null;
  try {
    return new GridFrame(
      { boundary: state.field.boundary, holes: state.field.holes },
      {
        spacing: state.rowSpacing,
        ...(state.rowHeading !== null ? { heading: state.rowHeading } : {}),
      },
      0,
    );
  } catch {
    return null;
  }
}

/** Field extent in meters (east-west, north-south). */
export function fieldSpan(state: AppState): { width: number; height: number } {
  const frame = fieldFrame(state);
  if (!frame) return { width: 200, height: 200 };
  const ring = frame.fieldEnu[0] ?? [];
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

export async function rasterizeImageSource(
  source: Extract<ArtSource, { kind: 'image' }>,
): Promise<Bitmap> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not read that image.'));
    el.src = source.dataUrl;
  });
  const max = 900;
  const scale = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 600) * scale));
  const hgt = Math.max(1, Math.round((img.naturalHeight || 600) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = hgt;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.drawImage(img, 0, 0, w, hgt);
  const data = ctx.getImageData(0, 0, w, hgt).data;
  const bmp = bitmapFromRGBA(data, w, hgt, {
    ...(source.threshold !== null ? { threshold: source.threshold } : {}),
    invert: source.invert,
  });
  return trimBitmap(bmp, 2);
}

export async function bitmapFor(source: ArtSource): Promise<Bitmap> {
  if (source.kind === 'theme') return themeBitmap(source.id);
  if (source.kind === 'text') return textBitmap(source.text || ' ');
  return rasterizeImageSource(source);
}

/** Turn the app state into the core's design input. */
export function designInput(state: AppState): DesignInput | null {
  if (!state.field) return null;
  const frame = fieldFrame(state);
  if (!frame) return null;
  const art: (ArtLayer & { meta: unknown })[] = state.layers.map((layer) => ({
    bitmap: layer.bitmap,
    width: layer.width,
    rotation: layer.rotation,
    center: frame.local.toLonLat(layer.offset),
    mode: layer.mode,
    solid: layer.solid,
    meta: { source: layer.source, offset: layer.offset },
  }));
  return {
    title: state.title || 'Corn Maze',
    subtitle: state.subtitle || 'Find your way through the corn!',
    field: { boundary: state.field.boundary, holes: state.field.holes },
    rows: {
      spacing: state.rowSpacing,
      ...(state.rowHeading !== null ? { heading: state.rowHeading } : {}),
    },
    art,
    maze: {
      difficulty: state.difficulty,
      seed: state.seed,
      pathWidth: state.pathWidth,
      mowerWidth: state.mowerWidth,
      wallWidth: state.wallWidth,
      clueStations: state.stations,
      ...(state.entrance ? { entrance: state.entrance } : {}),
      ...(state.exit ? { exit: state.exit } : {}),
    },
  };
}

interface StoredMeta {
  source?: ArtSource;
  offset?: [number, number];
}

/** Project file text for the current state. */
export function toProjectFile(state: AppState): string | null {
  const input = designInput(state);
  if (!input) return null;
  const text = serializeProject(input);
  const json = JSON.parse(text);
  json.app = {
    units: state.units,
    paper: state.paper,
    rowHeadingAuto: state.rowHeading === null,
  };
  return JSON.stringify(json, null, 2);
}

/** Restore app state from a project file. */
export async function fromProjectFile(text: string, base: AppState): Promise<AppState> {
  const input = parseProject(text);
  const extra =
    (
      JSON.parse(text) as {
        app?: { units?: Units; paper?: AppState['paper']; rowHeadingAuto?: boolean };
      }
    ).app ?? {};
  const state: AppState = {
    ...base,
    field: { boundary: input.field.boundary, holes: input.field.holes ?? [] },
    rowSpacing: input.rows.spacing,
    rowHeading:
      extra.rowHeadingAuto || input.rows.heading === undefined ? null : input.rows.heading,
    title: input.title === 'Corn Maze' ? '' : (input.title ?? ''),
    subtitle: input.subtitle === 'Find your way through the corn!' ? '' : (input.subtitle ?? ''),
    difficulty: input.maze?.difficulty ?? base.difficulty,
    seed: String(input.maze?.seed ?? base.seed),
    pathWidth: input.maze?.pathWidth ?? base.pathWidth,
    mowerWidth: input.maze?.mowerWidth ?? base.mowerWidth,
    wallWidth: input.maze?.wallWidth ?? base.wallWidth,
    stations: input.maze?.clueStations ?? base.stations,
    entrance: input.maze?.entrance ?? null,
    exit: input.maze?.exit ?? null,
    units: extra.units ?? base.units,
    paper: extra.paper ?? base.paper,
    layers: [],
    selected: null,
  };
  const frame = fieldFrame(state);
  state.layers = input.art.map((layer) => {
    const meta = ((layer as unknown as { meta?: StoredMeta }).meta ?? {}) as StoredMeta;
    const offset: [number, number] =
      meta.offset ??
      (layer.center && frame ? (frame.local.toLocal(layer.center) as [number, number]) : [0, 0]);
    return {
      id: newId(),
      source: meta.source ?? {
        kind: 'image',
        name: 'Imported art',
        dataUrl: '',
        threshold: null,
        invert: false,
      },
      bitmap: layer.bitmap,
      width: layer.width,
      rotation: layer.rotation ?? 0,
      offset,
      mode: layer.mode ?? 'fill',
      solid: layer.solid ?? true,
    };
  });
  return state;
}

const STORAGE_KEY = 'cornpath:v1';

export function saveLocal(state: AppState): void {
  try {
    const project = toProjectFile(state);
    const ui = {
      units: state.units,
      basemap: state.basemap,
      autoGenerate: state.autoGenerate,
      showSolution: state.showSolution,
      showStations: state.showStations,
      showArt: state.showArt,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ project, ui }));
  } catch {
    // Storage full or disabled: the design still works, it just will not survive a reload.
  }
}

export async function loadLocal(): Promise<AppState> {
  const base = defaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const { project, ui } = JSON.parse(raw) as { project: string | null; ui?: Partial<AppState> };
    const merged: AppState = { ...base, ...(ui ?? {}) };
    return project ? await fromProjectFile(project, merged) : merged;
  } catch {
    return base;
  }
}

export function clearLocal(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
