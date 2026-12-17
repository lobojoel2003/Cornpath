/** Unit helpers. Cornpath works internally in meters. */
export const METERS_PER_FOOT = 0.3048;
export const METERS_PER_INCH = 0.0254;
export const SQUARE_METERS_PER_ACRE = 4046.8564224;
export const SQUARE_METERS_PER_HECTARE = 10_000;

export const feet = (ft: number): number => ft * METERS_PER_FOOT;
export const inches = (inch: number): number => inch * METERS_PER_INCH;
export const toFeet = (m: number): number => m / METERS_PER_FOOT;
export const toInches = (m: number): number => m / METERS_PER_INCH;
export const toAcres = (m2: number): number => m2 / SQUARE_METERS_PER_ACRE;
export const toHectares = (m2: number): number => m2 / SQUARE_METERS_PER_HECTARE;

/**
 * Parse a length such as "30in", "30\"", "8ft", "8'", "2.4m", "240cm" or a bare number (meters).
 * Returns meters, or NaN when the text cannot be parsed.
 */
export function parseLength(text: string): number {
  const m =
    /^\s*([0-9]*\.?[0-9]+)\s*(m|meters?|metres?|cm|mm|in|inch|inches|"|ft|feet|foot|'|yd|yards?)?\s*$/i.exec(
      text,
    );
  if (!m) return Number.NaN;
  const value = Number(m[1]);
  const unit = (m[2] ?? 'm').toLowerCase();
  switch (unit) {
    case 'cm':
      return value / 100;
    case 'mm':
      return value / 1000;
    case 'in':
    case 'inch':
    case 'inches':
    case '"':
      return inches(value);
    case 'ft':
    case 'feet':
    case 'foot':
    case "'":
      return feet(value);
    case 'yd':
    case 'yard':
    case 'yards':
      return feet(value * 3);
    default:
      return value;
  }
}

/** Human friendly length, e.g. "1.2 km" / "0.75 mi". */
export function formatLength(m: number, system: 'metric' | 'imperial' = 'metric'): string {
  if (system === 'imperial') {
    const ft = toFeet(m);
    if (ft >= 2640) return `${(ft / 5280).toFixed(2)} mi`;
    return `${Math.round(ft).toLocaleString('en-US')} ft`;
  }
  if (m >= 1000) return `${(m / 1000).toFixed(2)} km`;
  return `${Math.round(m).toLocaleString('en-US')} m`;
}

/** Human friendly area, e.g. "12.4 acres" / "5.02 ha". */
export function formatArea(m2: number, system: 'metric' | 'imperial' = 'metric'): string {
  if (system === 'imperial') return `${toAcres(m2).toFixed(1)} acres`;
  return `${toHectares(m2).toFixed(2)} ha`;
}
