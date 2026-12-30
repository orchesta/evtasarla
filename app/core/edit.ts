// Building by hand: an empty plot, rooms, storeys, sizes, doors, windows and bays exactly where the user wants them.
// Pure functions: House in, new House out (null = it does not go there). Doors, stairs, posts and the roof still follow on their own.

import { addItem, byHandAt, fits, innerRuns, isProp, makeSite, PARTS, settle, underWindow } from './check.ts';
import type { Layout, Opening } from './contracts.ts';
import { gatesFollow } from './gates.ts';
import { replan } from './generate.ts';
import { resizeRoom } from './geo/openings.ts';
import { buildGrid } from './geo/topology.ts';
import { bears, fixSets, floorCm, landOf } from './ground.ts';
import { planLayout } from './layout.ts';
import type {
  Bay,
  BayKind,
  DoorId,
  FaceItem,
  FinishId,
  House,
  Prop,
  Rect,
  Room,
  RoomKind,
  Side,
  WindowId,
} from './model.ts';
import { BAY_KINDS, clamp, LIMITS, PROP_UNIT, UNIT } from './model.ts';
import { resolveSpec, STYLES, styleOf } from './spec.ts';

/** plan units: the size a room arrives with, [along the street, deep] */
export const ROOM_SIZE: Record<RoomKind, [number, number]> = {
  oda: [8, 8],
  basoda: [10, 9],
  sofa: [8, 10],
  hayat: [12, 5],
  eyvan: [6, 7],
  mutfak: [8, 7],
  kiler: [6, 6],
  ahir: [10, 8],
  samanlik: [8, 7],
  tandir: [7, 7],
  hela: [4, 4],
  merdiven: [5, 8],
  taslik: [8, 10],
  teras: [10, 6],
};
export const ROOM_MIN = 3,
  ROOM_MAX = LIMITS.roomSize;
/** a closed room may reach this far past what carries it, plan units */
const OVERHANG = 3;
const OPEN: ReadonlySet<RoomKind> = new Set<RoomKind>(['hayat', 'eyvan', 'teras']);

const edit = (h: House, change: (c: House) => void): House => {
  const c = structuredClone(h);
  change(c);
  return c;
};
/** rooms were changed by hand: from now on nothing may lay them out again without being asked */
const byHand = (h: House, change: (c: House) => void): House =>
  settle(
    edit(h, c => {
      change(c);
      if (c.gen) c.gen.edited = true;
    }),
  );
export const roomOf = (h: House, storey: number, id: number): Room | undefined =>
  h.floors[storey]?.rooms.find(r => r.id === id);
const nextId = (rooms: readonly Room[]) => Math.max(0, ...rooms.map(r => r.id)) + 1;
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.z < b.z + b.d && a.z + a.d > b.z;
const alongX = (side: Side) => side === 0 || side === 2;
export const isBlank = (h: House) => h.floors.every(f => !f.rooms.length);

/** the same tradition, name and light on an empty plot */
export function blankHouse(from: House): House {
  const s = STYLES[styleOf(from)];
  const h: House = {
    ...structuredClone(from),
    props: [],
    floors: [{ h: 280, finish: s.finish[0], rooms: [] }],
    // nothing around it yet: walls and gates are put up by hand too
    yard: {
      x: 0,
      z: 0,
      w: 36,
      d: 32,
      wall: 'none',
      ground: from.yard.ground,
      gate: { side: 2, pos: 16, kind: 'none' },
    },
    env: { time: 'day', season: from.env.season === 'winter' ? 'summer' : from.env.season },
  };
  delete h.gen;
  return h;
}

// ------------------------------------------------------------------ whether and where a room goes
export type Refusal = 'overlap' | 'offPlot' | 'inAir' | 'tooSmall' | 'tooBig' | 'full';
/** null = this rectangle can be a room on this storey */
export function refuses(
  h: House,
  storey: number,
  kind: RoomKind,
  r: Rect,
  ignore: readonly number[] = [],
): Refusal | null {
  const f = h.floors[storey];
  if (r.w < ROOM_MIN || r.d < ROOM_MIN) return 'tooSmall';
  if (r.w > ROOM_MAX || r.d > ROOM_MAX) return 'tooBig';
  if (!f || (!ignore.length && f.rooms.length >= LIMITS.roomsPerFloor)) return 'full';
  const Y = h.yard,
    out = storey ? OVERHANG : 0;
  if (r.x < Y.x - out || r.z < Y.z - out || r.x + r.w > Y.x + Y.w + out || r.z + r.d > Y.z + Y.d + out)
    return 'offPlot';
  if (f.rooms.some(q => !ignore.includes(q.id) && overlap(q, r))) return 'overlap';
  if (storey && !OPEN.has(kind)) {
    const low = h.floors[storey - 1].rooms,
      land = landOf(h),
      base = floorCm(h, storey) / 100;
    // earth carries as well as walls do
    const earth = (x0: number, z0: number, x1: number, z1: number) => {
      if (land.flat) return false;
      for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) if (bears(land, x, z, base)) return true;
      return false;
    };
    if (!low.some(q => overlap(q, r)) && !earth(r.x, r.z, r.x + r.w, r.z + r.d)) return 'inAir';
    for (let z = r.z; z < r.z + r.d; z++)
      for (let x = r.x; x < r.x + r.w; x++) {
        if (
          !low.some(
            q => x >= q.x - OVERHANG && x < q.x + q.w + OVERHANG && z >= q.z - OVERHANG && z < q.z + q.d + OVERHANG,
          ) &&
          !earth(x - OVERHANG, z - OVERHANG, x + OVERHANG + 1, z + OVERHANG + 1)
        )
          return 'inAir';
      }
  }
  return null;
}

