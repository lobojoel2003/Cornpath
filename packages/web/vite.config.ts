import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
// @ts-expect-error -- plain ESM helper without type declarations
import { buildInfo } from '../../scripts/build-info.mjs';

const info = buildInfo() as { version: string; build: string; commit: string; date: string };

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  resolve: {
    alias: {
      '@cornpath/core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(info.version),
    __BUILD_NUMBER__: JSON.stringify(info.build),
    __COMMIT__: JSON.stringify(info.commit),
    __BUILD_DATE__: JSON.stringify(info.date),
  },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
