import './styles.css';
import {
  THEMES,
  artCorners,
  estimateRowHeading,
  formatArea,
  formatLength,
  isTextSupported,
  lonLatArea,
  parseFieldFile,
  randomSeed,
  renderVisitorMap,
  textBitmap,
  themeBitmap,
  toCutSheetCSV,
  toFeet,
  toGeoJSONString,
  toKML,
  toShapefileZip,
  type Bitmap,
  type Difficulty,
  type LonLat,
  type MazeDesign,
} from '@cornpath/core';
import sampleField from '../../../examples/field-iowa.geojson?raw';
import { MapView, type ArtPreview } from './mapview.js';
import {
  bitmapFor,
  clearLocal,
  defaultState,
  designInput,
  fieldFrame,
  fieldSpan,
  fromProjectFile,
  loadLocal,
  newId,
  saveLocal,
  toProjectFile,
  type AppState,
  type LayerState,
} from './state.js';
import {
  $,
  debounce,
  download,
  fileToDataUrl,
  fromDisplayLength,
  fromDisplayShort,
  h,
  lengthUnit,
  loadImage,
  round,
  shortUnit,
  slug,
  toDisplayLength,
  toDisplayShort,
  toast,
} from './util.js';
import type { DesignRequest, DesignResponse } from './worker.js';

let state: AppState = await loadLocal();
let design: MazeDesign | null = null;
let designedFor = '';
let latest = 0;

const view = new MapView($('#map'), state.basemap);
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

// ---------------------------------------------------------------------------------------------
// Helpers

const status = (text: string): void => {
  $('#status').textContent = text;
};
const banner = (text: string | null): void => {
  const el = $('#banner');
  el.hidden = !text;
  el.textContent = text ?? '';
};
const persist = debounce(() => saveLocal(state), 400);

