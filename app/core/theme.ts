// The theme of the week: one idea for everybody, another every Monday. Pure: the browser shows it, the server decides
// with the same rules whether a house belongs to it.
import type { TabId } from './contracts.ts';
import type { FinishId, House } from './model.ts';

/** where the editor has what the theme asks for: a group and the card in it */
export interface ThemePlace {
  tab: TabId;
  group: string;
  card: string;
}
interface Rule {
  fits(h: House): boolean;
  /** what comes next for this house */
  place(h: House): ThemePlace;
}

const count = (h: House, what: RegExp) => h.props.reduce((n, p) => n + (what.test(p.k) ? 1 : 0), 0);
const kinds = (h: House, what: RegExp) => new Set(h.props.filter(p => what.test(p.k)).map(p => p.k)).size;
const has = (h: House, ...ids: string[]) => ids.every(id => h.props.some(p => p.k === id));
const bays = (h: House) =>
  h.floors.slice(1).flatMap(f => f.rooms.flatMap(r => (r.bays ?? []).filter(b => b.kind !== 'balkon')));
const WOODEN: ReadonlySet<FinishId> = new Set<FinishId>(['log', 'boards', 'goz_dolma', 'muska_dolma', 'himis']);
const STONE: ReadonlySet<FinishId> = new Set<FinishId>(['rubble', 'rubble_hatil', 'dugmeli', 'ashlar', 'basalt']);
const built = (h: House) => h.floors.some(f => f.rooms.length > 0);

const at = (tab: TabId, group: string, card: string): ThemePlace => ({ tab, group, card });
const item = (id: string) => at('avlu', 'items', id);
const rule = (place: ThemePlace | ((h: House) => ThemePlace), fits: (h: House) => boolean): Rule => ({
  fits: h => built(h) && fits(h),
  place: typeof place === 'function' ? place : () => place,
});
/** the season comes first: some things are only offered in theirs */
const within = (season: House['env']['season'], place: ThemePlace, fits: (h: House) => boolean): Rule =>
  rule(
    h => (h.env.season === season ? place : at('ortam', 'season', season)),
    h => h.env.season === season && fits(h),
  );

/** texts: hafta.<id> and hafta.<id>.nasil */
const RULES = {
  yilbasi: within('winter', item('crt_newyear_tree'), h => has(h, 'crt_newyear_tree')),
  kardan: within('winter', item('crt_snowman'), h => has(h, 'crt_snowman')),
  kis: within('winter', at('ortam', 'season', 'winter'), () => true),
  bahar: within('spring', at('avlu', 'trees', 'crt_tree_fruit'), h => count(h, /^crt_tree_(fruit|pomegranate)$/) > 0),
  guz: within('autumn', at('avlu', 'trees', 'crt_tree_fruit'), h => count(h, /^crt_tree_/) >= 2),
  gece: rule(at('ortam', 'time', 'night'), h => h.env.time === 'night'),
  safak: rule(at('ortam', 'time', 'dawn'), h => h.env.time === 'dawn'),
  leylek: rule(at('avlu', 'animals', 'roof_stork_nest'), h => has(h, 'roof_stork_nest')),
  ahir: rule(
    h => at('avlu', 'animals', ['anm_hen', 'anm_cat', 'anm_sheep', 'anm_cow'].find(id => !has(h, id)) ?? 'anm_dog'),
    h => kinds(h, /^anm_/) >= 4,
  ),
  cicek: rule(
    at('avlu', 'plants', 'crt_pot_geranium'),
    h => count(h, /^crt_(pot_geranium|tin_planter|sunflower|vine_wall|bush)$/) >= 10,
  ),
  meyve: rule(at('avlu', 'trees', 'crt_tree_fruit'), h => count(h, /^crt_tree_(fruit|pomegranate|olive)$/) >= 4),
  cay: rule(
    h => item(has(h, 'crt_cay_set') ? 'crt_bench' : 'crt_cay_set'),
    h => has(h, 'crt_cay_set') && count(h, /^crt_(bench|taht|arbour_vine_3x3)$/) > 0,
  ),
  firin: rule(
    h => item(count(h, /^crt_(oven_dome|tandir)$/) ? 'crt_woodpile' : 'crt_oven_dome'),
    h => count(h, /^crt_(oven_dome|tandir)$/) > 0 && has(h, 'crt_woodpile'),
  ),
  havuz: rule(item('crt_pool_rect'), h => count(h, /^crt_pool_/) > 0),
  kilim: rule(item('crt_kilim_hang'), h => has(h, 'crt_kilim_hang')),
  camasir: rule(item('crt_laundry_line'), h => has(h, 'crt_laundry_line')),
  hasat: rule(
    h => item(count(h, /^crt_(cart_oxen|tractor)$/) ? 'crt_haystack' : 'crt_cart_oxen'),
    h => count(h, /^crt_(cart_oxen|tractor)$/) > 0 && count(h, /^crt_(haystack|pumpkins|sack|corn_row)$/) > 0,
  ),
  bayrak: rule(item('crt_flag_tr'), h => has(h, 'crt_flag_tr')),
  cumba: rule(
    h => (h.floors.length > 1 ? at('cumba', 'cumbaPlace', 'iki') : at('ev', 'storeys', '2')),
    h => bays(h).length >= 2,
  ),
  renk: rule(at('cephe', 'colour', 'civit'), h =>
    h.floors.some(f => f.tint !== undefined && f.tint !== 'beyaz' && f.tint !== 'krem'),
  ),
  tek: rule(at('ev', 'storeys', '1'), h => h.floors.length === 1),
  uc: rule(at('ev', 'storeys', '3'), h => h.floors.length >= 3),
  tas: rule(
    h => at('cephe', STONE.has(h.floors[0].finish) ? 'wallUpper' : 'wallLower', 'rubble'),
    h => h.floors.every(f => STONE.has(f.finish)),
  ),
  ahsap: rule(
    h => at('cephe', h.floors.length > 1 ? 'wallUpper' : 'wallLower', 'himis'),
    h => WOODEN.has(h.floors[h.floors.length - 1].finish),
  ),
  dam: rule(at('cati', 'roofKind', 'flat'), h => h.roof.kind === 'flat'),
} satisfies Record<string, Rule>;

