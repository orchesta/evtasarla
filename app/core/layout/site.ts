// What the planner starts from: floors, walls, lower roofs and overhangs of the house, and the questions every step asks
// about a stretch of wall. The steps share one Plan and add to its stairs, inner stairs, holes and problems.
import type { HouseSpec, Layout } from '../contracts.ts';
import type { End, Wall } from '../geo/openings.ts';
import { wallPieces } from '../geo/openings.ts';
import type { Overhang } from '../geo/overhang.ts';
import { overhang } from '../geo/overhang.ts';
import { storeyRoof } from '../geo/roof.ts';
import type { Box, Stair } from '../geo/stairs.ts';
import { STAIR, stairHeightAt } from '../geo/stairs.ts';
import { OUTER_FACE, storeyTopology } from '../geo/topology.ts';
import { bears, FLUSH, landOf } from '../ground.ts';
import type { FaceSpec, House, Problem, Room, RoomKind, Side } from '../model.ts';
import { UNIT } from '../model.ts';

/** rooms at the end of the way: nobody expects a grand door there */
export const LEAF: ReadonlySet<RoomKind> = new Set<RoomKind>(['hela', 'kiler', 'samanlik', 'ahir', 'tandir']);
export const cm = (v: number) => Math.round(v * 1000) / 1000;
export const outSign = (side: Side) => (side === 1 || side === 2 ? 1 : -1);
export const faceMode = (r: Room | undefined, side: Side): FaceSpec['mode'] => r?.faces?.[side]?.mode ?? 'auto';
export const area = (r: Room) => r.w * r.d;

