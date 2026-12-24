// Third step: every room can be reached. A cheapest spanning tree from the yard decides which walls get a door; then the
// front door is chosen, and stairs that arrive at a closed room get a door behind their landing.
import type { DoorClass, DoorClassId, Opening } from '../contracts.ts';
import type { Wall } from '../geo/openings.ts';
import { doorSpots } from '../geo/openings.ts';
import { sideOpen } from '../geo/overhang.ts';
import type { Stair } from '../geo/stairs.ts';
import type { StoreyTopology } from '../geo/topology.ts';
import type { Room, RoomKind, Side } from '../model.ts';
import { UNIT } from '../model.ts';
import { area, cm, faceMode, LEAF, type Plan } from './site.ts';
import type { planStairs } from './stairs.ts';

const HUB: ReadonlySet<RoomKind> = new Set<RoomKind>(['sofa', 'taslik', 'merdiven', 'hayat', 'eyvan', 'teras']);
/** nobody walks through these to get somewhere else; the tandir room, by contrast, is lived in */
const STORE: ReadonlySet<RoomKind> = new Set<RoomKind>(['hela', 'kiler', 'samanlik', 'ahir']);
const BEASTS: ReadonlySet<RoomKind> = new Set<RoomKind>(['ahir', 'samanlik']);
const HALL: ReadonlySet<RoomKind> = new Set<RoomKind>(['taslik', 'sofa', 'merdiven']);
const hash = (a: number, b: number, c: number) => {
  const h = Math.imul(a ^ Math.imul(b + 7, 0x9e3779b1) ^ Math.imul(c + 13, 0x85ebca6b), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
const hasCustomDoor = (r: Room) => r.faces?.some(f => f?.mode === 'custom' && f.items?.some(i => i.k === 'd')) ?? false;

export function planDoors(p: Plan, custom: readonly Opening[], ways: ReturnType<typeof planStairs>): Opening[] {
  const { house, spec, height, storeys, walls, over, stairs, report } = p,
    { onPlotEdge, onStreet, stairBlocks, bracketsOver, roofUnder, levelOutside, land, clearance } = p,
    { arrivals, addStair } = ways,
    n = storeys.length;
  const gateSide = house.yard.gate.side;
  const atBack = (t: StoreyTopology, { face, line }: Wall) =>
    line ===
    (face === 0 ? t.grid.z0 : face === 2 ? t.grid.z0 + t.grid.nz : face === 3 ? t.grid.x0 : t.grid.x0 + t.grid.nx);
  /** one door per space that has no other way in, as cheap as possible */
  const reachAll = () => {
    // one node per space: grouped closed rooms, and every connected set of open rooms
    const parent = new Map<string, string>(),
      kindOf = new Map<string, RoomKind>(),
      middle = new Map<string, { x: number; z: number; a: number }>();
    const key = (i: number, id: number) => `${i}:${storeys[i].group(id)}`;
    const root = (k: string): string => {
      while (parent.get(k) !== k) k = parent.get(k)!;
      return k;
    };
    storeys.forEach((t, i) => {
      for (const r of t.rooms.values()) {
        parent.set(key(i, r.id), key(i, r.id));
        kindOf.set(key(i, r.id), r.k);
      }
      for (const s of t.segments)
        if (t.isOpen(s.neg) && t.isOpen(s.pos)) parent.set(root(key(i, s.neg)), root(key(i, s.pos)));
    });
    const N = (i: number, id: number) => (id ? root(key(i, id)) : 'out');
    storeys.forEach((t, i) => {
      for (const r of t.rooms.values())
        if (t.isOpen(r.id)) {
          const m = middle.get(N(i, r.id)) ?? { x: 0, z: 0, a: 0 };
          middle.set(N(i, r.id), {
            x: m.x + (r.x + r.w / 2) * UNIT * area(r),
            z: m.z + (r.z + r.d / 2) * UNIT * area(r),
            a: m.a + area(r),
          });
        }
    });
    interface Edge {
      a: string;
      b: string;
      cost: number;
      door?: { wall: Wall; open: Opening };
    }
    const edges: Edge[] = [];
    storeys.forEach((t, i) => {
      // open rooms with posts on the outside, and tents with an open side, are entered from the yard
      if (i === 0 || !land.flat)
        for (const s of t.segments) {
          const id = s.neg || s.pos;
          if (s.neg && s.pos) continue;
          if (i ? !t.isOpen(id) || !ways.gardens[i].has(id) : false) continue;
          const r = t.rooms.get(id)!,
            side: Side = s.axis === 'x' ? (s.neg ? 2 : 0) : s.neg ? 1 : 3;
          if (t.isOpen(id) ? sideOpen(r, side) : r.open?.includes(side)) edges.push({ a: 'out', b: N(i, id), cost: 0 });
        }
      for (const w of walls[i]) {
        const r = t.rooms.get(w.room)!,
          o = w.other ? t.rooms.get(w.other)! : undefined;
        if (
          w.other === 0 &&
          ((i > 0 && land.flat) || (w.face !== 2 && onPlotEdge(w)) || (!t.isOpen(w.room) && r.open?.includes(w.face)))
        )
          continue;
        const otherSide = ((w.face + 2) % 4) as Side;
        const mine = faceMode(r, w.face),
          theirs = faceMode(o, otherSide);
        if (mine === 'blind' || theirs === 'blind') continue;
        let cost: number;
        if (!o)
          cost =
            (r.k === 'taslik'
              ? 0.5
              : HALL.has(r.k)
                ? 0.8
                : r.k === 'ahir' || r.k === 'samanlik'
                  ? 1.2
                  : LEAF.has(r.k) || HUB.has(r.k)
                    ? 1.5
                    : r.k === 'mutfak'
                      ? 2.5
                      : 4) +
            // elsewhere a side that looks into a courtyard beats the back of the house
            (w.face === 2 || w.face === gateSide ? 0 : atBack(t, w) ? 0.4 : 0.2);
        // a gallery or courtyard side is where every room wants its door; stores also open off the hall
        else if (t.isOpen(o.id)) cost = 1;
        else
          cost =
            (HUB.has(r.k) || HUB.has(o.k) ? 1 : 6) +
            (BEASTS.has(r.k) || BEASTS.has(o.k)
              ? 3
              : LEAF.has(r.k) || LEAF.has(o.k)
                ? HALL.has(r.k) || HALL.has(o.k)
                  ? 0.2
                  : 3
                : 0);
        // what the user drew wins: walls and rooms with drawn openings, and "entered from", only give way if nothing else can
        for (const q of o ? [r, o] : [r]) {
          const to =
            q.to !== undefined &&
            walls[i].some(x => (x.room === q.id && x.other === q.to) || (x.room === q.to && x.other === q.id));
          if (to && (q === r ? o?.id : r.id) !== q.to) cost += 100;
          else if (to) cost = Math.min(cost, 0.3);
          if (hasCustomDoor(q)) cost += 1000;
        }
        if (mine === 'custom' || theirs === 'custom') cost += 1000;
        const service = LEAF.has(r.k) || (!!o && LEAF.has(o.k));
        const m = o && t.isOpen(o.id) ? middle.get(N(i, o.id))! : null;
        // the wide stable door is for animals and carts; a pantry or toilet gets an ordinary leaf
        const stable = BEASTS.has(r.k) || (!!o && BEASTS.has(o.k)) || (service && !o && r.k !== 'hela');
        const open = fitDoor(
          w,
          spec.doors[stable ? 'service' : 'room'],
          service ? 'service' : 'room',
          m
            ? (w.axis === 'x' ? m.x : m.z) / m.a
            : !o
              ? (w.a + w.b) / 2
              : hash(house.seed, w.room, w.line) & 1
                ? w.a
                : w.b,
        );
        if (open) edges.push({ a: N(i, w.other), b: N(i, w.room), cost, door: { wall: w, open } });
      }
    });
    // a stair to a closed room is a way in only with a door behind its landing
    for (const s of stairs)
      if (storeys[s.storey].isOpen(s.room) || landingDoor(s) !== false)
        edges.push({ a: 'out', b: N(s.storey, s.room), cost: 0 });
    for (const a of arrivals) edges.push({ a: N(a.storey - 1, a.from), b: N(a.storey, a.room), cost: 0 });
    // a drawn door that opens into thin air upstairs leads nowhere
    for (const d of custom)
      if (d.k === 'd' && (d.other || !d.storey || opensOut(d)))
        edges.push({ a: N(d.storey, d.other), b: N(d.storey, d.room), cost: 0 });
    // cheapest spanning tree from the yard (Prim): one door per newly reached space
    const reached = new Set<string>(['out']),
      doors: { wall: Wall; open: Opening }[] = [];
    for (;;) {
      let best: Edge | null = null,
        low = Infinity;
      for (const e of edges) {
        if (reached.has(e.a) === reached.has(e.b)) continue;
        const from = reached.has(e.a) ? e.a : e.b;
        // never walk through a store or a stable to get somewhere else unless nothing else remains
        const c = e.cost + (e.door && from !== 'out' && STORE.has(kindOf.get(from)!) ? 10 : 0);
        if (c < low) {
          best = e;
          low = c;
        }
      }
      if (!best) break;
      reached.add(best.a);
      reached.add(best.b);
      if (best.door) doors.push(best.door);
    }
    const lost = storeys.map((t, i) => [...t.rooms.values()].filter(r => !reached.has(N(i, r.id))));
    return { doors, lost };
  };

  /** a door of class `cls` on wall w, as near to `prefer` as stairs allow */
  function fitDoor(w: Wall, cls: DoorClass, id: DoorClassId, prefer: number): Opening | null {
    const H = height[w.storey],
      len = w.b - w.a;
    let ca = clearance(w.endA, w.storey, 0.45, 0.5),
      cb = clearance(w.endB, w.storey, 0.45, 0.5);
    let width = Math.min(cls.w, len - ca - cb);
    if (width < Math.min(cls.w, 0.8)) {
      ca = clearance(w.endA, w.storey, 0.2, 0.3);
      cb = clearance(w.endB, w.storey, 0.2, 0.3);
      width = Math.min(cls.w, len - ca - cb);
    }
    if (width < 0.7 - 1e-6) return null;
    const top = Math.min(cls.h, H - 0.2);
    const spots = doorSpots(w.a + ca + width / 2, w.b - cb - width / 2, prefer);
    // beside what the user drew on this wall
    const drawn = custom.filter(o => o.storey === w.storey && o.axis === w.axis && o.line === w.line);
    for (const o of drawn) spots.push(o.c - (o.w + width) / 2 - 0.22, o.c + (o.w + width) / 2 + 0.22);
    // between the brackets if possible; otherwise the bracket over the door goes
    const between = spots.filter(c => !bracketsOver(w, c - width / 2, c + width / 2, top).length);
    for (const c of between.length ? between : spots) {
      if (
        c < w.a + ca + width / 2 - 1e-6 ||
        c > w.b - cb - width / 2 + 1e-6 ||
        drawn.some(o => Math.abs(o.c - c) < (o.w + width) / 2 + 0.2)
      )
        continue;
      if (stairBlocks(w, c - width / 2, c + width / 2, 0, top, true)) continue;
      if (w.storey && w.other === 0 && roofUnder(w, c - width / 2, c + width / 2) > 0.05) continue;
      if (!land.flat && w.other === 0 && !levelOutside(w, c - width / 2, c + width / 2)) continue;
      const narrow = width < cls.w * 0.8;
      return {
        k: 'd',
        storey: w.storey,
        axis: w.axis,
        line: w.line,
        c: cm(c),
        w: cm(width),
        sill: 0,
        top: cm(top),
        arch: narrow ? 'flat' : cls.arch,
        room: w.room,
        other: w.other,
        face: w.face,
        cls: id,
        part: narrow ? 'opn_door_plank_single' : cls.part,
        street: onStreet(w, c),
      };
    }
    return null;
  }

  /** the door behind the landing of a stair that arrives at a closed room; null when the user drew one there */
  const landingDoor = (s: Stair): Opening | null | false => {
    const mid = (s.landing[0] + s.landing[1]) / 2;
    const wall = walls[s.storey].find(
      w => w.room === s.room && w.other === 0 && w.face === s.side && w.line === s.gap.line && w.a < mid && w.b > mid,
    );
    if (!wall) return false;
    const drawn = custom.filter(o => o.storey === s.storey && o.axis === wall.axis && o.line === wall.line);
    if (drawn.some(o => o.k === 'd' && Math.abs(o.c - mid) < 0.3)) return null;
    const cls = spec.doors.room;
    const ca = clearance(wall.endA, s.storey, 0.15, 0.2),
      cb = clearance(wall.endB, s.storey, 0.15, 0.2);
    const w = Math.min(cls.w, 0.9, wall.b - wall.a - ca - cb);
    const c = Math.min(Math.max(mid, wall.a + ca + w / 2), wall.b - cb - w / 2);
    if (w < 0.7 - 1e-6 || drawn.some(o => Math.abs(o.c - c) < (o.w + w) / 2 + 0.1)) return false;
    return {
      k: 'd',
      storey: s.storey,
      axis: wall.axis,
      line: wall.line,
      c: cm(c),
      w: cm(w),
      sill: 0,
      top: cm(Math.min(cls.h, height[s.storey] - 0.2)),
      arch: cls.arch,
      room: s.room,
      other: 0,
      face: s.side,
      cls: 'room',
      part: cls.part,
      street: onStreet(wall, mid),
    };
  };
  /** a drawn door upstairs that leads out onto the hillside */
  const opensOut = (d: Opening) =>
    !land.flat &&
    d.other === 0 &&
    walls[d.storey].some(
      w =>
        w.other === 0 &&
        w.axis === d.axis &&
        w.line === d.line &&
        d.c > w.a &&
        d.c < w.b &&
        levelOutside(w, d.c - d.w / 2, d.c + d.w / 2),
    );
  let plan = reachAll();
  // an upper part that no door can reach gets a stair of its own
  for (let i = 1; i < n; i++)
    for (let tries = 0; tries < 4 && plan.lost[i].length; tries++) {
      const a = addStair(i, plan.lost[i], false);
      if (!a) break;
      if (typeof a === 'object') arrivals.push(a);
      plan = reachAll();
    }
  // a storey that lies level with a garden has a door to it, even where a stair leads up from below
  if (!land.flat)
    for (let i = 1; i < n; i++) {
      const t = storeys[i];
      if (
        ways.gardens[i].size ||
        plan.doors.some(d => d.wall.storey === i && d.wall.other === 0) ||
        custom.some(d => d.k === 'd' && d.storey === i && opensOut(d))
      )
        continue;
      let best: { wall: Wall; open: Opening } | null = null,
        low = Infinity;
      for (const w of walls[i]) {
        if (w.other || (w.face !== 2 && onPlotEdge(w))) continue;
        const r = t.rooms.get(w.room)!;
        if (t.isOpen(r.id) || faceMode(r, w.face) !== 'auto') continue;
        const cost = (HALL.has(r.k) ? 0 : LEAF.has(r.k) ? 3 : r.k === 'mutfak' ? 0.8 : 1) + (w.face === 2 ? 0.2 : 0),
          open = cost < low && fitDoor(w, spec.doors.room, 'room', (w.a + w.b) / 2);
        if (open) {
          best = { wall: w, open };
          low = cost;
        }
      }
      if (best) plan.doors.push(best);
    }
  plan.lost.forEach((rooms, storey) => rooms.forEach(r => report({ code: 'unreachable', storey, room: r.id })));
  // the front door, so that the chosen door type is always seen somewhere: into the hall from outside or the hayat,
  // else a living room off the hayat or towards the street or the gate, else one on an upper gallery
  let main = -1,
    mainScore = Infinity;
  plan.doors.forEach(({ wall: w }, k) => {
    const t = storeys[w.storey],
      kind = t.rooms.get(w.room)!.k;
    if (LEAF.has(kind) || t.isOpen(w.room) || (w.other && !t.isOpen(w.other))) return;
    const hall = HALL.has(kind);
    const score =
      3 * w.storey +
      (hall ? 0 : kind === 'basoda' ? 0.8 : kind === 'mutfak' ? 1.5 : 1) +
      (w.other || w.face === 2 ? 0 : w.face === gateSide ? 0.3 : hall ? 0.6 : 2.5);
    if (score < mainScore) {
      main = k;
      mainScore = score;
    }
  });
  if (main >= 0) {
    const { wall } = plan.doors[main];
    // where the wide leaf does not fit (a stair, a short wall) the door that does is still the front door
    plan.doors[main].open = fitDoor(wall, spec.doors.main, 'main', (wall.a + wall.b) / 2) ?? {
      ...plan.doors[main].open,
      cls: 'main',
    };
  }
  const landings = stairs.flatMap(s => (storeys[s.storey].isOpen(s.room) ? [] : landingDoor(s) || []));
  const doors = [...plan.doors.map(d => d.open), ...landings];
  for (const { wall: w, open: d } of plan.doors)
    if (over[w.storey + 1]) {
      const gone = bracketsOver(w, d.c - d.w / 2, d.c + d.w / 2, d.top);
      over[w.storey + 1].brackets = over[w.storey + 1].brackets.filter(k => !gone.includes(k));
    }
  return doors;
}
