// The nicknames next to the teas.
import { describe, expect, it, vi } from 'vitest';
import { cleanup } from '../../server/api.ts';
import { recheck, type Verdicts } from '../../server/moderate.ts';
import { admin, call, clock, mk, publish, rate, sql } from './helpers.ts';

const says = (v: Partial<Verdicts> | null) => vi.fn(async () => v && ({ name: 'ok', author: 'ok', ...v } as Verdicts));
const name = (env: any, dev: string, nick: unknown, place?: unknown) =>
  call(env, 'PUT', '/api/me', { dev, body: { nick, place } });
const list = async (env: any, id: string, q = '') => (await call(env, 'GET', `/api/designs/${id}/ratings${q}`)).json;

describe('names next to teas', () => {
  it('shows who gave how many, newest first, and counts the others', async () => {
    const env = await mk();
    const { id } = await publish(env);
    expect((await rate(env, id, 5, 'a')).json.me).toBeNull();
    await rate(env, id, 3, 'b');
    await rate(env, id, 1, 'c');
    expect(await list(env, id)).toEqual({ items: [], next: null, guests: 3 });
    expect((await name(env, 'a', '  Ayşe ', '61')).json).toEqual({ me: { nick: 'Ayşe', place: '61' } });
    await name(env, 'b', 'Can', 'karadeniz');
    expect(await list(env, id)).toEqual({
      items: [
        { nick: 'Can', place: 'karadeniz', stars: 3 },
        { nick: 'Ayşe', place: '61', stars: 5 },
      ],
      next: null,
      guests: 1,
    });
    // a changed tea keeps its place in the list; the name works for the next house as well
    expect((await rate(env, id, 2, 'a')).json.me).toEqual({ nick: 'Ayşe', place: '61' });
    expect((await list(env, id)).items[1].stars).toBe(2);
    const other = await publish(env);
    await rate(env, other.id, 4, 'a');
    expect((await list(env, other.id)).items).toEqual([{ nick: 'Ayşe', place: '61', stars: 4 }]);
    // an empty nickname takes it away everywhere, the teas stay
    expect((await name(env, 'a', '')).json).toEqual({ me: null });
    expect(await list(env, other.id)).toEqual({ items: [], next: null, guests: 1 });
  });

  it('tells nothing about the device', async () => {
    const env = await mk();
    const { id } = await publish(env);
    await rate(env, id, 5, 'a');
    await name(env, 'a', 'Ayşe');
    const [{ device }] = await sql(env, 'SELECT device FROM raters');
    const text = (await call(env, 'GET', `/api/designs/${id}/ratings`)).text;
    expect(text).toContain('Ayşe');
    expect(text).not.toContain(device);
  });

  it('comes in pages', async () => {
    const env = await mk();
    const { id } = await publish(env);
    for (let i = 0; i < 23; i++) {
      await rate(env, id, 4, 'p' + i);
      await call(env, 'PUT', '/api/me', { dev: 'p' + i, ip: '10.7.0.' + i, body: { nick: 'Komşu ' + i } });
    }
    const one = await list(env, id),
      two = await list(env, id, '?before=' + one.next);
    expect(one.items).toHaveLength(20);
    expect(two.items.map((t: any) => t.nick)).toEqual(['Komşu 2', 'Komşu 1', 'Komşu 0']);
    expect(two.next).toBeNull();
    expect((await call(env, 'GET', `/api/designs/${id}/ratings?before=x`)).code).toBe('bad_cursor');
  });

  it('refuses bad names and places, and hidden houses show no list', async () => {
    const env = await mk();
    const { id } = await publish(env);
    expect((await name(env, 'a', 'orospu')).code).toBe('rude_text');
    expect((await name(env, 'a', 'evtasarla')).code).toBe('reserved_name');
    expect((await name(env, 'a', 'x'.repeat(30))).code).toBe('text_too_long');
    for (const place of ['0', '82', '061', 'mars', 61, {}, ''])
      expect((await name(env, 'a', 'Ayşe', place)).code, String(place)).toBe('invalid_field');
    expect((await call(env, 'PUT', '/api/me', { body: { nick: 'Ayşe' } })).code).toBe('device_required');
    expect(await sql(env, 'SELECT * FROM raters')).toEqual([]);
    await admin(env, 'POST', 'act', { action: 'hide', ids: [id] });
    expect((await call(env, 'GET', `/api/designs/${id}/ratings`)).status).toBe(410);
    expect((await call(env, 'GET', '/api/designs/zzzzzzzzzz/ratings')).status).toBe(404);
  });

  it('asks the moderator once per nickname, and later about those it did not answer for', async () => {
    const env = await mk({ moderator: says({ author: 'rude' }) });
    const { id } = await publish({ ...env, moderator: undefined });
    expect((await name(env, 'a', 'Kötü')).code).toBe('rude_text');
    env.moderator = says({});
    await name(env, 'a', 'Ayşe', '61');
    await name(env, 'a', 'Ayşe', '34');
    expect(env.moderator).toHaveBeenCalledTimes(1);
    // known from a published house: not asked about again
    await publish(env, { author: 'Dede' }, { dev: 'd' });
    env.moderator = says(null);
    await name(env, 'd', 'Dede');
    expect(env.moderator).not.toHaveBeenCalled();
    await name(env, 'd', '');
    await rate(env, id, 5, 'b');
    await name(env, 'b', 'Gizli Kötü');
    expect((await list(env, id)).items).toHaveLength(1);
    await sql(env, 'UPDATE designs SET ai = 1'); // the house itself is not the question here
    env.moderator = says({ author: 'rude' });
    await recheck(env);
    expect(await list(env, id)).toEqual({ items: [], next: null, guests: 1 });
    expect(await sql(env, 'SELECT nick, ai FROM raters')).toEqual([{ nick: 'Ayşe', ai: 1 }]);
  });

  it('lets the admin approve, remove and ban', async () => {
    const env = await mk();
    const { id } = await publish(env);
    for (const dev of ['a', 'b', 'c']) {
      await rate(env, id, 5, dev);
      await name(env, dev, 'Ad ' + dev);
    }
    const queue = async () => (await admin(env, 'GET', 'names')).json.items;
    const act = async (action: string, nick: string, seen = nick) => {
      const { device } = (await queue()).find((x: any) => x.nick === nick);
      return (await admin(env, 'POST', 'names', { action, items: [{ device, nick: seen }] })).json.done.length;
    };
    expect((await queue())[0]).toMatchObject({ teas: 1, design: id });
    expect(await act('approve', 'Ad a', 'older name')).toBe(0);
    expect(await act('approve', 'Ad a')).toBe(1);
    expect(await act('remove', 'Ad b')).toBe(1);
    expect(await act('ban', 'Ad c')).toBe(1);
    expect(await queue()).toEqual([]);
    expect(await list(env, id)).toMatchObject({ items: [{ nick: 'Ad a' }], guests: 2 });
    expect((await name(env, 'c', 'Yine ben')).code).toBe('banned');
    expect((await name(env, 'c', '')).status).toBe(200);
    // a new nickname has to be looked at again
    await name(env, 'a', 'Yeni ad');
    expect((await queue()).map((x: any) => x.nick)).toEqual(['Yeni ad']);
    expect((await call(env, 'GET', '/api/admin/names')).status).toBe(401);
  });

  it('forgets names without a tea after half a year', async () => {
    const env = await mk(),
      start = clock.ms;
    const { id } = await publish(env);
    await rate(env, id, 5, 'a');
    await name(env, 'a', 'Kalan');
    await name(env, 'b', 'Giden');
    clock.ms += 181 * 86400_000;
    await cleanup(env);
    clock.ms = start;
    expect(await sql(env, 'SELECT nick FROM raters')).toEqual([{ nick: 'Kalan' }]);
  });
});
