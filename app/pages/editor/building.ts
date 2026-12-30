// Building by hand, the part without markup: which storey is worked on, which room is chosen, what is being carried in from the panel.
import { computed, effect, signal } from '@preact/signals';
import {
  addItem,
  byHandAt,
  FACE_R,
  innerRuns,
  makeSite,
  PARTS,
  type Site,
  underWindow,
  wallRuns,
} from '../../core/check.ts';
import type { CameraPose, PickProxy } from '../../core/contracts.ts';
import {
  addBay,
  addOpening,
  addRoom,
  autoRoom,
  extent,
  furnishRoom,
  isBlank,
  layoutOf,
  type Refusal,
  ROOM_SIZE,
  roomOf,
  snapRoom,
} from '../../core/edit.ts';
import { addGate, autoGate, gateAt, gateHalf } from '../../core/gates.ts';
import { addProp } from '../../core/generate.ts';
import { bayRect } from '../../core/geo/topology.ts';
import { landOf, setCm } from '../../core/ground.ts';
import type {
  BayKind,
  DoorId,
  Gate,
  GateKind,
  House,
  Prop,
  Rect,
  Room,
  RoomKind,
  Side,
  WindowId,
} from '../../core/model.ts';
import { clamp, isOpen, LIFT, LIMITS, PROP_UNIT, UNIT } from '../../core/model.ts';
import { addSet, autoSet, floorNear, SET_SIZE, setRefuses, setsOf } from '../../core/sets.ts';
import { GATE_PART } from '../../core/spec.ts';
import { barriers, floorsUnder, lookout } from '../../core/stroll.ts';
import { formatNumber, type Key, t } from '../../i18n/index.ts';
import { stage } from '../../stage/Stage.tsx';
import { house } from '../../state/house.ts';
import { toast } from '../../ui/toast.ts';
import { apply, buzz, say } from './act.ts';
import { panelOpen, selection, shape, stageAt, tab } from './ui.ts';

/** the storey that is worked on: those above it are hidden and the roof is off; null = the whole house */
export const level = signal<number | null>(null);
export const roofOff = signal(false);
export const walking = signal(false);
export const chosen = signal<{ storey: number; id: number } | null>(null);
/** the house while a slider or a wall is being dragged */
export const trial = signal<House | null>(null);
export const room = computed<Room | null>(
  () => (house.value && chosen.value && roomOf(house.value, chosen.value.storey, chosen.value.id)) || null,
);
export const baseOf = (h: House, storey: number) => h.floors.slice(0, storey).reduce((s, f) => s + f.h / 100, 0);
/** the set that is chosen, as its place in the list */
export const chosenSet = computed<number | null>(() => {
  const s = selection.value;
  return s?.kind === 'set' && s.index !== undefined && house.value && setsOf(house.value)[s.index] ? s.index : null;
});
export function chooseSet(index: number): void {
  chosen.value = null;
  selection.value = { kind: 'set', storey: 0, index };
}
export const metres = (units: number) => formatNumber(units * UNIT);

