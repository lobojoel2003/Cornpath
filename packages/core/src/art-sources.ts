import { rasterizeVector, trimBitmap, type Bitmap } from './bitmap.js';
import { textArt, type TextArtOptions } from './font.js';
import { getTheme } from './themes.js';

/** Rasterise a built-in theme to an ink bitmap (default 600 px wide). */
export function themeBitmap(id: string, pixelWidth = 600): Bitmap {
  return rasterizeVector(getTheme(id).art(), pixelWidth);
}

/** Rasterise text in the stroke font to an ink bitmap, trimmed to the ink. */
export function textBitmap(
  text: string,
  options: TextArtOptions & { pixelWidth?: number } = {},
): Bitmap {
  const art = textArt(text, options);
  return trimBitmap(
    rasterizeVector(art, options.pixelWidth ?? Math.max(200, Math.round(art.width * 12))),
  );
}
