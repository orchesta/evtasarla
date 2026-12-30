// The cards of easy mode: one tap, one visible change. Every choose() returns a new House and never breaks the layout.

import { settle } from './check.ts';
import type { Layout, OptionGroup, OptionItem, PickKind, TabId, ViewId } from './contracts.ts';
import { addStorey, dropStorey, isBlank } from './edit.ts';
import { gatesFollow } from './gates.ts';
import { addProp, plansFor, replan, restyle } from './generate.ts';
import { cellRects, openEdges } from './geo/overhang.ts';
import { storeyTopology } from './geo/topology.ts';
import { planLayout } from './layout.ts';
import type { Bay, BayKind, DoorId, FinishId, House, PlanId, Room, Side, SizeId } from './model.ts';
import {
  ARCH_IDS,
  BAY_KINDS,
  BRACKET_IDS,
  COLOUR_IDS,
  clamp,
  DOOR_IDS,
  FINISH_IDS,
  GATE_KINDS,
  GROUNDS,
  isOpen,
  JETTY_IDS,
  LAYER,
  LIMITS,
  PLAN_IDS,
  POST_IDS,
  RAIL_IDS,
  ROOF_COVERS,
  SEASON_IDS,
  SHUTTER_IDS,
  SIZE_IDS,
  STYLE_IDS,
  TIME_IDS,
  UNIT,
  WINDOW_IDS,
  WOOD_IDS,
  YARD_WALLS,
} from './model.ts';
import { canJut, JETTY, resolveSpec, STYLES, styleOf } from './spec.ts';

type Fix = NonNullable<OptionItem['fix']>;
interface Off {
  off: string;
  fix?: Fix;
}

const copy = (h: House): House => structuredClone(h);
const edit = (h: House, change: (c: House) => void): House => {
  const c = copy(h);
  change(c);
  return c;
};
/** houses are never changed in place, so one layout per object is enough */
const layouts = new WeakMap<House, Layout>();
const layoutOf = (h: House) => {
  let l = layouts.get(h);
  if (!l) layouts.set(h, (l = planLayout(h, resolveSpec(h))));
  return l;
};
/** an automatic window left out under a lower roof is not a fault of the house */
const faults = (h: House) =>
  layoutOf(h)
    .problems.filter(p => p.code !== 'opening_under_roof')
    .map(p => p.code);
const worse = (next: House, h: House) => {
  const left = faults(h);
  return faults(next).some(code => {
    const i = left.indexOf(code);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
};
const floorsFix: Fix = {
  label: 'option.fix.storeys',
  apply: h => (h.gen && !h.gen.edited ? replan(h, { floors: 2 }) : (addStorey(h) ?? h)),
};
const upstairs = (h: House) => h.floors.slice(1);

// ------------------------------------------------------------------ group builders
interface ChoiceDef {
  ids(h: House): readonly string[];
  value(h: House): string | null;
  apply(h: House, id: string): House;
  label?(id: string): string;
  swatch?(h: House, id: string): string;
  off?(h: House, id: string): Off | null;
  /** refuse a card that would leave the house with a layout fault */
  probe?: boolean;
  visible?(h: House): boolean;
}
interface Place {
  view: ViewId;
  picks?: PickKind[];
  stage?: number;
}

const settled = (o: Off | null): Off | null =>
  o?.fix ? { off: o.off, fix: { label: o.fix.label, apply: h => settle(o.fix!.apply(h)) } } : o;

function choice(id: string, tab: TabId, title: string, place: Place, d: ChoiceDef): OptionGroup {
  const why = (h: House, v: string, current: string | null): Off | null => {
    if (v === current) return null;
    const off = d.off?.(h, v);
    if (off) return off;
    return d.probe && worse(d.apply(h, v), h) ? { off: 'option.off.noRoom' } : null;
  };
  return {
    id,
    tab,
    title,
    kind: 'choice',
    ...place,
    visible: d.visible,
    value: d.value,
    items(h) {
      const current = d.value(h);
      return d.ids(h).map(v => ({
        id: v,
        label: d.label?.(v) ?? `opt.${id}.${v}`,
        ...(d.swatch ? { swatch: d.swatch(h, v) } : { thumb: `${id === 'planMore' ? 'plan' : id}/${v}` }),
        ...settled(why(h, v, current)),
      }));
    },
    choose(h, v) {
      const current = d.value(h);
      return v === current || !d.ids(h).includes(v) || why(h, v, current) ? h : settle(d.apply(h, v));
    },
  };
}

const countOf = (h: House, part: string) => h.props.filter(p => p.k === part).length;
function counter(id: string, title: string, parts: (h: House) => string[]): OptionGroup {
  return {
    id,
    tab: 'avlu',
    title,
    kind: 'counter',
    view: 'yard',
    picks: ['prop'],
    stage: 7,
    items: h =>
      parts(h).map(part => ({
        id: part,
        label: 'part.' + part,
        thumb: `${id}/${part}`,
        // whether there is a free spot is only known by trying: add() then returns the same house
        ...(h.props.length >= LIMITS.easyProps ? { off: 'option.off.yardFull' } : null),
      })),
    count: countOf,
    add: (h, part) => (h.props.length >= LIMITS.easyProps ? h : (addProp(h, part) ?? h)),
    remove(h, part) {
      const i = h.props.map(p => p.k).lastIndexOf(part);
      return i < 0
        ? h
        : edit(h, c => {
            c.props.splice(i, 1);
          });
    },
  };
}
/** the things of this tradition come first */
const local = (weights: Record<string, number>, ids: string[]) =>
  [...ids].sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0));

// ------------------------------------------------------------------ plan and size
const planIds = (h: House, more: boolean): PlanId[] => {
  const own = plansFor(styleOf(h));
  return more ? PLAN_IDS.filter(p => !own.includes(p)) : own;
};
const planValue = (h: House) => (h.gen && !h.gen.edited ? h.gen.plan : null);
const planGroup = (id: 'plan' | 'planMore', title: string) =>
  choice(
    id,
    'ev',
    title,
    { view: 'top' },
    {
      ids: h => planIds(h, id === 'planMore'),
      value: h => planIds(h, id === 'planMore').find(p => p === planValue(h)) ?? null,
      label: v => 'opt.plan.' + v,
      apply: (h, v) => replan(h, { plan: v as PlanId }),
    },
  );

