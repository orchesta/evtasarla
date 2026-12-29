import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import errors from '../../app/api/errors.json' with { type: 'json' };
import { EVENT_NAMES, PHOTO_RULES, REPORT_REASONS } from '../../app/api/types.ts';
import { cleanup, isServerPath } from '../../server/api.ts';
import { hideThreshold, listSql, TOP_MIN_RATINGS } from '../../server/designs.ts';
import { clientIp, IP_HEADER, ipPrefix, weekOf } from '../../server/http.ts';
import { cleanImage } from '../../server/images.ts';
import { monthOf, monthRange, updateLeague } from '../../server/league.ts';
import { seed, seedId } from '../../server/seed.ts';
import { admin, call, clock, fullHouse, jpeg, mk, next, type Opt, pass, publish, rate, sql, webp } from './helpers.ts';

const at = (ms: number) => {
  clock.ms = ms;
};
const NOON = Date.UTC(2026, 11, 23, 12);

describe('basics', () => {
  test('health, config, router errors, HEAD', async () => {
    at(NOON);
    const env = await mk();
    expect((await call(env, 'GET', '/api/health')).json).toMatchObject({ ok: true, readOnly: false });
    expect((await call(env, 'GET', '/api/config')).json).toEqual({
      readOnly: false,
      photos: true,
    });
    expect((await call(env, 'GET', '/api/nope')).status).toBe(404);
    const m = await call(env, 'PATCH', '/api/designs');
    expect([m.status, m.headers.get('allow')]).toEqual([405, 'GET, POST']);
    expect((await call(env, 'HEAD', '/api/health')).text).toBe('');
    expect((await call({ ...env, SECRET: 'x' }, 'GET', '/api/health')).code).toBe('misconfigured');
  });
  test('server paths', () => {
    for (const p of [
      '/',
      '/galeri',
      '/api/health',
      '/e/abc',
      '/il/34',
      '/i/a/b',
      '/yonetim',
      '/yonetim/app.js',
      '/sitemap.xml',
      '/tasarla',
      '/tasarla/',
      '/iller',
      '/gizlilik',
      '/yok-boyle',
      '/tasarla/x',
      '/galerix',
      '/constructor',
      '/404',
    ])
      expect(isServerPath(p), p).toBe(true);
    for (const p of [
      '/evlerim',
      '/evlerim/',
      '/evlerim//',
      '/assets/x.js',
      '/index.html',
      '/kit/a.bin',
      '/yok-boyle.png',
    ])
      expect(isServerPath(p), p).toBe(false);
  });
  test('an address made to be slow is answered at once', () => {
    const from = performance.now();
    expect(isServerPath(`/a${'/'.repeat(100_000)}x`)).toBe(true);
    expect(isServerPath(`/${'.'.repeat(100_000)}/x`)).toBe(true);
    expect(performance.now() - from).toBeLessThan(500);
  });
  test('every error code the server can send has a TR and EN text', () => {
    const dir = join(import.meta.dirname, '../../server');
    const codes = new Set<string>(['name_required', 'invalid_text', 'text_too_long', 'link_not_allowed', 'rude_text']);
    for (const f of [
      'api',
      'designs',
      'admin',
      'events',
      'league',
      'http',
      'main',
      'photos',
      'moderate',
      'auth',
      'challenge',
      'raters',
    ]) {
      for (const m of readFileSync(join(dir, f + '.ts'), 'utf8').matchAll(
        /(?:fail|Err)\(\d{3}, (?:[^,()]*\? )?'([a-z_]+)'|code: '([a-z_]+)'|"code":"([a-z_]+)"/g,
      ))
        codes.add(m[1] ?? m[2] ?? m[3]);
    }
    expect(codes.size).toBeGreaterThan(25);
    for (const c of codes)
      expect((errors as any)[c], c).toMatchObject({ tr: expect.any(String), en: expect.any(String) });
  });
});

describe('publish, read, update, delete', () => {
  test('edit key, server score, no secrets in output', async () => {
    at(NOON);
    const env = await mk();
    const p = await publish(env, { usta: 100 });
    expect(p.id).toMatch(/^[0-9a-z]{10}$/);
    expect(p.editKey).toMatch(/^[0-9a-z]{32}$/);
    expect(p.url).toBe(`https://ev.example/e/${p.id}`);
    expect(p.design.usta).toBe(71);
    expect(p.design.province).toBe(78); // from the house
    const g = await call(env, 'GET', `/api/designs/${p.id}`);
    expect(g.json.design.house).toEqual(fullHouse());
    expect(g.headers.get('cache-control')).toContain('public');
    expect(g.text).not.toMatch(/key_hash|owner|editKey|10\.1\./);
    const url = `/api/designs/${p.id}`;
    expect((await call(env, 'PUT', url, { body: { house: fullHouse('X Ev') } })).code).toBe('edit_key_required');
    expect((await call(env, 'PUT', url, { key: '0'.repeat(32), body: { house: fullHouse('X Ev') } })).status).toBe(403);
    const u = await call(env, 'PUT', url, {
      key: p.editKey,
      body: { house: fullHouse('Yeni Ev'), province: 34, listed: false },
    });
    expect(u.json.design).toMatchObject({ name: 'Yeni Ev', listed: false, province: 34, house: { province: 34 } });
    // a client that does not know the setting must not put the house into the gallery
    const silent = await call(env, 'PUT', `/api/designs/${p.id}`, {
      key: p.editKey,
      body: { house: fullHouse('Yeni Ev') },
    });
    expect(silent.json.design.listed).toBe(false);
    expect((await call(env, 'GET', '/api/designs?sort=new')).json.items).toEqual([]);
    await rate(env, p.id, 5, 'v1');
    await call(env, 'PUT', url + '/image/og', { key: p.editKey, raw: jpeg() });
    const og = (await call(env, 'GET', url)).json.design.og;
    await call(env, 'POST', url + '/report', { dev: 'r', body: { reason: 'spam' } });
    expect((await call(env, 'DELETE', url, { key: p.editKey })).status).toBe(204);
    expect((await call(env, 'GET', url)).status).toBe(404);
    expect((await call(env, 'GET', og)).status).toBe(404);
    expect(await env.images.get(og.slice(3))).toBeNull();
    for (const t of ['designs', 'ratings', 'reports']) expect(await sql(env, 'SELECT * FROM ' + t), t).toEqual([]);
  });

  test('works without usta, and when it throws', async () => {
    const quiet = console.error;
    console.error = () => {};
    expect((await publish(await mk({ usta: undefined }))).design.usta).toBeNull();
    expect(
      (
        await publish(
          await mk({
            usta: () => {
              throw new Error('x');
            },
          }),
        )
      ).design.usta,
    ).toBeNull();
    console.error = quiet;
  });

  test('validation and hostile bodies', async () => {
    at(NOON);
    const env = await mk();
    const post = (body: unknown, o: Opt = {}) => call(env, 'POST', '/api/designs', { dev: 'val', body, ...o });
    const house = fullHouse();
    expect((await call(env, 'POST', '/api/designs', { body: { house } })).code).toBe('device_required');
    expect((await post('{bad')).code).toBe('bad_json');
    expect((await post('[1]')).code).toBe('bad_json');
    expect((await post({ house }, { type: 'text/plain' })).status).toBe(415);
    expect((await post('x'.repeat(70_000))).status).toBe(413);
    expect((await post({ house: fullHouse('') })).code).toBe('name_required');
    expect((await post({ house: fullHouse('a'.repeat(41)) })).code).toBe('text_too_long');
    expect((await post({ house: fullHouse('gel www.spam.com') })).code).toBe('link_not_allowed');
    expect((await post({ house, author: 'orospu çocuğu' })).code).toBe('rude_text');
    expect((await post({ house, author: 'EvTasarla' })).code).toBe('reserved_name');
    expect((await post({ house: fullHouse('s1kt1r evi') })).code).toBe('rude_text');
    expect((await post({ house: { ...house, style: 'gothic' } })).json.error).toMatchObject({
      code: 'invalid_house',
      field: 'house.style',
    });
    expect((await post({ house: { ...house, note: '<script>' } })).code).toBe('invalid_house');
    expect((await post({ house: { ...house, v: 2 } })).code).toBe('unsupported_version');
    expect((await post({ house: { ...house, props: new Array(301).fill(house.props[0]) } })).code).toBe(
      'house_too_large',
    );
    expect((await post({ house, province: 82 })).code).toBe('invalid_field');
    expect((await post({ house, lang: 'de' })).code).toBe('invalid_field');
    expect((await post(`{"house":${'['.repeat(30_000)}${']'.repeat(30_000)}}`)).status).toBe(422);
    expect(await sql(env, 'SELECT * FROM designs')).toEqual([]);
    expect(await sql(env, 'SELECT * FROM limits')).toEqual([]); // invalid input costs no writes
  });

  test('cross origin writes and the read only switches', async () => {
    const env = await mk();
    const body = { house: fullHouse() };
    for (const origin of ['https://evil.example', 'null'])
      expect((await call(env, 'POST', '/api/designs', { dev: 'o', headers: { origin }, body })).code).toBe(
        'bad_origin',
      );
    expect(
      (await call(env, 'POST', '/api/designs', { dev: 'o', headers: { origin: 'https://ev.example' }, body })).status,
    ).toBe(201);
    const ro = { ...env, READ_ONLY: '1' };
    expect((await call(ro, 'POST', '/api/designs', { dev: 'o', body })).code).toBe('read_only');
    expect((await call(ro, 'GET', '/api/designs')).status).toBe(200);
    expect((await call(ro, 'POST', '/api/e', { body: { e: 'rate' }, type: 'text/plain' })).status).toBe(204);
    expect(await sql(env, 'SELECT * FROM counters')).toEqual([]);
    expect((await admin(env, 'POST', 'readonly', { on: true })).json).toEqual({
      on: true,
      forced: false,
      admin: 'test',
    });
    expect((await call(env, 'POST', '/api/designs', { dev: 'o', body })).code).toBe('read_only');
    expect((await call(env, 'GET', '/api/config')).json.readOnly).toBe(true);
    // taking something back is always possible
    const [{ id }] = await sql(env, 'SELECT id FROM designs');
    expect((await call(env, 'DELETE', `/api/designs/${id}`, { key: '0'.repeat(32) })).code).toBe('wrong_edit_key');
    expect((await call(env, 'PUT', '/api/me', { dev: 'o', body: { nick: '' } })).code).toBeUndefined();
    expect((await call(env, 'PUT', '/api/me', { dev: 'o', body: { nick: 'Ayşe' } })).code).toBe('read_only');
    await admin(env, 'POST', 'readonly', { on: false });
    expect((await call(env, 'POST', '/api/designs', { dev: 'o', body })).status).toBe(201);
  });

  test('a database that is away means busy, not broken', async () => {
    const env = await mk();
    const away = async () => {
      throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    };
    const quiet = console.error;
    console.error = () => {};
    const r = await call({ ...env, db: { ...env.db, all: away, one: away, run: away } }, 'GET', '/api/designs');
    console.error = quiet;
    expect([r.status, r.code]).toEqual([503, 'busy']);
  });
});

describe('lists', () => {
  test('filters, order, cursor paging, top needs ratings, remix chain', async () => {
    const env = await mk();
    at(Date.UTC(2026, 11, 10));
    const old = await publish(env, { province: 34, house: fullHouse('Eski Ev', { style: 'ege' }) });
    at(NOON);
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      clock.ms += 1000;
      ids.push((await publish(env)).id);
    }
    for (let i = 0; i < 4; i++) await rate(env, ids[2], 5, 'fan' + i);
    for (let i = 0; i < 3; i++) await rate(env, ids[4], 1, 'hater' + i);
    for (let i = 0; i < 2; i++) await rate(env, ids[3], 5, 'two' + i);
    const list = async (q: string) => {
      const r = await call(env, 'GET', '/api/designs?' + q);
      expect(r.status, q + r.text).toBe(200);
      return r.json;
    };
    const order = async (q: string) => (await list(q)).items.map((x: any) => x.id);
    expect(await order('sort=top')).toEqual([ids[2], ids[4]]); // two ratings are not enough
    expect(TOP_MIN_RATINGS).toBe(3);
    expect((await order(''))[0]).toBe(ids[2]);
    expect((await order('sort=new'))[0]).toBe(ids[5]);
    expect((await list('sort=week')).items).toHaveLength(6);
    expect((await list('sort=week&week=prev')).items).toHaveLength(0);
    expect(await order('province=34')).toEqual([old.id]);
    expect((await list('province=78&sort=top')).items).toHaveLength(2);
    expect((await list('style=ege')).items).toHaveLength(1);
    expect((await list('style=safranbolu&sort=top&limit=48')).items).toHaveLength(2);
    for (const sort of ['trend', 'new', 'top']) {
      const seen: string[] = [];
      let cur = '';
      do {
        const page: any = await list(`sort=${sort}&limit=1${cur}`);
        seen.push(...page.items.map((x: any) => x.id));
        cur = page.next ? '&cursor=' + page.next : '';
      } while (cur);
      expect(new Set(seen).size, sort).toBe(sort === 'top' ? 2 : 7);
      expect(seen.length, sort).toBe(sort === 'top' ? 2 : 7);
    }
    const r1 = await publish(env, { remixOf: ids[2] });
    const r2 = await publish(env, { remixOf: r1.id });
    expect(await order('remixOf=' + ids[2])).toEqual([r1.id]);
    expect(r2.design.chain.map((c: any) => c.id)).toEqual([r1.id, ids[2]]);
    expect((await call(env, 'GET', `/api/designs/${ids[2]}`)).json.design.remixes).toBe(1);
    await call(env, 'DELETE', `/api/designs/${r1.id}`, { key: r1.editKey });
    expect((await call(env, 'GET', `/api/designs/${r2.id}`)).json.design.chain[0].id).toBeNull();
    expect((await call(env, 'GET', `/api/designs/${ids[2]}`)).json.design.remixes).toBe(0);
    for (const [q, code] of [
      ['sort=x', 'bad_sort'],
      ['province=34&sort=trend', 'bad_sort'],
      ['province=34&style=ege', 'one_filter_only'],
      ['province=0', 'bad_filter'],
      ['limit=500', 'bad_limit'],
      ['cursor=zzz', 'bad_cursor'],
      ["style=ege'--", 'bad_filter'],
    ])
      expect((await call(env, 'GET', '/api/designs?' + q)).code, q).toBe(code);
  });

  test('every list query runs through its index and sorts nothing', async () => {
    const env = await mk();
    await sql(env, 'SET enable_seqscan = off'); // the table is empty, so the planner would not bother
    await sql(env, 'SET enable_bitmapscan = off');
    const cases = [
      ['trend', null, [1]],
      ['new', null, [1]],
      ['week', null, [1, 1]],
      ['theme', null, [1, 1]],
      ['top', null, [1]],
      ['new', 'province', [34, 1]],
      ['top', 'province', [34, 1]],
      ['new', 'style', ['ege', 1]],
      ['top', 'style', ['ege', 1]],
      ['new', 'remixOf', ['aaaaaaaaaa', 1]],
    ] as const;
    for (const [sort, filter, given] of cases)
      for (const after of [false, true]) {
        const params: unknown[] = [...given];
        if (after) params.splice(-1, 0, 1, 'aaaaaaaaaa');
        const rows = await sql(env, 'EXPLAIN ' + listSql(sort, filter, after), params);
        const plan = rows.map(r => r['QUERY PLAN']).join('\n');
        expect(plan, `${sort} ${filter}`).toMatch(/Index Scan Backward using designs_/);
        expect(plan, `${sort} ${filter}`).not.toMatch(/Sort/);
      }
  });

  test('week starts Monday 00:00 in Turkey', () => {
    expect(weekOf(Date.UTC(2026, 11, 20, 20, 59) / 1000) + 1).toBe(weekOf(Date.UTC(2026, 11, 20, 21, 0) / 1000));
  });

  test('/api/mine', async () => {
    const env = await mk();
    const p = await publish(env);
    const r = await call(env, 'POST', '/api/mine', {
      body: { items: [{ id: p.id, key: p.editKey }, { id: p.id, key: 'nope' }, null] },
    });
    expect(r.json.items.map((x: any) => x.ok)).toEqual([true, false, false]);
    expect((await call(env, 'POST', '/api/mine', { body: { items: new Array(25).fill({}) } })).status).toBe(422);
  });
});

