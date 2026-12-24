// The lie of the land: sets (terraces) raise the plot in big steps. One answer for everybody who asks how high the ground is.
// A set is earth: it carries an upper storey, buries the walls of the lower one, and a room of the ground storey is dug into it.

import type { Gap } from './geo/overhang.ts';
import { DIRS } from './geo/overhang.ts';
import type { Box, Stair } from './geo/stairs.ts';
import { flightSteps, STAIR } from './geo/stairs.ts';
import { buildGrid, type Grid, type StoreyTopology } from './geo/topology.ts';
import type { House, SetSteps, Side, Terrace } from './model.ts';
import { clamp, isOpen, LIMITS, UNIT } from './model.ts';

/** two levels this near are one floor: nobody needs a step, m */
export const FLUSH = 0.2;
/** a flight up to this height runs straight out, a higher one along the wall, m */
const STEEP = 1.25;
const STEP = { riser: 0.2, tread: 0.3, width: 1.2, landing: 1 };

/** floor level of a storey, cm; n = number of storeys is the floor of the next one */
export const floorCm = (h: House, n: number): number => h.floors.slice(0, n).reduce((s, f) => s + f.h, 0);
/** the height of a set, cm: its own, or that of the floor it follows */
export const setCm = (h: House, t: Terrace): number =>
  t.on && t.on <= h.floors.length ? floorCm(h, t.on) : Math.round(t.h);

/** steps in front of a set */
export interface Flight {
  set: number;
  /** which of the set's steps */
  index: number;
  /** m above the yard, foot and head */
  y0: number;
  y1: number;
  stair: Stair;
  /** the cells people step on before and after it, plan units */
  foot: [number, number];
  head: [number, number];
}
export interface Land {
  /** nothing is raised: the plot is as level as it always was */
  flat: boolean;
  /** cm above the yard for a cell of the plan; rooms of the ground storey are dug in, 0 */
  cell(x: number, z: number): number;
  /** the same as if no house stood there; next to the plot the hillside goes on, on the street it does not */
  raw(x: number, z: number): number;
  /** which set makes the ground of this cell, -1 = none */
  owner(x: number, z: number): number;
  /** m above the yard at a point given in metres */
  at(x: number, z: number): number;
  flights: Flight[];
}
const FLAT: Land = { flat: true, cell: () => 0, raw: () => 0, owner: () => -1, at: () => 0, flights: [] };

const known = new WeakMap<House, Land>();
export function landOf(h: House): Land {
  if (!h.yard.sets?.length) return FLAT;
  let l = known.get(h);
  if (!l) known.set(h, (l = survey(h)));
  return l;
}

function survey(h: House): Land {
  const Y = h.yard,
    sets = Y.sets!,
    W = Y.w,
    D = Y.d,
    raw = new Int32Array(W * D),
    now = new Int32Array(W * D),
    own = new Int32Array(W * D).fill(-1);
  sets.forEach((t, i) => {
    const cm = setCm(h, t);
    for (let z = Math.max(t.z, Y.z); z < Math.min(t.z + t.d, Y.z + D); z++)
      for (let x = Math.max(t.x, Y.x); x < Math.min(t.x + t.w, Y.x + W); x++) {
        const k = (z - Y.z) * W + x - Y.x;
        if (cm > raw[k]) {
          raw[k] = cm;
          own[k] = i;
        }
      }
  });
  now.set(raw);
  // the lowest floor over a cell is as high as the earth can go there
  const grids = h.floors.map(f => buildGrid(f.rooms).grid);
  for (let i = grids.length - 1; i >= 0; i--) {
    const g = grids[i],
      top = floorCm(h, i);
    for (let z = Math.max(g.z0, Y.z); z < Math.min(g.z0 + g.nz, Y.z + D); z++)
      for (let x = Math.max(g.x0, Y.x); x < Math.min(g.x0 + g.nx, Y.x + W); x++)
        if (g.get(x, z)) {
          const k = (z - Y.z) * W + x - Y.x;
          now[k] = Math.min(now[k], top);
        }
  }
  const near = (x: number, z: number) =>
    z >= Y.z + D || (Y.lane === 1 && x >= Y.x + W) || (Y.lane === 3 && x < Y.x)
      ? -1
      : (Math.max(z, Y.z) - Y.z) * W + Math.min(Math.max(x, Y.x), Y.x + W - 1) - Y.x;
  const inside = (x: number, z: number) => x >= Y.x && z >= Y.z && x < Y.x + W && z < Y.z + D;
  const land: Land = {
    flat: false,
    cell(x, z) {
      const k = near(x, z);
      return k < 0 ? 0 : inside(x, z) ? now[k] : raw[k];
    },
    raw(x, z) {
      const k = near(x, z);
      return k < 0 ? 0 : raw[k];
    },
    owner(x, z) {
      const k = near(x, z);
      return k < 0 ? -1 : own[k];
    },
    at: (x, z) => land.cell(Math.floor(x / UNIT), Math.floor(z / UNIT)) / 100,
    flights: [],
  };
  // later flights keep clear of earlier ones
  const taken: Box[] = [];
  sets.forEach((t, set) =>
    t.steps?.forEach((s, index) => {
      const f = flight(h, land, grids, set, s, taken);
      if (!f) return;
      land.flights.push({ ...f, index });
      taken.push(f.stair.boxes);
    }),
  );
  return land;
}

