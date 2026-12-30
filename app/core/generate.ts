// Making houses: plan templates -> storeys -> yard -> a furnished yard that tells a story. Everything comes from the seed.

import provinces from '../data/provinces.json' with { type: 'json' };
import type { Box, Site, SpotOptions, WallRun } from './check.ts';
import {
  addItem,
  FACE_R,
  fits,
  footprint,
  freeSpot,
  gateMouth,
  gateSpot,
  hits,
  isProp,
  isTree,
  makeSite,
  PARTS,
  settle,
  wallRuns,
} from './check.ts';
import type { AddProp, GenerateHouse, GenerateOptions, Replan, Restyle } from './contracts.ts';
import { derive } from './layout.ts';
import type {
  BayKind,
  ColourId,
  FinishId,
  Floor,
  House,
  PlanId,
  PlotId,
  Prop,
  Room,
  RoomKind,
  Side,
  SizeId,
  StyleId,
  Yard,
} from './model.ts';
import {
  clamp,
  isOpen,
  LIMITS,
  MODEL_VERSION,
  PLAN_IDS,
  PROP_UNIT,
  RULESET,
  STYLE_IDS,
  UNIT,
  WOOD_IDS,
} from './model.ts';
import { hillside, placeOnPlot, plotsOf, withStairs } from './plots.ts';
import type { StyleData } from './spec.ts';
import { canJut, resolveSpec, STYLES } from './spec.ts';
import { difference, type Traits, traits } from './variety.ts';

const PROVINCES = provinces as { plate: number; style: StyleId; evidence: string }[];

// ------------------------------------------------------------------ chance
export function random(...seed: number[]) {
  let a = 0x2545f491;
  for (const s of seed) {
    a = Math.imul(a ^ (s | 0), 0x9e3779b1);
    a ^= a >>> 16;
  }
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  const chance = (p: number) => next() < p;
  const weighted = <T extends string>(table: Partial<Record<T, number>>, fallback: T): T => {
    const list = Object.entries(table) as [T, number][];
    let v = next() * list.reduce((s, e) => s + e[1], 0);
    for (const [k, w] of list) if ((v -= w) < 0) return k;
    return fallback;
  };
  return { next, int, pick, chance, weighted };
}
type Rnd = ReturnType<typeof random>;

// ------------------------------------------------------------------ plans (local coordinates, the open front to the south)
export const plansFor = (style: StyleId): PlanId[] => PLAN_IDS.filter(p => STYLES[style].plans[p]);

const R = (k: RoomKind, x: number, z: number, w: number, d: number, o: Partial<Room> = {}): Room => ({
  id: 0,
  k,
  x,
  z,
  w,
  d,
  ...o,
});
const CLOSED_PLANS: ReadonlySet<PlanId> = new Set<PlanId>(['ic_sofa', 'orta_sofa']);
/** room width, room depth, gallery depth (half metres) */
const DIMS: Record<SizeId, [number, number, number, number, number, number]> = {
  s: [6, 8, 6, 8, 4, 5],
  m: [7, 10, 7, 9, 4, 6],
  l: [9, 11, 8, 10, 5, 6],
};

function template(plan: PlanId, size: SizeId, r: Rnd): Room[] {
  const [w0, w1, d0, d1, g0, g1] = DIMS[size];
  const W = () => r.int(w0, w1),
    D = () => r.int(d0, d1),
    G = () => r.int(g0, g1);
  const main: RoomKind = r.chance(0.6) ? 'basoda' : 'oda';
  const d = D(),
    g = G();
  const gallery = (x: number, z: number, w: number, depth: number, open: Side[] = [1, 2, 3], o: Partial<Room> = {}) =>
    R('hayat', x, z, w, depth, { open, ...o });
  /** the gallery in front of a row: whole, shorter at one end, closed at an end, or with a little kiosk that steps out */
  const front = (width: number, z: number): Room[] => {
    const v = r.int(0, 5);
    if (v === 1) {
      const cut = r.int(2, 4);
      return [gallery(r.chance(0.5) ? cut : 0, z, width - cut, g)];
    }
    if (v === 2) return [gallery(0, z, width, g, r.chance(0.5) ? [2, 3] : [1, 2])];
    if (v === 3) {
      const k = r.int(5, 7),
        x = r.chance(0.5) ? 0 : width - k;
      return [gallery(0, z, width, g, [1, 2, 3], { g: 2 }), gallery(x, z + g, k, r.int(3, 4), [1, 2, 3], { g: 2 })];
    }
    return [gallery(0, z, width, g)];
  };
  const row = (widths: number[], kinds: RoomKind[], z: number, depth: number, extra: number[] = []) => {
    let x = 0;
    return widths.map((w, i) => {
      const room = R(kinds[i], x, z, w, depth + (extra[i] ?? 0));
      x += w;
      return room;
    });
  };
  switch (plan) {
    case 'tek_oda': {
      const w = W() + r.int(2, 5);
      const room = R('oda', 0, 0, w, d);
      if (r.chance(0.35))
        return [
          room,
          gallery(0, d, w, g, [2, 3], { g: 2 }),
          gallery(w, r.int(0, 3), g, d + g - 3, [0, 1, 2], { g: 2 }),
        ].map(q => (q.x === w ? { ...q, d: d + g - q.z } : q));
      return [room, ...front(w, d)];
    }
    case 'iki_oda':
    case 'uc_oda': {
      const widths = plan === 'iki_oda' ? [W(), W()] : [W(), r.int(w0 - 1, w1), W()];
      const kinds = widths.map((_, i): RoomKind => (i === widths.length - 1 ? main : 'oda'));
      const total = widths.reduce((s, w) => s + w, 0);
      // one end room steps forward and closes the end of the gallery
      if (r.chance(0.35)) {
        const rooms = row(widths, kinds, 0, d),
          end = rooms[rooms.length - 1],
          e = Math.min(g - 1, r.int(2, 4));
        end.d += e;
        return [...rooms, gallery(0, d, total - end.w, g, [2, 3])];
      }
      return [...row(widths, kinds, 0, d), ...front(total, d)];
    }
    case 'eyvanli': {
      const a = W(),
        e = r.int(5, 7),
        b = W(),
        rooms = row([a, e, b], ['oda', 'eyvan', main], 0, d);
      rooms[1].open = [2];
      if (r.chance(0.3)) {
        rooms[2].d += 3;
        return [...rooms, gallery(0, d, a + e, g, [2, 3])];
      }
      return [...rooms, ...front(a + e + b, d)];
    }
    case 'l_sofa': {
      const a = W(),
        b = W(),
        c = W(),
        d2 = D();
      return [
        ...row([a, b, c], [r.chance(0.6) ? 'kiler' : 'mutfak', 'oda', main], 0, d),
        R('oda', 0, d, a, d2),
        gallery(a, d, b + c - (r.chance(0.3) ? r.int(2, 4) : 0), Math.min(g, d2), [1, 2]),
      ];
    }
    case 'u_sofa': {
      const a = W(),
        b = W() + r.int(0, 2),
        c = W(),
        d2 = r.int(d0, d1 - 1),
        d3 = r.chance(0.6) ? d2 : D();
      return [
        ...row([a, b, c], ['kiler', main, 'mutfak'], 0, d),
        R('oda', 0, d, a, d2),
        R('oda', a + b, d, c, d3),
        gallery(a, d, b, Math.min(g + r.int(0, 1), d2, d3), [2]),
      ];
    }
    case 'ic_sofa': {
      const a = W(),
        c = r.int(5, 8),
        b = W(),
        d2 = D();
      // the hall reaches back past the stairwell, so the back rooms have a door onto it
      return [
        R('oda', 0, 0, a, d),
        R('merdiven', a, 0, c, d - 3, { g: 1 }),
        R('oda', a + c, 0, b, d),
        R('oda', 0, d, a, d2),
        R('sofa', a, d - 3, c, d2 + 3 + (r.chance(0.3) ? 1 : 0), { g: 1 }),
        R(main, a + c, d, b, d2),
      ];
    }
    case 'orta_sofa': {
      const a = W(),
        c = r.int(5, 8),
        b = W(),
        m = r.int(5, 7),
        d2 = D();
      return [
        R('oda', 0, 0, a, d),
        R('merdiven', a, 0, c, d, { g: 1 }),
        R('oda', a + c, 0, b, d),
        R('sofa', 0, d, a, m, { g: 1 }),
        R('sofa', a, d, c, m, { g: 1 }),
        R('sofa', a + c, d, b, m, { g: 1 }),
        R('oda', 0, d + m, a, d2),
        R('sofa', a, d + m, c, d2, { g: 1 }),
        R(main, a + c, d + m, b, d2),
      ];
    }
    case 'mabeyn': {
      const a = W(),
        c = r.int(5, 6),
        b = W(),
        dd = d + r.int(0, 2);
      const rooms = row([a, c, b], ['oda', 'sofa', main], 0, dd);
      if (r.chance(0.55)) rooms.push(R('mutfak', a + c + b, 0, r.int(6, 8), dd - r.int(0, 2)));
      const v = r.next();
      if (v < 0.45) rooms.push(gallery(a, dd, c, r.int(3, 4)));
      else if (v < 0.85) rooms.push(...front(a + c + b, dd));
      return rooms;
    }
    case 'ashaneli': {
      const widths = r.chance(0.3) ? [r.int(6, 8), r.int(5, 7), r.int(6, 8)] : [W(), W()];
      const total = widths.reduce((s, w) => s + w, 0),
        m = r.int(4, 6);
      const front = row(
        widths,
        widths.map((_, i) => (i === widths.length - 1 ? main : 'oda')),
        d + m,
        D(),
      );
      const rooms = [R('mutfak', 0, 0, total, d, { top: 'isiklik' }), R('sofa', 0, d, total, m), ...front];
      // the main room may step out; a gallery fills what is left in front of the others
      const end = front[front.length - 1],
        e = r.chance(0.4) ? r.int(2, 3) : 0;
      end.d += e;
      if (r.chance(0.45)) rooms.push(gallery(0, d + m + front[0].d, e ? total - end.w : total, r.int(3, 4)));
      if (r.chance(0.2)) rooms.push(R('kiler', r.chance(0.5) ? total : -5, r.int(0, 2), 5, d + r.int(-1, 2)));
      return rooms;
    }
    case 'revak': {
      const a = W(),
        e = r.int(6, 9),
        b = W(),
        rooms = row([a, e, b], ['oda', 'eyvan', main], 0, d + 1);
      rooms[1].open = [2];
      return [...rooms, gallery(0, d + 1, a + e + b - (r.chance(0.3) ? r.int(3, 5) : 0), g)];
    }
    case 'avlulu': {
      const a = W(),
        b = W(),
        c = W(),
        e = r.int(6, 8),
        f = r.int(6, 9),
        h = r.int(6, 9);
      const rooms = [
        ...row([a, b, c], ['kiler', 'oda', main], 0, d),
        R('oda', 0, d, e, f),
        R('mutfak', 0, d + f, e, h),
      ];
      // the summer room of the court: an eyvan in the wing across from the other one
      rooms.push(R('eyvan', a + b + c - e, d, e, r.int(6, 8), { open: [3] }));
      return rooms;
    }
  }
}

