// Walking about on foot: what stops a person, and where in a room to start so that the room is in view.

import { corners, footprint, gateMouths, isProp, makeSite, PARTS, type Site } from './check.ts';
import { STAIR, stairHeightAt } from './geo/stairs.ts';
import type { House } from './model.ts';
import { clamp, LIFT, UNIT } from './model.ts';

/** a stretch of wall; y0 and y1 are the heights between which it is in the way, m */
export interface Barrier {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y0: number;
  y1: number;
}
/** the highest step somebody takes without thinking, m */
const STEP = 0.45;
/** half the width of a person */
const R = 0.18;
type Box = { x0: number; z0: number; x1: number; z1: number };

/** what is left of a box once a doorway is cut out of it */
function without(b: Box, h: Box): Box[] {
  if (h.x0 >= b.x1 || h.x1 <= b.x0 || h.z0 >= b.z1 || h.z1 <= b.z0) return [b];
  const z0 = Math.max(b.z0, h.z0),
    z1 = Math.min(b.z1, h.z1);
  return [
    { ...b, z1: h.z0 },
    { ...b, z0: h.z1 },
    { x0: b.x0, x1: h.x0, z0, z1 },
    { x0: h.x1, x1: b.x1, z0, z1 },
  ].filter(q => q.x1 - q.x0 > 0.01 && q.z1 - q.z0 > 0.01);
}
const known = new WeakMap<House, { site: Site; list: Barrier[]; floors: Floors | null }>();
function survey(house: House) {
  const old = known.get(house);
  if (old) return old;
  const site = makeSite(house),
    list: Barrier[] = [];
  site.walls.forEach((walls, i) => {
    const y0 = site.base[i],
      y1 = y0 + house.floors[i].h / 100;
    const doors = site.layout.openings
      .filter(o => o.k === 'd' && o.storey === i)
      .map((o): Box => {
        const m = o.line * UNIT,
          a = o.c - o.w / 2 - 0.1,
          b = o.c + o.w / 2 + 0.1;
        return o.axis === 'x' ? { x0: a, x1: b, z0: m - 0.7, z1: m + 0.7 } : { x0: m - 0.7, x1: m + 0.7, z0: a, z1: b };
      });
    for (const w of walls)
      for (const q of doors.reduce((left, d) => left.flatMap(b => without(b, d)), [w as Box]))
        list.push({ ...q, y0, y1 });
  });
  if (house.yard.wall !== 'none') {
    const gates = gateMouths(house, site.spec).map(
      (g): Box =>
        g.axis === 'x'
          ? { x0: g.a, x1: g.b, z0: g.edge - 0.3, z1: g.edge + 0.3 }
          : { x0: g.edge - 0.3, x1: g.edge + 0.3, z0: g.a, z1: g.b },
    );
    const p = site.plot,
      t = 0.1,
      y = { y0: 0, y1: 2 };
    const sides: Box[] = [
      { x0: p.x0, x1: p.x1, z0: p.z0 - t, z1: p.z0 + t },
      { x0: p.x1 - t, x1: p.x1 + t, z0: p.z0, z1: p.z1 },
      { x0: p.x0, x1: p.x1, z0: p.z1 - t, z1: p.z1 + t },
      { x0: p.x0 - t, x1: p.x0 + t, z0: p.z0, z1: p.z1 },
    ];
    const { land } = site,
      top = (s: Box) => {
        let m = 0;
        if (!land.flat)
          for (let x = s.x0; x <= s.x1; x += UNIT)
            for (let z = s.z0; z <= s.z1; z += UNIT) m = Math.max(m, land.at(x, z));
        return m;
      };
    // the wall climbs with the ground
    for (const s of sides) y.y1 = Math.max(y.y1, 2 + top(s));
    for (const s of sides)
      for (const q of gates.reduce((left, g) => left.flatMap(b => without(b, g)), [s])) list.push({ ...q, ...y });
  }
  const made = { site, list, floors: floorsOf(site) };
  known.set(house, made);
  return made;
}
export const barriers = (house: House): readonly Barrier[] => survey(house).list;