/** length of wall two rectangles share */
function shared(a: Rect, b: Rect): number {
  const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
    z = Math.min(a.z + a.d, b.z + b.d) - Math.max(a.z, b.z);
  if ((a.x + a.w === b.x || b.x + b.w === a.x) && z > 0) return z;
  if ((a.z + a.d === b.z || b.z + b.d === a.z) && x > 0) return x;
  return 0;
}
export interface Placing {
  rect: Rect;
  no: Refusal | null;
}
/** the spot near (x, z), its middle in plan units, where a room of this size joins the house best */
export function snapRoom(
  h: House,
  storey: number,
  kind: RoomKind,
  x: number,
  z: number,
  w: number,
  d: number,
  ignore: readonly number[] = [],
): Placing {
  const x0 = Math.round(x - w / 2),
    z0 = Math.round(z - d / 2);
  const mates = (h.floors[storey]?.rooms ?? []).filter(r => !ignore.includes(r.id)),
    low = storey ? h.floors[storey - 1].rooms : [];
  let best: Rect | null = null,
    top = -Infinity;
  for (let dz = -3; dz <= 3; dz++)
    for (let dx = -3; dx <= 3; dx++) {
      const r = { x: x0 + dx, z: z0 + dz, w, d };
      if (refuses(h, storey, kind, r, ignore.length ? ignore : undefined)) continue;
      let s = -(dx * dx + dz * dz);
      if (mates.some(m => shared(m, r) >= 2)) s += 12;
      for (const m of [...mates, ...low]) {
        if (m.x === r.x || m.x + m.w === r.x + r.w) {
          s += 3;
          break;
        }
      }
      for (const m of [...mates, ...low]) {
        if (m.z === r.z || m.z + m.d === r.z + r.d) {
          s += 3;
          break;
        }
      }
      if (s > top) {
        top = s;
        best = r;
      }
    }
  if (best) return { rect: best, no: null };
  const rect = { x: x0, z: z0, w, d };
  return { rect, no: refuses(h, storey, kind, rect, ignore.length ? ignore : undefined) ?? 'overlap' };
}

const bare = (k: RoomKind): Partial<Room> => (OPEN.has(k) ? { open: [2, 1, 3, 0] } : {});
/** open rooms are open only where nothing stands beside them */
export function addRoom(h: House, storey: number, kind: RoomKind, rect: Rect): House | null {
  if (refuses(h, storey, kind, rect)) return null;
  return byHand(h, c => {
    const rooms = c.floors[storey].rooms;
    rooms.push({ id: nextId(rooms), k: kind, x: rect.x, z: rect.z, w: rect.w, d: rect.d, ...bare(kind) });
  });
}
/** a tap on a room card: beside the house where it fits, as near to the street as possible */
export function autoRoom(h: House, storey: number, kind: RoomKind): House | null {
  const [w, d] = ROOM_SIZE[kind],
    rooms = h.floors[storey]?.rooms ?? [],
    low = storey ? h.floors[storey - 1].rooms : [],
    Y = h.yard;
  if (!rooms.length && !low.length)
    return addRoom(h, storey, kind, {
      x: Math.round(Y.x + (Y.w - w) / 2),
      z: Math.round(Y.z + (Y.d - d) * 0.35),
      w,
      d,
    });
  let best: Rect | null = null,
    top = -Infinity;
  const all = rooms.length ? rooms : low,
    mx = all.reduce((s, r) => s + r.x + r.w / 2, 0) / all.length,
    mz = all.reduce((s, r) => s + r.z + r.d / 2, 0) / all.length;
  for (const [rw, rd] of w === d
    ? [[w, d]]
    : [
        [w, d],
        [d, w],
      ])
    for (let z = Y.z - 3; z <= Y.z + Y.d; z++)
      for (let x = Y.x - 3; x <= Y.x + Y.w; x++) {
        const r = { x, z, w: rw, d: rd };
        let touch = 0;
        for (const m of rooms) touch = Math.max(touch, shared(m, r));
        if (rooms.length && touch < 3) continue;
        if (refuses(h, storey, kind, r)) continue;
        const line =
          all.some(m => m.z === z || m.z + m.d === z + rd) || all.some(m => m.x === x || m.x + m.w === x + rw);
        // a gallery lies in front of the house, everything else keeps it compact
        const s =
          touch +
          (line ? 4 : 0) -
          0.6 * Math.hypot(x + rw / 2 - mx, z + rd / 2 - mz) +
          (kind === 'hayat' && all.some(m => m.z + m.d === z) ? 20 : 0);
        if (s > top) {
          top = s;
          best = r;
        }
      }
  return best && addRoom(h, storey, kind, best);
}
export function moveRoom(h: House, storey: number, id: number, x: number, z: number): House | null {
  const r = roomOf(h, storey, id);
  if (!r || refuses(h, storey, r.k, { ...r, x, z }, [id])) return null;
  return x === r.x && z === r.z
    ? h
    : byHand(h, c => {
        Object.assign(roomOf(c, storey, id)!, { x, z });
      });
}
export const removeRoom = (h: House, storey: number, id: number): House =>
  byHand(h, c => {
    c.floors[storey].rooms = c.floors[storey].rooms.filter(r => r.id !== id);
    while (c.floors.length > 1 && !c.floors[c.floors.length - 1].rooms.length) c.floors.pop();
    c.props = c.props.filter(p => (p.y ?? 0) < c.floors.length);
  });