function previewUrl(bitmap: Bitmap): string {
  const cached = previewCache.get(bitmap);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(bitmap.width, bitmap.height);
  for (let i = 0; i < bitmap.data.length; i++) {
    if (!bitmap.data[i]) continue;
    img.data.set([243, 201, 107, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL('image/png');
  previewCache.set(bitmap, url);
  return url;
}
const previewCache = new WeakMap<Bitmap, string>();

function thumbnail(bitmap: Bitmap, size = 80): HTMLCanvasElement {
  const canvas = h('canvas', { width: size, height: size });
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const scale = Math.min(size / bitmap.width, size / bitmap.height);
  const img = new Image();
  img.onload = () => {
    const w = bitmap.width * scale;
    const hh = bitmap.height * scale;
    ctx.drawImage(img, (size - w) / 2, (size - hh) / 2, w, hh);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#1f4d24';
    ctx.fillRect(0, 0, size, size);
  };
  img.src = previewUrl(bitmap);
  return canvas;
}

function layerName(layer: LayerState): string {
  if (layer.source.kind === 'theme') {
    const id = layer.source.id;
    return THEMES.find((t) => t.id === id)?.label ?? id;
  }
  if (layer.source.kind === 'text') return `“${layer.source.text.replace(/\n/g, ' ')}”`;
  return layer.source.name;
}

// ---------------------------------------------------------------------------------------------
// Rendering

function renderUnits(): void {
  document
    .querySelectorAll<HTMLButtonElement>('[data-units]')
    .forEach((b) => b.classList.toggle('active', b.dataset.units === state.units));
  document
    .querySelectorAll<HTMLElement>('[data-unit="length"]')
    .forEach((el) => (el.textContent = lengthUnit(state.units)));
  document
    .querySelectorAll<HTMLElement>('[data-unit="short-length"]')
    .forEach((el) => (el.textContent = shortUnit(state.units)));
  view.setUnits(state.units);
}

function renderInputs(): void {
  const set = (id: string, value: string | number): void => {
    const el = $<HTMLInputElement>(`#${id}`);
    if (document.activeElement !== el) el.value = String(value);
  };
  set('row-spacing', round(toDisplayShort(state.rowSpacing, state.units), 1));
  const autoHeading = state.field ? estimateRowHeading(state.field.boundary) : 0;
  set('row-heading', round(state.rowHeading ?? autoHeading, 1));
  set('path-width', round(toDisplayLength(state.pathWidth, state.units), 1));
  set('mower-width', round(toDisplayLength(state.mowerWidth, state.units), 1));
  set('wall-width', round(toDisplayLength(state.wallWidth, state.units), 1));
  set('stations', state.stations);
  set('seed', state.seed);
  set('title', state.title);
  set('subtitle', state.subtitle);
  $<HTMLSelectElement>('#paper').value = state.paper;
  $<HTMLInputElement>('#auto-generate').checked = state.autoGenerate;
  $<HTMLInputElement>('#show-solution').checked = state.showSolution;
  $<HTMLInputElement>('#show-stations').checked = state.showStations;
  $<HTMLInputElement>('#show-art').checked = state.showArt;
  document
    .querySelectorAll<HTMLButtonElement>('#difficulty button')
    .forEach((b) => b.classList.toggle('active', b.dataset.value === state.difficulty));
  document
    .querySelectorAll<HTMLButtonElement>('#basemap button')
    .forEach((b) => b.classList.toggle('active', b.dataset.value === state.basemap));
  $('#pick-entrance').classList.toggle('active', !!state.entrance);
  $('#pick-exit').classList.toggle('active', !!state.exit);
}

function renderField(): void {
  view.setField(state.field?.boundary ?? null, state.field?.holes ?? []);
  $('#empty').hidden = !!state.field;
  const info = $('#field-info');
  if (!state.field) {
    info.textContent = '';
    return;
  }
  const area = lonLatArea(state.field.boundary, state.field.holes);
  const span = fieldSpan(state);
  const rows = Math.round(Math.max(span.width, span.height) / state.rowSpacing);
  info.innerHTML = '';
  info.append(
    h('b', { text: formatArea(area, state.units) }),
    ` · about ${rows.toLocaleString('en-US')} rows · ${state.field.boundary.length} corners`,
  );
  if (area > 3_400_000)
    info.append(
      h('div', { class: 'hint', text: 'This field is very large; consider a smaller maze area.' }),
    );
}

function renderLayers(): void {
  const list = $('#layers');
  list.innerHTML = '';
  for (const layer of state.layers) {
    const remove = h('button', {
      type: 'button',
      title: 'Remove',
      'aria-label': `Remove ${layerName(layer)}`,
      text: '×',
    });
    remove.addEventListener('click', (e) => {
      e.stopPropagation();
      state.layers = state.layers.filter((l) => l.id !== layer.id);
      if (state.selected === layer.id) state.selected = null;
      renderLayers();
      renderEditor();
      renderArtPreview();
      changed();
    });
    const item = h(
      'li',
      { class: state.selected === layer.id ? 'selected' : '', tabindex: 0 },
      thumbnail(layer.bitmap),
      h(
        'div',
        { class: 'name' },
        layerName(layer),
        h('div', {
          class: 'meta',
          text: `${Math.round(toDisplayLength(layer.width, state.units))} ${lengthUnit(state.units)} wide · ${layer.mode}`,
        }),
      ),
      remove,
    );
    const select = (): void => {
      state.selected = state.selected === layer.id ? null : layer.id;
      renderLayers();
      renderEditor();
    };
    item.addEventListener('click', select);
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        select();
      }
    });
    list.append(item);
  }
}

function rangeControl(
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  format: (v: number) => string,
  onInput: (v: number) => void,
): HTMLElement {
  const out = h('output', { text: format(value) });
  const input = h('input', { type: 'range', min, max, step, value });
  input.addEventListener('input', () => {
    out.textContent = format(Number(input.value));
    onInput(Number(input.value));
  });
  return h('label', {}, h('span', { class: 'range-label' }, label, out), input);
}