/** what is on screen while one storey is worked on; indexes of props stay valid */
const views = new WeakMap<House, Map<number, House>>();
export function shownHouse(h: House, at: number | null): House {
  if (at === null || at >= h.floors.length - 1) return h;
  const known = views.get(h) ?? new Map<number, House>();
  views.set(h, known);
  let v = known.get(at);
  if (!v)
    known.set(
      at,
      (v = {
        ...h,
        floors: h.floors.slice(0, at + 1),
        props: h.props.map(p => ((p.y ?? 0) > at || p.k === 'roof_stork_nest' ? { ...p, k: '' } : p)),
      }),
    );
  return v;
}
export const isBare = () => roofOff.value || level.value !== null;
export function setLevel(n: number | null): void {
  level.value = n;
  if (n !== null && chosen.peek()?.storey !== n) {
    chosen.value = null;
    selection.value = null;
  }
}
/** a room that is about to be furnished: the camera goes there as soon as there is one */
const into = signal<Omit<CameraPose, 'az'> | null>(null);
export function lookInto(h: House, at: { storey: number; id: number }): void {
  const r = roomOf(h, at.storey, at.id);
  if (!r) return;
  chosen.value = { storey: at.storey, id: at.id };
  setLevel(at.storey);
  into.value = {
    // steep: the wall in front hides a metre of the floor at most
    el: 68,
    radius: (Math.hypot(r.w, r.d) * UNIT) / 2 + 0.4,
    target: [(r.x + r.w / 2) * UNIT, baseOf(h, at.storey) + 0.6, (r.z + r.d / 2) * UNIT],
  };
}
/** back to the finished house, for pictures and for the other pages */
export function wholeHouse(): void {
  level.value = null;
  roofOff.value = false;
  trial.value = null;
  if (walking.peek()) walk(false);
}
export function walk(on: boolean): void {
  walking.value = on;
  // a phone needs its whole height for the view
  if (shape.peek() === 'phone') panelOpen.value = !on;
  if (on) selection.value = null;
  // in the chosen room, or on the street in front of the plot
  const h = house.peek(),
    at = chosen.peek();
  stage.viewer.peek()?.walk(
    on,
    (on && h && at && lookout(h, at.storey, at.id)) || undefined,
    () => {
      const now = house.peek();
      return now ? barriers(now) : [];
    },
    () => {
      const now = house.peek();
      return now && floorsUnder(now);
    },
  );
  if (!on) stage.viewer.peek()?.view('hero');
}

export const refusal = (no: Refusal) => t(`build.no.${no}` as Key);

// ------------------------------------------------------------------ marks in the picture
const quad = (a: number[], b: number[], c: number[], d: number[]) => [...a, ...b, ...c, ...a, ...c, ...d];
/** a glass box over a rectangle of the plan */
export function boxMark(r: Rect, y: number, h: number): PickProxy {
  const x0 = r.x * UNIT,
    z0 = r.z * UNIT,
    x1 = x0 + r.w * UNIT,
    z1 = z0 + r.d * UNIT,
    y0 = y + 0.04,
    y1 = y + h;
  const tris = new Float32Array([
    ...quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]),
    ...quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]),
    ...quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]),
    ...quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]),
    ...quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]),
  ]);
  return { kind: 'wall', storey: 0, tris, box: { min: [x0, y0, z0], max: [x1, y1, z1] } };
}
/** a pane standing a little in front of a wall */
export function paneMark(
  axis: 'x' | 'z',
  line: number,
  out: number,
  a: number,
  b: number,
  y0: number,
  y1: number,
): PickProxy {
  const at = (u: number, y: number) => (axis === 'x' ? [u, y, line * UNIT + out] : [line * UNIT + out, y, u]);
  const tris = new Float32Array(quad(at(a, y0), at(b, y0), at(b, y1), at(a, y1)));
  return {
    kind: 'wall',
    storey: 0,
    tris,
    box: { min: at(a, y0) as [number, number, number], max: at(b, y1) as [number, number, number] },
  };
}
const outSign = (side: Side) => (side === 1 || side === 2 ? 1 : -1);

// ------------------------------------------------------------------ carrying something in from the panel
export type Cargo =
  | { type: 'room'; id: RoomKind }
  | { type: 'w'; id: WindowId }
  | { type: 'd'; id: DoorId }
  | { type: 'bay'; id: BayKind }
  | { type: 'prop'; id: string }
  | { type: 'set'; id: 'set' }
  | { type: 'gate'; id: Exclude<GateKind, 'none'> };
export interface Carry {
  x: number;
  y: number;
  name: string;
  picture?: string;
  note: string;
  over: boolean;
  ok: boolean;
}
export const carry = signal<Carry | null>(null);
interface Plan {
  house: House | null;
  why: string;
  note?: string;
  show(ok: boolean): void;
  done?(h: House): void;
}

let cargo: Cargo | null = null,
  turned = 0,
  plan: Plan | null = null,
  last = '',
  site: { h: House; s: Site } | null = null;
