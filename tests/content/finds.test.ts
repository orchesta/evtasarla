import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeSite, PARTS } from '../../app/core/check.ts';
import { dressOf, newYear } from '../../app/core/dates.ts';
import { furnishRoom, livingRoom } from '../../app/core/edit.ts';
import { FIND_IDS, findsOf, newFinds } from '../../app/core/finds.ts';
import { addProp, generateOther } from '../../app/core/generate.ts';
import { type House, PROP_UNIT, UNIT } from '../../app/core/model.ts';
import { FURNITURE, OPTIONS } from '../../app/core/options.ts';
import {
  fitsTheme,
  placeOfTheme,
  STOVE_ROOM,
  stoveRoom,
  THEME_IDS,
  THEME_PICTURE,
  themeOf,
  weekAt,
  weekStart,
} from '../../app/core/theme.ts';
import en from '../../app/i18n/en.json' with { type: 'json' };
import tr from '../../app/i18n/tr.json' with { type: 'json' };
import { weekOf } from '../../server/http.ts';

const TR = tr as Record<string, string>,
  EN = en as Record<string, string>;
const many = Array.from({ length: 160 }, (_, i) => generateOther({ seed: 40 + i * 7919 }, []));
const at = (date: string) => weekAt(Date.parse(`${date}T12:00:00+03:00`) / 1000);

describe('things that belong together', () => {
  const plain = { ...many[0], props: [], env: { time: 'day', season: 'summer' } } as House;
  const put = (h: House, ...parts: string[]) => parts.reduce((now, k) => addProp(now, k)!, h);

  it('are found one by one, and only when all of them are there', () => {
    expect([...findsOf(plain)]).toEqual([]);
    const wood = put(plain, 'crt_woodpile'),
      bread = put(wood, 'crt_oven_dome');
    expect(newFinds(plain, wood)).toEqual([]);
    expect(newFinds(wood, bread)).toEqual(['bread']);
    expect(newFinds(bread, put(bread, 'crt_basket'))).toEqual([]);
    expect(newFinds(bread, wood)).toEqual([]);
  });
  it('wait for their season and their hour', () => {
    const green = put(plain, 'crt_tree_fruit', 'crt_tree_plane', 'crt_bush', 'crt_snowman');
    const by = (time: House['env']['time'], season: House['env']['season']) => [
      ...findsOf({ ...green, env: { time, season } }),
    ];
    expect(by('day', 'summer')).toEqual([]);
    expect(by('night', 'summer')).toEqual(['fireflies']);
    expect(by('night', 'autumn')).toEqual([]);
    expect(by('day', 'winter')).toEqual(['snow']);
    const tree = put(green, 'crt_newyear_tree'),
      winter = (time: House['env']['time']) => [...findsOf({ ...tree, env: { time, season: 'winter' } })];
    expect(winter('day')).toEqual(['snow']);
    expect(winter('night')).toEqual(['snow', 'fireworks']);
  });
  it('are rare enough in a house made by chance to be found', () => {
    const n = many.map(h => findsOf(h).size);
    expect(Math.max(...n)).toBeLessThan(FIND_IDS.length - 1);
    expect(n.reduce((a, b) => a + b, 0) / n.length).toBeLessThan(2);
  });
  it('have a name, a way and a sentence', () => {
    for (const id of FIND_IDS)
      for (const k of [`find.${id}`, `find.${id}.nasil`, `find.${id}.oldu`]) expect(TR[k] && EN[k], k).toBeTruthy();
  });
});

