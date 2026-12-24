import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, gunzipSync } from 'node:zlib';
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
  writeFileSync(join(root, 'dist', 'assets', 'b.js'), script);
  writeFileSync(join(root, 'dist', 'assets', 'b.js.br'), brotliCompressSync(script));
  mkdirSync(join(root, 'dist', 'kit'));
  writeFileSync(join(root, 'dist', 'kit', 'a.bin'), 'model');
  writeFileSync(join(root, 'dist', 'versions.json'), '{"kit":"abc","tex":"def"}');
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

test('the smallest form goes out: what the build has packed, else gzip', async () => {
  const best = await get('/assets/b.js', { 'accept-encoding': 'gzip, deflate, br, zstd' });
  expect([best.headers.get('content-encoding'), best.headers.get('vary')]).toEqual(['br', 'Accept-Encoding']);
  expect(best.headers.get('content-type')).toContain('javascript');
  expect(brotliDecompressSync(new Uint8Array(await best.arrayBuffer())).toString()).toBe(script);
  expect((await get('/assets/b.js', { 'accept-encoding': 'gzip' })).headers.get('content-encoding')).toBe('gzip');
  const plain = await get('/assets/b.js');
  // a shared cache must not give this one to everybody, nor the packed one to a browser that cannot read it
  expect([plain.headers.get('content-encoding'), plain.headers.get('vary')]).toEqual([null, 'Accept-Encoding']);
});

test('what the browser has already is not sent again', async () => {
  const tag = (await get('/assets/a.js')).headers.get('etag')!;
  const again = await get('/assets/a.js', { 'if-none-match': `"other", ${tag}` });
  expect([again.status, await again.text(), again.headers.get('etag')]).toEqual([304, '', tag]);
  expect((await get('/assets/a.js', { 'if-none-match': 'W/"other"' })).status).toBe(200);
});

test('a model is kept for good under its own version only', async () => {
  const cache = async (path: string) => (await get(path)).headers.get('cache-control');
  expect(await cache('/kit/a.bin?v=abc')).toContain('immutable');
  for (const path of ['/kit/a.bin', '/kit/a.bin?v=def', '/kit/a.bin?v='])
    expect(await cache(path), path).toBe('public, max-age=86400');
});

test('a page from before 1.0.2 still gets its models', async () => {
  expect(await (await get('/kit/a.evk')).text()).toBe('model');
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
