// Long-running dev server for the lab page without hot reload, so that a file saved by one person does not reload somebody else's picture.
// node tools/lab/serve.ts [port]   then   LAB_URL=http://localhost:5181/ node tools/lab/shot.ts …

import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  logLevel: 'error',
  cacheDir: 'node_modules/.vite-lab',
  server: { port: Number(process.argv[2] ?? 5181), strictPort: true, hmr: false },
});
await server.listen();
console.log('lab server', server.resolvedUrls?.local[0], 'pid', process.pid);