// ------------------------------------------------------------------ walls and colours
const PAINTABLE: ReadonlySet<FinishId> = new Set<FinishId>([
  'plaster',
  'mud',
  'adobe',
  'himis',
  'goz_dolma',
  'muska_dolma',
  'boards',
  'log',
]);
const finishIds = (h: House, level: 0 | 1) => {
  const s = STYLES[styleOf(h)],
    now = h.floors[Math.min(level, h.floors.length - 1)].finish;
  return [...new Set<FinishId>([s.finish[level], ...s.alt[level], ...FINISH_IDS.filter(f => f !== 'goat_hair'), now])];
};
const wall = (level: 0 | 1) =>
  choice(
    level ? 'wallUpper' : 'wallLower',
    'cephe',
    level ? 'group.wallUpper' : 'group.wallLower',
    { view: level ? 'hero' : 'street', picks: ['wall'], stage: level ? 3 : 1 },
    {
      ids: h => finishIds(h, level),
      value: h => {
        const list = level ? upstairs(h) : h.floors.slice(0, 1);
        return list.length && list.every(f => f.finish === list[0].finish) ? list[0].finish : null;
      },
      label: v => 'opt.finish.' + v,
      apply: (h, v) =>
        edit(h, c => {
          for (const f of level ? upstairs(c) : c.floors.slice(0, 1)) {
            f.finish = v as FinishId;
            // a room or a single wall with its own material would hide the change
            for (const r of f.rooms) {
              delete r.finish;
              for (const face of r.faces ?? []) delete face?.finish;
            }
          }
        }),
      visible: level ? h => h.floors.length > 1 : undefined,
    },
  );

/** the storeys a wall colour is painted on: the plastered and timber ones, all of them in an all-stone house */
const painted = (h: House) => {
  const i = h.floors.map((f, k) => (PAINTABLE.has(f.finish) ? k : -1)).filter(k => k >= 0);
  return i.length ? i : h.floors.map((_, k) => k);
};
const tinted = (h: House, id: string) =>
  edit(h, c => {
    if (id === 'usul') for (const f of c.floors) delete f.tint;
    else for (const i of painted(c)) c.floors[i].tint = id as House['floors'][number]['tint'];
  });
const colourGroup = choice(
  'colour',
  'cephe',
  'group.colour',
  { view: 'hero', stage: 3 },
  {
    ids: () => ['usul', ...COLOUR_IDS],
    value: h => {
      const t = painted(h).map(i => h.floors[i].tint ?? 'usul');
      return t.every(x => x === t[0]) ? t[0] : null;
    },
    label: v => (v === 'usul' ? 'option.usul' : 'opt.colour.' + v),
    swatch: (h, v) => resolveSpec(tinted(h, v)).storeys[painted(h).at(-1)!].wall.tint,
    apply: tinted,
  },
);

const wooded = (h: House, id: string) =>
  edit(h, c => {
    if (id === 'usul') delete c.look.wood;
    else c.look.wood = id as House['look']['wood'];
  });
const woodGroup = choice(
  'wood',
  'cephe',
  'group.wood',
  { view: 'street', stage: 2 },
  {
    ids: () => ['usul', ...WOOD_IDS],
    value: h => h.look.wood ?? 'usul',
    label: v => (v === 'usul' ? 'option.usul' : 'opt.wood.' + v),
    swatch: (h, v) => resolveSpec(wooded(h, v)).wood.joinery,
    apply: wooded,
  },
);

// ------------------------------------------------------------------ openings
/** openings the user placed by hand follow a choice for the whole house */
const retype = (c: House, kind: 'w' | 'd', t: string) => {
  for (const f of c.floors)
    for (const r of f.rooms)
      for (const face of r.faces ?? []) for (const item of face?.items ?? []) if (item.k === kind) item.t = t;
};
const DOOR_OF: Record<string, DoorId> = {
  opn_door_plank_single: 'tek',
  opn_door_double_panel: 'cift',
  opn_door_stone_arch: 'kemerli',
  opn_door_plank_double: 'tahta',
};
const doored = (h: House, id: string) =>
  edit(h, c => {
    c.look.door = id as DoorId;
    retype(c, 'd', id);
  });
/** a wide door does not go under a very low ceiling: the spec falls back to the single leaf */
const doorOff = (h: House, id: string): Off | null =>
  DOOR_OF[resolveSpec(doored(h, id)).doors.main.part] === id
    ? null
    : {
        off: 'option.off.lowStorey',
        fix: {
          label: 'option.fix.raise',
          apply: x =>
            doored(
              edit(x, c => {
                c.floors[0].h = Math.max(c.floors[0].h, 280);
              }),
              id,
            ),
        },
      };

const windowGroup = choice(
  'window',
  'cephe',
  'group.window',
  { view: 'street', picks: ['window'], stage: 2 },
  {
    ids: () => WINDOW_IDS,
    value: h => h.look.window,
    apply: (h, v) =>
      edit(h, c => {
        c.look.window = v as House['look']['window'];
        retype(c, 'w', v);
      }),
  },
);
const shutterGroup = choice(
  'shutter',
  'cephe',
  'group.shutter',
  { view: 'street', stage: 2 },
  {
    ids: () => SHUTTER_IDS,
    value: h => h.look.shutter,
    apply: (h, v) =>
      edit(h, c => {
        c.look.shutter = v as House['look']['shutter'];
      }),
  },
);
const doorGroup = choice(
  'door',
  'cephe',
  'group.door',
  { view: 'street', picks: ['door'], stage: 2 },
  {
    ids: () => DOOR_IDS,
    value: h => h.look.door ?? DOOR_OF[resolveSpec(h).doors.main.part] ?? null,
    apply: doored,
    off: doorOff,
  },
);
const streeted = (h: House, id: string) =>
  edit(h, c => {
    c.look.streetGround = id as House['look']['streetGround'];
  });