describe('rating, views, abuse', () => {
  test('one vote per device, changeable, not own, network cap, bayes', async () => {
    at(NOON);
    const env = await mk();
    const p = await publish(env, {}, { dev: 'owner' });
    expect((await rate(env, p.id, 5, 'owner')).code).toBe('own_design');
    for (const bad of [0, 6, 2.5, '5', null]) expect((await rate(env, p.id, bad, 'v1')).status).toBe(422);
    expect((await rate(env, p.id, 5, 'v1')).json.rating).toEqual({ count: 1, avg: 5 });
    expect((await rate(env, p.id, 2, 'v1')).json.rating).toEqual({ count: 1, avg: 2 });
    expect((await rate(env, p.id, 4, 'v2')).json.rating).toEqual({ count: 2, avg: 3 });
    const row = async () => (await sql(env, 'SELECT rn, rsum, bayes, hot, created FROM designs'))[0];
    const first = await row();
    expect(first.bayes).toBeCloseTo((17.5 + 6) / 7, 12);
    expect(first.hot).toBeCloseTo(Math.log10(Math.max(1, 1 + 6 - 5)) + (first.created - 1767225600) / 129600, 9);
    for (let i = 0; i < 8; i++) expect((await rate(env, p.id, 5, 'net' + i, '9.9.9.9')).status).toBe(200);
    expect((await rate(env, p.id, 5, 'net8', '9.9.9.9')).code).toBe('network_vote_limit');
    expect((await row()).rn).toBe(10);
    expect((await rate(env, p.id, 3, 'net0', '9.9.9.9')).status).toBe(200);
    expect((await rate(env, 'zzzzzzzzzz', 5, 'v1')).status).toBe(404);
  });

  test('rotating the device id does not pass the network cap, also in parallel and over IPv6', async () => {
    const env = await mk();
    const p = await publish(env);
    const all = await Promise.all(
      Array.from({ length: 30 }, (_, i) => rate(env, p.id, 5, 'rot' + i, `2001:db8::${i + 1}`)),
    );
    expect(all.filter(r => r.status === 200)).toHaveLength(8);
    expect((await sql(env, 'SELECT rn, rsum FROM designs'))[0]).toEqual({ rn: 8, rsum: 40 });
    expect(ipPrefix('2001:db8::1')).toBe(ipPrefix('2001:0db8:0:0:ffff:ffff:ffff:ffff'));
    expect(ipPrefix('2001:db8:0:1::1')).not.toBe(ipPrefix('2001:db8::1'));
    expect(ipPrefix('::ffff:1.2.3.4')).toBe('1.2.3.4');
    expect(ipPrefix('2001:db8:0:1::1', 4, 3)).toBe(ipPrefix('2001:db8:0:2::1', 4, 3)); // a whole /48 votes as one
    expect(ipPrefix('1.2.3.4', 3)).toBe('1.2.3');
    const from = (ip: string) => clientIp(new Request('https://ev.example', { headers: { [IP_HEADER]: ip } }));
    expect(from('2001:db8:0:1::1')).toBe(from('2001:db8:0:ff::1')); // one customer, a /56
    expect(from('2001:db8:0:100::1')).not.toBe(from('2001:db8:0:1::1'));
    expect(from('1.2.3.4')).toBe('1.2.3.4');
  });

  test('rate limits per IP hash and device; the IP and device id are not stored', async () => {
    at(NOON);
    const env = await mk();
    const post = (dev: string, ip: string) =>
      call(env, 'POST', '/api/designs', { dev, ip, body: { house: fullHouse() } });
    for (let i = 0; i < 12; i++) expect((await post('busy', '44.55.66.77')).status).toBe(201);
    const r = await post('busy', '44.55.66.77');
    expect([r.status, r.code]).toEqual([429, 'rate_limited']);
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await post('other', '44.55.66.77')).status).toBe(201);
    clock.ms += 3600_000;
    expect((await post('busy', '44.55.66.77')).status).toBe(201);
    const dump = JSON.stringify(
      await Promise.all(['limits', 'designs', 'ratings', 'raters', 'reports'].map(t => sql(env, 'SELECT * FROM ' + t))),
    );
    expect(dump).not.toMatch(/44\.55\.66|device-busy/);
    clock.ms += 3 * 86400_000;
    await cleanup(env);
    expect(await sql(env, 'SELECT * FROM limits')).toEqual([]);
  });

  test('with Turnstile every publish, report and photo set shows a token, verified on the server', async () => {
    at(NOON);
    const seen: string[] = [];
    const env = await mk({
      TURNSTILE_SECRET: 's',
      TURNSTILE_SITEKEY: 'site',
      fetch: (async (_: string, o: RequestInit) => {
        const t = JSON.parse(String(o.body)).response;
        seen.push(t);
        return Response.json({ success: t === 'good' });
      }) as typeof fetch,
    });
    const post = (path: string, body: object, token?: string) =>
      call(env, 'POST', path, {
        dev: 'ts' + next(),
        headers: token ? { 'x-turnstile': token } : {},
        body,
      });
    const house = { house: fullHouse() };
    const need = await post('/api/designs', house);
    expect([need.status, need.code, need.json.error.siteKey]).toEqual([403, 'challenge_required', 'site']);
    expect((await post('/api/designs', house, 'bad')).code).toBe('challenge_required');
    const made = await post('/api/designs', house, 'good');
    expect(made.status).toBe(201);
    const report = `/api/designs/${made.json.id}/report`;
    expect((await post(report, { reason: 'spam' })).code).toBe('challenge_required');
    expect((await post(report, { reason: 'spam' }, 'good')).status).toBe(202);
    const photos = { consent: PHOTO_RULES.consent };
    expect((await post('/api/photos', photos)).code).toBe('challenge_required');
    expect((await post('/api/photos', photos, 'good')).status).toBe(201);
    expect(seen).toEqual(['bad', 'good', 'good', 'good']);
    env.fetch = async () => Promise.reject(new Error('down'));
    expect((await post('/api/designs', house, 'good')).code).toBe('challenge_unavailable');
  });

  test('with Turnstile a device nobody has seen shows a token before its first tea, and only then', async () => {
    at(NOON);
    let asked = 0;
    const env = await mk({
      TURNSTILE_SECRET: 's',
      TURNSTILE_SITEKEY: 'site',
      fetch: (async () => {
        asked++;
        return Response.json({ success: true });
      }) as unknown as typeof fetch,
    });
    const send = (method: string, path: string, dev: string, body: object, token = false) =>
      call(env, method, path, { dev, headers: token ? { 'x-turnstile': 't' } : {}, body });
    const house = { house: fullHouse() };
    const [a, b] = [
      (await send('POST', '/api/designs', 'owner1', house, true)).json.id,
      (await send('POST', '/api/designs', 'owner2', house, true)).json.id,
    ];
    asked = 0;
    const tea = (dev: string, id: string, token = false) =>
      send('PUT', `/api/designs/${id}/rating`, dev, { stars: 5 }, token);
    // a new device id for every vote gets nowhere
    for (let i = 0; i < 3; i++) expect((await tea('robot' + i, a)).code).toBe('challenge_required');
    expect((await sql(env, 'SELECT rn FROM designs WHERE id = $1', [a]))[0].rn).toBe(0);
    expect((await tea('guest', a, true)).status).toBe(200);
    expect((await tea('guest', b)).status).toBe(200);
    expect((await tea('guest', a)).status).toBe(200);
    expect((await tea('owner1', b)).status).toBe(200); // publishing has shown it already
    expect(asked).toBe(1);
  });

  test('the first try without a token does not use up the limits', async () => {
    at(NOON);
    const env = await mk({
      TURNSTILE_SECRET: 's',
      TURNSTILE_SITEKEY: 'site',
      fetch: (async () => Response.json({ success: true })) as unknown as typeof fetch,
    });
    let scored = 0;
    env.usta = () => ++scored;
    const post = (path: string, body: object, token: boolean) =>
      call(env, 'POST', path, { dev: 'human', headers: token ? { 'x-turnstile': 't' } : {}, body });
    for (let i = 0; i < 4; i++) {
      expect((await post('/api/photos', { consent: PHOTO_RULES.consent }, false)).code).toBe('challenge_required');
      expect((await post('/api/photos', { consent: PHOTO_RULES.consent }, true)).status).toBe(201);
    }
    expect((await post('/api/photos', { consent: PHOTO_RULES.consent }, true)).code).toBe('rate_limited');
    for (let i = 0; i < 20; i++) await post('/api/designs', { house: fullHouse() }, false);
    expect(scored).toBe(0); // the expensive part comes after every check
    expect((await post('/api/designs', { house: fullHouse() }, true)).status).toBe(201);
    expect(scored).toBe(1);
  });

  test('one address cannot push the views of a house', async () => {
    at(NOON);
    const env = await mk();
    const p = await publish(env);
    for (let i = 0; i < 30; i++) {
      clock.ms += 61_000;
      await call(env, 'POST', `/api/designs/${p.id}/view`, { ip: '10.5.5.5' });
    }
    expect((await call(env, 'GET', `/api/designs/${p.id}`)).json.design.views).toBe(6);
  });

  test('views are counted and throttled', async () => {
    const env = await mk();
    const p = await publish(env);
    for (let i = 0; i < 9; i++)
      expect((await call(env, 'POST', `/api/designs/${p.id}/view`, { ip: '3.3.3.3' })).status).toBe(204);
    expect((await call(env, 'GET', `/api/designs/${p.id}`)).json.design.views).toBe(2);
  });

  test('reports: five reasons, auto hide needs different networks, popular houses are protected', async () => {
    at(NOON);
    const env = await mk();
    const rep = (id: string, dev: string, ip: string, reason = 'spam') =>
      call(env, 'POST', `/api/designs/${id}/report`, {
        dev,
        ip,
        body: { reason, note: 'kötü\u0000' + 'x'.repeat(300) },
      });
    const a = await publish(env);
    for (const reason of ['x', 'image', 'name']) expect((await rep(a.id, 'r0', '1.1.1.1', reason)).status).toBe(422);
    for (const [i, reason] of REPORT_REASONS.entries())
      expect((await rep(a.id, 'same' + i, '1.1.1.1', reason)).status).toBe(202);
    expect((await call(env, 'GET', `/api/designs/${a.id}`)).status).toBe(200);
    expect([...(await sql(env, 'SELECT note FROM reports'))[0].note]).toHaveLength(200);
    for (let i = 2; i < 9; i++) await rep(a.id, 'near' + i, '1.1.1.' + i); // neighbours count as one network
    expect((await call(env, 'GET', `/api/designs/${a.id}`)).status).toBe(200);
    for (let i = 2; i < 6; i++) await rep(a.id, 'far' + i, `1.1.${i}.1`);
    const gone = await call(env, 'GET', `/api/designs/${a.id}`);
    expect([gone.status, gone.code]).toEqual([410, 'hidden']);
    expect((await call(env, 'GET', '/api/designs')).json.items).toEqual([]);
    const good = await publish(env);
    for (let i = 0; i < 10; i++) await rate(env, good.id, 5, 'g' + i);
    for (let i = 0; i < 9; i++) await rep(good.id, 'mob' + i, `2.2.${i}.2`);
    expect((await call(env, 'GET', `/api/designs/${good.id}`)).status).toBe(200);
    expect([hideThreshold(0), hideThreshold(50)]).toEqual([5, 15]);
  });
});