describe('the theme of the week', () => {
  it('counts weeks like the server', () => {
    for (const s of [0, 1767225600, 1798549236, 1799010000, 1830000000]) expect(weekAt(s)).toBe(weekOf(s));
    expect(weekAt(weekStart(2970))).toBe(2970);
    expect(weekAt(weekStart(2970) - 1)).toBe(2969);
  });
  it('is another one every Monday, for many years', () => {
    const list = Array.from({ length: 52 * 30 }, (_, i) => themeOf(at('2026-12-28') + i));
    expect(list.filter((id, i) => !THEME_IDS.includes(id) || id === list[i - 1])).toEqual([]);
    expect(new Set(list.slice(0, 53)).size).toBe(THEME_IDS.length);
  });
  it('flies the flag in the weeks of the national days', () => {
    for (const d of ['2027-04-23', '2027-05-19', '2028-08-30', '2029-10-29']) expect(themeOf(at(d))).toBe('bayrak');
    expect(themeOf(at('2027-01-06'))).toBe('kardan');
  });
  it('keeps New Year for the days around it', () => {
    for (const d of ['2026-12-30', '2027-01-03', '2027-12-31', '2029-01-01']) expect(themeOf(at(d))).toBe('yilbasi');
    for (const d of ['2027-01-04', '2027-12-26']) expect(themeOf(at(d))).not.toBe('yilbasi');
  });
  it('greets the new year from 20 December to 6 January, by the clock in Turkey', () => {
    const on = (date: string) => newYear(Date.parse(date) / 1000);
    expect([on('2026-12-19T23:59:00+03:00'), on('2026-12-20T00:01:00+03:00')]).toEqual([null, 2027]);
    expect([on('2026-12-31T23:59:00+03:00'), on('2027-01-01T00:01:00+03:00')]).toEqual([2027, 2027]);
    expect([on('2027-01-06T23:59:00+03:00'), on('2027-01-07T00:01:00+03:00')]).toEqual([2027, null]);
  });
  it('keeps the snow on the home page from December to February', () => {
    const on = (date: string) => dressOf(Date.parse(date) / 1000);
    expect([on('2026-11-30T23:59:00+03:00'), on('2026-12-01T00:01:00+03:00')]).toEqual(['', 'kis-']);
    expect([on('2026-12-20T00:01:00+03:00'), on('2027-01-06T23:59:00+03:00')]).toEqual(['yilbasi-', 'yilbasi-']);
    expect([on('2027-01-07T00:01:00+03:00'), on('2027-02-28T23:59:00+03:00')]).toEqual(['kis-', 'kis-']);
    expect([on('2028-02-29T12:00:00+03:00'), on('2027-03-01T00:01:00+03:00')]).toEqual(['kis-', '']);
  });
  it('follows the calendar of the first months of 2027', () => {
    const list = ['01-04', '01-11', '01-18', '01-25', '02-01', '03-15', '03-22'].map(d => themeOf(at(`2027-${d}`)));
    expect(list).toEqual(['kardan', 'soba', 'renk', 'tatil', 'kis', 'bahar', 'safak']);
  });
  it('finds room for a stove, a divan and a lamp where the family sits, and for a swing in the yard', () => {
    let swings = 0;
    const list = many.slice(0, 60);
    for (const h of list) {
      const { storey, id } = livingRoom(h, STOVE_ROOM)!;
      let warm = h;
      while (!fitsTheme(warm, 'soba')) warm = furnishRoom(warm, placeOfTheme(warm, 'soba').card, storey, id)!;
      expect(warm.props.length - h.props.length).toBeLessThanOrEqual(3);
      expect(stoveRoom(warm)).toMatchObject({ storey, id });
      expect(warm.props.slice(h.props.length).filter(p => p.f)).toEqual([]);
      if (addProp(h, 'crt_swing')) swings++;
    }
    expect(swings / list.length).toBeGreaterThan(0.95);
  });
  it('puts the tree and the snowman before the house, where they are seen', () => {
    let seen = 0;
    const list = many.slice(0, 60);
    for (const h of list) {
      const tree = addProp({ ...h, env: { ...h.env, season: 'winter' } }, 'crt_newyear_tree')?.props.at(-1);
      if (!tree) continue;
      const { plot, spec } = makeSite(h),
        [x, z] = [tree.x * PROP_UNIT, tree.z * PROP_UNIT],
        south = Math.max(...h.floors[0].rooms.map(r => r.z + r.d)) * UNIT,
        // the camera looks down over the yard wall: how high over the ground its look meets the tree
        hidden = (spec.yard.wall?.h ?? 0) - 0.38 * Math.min((plot.z1 - z) / 0.83, (x - plot.x0) / 0.56);
      if (z > south && hidden < 0.6 * PARTS.crt_newyear_tree.size[1]) seen++;
    }
    expect(seen / list.length).toBeGreaterThan(0.75);
  });
  it('asks for something: no theme fits most houses made by chance, an empty plot fits none', () => {
    const share = Object.fromEntries(
      THEME_IDS.map(id => [id, many.filter(h => fitsTheme(h, id)).length / many.length]),
    );
    expect(Object.entries(share).filter(([, n]) => n > 0.7)).toEqual([]);
    const empty = { ...many[0], floors: [{ ...many[0].floors[0], rooms: [] }] };
    expect(THEME_IDS.filter(id => fitsTheme(empty, id))).toEqual([]);
  });
  it('sends people to a card that the editor has for this house', () => {
    const lost = new Set<string>();
    for (const h of many.slice(0, 12))
      for (const id of THEME_IDS) {
        if (fitsTheme(h, id)) continue;
        const { tab, group, card } = placeOfTheme(h, id);
        if (tab === 'kur') {
          if (group !== 'inside' || !FURNITURE.includes(card)) lost.add(`${id} ${group} ${card}`);
          continue;
        }
        const found = OPTIONS.find(g => g.tab === tab && g.id === group);
        if (!found || found.visible?.(h) === false || !found.items(h).some(i => i.id === card))
          lost.add(`${id} ${tab} ${group} ${card}`);
      }
    expect([...lost]).toEqual([]);
  });
  it('asks for the season first where a thing is only offered in its season', () => {
    const h = { ...many[0], env: { ...many[0].env, season: 'summer' as const } };
    expect(placeOfTheme(h, 'kardan')).toEqual({ tab: 'ortam', group: 'season', card: 'winter' });
    const winter = { ...h, env: { ...h.env, season: 'winter' as const } };
    expect(placeOfTheme(winter, 'kardan')).toEqual({ tab: 'avlu', group: 'items', card: 'crt_snowman' });
  });
  it('has a picture, a short name and a hint in both languages', () => {
    expect(THEME_IDS.filter(id => !existsSync(`public/img/opt/${THEME_PICTURE[id]}.webp`))).toEqual([]);
    for (const id of THEME_IDS)
      for (const d of [TR, EN]) {
        expect(d[`hafta.${id}`]?.length, id).toBeLessThanOrEqual(26);
        expect(d[`hafta.${id}.nasil`]?.length, id).toBeLessThanOrEqual(80);
      }
  });
});