const streetGroup = choice(
  'streetGround',
  'cephe',
  'group.streetGround',
  { view: 'street', stage: 2 },
  {
    ids: () => ['blind', 'small', 'windows'],
    value: h => h.look.streetGround,
    apply: streeted,
    off: (h, v) =>
      JSON.stringify(layoutOf(h).openings) === JSON.stringify(layoutOf(streeted(h, v)).openings)
        ? { off: 'option.off.sameLook' }
        : null,
  },
);

// ------------------------------------------------------------------ cumba
interface Spot {
  room: Room;
  side: Side;
  from: number;
  len: number;
  /** of the run, in plan units along the wall */
  at: number;
  lo: number;
  hi: number;
}
const alongX = (side: Side) => side === 0 || side === 2;

/** stretches of outer wall of closed rooms where a bay of depth d would stand free */
function spots(h: House, storey: number, d: number): Spot[] {
  const floor = h.floors[storey];
  const bare = { ...floor, rooms: floor.rooms.map(r => ({ ...r, bays: undefined })) };
  const g = storeyTopology(bare, 0.3).grid;
  const out: Spot[] = [];
  for (const room of floor.rooms) {
    if (isOpen(room) || room.k === 'hela' || room.k === 'merdiven') continue;
    for (const side of [2, 3, 1, 0] as Side[]) {
      const x = alongX(side),
        length = x ? room.w : room.d,
        start = x ? room.x : room.z;
      const line = side === 0 ? room.z - 1 : side === 2 ? room.z + room.d : side === 3 ? room.x - 1 : room.x + room.w;
      const step = side === 0 || side === 3 ? -1 : 1;
      const free = (u: number) =>
        Array.from({ length: d }, (_, k) => line + k * step).every(p => !g.get(x ? u : p, x ? p : u));
      for (let u = 0; u < length; u++) {
        if (!free(start + u)) continue;
        let n = 1;
        while (u + n < length && free(start + u + n)) n++;
        out.push({
          room,
          side,
          from: u,
          len: n,
          at: start + u,
          lo: x ? g.x0 : g.z0,
          hi: x ? g.x0 + g.nx : g.z0 + g.nz,
        });
        u += n;
      }
    }
  }
  return out;
}

export type BayPlace = 'none' | 'orta' | 'kose' | 'iki';
/** how the upper bays are arranged now */
export function bayPlace(h: House): BayPlace {
  let best: { r: Room; b: Bay }[] = [],
    storey = 0;
  h.floors.forEach((f, i) => {
    const list = i ? f.rooms.flatMap(r => (r.bays ?? []).map(b => ({ r, b }))) : [];
    if (list.length && list.length >= best.length) {
      best = list;
      storey = i;
    }
  });
  if (!best.length) return 'none';
  if (best.length > 1) return 'iki';
  const { r, b } = best[0],
    x = alongX(b.side),
    rooms = h.floors[storey].rooms;
  const lo = Math.min(...rooms.map(q => (x ? q.x : q.z))),
    hi = Math.max(...rooms.map(q => (x ? q.x + q.w : q.z + q.d)));
  const start = (x ? r.x : r.z) + b.pos;
  return start <= lo || start + b.w >= hi ? 'kose' : 'orta';
}

const bays = (h: House) => upstairs(h).flatMap(f => f.rooms.flatMap(r => r.bays ?? []));
/** replaces the upper bays by one of the arrangements on the top storey; null when it does not fit */
export function withBays(h: House, place: BayPlace, kind?: BayKind): House | null {
  const old = bays(h)[0];
  const c = edit(h, x => {
    for (const f of upstairs(x)) for (const r of f.rooms) delete r.bays;
  });
  if (place === 'none') return c;
  const top = c.floors.length - 1;
  if (top < 1) return null;
  const stone = c.style === 'mardin' || c.style === 'antep' || c.style === 'kapadokya';
  const make = (s: Spot, pos: number, w: number) =>
    (s.room.bays ??= []).push({
      side: s.side,
      pos,
      w,
      d: old?.d ?? 2,
      kind: kind ?? old?.kind ?? (stone ? 'tas' : 'kutu'),
      ...(old?.pediment ? { pediment: true } : null),
    });
  const all = spots(c, top, old?.d ?? 2).filter(s => s.len >= 4);
  for (const side of [2, 3, 1, 0] as Side[]) {
    const list = all.filter(s => s.side === side).sort((a, b) => a.at - b.at);
    if (!list.length) continue;
    const middle = (s: Spot, w: number) => s.from + Math.floor((s.len - w) / 2);
    const wide = (s: Spot) => clamp(s.len - 2, 2, 6);
    if (place === 'orta') {
      const off = (s: Spot) => Math.abs(s.at + s.len / 2 - (s.lo + s.hi) / 2);
      const s = [...list].sort((a, b) => off(a) - off(b))[0];
      make(s, middle(s, wide(s)), wide(s));
    } else if (place === 'kose') {
      const s = list.find(q => q.at <= q.lo) ?? list.find(q => q.at + q.len >= q.hi);
      if (!s) continue;
      const w = Math.min(4, s.len - 1);
      make(s, s.at <= s.lo ? s.from : s.from + s.len - w, w);
    } else if (list.length > 1) {
      for (const s of [list[0], list[list.length - 1]]) make(s, middle(s, wide(s)), wide(s));
    } else if (list[0].len >= 8) {
      const s = list[0],
        w = Math.min(5, Math.floor((s.len - 2) / 2));
      make(s, s.from + (s.len >= 10 ? 1 : 0), w);
      make(s, s.from + s.len - w - (s.len >= 10 ? 1 : 0), w);
    } else continue;
    return c;
  }
  return null;
}

const storeyOff = (h: House, reason = 'option.unavailable.cumba'): Off | null =>
  h.floors.length > 1 ? null : { off: reason, fix: floorsFix };
const bayFix: Fix = { label: 'option.fix.cumba', apply: h => withBays(h, 'orta') ?? h };
const needBay = (h: House): Off | null =>
  storeyOff(h) ?? (bays(h).length ? null : { off: 'option.off.noBay', fix: bayFix });
