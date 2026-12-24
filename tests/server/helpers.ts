// Test fixtures: sample houses that use every field of the model, fake pictures and an in memory server.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import type { House } from '../../app/core/model.ts';
import { handle } from '../../server/api.ts';
import { openSession, setAdmin } from '../../server/auth.ts';
import { cloneEmbedded, type Db } from '../../server/db.ts';
import { folderFiles } from '../../server/files.ts';
import { type Env, IP_HEADER } from '../../server/http.ts';

/** every optional field of House is present at least once */
export function fullHouse(name = 'Dedemin Evi', extra: Partial<House> = {}): House {
  return {
    v: 1,
    rules: 1,
    name,
    style: 'safranbolu',
    seed: 7,
    province: 78,
    floors: [
      {
        h: 280,
        finish: 'rubble_hatil',
        tint: 'toprak',
        rooms: [
          {
            id: 1,
            k: 'oda',
            x: 0,
            z: 0,
            w: 8,
            d: 8,
            g: 1,
            chamfer: 3,
            finish: 'ashlar',
            faces: [
              { mode: 'auto' },
              null,
              {
                mode: 'custom',
                finish: 'plaster',
                items: [
                  { k: 'w', t: 'giyotin', p: 2 },
                  { k: 'd', t: 'kemerli', p: 9 },
                ],
              },
              { mode: 'blind' },
            ],
          },
          { id: 2, k: 'hayat', x: 8, z: 0, w: 8, d: 4, open: [1, 2], to: 1 },
        ],
      },
      {
        h: 300,
        finish: 'himis',
        tint: 'beyaz',
        rooms: [
          {
            id: 3,
            k: 'basoda',
            x: 0,
            z: 0,
            w: 10,
            d: 8,
            top: 'kubbe',
            bays: [
              { side: 2, pos: 2, w: 6, d: 2, kind: 'cokgen', pediment: true },
              { side: 0, pos: 1, w: 3, d: 1, kind: 'balkon' },
            ],
          },
          { id: 4, k: 'sofa', x: 10, z: 0, w: 6, d: 8, stair: { side: 1, run: 'out', pos: 4, dir: -1, mat: 'wood' } },
        ],
      },
    ],
    roof: { kind: 'uc_omuz', cover: 'alaturka', pitch: 24, eave: 90, chimneys: 2, pediment: true },
    yard: { x: -6, z: -6, w: 40, d: 30, wall: 'tas', gate: { side: 2, pos: 12, kind: 'sacakli' }, ground: 'kaldirim' },
    props: [
      { k: 'crt_well', x: 4, z: 30, r: 6 },
      { k: 'anm_hen', x: 9, z: 33, r: 23, y: 0, t: '#a0522d' },
      { k: 'int_chest', x: 2, z: 2, r: 0, y: 1 },
      { k: 'roof_stork_nest', x: 1, z: 1, r: 0 },
    ],
    look: {
      window: 'giyotin',
      shutter: 'kafes',
      streetGround: 'small',
      door: 'cift',
      post: 'yuvarlak',
      rail: 'torna',
      bracket: 'elibogrunde',
      arch: 'pointed',
      wood: 'asi',
    },
    env: { time: 'golden', season: 'autumn' },
    gen: { plan: 'ic_sofa', size: 'm', edited: true },
    ...extra,
  };
}

/** minimal well formed JPEG with an EXIF block, a comment, a junk APP0 and trailing junk */
export function jpeg(w = 1200, h = 630, filler = 0): Uint8Array {
  const seg = (m: number, d: number[]) => [0xff, m, (d.length + 2) >> 8, (d.length + 2) & 255, ...d];
  const s = (t: string) => [...Buffer.from(t)];
  return new Uint8Array([
    0xff,
    0xd8,
    ...seg(0xe0, s('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
    ...seg(0xe0, s('JFXX<script>APP0</script>')),
    ...seg(0xe1, s('Exif\0\0GPS-SECRET')),
    ...seg(0xfe, s('a comment')),
    ...seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]),
    ...seg(0xda, [1, 1, 0, 0, 63, 0]),
    0x12,
    0xff,
    0x00,
    0x34,
    0xff,
    0xd0,
    0x56,
    ...new Array(filler).fill(0x22),
    0xff,
    0xd9,
    ...s('<script>TRAILING</script>'),
  ]);
}
export function webp(w: number, h: number): Uint8Array {
  const chunk = (id: string, d: Buffer) => {
    const l = Buffer.alloc(4);
    l.writeUInt32LE(d.length);
    return Buffer.concat([Buffer.from(id), l, d, Buffer.alloc(d.length & 1)]);
  };
  const x = Buffer.alloc(10);
  x[0] = 0x08;
  x.writeUIntLE(w - 1, 4, 3);
  x.writeUIntLE(h - 1, 7, 3);
  const v = Buffer.alloc(12);
  v.set([0x9d, 0x01, 0x2a], 3);
  v.writeUInt16LE(w, 6);
  v.writeUInt16LE(h, 8);
  const body = Buffer.concat([
    Buffer.from('WEBP'),
    chunk('VP8X', x),
    chunk('VP8 ', v),
    chunk('EXIF', Buffer.from('GPS-SECRET')),
  ]);
  const l = Buffer.alloc(4);
  l.writeUInt32LE(body.length);
  return new Uint8Array(Buffer.concat([Buffer.from('RIFF'), l, body]));
}

