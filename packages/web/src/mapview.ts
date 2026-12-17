import {
  type GeoJSONSource,
  type ImageSource,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type MapOptions,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { cutPolygons, getFrame, type Issue, type LonLat, type MazeDesign } from '@cornpath/core';

// MapLibre runs its own worker; point it at the copy Vite ships with the app.
setWorkerUrl(maplibreWorkerUrl);

const SATELLITE_TILES =
  import.meta.env.VITE_SATELLITE_TILES ||
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const SATELLITE_ATTRIBUTION =
  import.meta.env.VITE_SATELLITE_ATTRIBUTION ||
  'Imagery © <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>, Maxar, Earthstar Geographics, and the GIS User Community';

export interface ArtPreview {
  id: string;
  url: string;
  corners: LonLat[];
}

type Feature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>;
const collection = (features: Feature[] = []): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features,
});

const ring = (pts: LonLat[]): LonLat[] => (pts.length ? [...pts, pts[0] as LonLat] : []);

export class MapView {
  readonly map: MapLibreMap;
  readonly ready: Promise<void>;
  private scale: ScaleControl;
  private boundary: LonLat[] = [];
  private holes: LonLat[][] = [];
  private editable = false;
  private mode: 'idle' | 'trace' | 'pick' = 'idle';
  private trace: LonLat[] = [];
  private cursor: LonLat | null = null;
  private traceDone: ((pts: LonLat[]) => void) | null = null;
  private traceCancel: (() => void) | null = null;
  private pickDone: ((p: LonLat) => void) | null = null;
  private dragIndex = -1;
  private markers: Marker[] = [];
  private issueMarkers: Marker[] = [];
  private previews = new Map<string, ArtPreview>();
  private hasDesign = false;
  /** Called with the new boundary after a vertex is dragged, inserted or removed. */
  onBoundaryEdit: ((boundary: LonLat[]) => void) | null = null;

  constructor(container: HTMLElement, basemap: 'satellite' | 'plain') {
    const style: Exclude<MapOptions['style'], string | undefined> = {
      version: 8,
      sources: {
        satellite: {
          type: 'raster',
          tiles: [SATELLITE_TILES],
          tileSize: 256,
          maxzoom: 19,
          attribution: SATELLITE_ATTRIBUTION,
        },
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#e7e0ca' } },
        {
          id: 'satellite',
          type: 'raster',
          source: 'satellite',
          layout: { visibility: basemap === 'satellite' ? 'visible' : 'none' },
        },
      ],
    };
    this.map = new MapLibreMap({
      container,
      style,
      center: [-93.6, 41.9],
      zoom: 4.2,
      maxZoom: 21,
      attributionControl: { compact: true },
    });
    this.map.addControl(new NavigationControl({ visualizePitch: false }), 'top-right');
    this.scale = new ScaleControl({ unit: 'imperial', maxWidth: 140 });
    this.map.addControl(this.scale, 'bottom-right');
    this.ready = new Promise((resolve) => this.map.once('load', () => resolve()));
    this.ready.then(() => this.setupLayers());
  }

  private setupLayers(): void {
    const m = this.map;
    for (const id of ['field', 'paths', 'solution', 'draw', 'vertices', 'midpoints']) {
      m.addSource(id, { type: 'geojson', data: collection() });
    }
    m.addLayer({
      id: 'field-fill',
      type: 'fill',
      source: 'field',
      paint: { 'fill-color': '#f3c96b', 'fill-opacity': 0.12 },
    });
    m.addLayer({
      id: 'paths-fill',
      type: 'fill',
      source: 'paths',
      paint: { 'fill-color': '#ecd9ab', 'fill-opacity': 0.96 },
    });
    m.addLayer({
      id: 'field-line',
      type: 'line',
      source: 'field',
      paint: { 'line-color': '#f3c96b', 'line-width': 2.5 },
    });
    m.addLayer({
      id: 'solution-line',
      type: 'line',
      source: 'solution',
      layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
      paint: { 'line-color': '#d62828', 'line-width': 3, 'line-dasharray': [2, 1.5] },
    });
    m.addLayer({
      id: 'draw-line',
      type: 'line',
      source: 'draw',
      filter: ['==', '$type', 'LineString'],
      paint: { 'line-color': '#ffd166', 'line-width': 2.5, 'line-dasharray': [2, 1] },
    });
    m.addLayer({
      id: 'draw-points',
      type: 'circle',
      source: 'draw',
      filter: ['==', '$type', 'Point'],
      paint: {
        'circle-radius': 5,
        'circle-color': '#ffd166',
        'circle-stroke-color': '#1f4d24',
        'circle-stroke-width': 2,
      },
    });
    m.addLayer({
      id: 'midpoints',
      type: 'circle',
      source: 'midpoints',
      paint: {
        'circle-radius': 4,
        'circle-color': '#fffdf7',
        'circle-opacity': 0.8,
        'circle-stroke-color': '#1f4d24',
        'circle-stroke-width': 1.5,
      },
    });
    m.addLayer({
      id: 'vertices',
      type: 'circle',
      source: 'vertices',
      paint: {
        'circle-radius': 6,
        'circle-color': '#f3c96b',
        'circle-stroke-color': '#1f4d24',
        'circle-stroke-width': 2,
      },
    });
    this.bindEvents();
    this.renderField();
  }

