// Regression tests for faults found in review, plus the league rule checked with hand computed numbers.

import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { type ApiError, createApi } from '../../app/api/client.ts';
import { checkAuthor, checkName } from '../../app/core/validate.ts';
import { cleanup, handle } from '../../server/api.ts';
import { folderFiles } from '../../server/files.ts';
import { cleanImage } from '../../server/images.ts';
import { updateLeague } from '../../server/league.ts';
import { staticFiles } from '../../server/static.ts';
import { admin, call, clock, fullHouse, jpeg, mk, pass, publish, rate, sql, webp } from './helpers.ts';

const NOON = Date.UTC(2026, 11, 23, 12);
const at = (ms: number) => {
  clock.ms = ms;
};

describe('pictures', () => {
  test('a WebP cannot state a small size in a late VP8X chunk', () => {
    const chunk = (id: string, d: Buffer) => {
      const l = Buffer.alloc(4);
      l.writeUInt32LE(d.length);
      return Buffer.concat([Buffer.from(id), l, d, Buffer.alloc(d.length & 1)]);
    };
    const vp8 = Buffer.alloc(12);
    vp8.set([0x9d, 1, 0x2a], 3);
    vp8.writeUInt16LE(16000, 6);
    vp8.writeUInt16LE(16000, 8);
    const x = Buffer.alloc(10);
    x.writeUIntLE(767, 4, 3);
    x.writeUIntLE(959, 7, 3);
    const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8 ', vp8), chunk('VP8X', x)]);
    const l = Buffer.alloc(4);
    l.writeUInt32LE(body.length);
    expect(cleanImage(new Uint8Array(Buffer.concat([Buffer.from('RIFF'), l, body])))).toBeNull();
    expect(cleanImage(webp(768, 960))).toMatchObject({ w: 768, h: 960 });
  });
  test('parallel uploads and a parallel delete leave no orphan file', async () => {
    at(NOON);
    const dir = mkdtempSync(join(tmpdir(), 'evt-orphan-'));
    const env = await mk({ images: folderFiles(dir) });
    const p = await publish(env);
    const url = `/api/designs/${p.id}`;
    const up = () => call(env, 'PUT', url + '/image/og', { key: p.editKey, raw: jpeg() });
    const res = await Promise.all([up(), up(), up()]);
    expect(res.map(r => r.status)).toEqual([201, 201, 201]);
    expect(readdirSync(join(dir, p.id))).toHaveLength(1);
    await Promise.all([up(), call(env, 'DELETE', url, { key: p.editKey }), up()]);
    expect(readdirSync(join(dir, p.id))).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('races with delete', () => {
  test('update, rating and report never answer 500 or leave rows behind', async () => {
    at(NOON);
    const env = await mk();
    for (let i = 0; i < 5; i++) {
      const source = await publish(env);
      const p = await publish(env, { remixOf: source.id }, {});
      const url = `/api/designs/${p.id}`;
      const res = await Promise.all([
        call(env, 'PUT', url, { key: p.editKey, body: { house: fullHouse('Yeni Ad') } }),
        rate(env, p.id, 5, 'voter' + i),
        call(env, 'DELETE', url, { key: p.editKey }),
        call(env, 'POST', url + '/report', { dev: 'rep' + i, ip: '10.7.0.' + i, body: { reason: 'spam' } }),
        call(env, 'DELETE', url, { key: p.editKey }),
      ]);
      for (const r of res) expect(r.status, r.text).toBeLessThan(500);
      expect((await call(env, 'GET', `/api/designs/${source.id}`)).json.design.remixes).toBe(0);
    }
    expect(await sql(env, 'SELECT * FROM ratings')).toEqual([]);
    expect(await sql(env, 'SELECT * FROM reports')).toEqual([]);
  });
});

describe('moderation', () => {
  test('a report on an approved house reaches the queue again', async () => {
    at(NOON);
    const env = await mk();
    const p = await publish(env);
    const report = (n: number) =>
      call(env, 'POST', `/api/designs/${p.id}/report`, {
        dev: 'rr' + n,
        ip: '10.8.0.' + n,
        body: { reason: 'insult' },
      });
    const queue = async (kind: string) =>
      (await admin(env, 'GET', 'queue?kind=' + kind)).json.items.map((x: any) => x.id);
    await pass(env, p.id);
    expect(await queue('reported')).toEqual([]);
    await report(1);
    expect(await queue('reported')).toEqual([p.id]);
    await admin(env, 'POST', 'act', { action: 'hide', ids: [p.id] });
    expect(await queue('reported')).toEqual([]);
    expect(await queue('new')).toEqual([]);
    expect(await queue('hidden')).toEqual([p.id]);
  });
  test('expired reports leave the count too', async () => {
    at(NOON);
    const env = await mk();
    const p = await publish(env);
    await call(env, 'POST', `/api/designs/${p.id}/report`, { dev: 'old', body: { reason: 'spam' } });
    at(NOON + 181 * 86400_000);
    await cleanup(env);
    expect(await sql(env, 'SELECT nrep FROM designs')).toEqual([{ nrep: 0 }]);
  });
});

describe('hostile input', () => {
  test('an id object in /api/mine is not an error', async () => {
    at(NOON);
    const r = await call(await mk(), 'POST', '/api/mine', {
      body: { items: [{ id: { toString: 1, valueOf: 1 } }, null] },
    });
    expect(r.status).toBe(200);
  });
  test('names with nothing to read', () => {
    for (const s of ['\uFE0F\uFE0F', '\u034F\u034F', '..', 'a\u0301', '!!'])
      expect(checkName(s).code, JSON.stringify(s)).toBe('name_required');
    for (const s of ['Ev', '34', '🏠🏠', 'Şü']) expect(checkName(s).code, s).toBeNull();
    expect(checkAuthor('\uFE0F')).toEqual({ name: '', code: null });
  });
  test('the reserved nickname with punctuation', async () => {
    at(NOON);
    const env = await mk();
    for (const author of ['Ev.Tasarla', 'EV-TASARLA', 'ｅｖtasarla', 'еvtаsarla']) {
      const r = await call(env, 'POST', '/api/designs', { dev: 'res', body: { house: fullHouse(), author } });
      expect(r.code, author).toBe('reserved_name');
    }
  });
});

describe('operator', () => {
  test('PUBLIC_ORIGIN with a slash or capitals still accepts the site', async () => {
    at(NOON);
    const env = await mk({ PUBLIC_ORIGIN: 'https://EV.example/' });
    const p = await publish(env, {}, { headers: { origin: 'https://ev.example' } });
    expect(p.url).toBe(`https://ev.example/e/${p.id}`);
    expect(
      (await handle(new Request('https://ev.example/api/health'), await mk({ PUBLIC_ORIGIN: 'ev.example' }))).status,
    ).toBe(500);
  });
  test('without PUBLIC_ORIGIN the host decides, also behind a proxy that speaks https', async () => {
    const env = await mk({ PUBLIC_ORIGIN: undefined }),
      from = async (origin: string) =>
        (
          await handle(
            new Request('http://ev.example/api/designs', { method: 'POST', headers: { origin }, body: '{}' }),
            env,
          )
        ).json() as Promise<{ error?: { code?: string } }>;
    for (const origin of ['https://evil.example', 'http://ev.example:81', 'null'])
      expect(JSON.stringify(await from(origin)), origin).toContain('bad_origin');
    for (const origin of ['https://ev.example', 'http://ev.example'])
      expect(JSON.stringify(await from(origin)), origin).not.toContain('bad_origin');
  });
  test('a missing asset that falls back to index.html is not cached for a year', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'evt-static-'));
    await folderFiles(dir).put('index.html', new TextEncoder().encode('<!doctype html>'), 'text/html');
    const res = await staticFiles(dir).fetch(new Request('https://ev.example/assets/gone'));
    expect(res.headers.get('cache-control')).not.toContain('immutable');
    rmSync(dir, { recursive: true, force: true });
  });
  test('client offers the hash link whenever publishing cannot work', async () => {
    const answer = async (status: number, body: string, type = 'application/json') => {
      const api = createApi({
        storage: null,
        fetch: async () => new Response(body, { status, headers: { 'content-type': type } }),
      });
      try {
        await api.publish({ house: fullHouse() });
      } catch (e) {
        return (e as ApiError).fallback;
      }
      throw new Error('no error');
    };
    const err = (code: string, extra = '') => `{"error":{"code":"${code}"${extra}}}`;
    for (const [s, b] of [
      [500, err('server_error')],
      [500, err('misconfigured')],
      [503, err('challenge_unavailable')],
      [503, err('read_only')],
      [429, err('rate_limited', ',"retryAfter":3000')],
    ] as const) {
      expect(await answer(s, b), b).toBe(true);
    }
    expect(await answer(405, '', 'text/plain')).toBe(true);
    expect(await answer(429, err('rate_limited', ',"retryAfter":30'))).toBe(false);
    expect(await answer(422, err('rude_text'))).toBe(false);
  });
});

describe('league, by hand', () => {
  test('3 per device, best 20 per province, months cut at Istanbul midnight', async () => {
    // 31 December 23:59:59 in Istanbul is 20:59:59 UTC
    at(Date.UTC(2026, 11, 31, 20, 59, 59));
    const env = await mk();
    const good = await publish(env, { province: 35 });
    for (let i = 0; i < 3; i++) await rate(env, good.id, 5, 'fan' + i); // (5*3.5 + 15) / 8 = 4.0625
    for (let i = 0; i < 5; i++) await publish(env, { province: 34 }, { dev: 'onedevice', ip: '10.3.0.1' }); // 3 count: 3
    for (let i = 0; i < 25; i++) await publish(env, { province: 78 }); // 20 count: 20
    at(Date.UTC(2026, 11, 31, 21, 0, 0)); // 1 January 00:00 in Istanbul
    await publish(env, { province: 6 });
    await updateLeague(env);
    const dec = (await call(env, 'GET', '/api/league?month=2026-12')).json.rows.map((r: any) => [
      r.province,
      r.designs,
      r.score,
    ]);
    expect(dec).toEqual([
      [78, 25, 20],
      [35, 1, 4.06],
      [34, 5, 3],
    ]);
    const jan = (await call(env, 'GET', '/api/league')).json;
    expect(jan.month).toBe('2027-01');
    expect(jan.rows.map((r: any) => [r.province, r.designs, r.score])).toEqual([[6, 1, 1]]);
    expect(jan.previous.month).toBe('2026-12');
  });
});