// ------------------------------------------------------------------ storeys
const STONE: ReadonlySet<StyleId> = new Set<StyleId>(['mardin', 'diyarbakir', 'antep', 'kapadokya']);
/** Aegean outside stairs are stone under a wooden gallery */
const stairMatOf = (style: StyleId) => (style === 'ege' ? 'stone' : STYLES[style].stair[0]);
const TINTS: Partial<Record<StyleId, ColourId[]>> = {
  ege: ['beyaz', 'civit', 'asi', 'krem'],
  marmara: ['civit', 'yesil', 'asi', 'gul'],
  safranbolu: ['beyaz', 'krem', 'gul'],
  akdeniz: ['beyaz', 'krem'],
  karadeniz: ['beyaz', 'krem', 'yesil'],
  konya: ['beyaz', 'civit', 'krem'],
  dogu: ['beyaz', 'krem'],
  antep: ['beyaz', 'krem'],
  kapadokya: ['beyaz', 'krem'],
};
const STORES: Record<string, RoomKind[]> = {
  farm: ['ahir', 'kiler', 'samanlik', 'mutfak'],
  town: ['kiler', 'mutfak', 'kiler', 'ahir'],
};
const isStore = (k: RoomKind) => k === 'kiler' || k === 'ahir' || k === 'samanlik';
const FARM: ReadonlySet<StyleId> = new Set<StyleId>(['karadeniz', 'konya', 'dogu', 'akdeniz']);

const box = (r: Room) => ({ x0: r.x, z0: r.z, x1: r.x + r.w, z1: r.z + r.d });
const cellsFree = (rooms: Room[], b: Box) => !rooms.some(r => hits(box(r), b));
const extent = (rooms: Room[]): Box => ({
  x0: Math.min(...rooms.map(r => r.x)),
  z0: Math.min(...rooms.map(r => r.z)),
  x1: Math.max(...rooms.map(r => r.x + r.w)),
  z1: Math.max(...rooms.map(r => r.z + r.d)),
});

/** Samsun and Sinop: planks laid on their sides with crossing corners, a hall with rooms round it, a hipped roof; the big
 *  kitchen hall across the back and the stone-filled frames belong to the houses east of them */
const MIDDLE_COAST: ReadonlySet<number | null> = new Set([55, 57]);
const MIDDLE_PLANS: Partial<Record<PlanId, number>> = { l_sofa: 4, ic_sofa: 4, iki_oda: 1 };

function finishes(style: StyleId, floors: number, r: Rnd, middle: boolean): FinishId[] {
  const s = STYLES[style];
  const ground = r.pick([s.finish[0], ...s.alt[0]]),
    upper = r.pick(
      middle ? (['log', 'log', 'log', 'himis', 'boards'] as const) : [s.finish[1], s.finish[1], ...s.alt[1]],
    );
  if (floors === 1)
    return [style === 'ege' || style === 'marmara' || style === 'safranbolu' ? r.pick([upper, upper, ground]) : upper];
  return [ground, ...Array<FinishId>(floors - 1).fill(upper)];
}

/** the plan as storeys, bottom up */
function storeys(style: StyleId, plan: PlanId, living: Room[], floors: number, r: Rnd): Room[][] {
  const flat = STYLES[style].roof.kind === 'flat';
  const copy = () => living.map(q => ({ ...q }));
  const out: Room[][] = [];
  if (floors === 1) out.push(copy().map(q => (q.k === 'merdiven' ? { ...q, k: 'sofa' as const } : q)));
  else {
    const stores = STORES[FARM.has(style) ? 'farm' : 'town'];
    let n = r.int(0, 3);
    // stone houses keep their arcade on the ground; timber ones let the gallery stand on posts
    const keepGallery = (STONE.has(style) || plan === 'revak') && r.chance(0.6);
    const ground = copy().flatMap(q => {
      if (q.k === 'hayat') return keepGallery ? [q] : [];
      if (q.k === 'eyvan') return [STONE.has(style) ? q : { ...q, k: 'taslik' as const, open: undefined }];
      const k: RoomKind = q.k === 'merdiven' ? 'merdiven' : q.k === 'sofa' ? 'taslik' : stores[n++ % 4];
      return [{ ...q, k, top: undefined }];
    });
    // two stores of a kind side by side are one long one, with one door
    ground.forEach((q, i) => {
      const next = ground[i + 1];
      if (!next || q.g !== undefined || next.g !== undefined || !isStore(q.k) || !isStore(next.k)) return;
      if (next.z === q.z && next.d === q.d && next.x === q.x + q.w && r.chance(0.6)) {
        next.k = q.k;
        q.g = next.g = 3 + i;
      }
    });
    out.push(ground);
    const upperWing = r.chance(0.35);
    for (let f = 1; f < floors; f++) {
      let up = copy();
      if (plan === 'avlulu') {
        const back = up.filter(q => q.z === 0),
          e = living[3].w,
          total = extent(back).x1;
        up = [
          ...back,
          R('hayat', e, back[0].d, total - e - (r.chance(0.4) ? r.int(2, 4) : 0), r.int(4, 5), { open: [1, 2] }),
        ];
        if (upperWing) up.push({ ...living[3] });
      }
      // a flat roof under an open sky becomes a terrace
      if (flat && !CLOSED_PLANS.has(plan)) {
        const rooms = up.filter(q => !isOpen(q));
        if (plan === 'revak' && r.chance(0.5))
          up = up.map(q => (q.k === 'hayat' ? { ...q, k: 'teras' as const, open: undefined } : q));
        if (rooms.length > 2 && r.chance(0.5)) {
          const end = r.chance(0.5) ? rooms[0] : rooms[rooms.length - 1];
          up = up.map(q => (q.x === end.x && q.z === end.z && q.k === end.k ? R('teras', q.x, q.z, q.w, q.d) : q));
        }
      }
      out.push(up);
    }
    // the way up the outside: a stair along the front of the gallery, at one end, or left to the layout
    if (!CLOSED_PLANS.has(plan)) {
      const g = out[1].filter(q => q.k === 'hayat' || q.k === 'teras').sort((p, q) => q.z - p.z || q.w - p.w)[0];
      const mat = stairMatOf(style);
      if (g && r.chance(0.85)) {
        if (g.w >= 8 && r.chance(0.75))
          g.stair = { side: 2, pos: r.chance(0.5) ? r.int(0, 2) : r.int(g.w - 9, g.w - 7), run: 'along', mat };
        else g.stair = { side: r.pick([1, 3] as const), run: r.pick(['along', 'out'] as const), mat };
      }
    }
  }
  return out;
}

