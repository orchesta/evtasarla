// Everything for development in one go: the pages (Vite) and the community server behind them.
//   npm run dev                                          http://localhost:5180
//   node tools/dev.ts --port 5182 --api 8788 --steady    a second copy; steady = a saved file does not reload the open page
// The community data lives in server/.data (DATA_DIR changes that): an embedded PostgreSQL and folders for the pictures,
// nothing has to be installed. The secrets below are for this computer only.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const arg = (name: string, other: string) => {
  const i = process.argv.indexOf('--' + name);
  return i < 0 ? other : process.argv[i + 1];
};
const root = fileURLToPath(new URL('..', import.meta.url)),
  port = Number(arg('port', '5180')),
  api = Number(arg('api', '8787')),
  steady = process.argv.includes('--steady');

const server = spawn(
  process.execPath,
  [...['server', 'app/core', 'app/api', 'app/data', 'app/i18n'].map(d => `--watch-path=${d}`), 'server/main.ts'],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      SECRET: 'only-for-development-0123456789',
      DEV_ADMIN: 'deneme:deneme-deneme',
      ...process.env,
      PORT: String(api),
    },
  },
);
const target = `http://localhost:${api}`;
const vite = await createServer({
  root,
  logLevel: steady ? 'error' : 'info',
  cacheDir: `node_modules/.vite-${port}`,
  server: {
    port,
    strictPort: true,
    ...(steady ? { hmr: false } : {}),
    proxy: Object.fromEntries(
      ['/api', '/i/', '/yonetim', '/sitemap.xml'].map(p => [p, { target, changeOrigin: false }]),
    ),
  },
});
await vite.listen();
console.log(
  `evtasarla: http://localhost:${port}   admin: http://localhost:${port}/yonetim (deneme, deneme-deneme)   pid ${process.pid}`,
);
const stop = () => {
  server.kill();
  void vite.close().finally(() => process.exit(0));
};
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, stop);
server.on('exit', code => {
  if (code) console.error('the community server stopped', code);
});
