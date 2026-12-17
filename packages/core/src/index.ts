/**
 * @cornpath/core — corn maze design on the real planting grid.
 *
 * ```ts
 * import { designMaze, themeBitmap, toGeoJSON, feet, inches } from '@cornpath/core';
 * const design = designMaze({
 *   field: { boundary },
 *   rows: { spacing: inches(30) },
 *   art: [{ bitmap: themeBitmap('pumpkin'), width: 120 }],
 *   maze: { difficulty: 'medium', seed: 'harvest-2026' },
 * });
 * ```
 */
export { VERSION } from './version.js';
export * from './units.js';
export { createRng, hashSeed, randomSeed, type Rng } from './rng.js';
export {
  LocalFrame,
  bearingOf,
  compassOf,
  estimateRowHeading,
  lonLatArea,
  signedArea,
  closeRing,
  openRing,
  pointInRings,
  type Compass,
  type LonLat,
  type Vec2,
} from './geo.js';
export {
  GridFrame,
  CELL,
  MAX_GRID_CELLS,
  rasterizeRings,
  type CellState,
  type FieldSpec,
  type RowSpec,
} from './grid.js';
export {
  bitmapFromGray,
  bitmapFromRGBA,
  grayscaleFromRGBA,
  otsuThreshold,
  rasterizeVector,
  trimBitmap,
  encodeBitmap,
  decodeBitmap,
  bytesToBase64,
  base64ToBytes,
  type Bitmap,
  type Point,
  type Shape,
  type TraceOptions,
  type VectorArt,
} from './bitmap.js';
export { GLYPHS, textArt, isTextSupported, type TextArtOptions } from './font.js';
export { THEMES, getTheme, type Theme } from './themes.js';
export { artCorners, buildArtMasks, inkOnGrid, type ArtLayer, type ArtMasks } from './art.js';
export {
  DIFFICULTY,
  generateMaze,
  type Difficulty,
  type DifficultyProfile,
  type MazeGenResult,
} from './maze.js';
export { thinWalls, type CheckReport, type Issue, type IssueCode } from './checks.js';
export { placeClueStations, type ClueStation } from './clues.js';
export { traceRegions, rowCuts, type GridPolygon, type RowCut } from './vectorize.js';
export {
  designMaze,
  getFrame,
  resolveOptions,
  gateDirection,
  type DesignInput,
  type GateInfo,
  type MazeDesign,
  type MazeOptions,
  type MazeStats,
  type ResolvedOptions,
} from './design.js';
export * from './art-sources.js';
export {
  toGeoJSON,
  toGeoJSONString,
  type Feature,
  type FeatureCollection,
  type GeoJSONOptions,
} from './export/geojson.js';
export { toKML, escapeXml, type KMLOptions } from './export/kml.js';
export {
  toShapefileZip,
  shapefileLayers,
  shapefileEntries,
  encodeShp,
  encodeDbf,
  WGS84_PRJ,
  type DbfField,
  type ShapeLayer,
  type ShapeType,
} from './export/shapefile.js';
export { zip, crc32, type ZipEntry } from './export/zip.js';
export { toCutSheetCSV } from './export/csv.js';
export { renderVisitorMap, MAP_COLORS, type Paper, type VisitorMapOptions } from './export/svg.js';
export {
  cutPolygons,
  fieldPolygon,
  rowCutSheet,
  type RowCutLine,
  type RowCutSheet,
} from './export/geometry.js';
export {
  serializeProject,
  parseProject,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  type ProjectFile,
} from './export/project.js';
export { parseFieldFile } from './import.js';
