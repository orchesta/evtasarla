// Sets by hand: raised pieces of the plot, held by walls of stones. Pure functions like those in edit.ts: House in, new
// House out, null = it does not go there.
import { settle } from './check.ts';
import { extent, isBlank, roomOf } from './edit.ts';
import { gatesFollow } from './gates.ts';
import { floorCm, landOf, SET_MIN, stepsFor } from './ground.ts';
import type { Ground, House, Rect, SetSteps, Side, Terrace } from './model.ts';
import { clamp, LIMITS } from './model.ts';

/** plan units: the size a set arrives with */
export const SET_SIZE: readonly [number, number] = [16, 8];
export { SET_MIN };

/** cm: how high a set is when no floor tells, and how near to a floor it takes that floor's level */
const USUAL = 120,
  SNAP = 15;
export type SetRefusal = 'offPlot' | 'tooSmall' | 'full';

export const setsOf = (h: House): Terrace[] => h.yard.sets ?? [];
const withSets = (h: House, sets: Terrace[]): House => {
  const { sets: _, ...yard } = h.yard;
  return { ...h, yard: sets.length ? { ...yard, sets } : yard };
};
const change = (h: House, index: number, by: Partial<Terrace>): House =>
  withSets(
    h,
    setsOf(h).map((t, i) => (i === index ? { ...t, ...by } : t)),
  );

/** null = a set can lie here */
export function setRefuses(h: House, r: Rect): SetRefusal | null {
  const Y = h.yard;
  if (r.w < SET_MIN || r.d < SET_MIN) return 'tooSmall';
  return r.x < Y.x || r.z < Y.z || r.x + r.w > Y.x + Y.w || r.z + r.d > Y.z + Y.d ? 'offPlot' : null;
}
/** the floor whose level a height in cm means, if one is near; the top of the house is one too: a storey can follow */
export function floorNear(h: House, cm: number): number | undefined {
  for (let n = 1; n <= Math.min(h.floors.length, LIMITS.floors - 1); n++)
    if (Math.abs(floorCm(h, n) - cm) <= SNAP) return n;
  return undefined;
}
/** the lowest upper storey with a room over or beside this piece of land: that is where people want to walk out */
function floorBeside(h: House, r: Rect): number | undefined {
  for (let n = 1; n < h.floors.length; n++)
    if (h.floors[n].rooms.some(q => q.x <= r.x + r.w && q.x + q.w >= r.x && q.z <= r.z + r.d && q.z + q.d >= r.z))
      return n;
  return undefined;
}
/** steps where there is room for them; a set without any is only lower ground's wall */
function withSteps(h: House, index: number): House {
  const s = stepsFor(h, index);
  return s ? change(h, index, { steps: [...(setsOf(h)[index].steps ?? []), s] }) : h;
}

export function addSet(h: House, r: Rect, cm?: number): House | null {
  if (setRefuses(h, r) || setsOf(h).length >= LIMITS.sets) return null;
  const on = cm === undefined ? floorBeside(h, r) : floorNear(h, cm),
    t: Terrace = { x: r.x, z: r.z, w: r.w, d: r.d, h: on ? floorCm(h, on) : (cm ?? USUAL), ...(on ? { on } : {}) };
  const next = withSets(h, [...setsOf(h), t]);
  return settle(withSteps(next, setsOf(h).length));
}
/** a tap on the card: behind the house, else where there is most room */
export function autoSet(h: House): House | null {
  const Y = h.yard,
    e = extent(h),
    [w, d] = SET_SIZE,
    x = clamp(Math.round((e ? e.x + e.w / 2 : Y.x + Y.w / 2) - w / 2), Y.x, Y.x + Y.w - w);
  const spots: Rect[] = [];
  for (let z = Y.z; z + d <= Y.z + Y.d; z += 2)
    for (const at of [x, Y.x, Y.x + Y.w - w]) spots.push({ x: at, z, w, d });
  const busy = [...h.floors.flatMap(f => f.rooms), ...setsOf(h)],
    free = spots.find(r => !busy.some(q => q.x < r.x + r.w && q.x + q.w > r.x && q.z < r.z + r.d && q.z + q.d > r.z));
  return addSet(h, free ?? { x, z: Y.z, w, d });
}
/** a new place or size; steps keep their place along the side as far as it is there */
export function placeSet(h: House, index: number, r: Rect): House | null {
  const t = setsOf(h)[index];
  if (!t || setRefuses(h, r)) return null;
  if (t.x === r.x && t.z === r.z && t.w === r.w && t.d === r.d) return h;
  const steps = t.steps?.map((s): SetSteps => {
    const X = s.side % 2 === 0,
      old = X ? t.w : t.d,
      now = X ? r.w : r.d;
    return { ...s, pos: clamp(Math.round((s.pos * now) / old), 1, Math.max(1, now - 1)) };
  });
  return settle(change(h, index, { x: r.x, z: r.z, w: r.w, d: r.d, ...(steps ? { steps } : {}) }));
}
export function pullSet(h: House, index: number, side: Side, by: number): House | null {
  const t = setsOf(h)[index];
  if (!t) return null;
  const r = { x: t.x, z: t.z, w: t.w, d: t.d };
  if (side === 1) r.w += by;
  else if (side === 2) r.d += by;
  else if (side === 3) {
    r.x -= by;
    r.w += by;
  } else {
    r.z -= by;
    r.d += by;
  }
  return placeSet(h, index, r);
}
/** near the floor of a storey it takes that floor's level, and follows it from then on */
export function setHeight(h: House, index: number, cm: number): House {
  const t = setsOf(h)[index];
  if (!t) return h;
  const on = floorNear(h, cm),
    { on: _, ...own } = t,
    v = clamp(Math.round(cm / 10) * 10, LIMITS.setH[0], LIMITS.setH[1]),
    next: Terrace = on ? { ...own, h: floorCm(h, on), on } : { ...own, h: v };
  return settle(
    withSets(
      h,
      setsOf(h).map((q, i) => (i === index ? next : q)),
    ),
  );
}
export const setTop = (h: House, index: number, top: Ground | null): House => {
  const { top: _, ...t } = setsOf(h)[index];
  return withSets(
    h,
    setsOf(h).map((q, i) => (i === index ? (top ? { ...t, top } : t) : q)),
  );
};
export const removeSet = (h: House, index: number): House =>
  settle(
    withSets(
      h,
      setsOf(h).filter((_, i) => i !== index),
    ),
  );