const siteOf = (h: House) => {
  if (site?.h !== h) {
    const s = makeSite(h);
    for (const p of h.props) if (PARTS[p.k]) addItem(s, p);
    site = { h, s };
  }
  return site.s;
};
/** a storey of its own for a room that is put on the roof */
const withLevel = (h: House, storey: number): House =>
  storey < h.floors.length
    ? h
    : {
        ...h,
        floors: [
          ...h.floors,
          {
            h: 270,
            finish: h.floors[h.floors.length - 1].finish,
            ...(h.floors.at(-1)!.tint ? { tint: h.floors.at(-1)!.tint } : {}),
            rooms: [],
          },
        ],
      };

function planRoom(h: House, kind: RoomKind, cx: number, cy: number): Plan | null {
  const v = stage.viewer.peek()!,
    hit = v.hit(cx, cy),
    on = level.peek();
  let storey = on ?? 0,
    p: { x: number; z: number } | null;
  // a storey can stand on raised ground that is level with its floor
  const floor =
    on === null && hit?.pick.kind === 'set' ? floorNear(h, landOf(h).at(hit.at[0], hit.at[2]) * 100) : undefined;
  if (hit && floor) {
    storey = floor;
    p = { x: hit.at[0], z: hit.at[2] };
  } else if (on === null && hit && (hit.pick.kind === 'roof' || hit.pick.kind === 'chimney')) {
    storey = hit.pick.storey + 1;
    p = { x: hit.at[0], z: hit.at[2] };
  } else if (on === null && hit?.pick.room && hit.pick.storey > 0) {
    storey = hit.pick.storey;
    p = { x: hit.at[0], z: hit.at[2] };
  } else {
    // seen from outside, the top of the house is where its next storey goes
    const n = h.floors.length,
      top = on === null && n < LIMITS.floors ? v.ground(cx, cy, baseOf(h, n)) : null;
    if (
      top &&
      h.floors[n - 1].rooms.some(
        r => top.x > r.x * UNIT && top.x < (r.x + r.w) * UNIT && top.z > r.z * UNIT && top.z < (r.z + r.d) * UNIT,
      )
    ) {
      storey = n;
      p = top;
    } else p = v.ground(cx, cy, baseOf(h, storey));
  }
  if (!p || storey >= LIMITS.floors) return null;
  const at = withLevel(h, storey),
    [w, d] = turned % 2 ? [...ROOM_SIZE[kind]].reverse() : ROOM_SIZE[kind];
  const { rect, no } = snapRoom(at, storey, kind, p.x / UNIT, p.z / UNIT, w, d);
  return {
    house: no ? null : addRoom(at, storey, kind, rect),
    why: no ? refusal(no) : '',
    note: `${metres(w)} × ${metres(d)} m`,
    show: ok => v.highlight(boxMark(rect, baseOf(at, storey), at.floors[storey].h / 100), [], ok),
    done: next => {
      chosen.value = { storey, id: next.floors[storey].rooms.at(-1)!.id };
    },
  };
}
/** a set takes the lines of rooms, other sets and the plot when they are near */
function snapSet(h: House, r: Rect): Rect {
  const Y = h.yard,
    near = [Y, ...h.floors.flatMap(f => f.rooms), ...setsOf(h)],
    pull = (a: number, size: number, lo: number, end: number, lines: number[]) => {
      let best = a,
        off = 3;
      for (const l of lines)
        for (const to of [l, l - size]) {
          const d = Math.abs(to - a);
          if (d < off && to >= lo && to + size <= end) {
            best = to;
            off = d;
          }
        }
      return best;
    };
  return {
    ...r,
    x: pull(
      r.x,
      r.w,
      Y.x,
      Y.x + Y.w,
      near.flatMap(q => [q.x, q.x + q.w]),
    ),
    z: pull(
      r.z,
      r.d,
      Y.z,
      Y.z + Y.d,
      near.flatMap(q => [q.z, q.z + q.d]),
    ),
  };
}
function planSet(h: House, cx: number, cy: number): Plan | null {
  const v = stage.viewer.peek()!,
    hit = v.hit(cx, cy),
    on = hit?.pick.kind === 'set' ? landOf(h).at(hit.at[0], hit.at[2]) * 100 : 0,
    p = on ? { x: hit!.at[0], z: hit!.at[2] } : v.ground(cx, cy, 0);
  if (!p) return null;
  const [w, d] = turned % 2 ? [SET_SIZE[1], SET_SIZE[0]] : SET_SIZE,
    Y = h.yard,
    near = p.x / UNIT > Y.x - 4 && p.x / UNIT < Y.x + Y.w + 4 && p.z / UNIT > Y.z - 4 && p.z / UNIT < Y.z + Y.d + 4,
    // held near the edge of the plot it stays on it
    put = (v: number, size: number, lo: number, all: number) =>
      near && size <= all
        ? clamp(Math.round(v / UNIT - size / 2), lo, lo + all - size)
        : Math.round(v / UNIT - size / 2),
    rect = snapSet(h, { x: put(p.x, w, Y.x, Y.w), z: put(p.z, d, Y.z, Y.d), w, d }),
    // on top of another set it is the next step up
    next = addSet(h, rect, on ? Math.round(on) + 120 : undefined),
    made = next && setCm(next, setsOf(next).at(-1)!);
  const no = setRefuses(h, rect);
  return {
    house: next,
    why: t(no ? `build.no.${no}` : 'build.no.sets'),
    note: made ? `${metres(w)} × ${metres(d)} m, ${formatNumber(made / 100)} m` : undefined,
    show: ok => v.highlight(boxMark(rect, on / 100, ((made ?? on + 120) - on) / 100), [], ok),
    done: n => chooseSet(setsOf(n).length - 1),
  };
}
/** wall under the pointer that belongs to a room */
function wallAt(cx: number, cy: number): { storey: number; room: number; side: Side; u: number } | null {
  const hit = stage.viewer.peek()!.hit(cx, cy),
    p = hit?.pick;
  if (!p?.room || p.side === undefined || p.kind === 'post' || p.kind === 'rail') return null;
  return { storey: p.storey, room: p.room, side: p.side, u: p.side % 2 ? hit!.at[2] : hit!.at[0] };
}
function planOnWall(h: House, c: Extract<Cargo, { type: 'w' | 'd' | 'bay' }>, cx: number, cy: number): Plan | null {
  const w = wallAt(cx, cy),
    v = stage.viewer.peek()!;
  if (!w) return null;
  const r = roomOf(h, w.storey, w.room)!,
    y = baseOf(h, w.storey),
    H = h.floors[w.storey].h / 100,
    axis = w.side % 2 ? 'z' : 'x',
    out = 0.18 * outSign(w.side);
  const line = w.side === 0 ? r.z : w.side === 2 ? r.z + r.d : w.side === 3 ? r.x : r.x + r.w;
  if (c.type === 'bay') {
    const next = addBay(h, w.storey, w.room, w.side, c.id, w.u, 4, 2),
      b = next && roomOf(next, w.storey, w.room)!.bays!.at(-1)!;
    return {
      house: next,
      why: t(w.storey ? 'build.no.bay' : 'option.unavailable.cumba'),
      note: b ? `${metres(b.w)} m` : undefined,
      show: ok =>
        v.highlight(b ? boxMark(bayRect(r, b), y, H) : paneMark(axis, line, out, w.u - 1, w.u + 1, y, y + H), [], ok),
      done: next => {
        selection.value = {
          kind: 'cumba',
          storey: w.storey,
          room: w.room,
          side: w.side,
          index: roomOf(next, w.storey, w.room)!.bays!.length - 1,
        };
      },
    };
  }
  const next = addOpening(h, w.storey, w.room, w.side, c.type, c.id, w.u);
  const o =
    next &&
    layoutOf(next)
      .openings.filter(
        q => q.custom && q.k === c.type && q.t === c.id && q.storey === w.storey && q.line === line && q.axis === axis,
      )
      .sort((a, b) => Math.abs(a.c - w.u) - Math.abs(b.c - w.u))[0];
  return {
    house: next,
    why: t('build.no.wall'),
    show: ok =>
      v.highlight(
        o
          ? paneMark(axis, line, out, o.c - o.w / 2, o.c + o.w / 2, y + o.sill, y + o.top)
          : paneMark(axis, line, out, w.u - 0.5, w.u + 0.5, y + (c.type === 'd' ? 0 : 0.8), y + 2),
        [],
        ok,
      ),
  };
}
/** a gate mark: the strip of the edge it takes */
export function gateMark(h: House, g: Gate): PickProxy {
  const Y = h.yard,
    half = gateHalf(g.kind),
    X = g.side % 2 === 0,
    tall = PARTS[GATE_PART[g.kind as Exclude<GateKind, 'none'>]].size[1],
    low = landOf(h).cell(
      X ? Y.x + g.pos : g.side === 1 ? Y.x + Y.w - 1 : Y.x,
      X ? (g.side ? Y.z + Y.d - 1 : Y.z) : Y.z + g.pos,
    );
  return boxMark(
    X
      ? { x: Y.x + g.pos - half, z: g.side ? Y.z + Y.d - 1 : Y.z, w: 2 * half, d: 1 }
      : { x: g.side === 1 ? Y.x + Y.w - 1 : Y.x, z: Y.z + g.pos - half, w: 1, d: 2 * half },
    low / 100,
    tall,
  );
}
/** on the edge of the plot it is a gate in the yard wall, further in it stands free */
function planGate(h: House, kind: Exclude<GateKind, 'none'>, cx: number, cy: number): Plan | null {
  const v = stage.viewer.peek()!,
    hit = v.hit(cx, cy),
    onWall = hit && (hit.pick.kind === 'yardWall' || hit.pick.kind === 'gate');
  const p = onWall ? { x: hit.at[0], z: hit.at[2] } : v.ground(cx, cy, 0);
  if (!p) return null;
  const { gate, d } = gateAt(h, kind, p.x, p.z),
    q = h.yard,
    inside = p.x > q.x * UNIT && p.x < (q.x + q.w) * UNIT && p.z > q.z * UNIT && p.z < (q.z + q.d) * UNIT;
  if (inside && d > 1.5) return planProp(h, GATE_PART[kind], cx, cy);
  if (d > 4) return { house: null, why: t('build.dropGround'), show: () => {} };
  const next = gate && addGate(h, gate);
  return {
    house: next,
    why: t(gate ? 'option.off.yardFull' : 'build.no.gate'),
    note: t('build.gateHere'),
    show: ok => {
      if (gate) v.highlight(gateMark(h, gate), [], ok);
      else v.highlight(null);
    },
    done: n => {
      selection.value = {
        kind: 'gate',
        storey: 0,
        side: gate!.side,
        index: h.yard.gate.kind === 'none' ? 0 : n.yard.more!.length,
      };
    },
  };
}
function planProp(h: House, k: string, cx: number, cy: number): Plan | null {
  const info = PARTS[k],
    v = stage.viewer.peek()!,
    hit = v.hit(cx, cy);
  if (!info) return null;
  if (h.props.length >= LIMITS.easyProps) return { house: null, why: t('option.off.yardFull'), show: () => {} };
  const s = siteOf(h),
    on = level.peek() ?? 0;
  let p: Prop | null = null,
    y = baseOf(h, on) + 0.03;
  if (info.place === 'roof') {
    if (hit?.pick.kind !== 'roof') return null;
    p = {
      k,
      x: Math.round(hit.at[0] / PROP_UNIT),
      z: Math.round(hit.at[2] / PROP_UNIT),
      r: turned % 24,
      ...(h.floors.length > 1 ? { y: h.floors.length - 1 } : {}),
    };
    y = hit.at[1];
  } else {
    // open rooms upstairs can be furnished too: their railing or posts tell which storey is meant
    let storey =
      level.peek() === null && hit && hit.pick.storey > 0 && (hit.pick.kind === 'rail' || hit.pick.kind === 'post')
        ? hit.pick.storey
        : on;
    const over = (i: number) => {
      const q =
        !i && hit?.pick.kind === 'set' && !isBare() ? { x: hit.at[0], z: hit.at[2] } : v.ground(cx, cy, baseOf(h, i));
      return q &&
        (!i ||
          h.floors[i].rooms.some(
            r => q.x > r.x * UNIT && q.x < (r.x + r.w) * UNIT && q.z > r.z * UNIT && q.z < (r.z + r.d) * UNIT,
          ))
        ? q
        : null;
    };
    // beside the upper floor it falls to the one below
    while (storey && !over(storey)) storey--;
    const g = over(storey);
    if (!g) return null;
    y = baseOf(h, storey) + (storey ? 0 : landOf(h).at(g.x, g.z)) + 0.03;
    if (info.pivot === 'wall') {
      const inside = isBare(),
        x = !inside && hit && hit.pick.kind !== 'ground' ? hit.at[0] : g.x,
        z = !inside && hit && hit.pick.kind !== 'ground' ? hit.at[2] : g.z,
        half = info.size[0] / 2;
      let best = 1.2;
      for (const w of inside
        ? [...innerRuns(s, storey, underWindow(k)), ...wallRuns(s, storey)]
        : wallRuns(s, storey)) {
        if (w.b - w.a < 2 * half) continue;
        const u = clamp(w.axis === 'x' ? x : z, w.a + half, w.b - half),
          d = Math.hypot((w.axis === 'x' ? x : z) - u, (w.axis === 'x' ? z : x) - w.at);
        if (d >= best) continue;
        best = d;
        p = {
          k,
          x: Math.round((w.axis === 'x' ? u : w.at) / PROP_UNIT),
          z: Math.round((w.axis === 'x' ? w.at : u) / PROP_UNIT),
          r: (w.r + turned) % 24,
          ...(storey ? { y: storey } : {}),
        };
      }
    }
    // away from walls, and for everything that needs none: right under the pointer
    p ??= {
      k,
      x: Math.round(g.x / PROP_UNIT),
      z: Math.round(g.z / PROP_UNIT),
      r: (FACE_R[2] + turned) % 24,
      ...(storey ? { y: storey } : {}),
    };
  }
  const at = p,
    put = byHandAt(s, at);
  return {
    house: put && { ...h, props: [...h.props, put] },
    why: t('build.no.offPlot'),
    show: ok =>
      v.ghost(
        { part: k, x: at.x * PROP_UNIT, y: y + (LIFT[k] ?? 0), z: at.z * PROP_UNIT, rotY: (at.r * Math.PI) / 12 },
        ok,
      ),
    done: next => {
      selection.value = { kind: 'prop', storey: at.y ?? 0, index: next.props.length - 1 };
    },
  };
}