/** a low service wing against one side of the ground floor, under its own roof; on a farm it may be a whole barn */
function addWing(style: StyleId, floors: Room[][], r: Rnd): void {
  const ground = floors[0],
    e = extent(ground.filter(q => !isOpen(q)));
  const barn = FARM.has(style) && r.chance(0.45);
  const w = barn ? r.int(8, 11) : r.int(5, 8),
    d = Math.min(barn ? r.int(9, 13) : r.int(6, 10), e.z1 - e.z0),
    east = r.chance(0.5);
  const x = east ? e.x1 : e.x0 - w,
    z = r.chance(0.7) ? e.z0 : e.z1 - d;
  const b = { x0: x, z0: z, x1: x + w, z1: z + d };
  if (!floors.every(f => cellsFree(f, b))) return;
  if (!ground.some(q => (east ? q.x + q.w === x : q.x === x + w) && q.z < b.z1 && q.z + q.d > b.z0)) return;
  const kinds: RoomKind[] = barn
    ? ['ahir', 'ahir', 'samanlik']
    : style === 'dogu'
      ? ['tandir', 'ahir', 'samanlik']
      : FARM.has(style)
        ? ['mutfak', 'ahir', 'samanlik', 'kiler']
        : ['mutfak', 'kiler'];
  ground.push(R(r.pick(kinds), x, z, w, d));
}

/** cumba: the same bay on every upper storey, on faces the street or the garden can see */
function addBays(style: StyleId, floors: Room[][], r: Rnd): void {
  const kinds = STYLES[style].bays;
  if (floors.length < 2 || !kinds.length) return;
  const [kind, depth, width] = r.pick(kinds);
  const up = floors[1];
  interface Spot {
    room: Room;
    side: Side;
    len: number;
  }
  const spots: Spot[] = [];
  for (const room of up)
    if (!isOpen(room) && room.k !== 'kiler' && room.k !== 'hela')
      for (const side of [2, 1, 3] as Side[]) {
        const len = side === 2 ? room.w : room.d;
        const out =
          side === 2
            ? { x0: room.x, z0: room.z + room.d, x1: room.x + room.w, z1: room.z + room.d + 4 }
            : side === 1
              ? { x0: room.x + room.w, z0: room.z, x1: room.x + room.w + 4, z1: room.z + room.d }
              : { x0: room.x - 4, z0: room.z, x1: room.x, z1: room.z + room.d };
        if (len >= 6 && floors.slice(1).every(f => cellsFree(f, out))) spots.push({ room, side, len });
      }
  const south = spots.filter(s => s.side === 2),
    sides = spots.filter(s => s.side !== 2);
  const mode = r.int(0, 2);
  const chosen: Spot[] =
    mode === 0
      ? south.length
        ? [r.pick(south)]
        : sides.slice(0, 1)
      : mode === 1
        ? south.length > 1
          ? [south[0], south[south.length - 1]]
          : [...south, ...sides.slice(0, 1)]
        : [...(south.length ? [south[south.length - 1]] : []), ...(sides.length ? [r.pick(sides)] : [])];
  const d = clamp(Math.round(depth / 50) + (r.chance(0.2) ? 1 : 0), 1, 3);
  const extra = r.int(-1, 1);
  for (const { room, side, len } of chosen) {
    const w = clamp(Math.round(width / 50) + extra, 3, len - 2);
    const pos = r.chance(0.7) ? Math.floor((len - w) / 2) : r.chance(0.5) ? 1 : len - w - 1;
    for (const f of floors.slice(1)) {
      const q = f.find(o => o.x === room.x && o.z === room.z && o.k === room.k);
      if (q) (q.bays ??= []).push({ side, pos, w, d: side === 2 ? d : 1, kind: kind as BayKind });
    }
  }
}

/** mirror east-west, or turn the plan north-south */
function flip(floors: Room[][], axis: 'x' | 'z'): void {
  const e = extent(floors.flat()),
    sum = axis === 'x' ? e.x0 + e.x1 : e.z0 + e.z1;
  const side = (s: Side): Side => (axis === 'x' ? ([0, 3, 2, 1] as const)[s] : ([2, 1, 0, 3] as const)[s]);
  const bit: Record<number, number> = axis === 'x' ? { 1: 2, 2: 1, 4: 8, 8: 4 } : { 1: 8, 8: 1, 2: 4, 4: 2 };
  for (const f of floors)
    for (const q of f) {
      const reverses = (s: Side) => (axis === 'x') === (s === 0 || s === 2);
      const len = axis === 'x' ? q.w : q.d;
      if (q.bays)
        q.bays = q.bays.map(b => ({ ...b, side: side(b.side), pos: reverses(b.side) ? len - b.pos - b.w : b.pos }));
      if (q.stair) {
        const s = q.stair,
          pos = s.pos !== undefined && reverses(s.side) ? len - s.pos - 2 : s.pos;
        q.stair = { side: side(s.side), run: s.run, mat: s.mat, ...(pos === undefined ? {} : { pos }) };
      }
      if (q.open) q.open = q.open.map(side);
      if (q.chamfer) q.chamfer = [1, 2, 4, 8].reduce((m, c) => m | (q.chamfer! & c ? bit[c] : 0), 0);
      if (axis === 'x') q.x = sum - q.x - q.w;
      else q.z = sum - q.z - q.d;
    }
}

/** how far the upper storeys step out over the lower ones; undefined = as the tradition does it */
function jettyFor(style: StyleId, r: Rnd): House['look']['jetty'] {
  const v = r.next();
  // on the eastern Black Sea the walls go straight up, and it is a bay on the valley side that steps out
  if (style === 'karadeniz') return v < 0.15 ? 'az' : undefined;
  if (style === 'akdeniz' || style === 'antep' || style === 'dogu') return v < 0.4 ? 'az' : undefined;
  if (style === 'ege' || style === 'safranbolu' || style === 'marmara')
    return v < 0.3 ? 'cok' : v < 0.42 ? 'yok' : undefined;
  return undefined;
}

interface Shell {
  floors: Floor[];
  roof: House['roof'];
  look: House['look'];
}
function shell({ style, plan, size, floors: count, province }: Request, r: Rnd, plain: boolean): Shell {
  const s = STYLES[style],
    middle = style === 'karadeniz' && MIDDLE_COAST.has(province);
  const living = template(plan, size, r);
  const rooms = storeys(style, plan, living, count, r);
  if (!plain && plan !== 'avlulu' && r.chance(CLOSED_PLANS.has(plan) ? 0.25 : 0.45)) addWing(style, rooms, r);
  if (!plain && r.chance(plan === 'ashaneli' ? 0.55 : 0.75)) addBays(style, rooms, r);
  if (style === 'safranbolu' && CLOSED_PLANS.has(plan) && r.chance(0.3)) {
    const e = extent(rooms[rooms.length - 1]);
    for (const f of rooms.slice(1))
      for (const q of f)
        if (!isOpen(q)) {
          const c =
            (q.x === e.x0 && q.z === e.z0 ? 1 : 0) |
            (q.x + q.w === e.x1 && q.z === e.z0 ? 2 : 0) |
            (q.x + q.w === e.x1 && q.z + q.d === e.z1 ? 4 : 0) |
            (q.x === e.x0 && q.z + q.d === e.z1 ? 8 : 0);
          if (c) q.chamfer = c;
        }
  }
  // courtyard L's open towards the camera more often than away from it
  if (r.chance(plan === 'avlulu' || plan === 'l_sofa' ? 0.75 : 0.5)) flip(rooms, 'x');
  if (CLOSED_PLANS.has(plan) && r.chance(0.3)) flip(rooms, 'z');

  const fin = finishes(style, count, r, middle);
  const tint = TINTS[style] && r.chance(0.45) ? r.pick(TINTS[style]!) : undefined;
  const floors = rooms.map((list, i): Floor => {
    const base = i ? s.heights.upper : s.heights.ground;
    const h = i > 1 ? 0 : clamp(base + r.int(-2, 1) * 10, 220, 440);
    const f: Floor = {
      h,
      finish: fin[i],
      rooms: list.map((q, k) => ({ ...(JSON.parse(JSON.stringify(q)) as Room), id: k + 1 })),
    };
    if (tint && fin[i] === 'plaster') f.tint = tint;
    return f;
  });
  for (let i = 2; i < floors.length; i++) floors[i].h = floors[i - 1].h - 10;

  const flat = s.roof.kind === 'flat';
  let kind = s.roof.kind,
    cover = s.roof.cover;
  if (!flat) {
    if (style === 'karadeniz') {
      kind = r.pick(['gable', 'gable', 'uc_omuz', 'uc_omuz', 'hip', 'hip']);
      if (middle) kind = r.chance(0.85) ? 'hip' : 'gable';
      if (r.chance(middle ? 0.1 : 0.3)) cover = 'hartama';
    } else if (style === 'akdeniz' || style === 'marmara') kind = r.pick(['hip', 'hip', 'gable']);
    else if (style === 'ege' && r.chance(0.25)) kind = 'gable';
    if (style === 'marmara' && r.chance(0.4)) cover = 'marsilya';
    if (style === 'antep' && r.chance(0.5)) {
      kind = 'flat';
      cover = 'toprak';
    }
  }
  const roof: House['roof'] = {
    kind,
    cover,
    pitch: kind === 'flat' ? 0 : clamp(s.roof.pitch + r.int(-2, 4), 12, 35),
    eave: clamp(s.roof.eave + r.int(-4, 5) * 5, 20, 150),
    chimneys: r.chance(0.75) ? 'auto' : r.int(1, 3),
  };
  if (count > 1 && kind === 'hip' && (style === 'safranbolu' || style === 'marmara') && r.chance(0.25))
    roof.pediment = true;

  const [, shutterOn, shutterChance] = s.shutter;
  const look: House['look'] = {
    window: (r.chance(0.85) ? s.fam : r.pick(['kanatli', 'giyotin'])) as House['look']['window'],
    shutter:
      shutterOn === 'none' || shutterChance < 0.25
        ? 'yok'
        : r.chance(0.8)
          ? 'tahta'
          : style === 'ege' || style === 'marmara'
            ? 'panjur'
            : 'yok',
    streetGround: s.street[0] as House['look']['streetGround'],
  };
  const jetty = count > 1 && canJut(fin[fin.length - 1]) ? jettyFor(style, r) : undefined;
  if (jetty) look.jetty = jetty;
  if (r.chance(0.3)) look.wood = r.pick(WOOD_IDS.slice(0, 3));
  return { floors, roof, look };
}