export function copyRoom(h: House, storey: number, id: number): House | null {
  const r = roomOf(h, storey, id);
  if (!r) return null;
  for (const [dx, dz] of [
    [r.w, 0],
    [-r.w, 0],
    [0, r.d],
    [0, -r.d],
  ]) {
    const to = { x: r.x + dx, z: r.z + dz, w: r.w, d: r.d };
    if (refuses(h, storey, r.k, to)) continue;
    return byHand(h, c => {
      const rooms = c.floors[storey].rooms,
        { stair: _, to: __, g: ___, ...q } = structuredClone(r);
      rooms.push({ ...q, ...to, id: nextId(rooms) });
    });
  }
  return null;
}
export const setRoomKind = (h: House, storey: number, id: number, k: RoomKind): House =>
  byHand(h, c => {
    const r = roomOf(c, storey, id);
    if (!r || r.k === k) return;
    const was = OPEN.has(r.k),
      now = OPEN.has(k);
    r.k = k;
    if (was !== now) {
      delete r.open;
      Object.assign(r, bare(k));
    }
    if (now) {
      delete r.faces;
      delete r.bays;
    }
  });
export const setRoomFinish = (h: House, storey: number, id: number, finish: FinishId | null): House =>
  edit(h, c => {
    const r = roomOf(c, storey, id);
    if (!r) return;
    if (finish) r.finish = finish;
    else delete r.finish;
    for (const f of r.faces ?? []) if (f) delete f.finish;
  });

