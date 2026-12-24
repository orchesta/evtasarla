import { describe, expect, test } from 'vitest';
import { PHOTO_RULES } from '../../app/api/types.ts';
import { cleanup } from '../../server/api.ts';
import type { Files } from '../../server/files.ts';
import type { Env } from '../../server/http.ts';
import { admin, call, clock, jpeg, mk, type Opt, sql, webp } from './helpers.ts';

const text = {
  province: 78,
  place: 'Yörük köyü',
  story: 'Dedemin evi.\nÇatısı kiremit.',
  credit: 'Ayşe',
  consent: PHOTO_RULES.consent,
};
const start = (env: Env, body: object = {}, o: Opt = {}) =>
  call(env, 'POST', '/api/photos', { dev: 'p1', body: { ...text, ...body }, ...o });
const put = (env: Env, set: { id: string; key: string }, n: number, raw = jpeg(1600, 1200)) =>
  call(env, 'PUT', `/api/photos/${set.id}/${n}`, { key: set.key, raw });
const rows = async (env: Env, table: string) => (await sql(env, `SELECT 1 FROM ${table}`)).length;

describe('photos of real houses', () => {
  test('text, photos, admin list, picture without its metadata', async () => {
    const env = await mk();
    const made = await start(env);
    expect(made.status).toBe(201);
    expect((await put(env, made.json, 1)).status).toBe(201);
    expect((await put(env, made.json, 2)).status).toBe(201);
    expect((await put(env, made.json, 2)).status).toBe(201); // sent again after a lost answer
    const { items } = (await admin(env, 'GET', 'photos')).json;
    expect(items).toMatchObject([
      { id: made.json.id, province: 78, place: 'Yörük köyü', story: text.story, credit: 'Ayşe', photos: [1, 2] },
    ]);
    expect(JSON.stringify(items)).not.toContain(made.json.key);
    const picture = await admin(env, 'GET', `photo/${made.json.id}/1`);
    expect(picture.headers.get('content-type')).toBe('image/jpeg');
    expect(picture.headers.get('cache-control')).toBe('no-store');
    expect(picture.text).not.toMatch(/GPS-SECRET|TRAILING|a comment/);
  });

  test('nobody but the admin sees a photo', async () => {
    const env = await mk(),
      { json: set } = await start(env);
    await put(env, set, 1);
    for (const path of [`/i/${set.id}/1.jpg`, `/api/photos/${set.id}`, `/api/photos/${set.id}/1`, '/api/photos'])
      expect((await call(env, 'GET', path)).status, path).toBeGreaterThanOrEqual(404);
    expect((await call(env, 'GET', `/api/admin/photo/${set.id}/1`)).status).toBe(401);
    expect((await call(env, 'GET', '/api/designs?sort=new')).text).not.toContain(set.id);
    expect(await env.images.get(`${set.id}/1.jpg`)).toBeNull();
  });

  test('needs the permission and clean fields', async () => {
    const env = await mk();
    expect((await start(env, { consent: undefined })).json.error).toMatchObject({ field: 'consent' });
    expect((await start(env, { consent: PHOTO_RULES.consent + 1 })).status).toBe(422);
    expect((await start(env, { province: 82 })).json.error).toMatchObject({ field: 'province' });
    expect((await start(env, { story: 'x'.repeat(PHOTO_RULES.story + 1) })).json.error).toMatchObject({
      code: 'text_too_long',
      field: 'story',
    });
    expect((await start(env, { place: 5 })).status).toBe(422);
    expect((await start(env, {}, { dev: undefined })).code).toBe('device_required');
    expect(await rows(env, 'photo_sets')).toBe(0);
  });

  test('takes JPEG photos of a sensible size, six at most', async () => {
    const env = await mk(),
      { json: set } = await start(env);
    expect((await put(env, set, 1, webp(1600, 1200))).code).toBe('bad_image');
    expect((await put(env, set, 1, new TextEncoder().encode('<svg/>'))).code).toBe('bad_image');
    expect((await put(env, set, 1, jpeg(4000, 3000))).code).toBe('bad_image_size');
    expect((await put(env, set, 1, jpeg(300, 200))).code).toBe('bad_image_size');
    expect((await put(env, set, 1, jpeg(1600, 1200, PHOTO_RULES.bytes))).status).toBe(413);
    expect((await put(env, set, PHOTO_RULES.photos + 1)).status).toBe(404);
    expect((await put(env, set, 0)).status).toBe(404);
    expect((await put(env, { ...set, key: '0'.repeat(32) }, 1)).code).toBe('wrong_edit_key');
    expect(await rows(env, 'photos')).toBe(0);
  });

  test('once a person has looked, the photos are deleted and only the text stays', async () => {
    const env = await mk(),
      { json: set } = await start(env);
    await put(env, set, 1);
    await put(env, set, 2);
    expect((await admin(env, 'POST', 'photos', { action: 'done', id: set.id })).status).toBe(200);
    for (const n of [1, 2]) expect(await env.photos!.get(`${set.id}/${n}.jpg`)).toBeNull();
    expect(await rows(env, 'photos')).toBe(0);
    expect((await admin(env, 'GET', 'photos')).json.items).toEqual([]);
    expect((await admin(env, 'GET', 'photos?kind=seen')).json.items).toMatchObject([
      { id: set.id, place: 'Yörük köyü', photos: [] },
    ]);
    expect((await put(env, set, 3)).code).toBe('photos_closed');
    expect((await admin(env, 'GET', 'log')).json.items[0]).toMatchObject({
      admin: 'test',
      action: 'photos done',
      target: set.id,
    });
  });

  test('the sender takes everything back, also the text of a set that was looked at', async () => {
    const env = await mk(),
      { json: set } = await start(env);
    await put(env, set, 1);
    expect((await call(env, 'DELETE', `/api/photos/${set.id}`, { key: '0'.repeat(32) })).status).toBe(403);
    expect((await call(env, 'DELETE', `/api/photos/${set.id}`, { key: set.key })).status).toBe(204);
    expect(await env.photos!.get(`${set.id}/1.jpg`)).toBeNull();
    const { json: seen } = await start(env);
    await put(env, seen, 1);
    await admin(env, 'POST', 'photos', { action: 'done', id: seen.id });
    expect((await call(env, 'DELETE', `/api/photos/${seen.id}`, { key: seen.key })).status).toBe(204);
    expect([await rows(env, 'photo_sets'), await rows(env, 'photos')]).toEqual([0, 0]);
  });

  test('a photo that arrives while the set is taken back leaves nothing behind', async () => {
    const env = await mk(),
      files = env.photos!,
      { json: set } = await start(env);
    const slow: Files = {
      get: k => files.get(k),
      delete: k => files.delete(k),
      put: async (k, v, type) => {
        await call(env, 'DELETE', `/api/photos/${set.id}`, { key: set.key });
        return files.put(k, v, type);
      },
    };
    expect((await put({ ...env, photos: slow }, set, 1)).status).toBe(404);
    expect(await files.get(`${set.id}/1.jpg`)).toBeNull();
    expect(await rows(env, 'photos')).toBe(0);
  });

  test('ban deletes the set and refuses the device', async () => {
    const env = await mk(),
      { json: set } = await start(env);
    await put(env, set, 1);
    await admin(env, 'POST', 'photos', { action: 'ban', id: set.id });
    expect(await rows(env, 'photo_sets')).toBe(0);
    expect((await start(env)).code).toBe('banned');
  });

  test('a file that does not open as a picture is refused and not stored', async () => {
    const env = await mk({ redraw: async () => null }),
      { json: set } = await start(env);
    expect((await put(env, set, 1)).code).toBe('bad_image');
    expect(await env.photos!.get(`${set.id}/1.jpg`)).toBeNull();
    expect(await rows(env, 'photos')).toBe(0);
  });

  test('one device cannot fill the queue, whatever the day', async () => {
    const env = await mk(),
      t0 = clock.ms;
    try {
      for (let i = 0; i < PHOTO_RULES.waiting / PHOTO_RULES.photos; i++) {
        const { json: set } = await start(env);
        for (let n = 1; n <= PHOTO_RULES.photos; n++) expect((await put(env, set, n)).status).toBe(201);
      }
      clock.ms += 86400_000;
      expect((await start(env)).code).toBe('photos_waiting');
      const [first] = (await admin(env, 'GET', 'photos')).json.items;
      await admin(env, 'POST', 'photos', { action: 'done', id: first.id });
      expect((await start(env)).status).toBe(201);
    } finally {
      clock.ms = t0;
    }
  });

  test('daily limit, full store, switched off', async () => {
    const env = await mk();
    for (let i = 0; i < 4; i++) expect((await start(env)).status).toBe(201);
    expect((await start(env)).code).toBe('rate_limited');
    expect((await start(await mk({ PHOTO_QUOTA_MB: '1' }))).code).toBe('photos_full');
    const off = await mk({ photos: undefined });
    expect((await start(off)).code).toBe('photos_off');
    expect((await call(off, 'GET', '/api/config')).json.photos).toBe(false);
    await cleanup(off);
  });

  test('a full store refuses the photo itself too', async () => {
    const env = await mk(),
      { json: set } = await start(env);
    env.PHOTO_QUOTA_MB = '0.00001';
    expect((await put(env, set, 1)).code).toBe('photos_full');
    expect(await env.photos!.get(`${set.id}/1.jpg`)).toBeNull();
  });

  test('with the store switched off the texts still go in time, sets with photos wait for it', async () => {
    const env = await mk(),
      t0 = clock.ms,
      { json: bare } = await start(env),
      { json: full } = await start(env);
    await put(env, full, 1);
    try {
      const { photos } = env;
      env.photos = undefined;
      clock.ms = t0 + (PHOTO_RULES.keepDays + 1) * 86400_000;
      await cleanup(env);
      // the text of the second one is already gone, the row remembers the files
      expect(await sql(env, 'SELECT id, story FROM photo_sets')).toEqual([{ id: full.id, story: '' }]);
      env.photos = photos;
      await cleanup(env);
      expect(await rows(env, 'photo_sets')).toBe(0);
      expect(await env.photos!.get(`${full.id}/1.jpg`)).toBeNull();
      expect(bare.id).not.toBe(full.id);
    } finally {
      clock.ms = t0;
    }
  });

  test('cleanup: empty sets after a day, photos after the promised time, deletions that were cut off', async () => {
    const env = await mk(),
      t0 = clock.ms,
      day = 86400_000;
    try {
      const sets: { id: string; key: string }[] = [];
      for (let i = 0; i < 4; i++) sets.push((await start(env)).json);
      const [empty, full, broken, half] = sets;
      for (const s of [full, broken, half]) await put(env, s, 1);
      await sql(env, 'UPDATE photo_sets SET status = 9 WHERE id = $1', [broken.id]);
      await sql(env, 'UPDATE photo_sets SET status = 1 WHERE id = $1', [half.id]);
      const ids = async () => (await sql(env, 'SELECT id FROM photo_sets')).map(r => r.id).sort();
      await cleanup(env);
      expect(await ids()).toEqual([empty.id, full.id, half.id].sort());
      for (const s of [broken, half]) expect(await env.photos!.get(`${s.id}/1.jpg`)).toBeNull();
      expect(await rows(env, 'photos')).toBe(1);
      clock.ms = t0 + 2 * day;
      await cleanup(env);
      expect(await ids()).toEqual([full.id, half.id].sort());
      clock.ms = t0 + (PHOTO_RULES.keepDays + 1) * day;
      await cleanup(env);
      expect(await ids()).toEqual([half.id]); // its text stays longer
      expect(await env.photos!.get(`${full.id}/1.jpg`)).toBeNull();
      clock.ms = t0 + (PHOTO_RULES.textDays + 1) * day;
      await cleanup(env);
      expect(await ids()).toEqual([]);
    } finally {
      clock.ms = t0;
    }
  });
});
