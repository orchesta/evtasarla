// Outside stairs (along a face or running away from it) and stairs inside a room.

import type { ProblemCode, Rect, Room, Side, StairSpec } from '../model.ts';
import { UNIT } from '../model.ts';
import type { Gap } from './overhang.ts';
import { DIRS } from './overhang.ts';
import type { StoreyTopology } from './topology.ts';

export const STAIR = { width: 1.0, landing: 1.0, tread: 0.27, maxRiser: 0.19, faceOut: 0.15, slab: 0.25 };

export function flightSteps(height: number, maxRiser = STAIR.maxRiser, tread = STAIR.tread) {
  const n = Math.ceil(height / maxRiser - 1e-9);
  return { n, riser: height / n, tread, run: (n - 1) * tread };
}

/** Plan rectangle in metres. */
export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
export interface Stair {
  room: number;
  storey: number;
  side: Side;
  mode: 'along' | 'out';
  dir: 1 | -1;
  height: number;
  steps: number;
  riser: number;
  tread: number;
  from: number;
  to: number; // extent along the face (m), landing included
  landing: [number, number]; // along (m)
  boxes: Box;
  gap: Gap;
  problems: ProblemCode[];
}

/** Height of the walking surface above the foot of the stair at position u along the face (0 outside the flight). */
export function stairHeightAt(s: Stair, u: number): number {
  if (u < s.from - 1e-9 || u > s.to + 1e-9) return 0;
  if (s.mode === 'out') return s.height;
  if (u >= s.landing[0] - 1e-9 && u <= s.landing[1] + 1e-9) return s.height;
  const k = s.dir > 0 ? u - s.landing[1] : s.landing[0] - u; // distance from the landing, going down
  return Math.max(0, s.height - s.riser * (Math.floor(k / s.tread) + 1));
}

/** Face line (units) and along range (m) of one side of a room rectangle. */
export function roomFace(r: Rect, side: Side) {
  const h = side === 0 || side === 2;
  return {
    line: h ? (side === 0 ? r.z : r.z + r.d) : side === 3 ? r.x : r.x + r.w,
    a: (h ? r.x : r.z) * UNIT,
    b: (h ? r.x + r.w : r.z + r.d) * UNIT,
    h,
  };
}

function candidate(
  r: Room,
  storey: number,
  height: number,
  width: number,
  side: Side,
  mode: 'along' | 'out',
  dir: 1 | -1,
  at: number,
): Stair {
  const f = roomFace(r, side),
    st = flightSteps(height);
  const span = mode === 'along' ? STAIR.landing : width;
  const lo = at,
    hi = at + span;
  const from = mode === 'out' || dir > 0 ? lo : lo - st.run,
    to = mode === 'out' || dir < 0 ? hi : hi + st.run;
  const sign = DIRS[side][0] + DIRS[side][1];
  const p0 = f.line * UNIT + sign * STAIR.faceOut,
    p1 = p0 + sign * (mode === 'along' ? width : STAIR.landing + st.run);
  const boxes: Box = f.h
    ? { x0: from, x1: to, z0: Math.min(p0, p1), z1: Math.max(p0, p1) }
    : { x0: Math.min(p0, p1), x1: Math.max(p0, p1), z0: from, z1: to };
  return {
    room: r.id,
    storey,
    side,
    mode,
    dir,
    height,
    steps: st.n,
    riser: st.riser,
    tread: st.tread,
    from,
    to,
    landing: [lo, hi],
    boxes,
    gap: { side, line: f.line, from: lo, to: hi },
    problems: [],
  };
}

export interface StairSite {
  width: number;
  /** plot in metres */
  yard: Box;
  /** topologies of all storeys up to and including the arrival storey */
  storeys: StoreyTopology[];
  /** the arrival room is closed: a door goes behind the landing, so keep off the corners and off these sides */
  door?: { blind: Side[] };
  /** cells where the ground is higher than the yard */
  raised?: (x: number, z: number) => boolean;
}

function someCell(q: Box, is: (x: number, z: number) => boolean): boolean {
  for (let z = Math.floor((q.z0 + 0.01) / UNIT); z * UNIT < q.z1 - 0.01; z++)
    for (let x = Math.floor((q.x0 + 0.01) / UNIT); x * UNIT < q.x1 - 0.01; x++) if (is(x, z)) return true;
  return false;
}

