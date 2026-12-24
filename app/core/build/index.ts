// House -> BuiltModel: three meshes, the list of kit parts and everything that can be tapped.

import { makeContext } from '../context.ts';
import type {
  Box3,
  BuildContext,
  BuildModel,
  BuiltModel,
  Detail,
  KitPlacement,
  PickProxy,
  SectionId,
  SurfaceBuffers,
} from '../contracts.ts';
import { setCm } from '../ground.ts';
import type { House } from '../model.ts';
import { UNIT } from '../model.ts';
import { BuildEnv, sink } from './env.ts';
import { buildInside, ceilings } from './inside.ts';
import { KIT } from './kit.ts';
import { buildRoofs } from './roof.ts';
import { buildShell } from './shell.ts';
import { BASE, buildSite } from './site.ts';

interface Part {
  key: string;
  surface: SurfaceBuffers;
  kit: KitPlacement[];
  picks: PickProxy[];
}
type Parts = Record<SectionId, Part>;
/** full = the first try of a house that turned out too big, so that the next change need not repeat it from scratch */
const cache = new WeakMap<BuiltModel, { parts: Parts; full?: Parts }>();

/** what each section depends on; the same text means the same result */
function keys(h: House, detail: string): Record<SectionId, string> {
  const common = [detail, h.style, h.seed, h.province],
    plan = h.floors.map(f => [
      f.h,
      f.rooms.map(r => [r.id, r.k, r.g, r.x, r.z, r.w, r.d, r.open, r.chamfer, r.top, r.bays]),
    ]);
  // raised ground carries storeys and closes doors and windows
  const sets = h.yard.sets?.length ? h.yard.sets : 0;
  const walls = [common, h.floors, h.roof, h.look, [h.yard.x, h.yard.z, h.yard.w, h.yard.d], sets];
  return {
    shell: JSON.stringify(walls),
    // chimneys look for free wall between the windows
    roof: JSON.stringify([
      common,
      plan,
      h.roof,
      h.look,
      h.floors.map(f => [f.finish, f.tint, f.rooms.map(r => r.faces)]),
      sets,
    ]),
    inside: JSON.stringify([walls, 'inside']),
    // paths lead to doors and stairs, also to those of the upper storeys
    site: JSON.stringify([common, h.floors, h.yard, h.props, h.look, h.roof.cover]),
  };
}

/** triangles a house may have; at detail low it never comes near */
const BUDGET: Record<Detail, number> = { low: Infinity, high: 200_000, fine: 280_000 };

export const buildModel: BuildModel = (house, detail = 'high', previous = null) => {
  const old = previous ? cache.get(previous) : undefined,
    first = assemble(house, detail, old?.full ?? old?.parts, false);
  // the few very big houses are built once more, thriftier; which way a house is built depends on the house alone
  const big = first.model.stats.triangles > BUDGET[detail],
    { model, parts } = big ? assemble(house, detail, old?.parts, true) : first;
  cache.set(model, big ? { parts, full: first.parts } : { parts });
  return model;
};

function assemble(
  house: House,
  detail: Detail,
  old: Parts | undefined,
  thrift: boolean,
): { model: BuiltModel; parts: Parts } {
  const t0 = performance.now(),
    c = makeContext(house, detail),
    key = keys(house, thrift ? 'thrift' : detail),
    env = new BuildEnv(c, thrift);
  const parts = {} as Record<SectionId, Part>;
  const same = (id: SectionId) => (old && old[id].key === key[id] ? old[id] : null);
  // the roof reads the walls, so it needs them again when only the roof changed
  let walls: ReturnType<typeof buildShell> | null = null;
  const make = (id: SectionId, run: (s: ReturnType<typeof sink>) => void, size: number): Part => {
    const s = sink(size);
    run(s);
    return { key: key[id], surface: s.s.finish(), kit: s.kit, picks: s.picks };
  };
  const keepRoof = same('roof');
  parts.shell =
    same('shell') ??
    make(
      'shell',
      s => {
        walls = buildShell(env, s);
      },
      16384,
    );
  if (keepRoof) parts.roof = keepRoof;
  else {
    if (!walls) walls = buildShell(env, sink(16384));
    // about 27 vertices per tile place of 0.22 x 0.33 m
    let plan = 0;
    for (const r of c.roofs) for (const f of r?.faces ?? []) plan += r!.pitch > 0 ? Math.abs(f.area) : 0;
    parts.roof = make(
      'roof',
      s => {
        buildRoofs(env, s, walls!);
        ceilings(env, s);
      },
      Math.round(plan * (c.spec.roof.cover === 'alaturka' ? 430 : 260)) + 12000,
    );
  }
  parts.site =
    same('site') ??
    make(
      'site',
      s => {
        buildSite(env, s);
      },
      16384,
    );

  parts.inside =
    same('inside') ??
    make(
      'inside',
      s => {
        buildInside(env, s);
      },
      4096,
    );

  const kit: KitPlacement[] = [],
    picks: PickProxy[] = [];
  for (const id of ['shell', 'roof', 'site', 'inside'] as const) {
    const from = picks.length; // each section counts its own picks from 0
    for (const k of parts[id].kit) kit.push(k.pick === undefined ? k : { ...k, pick: k.pick + from });
    picks.push(...parts[id].picks);
  }
  const sections = {
    shell: parts.shell.surface,
    roof: parts.roof.surface,
    site: parts.site.surface,
    inside: parts.inside.surface,
  };
  let triangles = 0;
  // the inside is only drawn when the roof is not
  for (const s of [sections.shell, sections.roof, sections.site]) triangles += s.indexCount / 3;
  for (const k of kit) triangles += KIT[k.part]?.tris ?? 0;
  const model: BuiltModel = {
    sections,
    kit,
    picks,
    layout: c.layout,
    spec: c.spec,
    bounds: bounds(c),
    stats: { triangles, kit: kit.length, ms: performance.now() - t0 },
  };
  return { model, parts };
}

function bounds(c: BuildContext): BuiltModel['bounds'] {
  const house: Box3 = { min: [Infinity, 0, Infinity], max: [-Infinity, 0, -Infinity] };
  c.storeys.forEach((t, i) => {
    const g = t.grid,
      roof = c.roofs[i],
      o = c.spec.roof.eave;
    if (!g.nx) return;
    house.min[0] = Math.min(house.min[0], g.x0 * UNIT - o);
    house.min[2] = Math.min(house.min[2], g.z0 * UNIT - o);
    house.max[0] = Math.max(house.max[0], (g.x0 + g.nx) * UNIT + o);
    house.max[2] = Math.max(house.max[2], (g.z0 + g.nz) * UNIT + o);
    let y = c.base[i] + c.height[i],
      r = 0;
    for (const l of roof?.lines ?? []) r = Math.max(r, l.a[1], l.b[1]);
    y += roof ? (roof.pitch > 0 ? r : (c.spec.roof.parapet?.h ?? 0.4)) : 0;
    house.max[1] = Math.max(house.max[1], y + (roof ? 0.6 : 0));
  });
  if (house.min[0] > house.max[0]) {
    house.min = [c.plot.x0, 0, c.plot.z0];
    house.max = [c.plot.x1, 1, c.plot.z1];
  }
  const G = c.ground,
    hill = c.house.yard.sets?.reduce((y, s) => Math.max(y, setCm(c.house, s) / 100 + 0.5), 0) ?? 0,
    plot: Box3 = { min: [G.x0, -BASE, G.z0], max: [G.x1, Math.max(house.max[1], hill), G.z1] };
  return { house, plot };
}
