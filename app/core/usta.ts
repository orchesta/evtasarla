// The master builder looks at a house and comments. Pure; texts and weights are in data/usta.json.

import data from '../data/usta.json' with { type: 'json' };
import { facesDoor, gateSpot, settle } from './check.ts';
import type { Layout, Opening, UstaFinding, UstaResult } from './contracts.ts';
import { addProp } from './generate.ts';
import { sideOpen } from './geo/overhang.ts';
import { planLayout } from './layout.ts';
import type { FinishId, House, RoofCover, RoofKind, Room, RoomKind, StyleId, Text2, WindowId } from './model.ts';
import { isOpen } from './model.ts';
import { withBays, withRoofKind, withYardWall } from './options.ts';
import { resolveSpec, STYLES, styleOf } from './spec.ts';

interface Check {
  w: number;
  source: string;
  ok: Text2[];
  no: Text2[];
  why: Text2;
  fix?: Text2;
}
const CHECKS = data.checks as Record<string, Check>;
/** weighted share of passed checks -> points */
const CURVE: [number, number][] = [
  [0, 5],
  [0.45, 28],
  [0.65, 48],
  [0.78, 65],
  [0.913, 75],
  [0.957, 85],
  [0.98, 90],
  [1, 100],
];

/** roofs and covers each tradition knows; the style's own come from styles.json */
const ROOFS: Record<StyleId, [RoofKind[], RoofCover[]]> = {
  ege: [['hip'], ['alaturka']],
  safranbolu: [['hip'], ['alaturka', 'marsilya']],
  marmara: [
    ['hip', 'gable'],
    ['alaturka', 'marsilya'],
  ],
  karadeniz: [
    ['gable', 'hip', 'uc_omuz'],
    ['alaturka', 'hartama', 'sac', 'tas'],
  ],
  konya: [['flat'], ['toprak']],
  kapadokya: [['flat'], ['toprak', 'tas']],
  dogu: [
    ['flat', 'gable'],
    ['toprak', 'sac'],
  ],
  mardin: [['flat'], ['toprak', 'tas']],
  diyarbakir: [['flat'], ['toprak', 'tas']],
  akdeniz: [
    ['hip', 'gable'],
    ['alaturka', 'hartama', 'marsilya'],
  ],
  antep: [
    ['hip', 'flat'],
    ['alaturka', 'toprak', 'tas'],
  ],
};
const TOWN: ReadonlySet<StyleId> = new Set<StyleId>(['ege', 'safranbolu', 'marmara', 'akdeniz']);
/** traditions where shutters are the usual thing */
const SHUTTERED: ReadonlySet<StyleId> = new Set<StyleId>(['ege', 'safranbolu', 'marmara', 'karadeniz', 'akdeniz']);
const LIVING: ReadonlySet<RoomKind> = new Set<RoomKind>(['oda', 'basoda']);
/** a room door that opens onto one of these is nobody else's room */
const PRIVATE: ReadonlySet<RoomKind> = new Set<RoomKind>([
  'oda',
  'basoda',
  'kiler',
  'ahir',
  'samanlik',
  'hela',
  'tandir',
]);
const HEART: ReadonlySet<RoomKind> = new Set<RoomKind>(['sofa', 'hayat', 'eyvan', 'teras', 'taslik']);
const FLOWERS = [
  'crt_pot_geranium',
  'crt_tin_planter',
  'crt_bush',
  'crt_vine_wall',
  'crt_arbour_vine_3x3',
  'crt_veg_row',
  'crt_sunflower',
  'crt_tea_row',
  'crt_corn_row',
];

interface Ctx {
  h: House;
  style: StyleId;
  layout: Layout;
  tent: boolean;
  rooms: { r: Room; f: number }[];
  living: { r: Room; f: number }[];
  windows: Opening[];
  props: Set<string>;
  trees: string[];
}
const share = (n: number, of: number) => (of ? n / of : 1);
const has = (c: Ctx, ...ids: string[]) => ids.some(id => c.props.has(id));
const hasRoom = (c: Ctx, ...k: RoomKind[]) => c.rooms.some(q => k.includes(q.r.k));
const kinds = (c: Ctx, test: (id: string) => boolean) => [...c.props].filter(test).length;
const isAnimal = (id: string) => id.startsWith('anm_') || id === 'roof_stork_nest' || id === 'crt_coop_hen';