function renderEditor(): void {
  const editor = $('#layer-editor');
  const layer = state.layers.find((l) => l.id === state.selected);
  editor.innerHTML = '';
  editor.hidden = !layer;
  if (!layer) return;
  const span = fieldSpan(state);
  const big = Math.max(span.width, span.height);
  const preview = h('canvas', { class: 'preview' });
  const drawPreview = (): void => {
    preview.width = layer.bitmap.width;
    preview.height = layer.bitmap.height;
    const ctx = preview.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, preview.width, preview.height);
      ctx.drawImage(img, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = '#1f4d24';
      ctx.fillRect(0, 0, preview.width, preview.height);
      ctx.globalCompositeOperation = 'source-over';
    };
    img.src = previewUrl(layer.bitmap);
  };
  drawPreview();
  const update = (): void => {
    drawPreview();
    renderArtPreview();
    renderLayers();
    changed();
  };
  editor.append(preview);

  if (layer.source.kind === 'text') {
    const source = layer.source;
    const area = h('textarea', { rows: 2, 'aria-label': 'Text', value: source.text });
    const warn = h('p', { class: 'hint small', text: '' });
    area.addEventListener(
      'input',
      debounce(() => {
        source.text = area.value;
        warn.textContent = isTextSupported(area.value)
          ? ''
          : 'Some characters are not in the maze font and will be skipped (A–Z, 0–9 and basic punctuation work).';
        layer.bitmap = textBitmap(area.value || ' ');
        update();
      }, 250),
    );
    editor.append(h('label', {}, 'Text (Enter for a new line)', area), warn);
  }
  if (layer.source.kind === 'image') {
    const source = layer.source;
    const retrace = async (): Promise<void> => {
      try {
        layer.bitmap = await bitmapFor(source);
        update();
      } catch (err) {
        toast((err as Error).message, 'error');
      }
    };
    if (source.dataUrl) {
      const auto = h('input', { type: 'checkbox', checked: source.threshold === null });
      const slider = rangeControl(
        'Ink threshold',
        source.threshold ?? 128,
        1,
        254,
        1,
        (v) => String(v),
        (v) => {
          source.threshold = v;
          auto.checked = false;
          debouncedRetrace();
        },
      );
      const debouncedRetrace = debounce(() => void retrace(), 200);
      auto.addEventListener('change', () => {
        source.threshold = auto.checked ? null : 128;
        void retrace();
      });
      const invert = h('input', { type: 'checkbox', checked: source.invert });
      invert.addEventListener('change', () => {
        source.invert = invert.checked;
        void retrace();
      });
      editor.append(
        slider,
        h(
          'div',
          { class: 'row wrap' },
          h('label', { class: 'check' }, auto, 'Automatic threshold'),
          h('label', { class: 'check' }, invert, 'Light art on dark'),
        ),
      );
    } else {
      editor.append(h('p', { class: 'hint small', text: 'Traced image from a project file.' }));
    }
  }

  const mode = h(
    'select',
    { 'aria-label': 'How the art is mowed' },
    h('option', { value: 'fill', text: 'Mow the lines / dark areas' }),
    h('option', { value: 'outline', text: 'Mow around the edges (solid logos)' }),
  );
  mode.value = layer.mode;
  const solid = h('input', { type: 'checkbox', checked: layer.solid });
  const solidLabel = h('label', { class: 'check' }, solid, 'Keep the inside as standing corn');
  solidLabel.hidden = layer.mode !== 'outline';
  mode.addEventListener('change', () => {
    layer.mode = mode.value === 'outline' ? 'outline' : 'fill';
    solidLabel.hidden = layer.mode !== 'outline';
    update();
  });
  solid.addEventListener('change', () => {
    layer.solid = solid.checked;
    changed();
  });
  editor.append(h('label', {}, 'Mowing', mode), solidLabel);

  const len = (v: number): string =>
    `${Math.round(toDisplayLength(v, state.units))} ${lengthUnit(state.units)}`;
  const moved = (): void => {
    renderArtPreview();
    changed();
  };
  editor.append(
    rangeControl(
      'Width',
      layer.width,
      Math.max(5, big * 0.05),
      Math.max(20, big * 1.3),
      0.5,
      len,
      (v) => {
        layer.width = v;
        moved();
        const meta = $('.layers li.selected .meta');
        meta.textContent = `${len(v)} wide · ${layer.mode}`;
      },
    ),
    rangeControl(
      'Rotation',
      layer.rotation,
      -180,
      180,
      1,
      (v) => `${v}°`,
      (v) => {
        layer.rotation = v;
        moved();
      },
    ),
    rangeControl(
      'Move east / west',
      layer.offset[0],
      -span.width / 2,
      span.width / 2,
      0.5,
      len,
      (v) => {
        layer.offset = [v, layer.offset[1]];
        moved();
      },
    ),
    rangeControl(
      'Move north / south',
      layer.offset[1],
      -span.height / 2,
      span.height / 2,
      0.5,
      len,
      (v) => {
        layer.offset = [layer.offset[0], v];
        moved();
      },
    ),
  );
  const center = h('button', { type: 'button', class: 'link', text: 'Centre on the field' });
  center.addEventListener('click', () => {
    layer.offset = [0, 0];
    renderEditor();
    moved();
  });
  editor.append(center);
}

