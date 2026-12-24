// House -> BuildContext. The only place that converts plan units and centimetres to metres for the builder.

import type { Box2, MakeContext } from './contracts.ts';
import { openEdges, postFoot } from './geo/overhang.ts';
import { storeyRoof } from './geo/roof.ts';
import { landOf, openGround } from './ground.ts';
import { derive } from './layout.ts';
import { UNIT } from './model.ts';
import { resolveSpec } from './spec.ts';

/** model base around the plot, m; the street runs along the south, a second one may run along one side */
const AROUND = 2.5,
  STREET = 4.5,
  MARGIN = 1;

export const makeContext: MakeContext = (house, detail = 'high', spec = resolveSpec(house)) => {
  const { base, height, thick, storeys, over, roofs, layout } = derive(house, spec);
  roofs[roofs.length - 1] = storeyRoof(spec.roof, house.seed, storeys, roofs.length - 1);
  const land = landOf(house);
  const edges = storeys.map((t, i) => {
    const gaps = layout.stairs.filter(s => s.storey === i && t.isOpen(s.room)).map(s => s.gap);
    gaps.push(...openGround(land, t, base[i]));
    const e = openEdges(t, i, gaps);
    for (const p of e.posts) {
      p.y0 = Math.max(base[postFoot(storeys, i, [p.x, p.z])], Math.min(base[i], land.at(p.x, p.z)));
      p.y1 = base[i] + height[i];
    }
    return e;
  });

  const Y = house.yard;
  const plot: Box2 = { x0: Y.x * UNIT, z0: Y.z * UNIT, x1: (Y.x + Y.w) * UNIT, z1: (Y.z + Y.d) * UNIT };
  const ground: Box2 = {
    x0: plot.x0 - (Y.lane === 3 ? STREET : AROUND),
    z0: plot.z0 - AROUND,
    x1: plot.x1 + (Y.lane === 1 ? STREET : AROUND),
    z1: plot.z1 + STREET,
  };
  const include = (x0: number, z0: number, x1: number, z1: number) => {
    ground.x0 = Math.min(ground.x0, x0 - MARGIN);
    ground.z0 = Math.min(ground.z0, z0 - MARGIN);
    ground.x1 = Math.max(ground.x1, x1 + MARGIN);
    ground.z1 = Math.max(ground.z1, z1 + MARGIN);
  };
  const eave = spec.roof.eave;
  for (const t of storeys) {
    const g = t.grid;
    if (g.nx) include(g.x0 * UNIT - eave, g.z0 * UNIT - eave, (g.x0 + g.nx) * UNIT + eave, (g.z0 + g.nz) * UNIT + eave);
  }
  for (const s of layout.stairs) include(s.boxes.x0, s.boxes.z0, s.boxes.x1, s.boxes.z1);

  return { house, spec, detail, base, height, thick, storeys, layout, over, edges, roofs, plot, ground, land };
};