  private bindEvents(): void {
    const m = this.map;
    m.on('click', (e) => {
      const p: LonLat = [e.lngLat.lng, e.lngLat.lat];
      if (this.mode === 'pick') {
        const done = this.pickDone;
        this.endModes();
        done?.(p);
      } else if (this.mode === 'trace') {
        if (this.trace.length >= 3) {
          const first = m.project(this.trace[0] as [number, number]);
          if (Math.hypot(first.x - e.point.x, first.y - e.point.y) < 12) {
            this.finishTrace();
            return;
          }
        }
        this.trace.push(p);
        this.renderDraw();
      }
    });
    m.on('dblclick', (e) => {
      if (this.mode !== 'trace') return;
      e.preventDefault();
      // The double click already added two points; drop the duplicate.
      if (this.trace.length > 1) this.trace.pop();
      this.finishTrace();
    });
    m.on('mousemove', (e) => {
      if (this.mode === 'trace') {
        this.cursor = [e.lngLat.lng, e.lngLat.lat];
        this.renderDraw();
      } else if (this.dragIndex >= 0) {
        this.boundary[this.dragIndex] = [e.lngLat.lng, e.lngLat.lat];
        this.renderField();
      }
    });
    const startDrag = (index: number): void => {
      this.dragIndex = index;
      m.dragPan.disable();
      m.getCanvas().style.cursor = 'grabbing';
    };
    m.on('mousedown', 'vertices', (e) => {
      if (!this.editable || this.mode !== 'idle') return;
      e.preventDefault();
      startDrag(Number(e.features?.[0]?.properties?.index ?? -1));
    });
    m.on('mousedown', 'midpoints', (e) => {
      if (!this.editable || this.mode !== 'idle') return;
      e.preventDefault();
      const index = Number(e.features?.[0]?.properties?.index ?? -1);
      if (index < 0) return;
      this.boundary.splice(index + 1, 0, [e.lngLat.lng, e.lngLat.lat]);
      startDrag(index + 1);
    });
    m.on('contextmenu', 'vertices', (e) => {
      if (!this.editable || this.boundary.length <= 3) return;
      e.preventDefault();
      this.boundary.splice(Number(e.features?.[0]?.properties?.index ?? -1), 1);
      this.renderField();
      this.onBoundaryEdit?.(this.boundary.slice());
    });
    m.on('mouseup', () => {
      if (this.dragIndex < 0) return;
      this.dragIndex = -1;
      m.dragPan.enable();
      m.getCanvas().style.cursor = '';
      this.onBoundaryEdit?.(this.boundary.slice());
    });
    for (const layer of ['vertices', 'midpoints']) {
      m.on('mouseenter', layer, () => {
        if (this.editable && this.mode === 'idle') m.getCanvas().style.cursor = 'grab';
      });
      m.on('mouseleave', layer, () => {
        if (this.dragIndex < 0) m.getCanvas().style.cursor = '';
      });
    }
    window.addEventListener('keydown', (e) => {
      if (this.mode === 'idle' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') {
        const cancel = this.traceCancel;
        this.endModes();
        cancel?.();
      } else if (e.key === 'Enter' && this.mode === 'trace') this.finishTrace();
      else if (e.key === 'Backspace' && this.mode === 'trace') {
        this.trace.pop();
        this.renderDraw();
      }
    });
  }