function clear(): void {
  const v = stage.viewer.peek();
  v?.ghost(null);
  v?.highlight(null);
}
function look(cx: number, cy: number): void {
  const h = house.peek(),
    c = cargo,
    now = carry.peek();
  if (!h || !c || !now) return;
  const over = !!document.elementFromPoint(cx, cy)?.closest('.ed-stage') && !!stage.viewer.peek();
  plan = !over
    ? null
    : c.type === 'room'
      ? planRoom(h, c.id, cx, cy)
      : c.type === 'prop'
        ? planProp(h, c.id, cx, cy)
        : c.type === 'set'
          ? planSet(h, cx, cy)
          : c.type === 'gate'
            ? planGate(h, c.id, cx, cy)
            : planOnWall(h, c, cx, cy);
  const ok = !!plan?.house;
  if (plan) plan.show(ok);
  else clear();
  const mark = `${ok}${plan?.note}`;
  if (ok && mark !== last) buzz();
  last = mark;
  carry.value = {
    ...now,
    x: cx,
    y: cy,
    over,
    ok,
    note: !over
      ? ''
      : ok
        ? (plan!.note ?? '')
        : plan?.why ||
          t(
            c.type === 'room' || c.type === 'prop' || c.type === 'set' || c.type === 'gate'
              ? 'build.dropGround'
              : 'build.dropWall',
          ),
  };
}