const sameOrNull = <T>(list: T[]): T | null => (list.length && list.every(x => x === list[0]) ? list[0] : null);
const eachBay = (h: House, change: (b: Bay) => void) => edit(h, c => bays(c).forEach(change));
const CUMBA: Place = { view: 'corner', picks: ['cumba'], stage: 6 };

const bayKindGroup = choice('bay', 'cumba', 'group.bay', CUMBA, {
  ids: () => BAY_KINDS,
  value: h => sameOrNull(bays(h).map(b => b.kind)),
  apply: (h, v) =>
    bays(h).length
      ? eachBay(h, b => {
          b.kind = v as BayKind;
        })
      : (withBays(h, 'orta', v as BayKind) ?? h),
  off: h => storeyOff(h) ?? (bays(h).length || withBays(h, 'orta') ? null : { off: 'option.off.noRoom' }),
  probe: true,
});
const bayPlaceGroup = choice('cumbaPlace', 'cumba', 'group.cumbaPlace', CUMBA, {
  ids: () => ['none', 'orta', 'iki', 'kose'],
  value: bayPlace,
  label: v => (v === 'none' ? 'opt.bay.none' : 'opt.cumbaPlace.' + v),
  apply: (h, v) => withBays(h, v as BayPlace) ?? h,
  off: (h, v) =>
    v === 'none' ? null : (storeyOff(h) ?? (withBays(h, v as BayPlace) ? null : { off: 'option.off.noRoom' })),
  probe: true,
});
const bayDepthGroup = choice('bayDepth', 'cumba', 'group.bayDepth', CUMBA, {
  ids: () => ['1', '2', '3'],
  value: h => sameOrNull(bays(h).map(b => String(b.d))),
  apply: (h, v) =>
    eachBay(h, b => {
      b.d = Number(v);
    }),
  off: needBay,
  probe: true,
});
const pedimentGroup = choice('pediment', 'cumba', 'group.pediment', CUMBA, {
  ids: () => ['no', 'yes'],
  value: h => sameOrNull(bays(h).map(b => (b.pediment ? 'yes' : 'no'))),
  apply: (h, v) =>
    eachBay(h, b => {
      if (v === 'yes') b.pediment = true;
      else delete b.pediment;
    }),
  off: needBay,
});
const BRACKET_OF: Record<string, string> = {
  prj_bracket_eliboh: 'elibogrunde',
  prj_bracket_strut: 'payanda',
  prj_bracket_curved_plank: 'bagdadi',
  prj_bracket_stone_corbel: 'konsol',
};
const jettyGroup = choice('jetty', 'cumba', 'group.jetty', CUMBA, {
  ids: () => JETTY_IDS,
  value(h) {
    const cm = Math.round(resolveSpec(h).jetty * 100);
    return JETTY_IDS.find(id => JETTY[id] === cm) ?? null;
  },
  apply: (h, v) =>
    edit(h, c => {
      c.look.jetty = v as House['look']['jetty'];
    }),
  off: (h, v) =>
    v === 'yok'
      ? null
      : (storeyOff(h, 'option.off.oneStorey') ??
        (canJut(h.floors[h.floors.length - 1].finish) ? null : { off: 'option.off.heavyTop' })),
  probe: true,
});
const bracketGroup = choice('bracket', 'cumba', 'group.bracket', CUMBA, {
  ids: () => BRACKET_IDS,
  value: h => h.look.bracket ?? BRACKET_OF[resolveSpec(h).bracket] ?? null,
  apply: (h, v) =>
    edit(h, c => {
      c.look.bracket = v as House['look']['bracket'];
    }),
  off: h => (resolveSpec(h).jetty >= 0.5 ? null : needBay(h)),
});

// ------------------------------------------------------------------ hayat
const hasRoom = (h: House, k: Room['k']) => h.floors.some(f => f.rooms.some(r => r.k === k));
const galleryValue = (h: House) => (hasRoom(h, 'hayat') ? 'acik' : hasRoom(h, 'sofa') ? 'kapali' : 'yok');

/** opens every sofa that has an outer wall into a hayat, or closes every hayat into a sofa */
function gallery(h: House, open: boolean): House {
  // an outside stair stays outside when the gallery it arrives in is glazed
  const outside = open ? [] : layoutOf(h).stairs;
  return edit(h, c => {
    c.floors.forEach((floor, i) => {
      for (const s of outside) {
        const r = s.storey === i ? floor.rooms.find(q => q.id === s.room && q.k === 'hayat') : undefined;
        if (r && !r.stair) r.stair = { side: s.side, run: s.mode, mat: 'wood' };
      }
    });
    for (const floor of c.floors) {
      const g = storeyTopology(floor, 0.3).grid;
      for (const r of floor.rooms) {
        if (!open) {
          if (r.k === 'hayat') {
            r.k = 'sofa';
            delete r.open;
          }
          continue;
        }
        if (r.k !== 'sofa') continue;
        const outer = ([2, 1, 3, 0] as Side[]).filter(side => {
          const x = alongX(side),
            line = side === 0 ? r.z - 1 : side === 2 ? r.z + r.d : side === 3 ? r.x - 1 : r.x + r.w;
          for (let u = x ? r.x : r.z; u < (x ? r.x + r.w : r.z + r.d); u++)
            if (g.get(x ? u : line, x ? line : u)) return false;
          return true;
        });
        const sunny = outer.filter(s => s !== 0);
        if (outer.length) {
          r.k = 'hayat';
          r.open = sunny.length ? sunny : outer;
        }
      }
    }
    if (!open) carry(c);
  });
}
/** a gallery could stand on posts, a closed sofa needs rooms under it */
function carry(c: House) {
  for (let i = c.floors.length - 1; i > 0; i--) {
    const low = c.floors[i - 1],
      g = storeyTopology(low, 0.3).grid,
      hang = new Set<string>();
    for (const r of c.floors[i].rooms) {
      if (r.k !== 'sofa') continue;
      for (let z = r.z; z < r.z + r.d; z++)
        for (let x = r.x; x < r.x + r.w; x++) if (!g.get(x, z)) hang.add(`${x},${z}`);
    }
    let id = Math.max(0, ...low.rooms.map(r => r.id));
    for (const q of cellRects(hang)) low.rooms.push({ id: ++id, k: 'taslik', x: q.x, z: q.z, w: q.w, d: q.d });
  }
}
const planFix: Fix = {
  label: 'option.fix.hayatPlan',
  apply: h => replan(h, { plan: plansFor(styleOf(h)).find(p => p === 'l_sofa' || p === 'u_sofa') ?? 'l_sofa' }),
};
const HAYAT: Place = { view: 'hayat', stage: 3 };

