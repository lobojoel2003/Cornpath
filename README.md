<p align="center">
  <img src="docs/images/logo.svg" alt="Cornpath logo" width="96" height="96">
</p>

<h1 align="center">Cornpath</h1>

<p align="center">
  <b>Corn maze design on the real planting grid.</b><br>
  Turn a drawing or theme into a solvable maze laid on your field's actual rows, check it fits the mower, and export it to any GPS.
</p>

<p align="center">
  <a href="https://github.com/lobojoel2003/Cornpath/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/lobojoel2003/Cornpath/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/lobojoel2003/Cornpath/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/lobojoel2003/Cornpath?color=2f6b2f"></a>
  <a href="packages/core/LICENSE"><img alt="Core: MIT" src="https://img.shields.io/badge/core-MIT-e0a526"></a>
  <a href="LICENSE"><img alt="App: AGPL-3.0" src="https://img.shields.io/badge/app-AGPL--3.0-a0522d"></a>
  <img alt="Node 22+" src="https://img.shields.io/badge/node-%E2%89%A522.12-1f4d24">
</p>

<p align="center">
  <img src="docs/images/visitor-map.png" alt="Printable visitor map of a 13.5-acre corn maze with a pumpkin and HARVEST 2026 mowed into it, entrance, exit and six numbered clue stations" width="880">
</p>

---

## Why

Fall corn mazes bring paying visitors to small farms, but designing one means graph paper, a hired design firm, or tractor GPS software tied to one brand.