// ------------------------------------------------------------------ yard
function yardFor(style: StyleId, r: Rnd): Pick<Yard, 'wall' | 'ground'> & { kind: Yard['gate']['kind'] } {
  const ys = STYLES[style].yard;
  const walls: Partial<Record<StyleId, Yard['wall'][]>> = {
    ege: ['tas', 'tas', 'kirec'],
    konya: ['kerpic', 'kerpic', 'tas'],
    marmara: ['tas', 'cit', 'cit'],
    karadeniz: ['none', 'cit'],
    akdeniz: ['tas', 'cit'],
    safranbolu: ['tas'],
  };
  const wall = r.pick(walls[style] ?? [ys.wall]);
  const kind: Yard['gate']['kind'] =
    wall === 'none'
      ? 'none'
      : wall === 'cit'
        ? 'cit'
        : ys.gate === 'sacakli' || ys.gate === 'cift'
          ? r.pick(['sacakli', 'sacakli', 'cift'] as const)
          : ys.gate === 'cit'
            ? r.pick(['cit', 'cift'] as const)
            : ys.gate;
  const ground = r.chance(0.75)
    ? (ys.ground as Yard['ground'])
    : style === 'ege' || style === 'safranbolu'
      ? 'cim'
      : (ys.ground as Yard['ground']);
  return { wall, ground, kind };
}

/** the gate is near the door or the stair but never right in front of it */
function setGate(
  h: House,
  spec: ReturnType<typeof resolveSpec>,
  layout: ReturnType<typeof derive>['layout'],
  r: Rnd,
): void {
  const Y = h.yard,
    half = Math.ceil((spec.yard.gate?.w ?? 2) / UNIT / 2) + 1,
    side = Y.gate.side;
  if (side === 2) {
    const door = layout.openings.find(o => o.cls === 'main' && o.axis === 'x');
    const at = door
      ? door.c
      : layout.stairs[0]
        ? (layout.stairs[0].from + layout.stairs[0].to) / 2
        : (Y.x + Y.w / 2) * UNIT;
    Y.gate.pos = gateSpot(layout, Y, Math.round(at / UNIT) - Y.x + r.int(4, 8) * (r.chance(0.5) ? 1 : -1), half);
  } else Y.gate.pos = clamp(Y.d - half - r.int(0, 5), half, Y.d - half);
}

// ------------------------------------------------------------------ the story in the yard
/** [part, right, forward, turn (15 degree steps)] in metres from the anchor; the first one is the heart of the group */
type Member = [part: string, right: number, forward: number, turn?: number];
interface Group {
  at: 'wall' | 'house' | 'open' | 'gate';
  items: Member[];
}
export const GROUPS = {
  oven: {
    at: 'wall',
    items: [
      ['crt_oven_dome', 0, 0],
      ['crt_woodpile', 2.1, -0.4],
      ['crt_jar_kup', -1.3, -0.2],
      ['crt_basket', -1.2, 0.7],
    ],
  },
  well: {
    at: 'open',
    items: [
      ['crt_well', 0, 0],
      ['crt_jar_kup', 1.1, 0.1],
      ['crt_jar_testi', 0.9, 0.8],
      ['crt_barrel', -1.3, 0.1],
    ],
  },
  coop: {
    at: 'wall',
    items: [
      ['crt_coop_hen', 0, 0],
      ['anm_hen', 0.2, 1.3, 5],
      ['anm_hen', -0.9, 1.0, 17],
      ['anm_hen', 1.3, 0.8, 22],
      ['anm_rooster', -0.3, 2.0, 9],
    ],
  },
  arbour: {
    at: 'open',
    items: [
      ['crt_arbour_vine_3x3', 0, 0],
      ['int_sofra', 0, 0],
      ['int_cushion_floor', -0.85, 0.1],
      ['int_cushion_floor', 0.85, -0.1],
      ['int_cushion_floor', 0.1, -0.85],
      ['crt_cay_set', 0.8, 0.9],
    ],
  },
  shade: {
    at: 'open',
    items: [
      ['crt_bench', 0, 0],
      ['anm_cat', 1.3, 0.3, 4],
      ['crt_jar_testi', -1.2, 0.1],
    ],
  },
  wood: {
    at: 'house',
    items: [
      ['crt_woodpile', 0, 0],
      ['crt_woodpile', 2.1, 0],
      ['crt_basket', -1.4, 0.2],
    ],
  },
  veg: {
    at: 'wall',
    items: [
      ['crt_veg_row', 0, 0],
      ['crt_veg_row', 0, 0.75],
      ['crt_veg_row', 0, 1.5],
      ['crt_pumpkins', 1.6, 0.4],
    ],
  },
  corn: {
    at: 'wall',
    items: [
      ['crt_corn_row', 0, 0],
      ['crt_corn_row', 0, 0.75],
      ['crt_corn_row', 2.1, 0],
      ['crt_pumpkins', 2.1, 0.9],
    ],
  },
  laundry: {
    at: 'open',
    items: [
      ['crt_laundry_line', 0, 0],
      ['crt_basket', 1.0, 0.7],
    ],
  },
  cart: {
    at: 'gate',
    items: [
      ['crt_cart_oxen', 0, 0],
      ['crt_sack', 1.3, 0.6],
      ['crt_sack', 1.35, -0.1],
    ],
  },
  tandir: {
    at: 'open',
    items: [
      ['crt_tandir', 0, 0],
      ['crt_basket', 0.9, 0.2],
      ['crt_sack', -0.9, 0],
      ['int_cushion_floor', 0, 0.9],
    ],
  },
  hay: {
    at: 'wall',
    items: [
      ['crt_hay_store', 0, 0],
      ['crt_haystack', 2.8, 0],
      ['anm_cow', -2.2, 0.8, 4],
    ],
  },
  stack: {
    at: 'wall',
    items: [
      ['crt_haystack', 0, 0],
      ['anm_donkey', 2.0, 0.4, 19],
      ['crt_sack', -1.5, 0.3],
    ],
  },
  dung: {
    at: 'wall',
    items: [
      ['crt_dung_stack', 0, 0],
      ['crt_basket', 1.3, 0.4],
    ],
  },
  serender: {
    at: 'open',
    items: [
      ['crt_serender', 0, 0],
      ['crt_basket', 2.0, 0.6],
      ['crt_pumpkins', -2.2, 0.4],
    ],
  },
  pool: {
    at: 'open',
    items: [
      ['crt_pool_round', 0, 0],
      ['crt_pot_geranium', 1.8, 0.9],
      ['crt_pot_geranium', -1.8, 0.9],
      ['crt_bench', 0, -2.1],
      ['crt_pot_geranium', 1.8, -0.9],
    ],
  },
  basin: {
    at: 'open',
    items: [
      ['crt_pool_rect', 0, 0],
      ['crt_pot_geranium', 1.3, 0.6],
      ['crt_pot_geranium', -1.3, 0.6],
      ['crt_pot_geranium', 1.3, -0.6],
    ],
  },
  fountain: {
    at: 'wall',
    items: [
      ['crt_fountain_wall', 0, 0],
      ['crt_jar_testi', 0.9, 0.5],
      ['crt_tin_planter', -0.95, 0.3],
    ],
  },
  jars: {
    at: 'house',
    items: [
      ['crt_jar_kup', 0, 0],
      ['crt_jar_kup', 0.7, 0],
      ['crt_jar_kup', 1.4, 0],
      ['crt_jar_testi', 2.0, 0.05],
    ],
  },
  taht: {
    at: 'open',
    items: [
      ['crt_taht', 0, 0],
      ['anm_cat', 0.3, 0.9, 20],
      ['crt_jar_testi', 1.3, 0],
    ],
  },
  churn: {
    at: 'house',
    items: [
      ['crt_churn_yayik', 0, 0],
      ['crt_jar_testi', 0.5, 0],
      ['int_cushion_floor', -0.7, 0.3],
    ],
  },
  sheep: {
    at: 'open',
    items: [
      ['anm_sheep', 0, 0, 3],
      ['anm_sheep', 1.1, 0.5, 8],
      ['anm_sheep', -0.9, 0.9, 22],
    ],
  },
  goats: {
    at: 'open',
    items: [
      ['anm_goat_kid', 0, 0, 2],
      ['anm_goat_kid', 0.8, 0.4, 15],
      ['anm_goat_kid', -0.5, 0.8, 9],
    ],
  },
  cows: {
    at: 'open',
    items: [
      ['anm_cow', 0, 0, 6],
      ['anm_cow', 1.6, 0.8, 9],
    ],
  },
  dog: { at: 'gate', items: [['anm_dog', 0, 0, 3]] },
  winter: {
    at: 'open',
    items: [
      ['crt_snowman', 0, 0],
      ['crt_snow_pile', 1.5, -0.3],
    ],
  },
  autumn: {
    at: 'open',
    items: [
      ['crt_leaf_pile', 0, 0],
      ['crt_pumpkins', 1.2, 0.2],
    ],
  },
} satisfies Record<string, { at: Group['at']; items: Member[] }>;
export type GroupId = keyof typeof GROUPS;
/** the style weight that asks for a group, and a little for everyone */
const WANT: Partial<Record<GroupId, [key: string, base: number]>> = {
  oven: ['crt_oven_dome', 0.3],
  well: ['crt_well', 0.6],
  coop: ['crt_coop_hen', 0.5],
  arbour: ['crt_arbour_vine_3x3', 0.2],
  shade: ['crt_bench', 0.8],
  wood: ['crt_woodpile', 0.8],
  veg: ['crt_veg_row', 0.6],
  laundry: ['', 0.6],
  cart: ['crt_cart_oxen', 0.1],
  tandir: ['crt_tandir', 0],
  stack: ['crt_haystack', 0],
  hay: ['crt_hay_store', 0],
  dung: ['crt_dung_stack', 0],
  serender: ['crt_serender', 0],
  pool: ['crt_pool_round', 0],
  basin: ['crt_pool_rect', 0],
  fountain: ['crt_fountain_wall', 0.1],
  jars: ['crt_jar_kup', 0.5],
  taht: ['crt_taht', 0],
  churn: ['', 0.3],
  sheep: ['anm_sheep', 0],
  goats: ['anm_goat_kid', 0],
  cows: ['anm_cow', 0],
  dog: ['anm_dog', 0.3],
};