describe('event counters', () => {
  test('beacon bodies, allowed names, rate limit, admin table', async () => {
    at(NOON);
    const env = await mk();
    const send = (body: unknown, o: Opt = {}) =>
      call(env, 'POST', '/api/e', { body, type: 'text/plain;charset=UTF-8', ip: '5.5.5.5', ...o });
    expect((await send({ e: 'publish_ok', n: 1 })).status).toBe(204);
    expect((await send({ e: 'publish_ok', n: 3 })).status).toBe(204);
    for (const e of EVENT_NAMES) await send({ e });
    for (const bad of [
      { e: 'x' },
      { e: 'rate', n: 11 },
      { e: 'rate', n: -1 },
      { e: 'rate', n: 1.5 },
      '{',
      'x'.repeat(300),
    ])
      expect((await send(bad)).status).toBeGreaterThanOrEqual(400);
    expect((await send({ e: 'rate' }, { headers: { origin: 'https://evil.example' } })).code).toBe('bad_origin');
    clock.ms -= 40 * 86400_000;
    await send({ e: 'rate' }, { ip: '5.5.5.6' });
    at(NOON);
    const t = (await admin(env, 'GET', 'stats')).json;
    expect(t.events).toEqual([...EVENT_NAMES]);
    expect(t.days).toHaveLength(1);
    expect(t.days[0]).toMatchObject({ day: '2026-12-23', counts: { publish_ok: 5, rate: 1 } });
    let last = 204;
    for (let i = 0; i < 80; i++) last = (await send({ e: 'rate' }, { ip: '6.6.6.6' })).status;
    expect(last).toBe(429);
    expect(Object.keys((await sql(env, 'SELECT * FROM counters'))[0])).toEqual(['day', 'event', 'n']);
  });

  test('a visit with a source counts a second time under that source, whatever is sent', async () => {
    at(NOON);
    const env = await mk();
    const send = (body: unknown) => call(env, 'POST', '/api/e', { body, type: 'text/plain;charset=UTF-8' });
    for (const e of ['land', 'first_change', 'publish_ok']) await send({ e, s: 'google' });
    await send({ e: 'land', s: 'instagram' });
    // not on the list, and not even a word
    for (const s of ['evil"><b>', 7, {}, '']) expect((await send({ e: 'land', s })).status).toBe(204);
    await send({ e: 'land' });
    await send({ e: 'rate', s: 'google' }); // only three of the events are kept by source
    const t = (await admin(env, 'GET', 'stats')).json;
    expect(t.sourced).toEqual(['land', 'first_change', 'publish_ok']);
    expect(t.days).toEqual([
      {
        day: '2026-12-23',
        counts: { land: 7, first_change: 1, publish_ok: 1, rate: 1 },
        from: [
          { source: 'google', counts: { land: 1, first_change: 1, publish_ok: 1 } },
          { source: 'instagram', counts: { land: 1 } },
          { source: 'other', counts: { land: 4 } },
        ],
      },
    ]);
  });
});