  private finishTrace(): void {
    if (this.trace.length < 3) return;
    const pts = this.trace.slice();
    const done = this.traceDone;
    this.endModes();
    done?.(pts);
  }

  private endModes(): void {
    this.mode = 'idle';
    this.trace = [];
    this.cursor = null;
    this.traceDone = null;
    this.traceCancel = null;
    this.pickDone = null;
    this.map.doubleClickZoom.enable();
    this.map.getContainer().parentElement?.classList.remove('picking');
    this.renderDraw();
    this.renderField();
  }

  /** Let the user click out a boundary. */
  startTrace(done: (pts: LonLat[]) => void, cancel: () => void): void {
    this.endModes();
    this.mode = 'trace';
    this.traceDone = done;
    this.traceCancel = cancel;
    this.map.doubleClickZoom.disable();
    this.map.getContainer().parentElement?.classList.add('picking');
    this.renderField();
  }

  /** Wait for one click on the map. */
  pickPoint(done: (p: LonLat) => void, cancel: () => void): void {
    this.endModes();
    this.mode = 'pick';
    this.pickDone = done;
    this.traceCancel = cancel;
    this.map.getContainer().parentElement?.classList.add('picking');
  }

  cancelModes(): void {
    this.endModes();
  }

  get busy(): boolean {
    return this.mode !== 'idle';
  }

  setBasemap(kind: 'satellite' | 'plain'): void {
    this.ready.then(() =>
      this.map.setLayoutProperty(
        'satellite',
        'visibility',
        kind === 'satellite' ? 'visible' : 'none',
      ),
    );
  }

  setUnits(units: 'imperial' | 'metric'): void {
    this.scale.setUnit(units);
  }

  setField(boundary: LonLat[] | null, holes: LonLat[][] = [], editable = true): void {
    this.boundary = boundary ? boundary.slice() : [];
    this.holes = holes;
    this.editable = editable;
    this.ready.then(() => this.renderField());
  }