const galleryGroup = choice('hayatType', 'hayat', 'group.hayatType', HAYAT, {
  ids: h => (galleryValue(h) === 'yok' ? ['acik', 'kapali', 'yok'] : ['acik', 'kapali']),
  value: galleryValue,
  apply: (h, v) => gallery(h, v === 'acik'),
  off: (h, v) =>
    galleryValue(h) === 'yok'
      ? { off: 'option.unavailable.hayat', fix: planFix }
      : v === 'acik' && !hasRoom(gallery(h, true), 'hayat')
        ? { off: 'option.off.noOuterWall', fix: planFix }
        : null,
  probe: true,
});

/** what stands along the open sides of the house */
function edges(h: House) {
  const out = { posts: 0, rails: 0, beams: 0 };
  h.floors.forEach((f, i) => {
    const e = openEdges(storeyTopology(f, 0.3), i);
    out.posts += e.posts.length;
    out.rails += e.railings.length;
    out.beams += e.beams.length;
  });
  return out;
}
const openFix: Fix = {
  label: 'option.fix.hayat',
  apply: h => (hasRoom(gallery(h, true), 'hayat') ? gallery(h, true) : planFix.apply(h)),
};
const needGallery = (h: House, what: 'posts' | 'rails' | 'beams'): Off | null =>
  edges(h)[what] ? null : { off: 'option.off.noGallery', fix: openFix };
const lookOption =
  <K extends 'post' | 'rail' | 'arch'>(key: K, v: string) =>
  (h: House) =>
    edit(h, c => {
      if (v === 'usul') delete c.look[key];
      else c.look[key] = v as House['look'][K];
    });

const postValue = (h: House) =>
  h.look.post ??
  { str_column_stone: 'tas', str_post_turned: 'yuvarlak', str_post_log: 'yuvarlak' }[resolveSpec(h).open.post] ??
  'kare';
const postGroup = choice(
  'post',
  'hayat',
  'group.post',
  { ...HAYAT, picks: ['post'] },
  {
    ids: () => POST_IDS,
    value: postValue,
    apply: (h, v) => lookOption('post', v)(h),
    off: h => needGallery(h, 'posts'),
  },
);
const RAIL_OF: Record<string, string> = {
  str_rail_cross_1m: 'cita',
  str_rail_plank_1m: 'daraba',
  str_rail_turned_1m: 'torna',
  str_rail_iron_1m: 'demir',
};
/** 'usul': the tradition has a railing of its own that is not one of the choices */
const railValue = (h: House) => {
  if (h.look.rail) return h.look.rail;
  const part = resolveSpec(h).open.rail;
  return part === null ? 'yok' : (RAIL_OF[part] ?? 'usul');
};
const railGroup = choice(
  'rail',
  'hayat',
  'group.rail',
  { ...HAYAT, picks: ['rail'] },
  {
    ids: h =>
      resolveSpec({ ...h, look: { ...h.look, rail: undefined } }).open.rail?.includes('fretsawn')
        ? ['usul', ...RAIL_IDS]
        : RAIL_IDS,
    value: railValue,
    label: v => (v === 'usul' ? 'option.usul' : 'opt.rail.' + v),
    apply: (h, v) => lookOption('rail', v)(h),
    off: h => needGallery(h, 'rails'),
  },
);
const archGroup = choice('arch', 'hayat', 'group.arch', HAYAT, {
  ids: () => ARCH_IDS,
  value: h => h.look.arch ?? (a => (a === 'none' ? 'flat' : a))(resolveSpec(h).open.arch),
  apply: (h, v) => lookOption('arch', v)(h),
  off: h => needGallery(h, 'beams'),
});

/** how one gets to the first upper floor */
function stairRun(h: House): 'along' | 'out' | 'in' | null {
  const l = layoutOf(h);
  return l.stairs.find(s => s.storey === 1)?.mode ?? (l.inner.some(s => s.storey === 0) ? 'in' : null);
}
/** the room the stair to the first upper floor arrives in */
const arrival = (h: House) => {
  const l = layoutOf(h),
    rooms = h.floors[1]?.rooms ?? [];
  const id = l.stairs.find(s => s.storey === 1)?.room;
  const low = l.inner.find(s => s.storey === 0)?.hole;
  return (
    rooms.find(r => r.id === id) ??
    rooms.find(r => r.stair) ??
    rooms.find(
      r =>
        low && r.x * UNIT < low.x1 && (r.x + r.w) * UNIT > low.x0 && r.z * UNIT < low.z1 && (r.z + r.d) * UNIT > low.z0,
    )
  );
};
const stairMatNow = (h: House) => (resolveSpec(h).stair.mat.layer === LAYER.flagstone ? 'stone' : 'wood');
const moved = new WeakMap<House, Map<string, House | null>>();
function moveStair(h: House, run: 'along' | 'out' | 'in'): House | null {
  const known = moved.get(h) ?? new Map<string, House | null>();
  moved.set(h, known);
  if (known.has(run)) return known.get(run)!;
  const now = arrival(h);
  // an indoor flight belongs in the stairwell or the hall before anybody's room
  const hall = (r: Room) => (r.k === 'merdiven' ? 2 : r.k === 'sofa' || isOpen(r) ? 1 : 0);
  const rooms = [...(h.floors[1]?.rooms ?? [])].sort(
    (a, b) => Number(b === now) - Number(a === now) || hall(b) - hall(a),
  );
  // the likely rooms only: trying every wall of a large house takes a quarter of a second on a phone
  rooms.splice(6);
  const mat = now?.stair?.mat ?? stairMatNow(h);
  let found: House | null = null;
  for (const room of rooms) {
    for (const side of (run === 'in' ? [3, 0] : [2, 1, 3, 0]) as Side[]) {
      const c = edit(h, x => {
        for (const r of x.floors[1].rooms) {
          if (r.id === room.id) r.stair = { side, run, mat };
          else delete r.stair;
        }
      });
      if (stairRun(c) === run && !worse(c, h)) {
        found = c;
        break;
      }
    }
    if (found) break;
  }
  known.set(run, found);
  return found;
}
const stairGroup = choice(
  'stair',
  'hayat',
  'group.stair',
  { ...HAYAT, picks: ['stair'] },
  {
    ids: () => ['along', 'out', 'in'],
    value: stairRun,
    label: v => 'opt.stairRun.' + v,
    apply: (h, v) => moveStair(h, v as 'along') ?? h,
    off: (h, v) =>
      storeyOff(h, 'option.off.noStair') ?? (moveStair(h, v as 'along') ? null : { off: 'option.off.noRoom' }),
  },
);