/** Best outside stair to room `r` of storey `storey`; the first clean candidate in the preferred order wins. */
export function placeStair(r: Room, storey: number, height: number, site: StairSite): Stair | null {
  const spec: StairSpec = r.stair ?? { side: 2, run: 'auto', mat: 'wood' };
  const sides: Side[] = [spec.side, ...([2, 1, 3, 0] as Side[]).filter(s => s !== spec.side)].filter(
    s => !site.door?.blind.includes(s),
  );
  const modes: ('along' | 'out')[] = spec.run === 'out' ? ['out', 'along'] : ['along', 'out'];
  const t = site.storeys[storey],
    margin = site.door ? 0.15 : 0;
  let best: Stair | null = null,
    bestScore = Infinity,
    rank = 0;
  for (const side of sides)
    for (const mode of modes) {
      const f = roomFace(r, side),
        span = mode === 'along' ? STAIR.landing : site.width;
      const min = f.a + margin,
        max = f.b - span - margin;
      if (max < min - 1e-9) continue;
      const spots = [max, min, (min + max) / 2];
      if (spec.pos !== undefined && side === spec.side) spots.unshift(f.a + spec.pos * UNIT);
      const dirs: (1 | -1)[] =
        mode === 'out' ? [1] : spec.dir && side === spec.side ? [spec.dir, -spec.dir as 1 | -1] : [-1, 1];
      // where the user put the landing matters more than the direction the flight takes from it
      for (const at of spots)
        for (const dir of dirs) {
          const s = candidate(r, storey, height, site.width, side, mode, dir, Math.min(Math.max(at, min), max));
          // the landing edge must be an outside edge of this room
          const sign = DIRS[side][0] + DIRS[side][1];
          for (let u = Math.floor(s.landing[0] / UNIT + 1e-6); u < Math.ceil(s.landing[1] / UNIT - 1e-6); u++) {
            const inC = sign > 0 ? f.line - 1 : f.line,
              outC = sign > 0 ? f.line : f.line - 1;
            const inside = f.h ? t.grid.get(u, inC) : t.grid.get(inC, u),
              outside = f.h ? t.grid.get(u, outC) : t.grid.get(outC, u);
            if (inside !== r.id || outside !== 0) {
              s.problems.push('landing_blocked');
              break;
            }
          }
          // the body must clear every storey up to the arrival
          const hit = site.storeys.some(bt => {
            const q = s.boxes;
            for (let z = Math.floor((q.z0 + 0.01) / UNIT); z * UNIT < q.z1 - 0.01; z++)
              for (let x = Math.floor((q.x0 + 0.01) / UNIT); x * UNIT < q.x1 - 0.01; x++) {
                const id = bt.grid.get(x, z);
                if (id && !(bt === t && id === r.id)) return true;
              }
            return false;
          });
          if (hit || (site.raised && someCell(s.boxes, site.raised))) s.problems.push('stair_blocked');
          const y = site.yard;
          if (
            s.boxes.x0 < y.x0 - 1e-6 ||
            s.boxes.x1 > y.x1 + 1e-6 ||
            s.boxes.z0 < y.z0 - 1e-6 ||
            s.boxes.z1 > y.z1 + 1e-6
          )
            s.problems.push('stair_off_plot');
          const score = s.problems.length * 1000 + rank++;
          if (score < bestScore) {
            best = s;
            bestScore = score;
          }
          if (!s.problems.length) return s;
        }
    }
  return best;
}

export interface InteriorStair {
  kind: 'straight' | 'dogleg' | 'ladder';
  steps: number;
  riser: number;
  tread: number;
  axis: 'x' | 'z';
  hole: Box;
}
const INNER = { riser: 0.199, tread: 0.25, clear: 0.15, ladder: 1.4 };

/**
 * Stair inside the rectangle `r` (units). With `wall` it is one flight hugging that side of a larger room,
 * otherwise it takes the whole stairwell. The floor above gets `hole`.
 */
export function interiorStair(
  r: Rect,
  height: number,
  wall?: { side: Side; pos?: number; width: number },
): InteriorStair {
  const st = flightSteps(height, INNER.riser, INNER.tread);
  const x0 = r.x * UNIT,
    z0 = r.z * UNIT,
    x1 = (r.x + r.w) * UNIT,
    z1 = (r.z + r.d) * UNIT;
  let axis: 'x' | 'z' = r.w >= r.d ? 'x' : 'z';
  // the chosen wall sets the direction unless only the other one has room for the flight
  if (wall) {
    const along = wall.side === 0 || wall.side === 2 ? 'x' : 'z';
    if (
      (along === 'x' ? r.w : r.d) * UNIT - 2 * INNER.clear >=
      Math.min(st.run + 0.2, Math.max(r.w, r.d) * UNIT - 2 * INNER.clear)
    )
      axis = along;
  }
  const len = (axis === 'x' ? r.w : r.d) * UNIT - 2 * INNER.clear,
    wid = (axis === 'x' ? r.d : r.w) * UNIT - 2 * INNER.clear;
  const kind = len >= st.run + 0.2 ? 'straight' : wid >= 1.5 && len >= st.run / 2 + 0.8 ? 'dogleg' : 'ladder';
  let hole: Box = { x0, z0, x1, z1 };
  if (wall) {
    const L = Math.min(len, kind === 'straight' ? st.run + 0.2 : kind === 'dogleg' ? st.run / 2 + 0.8 : INNER.ladder);
    const W = Math.min(wid, kind === 'dogleg' ? 2 * wall.width + 0.1 : wall.width);
    const far = axis === 'x' ? wall.side === 2 : wall.side === 1;
    const a0 = (axis === 'x' ? x0 : z0) + INNER.clear;
    const a = Math.min(Math.max(a0 + (wall.pos ?? 0) * UNIT, a0), a0 + len - L);
    const c = far ? (axis === 'x' ? z1 : x1) - INNER.clear - W : (axis === 'x' ? z0 : x0) + INNER.clear;
    hole = axis === 'x' ? { x0: a, x1: a + L, z0: c, z1: c + W } : { x0: c, x1: c + W, z0: a, z1: a + L };
  }
  return { kind, steps: st.n, riser: st.riser, tread: st.tread, axis, hole };
}
