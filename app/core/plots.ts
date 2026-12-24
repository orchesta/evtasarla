// The piece of land a new house gets: how much room is left round it, whether the ground rises behind it, and which streets pass by.

import { floorCm, stepsFor } from './ground.ts';
import type { Floor, House, PlanId, PlotId, Room, StyleId, Terrace } from './model.ts';
import { clamp, LIMITS } from './model.ts';

/** what the settlements of a tradition look like: hill villages, tight old towns, wide steppe */
const LAND: Record<StyleId, Partial<Record<PlotId, number>>> = {
  ege: { duz: 5, yamac: 2, dar: 2, kose: 3 },
  safranbolu: { duz: 4, yamac: 3, dar: 2, kose: 3 },
  marmara: { duz: 5, yamac: 1, dar: 2, kose: 3 },
  karadeniz: { duz: 4, yamac: 6 },
  konya: { duz: 6, dar: 1, kose: 3 },
  kapadokya: { duz: 4, yamac: 4, kose: 2 },
  dogu: { duz: 5, yamac: 3, kose: 2 },
  mardin: { duz: 3, yamac: 4, dar: 1, kose: 2 },
  diyarbakir: { duz: 4, dar: 3, kose: 4 },
  akdeniz: { duz: 4, yamac: 4, dar: 1, kose: 2 },
  antep: { duz: 4, yamac: 1, dar: 2, kose: 3 },
};
export const plotsOf = (style: StyleId) => LAND[style];

interface Dice {
  int(lo: number, hi: number): number;
  chance(p: number): boolean;
}
export interface PlotPlan {
  w: number;
  d: number;
  lane?: 1 | 3;
}

/** room round the house, half metres. Moves the rooms into the plot. */
export function placeOnPlot(
  floors: Floor[],
  kind: PlotId,
  plan: PlanId,
  /** half metres: the usual width of a yard here, and whether its wall is a high one */
  usual: { width: number; high: boolean },
  /** the side of the second street on a corner */
  corner: 1 | 3,
  r: Dice,
): PlotPlan {
  const rooms = floors.flatMap(f => f.rooms),
    x0 = Math.min(...rooms.map(q => q.x)),
    z0 = Math.min(...rooms.map(q => q.z)),
    width = Math.max(...rooms.map(q => q.x + q.w)) - x0,
    depth = Math.max(...rooms.map(q => q.z + q.d)) - z0;
  const court = plan === 'avlulu',
    wide = r.chance(0.5),
    // a low house gets a smaller yard, or it drowns in it
    small = floors.length === 1 ? 1 : 0;
  let west = r.int(4, 6) - small + (wide ? r.int(2, 5) : 0),
    east = r.int(4, 6) - small + (wide ? 0 : r.int(2, 5));
  if (court) {
    west = r.int(3, 5);
    east = r.int(3, 6);
  }
  // and a high courtyard wall hides what stands close behind it
  let north = court ? r.int(3, 4) : r.int(4, 6),
    south = r.int(court ? 10 : 11, court ? 13 : 15) - 2 * small + (usual.high ? 3 : 0),
    least = usual.width;
  let lane: 1 | 3 | undefined;
  if (kind === 'yamac') north = r.int(8, 11);
  else if (kind === 'dar') {
    // neighbours on both sides: the yard lies in front and behind
    west = r.int(1, 2);
    east = r.int(1, 2);
    north = r.int(6, 9);
    south -= 2;
    least = 0;
  } else if (kind === 'kose') {
    // the house stands near the corner and shows two faces to the streets
    lane = corner;
    const near = r.int(1, 3),
      far = r.int(7, 11);
    west = lane === 3 ? near : far;
    east = lane === 3 ? far : near;
    south -= r.int(3, 5);
  }
  const free = width + west + east,
    w = clamp(free, Math.max(LIMITS.yardSize[0], least), LIMITS.yardSize[1]),
    d = clamp(depth + north + south, 26, LIMITS.yardSize[1]);
  // what the usual width adds goes to both sides, on a corner all of it to the far one
  const dx = west - x0 + (lane === 3 ? 0 : lane === 1 ? w - free : Math.floor((w - free) / 2)),
    dz = north - z0;
  for (const q of rooms) {
    q.x += dx;
    q.z += dz;
  }
  return { w, d, ...(lane ? { lane } : {}) };
}

/** the hillside behind the house: earth up to the floor of the first storey against its back, and a step higher behind that */
export function hillside(h: House, r: Dice): Terrace[] {
  const Y = h.yard,
    ground: Room[] = h.floors[0].rooms,
    back = Math.min(...ground.map(q => q.z)),
    front = Math.max(...ground.map(q => q.z + q.d));
  const two = h.floors.length > 1,
    first = two ? floorCm(h, 1) : r.int(6, 9) * 10,
    // how far the earth reaches along the sides of the house
    reach = two ? r.int(2, Math.max(3, Math.floor((front - back) * 0.5))) : -2;
  const sets: Terrace[] = [{ x: Y.x, z: Y.z, w: Y.w, d: back + reach - Y.z, h: first, ...(two ? { on: 1 } : {}) }];
  if (r.chance(0.6)) sets.push({ x: Y.x, z: Y.z, w: Y.w, d: r.int(3, 4), h: first + r.int(8, 12) * 10 });
  return sets;
}
/** the same land with steps up to every level that has room for them */
export function withStairs(h: House): House {
  let out = h;
  for (let i = 0; i < (h.yard.sets?.length ?? 0); i++) {
    const s = stepsFor(out, i);
    if (s)
      out = {
        ...out,
        yard: { ...out.yard, sets: out.yard.sets!.map((t, k) => (k === i ? { ...t, steps: [s] } : t)) },
      };
  }
  return out;
}
