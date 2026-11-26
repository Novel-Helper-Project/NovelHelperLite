import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      src: fileURLToPath(new URL('./src', import.meta.url)),
      vscode: fileURLToPath(new URL('./src/services/codeApi.ts', import.meta.url)),
      'better-json5/portable': fileURLToPath(
        new URL('../better-json5/dist/portable/index.mjs', import.meta.url),
      ),
      'wasm-git-fsa': fileURLToPath(new URL('../wasm-git/dist-fsa', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Filesystem / SQLite fixtures are memory-heavy; keep local test runs bounded by default.
    maxWorkers: 1,
    // Webview assets import literal CSS text. Keep those imports instead of Vitest's empty CSS stub.
    css: { include: [/[?&]raw(?:&|$)/] },
  },
});
