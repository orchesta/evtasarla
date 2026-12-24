import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type StaticFiles, staticFiles } from '../../server/static.ts';

let root = '',
  site: StaticFiles;
const get = (path: string, headers: Record<string, string> = {}) =>
  site.fetch(new Request('http://ev.example' + path, { headers }));
const script = 'let a = 1;\n'.repeat(400);

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'evt-static-'));
  mkdirSync(join(root, 'dist', 'assets'), { recursive: true });
  writeFileSync(join(root, 'secret.txt'), 'nobody may read this');
  writeFileSync(join(root, 'dist', 'index.html'), '<!doctype html>app');
  writeFileSync(join(root, 'dist', 'assets', 'a.js'), script);
  site = staticFiles(join(root, 'dist'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

test('a file comes with its type, and small when the browser can unpack it', async () => {
  const plain = await get('/assets/a.js');
  expect(plain.headers.get('content-type')).toContain('javascript');
  expect(plain.headers.get('cache-control')).toContain('immutable');
  expect(await plain.text()).toBe(script);
  const small = await get('/assets/a.js', { 'accept-encoding': 'gzip, br' });
  expect(small.headers.get('content-encoding')).toBe('gzip');
  expect(gunzipSync(new Uint8Array(await small.arrayBuffer())).toString()).toBe(script);
});

test('what the browser has already is not sent again', async () => {
  const tag = (await get('/assets/a.js')).headers.get('etag')!;
  const again = await get('/assets/a.js', { 'if-none-match': `"other", ${tag}` });
  expect([again.status, await again.text(), again.headers.get('etag')]).toEqual([304, '', tag]);
  expect((await get('/assets/a.js', { 'if-none-match': 'W/"other"' })).status).toBe(200);
});

test('paths of the app get the app, missing files 404', async () => {
  expect(await (await get('/tasarla')).text()).toContain('app');
  expect(await (await get('/assets')).text()).toContain('app');
  expect((await get('/assets/gone.js')).status).toBe(404);
});

test('nothing outside the folder is ever read', async () => {
  for (const path of [
    '/../secret.txt',
    '/%2e%2e/secret.txt',
    '/%2e%2e%2fsecret.txt',
    '/..%5csecret.txt',
    '/assets/%2e%2e%2f%2e%2e%2fsecret.txt',
    '/%2e%2e%2fsecret.txt%00',
  ]) {
    const res = await get(path);
    expect(await res.text(), path).not.toContain('nobody');
    expect(res.status, path).toBe(404);
  }
  expect((await get('/%zz')).status).toBe(400);
});