  private renderField(): void {
    const field = this.map.getSource<GeoJSONSource>('field');
    if (!field) return;
    const b = this.boundary;
    field.setData(
      collection(
        b.length >= 3
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'Polygon', coordinates: [ring(b), ...this.holes.map(ring)] },
              },
            ]
          : [],
      ),
    );
    const showHandles = this.editable && this.mode === 'idle' && b.length >= 3;
    this.map.getSource<GeoJSONSource>('vertices')?.setData(
      collection(
        showHandles
          ? b.map((p, index) => ({
              type: 'Feature',
              properties: { index },
              geometry: { type: 'Point', coordinates: p },
            }))
          : [],
      ),
    );
    this.map.getSource<GeoJSONSource>('midpoints')?.setData(
      collection(
        showHandles
          ? b.map((p, index) => {
              const q = b[(index + 1) % b.length] as LonLat;
              return {
                type: 'Feature',
                properties: { index },
                geometry: { type: 'Point', coordinates: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] },
              };
            })
          : [],
      ),
    );
  }

  private renderDraw(): void {
    const src = this.map.getSource<GeoJSONSource>('draw');
    if (!src) return;
    const pts = this.cursor ? [...this.trace, this.cursor] : this.trace;
    const features: Feature[] = this.trace.map((p) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: p },
    }));
    if (pts.length >= 2)
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: pts },
      });
    src.setData(collection(features));
  }

  fitTo(points: LonLat[], animate = true): void {
    if (!points.length) return;
    const bounds = new LngLatBounds(points[0] as [number, number], points[0] as [number, number]);
    for (const p of points) bounds.extend(p as [number, number]);
    this.map.fitBounds(bounds, { padding: 60, duration: animate ? 900 : 0, maxZoom: 18.5 });
  }

  flyTo(p: LonLat, zoom = 16): void {
    this.map.flyTo({ center: p as [number, number], zoom });
  }

  /** Show the maze (or clear it with null). */
  setDesign(design: MazeDesign | null, options: { solution: boolean; stations: boolean }): void {
    this.ready.then(() => {
      const m = this.map;
      this.hasDesign = !!design;
      for (const marker of this.markers) marker.remove();
      this.markers = [];
      m.setPaintProperty('field-fill', 'fill-color', design ? '#3f7d3a' : '#f3c96b');
      m.setPaintProperty('field-fill', 'fill-opacity', design ? 0.82 : 0.12);
      m.setPaintProperty('field-line', 'line-color', design ? '#23491f' : '#f3c96b');
      const paths = m.getSource<GeoJSONSource>('paths');
      const solution = m.getSource<GeoJSONSource>('solution');
      if (!design) {
        paths?.setData(collection());
        solution?.setData(collection());
        return;
      }
      paths?.setData(
        collection(
          cutPolygons(design, { aprons: true }).map((poly) => ({
            type: 'Feature',
            properties: {},
            geometry: { type: 'Polygon', coordinates: poly },
          })),
        ),
      );
      solution?.setData(
        collection(
          design.solution
            ? [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'LineString', coordinates: design.solution.path },
                },
              ]
            : [],
        ),
      );
      m.setLayoutProperty('solution-line', 'visibility', options.solution ? 'visible' : 'none');
      for (const [kind, gate] of [
        ['entrance', design.entrance],
        ['exit', design.exit],
      ] as const) {
        if (!gate) continue;
        const el = document.createElement('div');
        el.className = `marker-gate ${kind}`;
        el.textContent = kind === 'entrance' ? 'ENTER' : 'EXIT';
        el.title = kind === 'entrance' ? 'Entrance' : 'Exit';
        this.markers.push(
          new Marker({ element: el }).setLngLat(gate.position as [number, number]).addTo(m),
        );
      }
      if (options.stations) {
        const frame = getFrame(design);
        for (const s of design.stations) {
          const el = document.createElement('div');
          el.className = 'marker-station';
          el.textContent = String(s.number);
          el.title = `Clue station ${s.number}: the right way is ${s.direction}`;
          this.markers.push(
            new Marker({ element: el })
              .setLngLat(frame.toLonLat(s.grid[0], s.grid[1]) as [number, number])
              .addTo(m),
          );
        }
      }
    });
  }

  /** Mark problem spots: errors always, warnings only when asked to highlight them. */
  showIssues(issues: Issue[]): void {
    for (const marker of this.issueMarkers) marker.remove();
    this.issueMarkers = [];
    for (const issue of issues) {
      for (const p of issue.where) {
        const el = document.createElement('div');
        el.className = `marker-issue ${issue.severity === 'warning' ? 'warn' : ''}`;
        el.title = issue.message;
        this.issueMarkers.push(
          new Marker({ element: el }).setLngLat(p as [number, number]).addTo(this.map),
        );
      }
    }
  }

  /** Show translucent art overlays where each layer will be placed. */
  setArtPreviews(previews: ArtPreview[], visible: boolean): void {
    this.ready.then(() => {
      const m = this.map;
      const keep = new Set(previews.map((p) => p.id));
      for (const id of [...this.previews.keys()]) {
        if (!keep.has(id) || !visible) {
          if (m.getLayer(`art-${id}`)) m.removeLayer(`art-${id}`);
          if (m.getSource(`art-${id}`)) m.removeSource(`art-${id}`);
          this.previews.delete(id);
        }
      }
      if (!visible) return;
      for (const p of previews) {
        const coordinates = p.corners.map((c) => [c[0], c[1]]) as [
          [number, number],
          [number, number],
          [number, number],
          [number, number],
        ];
        const existing = m.getSource<ImageSource>(`art-${p.id}`);
        const prev = this.previews.get(p.id);
        if (existing && prev) {
          if (prev.url !== p.url) existing.updateImage({ url: p.url, coordinates });
          else existing.setCoordinates(coordinates);
        } else {
          m.addSource(`art-${p.id}`, { type: 'image', url: p.url, coordinates });
          m.addLayer(
            {
              id: `art-${p.id}`,
              type: 'raster',
              source: `art-${p.id}`,
              paint: { 'raster-opacity': 0.75, 'raster-fade-duration': 0 },
            },
            'field-line',
          );
        }
        this.previews.set(p.id, p);
      }
      for (const id of this.previews.keys()) {
        m.setPaintProperty(`art-${id}`, 'raster-opacity', this.hasDesign ? 0.45 : 0.8);
      }
    });
  }
}