function renderArtPreview(): void {
  const frame = fieldFrame(state);
  const previews: ArtPreview[] = [];
  if (frame) {
    for (const layer of state.layers) {
      const center = frame.local.toLonLat(layer.offset);
      previews.push({
        id: layer.id,
        url: previewUrl(layer.bitmap),
        corners: artCorners(
          { bitmap: layer.bitmap, width: layer.width, rotation: layer.rotation, center },
          frame,
          [0, 0],
        ),
      });
    }
  }
  view.setArtPreviews(previews, state.showArt);
}

function renderDesign(): void {
  view.setDesign(design, { solution: state.showSolution, stations: state.showStations });
  view.showIssues(design ? design.checks.issues.filter((i) => i.severity === 'error') : []);
  document
    .querySelectorAll<HTMLButtonElement>('[data-export]')
    .forEach((b) => (b.disabled = !design));
  renderChecks();
  renderArtPreview();
}

function renderChecks(): void {
  const root = $('#checks');
  root.innerHTML = '';
  if (!design) {
    root.append(
      h('p', {
        class: 'hint',
        text: state.field ? 'Generate a maze to see the checks.' : 'Trace a field first.',
      }),
    );
    return;
  }
  const d = design;
  const c = d.checks;
  const u = state.units;
  const ft = (m: number): string =>
    u === 'imperial' ? `${round(toFeet(m), 1)} ft` : `${round(m, 2)} m`;
  root.append(
    h('div', {
      class: `verdict ${c.passed ? 'ok' : 'bad'}`,
      text: c.passed ? '✓ Ready to cut' : '✘ Needs attention before cutting',
    }),
  );
  const list = h('ul', { class: 'checks-list' });
  const item = (ok: boolean | 'warn', text: string, where: LonLat[] = []): void => {
    const li = h(
      'li',
      { class: ok === 'warn' ? 'warn' : ok ? 'ok' : 'bad' },
      h('span', { class: 'icon', text: ok === 'warn' ? '!' : ok ? '✓' : '✘' }),
    );
    const body = h('span', {}, text);
    if (where.length) {
      const show = h('button', { type: 'button', class: 'link', text: ' show' });
      show.addEventListener('click', () => {
        view.showIssues(c.issues.filter((i) => i.severity === 'error' || i.where === where));
        if (where.length === 1) view.flyTo(where[0] as LonLat, 18);
        else view.fitTo(where);
      });
      body.append(' ', show);
    }
    li.append(body);
    list.append(li);
  };
  item(
    c.solvable,
    c.solvable
      ? `Solvable at mower width — ${formatLength(d.stats.solutionLength, u)} from entrance to exit`
      : 'No mower-wide route from the entrance to the exit',
  );
  item(
    c.mowerWidthOk,
    c.mowerWidthOk
      ? `Every path fits a ${ft(c.mowerWidth)} mower (paths are ${ft(c.pathWidth)})`
      : `Some paths are narrower than the ${ft(c.mowerWidth)} mower`,
  );
  const islandOnly = !c.allReachable && c.issues.every((i) => i.code !== 'unreachable-path');
  item(
    c.allReachable ? true : islandOnly ? 'warn' : false,
    c.allReachable
      ? 'Every path can be reached from the entrance'
      : 'Some mowed areas cannot be reached',
  );
  for (const issue of c.issues) {
    if (issue.code === 'unsolvable') continue;
    let text = issue.message;
    if (issue.code === 'thin-wall') {
      text = `${issue.count ?? issue.where.length} spot(s) where the corn between two paths is thinner than ${ft(c.wallWidth)}, usually inside the art. Visitors may see through; it is still cuttable.`;
    } else if (issue.code === 'narrow-path') {
      text = `${issue.count ?? issue.where.length} spot(s) are narrower than the ${ft(c.mowerWidth)} mower.`;
    } else if (issue.code === 'art-island') {
      text = `Some art could not be joined to the maze (${formatArea(c.unreachableArea, u)} closed off). Move it, make it bigger, or switch outline art to “mow the lines”.`;
    }
    item(issue.severity === 'error' ? false : 'warn', text, issue.where);
  }
  root.append(list);
  const s = d.stats;
  const stat = (value: string, label: string): HTMLElement =>
    h('div', { class: 'stat' }, h('b', { text: value }), h('span', { text: label }));
  root.append(
    h(
      'div',
      { class: 'stats' },
      stat(formatArea(s.fieldArea, u), 'field'),
      stat(formatLength(s.trailLength, u), 'of trails'),
      stat(`${s.cutPercent}%`, 'mowed'),
      stat(String(s.deadEnds), 'dead ends'),
      stat(String(s.decisions), 'decisions on the way'),
      stat(String(d.stations.length), 'clue stations'),
      stat(s.rowCutCount.toLocaleString('en-US'), 'row cuts'),
      stat(`${s.rowsCut}/${s.rows}`, 'rows cut'),
    ),
    h('p', {
      class: 'hint small',
      text: `Seed “${String(d.options.seed)}” · ${d.options.difficulty} · designed in ${d.elapsed} ms`,
    }),
  );
}