const withStairMat = (h: House, mat: 'wood' | 'stone') => {
  const l = layoutOf(h),
    id = arrival(h)?.id,
    s = l.stairs.find(q => q.storey === 1);
  return edit(h, c => {
    for (const r of c.floors[1]?.rooms ?? []) {
      if (r.stair) r.stair.mat = mat;
      else if (r.id === id) r.stair = { side: s?.side ?? 0, run: s?.mode ?? 'in', mat };
    }
  });
};
const stairMatGroup = choice(
  'stairMat',
  'hayat',
  'group.stairMat',
  { ...HAYAT, picks: ['stair'] },
  {
    ids: () => ['wood', 'stone'],
    value: stairMatNow,
    label: v => 'opt.stair.' + v,
    apply: (h, v) => withStairMat(h, v as 'wood'),
    // hidden where no stair can carry the choice
    visible: h =>
      h.floors.length > 1 &&
      resolveSpec(withStairMat(h, 'wood')).stair.mat.layer !== resolveSpec(withStairMat(h, 'stone')).stair.mat.layer,
    probe: true,
  },
);

// ------------------------------------------------------------------ roof
const tiles = (cover: string) => cover !== 'toprak' && cover !== 'tas';
/** a kind of roof together with a cover and pitch that can be built on it */
export function withRoofKind(h: House, kind: House['roof']['kind']): House {
  const s = STYLES[styleOf(h)].roof;
  return edit(h, c => {
    const flat = kind === 'flat';
    c.roof.kind = kind;
    if (kind === 'cadir') return;
    if (flat ? tiles(c.roof.cover) : c.roof.cover === 'toprak' || c.roof.cover === 'keci_kili')
      c.roof.cover = flat ? 'toprak' : s.kind === 'flat' ? 'alaturka' : s.cover;
    if (!flat && c.roof.pitch < 8) c.roof.pitch = s.pitch || 20;
  });
}
const ROOF: Place = { view: 'roof', picks: ['roof'], stage: 5 };
const roofKindGroup = choice(
  'roofKind',
  'cati',
  'group.roofKind',
  { ...ROOF, stage: 4 },
  {
    ids: h =>
      h.roof.kind === 'cadir' ? ['hip', 'gable', 'uc_omuz', 'flat', 'cadir'] : ['hip', 'gable', 'uc_omuz', 'flat'],
    value: h => h.roof.kind,
    apply: (h, v) => withRoofKind(h, v as House['roof']['kind']),
    // some plans leave a flat patch under a ridged roof
    probe: true,
  },
);
const covered = (h: House, v: string) =>
  edit(h, c => {
    c.roof.cover = v as House['roof']['cover'];
  });
const coverGroup = choice('roofCover', 'cati', 'group.roofCover', ROOF, {
  ids: h => ROOF_COVERS.filter(v => v !== 'keci_kili' || h.roof.cover === v || h.roof.kind === 'cadir'),
  value: h => h.roof.cover,
  apply: covered,
  off: (h, v) => {
    if (h.roof.kind === 'cadir') return null;
    if (h.roof.kind === 'flat')
      return tiles(v)
        ? {
            off: 'option.off.coverFlat',
            fix: { label: 'option.fix.pitched', apply: x => covered(withRoofKind(x, 'hip'), v) },
          }
        : null;
    return v === 'toprak'
      ? {
          off: 'option.off.coverPitched',
          fix: { label: 'option.fix.flat', apply: x => covered(withRoofKind(x, 'flat'), v) },
        }
      : null;
  },
});
const PITCH: Record<string, number> = { az: 14, orta: 22, dik: 30 };
const pitchGroup = choice('pitch', 'cati', 'group.pitch', ROOF, {
  ids: () => Object.keys(PITCH),
  value: h => (h.roof.kind === 'flat' ? null : h.roof.pitch <= 18 ? 'az' : h.roof.pitch <= 26 ? 'orta' : 'dik'),
  apply: (h, v) =>
    edit(h, c => {
      c.roof.pitch = PITCH[v];
    }),
  off: h =>
    h.roof.kind === 'flat'
      ? { off: 'option.off.flatPitch', fix: { label: 'option.fix.pitched', apply: x => withRoofKind(x, 'hip') } }
      : null,
});
const EAVE: Record<string, number> = { kisa: 35, orta: 70, genis: 110 };
const eaveGroup = choice('eave', 'cati', 'group.eave', ROOF, {
  ids: () => Object.keys(EAVE),
  value: h => (h.roof.eave <= 52 ? 'kisa' : h.roof.eave <= 90 ? 'orta' : 'genis'),
  apply: (h, v) =>
    edit(h, c => {
      c.roof.eave = EAVE[v];
    }),
});
const chimneyGroup = choice(
  'chimney',
  'cati',
  'group.chimney',
  { view: 'roof', picks: ['chimney'], stage: 5 },
  {
    ids: h => {
      const ids = ['auto', '0', '1', '2', '3', '4', '5', '6'];
      return ids.includes(String(h.roof.chimneys)) ? ids : [...ids, String(h.roof.chimneys)];
    },
    value: h => String(h.roof.chimneys),
    apply: (h, v) =>
      edit(h, c => {
        c.roof.chimneys = v === 'auto' ? v : Number(v);
      }),
  },
);