const tall = (k: string) => PARTS[k].size[1] > 2.6;
/** would something this high at (x, z) stand between the south-west camera and the front of the house? */
export function inView(site: Site, x: number, z: number, radius: number): boolean {
  const t = site.storeys[0].grid;
  const x0 = t.x0 * UNIT,
    x1 = (t.x0 + t.nx) * UNIT,
    front = (t.z0 + t.nz) * UNIT;
  if (z < front - 1.5) return x < x0 && z > t.z0 * UNIT + 1;
  const back = x + (z - front) * 0.67;
  return back + radius > x0 && back - radius < x1;
}

function add(site: Site, props: Prop[], p: Prop | null): p is Prop {
  if (!p) return false;
  addItem(site, p);
  props.push(p);
  return true;
}
const turn = (r: number) => ((r % 24) + 24) % 24;

/** Put the heart of a group at (x, z) facing r, then whatever else finds a place. */
export function placeGroup(
  site: Site,
  props: Prop[],
  id: GroupId,
  x: number,
  z: number,
  r: number,
  max = 9,
  reach = 0.5,
): boolean {
  const a = (r * Math.PI) / 12,
    c = Math.cos(a),
    s = Math.sin(a);
  let n = 0;
  for (const [part, right, forward, t = 0] of GROUPS[id].items as Member[]) {
    if (n >= max) break;
    const p = freeSpot(site, part, x + right * c + forward * s, z - right * s + forward * c, {
      r: turn(r + t),
      reach: n ? 0.6 : reach,
      clear: true,
      where: tall(part) ? q => !inView(site, q.x * PROP_UNIT, q.z * PROP_UNIT, PARTS[part].size[0] / 2) : undefined,
    });
    if (add(site, props, p)) n++;
    else if (!n) return false;
  }
  return n > 0;
}

/** mostly the walls the south-west camera looks at: those facing south or west */
const seen = (list: WallRun[], r: Rnd) => {
  const good = list.filter(w => w.r === 0 || w.r === 18);
  return good.length && r.chance(0.8) ? good : list;
};

/** an anchor for a group: against the yard wall, against the house, by the gate or out in the open */
function anchor(
  site: Site,
  runs: WallRun[],
  at: Group['at'] | 'stage',
  part: string,
  r: Rnd,
): { x: number; z: number; r: number } {
  const q = site.plot,
    depth = PARTS[part].size[2];
  const front = (site.storeys[0].grid.z0 + site.storeys[0].grid.nz) * UNIT;
  // the part of the front yard the camera sees: it looks down from the south-west, so a wall hides twice its height behind it
  if (at === 'stage') {
    const hidden = 1.8 * (site.spec.yard.wall?.h ?? 0.8),
      x0 = q.x0 + Math.min(hidden, (q.x1 - q.x0) / 3);
    return {
      x: x0 + r.next() * (q.x1 - 1 - x0),
      z: front + 1 + r.next() * Math.max(0.5, q.z1 - front - 1 - hidden),
      r: r.pick([0, 0, 6, 18]),
    };
  }
  if (at === 'wall' || at === 'house') {
    const list = seen(
      runs.filter(w => w.yard === (at === 'wall') && w.b - w.a > 1),
      r,
    );
    const run = list.length ? r.pick(list) : null;
    if (run) {
      const u = run.a + 0.5 + r.next() * Math.max(0, run.b - run.a - 1),
        off = depth / 2 + 0.1;
      const [nx, nz] = [Math.round(Math.sin((run.r * Math.PI) / 12)), Math.round(Math.cos((run.r * Math.PI) / 12))];
      return run.axis === 'x' ? { x: u, z: run.at + nz * off, r: run.r } : { x: run.at + nx * off, z: u, r: run.r };
    }
  }
  if (at === 'gate') {
    const g = gateMouth(site.house, site.spec);
    const u = r.chance(0.5) ? g.a - 1.6 : g.b + 1.6,
      p = g.edge - g.sign * 2.4;
    return g.axis === 'x' ? { x: u, z: p, r: r.pick([0, 6, 18]) } : { x: p, z: u, r: r.pick([0, 12]) };
  }
  const south = r.chance(0.6);
  return {
    x: q.x0 + 1 + r.next() * (q.x1 - q.x0 - 2),
    z: south ? front + 1 + r.next() * Math.max(0, q.z1 - front - 2) : q.z0 + 1 + r.next() * (q.z1 - q.z0 - 2),
    r: r.pick([0, 0, 6, 18]),
  };
}

function group(site: Site, props: Prop[], runs: WallRun[], id: GroupId, r: Rnd, onStage: boolean, tries = 8): boolean {
  const g = GROUPS[id],
    heart = g.items[0][0] as string;
  for (let i = 0; i < tries; i++) {
    const at = onStage && g.at !== 'gate' && i < 4 ? 'stage' : i < tries - 2 ? g.at : 'open';
    const a = anchor(site, runs, at, heart, r);
    if (placeGroup(site, props, id, a.x, a.z, a.r)) return true;
  }
  return false;
}