/** one more flight, or null when there is no side with room for it */
export function addSteps(h: House, index: number): House | null {
  const t = setsOf(h)[index];
  if (!t || (t.steps?.length ?? 0) >= LIMITS.setSteps) return null;
  const n = withSteps(h, index);
  return n === h ? null : settle(n);
}
export function dropSteps(h: House, index: number): House {
  const { steps, ...t } = setsOf(h)[index],
    rest = steps?.slice(0, -1) ?? [];
  return withSets(
    h,
    setsOf(h).map((q, i) => (i === index ? (rest.length ? { ...t, steps: rest } : t) : q)),
  );
}
/** steps that find room just now */
export const stepsSeen = (h: House, index: number): number => landOf(h).flights.filter(f => f.set === index).length;

/** a room of the ground storey becomes earth of the same size, as high as the floor above it */
export function roomToSet(h: House, id: number): House | null {
  const r = roomOf(h, 0, id);
  if (!r || setsOf(h).length >= LIMITS.sets) return null;
  const Y = h.yard,
    x = Math.max(r.x, Y.x),
    z = Math.max(r.z, Y.z),
    at: Rect = { x, z, w: Math.min(r.x + r.w, Y.x + Y.w) - x, d: Math.min(r.z + r.d, Y.z + Y.d) - z };
  if (setRefuses(h, at)) return null;
  const c = structuredClone(h),
    inside = (p: { x: number; z: number }) =>
      p.x > r.x * 2 && p.x < (r.x + r.w) * 2 && p.z > r.z * 2 && p.z < (r.z + r.d) * 2;
  c.floors[0].rooms = c.floors[0].rooms.filter(q => q.id !== id);
  // what stood in the room is not buried with it
  c.props = c.props.filter(p => p.y || !inside(p));
  if (c.gen) c.gen.edited = true;
  return addSet(c, at, floorCm(h, 1));
}

/** Land that rises behind the house in `n` big steps; the plot grows to the back where it is too short for them. */
export function slope(h: House, n: number): House | null {
  const DEEP = 6,
    GAP = 2,
    RISE = 120,
    c = structuredClone(h),
    Y = c.yard,
    e = isBlank(c) ? null : extent(c);
  // up to here everything stays as it is
  const front = e ? e.z - GAP : Y.z + n * DEEP,
    more = Math.max(0, Y.z + n * DEEP - front);
  if (Y.d + more > LIMITS.yardSize[1] || Y.z - more < -LIMITS.coord) return null;
  Y.z -= more;
  Y.d += more;
  gatesFollow(
    Y,
    side => side % 2 === 1,
    pos => pos + more,
  );
  // a second tap makes another slope in the place of the first; sets put there by hand stay
  const own = setsOf(h).filter(s => !(s.x === Y.x && s.z === h.yard.z && s.w === Y.w));
  if (own.length + n > LIMITS.sets) return null;
  Y.sets = [
    ...Array.from({ length: n }, (_, k) => ({
      x: Y.x,
      z: Y.z,
      w: Y.w,
      d: front - k * DEEP - Y.z,
      h: RISE * (k + 1),
    })),
    ...own,
  ];
  let out = c;
  for (let k = 0; k < n; k++) out = withSteps(out, k);
  return settle(out);
}
