// Things that belong together: where somebody brings them together, something small begins to happen around the house.
// Pure. The garden (render/fx.ts) and the list in the editor ask the same question, so that what is promised is seen.
import type { House, SeasonId, TimeId } from './model.ts';

export const FIND_IDS = ['birds', 'bees', 'bread', 'tea', 'stork', 'fireflies', 'snow', 'fireworks'] as const;
export type FindId = (typeof FIND_IDS)[number];

const TREE = /^crt_tree_/,
  WATER = /^crt_(well|fountain_wall|pool_rect|pool_round)$/,
  FLOWER = /^crt_(pot_geranium|tin_planter|sunflower|bush|vine_wall|veg_row|tree_fruit)$/,
  OVEN = /^crt_(oven_dome|tandir)$/,
  SEAT = /^crt_(bench|taht|arbour_vine_3x3)$/,
  GREEN = /^crt_(tree_|bush|vine_wall|arbour_vine|veg_row|tea_row|corn_row)/;

/** what the garden is ready for, whatever the hour: fireflies and fireworks wait for the evening by themselves */
export function gardenFinds(parts: Iterable<string>, season: SeasonId): Set<FindId> {
  const all = [...parts],
    n = (what: RegExp) => all.reduce((sum, p) => sum + (what.test(p) ? 1 : 0), 0),
    has = (id: string) => all.includes(id),
    warm = season === 'spring' || season === 'summer';
  const met: Record<FindId, boolean> = {
    birds: n(TREE) >= 3 && n(WATER) > 0,
    bees: warm && has('crt_beehive') && n(FLOWER) >= 3,
    bread: n(OVEN) > 0 && has('crt_woodpile'),
    tea: has('crt_cay_set') && n(SEAT) > 0,
    stork: warm && has('roof_stork_nest'),
    fireflies: warm && n(GREEN) >= 3,
    snow: season === 'winter' && has('crt_snowman'),
    fireworks: season === 'winter' && has('crt_newyear_tree'),
  };
  return new Set(FIND_IDS.filter(id => met[id]));
}

const dark = (time: TimeId) => time === 'dusk' || time === 'night';
/** what can be seen at this house now */
export function findsOf(h: House): Set<FindId> {
  const found = gardenFinds(
    h.props.map(p => p.k),
    h.env.season,
  );
  if (!dark(h.env.time)) for (const id of ['fireflies', 'fireworks'] as const) found.delete(id);
  return found;
}
/** the finds that a change has brought, in the order of the list */
export function newFinds(before: House, after: House): FindId[] {
  if (before.props === after.props && before.env === after.env) return [];
  const had = findsOf(before);
  return [...findsOf(after)].filter(id => !had.has(id));
}