/** one tree where its crown clears the house and it does not hide the front */
function tree(site: Site, props: Prop[], part: string, r: Rnd): boolean {
  const q = site.plot,
    size = PARTS[part].size,
    radius = Math.max(size[0], size[2]) / 2;
  for (let i = 0; i < 14; i++) {
    const corner = i < 6;
    const x = corner
      ? r.chance(0.5)
        ? q.x0 + 0.8 + r.next() * 1.5
        : q.x1 - 0.8 - r.next() * 1.5
      : q.x0 + 0.6 + r.next() * (q.x1 - q.x0 - 1.2);
    const z = corner
      ? r.chance(0.5)
        ? q.z0 + 0.8 + r.next() * 1.5
        : q.z1 - 0.8 - r.next() * 2
      : q.z0 + 0.6 + r.next() * (q.z1 - q.z0 - 1.2);
    if (size[1] > 2.8 && inView(site, x, z, radius)) continue;
    const apart = props.every(
      p =>
        !isTree(PARTS[p.k]) ||
        Math.hypot(p.x * PROP_UNIT - x, p.z * PROP_UNIT - z) > (radius + PARTS[p.k].size[0] / 2) * 0.7,
    );
    if (apart && add(site, props, freeSpot(site, part, x, z, { r: r.int(0, 23), reach: 0.5, clear: true })))
      return true;
  }
  return false;
}

/** pots along the open edges of an upper gallery, a low table with cushions on it */
export function dressGallery(site: Site, props: Prop[], r: Rnd): void {
  const top = site.storeys.length - 1;
  for (let y = top; y >= 0; y--) {
    const open = [...site.storeys[y].rooms.values()]
      .filter(q => q.k === 'hayat' || q.k === 'teras' || (y && q.k === 'eyvan'))
      .sort((a, b) => b.w * b.d - a.w * a.d);
    if (!open.length) continue;
    const q = open[0],
      cx = (q.x + q.w / 2) * UNIT,
      cz = (q.z + q.d / 2) * UNIT;
    const put = (part: string, x: number, z: number, o: SpotOptions = {}) =>
      add(site, props, freeSpot(site, part, x, z, { y, reach: 0.75, clear: true, ...o }));
    const pots = r.int(2, 4),
      south = (q.z + q.d) * UNIT - 0.35;
    for (let i = 0; i < pots; i++)
      put(
        r.chance(0.7) ? 'crt_pot_geranium' : 'crt_tin_planter',
        q.x * UNIT + 0.6 + ((q.w * UNIT - 1.2) * (i + r.next() * 0.6)) / pots,
        south,
        { reach: 0.5 },
      );
    const x = cx + r.pick([-1, 1]) * q.w * UNIT * 0.25;
    if (r.chance(0.65)) {
      if (put('int_sofra', x, cz, { r: 0 })) {
        put('int_kilim', x, cz, { r: q.w > q.d ? 6 : 0, reach: 0.25 });
        put('int_cushion_floor', x - 0.8, cz, { reach: 0.4 });
        put('int_cushion_floor', x + 0.8, cz, { reach: 0.4 });
      }
    } else put('int_sedir_1m', x, q.z * UNIT + 0.6, { r: 0 });
    if (r.chance(0.5)) put('anm_cat', cx, cz + 0.3, { r: r.int(0, 23) });
    return;
  }
}

function furnish(site: Site, s: StyleData, season: House['env']['season'], r: Rnd): Prop[] {
  const props: Prop[] = [];
  const target = r.int(17, 24);
  let runs = wallRuns(site);
  const weight = (k: string) => (s.props[k] ?? 0) + (s.plants[k] ?? 0) + (s.animals[k] ?? 0);

  // flower pots either side of the front door
  const door = site.layout.openings.find(o => o.cls === 'main');
  if (door) {
    const out = door.face === 1 || door.face === 2 ? 1 : -1,
      p = door.line * UNIT + out * 0.45;
    for (const side of [-1, 1])
      if (side < 0 || r.chance(0.6)) {
        const u = door.c + side * (door.w / 2 + 0.3);
        add(
          site,
          props,
          freeSpot(site, 'crt_pot_geranium', door.axis === 'x' ? u : p, door.axis === 'x' ? p : u, { reach: 0.25 }),
        );
      }
  }
  dressGallery(site, props, r);

  // the big things first: groups that fit this tradition, never the same one twice
  const wishes = new Map<GroupId, number>();
  for (const [id, [key, base]] of Object.entries(WANT) as [GroupId, [string, number]][])
    if (weight(key) + base > 0) wishes.set(id, weight(key) * 2 + base);
  if (season === 'winter') wishes.set('winter', 5);
  if (season === 'autumn') wishes.set('autumn', 2);
  if (s.props.crt_haystack) wishes.set('corn', s.trees.crt_tree_pine ? 2 : 0.3);
  const goal = r.int(4, 6);
  let groups = 0;
  while (groups < goal && wishes.size && props.length < target - 4) {
    const id = r.weighted<GroupId>(Object.fromEntries(wishes), 'shade');
    wishes.delete(id);
    if (id === 'pool' || id === 'basin') {
      // one kind of water is enough for a yard
      wishes.delete('pool');
      wishes.delete('basin');
    }
    if (group(site, props, runs, id, r, groups < 3)) groups++;
  }

  // trees
  const kinds = Object.entries(s.trees);
  const trees = r.int(2, 4);
  for (let i = 0, n = 0; i < trees * 3 && n < trees; i++)
    if (tree(site, props, r.weighted<string>(Object.fromEntries(kinds), 'crt_tree_fruit'), r)) n++;

  // a vine on a wall, shrubs, and whatever is still missing
  runs = wallRuns(site);
  const onWall = (part: string) => {
    const list = seen(
      runs.filter(w => w.b - w.a > PARTS[part].size[0] + 0.1),
      r,
    );
    for (let i = 0; i < 6 && list.length; i++) {
      const w = r.pick(list),
        half = PARTS[part].size[0] / 2,
        u = w.a + half + r.next() * (w.b - w.a - 2 * half);
      if (
        add(
          site,
          props,
          freeSpot(site, part, w.axis === 'x' ? u : w.at, w.axis === 'x' ? w.at : u, { r: w.r, reach: 0, clear: true }),
        )
      )
        return true;
    }
    return false;
  };
  if (s.plants.crt_vine_wall && r.chance(0.8)) onWall('crt_vine_wall');
  if (season === 'spring' || r.chance(0.08)) if (r.chance(0.3)) onWall('crt_flag_tr');
  const fillers = [
    'crt_pot_geranium',
    'crt_bush',
    'crt_tin_planter',
    'crt_jar_kup',
    'crt_bush',
    'anm_hen',
    'anm_cat',
  ].filter(k => !k.startsWith('anm') || weight(k));
  for (let i = 0; i < 60 && props.length < target; i++) {
    const part = r.pick(fillers);
    const list = seen(
      runs.filter(w => w.b - w.a > 0.9),
      r,
    );
    if (!list.length) break;
    const w = r.pick(list),
      u = w.a + 0.4 + r.next() * (w.b - w.a - 0.8),
      out = part.startsWith('anm') ? 1 + r.next() * 2 : PARTS[part].size[2] / 2 + 0.1;
    const nx = Math.round(Math.sin((w.r * Math.PI) / 12)),
      nz = Math.round(Math.cos((w.r * Math.PI) / 12));
    add(
      site,
      props,
      freeSpot(site, part, w.axis === 'x' ? u : w.at + nx * out, w.axis === 'x' ? w.at + nz * out : u, {
        r: r.int(0, 23),
        reach: 0.3,
        clear: true,
      }),
    );
  }
  return props.slice(0, 28);
}

// ------------------------------------------------------------------ the whole house
interface Request {
  seed: number;
  style: StyleId;
  province: number | null;
  plan: PlanId;
  size: SizeId;
  floors: number;
  plot: PlotId;
}

function provinceFor(style: StyleId, r: Rnd): number | null {
  const list = PROVINCES.filter(p => p.style === style);
  if (!list.length) return null;
  return r.pick(list.flatMap(p => (p.evidence === 'studied' ? [p, p, p] : [p]))).plate;
}