function renderAll(): void {
  renderUnits();
  renderInputs();
  renderField();
  renderLayers();
  renderEditor();
  renderDesign();
}

// ---------------------------------------------------------------------------------------------
// Generation

worker.onmessage = (event: MessageEvent<DesignResponse>) => {
  const msg = event.data;
  if (msg.id !== latest) return;
  status('');
  if ('error' in msg) {
    design = null;
    renderDesign();
    toast(msg.error, 'error');
    return;
  }
  design = msg.design;
  renderDesign();
};
worker.onerror = (e) => {
  status('');
  toast(`Maze worker failed: ${e.message}`, 'error');
};

function generate(): void {
  const input = designInput(state);
  if (!input) {
    toast('Trace or import a field first.');
    return;
  }
  const key = JSON.stringify({
    ...input,
    art: input.art?.map((a) => ({
      ...a,
      bitmap: [
        a.bitmap.width,
        a.bitmap.height,
        a.bitmap.data.length,
        a.bitmap.data.reduce((s, v, i) => s + v * ((i % 97) + 1), 0),
      ],
    })),
  });
  if (key === designedFor && design) return;
  designedFor = key;
  latest++;
  status('Designing maze…');
  worker.postMessage({ id: latest, input } satisfies DesignRequest);
}
const autoGenerate = debounce(() => {
  if (state.autoGenerate && state.field) generate();
}, 450);

/** Something that affects the design changed. */
function changed(): void {
  persist();
  autoGenerate();
}

// ---------------------------------------------------------------------------------------------
// Field step

function setField(boundary: LonLat[], holes: LonLat[][] = [], fit = true): void {
  state.field = { boundary, holes };
  state.entrance = null;
  state.exit = null;
  design = null;
  designedFor = '';
  renderAll();
  if (fit) view.fitTo(boundary);
  changed();
}

$('#trace').addEventListener('click', () => {
  if (view.busy) {
    view.cancelModes();
    banner(null);
    return;
  }
  banner(
    'Click each corner of the field. Click the first point or double-click to finish · Backspace undoes · Esc cancels',
  );
  $('#trace').classList.add('active');
  view.startTrace(
    (pts) => {
      banner(null);
      $('#trace').classList.remove('active');
      setField(pts, [], false);
      toast('Field traced. Drag the corners to adjust; right-click a corner to delete it.');
    },
    () => {
      banner(null);
      $('#trace').classList.remove('active');
    },
  );
});

function loadSample(): void {
  const field = parseFieldFile(sampleField);
  if (!state.layers.length) {
    state.layers = [
      {
        id: newId(),
        source: { kind: 'theme', id: 'pumpkin' },
        bitmap: themeBitmap('pumpkin'),
        width: 118,
        rotation: 0,
        offset: [-2, 18],
        mode: 'fill',
        solid: true,
      },
      {
        id: newId(),
        source: { kind: 'text', text: 'HARVEST 2026' },
        bitmap: textBitmap('HARVEST 2026'),
        width: 150,
        rotation: 0,
        offset: [0, -82],
        mode: 'fill',
        solid: true,
      },
    ];
  }
  if (!state.title) state.title = 'Prairie Sky Corn Maze';
  if (!state.subtitle) state.subtitle = 'Fall 2026 · Story County, Iowa';
  setField(field.boundary, field.holes ?? []);
}
$('#sample').addEventListener('click', loadSample);
$('#empty-sample').addEventListener('click', loadSample);