/** ground-storey windows one can look into from the street */
const exposed = (c: Ctx) => {
  const Y = c.h.yard,
    open = Y.wall === 'none' && c.style !== 'karadeniz';
  return c.windows.filter(o => o.storey === 0 && o.street && (open || o.line >= Y.z + Y.d - 1));
};
/** a closed side of a gallery or a south face with nothing on it reads as a blank front */
const openSouth = (r: Room) => isOpen(r) && (r.k === 'teras' || sideOpen(r, 2));

/** mud plaster is adobe's skin, timber ties do not change the stone */
const family = (f: FinishId) => (f === 'mud' ? 'adobe' : f === 'rubble_hatil' ? 'rubble' : f);

/** 0 = missed, 1 = fully met */
const RULES: Record<string, (c: Ctx) => number> = {
  plan_hall: c => {
    const bad = new Set(
      c.layout.problems
        .filter(p => p.code === 'unreachable' || p.code === 'no_stair' || p.code === 'stair_blocked')
        .map(p => `${p.storey}:${p.room}`),
    );
    const good = c.living.filter(({ r, f }) => {
      if (bad.has(`${f}:${r.id}`)) return false;
      if (r.open?.length || r.g !== undefined) return true;
      return c.layout.openings.some(o => {
        if (o.k !== 'd' || o.storey !== f || (o.room !== r.id && o.other !== r.id)) return false;
        const other = o.room === r.id ? o.other : o.room;
        return other === 0 || !PRIVATE.has(c.h.floors[f].rooms.find(q => q.id === other)!.k);
      });
    }).length;
    return share(good, c.living.length) * (bad.size ? 0.5 : 1);
  },
  plan_size: c =>
    c.tent
      ? 1
      : share(
          c.living.filter(({ r }) => {
            const s = Math.min(r.w, r.d),
              l = Math.max(r.w, r.d);
            return s >= 6 && l <= 16 && l <= 2 * s;
          }).length,
          c.living.length,
        ),
  // in the cold east the bread-oven room is where everybody sits
  plan_heart: c =>
    c.tent ||
    c.rooms.some(q => HEART.has(q.r.k) || (c.style === 'dogu' && q.r.k === 'tandir')) ||
    c.rooms.some(
      ({ r, f }) =>
        (r.k === 'mutfak' || r.k === 'tandir') &&
        c.layout.openings.filter(o => o.k === 'd' && o.storey === f && (o.room === r.id || o.other === r.id)).length >=
          2,
    )
      ? 1
      : 0,
  facade_windows: c => {
    if (c.tent) return 1;
    const n = c.windows.filter(o =>
      c.living.some(q => q.f === o.storey && (q.r.id === o.room || q.r.id === o.other)),
    ).length;
    const sparse = c.style === 'dogu' || c.style === 'konya';
    return (
      Math.min(1, share(n, c.living.length) / (sparse ? 1 : 2)) *
      (TOWN.has(c.style) && c.h.look.window === 'kucuk' && c.h.floors.length > 1 ? 0.5 : 1)
    );
  },
  facade_front: c => (c.tent || c.layout.openings.some(o => o.face === 2) || c.rooms.some(q => openSouth(q.r)) ? 1 : 0),
  facade_eave: c => {
    const e = c.h.roof.eave;
    if (c.tent) return 1;
    if (c.h.roof.kind === 'flat') return e >= 10 ? 1 : 0;
    const need = c.style === 'karadeniz' ? 80 : 40;
    return e >= need ? 1 : e >= 30 ? 0.5 : 0;
  },
  facade_heights: c => {
    const s = STYLES[c.style].heights;
    return c.tent
      ? 1
      : share(
          c.h.floors.filter((f, i) => Math.abs(f.h - (i === 0 ? s.ground : s.upper)) <= 70).length,
          c.h.floors.length,
        );
  },
  facade_cumba: c => {
    const list = c.h.floors.slice(1).flatMap(f => f.rooms.flatMap(r => r.bays ?? []));
    if (list.some(b => b.d > 2)) return 0.5;
    return TOWN.has(c.style) && c.h.floors.length > 1 && !list.length ? 0 : 1;
  },
  facade_shutter: c => (c.tent || !SHUTTERED.has(c.style) || c.h.look.shutter !== 'yok' ? 1 : 0),
  priv_street: c => {
    const all = c.windows.filter(o => o.storey === 0).length;
    return c.tent ? 1 : Math.max(0, 1 - 2 * share(exposed(c).length, all || 1));
  },
  priv_wall: c => (c.h.yard.wall !== 'none' || c.style === 'karadeniz' || c.tent || c.rooms.length === 1 ? 1 : 0),
  priv_gate: c => {
    if (c.h.yard.wall === 'none' || c.h.yard.gate.kind === 'none') return c.style === 'karadeniz' || c.tent ? 1 : 0;
    return facesDoor(c.layout, c.h.yard, c.h.yard.gate.pos) ? 0 : 1;
  },
  yard_tree: c => Math.min(1, c.trees.length),
  yard_water: c =>
    has(c, 'crt_well', 'crt_fountain_wall', 'crt_pool_rect', 'crt_pool_round')
      ? 1
      : has(c, 'crt_jar_kup', 'crt_jar_testi')
        ? 0.8
        : 0,
  yard_fire: c =>
    has(c, 'crt_oven_dome', 'crt_tandir', 'crt_hearth_open', 'int_ocak_hood', 'int_ocak_plain')
      ? 1
      : hasRoom(c, 'mutfak', 'tandir')
        ? 0.5
        : 0,
  yard_animals: c => Math.min(1, kinds(c, isAnimal)),
  yard_flowers: c =>
    Math.min(
      1,
      kinds(c, id => FLOWERS.includes(id)),
    ),
  reg_roof: c => {
    if (c.tent) return 1;
    const [k, v] = ROOFS[c.style];
    return (k.includes(c.h.roof.kind) ? 0.65 : 0) + (v.includes(c.h.roof.cover) ? 0.35 : 0);
  },
  reg_wall: c => {
    if (c.tent) return 1;
    const s = STYLES[c.style],
      // the big houses above the valleys of Rize stand on cut stone
      low = [s.finish[0], ...s.alt[0], ...(c.style === 'karadeniz' ? (['ashlar'] as const) : [])],
      up = [s.finish[1], ...s.alt[1]],
      one = c.h.floors.length === 1;
    return share(
      c.h.floors.filter((f, i) =>
        (one ? [...low, ...up] : i === 0 ? [...low, s.finish[1]] : up).map(family).includes(family(f.finish)),
      ).length,
      c.h.floors.length,
    );
  },
  reg_open: c => {
    if (c.tent) return 1;
    if (c.style === 'karadeniz')
      return has(c, 'crt_serender') || c.rooms.some(q => q.r.k === 'mutfak') || hasRoom(c, 'hayat') ? 1 : 0;
    if (c.style === 'konya' || c.style === 'dogu') {
      return hasRoom(c, 'kiler', 'samanlik', 'tandir', 'hayat') ||
        has(c, 'int_grain_bin', 'crt_tandir', 'crt_hay_store', 'crt_haystack', 'crt_dung_stack')
        ? 1
        : 0;
    }
    return hasRoom(c, 'hayat', 'eyvan', 'teras', 'sofa') ? 1 : 0;
  },
  reg_flora: c => (c.trees.length ? share(c.trees.filter(t => STYLES[c.style].trees[t]).length, c.trees.length) : 0.5),
  reg_sun: c => {
    if (c.tent) return 1;
    const open = c.rooms.filter(q => isOpen(q.r));
    if (open.length)
      return c.style === 'diyarbakir' ||
        open.some(q => q.r.k === 'teras' || ([1, 2, 3] as const).some(s => sideOpen(q.r, s)))
        ? 1
        : 0;
    return c.windows.some(o => o.face !== 0) ? 1 : 0;
  },
};

