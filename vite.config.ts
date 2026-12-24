import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';
import { defineConfig } from 'vitest/config';

const here = (folder: string) => fileURLToPath(new URL(`${folder}/`, import.meta.url));
/** every file below a folder, as paths from there */
const filesIn = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(f => f.isFile())
    .map(f => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').slice(dir.length))
    .sort();
/** a short name for the contents of a folder in public/ */
function versionOf(folder: string): string {
  const dir = here(`public/${folder}`),
    hash = createHash('sha256');
  for (const f of filesIn(dir)) hash.update(`${f}\n`).update(readFileSync(dir + f));
  return hash.digest('hex').slice(0, 10);
}
const versions = { kit: versionOf('kit'), tex: versionOf('tex') };

// Preact JSX is compiled by Vite itself (tsconfig: jsx react-jsx + jsxImportSource preact), so no plugin is needed.
export default defineConfig({
  root: '.',
  publicDir: 'public',
  define: {
    'import.meta.env.KIT_VERSION': JSON.stringify(versions.kit),
    'import.meta.env.TEX_VERSION': JSON.stringify(versions.tex),
  },
  plugins: [
    {
      // the server lets browsers keep a file for good only under the version it really has
      name: 'versions',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'versions.json', source: JSON.stringify(versions) });
      },
    },
    {
      // brotli at its best takes seconds, so it is done once here and not by the server
      name: 'pack',
      apply: 'build',
      writeBundle({ dir: out }) {
        const dir = `${out!.replaceAll('\\', '/')}/`;
        for (const f of filesIn(dir)) {
          if (!/\.(js|css|html|svg|json|txt|webmanifest)$/.test(f)) continue;
          const body = readFileSync(dir + f);
          if (body.length > 1024)
            writeFileSync(
              `${dir + f}.br`,
              brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }),
            );
        }
      },
    },
  ],
  build: { outDir: 'dist', target: 'es2022', sourcemap: false, assetsInlineLimit: 0 },
  server: { port: 5180, strictPort: false },
  // some tests build hundreds of houses: slow machines need more than the usual five seconds
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
