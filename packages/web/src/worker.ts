/// <reference lib="webworker" />
import { designMaze, type DesignInput } from '@cornpath/core';

export interface DesignRequest {
  id: number;
  input: DesignInput;
}

export type DesignResponse =
  { id: number; design: ReturnType<typeof designMaze> } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<DesignRequest>) => {
  const { id, input } = event.data;
  try {
    const design = designMaze(input);
    scope.postMessage({ id, design } satisfies DesignResponse, [
      design.cells.buffer,
      design.art.buffer,
    ]);
  } catch (err) {
    scope.postMessage({
      id,
      error: err instanceof Error ? err.message : String(err),
    } satisfies DesignResponse);
  }
};