/** what one can stand on at a point: the ground first, then floors and steps, m above the yard */
export type Floors = (x: number, z: number) => number[];
/** null = a level plot: nobody has to climb */
export const floorsUnder = (house: House): Floors | null => survey(house).floors;
function floorsOf(site: Site): Floors | null {
  const { land, storeys, base } = site;
  if (land.flat) return null;
  // the steps of the sets, and the house's own stairs, which begin with a landing
  const flights = [
    ...land.flights.map(f => ({ stair: f.stair, y0: f.y0, y1: f.y1, landing: 0 })),
    ...site.layout.stairs.map(s => ({
      stair: s,
      y0: base[s.storey] - s.height,
      y1: base[s.storey],
      landing: STAIR.landing,
    })),
  ];
  return (x, z) => {
    const out = [land.at(x, z)],
      cx = Math.floor(x / UNIT),
      cz = Math.floor(z / UNIT);
    storeys.forEach((t, i) => {
      if (i && t.grid.get(cx, cz)) out.push(base[i]);
    });
    for (const f of flights) {
      const s = f.stair,
        b = s.boxes;
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      const X = s.side % 2 === 0;
      if (s.mode === 'along') out.push(f.y0 + stairHeightAt(s, X ? x : z));
      else {
        // straight out: the way down starts at the set
        const d = [b.z1 - z, x - b.x0, z - b.z0, b.x1 - x][s.side];
        out.push(f.y1 - s.riser * clamp(Math.floor((d - f.landing) / s.tread) + (f.landing ? 1 : 0), 0, s.steps - 1));
      }
    }
    return out;
  };
}

const inside = (b: Barrier, x: number, y: number, z: number) =>
  y > b.y0 && y < b.y1 && x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R;
/** moves a person by (dx, dz): along a wall instead of through it. Whoever already stands in something can always leave it. */
export function stride(
  at: { x: number; y: number; z: number },
  dx: number,
  dz: number,
  solid: readonly Barrier[],
  floors: Floors | null = null,
): void {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.12)),
    near = solid.filter(b => !inside(b, at.x, at.y, at.z));
  // the floor under the feet of somebody whose eyes are at y; whoever has risen into the air flies over what lies below
  const under = (x: number, z: number, y: number) => Math.max(...floors!(x, z).filter(f => f <= y), -Infinity);
  const go = (x: number, z: number): boolean => {
    if (near.some(b => inside(b, x, at.y, z))) return false;
    if (!floors) return true;
    const stand = under(at.x, at.z, at.y - 0.9),
      next = under(x, z, Math.max(stand + STEP, at.y - 2.2));
    // a wall of stones in front, or a drop behind the edge
    if (next === -Infinity || floors(x, z)[0] > Math.max(stand + STEP, at.y - 0.9)) return false;
    if (stand === -Infinity) return true;
    if (at.y - stand < 2.2 && stand - next > STEP) return false;
    if (at.y - stand < 2.2) at.y += next - stand;
    return true;
  };
  for (let i = 0; i < n; i++) {
    const x = at.x + dx / n,
      z = at.z + dz / n;
    if (go(x, at.z)) at.x = x;
    if (go(at.x, z)) at.z = z;
  }
}

/** the place in a room with the longest view across it, and where to look; clear of the furniture */
export function lookout(
  house: House,
  storey: number,
  id: number,
): { x: number; y: number; z: number; az: number } | null {
  const r = house.floors[storey]?.rooms.find(q => q.id === id);
  if (!r) return null;
  const { site, list } = survey(house),
    y = site.base[storey] + 1.6,
    walls = list.filter(b => y > b.y0 && y < b.y1);
  const things = house.props.flatMap(p => {
    if ((p.y ?? 0) !== storey || !isProp(p.k) || PARTS[p.k].flat || LIFT[p.k]) return [];
    const c = corners(footprint(p)),
      xs = c.map(q => q[0]),
      zs = c.map(q => q[1]);
    return [
      {
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        z0: Math.min(...zs),
        z1: Math.max(...zs),
        tall: PARTS[p.k].size[1] > 1.2,
      },
    ];
  });
  const hit = (b: Box, x: number, z: number, m: number) => x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m;
  const shut = [...walls, ...things.filter(b => b.tall)];
  const sight = (x: number, z: number, a: number) => {
    let d = 0;
    while (d < 6 && !shut.some(b => hit(b, x - d * Math.sin(a), z - d * Math.cos(a), 0))) d += 0.2;
    return d;
  };
  let best = { x: (r.x + r.w / 2) * UNIT, y, z: (r.z + r.d / 2) * UNIT, az: 0 },
    most = 0;
  for (let z = r.z + 1; z < r.z + r.d; z++)
    for (let x = r.x + 1; x < r.x + r.w; x++) {
      const px = x * UNIT,
        pz = z * UNIT;
      if (walls.some(b => hit(b, px, pz, 0.25)) || things.some(b => hit(b, px, pz, 0.15))) continue;
      for (let az = 0; az < 360; az += 30) {
        const a = (az * Math.PI) / 180,
          v = Math.min(sight(px, pz, a), 4.5) + (sight(px, pz, a - 0.45) + sight(px, pz, a + 0.45)) / 2;
        if (v > most + 0.01) {
          most = v;
          best = { x: px, y, z: pz, az };
        }
      }
    }
  return best;
}