/** pushes or pulls one side of a room; whole neighbours along that wall come with it */
export function pullSide(
  h: House,
  storey: number,
  id: number,
  side: Side,
  by: number,
): { house: House; no: null } | { house: null; no: Refusal } {
  const me = roomOf(h, storey, id);
  if (!me) return { house: null, no: 'full' };
  if (!by) return { house: h, no: null };
  const x = !alongX(side),
    low = side === 0 || side === 3,
    line = x ? (low ? me.x : me.x + me.w) : low ? me.z : me.z + me.d;
  const from = x ? me.z : me.x,
    to = from + (x ? me.d : me.w),
    s = low ? -by : by;
  const next = structuredClone(h),
    rooms = next.floors[storey].rooms,
    touched: Room[] = [];
  const shift = (r: Room, near: boolean) => {
    // near = the moving line is this room's lower edge
    const to = { x: r.x, z: r.z, w: r.w, d: r.d };
    if (x) {
      if (near) {
        to.x += s;
        to.w -= s;
      } else to.w += s;
    } else if (near) {
      to.z += s;
      to.d -= s;
    } else to.d += s;
    Object.assign(r, resizeRoom(r, to));
    touched.push(r);
  };
  for (const r of rooms) {
    if (r.id === id) {
      shift(r, low);
      continue;
    }
    const a = x ? r.z : r.x,
      b = a + (x ? r.d : r.w),
      edge = low ? (x ? r.x + r.w : r.z + r.d) : x ? r.x : r.z;
    if (edge !== line || a >= to || b <= from) continue;
    // outwards every neighbour in the way gives room; inwards only those that end with this wall follow
    if (by > 0 || (a >= from && b <= to)) shift(r, !low);
  }
  for (const r of touched) {
    const no = refuses(next, storey, r.k, r, [r.id]);
    if (no) return { house: null, no };
  }
  if (next.gen) next.gen.edited = true;
  return { house: settle(next), no: null };
}
// ------------------------------------------------------------------ the whole house
export interface Extent {
  x: number;
  z: number;
  w: number;
  d: number;
}
/** all storeys together, plan units; null on an empty plot */
export function extent(h: House): Extent | null {
  const rooms = h.floors.flatMap(f => f.rooms);
  if (!rooms.length) return null;
  const x = Math.min(...rooms.map(r => r.x)),
    z = Math.min(...rooms.map(r => r.z));
  return { x, z, w: Math.max(...rooms.map(r => r.x + r.w)) - x, d: Math.max(...rooms.map(r => r.z + r.d)) - z };
}
export const HOUSE_SIZE = [4, 56] as const;
/** the house becomes `size` plan units long along an axis: every wall keeps its share, the plot and what stands beside the house make room */
export function stretch(h: House, axis: 'x' | 'z', size: number): House | null {
  const e = extent(h);
  if (!e) return null;
  const X = axis === 'x',
    lo = X ? e.x : e.z,
    old = X ? e.w : e.d,
    now = clamp(Math.round(size), ...HOUSE_SIZE),
    by = now - old;
  if (!by) return h;
  const at = (u: number) => lo + Math.round(((u - lo) * now) / old),
    W = X ? 'w' : 'd';
  const yard = h.yard[W] + by;
  const c = structuredClone(h);
  for (const f of c.floors)
    for (const r of f.rooms) {
      const a = r[axis],
        b = a + r[W],
        from = at(a),
        to = at(b);
      if (to - from < Math.min(ROOM_MIN, r[W]) || to - from > ROOM_MAX) return null;
      r[axis] = from;
      r[W] = to - from;
      const k = (to - from) / (b - a),
        mine = (side: Side) => alongX(side) === X;
      for (const y of r.bays ?? [])
        if (mine(y.side)) {
          y.w = clamp(Math.round(y.w * Math.sqrt(k)), 2, to - from);
          y.pos = clamp(Math.round(y.pos * k), 0, to - from - y.w);
        }
      r.faces?.forEach((g, side) => {
        if (g?.items && mine(side as Side)) for (const i of g.items) i.p = Math.round(i.p * k);
      });
      if (r.stair?.pos !== undefined && mine(r.stair.side)) r.stair.pos = Math.round(r.stair.pos * k);
    }
  c.yard[W] = clamp(yard, Math.max(LIMITS.yardSize[0], lo + now - c.yard[axis]), LIMITS.yardSize[1]);
  if (lo + now > c.yard[axis] + c.yard[W]) return null;
  gatesFollow(
    c.yard,
    side => alongX(side) === X,
    pos => (pos + c.yard[axis] > lo + old / 2 ? pos + by : pos),
  );
  const f = UNIT / PROP_UNIT,
    moved = (u: number) => (u <= lo ? u : u >= lo + old ? u + by : lo + ((u - lo) * now) / old);
  for (const p of c.props) p[axis] = Math.round(moved(p[axis] / f) * f);
  for (const t of c.yard.sets ?? []) {
    const a = Math.round(moved(t[axis]));
    t[W] = Math.max(1, Math.round(moved(t[axis] + t[W])) - a);
    t[axis] = a;
  }
  if (c.gen) c.gen.edited = true;
  return settle(c);
}
export function setStoreyHeight(h: House, storey: number, cm: number): House {
  const v = clamp(Math.round(cm / 10) * 10, ...(LIMITS.storeyH as [number, number]));
  return h.floors[storey]?.h === v
    ? h
    : fixSets(
        edit(h, c => {
          c.floors[storey].h = v;
        }),
      );
}
export function setYard(h: House, axis: 'x' | 'z', size: number): House | null {
  const W = axis === 'x' ? 'w' : 'd',
    e = extent(h),
    Y = h.yard;
  const least = Math.max(LIMITS.yardSize[0], e ? (axis === 'x' ? e.x + e.w - Y.x : e.z + e.d - Y.z) : 0),
    v = clamp(Math.round(size), least, LIMITS.yardSize[1]);
  if (v === Y[W]) return h;
  return settle(
    edit(h, c => {
      c.yard[W] = v;
      // a set that reached the edge of the plot still does
      for (const t of c.yard.sets ?? []) if (t[axis] + t[W] === Y[axis] + Y[W]) t[W] += v - Y[W];
      gatesFollow(
        c.yard,
        side => alongX(side) === (axis === 'x'),
        pos => (pos * v) / Y[W],
      );
    }),
  );
}