export type ThemeId = keyof typeof RULES;
export const THEME_IDS = Object.keys(RULES) as ThemeId[];
export const fitsTheme = (h: House, id: ThemeId): boolean => RULES[id].fits(h);
export const placeOfTheme = (h: House, id: ThemeId): ThemePlace => RULES[id].place(h);

/** its picture, one of the editor's cards (public/img/opt) */
export const THEME_PICTURE: Record<ThemeId, string> = {
  yilbasi: 'items/crt_newyear_tree',
  kardan: 'items/crt_snowman',
  kis: 'season/winter',
  bahar: 'season/spring',
  guz: 'season/autumn',
  gece: 'time/night',
  safak: 'time/dawn',
  leylek: 'animals/roof_stork_nest',
  ahir: 'animals/anm_cow',
  cicek: 'plants/crt_pot_geranium',
  meyve: 'trees/crt_tree_fruit',
  cay: 'items/crt_cay_set',
  firin: 'items/crt_oven_dome',
  havuz: 'items/crt_pool_rect',
  kilim: 'items/crt_kilim_hang',
  camasir: 'items/crt_laundry_line',
  hasat: 'items/crt_cart_oxen',
  bayrak: 'items/crt_flag_tr',
  cumba: 'cumbaPlace/iki',
  renk: 'style/ege',
  tek: 'storeys/1',
  uc: 'storeys/3',
  tas: 'wallLower/rubble',
  ahsap: 'wallUpper/himis',
  dam: 'roofKind/flat',
};

/** one a week through the year, chosen for what is outside then; the first is the week around New Year */
const YEAR = (
  'kardan uc renk tas kis cumba ahsap firin dam kilim safak bahar leylek ' +
  'cicek camasir tek meyve cumba cay havuz ahir renk kilim cicek uc gece ' +
  'havuz tas cay dam meyve safak cumba camasir ahir tek renk hasat kilim ' +
  'firin guz ahsap hasat uc guz cay gece tas firin cumba ahsap kis gece'
).split(' ') as readonly ThemeId[];
/** month, day: the week that holds one of these has a theme of its own */
const DAYS: readonly (readonly [number, number, ThemeId])[] = [
  [1, 1, 'yilbasi'],
  [4, 23, 'bayrak'],
  [5, 19, 'bayrak'],
  [8, 30, 'bayrak'],
  [10, 29, 'bayrak'],
];

const DAY = 86400,
  HOUR = 3600,
  /** Monday, 5 January 1970, midnight in Turkey (UTC+3 all year) */
  FIRST = 4 * DAY - 3 * HOUR;
/** Monday based week number, Turkey time; seconds since 1970 */
export const weekAt = (s: number): number => Math.floor((s - FIRST) / (7 * DAY));
/** the second it begins */
export const weekStart = (week: number): number => FIRST + week * 7 * DAY;

export function themeOf(week: number): ThemeId {
  // noon in Turkey, so that the date is the same everywhere
  const day = (n: number) => new Date((weekStart(week) + n * DAY + 12 * HOUR) * 1000);
  for (let n = 0; n < 7; n++) {
    const d = day(n);
    const own = DAYS.find(([m, on]) => d.getUTCMonth() + 1 === m && d.getUTCDate() === on);
    if (own) return own[2];
  }
  // the Thursday says which year a week belongs to
  const thursday = day(3),
    of = Math.floor((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / (7 * DAY * 1000));
  return YEAR[of];
}
export const themeNow = (s = Date.now() / 1000): ThemeId => themeOf(weekAt(s));
/** whole days until the next one, 1 on a Sunday */
export const daysLeft = (s = Date.now() / 1000): number => Math.ceil((weekStart(weekAt(s) + 1) - s) / DAY);