interface Built {
  house: House;
  site: Site;
  rnd: Rnd;
}
/** walls, roof, yard and gate with a clean layout: the first attempt that has no problems */
function build(q: Request): Built {
  let best: (Built & { n: number }) | null = null;
  for (let attempt = 0; attempt < 16; attempt++) {
    const r = random(q.seed, attempt, STYLE_IDS.indexOf(q.style), PLAN_IDS.indexOf(q.plan), q.floors);
    const parts = shell(q, r, attempt > 9);
    const yard = yardFor(q.style, r);
    const ys = STYLES[q.style],
      size = placeOnPlot(
        parts.floors,
        q.plot,
        q.plan,
        { width: Math.round(ys.size.yardW / (parts.floors.length === 1 ? 100 : 90)), high: ys.yard.h >= 250 },
        // one side for all sizes and plans of a house
        random(q.seed, 17).chance(0.7) ? 3 : 1,
        r,
      );
    const side: Side = yard.kind !== 'none' && r.chance(0.1) ? r.pick([1, 3] as const) : 2;
    let house: House = {
      v: MODEL_VERSION,
      rules: RULESET,
      name: '',
      style: q.style,
      seed: q.seed,
      province: q.province,
      floors: parts.floors,
      roof: parts.roof,
      yard: {
        x: 0,
        z: 0,
        w: size.w,
        d: size.d,
        wall: yard.wall,
        ground: yard.ground,
        gate: { side: q.plot === 'dar' ? 2 : side, pos: 2, kind: yard.kind },
        ...(size.lane ? { lane: size.lane } : {}),
      },
      props: [],
      look: parts.look,
      env: { time: 'golden', season: 'summer' },
      gen: { plan: q.plan, size: q.size, ...(q.plot === 'duz' ? {} : { plot: q.plot }) },
    };
    if (q.plot === 'yamac') {
      house.yard.sets = hillside(house, r);
      house = withStairs(house);
    }
    const spec = resolveSpec(house),
      derived = derive(house, spec);
    const n = derived.layout.problems.length;
    if (!n) setGate(house, spec, derived.layout, r);
    if (!best || n < best.n) best = { house, site: null!, rnd: r, n };
    if (!n) {
      best.site = makeSite(house, spec, derived);
      break;
    }
  }
  best!.site ??= makeSite(best!.house);
  return best!;
}

/** how often a house has a storey more than usual */
const TALL: Record<StyleId, number> = {
  ege: 0.1,
  safranbolu: 0.1,
  marmara: 0.2,
  karadeniz: 0.3,
  konya: 0.4,
  kapadokya: 0.15,
  dogu: 0,
  mardin: 0.25,
  diyarbakir: 0,
  akdeniz: 0.15,
  antep: 0.15,
};
function request(o: GenerateOptions): Request {
  const r = random(o.seed, 7);
  const style = o.style ?? PROVINCES.find(p => p.plate === o.province)?.style ?? r.pick(STYLE_IDS);
  const s = STYLES[style];
  const floors = o.floors ? clamp(o.floors, 1, 3) : 0;
  const province = o.province !== undefined ? o.province : provinceFor(style, r),
    plans = style === 'karadeniz' && MIDDLE_COAST.has(province) ? MIDDLE_PLANS : s.plans;
  // the usual plans come more often, but not so often that every second house is the same one
  const plan =
    o.plan ??
    r.weighted<PlanId>(Object.fromEntries(Object.entries(plans).map(([k, n]) => [k, Math.sqrt(n)])), 'iki_oda');
  const usual = CLOSED_PLANS.has(plan) ? Math.max(2, s.heights.floors) : s.heights.floors;
  // one storey of these is a box behind a high wall, or all roof
  const lowest = CLOSED_PLANS.has(plan) || STONE.has(style) || style === 'karadeniz' ? 2 : 1;
  const some = r.next(),
    spread = some < 0.18 ? -1 : some < 0.18 + TALL[style] ? 1 : 0;
  return {
    seed: o.seed,
    style,
    plan,
    province,
    size: o.size ?? r.pick(['s', 'm', 'm', 'l'] as const),
    floors:
      floors || (plan === 'tek_oda' ? 1 : clamp(usual + spread, lowest, TALL[style] || s.heights.floors === 3 ? 3 : 2)),
    plot: o.plot ?? r.weighted<PlotId>(plotsOf(style), 'duz'),
  };
}

const TRIES = 5;
/** the same, but unlike the houses that were on screen just before: the most different of a few */
export function generateOther(o: GenerateOptions, before: readonly Traits[]): House {
  if (!before.length) return generateHouse(o);
  let best: { shell: Built; style: StyleId } | null = null,
    most = -1;
  for (let i = 0; i < TRIES; i++) {
    const q = request({ ...o, seed: i ? (o.seed + i * 7919) % 1e9 : o.seed }),
      shell = build(q),
      now = traits(shell.house);
    // the last house counts most, those before it a little less
    const d = Math.min(...before.map((t, k) => difference(now, t) + (before.length - 1 - k)));
    if (d > most) {
      most = d;
      best = { shell, style: q.style };
    }
  }
  return dress(best!.shell, best!.style);
}
export const generateHouse: GenerateHouse = o => {
  const q = request(o);
  return dress(build(q), q.style);
};
function dress({ house, site, rnd }: Built, style: StyleId): House {
  house.env = {
    time: rnd.weighted<House['env']['time']>({ golden: 6, day: 2, dawn: 1, dusk: 1 }, 'golden'),
    season: rnd.weighted<House['env']['season']>({ summer: 5, autumn: 2.5, spring: 2, winter: 1 }, 'summer'),
  };
  house.props = furnish(site, STYLES[style], house.env.season, rnd);
  return house;
}

/** keeps what still fits, moves what can be moved, drops the rest */
function carry(house: House, site: Site, old: Prop[], dx: number, dz: number): Prop[] {
  const out: Prop[] = [];
  for (const p of old) {
    if (!isProp(p.k)) continue;
    if (p.f) {
      add(site, out, { ...p, x: p.x + dx, z: p.z + dz });
      continue;
    }
    const y = Math.min(p.y ?? 0, house.floors.length - 1);
    add(
      site,
      out,
      freeSpot(site, p.k, (p.x + dx) * PROP_UNIT, (p.z + dz) * PROP_UNIT, {
        y,
        r: p.r,
        reach: y ? 2.5 : 4,
        clear: true,
      }),
    );
  }
  return out;
}

export const replan: Replan = (h, change) => {
  const plan = change.plan ?? h.gen?.plan ?? plansFor(h.style)[0];
  const size = change.size ?? h.gen?.size ?? 'm';
  const floors = clamp(change.floors ?? h.floors.length, 1, 3);
  const land = h.gen?.plot ?? 'duz',
    own = { seed: h.seed, style: h.style, province: h.province, plot: land },
    made = build({ ...own, plan, size, floors }).house;
  // a hillside nobody has touched is made anew behind the new rooms; one shaped by hand stays
  const untouched =
    land === 'yamac' &&
    JSON.stringify(build({ ...own, plan: h.gen!.plan, size: h.gen!.size, floors: h.floors.length }).house.yard.sets) ===
      JSON.stringify(h.yard.sets);
  const { sets: hill, lane: _, ...ground } = made.yard;
  const out: House = {
    ...h,
    gen: { plan, size, ...(land === 'duz' ? {} : { plot: land }) },
    look: h.look,
    roof: h.roof,
    floors: made.floors.map((f, i) => {
      const was = h.floors[i] ?? h.floors[h.floors.length - 1];
      // a one storey house gaining an upper one keeps its walls upstairs
      const finish = i && h.floors.length === 1 ? h.floors[0].finish : h.floors[i] || i ? was.finish : f.finish;
      return { h: was.h, finish, ...(was.tint ? { tint: was.tint } : {}), rooms: f.rooms };
    }),
    yard: {
      ...ground,
      wall: h.yard.wall,
      ground: h.yard.ground,
      gate: { ...made.yard.gate, side: h.yard.gate.side, kind: h.yard.gate.kind },
      ...(h.yard.more ? { more: h.yard.more } : {}),
      ...(untouched && hill ? { sets: hill } : h.yard.sets ? { sets: h.yard.sets } : {}),
      ...(h.yard.lane ? { lane: h.yard.lane } : {}),
    },
  };
  const spec = resolveSpec(out);
  let derived = derive(out, spec);
  // the kept heights or roof do not suit the new rooms: take the fresh ones
  if (derived.layout.problems.length) {
    out.floors = out.floors.map((f, i) => ({ ...f, h: made.floors[i].h }));
    out.roof = made.roof;
    derived = derive(out, resolveSpec(out));
  }
  setGate(out, resolveSpec(out), derived.layout, random(h.seed, 11));
  const site = makeSite(out);
  const a = extent(h.floors[0].rooms),
    b = extent(out.floors[0].rooms);
  out.props = carry(out, site, h.props, ((b.x0 - a.x0) * UNIT) / PROP_UNIT, ((b.z0 - a.z0) * UNIT) / PROP_UNIT);
  return h.yard.more || h.yard.sets || h.props.some(p => p.f) ? settle(out) : out;
};

