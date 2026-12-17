import type { ArtLayer } from '../art.js';
import { decodeBitmap, encodeBitmap } from '../bitmap.js';
import type { DesignInput } from '../design.js';
import { VERSION } from '../version.js';

/** File format identifier of saved Cornpath projects (.cornpath.json). */
export const PROJECT_FORMAT = 'cornpath-project';
export const PROJECT_VERSION = 1;

interface StoredLayer extends Omit<ArtLayer, 'bitmap'> {
  bitmap: string;
  /** Optional free-form label, e.g. the source file name or theme. */
  label?: string;
}

export interface ProjectFile {
  format: typeof PROJECT_FORMAT;
  version: number;
  generator: string;
  savedAt: string;
  design: Omit<DesignInput, 'art'> & { art: StoredLayer[] };
}

/** Serialise a design input (with its art bitmaps) to a project file. */
export function serializeProject(
  input: DesignInput & { art?: (ArtLayer & { label?: string })[] },
): string {
  const file: ProjectFile = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    generator: `cornpath ${VERSION}`,
    savedAt: new Date().toISOString(),
    design: {
      ...input,
      art: (input.art ?? []).map((layer) => ({ ...layer, bitmap: encodeBitmap(layer.bitmap) })),
    },
  };
  return JSON.stringify(file, null, 2);
}

/** Parse and validate a project file. */
export function parseProject(
  text: string,
): DesignInput & { art: (ArtLayer & { label?: string })[] } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Not a Cornpath project: the file is not valid JSON.');
  }
  const file = data as Partial<ProjectFile>;
  if (!file || file.format !== PROJECT_FORMAT) throw new Error('Not a Cornpath project file.');
  if (typeof file.version !== 'number' || file.version > PROJECT_VERSION) {
    throw new Error(
      `This project was saved by a newer Cornpath (format ${String(file.version)}). Please update.`,
    );
  }
  const design = file.design;
  if (
    !design?.field?.boundary ||
    !Array.isArray(design.field.boundary) ||
    design.field.boundary.length < 3
  ) {
    throw new Error('Project has no field boundary.');
  }
  if (!design.rows || !(design.rows.spacing > 0)) throw new Error('Project has no row spacing.');
  return {
    ...design,
    art: (design.art ?? []).map((layer) => ({ ...layer, bitmap: decodeBitmap(layer.bitmap) })),
  };
}
