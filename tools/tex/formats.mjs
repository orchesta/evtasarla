// Decode support, time (createImageBitmap) and colour accuracy of the files written by formats.py.

import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const dir = process.argv[2];
const files = readdirSync(dir).filter(f => /\.(avif|webp|jpg)$/.test(f));
const types = { avif: 'image/avif', webp: 'image/webp', jpg: 'image/jpeg' };
const server = createServer((req, res) => {
  const name = basename(decodeURIComponent(req.url ?? '/'));
  if (!files.includes(name)) {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html>');
    return;
  }
  res.writeHead(200, { 'content-type': types[name.split('.').pop()] });
  res.end(readFileSync(join(dir, name)));
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;
for (const [label, engine] of [
  ['chromium', chromium],
  ['firefox', firefox],
  ['webkit', webkit],
]) {
  let browser;
  try {
    browser = await engine.launch();
    const page = await browser.newPage();
    await page.goto(url);
    const out = await page.evaluate(async list => {
      const res = {};
      for (const ext of ['avif', 'webp', 'jpg']) {
        const blobs = [];
        for (const f of list.filter(x => x.endsWith('.' + ext))) blobs.push([f, await (await fetch('/' + f)).blob()]);
        try {
          await createImageBitmap(blobs[0][1]);
          const t0 = performance.now();
          const rounds = 10;
          for (let r = 0; r < rounds; r++)
            for (const [, b] of blobs) (await createImageBitmap(b, { colorSpaceConversion: 'none' })).close();
          const ms = (performance.now() - t0) / rounds / blobs.length;
          const means = {};
          for (const [f, b] of blobs) {
            const bmp = await createImageBitmap(b, { colorSpaceConversion: 'none' });
            const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
            c.drawImage(bmp, 0, 0);
            const d = c.getImageData(0, 0, bmp.width, bmp.height).data;
            const m = [0, 0, 0];
            for (let i = 0; i < d.length; i += 4) {
              m[0] += d[i];
              m[1] += d[i + 1];
              m[2] += d[i + 2];
            }
            means[f] = m.map(v => +(v / (d.length / 4)).toFixed(2));
          }
          res[ext] = { ms: +ms.toFixed(2), means };
        } catch (e) {
          res[ext] = { error: String(e) };
        }
      }
      return res;
    }, files);
    console.log(JSON.stringify({ engine: label, version: browser.version(), ...out }));
  } catch (e) {
    console.log(JSON.stringify({ engine: label, error: String(e).split('\n')[0] }));
  } finally {
    await browser?.close();
  }
}
server.close();