export const restyle: Restyle = (h, style, province) => {
  const known = plansFor(style);
  const plan = h.gen && known.includes(h.gen.plan) ? h.gen.plan : known[0];
  const size = h.gen?.size ?? 'm',
    floors = clamp(h.floors.length, 1, 3);
  const { house, site, rnd } = build({
    seed: h.seed,
    style,
    province: province !== undefined ? province : provinceFor(style, random(h.seed, 13)),
    plan,
    size,
    floors,
    plot: h.gen?.plot ?? 'duz',
  });
  house.name = h.name;
  house.env = { ...h.env };
  // rooms drawn by hand stay; only what the tradition brings changes
  if (h.gen?.edited || !h.gen) {
    const kept: House = {
      ...house,
      gen: h.gen,
      floors: h.floors.map((f, i) => ({
        h: f.h,
        finish: (house.floors[i] ?? house.floors[house.floors.length - 1]).finish,
        rooms: f.rooms.map(({ finish: _, ...q }) =>
          q.stair ? { ...q, stair: { ...q.stair, mat: stairMatOf(style) } } : q,
        ),
      })),
      yard: {
        ...h.yard,
        wall: house.yard.wall,
        ground: house.yard.ground,
        gate: { ...h.yard.gate, kind: house.yard.gate.kind },
      },
    };
    if (!kept.gen) delete kept.gen;
    // a house drawn from an empty plot keeps every thing its owner put there
    if (!h.gen) return settle({ ...kept, yard: { ...h.yard }, props: h.props });
    const around = makeSite(kept),
      mine = h.props.filter(p => p.f);
    for (const p of mine) addItem(around, p);
    kept.props = [...mine, ...furnish(around, STYLES[style], kept.env.season, rnd)];
    return settle(kept);
  }
  house.props = furnish(site, STYLES[style], house.env.season, rnd);
  return house;
};

// ------------------------------------------------------------------ one more, please
/** things that like each other's company */
const PARTNER: Record<string, string[]> = {
  crt_woodpile: ['crt_oven_dome', 'crt_woodpile', 'crt_tandir'],
  crt_jar_kup: ['crt_jar_kup', 'crt_well', 'crt_oven_dome'],
  crt_jar_testi: ['crt_well', 'crt_fountain_wall', 'crt_jar_kup'],
  crt_barrel: ['crt_well'],
  anm_hen: ['anm_hen', 'crt_coop_hen'],
  anm_rooster: ['anm_hen', 'crt_coop_hen'],
  anm_sheep: ['anm_sheep'],
  anm_goat_kid: ['anm_goat_kid'],
  anm_cow: ['anm_cow', 'crt_hay_store', 'crt_haystack'],
  anm_donkey: ['crt_haystack', 'crt_cart_oxen'],
  anm_cat: ['int_sofra', 'crt_bench', 'crt_taht'],
  int_cushion_floor: ['int_sofra', 'crt_arbour_vine_3x3'],
  int_sofra: ['crt_arbour_vine_3x3'],
  crt_cay_set: ['int_sofra', 'crt_bench'],
  crt_basket: ['crt_tandir', 'crt_oven_dome'],
  crt_veg_row: ['crt_veg_row'],
  crt_corn_row: ['crt_corn_row'],
  crt_pumpkins: ['crt_veg_row'],
  crt_beehive: ['crt_beehive'],
  crt_sack: ['crt_cart_oxen', 'crt_tandir'],
};
const ON_GALLERY = /^(int_|crt_pot_geranium|crt_tin_planter|anm_cat)/;
/** Things made to be looked at: they stand where the first picture of the house shows them. */
const SHOW = new Set(['crt_newyear_tree', 'crt_snowman', 'crt_swing']);

/** the way to the camera of the first picture: per metre over the ground so much west, south and up */
const TO_CAMERA = { x: -0.56, z: 0.83, y: 0.38 };

/** Of many free spots the one where most of it is seen past the house, the yard wall and the big things; then the one
 *  nearest to the front, beside a corner of the house rather than before its door. */
function showSpot(site: Site, props: readonly Prop[], part: string, r: Rnd): Prop | null {
  const t = site.storeys[0].grid,
    q = site.plot,
    x0 = t.x0 * UNIT,
    x1 = (t.x0 + t.nx) * UNIT,
    front = (t.z0 + t.nz) * UNIT;
  const block = (x: number, z: number, w: number, d: number, top: number) => ({ x, z, x1: x + w, z1: z + d, top });
  const blocks = [
    ...site.house.floors.flatMap((f, i) =>
      f.rooms
        .filter(o => !isOpen(o))
        .map(o => block(o.x * UNIT, o.z * UNIT, o.w * UNIT, o.d * UNIT, site.base[i] + f.h / 100)),
    ),
    ...props
      .filter(o => isProp(o.k) && !o.y && PARTS[o.k].size[1] > 1.2)
      .map(o => {
        const [w, high] = PARTS[o.k].size;
        return block(o.x * PROP_UNIT - w / 2, o.z * PROP_UNIT - w / 2, w, w, high);
      }),
  ];
  const wall = site.spec.yard.wall?.h ?? (site.spec.yard.fence ? 1.1 : 0),
    highest = Math.max(wall, ...blocks.map(o => o.top));
  const clear = (x: number, z: number, y: number) => {
    for (let far = 0.3; ; far += 0.35) {
      const u = x + TO_CAMERA.x * far,
        v = z + TO_CAMERA.z * far,
        up = y + TO_CAMERA.y * far;
      if (up > highest) return true;
      if (u < q.x0 || v > q.z1) return up > wall;
      if (blocks.some(o => up < o.top && u > o.x && u < o.x1 && v > o.z && v < o.z1)) return false;
    }
  };
  let best: Prop | null = null,
    least = Infinity;
  for (let i = 0; i < 100; i++) {
    const p = freeSpot(site, part, q.x0 + r.next() * (q.x1 - q.x0), q.z0 + r.next() * (q.z1 - q.z0), {
      reach: 0.5,
      clear: true,
    });
    if (!p) continue;
    const x = p.x * PROP_UNIT,
      z = p.z * PROP_UNIT;
    const hidden = [0.15, 0.4, 0.65, 0.9].filter(k => !clear(x, z, k * PARTS[part].size[1])).length;
    const cost = 4 * hidden + Math.abs(z - front - 2.5) + 0.5 * Math.min(Math.abs(x - x0), Math.abs(x - x1));
    if (cost < least) {
      best = p;
      least = cost;
    }
  }
  return best;
}

export const addProp: AddProp = (h, part) => {
  if (!isProp(part) || h.props.length >= LIMITS.easyProps) return null;
  const site = makeSite(h),
    info = PARTS[part],
    r = random(h.seed, h.props.length, part.length);
  for (const p of h.props) if (isProp(p.k)) addItem(site, p);
  const done = (p: Prop | null) => (p ? { ...h, props: [...h.props, p] } : null);
  const q = site.plot,
    top = h.floors.length - 1;

  if (info.place === 'roof') {
    // on the ridge line of one of the upper rooms
    for (const room of h.floors[top].rooms.filter(x => !isOpen(x)).sort(() => r.next() - 0.5)) {
      const p: Prop = {
        k: part,
        x: Math.round(((room.x + room.w / 2) * UNIT) / PROP_UNIT),
        z: Math.round(((room.z + room.d / 2) * UNIT) / PROP_UNIT),
        r: 0,
        ...(top ? { y: top } : {}),
      };
      if (!fits(site, p) && !h.props.some(o => o.k === part && o.x === p.x && o.z === p.z)) return done(p);
    }
    return null;
  }
  const runs = wallRuns(site);
  if (info.pivot === 'wall') {
    for (const w of [...runs].sort(() => r.next() - 0.5)) {
      const half = info.size[0] / 2;
      for (let u = w.a + half; u <= w.b - half; u += 0.5) {
        const p = freeSpot(site, part, w.axis === 'x' ? u : w.at, w.axis === 'x' ? w.at : u, {
          r: w.r,
          reach: 0,
          clear: true,
        });
        if (p) return done(p);
      }
    }
    return null;
  }
  for (const near of h.props)
    if (PARTNER[part]?.includes(near.k)) {
      const s = footprint(near);
      const p = freeSpot(site, part, s.x, s.z, { y: near.y, r: near.r, reach: 2.5, clear: true });
      if (p) return done(p);
    }
  if (isTree(info)) {
    const trial: Prop[] = [...h.props];
    if (tree(site, trial, part, r)) return done(trial[trial.length - 1]);
  }
  if (ON_GALLERY.test(part))
    for (let y = top; y >= 0; y--)
      for (const room of site.storeys[y].rooms.values())
        if (isOpen(room as Room)) {
          for (let i = 0; i < 6; i++) {
            const p = freeSpot(site, part, (room.x + r.next() * room.w) * UNIT, (room.z + r.next() * room.d) * UNIT, {
              y,
              r: FACE_R[2],
              reach: 0.5,
              clear: true,
            });
            if (p) return done(p);
          }
        }
  if (SHOW.has(part)) return done(showSpot(site, h.props, part, r));
  const view = tall(part) && !isTree(info);
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < 24; i++) {
      const p = freeSpot(site, part, q.x0 + r.next() * (q.x1 - q.x0), q.z0 + r.next() * (q.z1 - q.z0), {
        r: r.pick([0, 6, 18]),
        reach: 1,
        clear: true,
        where: view && !pass ? s => !inView(site, s.x * PROP_UNIT, s.z * PROP_UNIT, info.size[0] / 2) : undefined,
      });
      if (p) return done(p);
    }
  return null;
};