const stageOf = (c: Cargo) =>
  c.type === 'prop' || c.type === 'gate' ? 7 : c.type === 'bay' ? 6 : c.type === 'set' ? 0 : 1;
/** follows a pressed card; a short press stays a tap and is left to the button's own click */
export function pressCard(e: PointerEvent, c: Cargo, name: string, picture?: string): void {
  if (e.button || carry.peek()) return;
  const card = e.currentTarget as HTMLElement,
    x0 = e.clientX,
    y0 = e.clientY,
    touch = e.pointerType !== 'mouse',
    stop = new AbortController(),
    on = { signal: stop.signal };
  let going = false,
    frame = 0;
  const end = () => {
    stop.abort();
    cancelAnimationFrame(frame);
    if (going) {
      carry.value = null;
      cargo = null;
      clear();
    }
  };
  addEventListener(
    'pointermove',
    m => {
      if (m.pointerId !== e.pointerId) return;
      if (!going) {
        const dx = Math.abs(m.clientX - x0),
          dy = Math.abs(m.clientY - y0);
        // along the list a finger scrolls, across it a finger carries
        if (touch && (shape.peek() === 'phone' ? dx : dy) > 10) return end();
        if ((touch ? (shape.peek() === 'phone' ? dy : dx) : Math.hypot(dx, dy)) < 8) return;
        going = true;
        cargo = c;
        turned = 0;
        plan = null;
        last = '';
        card.setPointerCapture?.(e.pointerId);
        selection.value = null;
        // whatever the picture was playing, the whole house is needed now
        stageAt.value = null;
        stage.viewer.peek()?.showStage(null);
        // furniture goes into rooms: look into them
        if (c.type === 'prop' && c.id.startsWith('int_') && !isBare()) setLevel(chosen.peek()?.storey ?? 0);
        // the click that follows a drag is not a tap
        const eat = (k: Event) => {
          k.preventDefault();
          k.stopImmediatePropagation();
        };
        card.addEventListener('click', eat, true);
        stop.signal.addEventListener('abort', () => setTimeout(() => card.removeEventListener('click', eat, true)));
        carry.value = { x: m.clientX, y: m.clientY, name, picture, note: '', over: false, ok: false };
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => look(m.clientX, m.clientY));
    },
    on,
  );
  addEventListener(
    'pointerup',
    u => {
      if (u.pointerId !== e.pointerId) return;
      if (!going) return end();
      look(u.clientX, u.clientY);
      const p = plan,
        over = carry.peek()?.over,
        why = carry.peek()?.note;
      end();
      if (p?.house) {
        apply(p.house, { stage: stageOf(c) });
        p.done?.(p.house);
        say(t('build.placed', { name }));
        buzz();
      } else if (over) toast(why || t('prop.blocked'));
    },
    on,
  );
  addEventListener(
    'pointercancel',
    p => {
      if (p.pointerId === e.pointerId) end();
    },
    on,
  );
  addEventListener(
    'keydown',
    k => {
      if (!going) return;
      if (k.key === 'Escape') {
        k.preventDefault();
        k.stopImmediatePropagation();
        end();
      }
      if (k.key.toLowerCase() === 'r') {
        k.preventDefault();
        k.stopImmediatePropagation();
        turned = (turned + (k.shiftKey ? 23 : 1)) % 24;
        const n = carry.peek()!;
        look(n.x, n.y);
      }
    },
    { ...on, capture: true },
  );
}