// ------------------------------------------------------------------ one-tap fixes
const edit = (h: House, change: (c: House) => void): House => {
  const c = structuredClone(h);
  change(c);
  return c;
};
/** puts in the first of the parts that finds room, `n` of them at most */
const place = (h: House, parts: string[], n = 1): House => {
  for (const part of parts) {
    if (!n) break;
    const next = addProp(h, part);
    if (next) {
      h = next;
      n--;
    }
  }
  return h;
};
const favourites = (weights: Record<string, number>) => Object.keys(weights).sort((a, b) => weights[b] - weights[a]);
/** walls the user left blind or emptied get their windows back */
const reopen = (h: House) =>
  edit(h, c => {
    for (const f of c.floors)
      for (const r of f.rooms) {
        r.faces = r.faces?.map(face =>
          face?.mode === 'blind' || (face?.mode === 'custom' && !face.items?.some(i => i.k === 'w')) ? null : face,
        );
      }
  });

const FIXES: Record<string, (h: House) => House> = {
  facade_windows: h =>
    edit(reopen(h), c => {
      if (c.look.window === 'kucuk' && TOWN.has(styleOf(c))) c.look.window = STYLES[styleOf(c)].fam as WindowId;
    }),
  facade_front: h =>
    edit(reopen(h), c => {
      if (c.floors.length === 1) c.look.streetGround = 'windows';
    }),
  facade_eave: h =>
    edit(h, c => {
      c.roof.eave = Math.max(STYLES[styleOf(c)].roof.eave, styleOf(c) === 'karadeniz' ? 90 : 60);
    }),
  facade_heights: h =>
    edit(h, c => {
      const s = STYLES[styleOf(c)].heights;
      c.floors.forEach((f, i) => {
        f.h = i === 0 ? s.ground : s.upper;
      });
    }),
  facade_cumba: h =>
    h.floors.slice(1).some(f => f.rooms.some(r => r.bays?.some(b => b.d > 2)))
      ? edit(h, c => {
          for (const f of c.floors) for (const r of f.rooms) for (const b of r.bays ?? []) b.d = Math.min(b.d, 2);
        })
      : (withBays(h, 'orta') ?? withBays(h, 'kose') ?? h),
  facade_shutter: h =>
    edit(h, c => {
      c.look.shutter = 'tahta';
    }),
  priv_street: h =>
    edit(h, c => {
      c.look.streetGround = 'blind';
      const s = STYLES[styleOf(c)];
      if (c.yard.wall === 'none' && s.yard.wall !== 'none') {
        c.yard.wall = s.yard.wall;
        c.yard.gate.kind = s.yard.gate;
      }
      // windows the user drew on the street side of the ground floor
      for (const r of c.floors[0].rooms) if (r.faces?.[2]?.mode === 'custom') r.faces[2] = null;
    }),
  priv_wall: h => {
    const s = STYLES[styleOf(h)].yard;
    return edit(withYardWall(h, s.wall === 'none' ? 'cit' : s.wall), c => {
      if (c.yard.gate.kind === 'none') c.yard.gate.kind = s.gate;
    });
  },
  priv_gate: h => {
    const s = STYLES[styleOf(h)].yard;
    const c = edit(h, x => {
      if (x.yard.wall === 'none') x.yard.wall = s.wall === 'none' ? 'cit' : s.wall;
      if (x.yard.gate.kind === 'none') x.yard.gate.kind = s.gate;
    });
    const layout = planLayout(c, resolveSpec(c)),
      half = 4;
    if (!facesDoor(layout, c.yard, c.yard.gate.pos)) return c;
    const pos = gateSpot(layout, c.yard, c.yard.gate.pos, half);
    // a street side that is all doors: the gate goes round the corner
    return edit(c, x => {
      if (!facesDoor(layout, x.yard, pos)) x.yard.gate.pos = pos;
      else {
        x.yard.gate.side = 1;
        x.yard.gate.pos = Math.max(half, x.yard.d - 2 * half);
      }
    });
  },
  yard_tree: h => {
    const list = favourites(STYLES[styleOf(h)].trees).concat('crt_tree_pomegranate', 'crt_tree_cypress');
    const have = h.props.filter(p => p.k.startsWith('crt_tree_')).length;
    return place(h, [...list, ...list], 2 - have);
  },
  yard_water: h => place(h, ['crt_well', 'crt_fountain_wall', 'crt_pool_rect', 'crt_jar_kup']),
  yard_fire: h => place(h, ['crt_oven_dome', 'crt_tandir', 'crt_hearth_open']),
  yard_animals: h =>
    place(
      h,
      ['anm_hen', 'anm_cat', 'anm_dog'].filter(id => !h.props.some(p => p.k === id)),
      2,
    ),
  yard_flowers: h =>
    place(
      h,
      ['crt_pot_geranium', 'crt_vine_wall', 'crt_tin_planter', 'crt_bush'].filter(id => !h.props.some(p => p.k === id)),
      2,
    ),
  reg_roof: h => {
    const style = styleOf(h),
      s = STYLES[style].roof;
    return edit(withRoofKind(h, s.kind), c => {
      c.roof.cover = s.cover;
      c.roof.pitch = s.pitch;
    });
  },
  reg_wall: h =>
    edit(h, c => {
      const s = STYLES[styleOf(c)];
      c.floors.forEach((f, i) => {
        f.finish = s.finish[i === 0 ? 0 : 1];
        for (const r of f.rooms) delete r.finish;
      });
    }),
  reg_flora: h => {
    const known = STYLES[styleOf(h)].trees,
      list = favourites(known);
    let n = 0;
    if (!h.props.some(p => p.k.startsWith('crt_tree_'))) return place(h, list);
    return edit(h, c => {
      for (const p of c.props) if (p.k.startsWith('crt_tree_') && !known[p.k]) p.k = list[n++ % list.length];
    });
  },
};

