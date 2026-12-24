// Uploaded pictures are drawn anew with the real library; the other tests use pictures that are only headers.
import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import { lightenCards } from '../../server/designs.ts';
import { cleanImage } from '../../server/images.ts';
import { redraw } from '../../server/redraw.ts';
import { call, jpeg, mk, pass, publish } from './helpers.ts';

const real = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: '#a0522d' } }).withExif({
    IFD0: { Copyright: 'SECRET-PLACE' },
  });
const EVIL = '<?php system($_GET[0]); ?>';

describe('drawing anew', () => {
  test('size and type stay, everything that was hidden in the file is gone', async () => {
    for (const type of ['jpeg', 'webp'] as const) {
      const file = Buffer.concat([await real(800, 600).toFormat(type).toBuffer(), Buffer.from(EVIL)]);
      const img = cleanImage(new Uint8Array(file))!;
      const out = Buffer.from((await redraw(img))!);
      expect(await sharp(out).metadata()).toMatchObject({ format: type, width: 800, height: 600 });
      expect(out.toString('latin1')).not.toMatch(/SECRET-PLACE|php/);
    }
  });

  test('a header without a picture, a cut off file and a wrong size do not open', async () => {
    expect(await redraw(cleanImage(jpeg())!)).toBeNull();
    const whole = new Uint8Array(await real(800, 600).jpeg().toBuffer());
    const half = { type: 'image/jpeg' as const, w: 800, h: 600, bytes: whole.slice(0, whole.length / 2) };
    expect(await redraw(half)).toBeNull();
    const huge = new Uint8Array(await real(5000, 5000).jpeg({ quality: 1 }).toBuffer());
    expect(await redraw({ type: 'image/jpeg', w: 5000, h: 5000, bytes: huge })).toBeNull();
  });

  test('the card of a house is kept small, whatever was sent', async () => {
    const env = await mk({ redraw });
    const p = await publish(env);
    const raw = new Uint8Array(await real(768, 960).jpeg().toBuffer());
    const r = await call(env, 'PUT', `/api/designs/${p.id}/image/thumb`, { key: p.editKey, raw });
    expect(r.json.url).toMatch(/\.webp$/);
    const stored = await env.images.get(r.json.url.slice(3));
    expect(await sharp(stored!).metadata()).toMatchObject({ format: 'webp', width: 480, height: 600 });
    expect((await call(env, 'GET', r.json.url)).headers.get('content-type')).toBe('image/webp');
  });

  test('large cards from earlier are made small once and stay approved', async () => {
    const env = await mk({ redraw, IMAGE_GATE: 'review' });
    const [good, broken] = [await publish(env), await publish(env, { dev: 'second' })];
    const old = (id: string) => `${id}/thumb-aaaaaaaa.jpg`;
    await env.images.put(old(good.id), new Uint8Array(await real(768, 960).jpeg().toBuffer()), 'image/jpeg');
    await env.images.put(old(broken.id), jpeg(768, 960), 'image/jpeg');
    for (const { id } of [good, broken]) {
      await env.db.run('UPDATE designs SET thumb_img = $2 WHERE id = $1', [id, old(id)]);
      await pass(env, id);
    }
    await lightenCards(env);
    await lightenCards(env);
    const thumb = async (id: string) =>
      (await env.db.one<{ t: string }>('SELECT thumb_img AS t FROM designs WHERE id = $1', [id]))!.t;
    const now = await thumb(good.id);
    expect(now).toMatch(/\.webp$/);
    expect((await call(env, 'GET', `/i/${now}`)).status).toBe(200); // without a new approval
    expect(await env.images.get(old(good.id))).toBeNull();
    // what does not open stays as it is
    expect(await thumb(broken.id)).toBe(old(broken.id));
    expect(await env.images.get(old(broken.id))).not.toBeNull();
  });

  test('the server stores the new file, not the one that was sent', async () => {
    const env = await mk({ redraw });
    const p = await publish(env),
      url = `/api/designs/${p.id}/image/og`;
    const sent = new Uint8Array(await real(1200, 630).jpeg({ quality: 60 }).toBuffer());
    const r = await call(env, 'PUT', url, { key: p.editKey, raw: sent });
    expect(r.status).toBe(201);
    const stored = await env.images.get(r.json.url.slice(3));
    expect(stored).not.toEqual(sent);
    expect((await sharp(stored!).metadata()).width).toBe(1200);
    expect((await call(env, 'PUT', url, { key: p.editKey, raw: jpeg() })).code).toBe('bad_image');
  });
});