const HEARTH = new Set(['int_ocak_hood', 'int_ocak_plain']);
/** pieces that stand on the floor but belong at the side of a room */
const EDGE = new Set([
  'int_grain_bin',
  'int_chest',
  'int_stove',
  'int_loom',
  'int_spinning_wheel',
  'crt_jar_kup',
  'crt_jar_testi',
  'crt_sack',
  'crt_barrel',
  'crt_basket',
  'crt_churn_yayik',
  'crt_haystack',
]);
/** furniture for one room: along its walls, or as near to its middle as there is space */
export function furnishRoom(h: House, part: string, storey: number, id: number): House | null {
  const r = roomOf(h, storey, id);
  if (!r || !isProp(part) || h.props.length >= LIMITS.easyProps) return null;
  const site = makeSite(h),
    info = PARTS[part],
    y = storey ? { y: storey } : {},
    unit = (m: number) => Math.round(m / PROP_UNIT);
  for (const p of h.props) if (isProp(p.k)) addItem(site, p);
  // nobody sits in the fire: the floor in front of a hearth stays free
  for (const p of h.props)
    if (HEARTH.has(p.k) && (p.y ?? 0) === storey) {
      const a = (p.r * Math.PI) / 12,
        x = p.x * PROP_UNIT + 0.75 * Math.sin(a),
        z = p.z * PROP_UNIT + 0.75 * Math.cos(a);
      site.keep[storey].push({ code: 'prop_overlap', box: { x0: x - 0.6, z0: z - 0.6, x1: x + 0.6, z1: z + 0.6 } });
    }
  let spots: Prop[] = [];
  const cx = (r.x + r.w / 2) * UNIT,
    cz = (r.z + r.d / 2) * UNIT;
  const far = (p: Prop) => Math.hypot(p.x * PROP_UNIT - cx, p.z * PROP_UNIT - cz);
  if (info.pivot === 'wall') {
    const half = info.size[0] / 2;
    for (const w of innerRuns(site, storey, underWindow(part), id))
      for (let u = w.a + half; u <= w.b - half + 1e-6; u += PROP_UNIT)
        spots.push({ k: part, x: unit(w.axis === 'x' ? u : w.at), z: unit(w.axis === 'x' ? w.at : u), r: w.r, ...y });
    if (part === 'int_curtain') {
      const panes = site.layout.openings.filter(o => o.storey === storey && o.k === 'w'),
        off = (p: Prop) =>
          Math.min(
            9,
            ...panes.map(o =>
              Math.hypot(
                p.x * PROP_UNIT - (o.axis === 'x' ? o.c : o.line * UNIT),
                p.z * PROP_UNIT - (o.axis === 'x' ? o.line * UNIT : o.c),
              ),
            ),
          );
      spots.sort((a, b) => off(a) - off(b));
    }
  } else {
    for (let z = r.z; z <= r.z + r.d; z++)
      for (let x = r.x; x <= r.x + r.w; x++)
        for (const turn of info.size[0] === info.size[2] ? [0] : [0, 6])
          spots.push({ k: part, x: x * 2, z: z * 2, r: turn, ...y });
    spots.sort((a, b) => far(a) - far(b));
    if (part === 'int_chair_wood') {
      // at the table, looking at it
      spots = [
        ...h.props
          .filter(p => p.k === 'int_table_wood' && (p.y ?? 0) === storey)
          .flatMap(p =>
            [0, 12, 6, 18].map((q): Prop => {
              const turn = (p.r + q) % 24,
                a = (turn * Math.PI) / 12,
                d = q % 12 ? 1 : 0.75;
              return {
                k: part,
                x: unit(p.x * PROP_UNIT - d * Math.sin(a)),
                z: unit(p.z * PROP_UNIT - d * Math.cos(a)),
                r: turn,
                ...y,
              };
            }),
          ),
        ...spots,
      ];
    } else if (part === 'int_bed_brass' || EDGE.has(part)) {
      // with its back to a wall: a bed in the middle of it, stores in the corners
      const back = info.size[2] / 2 + 0.1,
        half = info.size[0] / 2,
        edge: Prop[] = [];
      for (const w of innerRuns(site, storey, underWindow(part), id)) {
        const a = (w.r * Math.PI) / 12,
          dx = back * Math.sin(a),
          dz = back * Math.cos(a),
          to = (v: number, d: number) =>
            d > 0.01 ? Math.ceil(v / PROP_UNIT) : d < -0.01 ? Math.floor(v / PROP_UNIT) : unit(v);
        for (let u = w.a + half + 0.05; u <= w.b - half; u += PROP_UNIT)
          edge.push({
            k: part,
            x: to((w.axis === 'x' ? u : w.at) + dx, dx),
            z: to((w.axis === 'x' ? w.at : u) + dz, dz),
            r: w.r,
            ...y,
          });
      }
      edge.sort((a, b) => (EDGE.has(part) ? far(b) - far(a) : far(a) - far(b)));
      spots = [...edge, ...spots];
    }
  }
  const at =
    spots.find(p => !fits(site, p)) ??
    byHandAt(
      site,
      spots[0] ?? { k: part, x: unit((r.x + r.w / 2) * UNIT), z: unit((r.z + r.d / 2) * UNIT), r: 0, ...y },
    );
  return at && { ...h, props: [...h.props, at] };
}