export type Plan = ReturnType<typeof startPlan>;
export function startPlan(house: House, spec: HouseSpec) {
  const height = house.floors.map(f => f.h / 100),
    base: number[] = [];
  let y = 0;
  for (const h of height) {
    base.push(y);
    y = cm(y + h);
  }
  const thick = spec.storeys.map(s => s.thickness);
  const storeys = house.floors.map((f, i) => storeyTopology(f, thick[i]));
  const n = storeys.length,
    land = landOf(house);
  const over: Overhang[] = storeys.map((t, i) =>
    i
      ? overhang(storeys[i - 1], t, i, land.flat ? undefined : (x, z) => bears(land, x, z, base[i]))
      : { soffits: [], brackets: [], posts: [] },
  );
  // only roofs below another storey matter here; nothing looks down on the top one, so the context adds it
  const roofs = storeys.map((_, i) => (i < n - 1 ? storeyRoof(spec.roof, house.seed, storeys, i) : null));
  const walls = storeys.map(wallPieces);
  const problems: Problem[] = storeys.flatMap((t, storey) => t.problems.map(p => ({ ...p, storey })));
  roofs.forEach((r, storey) => {
    if (r && r.uncovered > 0.01) problems.push({ code: 'roof_flat_patch', storey });
  });
  const Y = house.yard;
  const yard: Box = { x0: Y.x * UNIT, z0: Y.z * UNIT, x1: (Y.x + Y.w) * UNIT, z1: (Y.z + Y.d) * UNIT };
  const report = (p: Problem) => {
    if (!problems.some(q => q.code === p.code && q.storey === p.storey && q.room === p.room)) problems.push(p);
  };

  // ---------------- where a wall is
  const onPlotEdge = (w: Wall) =>
    w.face === 0
      ? w.line <= Y.z
      : w.face === 2
        ? w.line >= Y.z + Y.d
        : w.face === 3
          ? w.line <= Y.x
          : w.line >= Y.x + Y.w;
  const onStreet = (w: Wall, c: number) => {
    if (w.face === Y.lane) return Math.abs(w.line - (w.face === 1 ? Y.x + Y.w : Y.x)) <= 4;
    if (w.face !== 2) return false;
    if (w.line >= Y.z + Y.d - 1) return true;
    const x = Math.floor(c / UNIT);
    for (const t of [storeys[0], storeys[w.storey]])
      for (let z = w.line; z < t.grid.z0 + t.grid.nz; z++) if (t.grid.get(x, z)) return false;
    return true;
  };

  // ---------------- what is in the way
  const stairs: Stair[] = [];
  const inner: Layout['inner'] = [];
  /** holes of stairs that only take part of a room: no door may open into them */
  const holes: { storey: number; hole: Box }[] = [];
  const stairBlocks = (w: Wall, a: number, b: number, sill: number, top: number, door: boolean): boolean => {
    for (const s of stairs) {
      if (w.storey >= s.storey) continue;
      const q = s.boxes,
        along = w.axis === 'x';
      const plane = w.line * UNIT + outSign(w.face) * OUTER_FACE;
      const p0 = along ? q.z0 : q.x0,
        p1 = along ? q.z1 : q.x1;
      const near = outSign(w.face) > 0 ? p1 > plane - 0.1 && p0 < plane + 0.9 : p0 < plane + 0.1 && p1 > plane - 0.9;
      const u0 = Math.max(a - 0.1, along ? q.x0 : q.z0),
        u1 = Math.min(b + 0.1, along ? q.x1 : q.z1);
      if (!near || u1 - u0 < 0.01) continue;
      const foot = base[s.storey] - s.height - base[w.storey];
      // only a flight along this very wall has a slope seen from it
      const sloped = s.mode === 'along' && (s.side === 0 || s.side === 2) === along;
      for (let k = 0; k <= 8; k++) {
        const h = foot + (sloped ? stairHeightAt(s, u0 + ((u1 - u0) * k) / 8) : s.height);
        if (h > (door ? 0.05 : sill - 0.05) && h - STAIR.slab < top) return true;
      }
    }
    if (door)
      for (const { storey, hole } of holes) {
        if (w.storey !== storey && w.storey !== storey + 1) continue;
        const along = w.axis === 'x',
          plane = w.line * UNIT;
        if ((along ? hole.z0 : hole.x0) - plane > 0.7 || plane - (along ? hole.z1 : hole.x1) > 0.7) continue;
        if (Math.min(b, along ? hole.x1 : hole.z1) - Math.max(a, along ? hole.x0 : hole.z0) > 0.05) return true;
      }
    return false;
  };
  /** brackets that carry the storey above and reach down over the top of this stretch of wall */
  const bracketsOver = (w: Wall, a: number, b: number, top: number) =>
    (over[w.storey + 1]?.brackets ?? []).filter(k => {
      if (top <= height[w.storey] - (k.depth >= 0.75 ? 0.95 : 0.5)) return false;
      const along = w.axis === 'x';
      if (Math.abs((along ? k.z : k.x) - w.line * UNIT) > 0.01 || (along ? k.dir[1] : k.dir[0]) * outSign(w.face) <= 0)
        return false;
      const u = along ? k.x : k.z;
      return u > a - 0.09 && u < b + 0.09;
    });
  /** height above this floor that lower roofs reach in front of the wall */
  const roofUnder = (w: Wall, a: number, b: number): number => {
    let top = -Infinity;
    const p = w.line * UNIT + outSign(w.face) * (OUTER_FACE + 0.02);
    for (let i = 0; i < w.storey; i++) {
      const r = roofs[i];
      if (!r) continue;
      for (const u of [a, (a + b) / 2, b]) {
        const y = w.axis === 'x' ? r.y(u, p) : r.y(p, u);
        if (!Number.isNaN(y)) top = Math.max(top, y + base[i] + height[i] - base[w.storey]);
      }
    }
    return top;
  };

  /** lowest and highest ground in front of a stretch of outside wall, m above this floor */
  const earth = (w: Wall, a: number, b: number): readonly [number, number] => {
    if (land.flat) return [-base[w.storey], -base[w.storey]];
    const v = outSign(w.face) > 0 ? w.line : w.line - 1;
    let lo = Infinity,
      hi = -Infinity;
    for (let u = Math.floor(a / UNIT + 1e-6); u < Math.ceil(b / UNIT - 1e-6); u++) {
      const y = (w.axis === 'x' ? land.cell(u, v) : land.cell(v, u)) / 100 - base[w.storey];
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return [lo, hi];
  };
  /** can one step out of a door here? */
  const levelOutside = (w: Wall, a: number, b: number) => {
    const [lo, hi] = earth(w, a, b);
    return lo >= -FLUSH && hi <= FLUSH;
  };
  /** what lies in front of the wall, a lower roof or a hillside; m above this floor */
  const under = (w: Wall, a: number, b: number) =>
    Math.max(w.storey ? roofUnder(w, a, b) : -Infinity, land.flat ? -Infinity : earth(w, a, b)[1]);

  // ---------------- clearances
  const clearance = (end: End, storey: number, corner: number, pier: number) =>
    end === 'corner'
      ? Math.max(corner, thick[storey] - 0.08)
      : end === 'nook'
        ? Math.max(corner, 0.2)
        : end === 'joint'
          ? Math.max(0.28, thick[storey] - 0.12, Math.min(corner, pier / 2 + 0.1))
          : Math.max(0.1, pier / 2);

  return {
    house,
    spec,
    base,
    height,
    thick,
    storeys,
    over,
    roofs,
    walls,
    yard,
    land,
    stairs,
    inner,
    holes,
    problems,
    report,
    onPlotEdge,
    onStreet,
    stairBlocks,
    bracketsOver,
    roofUnder,
    under,
    levelOutside,
    clearance,
  };
}