/** a tap instead of a drag: the thing goes where it makes sense, or onto the chosen wall */
export function tapCard(c: Cargo, name: string): void {
  const h = house.peek();
  if (!h) return;
  buzz();
  const s = selection.peek(),
    done = (next: House | null, why: string, after?: (n: House) => void) => {
      if (!next) return toast(why);
      apply(next, { stage: stageOf(c) });
      after?.(next);
      say(t('build.placed', { name }));
    };
  if (c.type === 'gate') {
    const g = autoGate(h, c.id);
    return done(g && addGate(h, g), t('build.no.gate'), n => {
      selection.value = {
        kind: 'gate',
        storey: 0,
        side: g!.side,
        index: h.yard.gate.kind === 'none' ? 0 : n.yard.more!.length,
      };
    });
  }
  if (c.type === 'prop' && c.id.startsWith('int_')) {
    const storey = level.peek() ?? chosen.peek()?.storey ?? 0,
      mine = chosen.peek(),
      rooms = h.floors[storey]?.rooms ?? [];
    const id =
      (mine?.storey === storey ? mine.id : undefined) ??
      [...rooms].sort((a, b) => Number(isOpen(a)) - Number(isOpen(b)) || b.w * b.d - a.w * a.d)[0]?.id;
    if (id !== undefined && !isBare()) setLevel(storey);
    return done(id === undefined ? null : furnishRoom(h, c.id, storey, id), t('build.firstRoom'), n => {
      selection.value = { kind: 'prop', storey, index: n.props.length - 1 };
    });
  }
  if (c.type === 'prop')
    return done(addProp(h, c.id), t('prop.blocked'), n => {
      selection.value = { kind: 'prop', storey: n.props.at(-1)!.y ?? 0, index: n.props.length - 1 };
    });
  if (c.type === 'set') return done(autoSet(h), t('build.no.sets'), n => chooseSet(setsOf(n).length - 1));
  if (c.type === 'room') {
    const storey = level.peek() ?? chosen.peek()?.storey ?? 0;
    return done(autoRoom(h, storey, c.id), t('build.no.room'), n => {
      chosen.value = { storey, id: n.floors[storey].rooms.at(-1)!.id };
    });
  }
  if (!s?.room || s.side === undefined || (s.kind !== 'wall' && s.kind !== 'window' && s.kind !== 'door'))
    return toast(t(shape.peek() === 'phone' ? 'build.dragUp' : 'build.dragWall'));
  const r = roomOf(h, s.storey, s.room)!,
    mid = (s.side % 2 ? r.z + r.d / 2 : r.x + r.w / 2) * UNIT;
  if (c.type === 'bay')
    return done(
      addBay(h, s.storey, s.room, s.side, c.id, mid),
      t(s.storey ? 'build.no.bay' : 'option.unavailable.cumba'),
    );
  done(addOpening(h, s.storey, s.room, s.side, c.type, c.id, mid), t('build.no.wall'));
}