const WINDOW_FIXES: ReadonlySet<string> = new Set(['facade_windows', 'facade_front']);

function context(h: House): Ctx {
  const rooms = h.floors.flatMap((fl, f) => fl.rooms.map(r => ({ r, f })));
  const layout = planLayout(h, resolveSpec(h));
  return {
    h,
    style: styleOf(h),
    layout,
    tent: h.roof.kind === 'cadir',
    rooms,
    living: rooms.filter(q => LIVING.has(q.r.k)),
    windows: layout.openings.filter(o => o.k === 'w'),
    props: new Set(h.props.map(p => p.k)),
    trees: h.props.filter(p => p.k.startsWith('crt_tree_')).map(p => p.k),
  };
}

/** share of the reachable points -> 0..100 */
function curve(raw: number): number {
  const hi = Math.max(
    1,
    CURVE.findIndex(p => raw <= p[0]),
  );
  const [x0, y0] = CURVE[hi - 1],
    [x1, y1] = CURVE[hi];
  return Math.round(y0 + ((raw - x0) / (x1 - x0)) * (y1 - y0));
}
/** judge(house).score without the texts and the offers to fix something, which take most of the time */
export function score(house: House): number {
  const c = context(house);
  let sum = 0,
    total = 0;
  for (const [id, check] of Object.entries(CHECKS)) {
    sum += check.w * RULES[id](c);
    total += check.w;
  }
  return curve(sum / total);
}