$<HTMLInputElement>('#import-field').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const field = parseFieldFile(await file.text());
    setField(field.boundary, field.holes ?? []);
    toast(`Imported ${file.name}.`);
  } catch (err) {
    toast((err as Error).message, 'error');
  }
});

$('#goto-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const parts = $<HTMLInputElement>('#goto')
    .value.split(/[,\s]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) {
    toast('Enter coordinates as “lat, lon”, for example 42.0088, -93.7026.', 'error');
    return;
  }
  let [lat, lon] = parts as [number, number];
  if (Math.abs(lat) > 90) [lat, lon] = [lon, lat];
  view.flyTo([lon, lat], 16);
});

$('#locate').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('Location is not available in this browser.', 'error');
  navigator.geolocation.getCurrentPosition(
    (pos) => view.flyTo([pos.coords.longitude, pos.coords.latitude], 16),
    () => toast('Could not get your location.', 'error'),
    { enableHighAccuracy: true, timeout: 10_000 },
  );
});

view.onBoundaryEdit = (boundary) => {
  if (!state.field) return;
  state.field = { ...state.field, boundary };
  renderField();
  renderArtPreview();
  renderInputs();
  changed();
};

$<HTMLInputElement>('#row-spacing').addEventListener('change', (e) => {
  const v = fromDisplayShort(Number((e.target as HTMLInputElement).value), state.units);
  if (v > 0.1 && v < 3) {
    state.rowSpacing = v;
    renderField();
    changed();
  } else {
    toast('Row spacing looks off — typical corn rows are 15 to 40 inches apart.', 'error');
    renderInputs();
  }
});
$<HTMLInputElement>('#row-heading').addEventListener('change', (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  if (!Number.isFinite(v)) return;
  state.rowHeading = ((v % 180) + 180) % 180;
  renderInputs();
  renderArtPreview();
  changed();
});
$('#heading-auto').addEventListener('click', () => {
  state.rowHeading = null;
  renderInputs();
  changed();
});

// ---------------------------------------------------------------------------------------------
// Art step

const themeSelect = $<HTMLSelectElement>('#add-theme');
for (const t of THEMES) themeSelect.append(h('option', { value: t.id, text: t.label }));

function addLayer(layer: Omit<LayerState, 'id'>): void {
  const withId = { ...layer, id: newId() };
  state.layers.push(withId);
  state.selected = withId.id;
  renderLayers();
  renderEditor();
  renderArtPreview();
  changed();
}

const defaultWidth = (): number => {
  const span = fieldSpan(state);
  return Math.round(Math.min(span.width, span.height) * 0.55);
};

themeSelect.addEventListener('change', () => {
  const id = themeSelect.value;
  themeSelect.value = '';
  if (!id) return;
  addLayer({
    source: { kind: 'theme', id },
    bitmap: themeBitmap(id),
    width: defaultWidth(),
    rotation: 0,
    offset: [0, 0],
    mode: 'fill',
    solid: true,
  });
});

$('#add-text').addEventListener('click', () => {
  const text = 'CORN MAZE';
  addLayer({
    source: { kind: 'text', text },
    bitmap: textBitmap(text),
    width: Math.round(fieldSpan(state).width * 0.6),
    rotation: 0,
    offset: [0, 0],
    mode: 'fill',
    solid: true,
  });
});

$<HTMLInputElement>('#upload-art').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    let dataUrl = await fileToDataUrl(file);
    // Keep project files small: store a downscaled copy of large images.
    const img = await loadImage(dataUrl);
    const max = 1024;
    if ((img.naturalWidth || 0) > max || (img.naturalHeight || 0) > max || file.size > 1_500_000) {
      const scale = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
      const canvas = h('canvas', {
        width: Math.round((img.naturalWidth || max) * scale),
        height: Math.round((img.naturalHeight || max) * scale),
      });
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL('image/png');
      }
    }
    const source = {
      kind: 'image' as const,
      name: file.name,
      dataUrl,
      threshold: null,
      invert: false,
    };
    const bitmap = await bitmapFor(source);
    const ink = bitmap.data.reduce((s, v) => s + v, 0) / bitmap.data.length;
    addLayer({
      source,
      bitmap,
      width: defaultWidth(),
      rotation: 0,
      offset: [0, 0],
      mode: ink > 0.3 ? 'outline' : 'fill',
      solid: true,
    });
    toast(
      ink > 0.3
        ? 'Solid artwork detected: its edges will be mowed.'
        : 'Line art detected: its lines will be mowed.',
    );
  } catch (err) {
    toast((err as Error).message, 'error');
  }
});

