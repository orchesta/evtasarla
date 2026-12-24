// Animals that walk about in the yard. Everybody has a round of a few short ways, found once around the place where the
// owner put them, and where they are is a function of the time alone: a film shows the same walk every time.
import type { Box3, BuiltModel, KitPlacement } from '../core/contracts.ts';
import { clamp } from '../core/model.ts';

interface Gait {
  /** metres a second, and metres from home at most */
  speed: number;
  far: number;
  /** half of what it needs to pass, metres */
  wide: number;
  /** metres per double step */
  stride: number;
  /** seconds between two ways */
  rest: readonly [number, number];
}
export const WALKERS: Readonly<Record<string, Gait>> = {
  anm_hen: { speed: 0.3, far: 1.9, wide: 0.15, stride: 0.15, rest: [2.5, 8] },
  anm_rooster: { speed: 0.34, far: 2.2, wide: 0.16, stride: 0.19, rest: [3, 9] },
  anm_dog: { speed: 0.75, far: 3.2, wide: 0.24, stride: 0.55, rest: [4, 11] },
  anm_goat_kid: { speed: 0.55, far: 2.4, wide: 0.18, stride: 0.3, rest: [2, 7] },
  anm_sheep: { speed: 0.32, far: 1.6, wide: 0.27, stride: 0.42, rest: [6, 14] },
};

interface Leg {
  from: number;
  /** seconds of turning, walking, resting */
  turn: number;
  walk: number;
  rest: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** heading before and after */
  a0: number;
  a1: number;
}
export interface Round {
  legs: Leg[];
  total: number;
  gait: Gait;
}
export interface Spot {
  x: number;
  z: number;
  rotY: number;
  /** 0 = stands, else the place in the double step, 0..1 */
  step: number;
}
type Rect = readonly [x0: number, z0: number, x1: number, z1: number];

/** the same dice for the same place */
function dice(x: number, z: number) {
  let s = (Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(z * 100), 19349663)) | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** does the way from a to b touch the rectangle? */
function touches(r: Rect, ax: number, az: number, bx: number, bz: number): boolean {
  let t0 = 0,
    t1 = 1;
  for (const [p, d, lo, hi] of [
    [ax, bx - ax, r[0], r[2]],
    [az, bz - az, r[1], r[3]],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return false;
      continue;
    }
    const u = (lo - p) / d,
      v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 <= t1;
}
const grown = (b: Box3, by: number): Rect => [b.min[0] - by, b.min[2] - by, b.max[0] + by, b.max[2] + by];
const near = (a: number, to: number) => to + Math.PI * 2 * Math.round((a - to) / (Math.PI * 2));

/** a round for the animal k, or null when there is no room */
export function findRound(k: KitPlacement, m: Pick<BuiltModel, 'picks' | 'bounds'>): Round | null {
  const gait = WALKERS[k.part];
  if (!gait) return null;
  // on a set it stays on that set, everywhere else on the yard
  const home = m.picks.find(
    p => p.kind === 'set' && Math.abs(p.box.max[1] - k.y) < 0.1 && touches(grown(p.box, 0), k.x, k.z, k.x, k.z),
  );
  if (!home && k.y > 0.4) return null;
  const y = home ? k.y : 0;
  const { plot } = m.bounds,
    rnd = dice(k.x, k.z),
    walls: Rect[] = [];
  for (let i = 0; i < m.picks.length; i++) {
    const p = m.picks[i];
    if (i === k.pick || p === home || p.kind === 'ground' || p.box.min[1] > y + 0.7 || p.box.max[1] < y + 0.06)
      continue;
    let r = grown(p.box, gait.wide);
    if (touches(r, k.x, k.z, k.x, k.z)) r = grown(p.box, 0); // it was put close to something
    if (touches(r, k.x, k.z, k.x, k.z)) return null;
    walls.push(r);
  }
  const edge = gait.wide + 0.2,
    free = (ax: number, az: number, bx: number, bz: number) => !walls.some(r => touches(r, ax, az, bx, bz));
  const legs: Leg[] = [];
  let x = k.x,
    z = k.z,
    a = k.rotY,
    t = 0;
  const add = (nx: number, nz: number, heading: number, rest: number) => {
    const a1 = near(heading, a),
      walk = Math.hypot(nx - x, nz - z) / gait.speed,
      turn = 0.25 + Math.abs(a1 - a) * 0.28;
    legs.push({ from: t, turn, walk, rest, x0: x, z0: z, x1: nx, z1: nz, a0: a, a1 });
    t += turn + walk + rest;
    x = nx;
    z = nz;
    a = a1;
  };
  const rest = () => gait.rest[0] + (gait.rest[1] - gait.rest[0]) * rnd();
  // stands a moment at home first: everybody at another time
  add(x, z, a, 0.5 + 4 * rnd());
  for (let tries = 0; tries < 60 && legs.length < 7; tries++) {
    // mostly ahead: nobody walks to and fro on the spot
    const to = a + (rnd() + rnd() - 1) * 2.6,
      d = gait.far * (0.25 + 0.75 * rnd()),
      nx = x + Math.sin(to) * d,
      nz = z + Math.cos(to) * d;
    const area = home?.box ?? plot;
    if (nx < area.min[0] + edge || nx > area.max[0] - edge || nz < area.min[2] + edge || nz > area.max[2] - edge)
      continue;
    if (Math.hypot(nx - k.x, nz - k.z) > gait.far || !free(x, z, nx, nz)) continue;
    // every place must have a free way home
    if (!free(nx, nz, k.x, k.z)) continue;
    add(nx, nz, to, rest());
  }
  if (legs.length < 2) return null;
  add(k.x, k.z, Math.atan2(k.x - x, k.z - z), 0.3);
  add(k.x, k.z, k.rotY, rest());
  return { legs, total: t, gait };
}

export function spotAt(r: Round, time: number): Spot {
  const t = ((time % r.total) + r.total) % r.total,
    l = r.legs.findLast(q => q.from <= t) ?? r.legs[0],
    s = t - l.from,
    ease = (v: number) => v * v * (3 - 2 * v),
    k = l.walk > 0 ? clamp((s - l.turn) / l.walk, 0, 1) : 1,
    length = Math.hypot(l.x1 - l.x0, l.z1 - l.z0),
    turning = s < l.turn && Math.abs(l.a1 - l.a0) > 0.05,
    steps = turning ? s * 1.6 : k > 0 && k < 1 ? (k * length) / r.gait.stride : 0;
  return {
    x: l.x0 + (l.x1 - l.x0) * k,
    z: l.z0 + (l.z1 - l.z0) * k,
    rotY: l.a0 + (l.a1 - l.a0) * ease(clamp(s / l.turn, 0, 1)),
    step: steps ? 0.02 + 0.96 * (steps % 1) : 0,
  };
}
