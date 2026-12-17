# Changelog

All notable changes to Cornpath are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). All packages share one version.

## [Unreleased]

## [1.0.0] - 2026-12-17

First public release.

### Added

- **`@cornpath/core`** — dependency-free TypeScript engine (MIT):
  - Planting grid aligned to the field's real rows: exact WGS84 local tangent plane, row spacing,
    heading (default: longest field edge), optional A-point, field holes.
  - Art from images (automatic Otsu tracing), seven built-in line-art themes and a single-stroke
    block font; `fill` and `outline` (with solid interior) mowing modes; placement by width,
    rotation and centre.
  - Art-aware maze generation: lattice of path blocks and corn walls, mower-connected art rooms,
    straight connectors, seeded growing-tree spanning tree, braiding, and automatic joining of art
    enclosed by other art. Easy, medium and hard profiles. Same seed, same maze.
  - Field-readiness checks: mower width everywhere, solvability proof at mower width, reachability,
    thin-wall warnings, with problem locations.
  - Clue stations at decision points along the solution with the correct compass direction.
  - Exports: GeoJSON (RFC 7946), KML 2.2, ESRI Shapefile ZIP (field, paths, row cuts, solution,
    points), CSV cut sheet with distances from the field edge, printable SVG visitor map and staff
    map with answer key, `.cornpath.json` project files.
  - Field import from GeoJSON and KML; PNG/PBM/PGM decoding for Node.
  - `cornpath` CLI covering every option, with a non-zero exit code when a check fails.
- **Web app** (AGPL-3.0): MapLibre satellite map, boundary tracing and vertex editing, coordinate
  search and geolocation, image upload with live threshold tracing, themes and text, art previews
  on the map, maze generation in a Web Worker with automatic regeneration, checks panel with
  problem markers, every export, print, project open/save, local autosave, imperial and metric
  units, build number in the footer.
- Tooling: npm workspaces, Vitest unit and property tests, Playwright end-to-end tests, ESLint,
  Prettier, CI (format, lint, typecheck, tests on Node 22 and 24, build, CLI smoke test, e2e),
  CodeQL, Dependabot, GitHub Pages deployment, tag-driven release workflow with build numbers,
  checksums and optional npm publishing.

[Unreleased]: https://github.com/lobojoel2003/Cornpath/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/lobojoel2003/Cornpath/releases/tag/v1.0.0
