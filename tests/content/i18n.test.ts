import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as model from '../../app/core/model.ts';
import en from '../../app/i18n/en.json' with { type: 'json' };
import { detectLang, lang, setLang, t, tx } from '../../app/i18n/index.ts';
import tr from '../../app/i18n/tr.json' with { type: 'json' };

const TR = tr as Record<string, string>,
  EN = en as Record<string, string>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

const parts = (
  JSON.parse(readFileSync(new URL('../../tools/kit/parts.json', import.meta.url), 'utf8')).parts as { id: string }[]
).map(p => p.id);
const placeable = parts.filter(id => /^(crt_|anm_|int_)/.test(id) || id === 'roof_stork_nest');

const GROUPS: Record<string, readonly string[]> = {
  colour: model.COLOUR_IDS,
  wood: model.WOOD_IDS,
  window: model.WINDOW_IDS,
  shutter: model.SHUTTER_IDS,
  door: model.DOOR_IDS,
  post: model.POST_IDS,
  rail: model.RAIL_IDS,
  bracket: model.BRACKET_IDS,
  jetty: model.JETTY_IDS,
  lane: ['yok', 'sol', 'sag'],
  arch: model.ARCH_IDS,
  finish: model.FINISH_IDS,
  streetGround: model.STREET_GROUND_IDS,
  bay: model.BAY_KINDS,
  roofKind: model.ROOF_KINDS,
  roofCover: model.ROOF_COVERS,
  yardWall: model.YARD_WALLS,
  gate: model.GATE_KINDS,
  ground: model.GROUNDS,
  plan: model.PLAN_IDS,
  size: model.SIZE_IDS,
  room: model.ROOM_KINDS,
  time: model.TIME_IDS,
  season: model.SEASON_IDS,
};
const required = [
  ...model.STYLE_IDS.map(i => 'style.' + i),
  ...model.ROOM_KINDS.map(i => 'room.' + i),
  ...Object.entries(GROUPS).flatMap(([g, ids]) => ids.map(i => `opt.${g}.${i}`)),
  ...model.PROBLEM_CODES.map(i => 'rule.' + i),
  ...placeable.map(i => 'part.' + i),
];

describe('texts', () => {
  it('has a string for every id in both languages', () => {
    expect(required.filter(k => !TR[k] || !EN[k])).toEqual([]);
  });
  it('has the same keys and placeholders in both languages', () => {
    expect(Object.keys(EN)).toEqual(Object.keys(TR));
    expect(Object.keys(TR).filter(k => String(vars(TR[k])) !== String(vars(EN[k])))).toEqual([]);
    expect(Object.keys(TR).filter(k => !TR[k].trim() || !EN[k].trim())).toEqual([]);
  });
  it('has no leftovers of cut features or old ids', () => {
    expect(
      Object.keys(TR).filter(k =>
        /^(theme|rank|prop\.(?!add|rotate|duplicate|delete|placing|cancelPlacing|blocked|limit))|Theme|league\.(map|listView)|opt\.(wall|roofType|cumbaType)\./.test(
          k,
        ),
      ),
    ).toEqual([]);
    const option = Object.keys(TR)
      .filter(k => k.startsWith('opt.'))
      .filter(k => {
        const [, g, id] = k.split('.');
        return g in GROUPS && !GROUPS[g].includes(id) && k !== 'opt.bay.none';
      });
    expect(option).toEqual([]);
    expect(Object.keys(TR).filter(k => k.startsWith('part.') && !placeable.includes(k.slice(5)))).toEqual([]);
    expect(
      Object.keys(TR).filter(
        k => k.startsWith('style.') && !(model.STYLE_IDS as readonly string[]).includes(k.slice(6)),
      ),
    ).toEqual([]);
  });
  it('keeps the labels of small buttons short', () => {
    const small = /^(nav|common|cat|group|stage|pick|side|opt)\./;
    const long = [TR, EN].flatMap(d =>
      Object.keys(d)
        .filter(k => small.test(k) && d[k].length > 20)
        .map(k => `${k}: ${d[k]}`),
    );
    expect(long).toEqual([]);
  });
  it('never attaches a Turkish suffix to a placeholder', () => {
    expect(Object.values(TR).filter(s => /\}['’]?[a-zçğıöşü]/i.test(s))).toEqual([]);
  });
  it('fills placeholders, numbers and plurals', async () => {
    await setLang('tr', false);
    expect(t('rate.average', { avg: 4.6, n: 31 })).toBe('4,6 çay · 31 kişi');
    await setLang('en', false);
    expect(t('league.houses', { n: 1 })).toBe('1 house');
    expect(t('league.houses', { n: 1200 })).toBe('1,200 houses');
    expect(tx({ tr: 'ev', en: 'house' })).toBe('house');
    expect(lang.value).toBe('en');
  });
  it('detects the language without storage', () => {
    expect(detectLang('?lang=en')).toBe('en');
    expect(detectLang('?lang=tr')).toBe('tr');
  });
});