// ------------------------------------------------------------------ yard
export function withYardWall(h: House, wallId: House['yard']['wall']): House {
  return edit(h, c => {
    if (c.yard.wall === 'none' && wallId !== 'none' && c.yard.gate.kind === 'none')
      c.yard.gate.kind = STYLES[styleOf(c)].yard.gate;
    c.yard.wall = wallId;
  });
}
const yardWallGroup = choice(
  'yardWall',
  'avlu',
  'group.yardWall',
  { view: 'yard', picks: ['yardWall'], stage: 7 },
  {
    ids: () => YARD_WALLS,
    value: h => h.yard.wall,
    apply: (h, v) => withYardWall(h, v as House['yard']['wall']),
  },
);
const gateGroup = choice(
  'gate',
  'avlu',
  'group.gate',
  { view: 'street', picks: ['gate'], stage: 7 },
  {
    ids: () => GATE_KINDS,
    value: h => h.yard.gate.kind,
    apply: (h, v) =>
      edit(h, c => {
        c.yard.gate.kind = v as House['yard']['gate']['kind'];
      }),
  },
);
const groundGroup = choice(
  'ground',
  'avlu',
  'group.ground',
  { view: 'yard', picks: ['ground'], stage: 7 },
  {
    ids: () => GROUNDS,
    value: h => h.yard.ground,
    apply: (h, v) =>
      edit(h, c => {
        c.yard.ground = v as House['yard']['ground'];
      }),
  },
);

/** free ground around the house for the three yard sizes, plan units: north, east, south (the front yard), west */
const MARGINS: Record<string, [number, number, number, number]> = {
  s: [1, 3, 8, 3],
  m: [3, 6, 14, 6],
  l: [8, 12, 22, 12],
};
/** the plot for a size; a side on which the house stands on the plot edge stays there */
function plot(h: House, size: string) {
  const b = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  const add = (x0: number, z0: number, x1: number, z1: number) => {
    b.x0 = Math.min(b.x0, x0);
    b.z0 = Math.min(b.z0, z0);
    b.x1 = Math.max(b.x1, x1);
    b.z1 = Math.max(b.z1, z1);
  };
  for (const f of h.floors) for (const r of f.rooms) add(r.x, r.z, r.x + r.w, r.z + r.d);
  for (const { boxes: q } of layoutOf(h).stairs)
    add(
      Math.floor(q.x0 / UNIT + 0.01),
      Math.floor(q.z0 / UNIT + 0.01),
      Math.ceil(q.x1 / UNIT - 0.01),
      Math.ceil(q.z1 / UNIT - 0.01),
    );
  if (!Number.isFinite(b.x0)) add(h.yard.x, h.yard.z, h.yard.x + h.yard.w, h.yard.z + h.yard.d);
  const Y = h.yard,
    [n, e, s, w] = MARGINS[size];
  const north = b.z0 > Y.z ? n : 0,
    west = b.x0 > Y.x ? w : 0,
    south = b.z1 < Y.z + Y.d ? s : 0,
    east = b.x1 < Y.x + Y.w ? e : 0;
  const [lo, hi] = LIMITS.yardSize;
  return {
    x: b.x0 - west,
    z: b.z0 - north,
    w: clamp(b.x1 - b.x0 + west + east, lo, hi),
    d: clamp(b.z1 - b.z0 + north + south, lo, hi),
  };
}
function resized(h: House, size: string): House {
  const p = plot(h, size),
    Y = h.yard;
  const c = edit(h, x => {
    Object.assign(x.yard, p);
    gatesFollow(x.yard, alongX, pos => (pos * p.w) / Y.w);
    gatesFollow(
      x.yard,
      side => !alongX(side),
      pos => (pos * p.d) / Y.d,
    );
  });
  // whatever stands outside the new plot moves in
  const inside = (q: House['props'][number]) =>
    q.x >= p.x * 2 + 1 && q.x <= (p.x + p.w) * 2 - 1 && q.z >= p.z * 2 + 1 && q.z <= (p.z + p.d) * 2 - 1;
  const out = c.props.filter(q => !q.y && !q.f && !inside(q));
  let result: House = { ...c, props: c.props.filter(q => q.y || q.f || inside(q)) };
  if (h.yard.more || h.props.some(q => q.f)) result = settle(result);
  for (const q of out) result = addProp(result, q.k) ?? result;
  return result;
}
const LANES = { yok: undefined, sol: 3, sag: 1 } as const;
const laneGroup = choice(
  'lane',
  'avlu',
  'group.lane',
  { view: 'yard', stage: 7 },
  {
    ids: () => Object.keys(LANES),
    value: h => (h.yard.lane === 3 ? 'sol' : h.yard.lane === 1 ? 'sag' : 'yok'),
    apply(h, v) {
      const { lane: _, ...yard } = h.yard,
        lane = LANES[v as keyof typeof LANES];
      return { ...copy(h), yard: structuredClone(lane ? { ...yard, lane } : yard) };
    },
  },
);
const area = (r: { w: number; d: number }) => r.w * r.d;
const yardSizeValue = (h: House) =>
  [...SIZE_IDS].sort(
    (a, b) => Math.abs(Math.log(area(plot(h, a)) / area(h.yard))) - Math.abs(Math.log(area(plot(h, b)) / area(h.yard))),
  )[0];
const yardSizeGroup = choice(
  'yardSize',
  'avlu',
  'group.yardSize',
  { view: 'top', stage: 7 },
  {
    ids: () => SIZE_IDS,
    value: yardSizeValue,
    label: v => 'opt.yardSize.' + v,
    apply: resized,
    // a house built to all four edges of its plot has no yard to grow
    off: (h, v) => (area(plot(h, v)) === area(plot(h, yardSizeValue(h))) ? { off: 'option.off.sameLook' } : null),
  },
);