const hits = (a: Box, b: Box) => a.x0 < b.x1 - 0.01 && a.x1 > b.x0 + 0.01 && a.z0 < b.z1 - 0.01 && a.z1 > b.z0 + 0.01;

/** the steps in front of one side of a set, or null where they do not fit */
function flight(
  h: House,
  land: Land,
  grids: Grid[],
  set: number,
  s: SetSteps,
  taken: readonly Box[],
): Omit<Flight, 'index'> | null {
  const t = h.yard.sets![set],
    Y = h.yard,
    X = s.side === 0 || s.side === 2,
    sign = DIRS[s.side][0] + DIRS[s.side][1],
    line = s.side === 0 ? t.z : s.side === 2 ? t.z + t.d : s.side === 3 ? t.x : t.x + t.w,
    mid = (X ? t.x : t.z) + s.pos;
  /** the cell u along the edge and n steps away from it; n = -1 is on the set */
  const cell = (u: number, n: number): [number, number] => {
    const v = sign > 0 ? line + n : line - 1 - n;
    return X ? [u, v] : [v, u];
  };
  const on = Math.floor(mid),
    top = land.cell(...cell(on, -1)),
    low = land.cell(...cell(on, 0));
  if (land.owner(...cell(on, -1)) !== set || top - low < 15) return null;
  const closed = (x: number, z: number) => {
    const y = land.cell(x, z);
    return h.floors.some((f, i) => {
      const id = grids[i].get(x, z);
      return id !== 0 && Math.abs(floorCm(h, i) - y) < 250 && !(i === 0 && isOpen(f.rooms.find(r => r.id === id)!));
    });
  };
  const height = (top - low) / 100,
    st = flightSteps(height, STEP.riser, STEP.tread),
    run = (st.n - 1) * STEP.tread;
  const build = (mode: 'along' | 'out', dir: 1 | -1): Omit<Flight, 'index'> | null => {
    const span = mode === 'along' ? STEP.landing : STEP.width,
      lo = mid * UNIT - span / 2,
      hi = lo + span,
      from = mode === 'out' || dir > 0 ? lo : lo - run,
      to = mode === 'out' || dir < 0 ? hi : hi + run,
      p0 = line * UNIT + sign * STAIR.faceOut,
      p1 = p0 + sign * (mode === 'along' ? STEP.width : st.n * STEP.tread),
      box: Box = X
        ? { x0: from, x1: to, z0: Math.min(p0, p1), z1: Math.max(p0, p1) }
        : { x0: Math.min(p0, p1), x1: Math.max(p0, p1), z0: from, z1: to };
    if (box.x0 < Y.x * UNIT || box.z0 < Y.z * UNIT || box.x1 > (Y.x + Y.w) * UNIT || box.z1 > (Y.z + Y.d) * UNIT)
      return null;
    if (taken.some(q => hits(q, box))) return null;
    // all of it stands on one level, and nobody lives there
    for (let z = Math.floor(box.z0 / UNIT + 1e-6); z < Math.ceil(box.z1 / UNIT - 1e-6); z++)
      for (let x = Math.floor(box.x0 / UNIT + 1e-6); x < Math.ceil(box.x1 / UNIT - 1e-6); x++)
        if (land.cell(x, z) !== low || closed(x, z)) return null;
    for (let u = Math.floor(lo / UNIT + 1e-6); u < Math.ceil(hi / UNIT - 1e-6); u++) {
      const c = cell(u, -1);
      if (land.cell(...c) !== top || closed(...c)) return null;
    }
    // room to set a foot on the ground before the first step
    const far = STAIR.faceOut + (mode === 'along' ? STEP.width / 2 : st.n * STEP.tread + 0.3),
      u = mode === 'along' ? (dir > 0 ? to + 0.3 : from - 0.3) : (lo + hi) / 2,
      foot = cell(Math.floor(u / UNIT), Math.floor(far / UNIT));
    if (land.cell(...foot) !== low || closed(...foot)) return null;
    if (foot[0] < Y.x || foot[1] < Y.z || foot[0] >= Y.x + Y.w || foot[1] >= Y.z + Y.d) return null;
    return {
      set,
      y0: low / 100,
      y1: top / 100,
      foot,
      head: cell(on, -1),
      stair: {
        room: 0,
        storey: 0,
        side: s.side,
        mode,
        dir,
        height,
        steps: st.n,
        riser: st.riser,
        tread: STEP.tread,
        from,
        to,
        landing: [lo, hi],
        boxes: box,
        gap: { side: s.side, line, from: lo, to: hi },
        problems: [],
      },
    };
  };
  const out = () => build('out', 1),
    along = () => build('along', 1) ?? build('along', -1);
  return height <= STEEP ? (out() ?? along()) : (along() ?? out());
}