export const TEMPLATE =
  '<!doctype html><html lang="tr"><head><meta charset="utf-8"><!--og:start--><title>x</title><!--og:end--></head><body><div id="app"><!--page:start--><!--page:end--></div></body></html>';

export const clock = { ms: Date.UTC(2026, 11, 23, 12) };
const dirs: string[] = [];
process.on('exit', () => dirs.forEach(d => rmSync(d, { recursive: true, force: true })));

/** every test gets a fresh PostgreSQL; making a copy of a ready one is six times faster than starting anew */
const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});
export async function mk(extra: Partial<Env> = {}): Promise<Env> {
  const dir = mkdtempSync(join(tmpdir(), 'evt-'));
  dirs.push(dir);
  const db = await cloneEmbedded();
  open.push(db);
  return {
    db,
    images: folderFiles(join(dir, 'images')),
    photos: folderFiles(join(dir, 'photos')),
    redraw: async img => img.bytes, // the pictures below are only headers; redraw.test.ts uses real ones
    assets: { fetch: async () => new Response(TEMPLATE) },
    access: async () => true,
    SECRET: 'test-secret-0123456789',
    PUBLIC_ORIGIN: 'https://ev.example',
    now: () => clock.ms,
    usta: () => 71.4,
    provinces: new Map([
      [78, 'Karabük'],
      [34, 'İstanbul'],
      [35, 'İzmir'],
    ]),
    ...extra,
  };
}
export const sql = (env: Env, q: string, params: unknown[] = []) => env.db.all<any>(q, params);

export type Opt = {
  body?: unknown;
  raw?: Uint8Array;
  dev?: string;
  ip?: string;
  key?: string;
  headers?: Record<string, string>;
  type?: string;
};
export async function call(env: Env, method: string, path: string, o: Opt = {}) {
  const h: Record<string, string> = { [IP_HEADER]: o.ip ?? '10.0.0.1', ...o.headers };
  if (o.dev) h['x-device'] = 'device-' + (o.dev + '_').padEnd(16, '0');
  if (o.key) h.authorization = 'Bearer ' + o.key;
  let body: any;
  if (o.body !== undefined) {
    body = typeof o.body === 'string' ? o.body : JSON.stringify(o.body);
    h['content-type'] = o.type ?? 'application/json';
  }
  if (o.raw) {
    body = o.raw;
    h['content-type'] = o.type ?? 'image/jpeg';
  }
  const res = await handle(new Request('https://ev.example' + path, { method, headers: h, body }), env);
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* not json */
  }
  return {
    status: res.status,
    headers: res.headers,
    text,
    json: parsed,
    code: parsed?.error?.code as string | undefined,
  };
}

let seq = 0;
export const next = () => ++seq;
export async function publish(env: Env, body: Record<string, unknown> = {}, o: Opt = {}) {
  const n = next();
  const r = await call(env, 'POST', '/api/designs', {
    dev: 'author' + n,
    ip: `10.1.${n >> 8}.${n & 255}`,
    body: { house: fullHouse(), author: 'Ayşe', ...body },
    ...o,
  });
  if (r.status !== 201) throw new Error('publish failed: ' + r.text);
  return r.json as { id: string; editKey: string; url: string; design: any };
}
export const rate = (env: Env, id: string, stars: unknown, dev: string, ip = `10.9.${next() % 250}.${next() % 250}`) =>
  call(env, 'PUT', `/api/designs/${id}/rating`, { dev, ip, body: { stars } });
/** a request of an administrator who has signed in; the session is opened on first use */
const cookies = new WeakMap<Db, string>();
export async function admin(env: Env, method: string, path: string, body?: unknown) {
  let cookie = cookies.get(env.db);
  if (!cookie) {
    await setAdmin(env, 'test', 'a long test password');
    cookie = (await openSession(env, 'test')).split(';')[0];
    cookies.set(env.db, cookie);
  }
  return call(env, method, '/api/admin/' + path, { headers: { cookie, origin: 'https://ev.example' }, body });
}

/** approve or unhide, as the admin page does it: together with the mark of what the admin has seen */
export async function pass(env: Env, id: string, action: 'approve' | 'unhide' = 'approve') {
  const [seen] = (await admin(env, 'GET', 'queue?kind=search&q=' + id)).json.items;
  return admin(env, 'POST', 'act', { action, ids: [id], content: { [id]: seen.content } });
}
