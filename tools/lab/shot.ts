// Picture of a lab page in the real renderer: node tools/lab/shot.ts "<query>" out.png [width] [height] [chromium|firefox|webkit]
// e.g. node tools/lab/shot.ts "parts=crt_well&az=30&el=15" well.png 900 700
// Starts its own dev server unless LAB_URL points to a running one. Several pictures: put pairs into a JSON file: node tools/lab/shot.ts @list.json
import { readFileSync } from 'node:fs';
import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'vite';

const [a, b, w = '1100', h = '760', browser = 'chromium'] = process.argv.slice(2);
if (!a) {
  console.error('usage: node tools/lab/shot.ts "<query>" out.png [w] [h] [browser]   or   @list.json');
  process.exit(1);
}
const jobs: [string, string, number?, number?][] = a.startsWith('@')
  ? JSON.parse(readFileSync(a.slice(1), 'utf8'))
  : [[a, b, +w, +h]];
let base = process.env.LAB_URL,
  close = async () => {};
if (!base) {
  const s = await createServer({
    root: new URL('../..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'),
    server: { port: 5190, strictPort: false, hmr: false, watch: null },
    logLevel: 'error',
  });
  await s.listen();
  base = s.resolvedUrls!.local[0];
  close = () => s.close();
}
const args = browser === 'chromium' ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] : [];
const br = await { chromium, firefox, webkit }[browser as 'chromium']!.launch({ headless: true, args });
async function shoot([query, out, pw = +w, ph = +h]: [string, string, number?, number?]) {
  const page = await br.newPage({ viewport: { width: pw, height: ph }, deviceScaleFactor: 1 });
  const log: string[] = [];
  page.on('console', m => {
    if (m.type() !== 'debug' && m.type() !== 'info' && m.type() !== 'log')
      log.push(`${m.type()}: ${m.text().slice(0, 400)}`);
  });
  page.on('pageerror', e => log.push(`error: ${e.message.slice(0, 600)}`));
  await page.goto(`${base}tools/lab/lab.html?${query}`);
  try {
    await page.waitForFunction(() => 'lab' in window, null, { timeout: 60000 });
    await page.evaluate(() => (window as unknown as { lab: { ready: Promise<void> } }).lab.ready);
  } catch (e) {
    log.push(`timeout: ${(e as Error).message.slice(0, 200)}`);
  }
  await page.screenshot({ path: out });
  const text = await page.locator('#info').textContent();
  console.log(out, '|', text?.slice(0, 300), log.length ? '\n  ' + [...new Set(log)].slice(0, 8).join('\n  ') : '');
  await page.close();
}
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) await shoot(j);
  }),
);
await br.close();
await close();
process.exit(0);