/** a place for steps on this set: in front if possible, as near to the middle as it goes; null = nowhere */
export function stepsFor(h: House, set: number): SetSteps | null {
  const t = h.yard.sets?.[set];
  if (!t) return null;
  for (const side of [2, 1, 3, 0] as Side[]) {
    const len = side % 2 ? t.d : t.w,
      spots = Array.from({ length: Math.max(0, len - 1) }, (_, i) => i + 1).sort(
        (a, b) => Math.abs(a - len / 2) - Math.abs(b - len / 2),
      );
    for (const pos of spots) {
      const s = { side, pos },
        next: House = {
          ...h,
          yard: {
            ...h.yard,
            sets: h.yard.sets!.map((q, i) => (i === set ? { ...q, steps: [...(q.steps ?? []), s] } : q)),
          },
        };
      const n = t.steps?.length ?? 0;
      if (landOf(next).flights.some(f => f.set === set && f.index === n)) return s;
    }
  }
  return null;
}

/** does earth lie right under the floor of a storey here? */
export const bears = (land: Land, x: number, z: number, base: number) =>
  !land.flat && land.raw(x, z) / 100 >= base - 0.05;
/** is the ground of this cell level with a floor? */
export const flush = (land: Land, x: number, z: number, base: number) =>
  Math.abs(land.cell(x, z) / 100 - base) <= FLUSH;

/** outside edges of open rooms upstairs that lie level with the ground: no railing there, one just walks out */
export function openGround(land: Land, t: StoreyTopology, base: number): Gap[] {
  if (land.flat || !base) return [];
  const out: Gap[] = [];
  for (const s of t.segments) {
    const id = s.neg || s.pos;
    if ((s.neg && s.pos) || !t.isOpen(id)) continue;
    const X = s.axis === 'x',
      side: Side = X ? (s.neg ? 2 : 0) : s.neg ? 1 : 3,
      v = s.neg ? s.line : s.line - 1;
    for (let u = s.from; u < s.to; u++) {
      if (!flush(land, X ? u : v, X ? v : u, base)) continue;
      const last = out.at(-1);
      if (last && last.side === side && last.line === s.line && last.to === u * UNIT) last.to = (u + 1) * UNIT;
      else out.push({ side, line: s.line, from: u * UNIT, to: (u + 1) * UNIT });
    }
  }
  return out;
}

/** plan units: a smaller piece is no set */
export const SET_MIN = 2;
/** After the plot or the storeys have changed: sets stay inside the plot, and remember the height of the floor they follow. */
export function fixSets(h: House): House {
  if (!h.yard.sets) return h;
  const Y = h.yard,
    sets = Y.sets!.flatMap((t): Terrace[] => {
      const x = Math.max(t.x, Y.x),
        z = Math.max(t.z, Y.z),
        w = Math.min(t.x + t.w, Y.x + Y.w) - x,
        d = Math.min(t.z + t.d, Y.z + Y.d) - z;
      return w < SET_MIN || d < SET_MIN ? [] : [{ ...t, x, z, w, d, h: clamp(setCm(h, t), ...LIMITS.setH) }];
    });
  return JSON.stringify(sets) === JSON.stringify(Y.sets) ? h : { ...h, yard: { ...Y, sets } };
}