export function judge(house: House): UstaResult {
  const c = context(house);
  let sum = 0,
    total = 0;
  const found: (UstaFinding & { lost: number })[] = Object.entries(CHECKS).map(([id, check], i) => {
    const value = RULES[id](c),
      ok = value > 0.999;
    sum += check.w * value;
    total += check.w;
    const texts = ok ? check.ok : check.no;
    const fixed = (h: House) => settle(FIXES[id](h));
    // where no window can be opened (walls on the plot edge, tiny rooms) the button would do nothing: leave it out
    const offer =
      !ok && check.fix && id in FIXES && (!WINDOW_FIXES.has(id) || RULES[id](context(fixed(house))) > 0.999);
    return {
      id,
      ok,
      weight: check.w,
      lost: check.w * (1 - value),
      text: texts[(((house.seed * 7 + i) % texts.length) + texts.length) % texts.length],
      why: check.why,
      source: check.source,
      ...(offer ? { fix: { label: check.fix!, apply: fixed } } : null),
    };
  });
  const score = curve(sum / total);
  // what to say first: the heaviest misses, then the praise
  found.sort((a, b) => b.lost - a.lost || b.weight - a.weight);
  return {
    score,
    band: score < 50 ? 'low' : score < 70 ? 'mid' : score < 90 ? 'high' : 'top',
    findings: found.map(({ lost, ...f }) => f),
  };
}
