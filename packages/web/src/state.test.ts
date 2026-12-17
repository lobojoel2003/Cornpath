import { describe, expect, it } from 'vitest';
import { designMaze, feet, inches, themeBitmap } from '@cornpath/core';
import sampleField from '../../../examples/field-iowa.geojson?raw';
import {
  defaultState,
  designInput,
  fieldSpan,
  fromProjectFile,
  toProjectFile,
  type AppState,
} from './state.js';
import {
  fromDisplayLength,
  fromDisplayShort,
  slug,
  toDisplayLength,
  toDisplayShort,
} from './util.js';

const boundary = JSON.parse(sampleField).features[0].geometry.coordinates[0];

function sampleState(): AppState {
  return {
    ...defaultState(),
    seed: 'web-test',
    title: 'Test Maze',
    field: { boundary, holes: [] },
    layers: [
      {
        id: 'a',
        source: { kind: 'theme', id: 'star' },
        bitmap: themeBitmap('star'),
        width: 80,
        rotation: 15,
        offset: [10, -5],
        mode: 'fill',
        solid: true,
      },
    ],
  };
}

describe('units', () => {
  it('converts display values both ways', () => {
    expect(toDisplayShort(inches(30), 'imperial')).toBeCloseTo(30);
    expect(toDisplayShort(0.76, 'metric')).toBeCloseTo(76);
    expect(fromDisplayShort(30, 'imperial')).toBeCloseTo(0.762);
    expect(fromDisplayShort(76, 'metric')).toBeCloseTo(0.76);
    expect(toDisplayLength(feet(8), 'imperial')).toBeCloseTo(8);
    expect(fromDisplayLength(8, 'imperial')).toBeCloseTo(feet(8));
    expect(fromDisplayLength(2.4, 'metric')).toBe(2.4);
    expect(slug('Prairie Sky Corn Maze!')).toBe('prairie-sky-corn-maze');
    expect(slug('***')).toBe('corn-maze');
  });
});

describe('app state', () => {
  it('builds a design input that the core can design', () => {
    const state = sampleState();
    const input = designInput(state)!;
    expect(input.rows.heading).toBeUndefined();
    expect(input.maze?.seed).toBe('web-test');
    const span = fieldSpan(state);
    expect(span.width).toBeGreaterThan(200);
    const design = designMaze(input);
    expect(design.checks.passed).toBe(true);
    expect(designInput({ ...state, field: null })).toBeNull();
  });

  it('round-trips through a project file', async () => {
    const state = {
      ...sampleState(),
      rowHeading: 12.5,
      units: 'metric' as const,
      entrance: [-93.704, 42.0078] as [number, number],
    };
    const text = toProjectFile(state)!;
    const restored = await fromProjectFile(text, defaultState());
    expect(restored.field?.boundary).toEqual(state.field?.boundary);
    expect(restored.rowHeading).toBe(12.5);
    expect(restored.units).toBe('metric');
    expect(restored.entrance).toEqual(state.entrance);
    expect(restored.layers).toHaveLength(1);
    expect(restored.layers[0]!.source).toEqual({ kind: 'theme', id: 'star' });
    expect(restored.layers[0]!.offset[0]).toBeCloseTo(10);
    expect(restored.layers[0]!.bitmap).toEqual(state.layers[0]!.bitmap);
    expect(restored.title).toBe('Test Maze');
  });
});
