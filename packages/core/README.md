# @cornpath/core

Corn maze engine for the real planting grid: lays art-aware, **provably solvable**, mower-ready
mazes on a field's actual rows and exports GeoJSON, KML, Shapefile, a row-by-row cut sheet and a
printable visitor map. No runtime dependencies; runs in browsers, Web Workers and Node 22+.

Part of [Cornpath](https://github.com/lobojoel2003/Cornpath). MIT licensed.

```bash
npm install @cornpath/core
```

## Quick start

```ts
import {
  designMaze,
  inches,
  feet,
  themeBitmap,
  textBitmap,
  toGeoJSON,
  toKML,
  toShapefileZip,
  toCutSheetCSV,
  renderVisitorMap,
} from '@cornpath/core';

const design = designMaze({
  title: 'Prairie Sky Corn Maze',
  field: { boundary }, // [lon, lat][] — open or closed ring; optional `holes`
  rows: { spacing: inches(30) }, // optional: heading (deg), origin (A point), alongStep
  art: [
    { bitmap: themeBitmap('pumpkin'), width: 118 }, // meters; optional center, rotation, mode
    { bitmap: textBitmap('HARVEST 2026'), width: 150, center: [-93.70262, 42.00805] },
  ],
  maze: {
    difficulty: 'medium', // 'easy' | 'medium' | 'hard'
    seed: 'prairie-sky', // same inputs + seed = same maze
    pathWidth: feet(7),
    mowerWidth: feet(5),
    wallWidth: feet(7.5),
    clueStations: 6,
  },
});

if (!design.checks.passed) console.warn(design.checks.issues);

const geojson = toGeoJSON(design); // FeatureCollection, RFC 7946
const kml = toKML(design); // string
const shp = toShapefileZip(design); // Uint8Array (ZIP)
const csv = toCutSheetCSV(design); // string
const svg = renderVisitorMap(design, { paper: 'letter', units: 'imperial' });
const staff = renderVisitorMap(design, { showSolution: true });
```

### Art from your own image

```ts
import { bitmapFromRGBA } from '@cornpath/core';

// Browser: draw the image on a canvas first.
const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
const bitmap = bitmapFromRGBA(data, width, height); // automatic threshold; or { threshold, invert }
```

In Node, use the PNG/PBM/PGM reader:

```ts
import { readArtImage } from '@cornpath/core/node';
const bitmap = await readArtImage('logo.png');
```

## What you get back

`designMaze` returns plain data (safe to `postMessage` from a worker):

| Field              | Contents                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `checks`           | `passed`, `solvable`, `mowerWidthOk`, `allReachable`, widths, and `issues` with locations  |
| `stats`            | field/cut area, trail length, solution length, dead ends, decisions, row cuts, …           |
| `solution`         | centre line of the solution in lon/lat and its length                                      |
| `stations`         | clue stations with position, distance along the solution and the correct compass direction |
| `entrance`, `exit` | where the gates meet the field edge, and their headings                                    |
| `cells`            | the planting-grid raster (`CELL.OUTSIDE`, `CORN`, `PATH`, `APRON`)                         |
| `grid`, `options`  | grid size and orientation, and the resolved widths in meters and rows                      |

`getFrame(design)` rebuilds the planting grid for coordinate conversions.

## CLI

```bash
npx cornpath generate --field field.geojson --theme pumpkin --text "HARVEST 2026" --out maze/
```

Run `npx cornpath --help` for every option.

## More

- [How it works](https://github.com/lobojoel2003/Cornpath/blob/main/docs/how-it-works.md)
- [From design to field](https://github.com/lobojoel2003/Cornpath/blob/main/docs/field-guide.md)
- [Changelog](https://github.com/lobojoel2003/Cornpath/blob/main/CHANGELOG.md)