// ---------------------------------------------------------------------------------------------
// Maze step

document.querySelectorAll<HTMLButtonElement>('#difficulty button').forEach((b) =>
  b.addEventListener('click', () => {
    state.difficulty = b.dataset.value as Difficulty;
    renderInputs();
    changed();
  }),
);

for (const [id, key] of [
  ['path-width', 'pathWidth'],
  ['mower-width', 'mowerWidth'],
  ['wall-width', 'wallWidth'],
] as const) {
  $<HTMLInputElement>(`#${id}`).addEventListener('change', (e) => {
    const v = fromDisplayLength(Number((e.target as HTMLInputElement).value), state.units);
    if (v >= 0.3 && v <= 15) {
      state[key] = v;
      changed();
    } else toast('That width is out of range.', 'error');
    renderInputs();
  });
}
$<HTMLInputElement>('#stations').addEventListener('change', (e) => {
  state.stations = Math.max(
    0,
    Math.min(40, Math.round(Number((e.target as HTMLInputElement).value) || 0)),
  );
  renderInputs();
  changed();
});
$<HTMLInputElement>('#seed').addEventListener('change', (e) => {
  state.seed = (e.target as HTMLInputElement).value.trim() || randomSeed();
  renderInputs();
  changed();
});
$('#reroll').addEventListener('click', () => {
  state.seed = randomSeed();
  renderInputs();
  changed();
});

for (const which of ['entrance', 'exit'] as const) {
  $(`#pick-${which}`).addEventListener('click', () => {
    if (!state.field) return toast('Trace a field first.');
    banner(`Click where the ${which} should be (near the field edge) · Esc cancels`);
    view.pickPoint(
      (p) => {
        banner(null);
        state[which] = p;
        renderInputs();
        changed();
      },
      () => banner(null),
    );
  });
}
$('#gates-auto').addEventListener('click', () => {
  state.entrance = null;
  state.exit = null;
  renderInputs();
  changed();
});

$('#generate').addEventListener('click', () => {
  designedFor = '';
  generate();
});
$<HTMLInputElement>('#auto-generate').addEventListener('change', (e) => {
  state.autoGenerate = (e.target as HTMLInputElement).checked;
  persist();
  if (state.autoGenerate) autoGenerate();
});

// ---------------------------------------------------------------------------------------------
// Checks step toggles

for (const [id, key] of [
  ['show-solution', 'showSolution'],
  ['show-stations', 'showStations'],
  ['show-art', 'showArt'],
] as const) {
  $<HTMLInputElement>(`#${id}`).addEventListener('change', (e) => {
    state[key] = (e.target as HTMLInputElement).checked;
    persist();
    renderDesign();
  });
}

// ---------------------------------------------------------------------------------------------
// Export step

for (const [id, key] of [
  ['title', 'title'],
  ['subtitle', 'subtitle'],
] as const) {
  $<HTMLInputElement>(`#${id}`).addEventListener('input', (e) => {
    state[key] = (e.target as HTMLInputElement).value;
    persist();
  });
}
$<HTMLSelectElement>('#paper').addEventListener('change', (e) => {
  state.paper = (e.target as HTMLSelectElement).value as AppState['paper'];
  persist();
});

function mapSvg(staff: boolean): string {
  if (!design) return '';
  return renderVisitorMap(design, {
    title: state.title || 'Corn Maze',
    subtitle: state.subtitle || 'Find your way through the corn!',
    units: state.units,
    paper: state.paper,
    showSolution: staff,
  });
}

async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await loadImage(url);
    const canvas = h('canvas', {
      width: img.naturalWidth * scale,
      height: img.naturalHeight * scale,
    });
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed.'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

