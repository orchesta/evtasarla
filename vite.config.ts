import { defineConfig } from 'vitest/config';

// Preact JSX is compiled by Vite itself (tsconfig: jsx react-jsx + jsxImportSource preact), so no plugin is needed.
export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: { outDir: 'dist', target: 'es2022', sourcemap: false, assetsInlineLimit: 0 },
  server: { port: 5180, strictPort: false },
  // some tests build hundreds of houses: slow machines need more than the usual five seconds
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