/** what stands in a room of each kind, the most telling pieces first; what finds no place is left out */
const FITTINGS: Partial<Record<RoomKind, string[]>> = {
  basoda: [
    'int_kilim',
    'int_ocak_hood',
    'int_yukluk',
    'int_sedir_1m',
    'int_sedir_1m',
    'int_sedir_1m',
    'int_sedir_1m',
    'int_tray_table',
    'int_pouf',
    'int_cushion_floor',
    'int_clock_wall',
    'int_lamp_wall',
    'int_rahle',
  ],
  oda: [
    'int_bed_brass',
    'int_kilim_blue',
    'int_yukluk',
    'int_dresser',
    'int_stove',
    'int_cradle',
    'int_chest',
    'int_mirror_wall',
    'int_lamp_wall',
  ],
  sofa: [
    'int_kilim_blue',
    'int_divan_2m',
    'int_sedir_blue_1m',
    'int_sedir_blue_1m',
    'int_cupboard_carved',
    'int_radio',
    'int_tray_table',
    'int_mangal',
    'int_clock_wall',
    'int_pouf',
  ],
  mutfak: [
    'int_ocak_plain',
    'int_counter_kitchen',
    'int_shelf_copper',
    'int_table_wood',
    'int_chair_wood',
    'int_chair_wood',
    'int_grain_bin',
    'crt_jar_kup',
    'crt_basket',
  ],
  kiler: [
    'int_grain_bin',
    'crt_jar_kup',
    'crt_jar_kup',
    'crt_sack',
    'crt_sack',
    'crt_barrel',
    'int_sergen_1m',
    'crt_basket',
  ],
  taslik: ['crt_jar_kup', 'crt_jar_testi', 'crt_sack', 'int_chest', 'crt_churn_yayik', 'crt_basket'],
  tandir: ['crt_tandir', 'crt_sack', 'crt_basket', 'int_sergen_1m', 'crt_jar_testi'],
  ahir: ['anm_cow', 'anm_sheep', 'anm_donkey', 'crt_barrel'],
  samanlik: ['crt_haystack', 'crt_sack', 'crt_sack', 'crt_basket'],
  hayat: [
    'int_loom',
    'int_spinning_wheel',
    'int_sofra',
    'int_cushion_floor',
    'int_cushion_floor',
    'crt_pot_geranium',
    'crt_pot_geranium',
    'crt_basket',
  ],
  eyvan: ['int_kilim', 'int_sofra', 'int_cushion_floor', 'int_cushion_floor', 'crt_pot_geranium'],
};
export const canFurnish = (k: RoomKind) => !!FITTINGS[k];
const LIVED_IN: RoomKind[] = ['basoda', 'oda', 'sofa', 'mutfak'];
/** Where the family sits, first of all a room in which the given pieces stand free; null on an empty plot. */
export function livingRoom(h: House, parts: readonly string[] = []): { storey: number; id: number } | null {
  const rank = (k: RoomKind) => (LIVED_IN.indexOf(k) + LIVED_IN.length + 1) % (LIVED_IN.length + 1);
  const rooms = h.floors
    .flatMap((f, storey) => f.rooms.map(r => ({ storey, id: r.id, rank: rank(r.k) })))
    .sort((a, b) => a.rank - b.rank)
    .map(({ storey, id }) => ({ storey, id }));
  const holds = ({ storey, id }: { storey: number; id: number }) => {
    let c: House | null = h;
    for (const part of parts) {
      c = c && furnishRoom(c, part, storey, id);
      if (!c || c.props.at(-1)!.f) return false;
    }
    return true;
  };
  return rooms.find(holds) ?? rooms[0] ?? null;
}
/** fills a room in one go; null = nothing found a place */
export function fitOut(h: House, storey: number, id: number): House | null {
  let c: House | null = null;
  for (const part of FITTINGS[roomOf(h, storey, id)?.k ?? 'hela'] ?? []) {
    const n = furnishRoom(c ?? h, part, storey, id);
    if (n && !n.props.at(-1)!.f) c = n;
  }
  return c;
}

/** what a room of the storey below becomes one storey up */
const ABOVE: Partial<Record<RoomKind, RoomKind>> = {
  taslik: 'sofa',
  mutfak: 'oda',
  kiler: 'oda',
  ahir: 'oda',
  samanlik: 'oda',
  tandir: 'oda',
  hela: 'oda',
};
export function addStorey(h: House): House | null {
  const n = h.floors.length,
    top = h.floors[n - 1];
  if (n >= LIMITS.floors || !top.rooms.length) return null;
  if (h.gen && !h.gen.edited && n < 3) return replan(h, { floors: n + 1 });
  const s = STYLES[styleOf(h)];
  return byHand(h, c => {
    c.floors.push({
      h: n > 1 ? top.h : 270,
      finish: n > 1 ? top.finish : s.finish[1],
      ...(top.tint ? { tint: top.tint } : {}),
      rooms: top.rooms
        .filter(r => r.k !== 'teras')
        .map(r => ({
          id: r.id,
          k: ABOVE[r.k] ?? r.k,
          x: r.x,
          z: r.z,
          w: r.w,
          d: r.d,
          ...(OPEN.has(r.k) ? { open: r.open ?? ([2, 1, 3, 0] as Side[]) } : {}),
        })),
    });
  });
}
export function dropStorey(h: House): House | null {
  const n = h.floors.length;
  if (n < 2) return null;
  if (h.gen && !h.gen.edited) return replan(h, { floors: n - 1 });
  return byHand(h, c => {
    c.floors.pop();
    c.props = c.props.filter(p => (p.y ?? 0) < n - 1);
  });
}