describe('province league', () => {
  const house = (province: number) => ({ province, house: fullHouse('Lig Evi') });

  test('month borders are Turkish', () => {
    expect(monthOf(Date.UTC(2026, 11, 31, 20, 59) / 1000)).toBe('2026-12');
    expect(monthOf(Date.UTC(2026, 11, 31, 21, 0) / 1000)).toBe('2027-01');
    expect(monthRange('2026-12')[0]).toBe(Date.UTC(2026, 10, 30, 21) / 1000);
  });

  test('the best 20, at most 3 per device, only listed designs with a province; a rating is worth more than none', async () => {
    at(NOON);
    const env = await mk();
    for (let i = 0; i < 23; i++) await publish(env, house(78)); // 23 devices: best 20 count
    for (let i = 0; i < 5; i++) await publish(env, house(34), { dev: 'spammer' }); // one device: 3 count
    await publish(env, { province: null, house: fullHouse('Lig Evi') });
    await publish(env, { ...house(35), listed: false });
    const star = await publish(env, house(34), { dev: 'other' });
    for (let i = 0; i < 4; i++) await rate(env, star.id, 5, 'l' + i);
    await call(env, 'PUT', `/api/designs/${star.id}/image/thumb`, {
      key: star.editKey,
      raw: webp(768, 960),
      type: 'image/webp',
    });
    await updateLeague(env);
    const r = (await call(env, 'GET', '/api/league')).json;
    expect(r.month).toBe('2026-12');
    expect(r.previous).toBeUndefined();
    const bayes = (17.5 + 20) / 9;
    expect(r.rows.map((x: any) => [x.province, x.designs, x.score])).toEqual([
      [78, 23, 20],
      [34, 6, Math.round((3 + bayes) * 100) / 100],
    ]);
    expect(r.rows[1].best).toMatchObject({ id: star.id, name: 'Lig Evi', thumb: expect.stringMatching(/^\/i\//) });
    await admin(env, 'POST', 'act', { action: 'hide', ids: [star.id] });
    expect((await call(env, 'GET', '/api/league')).json.rows[1].best).toBeNull(); // until the next run
    await updateLeague(env);
    expect((await call(env, 'GET', '/api/league')).json.rows[1]).toMatchObject({
      province: 34,
      designs: 5,
      score: 3,
    });
  });

  test('few designs: the previous month comes along; a month closes after its first day', async () => {
    const env = await mk();
    at(Date.UTC(2026, 11, 31, 12));
    const dec = await publish(env, house(78));
    at(Date.UTC(2027, 0, 1, 6)); // still inside the closing day
    await publish(env, house(34));
    await updateLeague(env);
    let r = (await call(env, 'GET', '/api/league')).json;
    expect(r).toMatchObject({
      month: '2027-01',
      rows: [{ province: 34, designs: 1 }],
      previous: { month: '2026-12', rows: [{ province: 78, score: 1 }] },
    });
    at(Date.UTC(2027, 0, 5));
    for (let i = 0; i < 4; i++) await rate(env, dec.id, 5, 'late' + i);
    await updateLeague(env);
    r = (await call(env, 'GET', '/api/league?month=2026-12')).json;
    expect(r.rows[0].score).toBe(1);
    expect((await call(env, 'GET', '/api/league?month=2026-13')).code).toBe('bad_filter');
    expect((await call(env, 'GET', "/api/league?month=2026-12'")).status).toBe(400);
  });

  test('in the first minutes of a year the result of December is there', async () => {
    const env = await mk();
    at(Date.UTC(2026, 11, 20));
    for (const plate of [34, 41, 48, 16, 53, 35]) await publish(env, house(plate));
    await updateLeague(env);
    at(Date.UTC(2026, 11, 31, 21, 1)); // 00:01 on 1 January in Turkey, before and after the timer
    for (let run = 0; run < 2; run++) {
      const r = (await call(env, 'GET', '/api/league')).json;
      expect(r).toMatchObject({ month: '2027-01', rows: [], previous: { month: '2026-12' } });
      expect(r.previous.rows).toHaveLength(6);
      await updateLeague(env);
    }
  });
});

describe('pictures', () => {
  test('cleaner removes metadata, odd application segments and trailing data', () => {
    const j = cleanImage(jpeg())!;
    expect([j.type, j.w, j.h]).toEqual(['image/jpeg', 1200, 630]);
    const t = Buffer.from(j.bytes).toString('latin1');
    expect(t).not.toMatch(/GPS-SECRET|a comment|TRAILING|APP0|JFXX/);
    expect(t).toContain('JFIF');
    expect([...j.bytes.subarray(-9)]).toEqual([0x12, 0xff, 0, 0x34, 0xff, 0xd0, 0x56, 0xff, 0xd9]);
    const w = cleanImage(webp(768, 960))!;
    expect([w.type, w.w, w.h]).toEqual(['image/webp', 768, 960]);
    expect(Buffer.from(w.bytes).toString('latin1')).not.toMatch(/GPS-SECRET|EXIF/);
    expect(cleanImage(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
    expect(cleanImage(jpeg().subarray(0, 40))).toBeNull();
    expect(cleanImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))).toBeNull();
    let s = 7;
    for (let i = 0; i < 4000; i++) {
      // damaged files: null or an image, never a throw
      const b = (i & 1 ? jpeg() : webp(768, 960)).slice();
      for (let k = 0; k < 3; k++) {
        s = (s * 48271) % 2147483647;
        b[s % b.length] = (s >> 8) & 255;
      }
      cleanImage(b);
    }
  });

  test('upload rules, serving, replacement, review gate', async () => {
    at(NOON);
    const env = await mk();
    const p = await publish(env);
    const up = (kind: string, raw: Uint8Array, key = p.editKey, type = 'image/jpeg') =>
      call(env, 'PUT', `/api/designs/${p.id}/image/${kind}`, { key, raw, type });
    expect((await up('og', jpeg(), '1'.repeat(32))).status).toBe(403);
    expect((await up('og', jpeg(1200, 631))).code).toBe('bad_image_size');
    expect((await up('og', webp(1200, 630))).code).toBe('bad_image');
    expect((await up('og', new Uint8Array(400_000))).status).toBe(413);
    for (const [w, h] of [
      [768, 1000],
      [640, 480],
      [479, 599],
      [964, 1205],
    ])
      expect((await up('thumb', jpeg(w, h))).code, `${w}x${h}`).toBe('bad_image_size');
    for (const [w, h] of [
      [480, 600],
      [768, 960],
      [960, 1200],
    ])
      expect((await up('thumb', jpeg(w, h))).status, `${w}x${h}`).toBe(201);
    expect((await up('thumb', jpeg(768, 960, 160_000))).status).toBe(413);
    expect((await up('nope', jpeg())).status).toBe(404);
    const a = await up('og', jpeg());
    expect(a.status).toBe(201);
    const got = await call(env, 'GET', a.json.url);
    expect([got.status, got.headers.get('content-type'), got.headers.get('x-content-type-options')]).toEqual([
      200,
      'image/jpeg',
      'nosniff',
    ]);
    expect(got.text).not.toContain('GPS-SECRET');
    const b = await up('og', jpeg());
    expect((await call(env, 'GET', a.json.url)).status).toBe(404);
    expect((await call(env, 'GET', `/i/${p.id}/og-..%2F..%2Fx.jpg`)).status).toBe(404);
    env.IMAGE_GATE = 'review';
    expect((await call(env, 'GET', b.json.url)).status).toBe(404); // guessing the address does not help either
    expect((await call(env, 'GET', '/api/designs')).json.items[0].thumb).toBeNull();
    expect((await call(env, 'GET', `/e/${p.id}`)).text).toContain('og-default.jpg');
    await pass(env, p.id);
    expect((await call(env, 'GET', '/api/designs')).json.items[0].thumb).toBeTruthy();
    expect((await call(env, 'GET', `/e/${p.id}`)).text).toContain(
      `og:image" content="https://ev.example${b.json.url}"`,
    );
    await up('og', jpeg());
    expect((await call(env, 'GET', '/api/designs')).json.items[0].thumb).toBeNull();
  });
});

describe('moderation', () => {
  test('queues, find, hide, unhide, approve, drop pictures, delete', async () => {
    at(NOON);
    const env = await mk();
    const p = await publish(env);
    expect((await admin(env, 'GET', 'queue?kind=new')).json.items).toHaveLength(1);
    await call(env, 'POST', `/api/designs/${p.id}/report`, { dev: 'q', body: { reason: 'insult', note: 'bak' } });
    const item = (await admin(env, 'GET', 'queue?kind=reported')).json.items[0];
    expect(item).toMatchObject({
      reportCount: 1,
      byDevice: 1,
      banned: false,
      reports: [{ reason: 'insult', note: 'bak' }],
    });
    await call(env, 'PUT', `/api/designs/${p.id}/image/og`, { key: p.editKey, raw: jpeg() });
    expect((await admin(env, 'POST', 'act', { action: 'hide', ids: [p.id, 'zzzzzzzzzz'] })).json.done).toEqual([p.id]);
    expect((await call(env, 'GET', `/api/designs/${p.id}`)).status).toBe(410);
    expect(
      (await call(env, 'PUT', `/api/designs/${p.id}`, { key: p.editKey, body: { house: fullHouse() } })).status,
    ).toBe(410);
    const hidden = (await admin(env, 'GET', 'queue?kind=hidden')).json.items[0];
    expect((await call(env, 'GET', hidden.og)).status).toBe(404);
    expect((await admin(env, 'GET', 'img/' + hidden.og.slice(3))).status).toBe(200);
    await pass(env, p.id, 'unhide');
    expect((await call(env, 'GET', `/api/designs/${p.id}`)).status).toBe(200);
    expect((await admin(env, 'GET', 'queue?kind=new')).json.items).toEqual([]);
    expect((await admin(env, 'GET', 'queue?kind=reported')).json.items).toEqual([]);
    await call(env, 'PUT', `/api/designs/${p.id}`, { key: p.editKey, body: { house: fullHouse('Başka Ad') } });
    expect((await admin(env, 'GET', 'queue?kind=new')).json.items).toHaveLength(1);
    const og = (await call(env, 'GET', `/api/designs/${p.id}`)).json.design.og;
    await admin(env, 'POST', 'act', { action: 'drop_images', ids: [p.id] });
    expect((await call(env, 'GET', `/api/designs/${p.id}`)).json.design.og).toBeNull();
    expect((await call(env, 'GET', og)).status).toBe(404);
    await admin(env, 'POST', 'act', { action: 'delete', ids: [p.id] });
    expect((await call(env, 'GET', `/api/designs/${p.id}`)).status).toBe(404);
    expect((await admin(env, 'POST', 'act', { action: 'drop', ids: ['x'] })).status).toBe(422);
    expect((await admin(env, 'POST', 'act', { action: 'hide', ids: new Array(31).fill(p.id) })).status).toBe(422);
    expect((await admin(env, 'GET', 'queue?kind=x')).status).toBe(400);
  });

  test('an admin passes only what was on the screen, and a passed house is checked again after a change', async () => {
    at(NOON);
    const env = await mk();
    const p = await publish(env);
    const save = (name: string) =>
      call(env, 'PUT', `/api/designs/${p.id}`, { key: p.editKey, body: { house: fullHouse(name), author: 'Ayşe' } });
    const open = async () => (await admin(env, 'GET', 'queue?kind=new')).json.items;
    const [seen] = await open();
    await save('Yeni Ad'); // while the admin was looking
    const act = (content: unknown) => admin(env, 'POST', 'act', { action: 'approve', ids: [p.id], content });
    for (const content of [{ [p.id]: seen.content }, {}, undefined, 'x'])
      expect((await act(content)).json.done).toEqual([]);
    expect(await open()).toHaveLength(1);
    expect((await pass(env, p.id)).json.done).toEqual([p.id]);
    expect(await open()).toEqual([]);
    await save('Yeni Ad'); // nothing new
    expect(await open()).toEqual([]);
    await save('Bambaşka');
    expect(await open()).toHaveLength(1);
    // an update that was judged while the admin passed the old name
    await pass(env, p.id);
    env.moderator = async () => {
      await pass(env, p.id);
      return { name: 'ok', author: 'ok' };
    };
    await save('Arada Değişen');
    expect(await open()).toHaveLength(1);
  });

  test('the full list keeps approved, link-only and hidden houses, newest first', async () => {
    at(NOON);
    const env = await mk();
    const ids: string[] = [];
    for (const listed of [true, false, true]) {
      clock.ms += 1000;
      ids.unshift((await publish(env, { listed })).id);
    }
    await pass(env, ids[2]);
    await pass(env, ids[1]);
    await admin(env, 'POST', 'act', { action: 'hide', ids: [ids[0]] });
    expect((await admin(env, 'GET', 'queue?kind=new')).json.items).toEqual([]);
    const all = (await admin(env, 'GET', 'queue?kind=all')).json.items;
    expect(all.map((x: any) => x.id)).toEqual(ids);
    expect(all).toMatchObject([{ status: 2 }, { reviewed: true, listed: false }, { reviewed: true, listed: true }]);
  });

  test('search: id, link, or a part of a name without minding capitals and Turkish marks; the houses of a device', async () => {
    at(NOON);
    const env = await mk();
    const make = async (name: string, author: string, dev: string) => {
      clock.ms += 1000;
      return (await publish(env, { house: fullHouse(name), author, province: 34 }, { dev })).id;
    };
    const a = await make('Işıklı Çardak', 'Gülşen', 'one'),
      b = await make('Yüzde 100 Ev', 'İbrahim', 'one'),
      c = await make('Dere Boyu', 'Ayşe', 'two');
    const list = async (kind: string, q: string) =>
      (await admin(env, 'GET', `queue?kind=${kind}&q=${encodeURIComponent(q)}`)).json;
    const found = async (q: string) => (await list('search', q)).items.map((x: any) => x.id);
    for (const q of [a, `https://ev.example/e/${a}`, `/e/${a}?x=1#y`, 'IŞIK', 'isikli cardak', ' gulsen ', 'GÜLŞEN'])
      expect(await found(q), q).toEqual([a]);
    expect(await found('ibrahim')).toEqual([b]);
    expect(await found('AYSE')).toEqual([c]);
    for (const q of ['%', '_', 'zzzzzzzzzz', "' OR true --", '\\']) expect(await found(q), q).toEqual([]);
    const [item] = (await list('search', a)).items;
    expect(item).toMatchObject({ provinceName: 'İstanbul', byDevice: 2 });
    expect((await list('device', item.device)).items.map((x: any) => x.id)).toEqual([b, a]);
    for (const q of ['', '  ', 'x'.repeat(201)])
      expect((await admin(env, 'GET', `queue?kind=search&q=${encodeURIComponent(q)}`)).status).toBe(422);
    expect((await admin(env, 'GET', 'queue?kind=device')).status).toBe(422);
    for (const kind of ['toString', '__proto__'])
      expect((await admin(env, 'GET', 'queue?kind=' + kind)).status).toBe(400);
  });

  test('what waits in each tab', async () => {
    at(NOON);
    const env = await mk();
    const count = async () => (await admin(env, 'GET', 'waiting')).json;
    expect(await count()).toEqual({ new: 0, reported: 0, flagged: 0, names: 0, photos: 0 });
    const p = await publish(env);
    await publish(env);
    await call(env, 'POST', `/api/designs/${p.id}/report`, { dev: 'q', body: { reason: 'spam' } });
    expect(await count()).toMatchObject({ new: 2, reported: 1, photos: 0 });
    await pass(env, p.id);
    expect(await count()).toMatchObject({ new: 1, reported: 0 });
    await admin(env, 'POST', 'logout', {});
    expect((await admin(env, 'GET', 'waiting')).status).toBe(401);
  });

  test('queue paging', async () => {
    at(NOON);
    const env = await mk();
    for (let i = 0; i < 35; i++) {
      clock.ms += 1000;
      await publish(env);
    }
    const a = (await admin(env, 'GET', 'queue?kind=new')).json;
    const b = (await admin(env, 'GET', 'queue?kind=new&cursor=' + a.next)).json;
    expect([a.items.length, b.items.length, b.next]).toEqual([30, 5, null]);
    const s = (await admin(env, 'GET', 'queue?kind=search&q=ayse&cursor=' + a.next)).json;
    expect(s.items.map((x: any) => x.id)).toEqual(b.items.map((x: any) => x.id));
    expect(new Set([...a.items, ...b.items].map((x: any) => x.id)).size).toBe(35);
  });

  test('ban: the device can no longer publish, update, rate or report; all its designs hidden in one go', async () => {
    at(NOON);
    const env = await mk();
    const a = await publish(env, {}, { dev: 'bad' }),
      b = await publish(env, {}, { dev: 'bad' }),
      good = await publish(env);
    expect((await admin(env, 'POST', 'act', { action: 'ban', ids: [a.id], hide: true })).json.done).toEqual([a.id]);
    for (const id of [a.id, b.id]) expect((await call(env, 'GET', `/api/designs/${id}`)).status).toBe(410);
    expect((await call(env, 'POST', '/api/designs', { dev: 'bad', body: { house: fullHouse() } })).code).toBe('banned');
    expect((await rate(env, good.id, 1, 'bad')).code).toBe('banned');
    expect(
      (await call(env, 'POST', `/api/designs/${good.id}/report`, { dev: 'bad', body: { reason: 'spam' } })).code,
    ).toBe('banned');
    const banned = (await admin(env, 'GET', 'banned')).json.items;
    expect(banned).toMatchObject([{ designs: 2 }]);
    await pass(env, a.id, 'unhide');
    expect(
      (await call(env, 'PUT', `/api/designs/${a.id}`, { key: a.editKey, body: { house: fullHouse() } })).code,
    ).toBe('banned');
    expect((await call(env, 'PUT', `/api/designs/${a.id}/image/og`, { key: a.editKey, raw: jpeg() })).code).toBe(
      'banned',
    );
    expect((await call(env, 'DELETE', `/api/designs/${a.id}`, { key: a.editKey })).status).toBe(204);
    await admin(env, 'POST', 'act', { action: 'unban', devices: [banned[0].device] });
    expect((await rate(env, good.id, 4, 'bad')).status).toBe(200);
  });

  test('the page at /yonetim: strict headers, only its three files', async () => {
    const env = await mk({ adminFiles: { 'index.html': '<!doctype html>', 'app.js': '1', 'app.css': 'a{}' } });
    const page = await call(env, 'GET', '/yonetim');
    expect(page.status).toBe(200);
    expect(page.headers.get('x-robots-tag')).toContain('noindex');
    expect(page.headers.get('content-security-policy')).toContain(
      "default-src 'none'; script-src 'self' https://challenges.cloudflare.com;",
    );
    expect(page.headers.get('cache-control')).toBe('no-store');
    expect((await call(env, 'GET', '/yonetim/app.js')).headers.get('content-type')).toContain('javascript');
    for (const p of ['/yonetim/x', '/yonetim/__proto__', '/yonetim/constructor'])
      expect((await call(env, 'GET', p)).status, p).toBe(404);
    expect((await call({ ...env, access: undefined }, 'GET', '/yonetim')).status).toBe(404);
  });
});

describe('ready houses', () => {
  test('seeding publishes under fixed ids and can be repeated', async () => {
    at(NOON);
    const env = await mk();
    const ready = [
      {
        id: 'birgi_hayatli',
        title: { tr: 'Birgi evi', en: 'Birgi house' },
        story: { tr: '', en: '' },
        province: 35,
        sources: [],
        house: fullHouse('', { province: 35 }),
      },
    ];
    const first = await seed(env, ready);
    expect(first.failed).toEqual([]);
    const second = await seed(env, ready);
    expect(second.done).toEqual(first.done);
    const id = seedId('birgi_hayatli');
    expect(id).toMatch(/^[0-9a-z]{10}$/);
    expect(await sql(env, 'SELECT id, author, name, owner, reviewed FROM designs')).toEqual([
      { id, author: 'evtasarla', name: 'Birgi evi', owner: 'seed', reviewed: true },
    ]);
    await updateLeague(env);
    expect((await call(env, 'GET', '/api/league')).json.rows).toEqual([]); // ready houses do not compete
  });
});
