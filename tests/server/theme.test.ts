// The list of the theme of the week, and the work that is done again after the rules of the score have changed.
import { beforeEach, describe, expect, test } from 'vitest';
import { fitsTheme, themeOf } from '../../app/core/theme.ts';
import { recount } from '../../server/designs.ts';
import { weekOf } from '../../server/http.ts';
import { call, clock, fullHouse, mk, publish, sql } from './helpers.ts';

/** a Wednesday in a week whose theme is the night */
const NIGHT = Date.UTC(2027, 5, 30, 12),
  WEEK = 7 * 86400_000;
const at = (time: string) => {
  const h = structuredClone(fullHouse());
  h.env.time = time as typeof h.env.time;
  return h;
};
beforeEach(() => {
  clock.ms = NIGHT;
});
const ids = async (env: Awaited<ReturnType<typeof mk>>, more = '') =>
  (await call(env, 'GET', `/api/designs?sort=theme${more}`)).json.items.map((d: { id: string }) => d.id);

describe('theme of the week', () => {
  test('only the houses of this week that belong to it, also after a change', async () => {
    expect(themeOf(weekOf(NIGHT / 1000))).toBe('gece');
    const env = await mk();
    const night = await publish(env, { house: at('night') }),
      day = await publish(env, { house: at('day') });
    expect(await ids(env)).toEqual([night.id]);
    const change = (p: { id: string; editKey: string }, time: string) =>
      call(env, 'PUT', `/api/designs/${p.id}`, { key: p.editKey, body: { house: at(time), author: 'Ayşe' } });
    expect((await change(day, 'night')).status).toBe(200);
    expect((await change(night, 'day')).status).toBe(200);
    expect(await ids(env)).toEqual([day.id]);
  });

  test('a house belongs to the theme of its own week for good', async () => {
    const env = await mk();
    const p = await publish(env, { house: at('night') });
    clock.ms = NIGHT + WEEK;
    expect(themeOf(weekOf(clock.ms / 1000))).not.toBe('gece');
    expect(await ids(env)).toEqual([]);
    expect(await ids(env, '&week=prev')).toEqual([p.id]);
    await call(env, 'PUT', `/api/designs/${p.id}`, { key: p.editKey, body: { house: at('night'), author: 'Ali' } });
    expect(await ids(env, '&week=prev')).toEqual([p.id]);
  });

  test('not together with another filter', async () => {
    expect((await call(await mk(), 'GET', '/api/designs?sort=theme&province=34')).code).toBe('bad_sort');
  });
});

test('scores and themes of older houses are worked out again, once', async () => {
  const env = await mk();
  const p = await publish(env, { house: at('night') });
  expect(fitsTheme(at('night'), 'gece')).toBe(true);
  await sql(env, 'UPDATE designs SET usta = 3, themed = false, updated = 7');
  await recount(env);
  const row = async () => (await sql(env, 'SELECT usta, themed, updated FROM designs WHERE id = $1', [p.id]))[0];
  expect(await row()).toEqual({ usta: 71, themed: true, updated: 7 });
  await sql(env, 'UPDATE designs SET usta = 3');
  await recount(env);
  expect((await row()).usta).toBe(3);
});
