// The ONE derivation of stairs, doors and windows. Geometry, editor, checker, score and server all use it.
// Pure and deterministic: the only variation comes from house.seed. The steps are in layout/, in this order:
// site (what is there), stairs, drawn (what the user placed), doors, windows.

import type { HouseSpec, Layout, PlanLayout, ScreenWall } from './contracts.ts';
import type { Overhang } from './geo/overhang.ts';
import { sideOpen } from './geo/overhang.ts';
import type { Roof } from './geo/roof.ts';
import type { StoreyTopology } from './geo/topology.ts';
import { planDoors } from './layout/doors.ts';
import { drawnOpenings } from './layout/drawn.ts';
import { startPlan } from './layout/site.ts';
import { planStairs } from './layout/stairs.ts';
import { planWindows } from './layout/windows.ts';
import type { House, Side } from './model.ts';

/** everything that has to be known to place openings; the build context reuses it */
export interface Derived {
  base: number[];
  height: number[];
  thick: number[];
  storeys: StoreyTopology[];
  over: Overhang[];
  roofs: (Roof | null)[];
  layout: Layout;
}

/** open sides of galleries that get a screen of wall instead of posts */
function screenWalls(storeys: readonly StoreyTopology[]): ScreenWall[] {
  const screens: ScreenWall[] = [];
  storeys.forEach((t, storey) => {
    for (const s of t.segments) {
      const id = s.neg || s.pos;
      if ((s.neg && s.pos) || !t.isOpen(id)) continue;
      const side: Side = s.axis === 'x' ? (s.neg ? 2 : 0) : s.neg ? 1 : 3;
      if (!sideOpen(t.rooms.get(id)!, side))
        screens.push({ storey, room: id, side, axis: s.axis, line: s.line, from: s.from, to: s.to });
    }
  });
  return screens;
}

export function derive(house: House, spec: HouseSpec): Derived {
  const plan = startPlan(house, spec);
  const ways = planStairs(plan);
  const custom = drawnOpenings(plan);
  const doors = planDoors(plan, custom, ways);
  const openings = planWindows(plan, [...custom, ...doors]);
  const { base, height, thick, storeys, over, roofs, stairs, inner, problems } = plan;
  return {
    base,
    height,
    thick,
    storeys,
    over,
    roofs,
    layout: { openings, stairs, inner, screens: screenWalls(storeys), problems },
  };
}

export const planLayout: PlanLayout = (house, spec) => derive(house, spec).layout;