// ------------------------------------------------------------------ doors, windows and bays on a wall
const WINDOW_OF: Record<string, WindowId> = {
  opn_window_sash_2x4: 'giyotin',
  opn_window_casement: 'kanatli',
  opn_window_round_head: 'kemerli',
  opn_window_village_small: 'kucuk',
};
const DOOR_OF: Record<string, DoorId> = {
  opn_door_plank_single: 'tek',
  opn_door_double_panel: 'cift',
  opn_door_stone_arch: 'kemerli',
  opn_door_plank_double: 'tahta',
};
const layouts = new WeakMap<House, Layout>();
export function layoutOf(h: House): Layout {
  let l = layouts.get(h);
  if (!l) layouts.set(h, (l = planLayout(h, resolveSpec(h))));
  return l;
}
const lineOf = (r: Rect, side: Side) => (side === 0 ? r.z : side === 2 ? r.z + r.d : side === 3 ? r.x : r.x + r.w);
/** the opening belongs to this side of this room (not to a bay in front of it) */
const isOn = (o: Opening, storey: number, r: Room, side: Side) =>
  o.storey === storey &&
  o.line === lineOf(r, side) &&
  (o.axis === 'x') === alongX(side) &&
  ((o.room === r.id && o.face === side) || (o.other === r.id && o.face === (side + 2) % 4));
const startOf = (r: Rect, side: Side) => (alongX(side) ? r.x : r.z) * UNIT;
const itemOf = (h: House, o: Opening, r: Room, side: Side): FaceItem => ({
  k: o.k,
  t: o.t ?? (o.k === 'w' ? (WINDOW_OF[o.part] ?? h.look.window) : (DOOR_OF[o.part] ?? h.look.door ?? 'tek')),
  p: Math.round((o.c - startOf(r, side)) / PROP_UNIT),
});
/** in the steps of FaceItem.p */
const wallLength = (r: Rect, side: Side) => (alongX(side) ? r.w : r.d) * (UNIT / PROP_UNIT);
/** turns the openings the rules chose for a wall into the user's own, so that one of them can change */
function own(c: House, h: House, storey: number, id: number, side: Side): FaceItem[] {
  const r = roomOf(c, storey, id)!,
    faces = (r.faces ??= []),
    face = faces[side];
  while (faces.length < 4) faces.push(null);
  if (face?.mode === 'custom') return (face.items ??= []);
  // on a line that two rooms share, an opening can stand beyond the end of this one: it stays with its own room
  const items = layoutOf(h)
    .openings.filter(o => isOn(o, storey, r, side))
    .map(o => itemOf(h, o, r, side))
    .filter(i => i.p >= 0 && i.p <= wallLength(r, side));
  faces[side] = { ...face, mode: 'custom', items };
  return items;
}
const rejected = (h: House) =>
  layoutOf(h).problems.filter(p => p.code === 'opening_rejected' || p.code === 'opening_under_roof').length;

/**
 * A door or window with its middle near `u` metres along the wall (world coordinate): in the nearest gap that takes it,
 * or in place of the one it is dropped on. null when this wall has no room for it.
 */