function printSvg(svg: string): void {
  const landscape = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
  const wide = landscape ? Number(landscape[1]) > Number(landscape[2]) : true;
  const sizes: Record<AppState['paper'], [string, string]> = {
    letter: ['8.5in', '11in'],
    tabloid: ['11in', '17in'],
    a4: ['210mm', '297mm'],
    a3: ['297mm', '420mm'],
  };
  const [a, b] = sizes[state.paper];
  const frame = h('iframe', { title: 'Print preview', 'aria-hidden': 'true' });
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  frame.srcdoc = `<!doctype html><html><head><title>${state.title || 'Corn Maze'}</title><style>@page{size:${wide ? `${b} ${a}` : `${a} ${b}`};margin:0}html,body{margin:0}svg{display:block;width:100%;height:auto}</style></head><body>${svg}</body></html>`;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  document.body.append(frame);
}

document.querySelectorAll<HTMLButtonElement>('[data-export]').forEach((button) =>
  button.addEventListener('click', async () => {
    if (!design) return;
    const name = slug(state.title || 'corn-maze');
    try {
      switch (button.dataset.export) {
        case 'geojson':
          download(`${name}.geojson`, toGeoJSONString(design), 'application/geo+json');
          break;
        case 'kml':
          download(`${name}.kml`, toKML(design), 'application/vnd.google-earth.kml+xml');
          break;
        case 'shp':
          download(`${name}-shapefile.zip`, toShapefileZip(design) as BlobPart, 'application/zip');
          break;
        case 'csv':
          download(`${name}-cut-sheet.csv`, toCutSheetCSV(design), 'text/csv');
          break;
        case 'map-svg':
          download(`${name}-visitor-map.svg`, mapSvg(false), 'image/svg+xml');
          break;
        case 'map-png':
          download(`${name}-visitor-map.png`, await svgToPng(mapSvg(false)), 'image/png');
          break;
        case 'staff':
          download(`${name}-staff-map.svg`, mapSvg(true), 'image/svg+xml');
          break;
        case 'print':
          printSvg(mapSvg(false));
          break;
      }
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  }),
);

// ---------------------------------------------------------------------------------------------
// Project and top bar

document.querySelectorAll<HTMLButtonElement>('[data-units]').forEach((b) =>
  b.addEventListener('click', () => {
    state.units = b.dataset.units === 'metric' ? 'metric' : 'imperial';
    persist();
    renderAll();
  }),
);

document.querySelectorAll<HTMLButtonElement>('#basemap button').forEach((b) =>
  b.addEventListener('click', () => {
    state.basemap = b.dataset.value === 'plain' ? 'plain' : 'satellite';
    view.setBasemap(state.basemap);
    renderInputs();
    persist();
  }),
);

$('#save-project').addEventListener('click', () => {
  const text = toProjectFile(state);
  if (!text) return toast('Trace a field first.');
  download(`${slug(state.title || 'corn-maze')}.cornpath.json`, text, 'application/json');
});

$<HTMLInputElement>('#open-project').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    state = await fromProjectFile(await file.text(), state);
    design = null;
    designedFor = '';
    renderAll();
    renderArtPreview();
    if (state.field) view.fitTo(state.field.boundary);
    changed();
    toast(`Opened ${file.name}.`);
  } catch (err) {
    toast((err as Error).message, 'error');
  }
});

$('#new-project').addEventListener('click', () => {
  if (
    state.field &&
    !confirm('Start a new design? The current one will be cleared (save it first if you need it).')
  )
    return;
  clearLocal();
  const keep = { units: state.units, basemap: state.basemap };
  state = { ...defaultState(), ...keep };
  design = null;
  designedFor = '';
  view.cancelModes();
  renderAll();
  renderArtPreview();
});

$('#build-info').textContent =
  `Cornpath v${__APP_VERSION__} · build ${__BUILD_NUMBER__} (${__COMMIT__})`;
$('#build-info').title = `Built ${__BUILD_DATE__}`;

// ---------------------------------------------------------------------------------------------
// Start

renderAll();
renderArtPreview();
await view.ready;
if (state.field) {
  view.fitTo(state.field.boundary, false);
  changed();
}
// Expose a tiny hook for end-to-end tests and power users.
(window as unknown as { cornpath: unknown }).cornpath = {
  get design() {
    return design;
  },
  get state() {
    return state;
  },
};