/** the room under the pointer in the picture without a roof, for taps on its floor */
export function roomAt(h: House, cx: number, cy: number): { storey: number; id: number } | null {
  const v = stage.viewer.peek();
  if (!v) return null;
  for (let storey = level.peek() ?? h.floors.length - 1; storey >= 0; storey--) {
    const p = v.ground(cx, cy, baseOf(h, storey));
    const r =
      p &&
      h.floors[storey].rooms.find(
        q => p.x >= q.x * UNIT && p.x < (q.x + q.w) * UNIT && p.z >= q.z * UNIT && p.z < (q.z + q.d) * UNIT,
      );
    if (r) return { storey, id: r.id };
  }
  return null;
}
export function openBuild(): void {
  tab.value = 'kur';
  panelOpen.value = true;
}
/** the other tabs are about the finished house */
export function leaveBuild(): void {
  chosen.value = null;
  level.value = null;
}
// a new view (another picture quality) starts outside, on its feet
effect(() => {
  if (!stage.viewer.value?.walking) walking.value = false;
});
let wasBare = false;
effect(() => {
  const v = stage.viewer.value,
    bare = isBare();
  v?.setRoofless(bare);
  // looking into rooms needs a view from higher up
  const h = house.peek(),
    e = h && extent(h);
  if (v && h && e && bare && !wasBare && !walking.peek()) {
    const y = baseOf(h, level.peek() ?? h.floors.length - 1) + 1;
    v.view({
      az: v.pose.az,
      el: Math.max(v.pose.el, 56),
      radius: Math.max(e.w, e.d) * UNIT * 0.62 + 1.2,
      target: [(e.x + e.w / 2) * UNIT, y, (e.z + e.d / 2) * UNIT],
    });
  } else if (v && !bare && wasBare && !walking.peek()) v.view('hero');
  wasBare = bare;
});
effect(() => {
  const v = stage.viewer.value,
    to = into.value;
  if (!v || !to) return;
  into.value = null;
  v.view({ az: v.pose.az, ...to });
});
/** an opening of the model on screen, found again in the layout of the whole house; -1 = not there */
export function openingIndex(h: House, index: number | undefined): number {
  const o = stage.model.peek()?.layout.openings[index ?? -1];
  if (!o) return -1;
  const all = layoutOf(h).openings;
  let best = -1,
    far = 0.3;
  all.forEach((q, i) => {
    const d = Math.abs(q.c - o.c);
    if (q.k === o.k && q.storey === o.storey && q.axis === o.axis && q.line === o.line && d < far) {
      far = d;
      best = i;
    }
  });
  return best;
}
export { isBlank };