export function addOpening(
  h: House,
  storey: number,
  id: number,
  side: Side,
  k: 'w' | 'd',
  t: WindowId | DoorId,
  u: number,
): House | null {
  const r = roomOf(h, storey, id);
  if (!r) return null;
  const at = Math.round((u - startOf(r, side)) / PROP_UNIT),
    len = wallLength(r, side),
    was = rejected(h);
  const put = (p: number, instead: number | null) =>
    edit(h, x => {
      const items = own(x, h, storey, id, side);
      if (instead !== null)
        items.splice(
          items.findIndex(i => i.p === instead),
          1,
        );
      items.push({ k, t, p });
      if (x.gen) x.gen.edited = true;
    });
  const under = layoutOf(h).openings.find(o => isOn(o, storey, r, side) && Math.abs(o.c - u) < o.w / 2 + 0.1);
  if (under) {
    const p = itemOf(h, under, r, side).p,
      c = put(p, p);
    if (rejected(c) <= was) return settle(c);
  }
  for (let d = 0; d <= 6; d++)
    for (const p of d ? [at - d, at + d] : [at]) {
      if (p <= 0 || p >= len) continue;
      const c = put(p, null);
      if (rejected(c) <= was) return settle(c);
    }
  return null;
}
/** which room side an opening of the layout belongs to, and which of its items it is once the wall is the user's own */
function holder(h: House, o: Opening): { id: number; side: Side } | null {
  for (const id of [o.room, o.other]) {
    const r = id ? roomOf(h, o.storey, id) : undefined;
    if (!r || OPEN.has(r.k)) continue;
    for (const side of [0, 1, 2, 3] as Side[])
      if (isOn(o, o.storey, r, side) && r.faces?.[side]?.mode === 'custom') return { id, side };
  }
  for (const id of [o.room, o.other]) {
    const r = id ? roomOf(h, o.storey, id) : undefined;
    if (r) for (const side of [0, 1, 2, 3] as Side[]) if (isOn(o, o.storey, r, side)) return { id, side };
  }
  return null;
}
function withOpening(
  h: House,
  index: number,
  change: (items: FaceItem[], at: number, r: Room, side: Side) => void,
): House | null {
  const o = layoutOf(h).openings[index],
    at = o && holder(h, o);
  if (!at) return null;
  const r = roomOf(h, o.storey, at.id)!,
    want = itemOf(h, o, r, at.side).p;
  let done = false;
  const c = edit(h, x => {
    const items = own(x, h, o.storey, at.id, at.side);
    let best = -1;
    items.forEach((i, n) => {
      if (i.k === o.k && (best < 0 || Math.abs(i.p - want) < Math.abs(items[best].p - want))) best = n;
    });
    if (best < 0 || Math.abs(items[best].p - want) > 2) return;
    change(items, best, r, at.side);
    done = true;
    if (x.gen) x.gen.edited = true;
  });
  return done ? c : null;
}
export const removeOpening = (h: House, index: number): House | null =>
  withOpening(h, index, (items, at) => {
    items.splice(at, 1);
  });
export function moveOpening(h: House, index: number, u: number): House | null {
  let off = false;
  const c = withOpening(h, index, (items, at, r, side) => {
    const p = Math.round((u - startOf(r, side)) / PROP_UNIT);
    // beyond the ends of the wall there is nothing to hold it
    off = p < 0 || p > wallLength(r, side);
    items[at] = { ...items[at], p };
  });
  return !c || off || rejected(c) > rejected(h) ? null : settle(c);
}
/** gives a wall back to the rules, closes it, or opens it again */
export const setFace = (h: House, storey: number, id: number, side: Side, mode: 'auto' | 'blind'): House =>
  edit(h, c => {
    const r = roomOf(c, storey, id);
    if (!r) return;
    const faces = (r.faces ??= []);
    while (faces.length < 4) faces.push(null);
    const finish = faces[side]?.finish;
    faces[side] = mode === 'auto' && !finish ? null : { mode, ...(finish ? { finish } : {}) };
    if (c.gen) c.gen.edited = true;
  });

const seen = (h: House, storey: number, b: Bay) => !buildGrid(h.floors[storey].rooms).hiddenBays.has(b);
/** a bay with its middle at `u` metres along the wall; it becomes narrower or shallower before it is refused */
export function addBay(
  h: House,
  storey: number,
  id: number,
  side: Side,
  kind: BayKind,
  u: number,
  w = 4,
  d = 2,
): House | null {
  const r = roomOf(h, storey, id);
  if (!storey || !r || OPEN.has(r.k) || !BAY_KINDS.includes(kind)) return null;
  const len = alongX(side) ? r.w : r.d;
  for (let deep = d; deep > 0; deep--)
    for (let wide = Math.min(w, len); wide >= 2; wide--) {
      const pos = clamp(Math.round((u - startOf(r, side)) / UNIT - wide / 2), 0, len - wide),
        b: Bay = { side, pos, w: wide, d: deep, kind };
      const c = edit(h, x => {
        (roomOf(x, storey, id)!.bays ??= []).push(b);
        if (x.gen) x.gen.edited = true;
      });
      if (seen(c, storey, roomOf(c, storey, id)!.bays!.at(-1)!)) return settle(c);
    }
  return null;
}
export function changeBay(h: House, storey: number, id: number, index: number, change: Partial<Bay>): House | null {
  const r = roomOf(h, storey, id),
    b = r?.bays?.[index];
  if (!r || !b) return null;
  const n = { ...b, ...change },
    len = alongX(n.side) ? r.w : r.d;
  if (n.w < 2 || n.w > len || n.d < 1 || n.d > 3) return null;
  n.pos = clamp(n.pos, 0, len - n.w);
  const c = edit(h, x => {
    roomOf(x, storey, id)!.bays![index] = n;
    if (x.gen) x.gen.edited = true;
  });
  return seen(c, storey, roomOf(c, storey, id)!.bays![index]) ? settle(c) : null;
}
export const removeBay = (h: House, storey: number, id: number, index: number): House =>
  edit(h, c => {
    const r = roomOf(c, storey, id);
    r?.bays?.splice(index, 1);
    if (r?.bays && !r.bays.length) delete r.bays;
    if (c.gen) c.gen.edited = true;
  });