const TREES = [
  'crt_tree_fruit',
  'crt_tree_pomegranate',
  'crt_tree_olive',
  'crt_tree_plane',
  'crt_tree_poplar',
  'crt_tree_pine',
  'crt_tree_cypress',
];
const ANIMALS = [
  'anm_hen',
  'anm_rooster',
  'anm_cat',
  'anm_dog',
  'anm_sheep',
  'anm_goat_kid',
  'anm_cow',
  'anm_donkey',
  'roof_stork_nest',
];
const THINGS = [
  'crt_well',
  'crt_fountain_wall',
  'crt_pool_rect',
  'crt_pool_round',
  'crt_oven_dome',
  'crt_tandir',
  'crt_hearth_open',
  'crt_arbour_vine_3x3',
  'crt_jar_kup',
  'crt_jar_testi',
  'crt_woodpile',
  'crt_bench',
  'crt_taht',
  'crt_swing',
  'crt_haystack',
  'crt_cart_oxen',
  'crt_tractor',
  'crt_coop_hen',
  'crt_hay_store',
  'crt_serender',
  'crt_outhouse',
  'crt_tent_black',
  'crt_beehive',
  'crt_dung_stack',
  'crt_laundry_line',
  'crt_kilim_hang',
  'crt_dry_peppers',
  'crt_cay_set',
  'crt_basket',
  'crt_sack',
  'crt_barrel',
  'crt_churn_yayik',
  'crt_pumpkins',
  'crt_flag_tr',
  'crt_fence_wood_2m',
  'crt_fence_wattle_2m',
];
const PLANTS = [
  'crt_pot_geranium',
  'crt_tin_planter',
  'crt_vine_wall',
  'crt_bush',
  'crt_sunflower',
  'crt_veg_row',
  'crt_corn_row',
  'crt_tea_row',
  'crt_rock_a',
  'crt_rock_b',
];
/** things of one season are offered in that season */
const SEASONAL: Partial<Record<House['env']['season'], string[]>> = {
  winter: ['crt_newyear_tree', 'crt_snowman', 'crt_snow_pile'],
  autumn: ['crt_leaf_pile'],
};
/** furniture, for the rooms of a house that stands open */
export const FURNITURE = [
  'int_divan_2m',
  'int_sedir_1m',
  'int_sedir_blue_1m',
  'int_sedir_corner',
  'int_yukluk',
  'int_cupboard_carved',
  'int_dresser',
  'int_chest',
  'int_ocak_hood',
  'int_ocak_plain',
  'int_stove',
  'int_mangal',
  'int_bed_brass',
  'int_cradle',
  'int_kilim',
  'int_kilim_blue',
  'int_cushion_floor',
  'int_pouf',
  'int_sofra',
  'int_tray_table',
  'int_table_wood',
  'int_chair_wood',
  'int_counter_kitchen',
  'int_shelf_copper',
  'int_sergen_1m',
  'int_grain_bin',
  'int_curtain',
  'int_mirror_wall',
  'int_clock_wall',
  'int_lamp_wall',
  'int_lamp_gas',
  'int_radio',
  'int_rahle',
  'int_loom',
  'int_spinning_wheel',
];

// ------------------------------------------------------------------ the list
export const OPTIONS: OptionGroup[] = [
  choice(
    'style',
    'ev',
    'group.style',
    { view: 'hero' },
    {
      ids: () => STYLE_IDS,
      value: h => h.style,
      label: v => 'style.' + v,
      apply: (h, v) => restyle(h, v as House['style']),
    },
  ),
  planGroup('plan', 'group.plan'),
  planGroup('planMore', 'group.planMore'),
  choice(
    'size',
    'ev',
    'group.size',
    { view: 'hero' },
    {
      ids: () => SIZE_IDS,
      value: h => (h.gen && !h.gen.edited ? h.gen.size : null),
      label: v => 'opt.size.' + v,
      apply: (h, v) => replan(h, { size: v as SizeId }),
    },
  ),
  choice(
    'storeys',
    'ev',
    'group.storeys',
    { view: 'street', stage: 3 },
    {
      ids: h => (h.floors.length > 3 ? ['1', '2', '3', String(h.floors.length)] : ['1', '2', '3']),
      value: h => String(h.floors.length),
      off: (h, v) => (v !== '1' && isBlank(h) ? { off: 'build.firstRoom' } : null),
      apply: (h, v) => {
        if (h.gen && !h.gen.edited) return replan(h, { floors: Number(v) });
        let c: House | null = h;
        while (c && c.floors.length !== Number(v)) c = c.floors.length < Number(v) ? addStorey(c) : dropStorey(c);
        return c ?? h;
      },
    },
  ),
  wall(0),
  wall(1),
  colourGroup,
  woodGroup,
  windowGroup,
  shutterGroup,
  doorGroup,
  streetGroup,
  bayKindGroup,
  bayPlaceGroup,
  bayDepthGroup,
  pedimentGroup,
  jettyGroup,
  bracketGroup,
  galleryGroup,
  postGroup,
  railGroup,
  archGroup,
  stairGroup,
  stairMatGroup,
  roofKindGroup,
  coverGroup,
  pitchGroup,
  eaveGroup,
  chimneyGroup,
  yardWallGroup,
  gateGroup,
  groundGroup,
  yardSizeGroup,
  laneGroup,
  counter('trees', 'group.trees', h => local(STYLES[styleOf(h)].trees, TREES)),
  counter('animals', 'group.animals', h => local(STYLES[styleOf(h)].animals, ANIMALS)),
  counter('items', 'group.items', h =>
    local({ ...STYLES[styleOf(h)].props, ...STYLES[styleOf(h)].plants }, [
      ...(SEASONAL[h.env.season] ?? []),
      ...THINGS,
    ]),
  ),
  counter('plants', 'group.plants', h => local(STYLES[styleOf(h)].plants, PLANTS)),
  choice(
    'time',
    'ortam',
    'group.time',
    { view: 'hero' },
    {
      ids: () => TIME_IDS,
      value: h => h.env.time,
      apply: (h, v) =>
        edit(h, c => {
          c.env.time = v as House['env']['time'];
        }),
    },
  ),
  choice(
    'season',
    'ortam',
    'group.season',
    { view: 'hero' },
    {
      ids: () => SEASON_IDS,
      value: h => h.env.season,
      apply: (h, v) =>
        edit(h, c => {
          c.env.season = v as House['env']['season'];
        }),
    },
  ),
];