- By 2013 there were more than 400 consultant-designed corn mazes in the U.S., plus hundreds built by farmers themselves, and one design firm charged **$2,500 to $6,000 a maze** ([Fast Company](https://fastcompany.com/40486336/inside-the-surprisingly-high-tech-world-of-corn-mazes)).
- A Purdue agronomist says that even with GPS it is _"a pretty labor-intensive process"_ of walking the pattern and marking cuts ([Purdue](https://ag.purdue.edu/news/2021/10/how-farmers-design-corn-mazes.html)).
- Trimble Ag Desktop can georeference a maze image for Trimble handhelds, but the farmer still draws the maze and needs Trimble's plan and hardware ([Trimble](https://ww2.agriculture.trimble.com/support-article/create-corn-maze)). Rutgers offers a corn maze tool that is a budget worksheet only ([Rutgers](https://agritourism.rutgers.edu/corn_maze/corn_maze_tool.html)). Maze generators on GitHub, such as [semibran/maze](https://github.com/semibran/maze), make abstract grids, not field-ready paths.

**Cornpath** closes that gap for the farmer who wants to design their own maze: it works on the field's real rows, refuses to hand you a maze it cannot prove, and writes files any GPS or a person with a measuring wheel can follow.

## What it does

<p align="center">
  <img src="docs/images/pipeline.png" alt="Four panels: art placed on the field; a close-up of planted rows with cuts; the finished maze; the maze with its solution and clue stations" width="100%">
</p>

1. **Trace the field** on a satellite map (or import a GeoJSON/KML boundary) and set the row spacing. Rows follow the longest field edge by default, or an A-point and heading you give.
2. **Add art**: upload a logo or sketch (traced automatically), pick a built-in theme (pumpkin, sunflower, tractor, barn, ear of corn, star, heart), or type text in a maze-friendly block font.
3. **Cornpath carves paths that follow the art**, widened to a mower-ready width and aligned to whole planted rows, and **fills the rest with a maze** of the difficulty you choose.
4. **It checks the design before you cut**:
   - ✔ **every path is wide enough for the mower** (a mower-sized box must sweep every mowed cell);
   - ✔ **the maze can be solved** — a mower-wide route from entrance to exit is found and drawn;
   - ✔ **every path can be reached** from the entrance, and art enclosed by other art gets its own short connector;
   - ! **thin corn walls** between two paths are flagged so you know where visitors could see through.
5. **It places clue stations** at decision points along the solution, evenly spread, each recording which way is correct — ready for trivia boards.
6. **It exports** a GeoJSON, KML or Shapefile cut file, a row-by-row cut sheet, and a **printable visitor map** in the same art (plus a staff copy with the solution and answer key).

The same seed and inputs always give the same maze, so a design can be shared, saved and re-created exactly.

## The web app

<p align="center">
  <img src="docs/images/app.png" alt="Cornpath web app: design steps on the left, the generated maze on the field map on the right" width="100%">
</p>

Everything runs in your browser — the field, the art and the maze never leave your computer. Designs are saved locally as you work and can be saved to a `.cornpath.json` project file.

- **Use it online:** <https://lobojoel2003.github.io/Cornpath/> (deployed from `main` by CI when GitHub Pages is enabled)
- **Or download it:** every [release](https://github.com/lobojoel2003/Cornpath/releases/latest) has `cornpath-web-<version>.zip` — unzip it and serve the folder with any static web server.
- **Or run it from source:**

```bash
npm ci
```

```bash
npm run dev
```

Satellite imagery comes from Esri World Imagery. To use your own tile server, set `VITE_SATELLITE_TILES` (an XYZ URL template) and `VITE_SATELLITE_ATTRIBUTION` when building. The _Plain_ basemap needs no network at all.

## Difficulty

<p align="center">
  <img src="docs/images/difficulty.png" alt="The same field as an easy, medium and hard maze, with the solution drawn in red" width="100%">
</p>

| Level  | How it is built                                                                    |
| ------ | ---------------------------------------------------------------------------------- |
| Easy   | Short branches, about 45% of dead ends opened into loops, exit about halfway along |
| Medium | Mixed corridors, some loops, fewer entries into each piece of art                  |
| Hard   | Long winding corridors, a perfect maze (no loops), exit at the farthest point      |

## Exports

| File                       | What's inside                                                                                                           | Use it with                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `maze.geojson`             | Field, mowed-path polygons, one line per row cut, solution, entrance, exit, clue stations (RFC 7946, WGS84)             | QGIS, ArcGIS, web maps, most GPS desktop software                  |
| `maze.kml`                 | The same layers in folders, styled                                                                                      | Google Earth, phones, many field apps                              |
| `maze-shapefile.zip`       | `cornpath_field`, `cornpath_paths`, `cornpath_row_cuts`, `cornpath_solution`, `cornpath_points` (`.shp .shx .dbf .prj`) | Farm GPS displays and precision-ag software that import shapefiles |
| `cut-sheet.csv`            | Every mowing pass: row number, start/end distance from the field edge (m and ft) and GPS end points                     | Marking cuts by hand with flags and a measuring wheel              |
| `visitor-map.svg` / `.png` | Print-ready map with the maze, entrance, exit, clue stations, scale bar and north arrow                                 | Handing out at the gate, signs, social media                       |
| `staff-map.svg`            | Visitor map plus the solution and the clue-station answer key                                                           | Staff, rescue walks                                                |
| `design.cornpath.json`     | The design inputs, including the art, so the exact maze can be re-created                                               | Re-opening in the web app or CLI                                   |

See [docs/field-guide.md](docs/field-guide.md) for how to take a design into the field.

## Command line

The `cornpath` CLI ships with the library and does everything the web app does, without a browser:

```bash
npx cornpath generate --field examples/field-iowa.geojson --theme pumpkin --text "HARVEST 2026" --difficulty hard --seed fall-2026 --out maze/
```

```text
cornpath 1.0.0 · seed fall-2026 · hard · 184 ms
  field      13.5 acres, 297 rows, 48.2% mowed
  trails     7.14 mi · solution 0.94 mi · 254 dead ends
  ✔ solvable at mower width
  ✔ every path fits a 1.52 m (5.0 ft) mower
  ✔ every path reachable from the entrance
  ! 65 spot(s) where the corn between two paths is thinner than 7.5 ft (usually inside the art)
  6 clue stations · 6916 row cuts
  → maze/maze.geojson
  → maze/maze.kml
  → maze/maze-shapefile.zip
  …
```

Useful options: `--row-spacing 30in`, `--heading 90`, `--ab-point LON,LAT`, `--art logo.png --art-width 120m --art-mode outline`, `--path-width 8ft`, `--mower-width 6ft`, `--wall-width 7.5ft`, `--stations 8`, `--entrance LON,LAT`, `--units metric`, `--paper tabloid`. Run `cornpath --help` for all of them. The exit code is `2` when a check fails, so it can gate a script.

## Library

`@cornpath/core` is a dependency-free TypeScript library (MIT) that runs in browsers, workers and Node:

```ts
import {
  designMaze,
  inches,
  themeBitmap,
  textBitmap,
  toGeoJSON,
  renderVisitorMap,
} from '@cornpath/core';

const design = designMaze({
  title: 'Prairie Sky Corn Maze',
  field: {
    boundary: [
      [-93.70412, 42.00981],
      [-93.70118, 42.00986],
      [-93.70109, 42.00838],
      [-93.70152, 42.00782],
      [-93.70407, 42.00777],
    ],
  },
  rows: { spacing: inches(30) },
  art: [
    { bitmap: themeBitmap('pumpkin'), width: 118 },
    { bitmap: textBitmap('HARVEST 2026'), width: 150, center: [-93.70262, 42.00805] },
  ],
  maze: { difficulty: 'medium', seed: 'prairie-sky', clueStations: 6 },
});

design.checks.passed; // true
design.stats.solutionLength; // meters
const cutFile = toGeoJSON(design);
const poster = renderVisitorMap(design, { paper: 'tabloid' });
```

See [packages/core/README.md](packages/core/README.md) for the API and [docs/how-it-works.md](docs/how-it-works.md) for the algorithm.

## How it works, briefly

- **Planting grid.** The field is projected into a local tangent plane (exact WGS84 Earth-centred maths, sub-millimetre round trip). Columns of the grid sit on planted rows; a mowed cell means "cut this row here". Paths and walls are whole numbers of rows.
- **Art.** Pictures are traced to ink, sampled onto the grid with area sampling, widened to path width with a square brush and cleaned with a morphological opening so every art cell is mower-wide.
- **Maze.** Path blocks sit on a lattice separated by corn walls. Each piece of art a mower can cross becomes one room of the maze graph, joined to the lattice by short straight cuts. A seeded growing-tree spanning tree makes a perfect maze; braiding adds loops for easier levels. Every cut stays at least a wall width from cuts it is not meant to join.
- **Proof.** A breadth-first search moves a mower-sized box cell by cell (including diagonally) through mowed cells only, from the entrance apron to the exit apron. The route it finds is the solution; if none exists, the design fails.

## Project layout

```text
packages/
  core/   @cornpath/core — engine, exports and CLI (TypeScript, MIT)
  web/    @cornpath/web  — MapLibre web app with image tracer (AGPL-3.0)
examples/ sample field
docs/     guides and README images (regenerate with `npm run docs:images -- --app`)
scripts/  build info, version bump, release notes, docs renderer
```

## Development

| Command                           | What it does                                       |
| --------------------------------- | -------------------------------------------------- |
| `npm ci`                          | Install everything (npm workspaces)                |
| `npm run dev`                     | Web app with hot reload on <http://localhost:5173> |
| `npm test`                        | Core and web unit tests (Vitest)                   |
| `npm run test:coverage`           | Core tests with coverage                           |
| `npm run test:e2e`                | Playwright end-to-end tests of the web app         |
| `npm run lint` / `npm run format` | ESLint / Prettier                                  |
| `npm run typecheck`               | TypeScript, all packages                           |
| `npm run verify`                  | Everything CI checks, then a production build      |
| `npm run docs:images -- --app`    | Re-render the README images from the real engine   |

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Versions, builds and releases

- Cornpath follows [Semantic Versioning](https://semver.org). All packages share one version, bumped together with `npm run version:bump -- patch|minor|major` (see [docs/releasing.md](docs/releasing.md)).
- Every CI run has a **build number** (the GitHub Actions run number). The full build id — `1.0.0+build.<n>.<commit>` — is shown in the web app footer, in CI summaries and in release notes.
- Pushing a `vX.Y.Z` tag runs the [release workflow](.github/workflows/release.yml): it verifies the tag matches the code and changelog, runs every check, builds, and publishes a GitHub release with the web app zip, the library tarball, sample outputs and SHA-256 checksums. When an `NPM_TOKEN` secret is set it also publishes `@cornpath/core` to npm with provenance.
- Changes are recorded in [CHANGELOG.md](CHANGELOG.md).

## Safety

A corn maze is a place where people get lost on purpose. Cornpath helps with the layout, but you are responsible for the site: keep emergency access lanes, follow local fire and safety rules, staff the maze, and walk the cut paths before opening. Check the cut file against the field before mowing; GPS accuracy, planter drift and row-end turns vary from field to field.

## License

- `packages/core` (the engine, exports and CLI) — [MIT](packages/core/LICENSE), so it can be used anywhere, including in commercial farm software.
- The web app and everything else in this repository — [GNU AGPL-3.0](LICENSE). If you run a modified version as a service, share your changes.

Map imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community. Map rendering by [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause).
