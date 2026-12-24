// Where things may stand. One rule set for the checker, the generator and "add one more".
// Plan coordinates of props are in PROP_UNIT steps; everything here works in metres.
// Conventions shared with the yard builder (build/site.ts): the gate is centred `gate.pos` half metres from the W (N)
// end of its side; a yard wall reaches 0.15 m out of the plot and the rest of its thickness in.

import kitFile from '../data/kit.json' with { type: 'json' };
import type { HouseSpec, Layout } from './contracts.ts';
import { fixGates } from './gates.ts';
import { cellRects, openEdges, postFoot } from './geo/overhang.ts';
import type { StoreyTopology } from './geo/topology.ts';
import { bears, FLUSH, fixSets, type Land, landOf, openGround } from './ground.ts';
import { derive } from './layout.ts';
import type { Gate, House, Prop, Side } from './model.ts';
import { isOpen, LIFT, PROP_UNIT, UNIT } from './model.ts';
import { resolveSpec } from './spec.ts';

export interface PartInfo {
  category: string;
  size: number[];
  pivot: string;
  place?: string;
  porch?: boolean;
  flat?: boolean;
  trunk?: number;
}
export const PARTS = (kitFile as unknown as { parts: Record<string, PartInfo> }).parts;
const PROP_ID = /^(crt_|anm_|int_|roof_stork_nest$)/;
/** can this kit part be put into a house as a prop? */
export const isProp = (k: string) => Object.hasOwn(PARTS, k) && PROP_ID.test(k);

export type CheckCode =
  | 'prop_unknown'
  | 'prop_off_plot'
  | 'prop_in_wall'
  | 'prop_in_air'
  | 'prop_on_stair'
  | 'prop_on_path'
  | 'prop_overlap'
  | 'prop_off_wall'
  | 'bay_hidden'
  | 'storey_in_air';
export interface CheckProblem {
  code: CheckCode;
  prop?: number;
  storey?: number;
  room?: number;
}

export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
/** a rectangle turned by the prop's rotation: centre, half sizes, and the direction of its local x */
export interface Shape {
  x: number;
  z: number;
  hx: number;
  hz: number;
  c: number;
  s: number;
}
interface Item {
  k: string;
  y: number;
  info: PartInfo;
  shape: Shape;
}
/** a free stretch of wall face: a..b along the face, at distance `at` across; things face `r` */
export interface WallRun {
  storey: number;
  axis: 'x' | 'z';
  at: number;
  a: number;
  b: number;
  r: number;
  yard: boolean;
}

export interface Site {
  house: House;
  spec: HouseSpec;
  layout: Layout;
  storeys: StoreyTopology[];
  base: number[];
  plot: Box;
  inset: number;
  /** per storey: walls and posts */
  walls: Box[][];
  /** per storey: doors, stairs and the gate keep these clear */
  keep: { box: Box; code: CheckCode }[][];
  /** everything under a roof or above, including the eaves: tree crowns stay out */
  roofs: Box[];
  /** floors that hang over the yard: nothing taller than `h` goes under them */
  high: { box: Box; h: number }[];
  /** how high the ground is */
  land: Land;
  /** the walls of stones that hold the sets: things may lean on them, not stand in them */
  banks: Box[];
  /** where people walk from the gate to the doors and stairs */
  path: Box[];
  items: Item[];
}

const box = (x0: number, z0: number, x1: number, z1: number): Box => ({
  x0: Math.min(x0, x1),
  z0: Math.min(z0, z1),
  x1: Math.max(x0, x1),
  z1: Math.max(z0, z1),
});
/** box given along a wall (u0..u1) and across it (p0..p1) */
const wbox = (axis: 'x' | 'z', u0: number, u1: number, p0: number, p1: number) =>
  axis === 'x' ? box(u0, p0, u1, p1) : box(p0, u0, p1, u1);
const grow = (b: Box, m: number): Box => ({ x0: b.x0 - m, z0: b.z0 - m, x1: b.x1 + m, z1: b.z1 + m });
export const hits = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

/** separating axis test between two turned rectangles */
export function overlaps(a: Shape, b: Shape): boolean {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  for (const q of [a, b])
    for (const [ux, uz] of [
      [q.c, -q.s],
      [q.s, q.c],
    ]) {
      const reach = (p: Shape) => p.hx * Math.abs(p.c * ux - p.s * uz) + p.hz * Math.abs(p.s * ux + p.c * uz);
      if (Math.abs(dx * ux + dz * uz) >= reach(a) + reach(b) - 1e-6) return false;
    }
  return true;
}
const ofBox = (b: Box): Shape => ({
  x: (b.x0 + b.x1) / 2,
  z: (b.z0 + b.z1) / 2,
  hx: (b.x1 - b.x0) / 2,
  hz: (b.z1 - b.z0) / 2,
  c: 1,
  s: 0,
});
const touches = (s: Shape, b: Box) => {
  const r = s.hx + s.hz;
  return s.x + r > b.x0 && s.x - r < b.x1 && s.z + r > b.z0 && s.z - r < b.z1 && overlaps(s, ofBox(b));
};
export function corners(s: Shape): [number, number][] {
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => [s.x + i * s.hx * s.c + j * s.hz * s.s, s.z - i * s.hx * s.s + j * s.hz * s.c]);
}

export const isTree = (info: PartInfo) => info.category === 'tree';
/** ground a prop takes: a tree only its trunk, a wall piece starts at the wall */
export function footprint(p: Prop): Shape {
  const info = PARTS[p.k],
    a = (p.r * Math.PI) / 12,
    c = Math.cos(a),
    s = Math.sin(a);
  let [w, , d] = info.size;
  if (isTree(info)) w = d = Math.max(0.5, info.trunk ?? 0.5);
  const off = info.pivot === 'wall' ? d / 2 : 0;
  return { x: p.x * PROP_UNIT + off * s, z: p.z * PROP_UNIT + off * c, hx: w / 2 - 0.02, hz: d / 2 - 0.02, c, s };
}
/** the whole crown of a tree */
export function crown(k: string, x: number, z: number): Box {
  const [w, , d] = PARTS[k].size,
    r = Math.max(w, d) / 2;
  return { x0: x - r, z0: z - r, x1: x + r, z1: z + r };
}

const sideDir: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
export const FACE_R: readonly number[] = [12, 6, 0, 18];

export function makeSite(house: House, spec = resolveSpec(house), derived = derive(house, spec)): Site {
  const { storeys, base, over, layout } = derived;
  const Y = house.yard,
    land = landOf(house);
  const plot = box(Y.x * UNIT, Y.z * UNIT, (Y.x + Y.w) * UNIT, (Y.z + Y.d) * UNIT);
  const walls: Box[][] = storeys.map(() => []),
    keep: Site['keep'] = storeys.map(() => []);
  const post = (i: number, x: number, z: number) => walls[i].push(box(x - 0.11, z - 0.11, x + 0.11, z + 0.11));

  storeys.forEach((t, i) => {
    const t0 = spec.storeys[i].thickness;
    for (const g of t.segments) {
      const no = !g.neg || t.isOpen(g.neg),
        po = !g.pos || t.isOpen(g.pos);
      if (no && po) continue;
      const line = g.line * UNIT;
      const [p0, p1] = no
        ? [line - 0.15, line + t0 - 0.15]
        : po
          ? [line - t0 + 0.15, line + 0.15]
          : [line - 0.1, line + 0.1];
      walls[i].push(wbox(g.axis, g.from * UNIT - 0.1, g.to * UNIT + 0.1, p0, p1));
    }
    for (const g of layout.screens)
      if (g.storey === i) {
        const out = g.side === 1 || g.side === 2 ? 1 : -1,
          line = g.line * UNIT + out * 0.15;
        walls[i].push(wbox(g.axis, g.from * UNIT, g.to * UNIT, line, line - out * 0.25));
      }
    const gaps = layout.stairs.filter(s => s.storey === i && t.isOpen(s.room)).map(s => s.gap);
    gaps.push(...openGround(land, t, base[i]));
    for (const p of openEdges(t, i, gaps).posts)
      for (let k = postFoot(storeys, i, [p.x, p.z]); k <= i; k++) post(k, p.x, p.z);
    if (i) for (const p of over[i].posts) for (let k = 0; k < i; k++) post(k, p.x, p.z);
  });

  for (const o of layout.openings)
    if (o.k === 'd') {
      const line = o.line * UNIT;
      keep[o.storey].push({
        box: wbox(o.axis, o.c - o.w / 2, o.c + o.w / 2, line - 0.85, line + 0.85),
        code: 'prop_on_path',
      });
    }
  for (const s of layout.stairs) {
    const q = s.boxes,
      along = s.side === 0 || s.side === 2,
      [dx, dz] = sideDir[s.side];
    const sign = dx + dz,
      line = s.gap.line * UNIT;
    let foot: Box;
    if (s.mode === 'along')
      foot = wbox(
        along ? 'x' : 'z',
        s.dir > 0 ? s.to : s.from - 0.9,
        s.dir > 0 ? s.to + 0.9 : s.from,
        along ? q.z0 : q.x0,
        along ? q.z1 : q.x1,
      );
    else {
      const far = sign > 0 ? (along ? q.z1 : q.x1) : along ? q.z0 : q.x0;
      foot = wbox(along ? 'x' : 'z', s.from, s.to, far, far + sign * 0.9);
    }
    for (let k = 0; k < Math.max(1, s.storey); k++) keep[k].push({ box: q, code: 'prop_on_stair' });
    keep[0].push({ box: foot, code: 'prop_on_stair' });
    keep[s.storey].push({
      box: wbox(along ? 'x' : 'z', s.gap.from, s.gap.to, line, line - sign * 1.0),
      code: 'prop_on_stair',
    });
  }
  for (const f of land.flights) {
    const at = (c: readonly [number, number]) =>
      box((c[0] - 0.5) * UNIT, (c[1] - 0.5) * UNIT, (c[0] + 1.5) * UNIT, (c[1] + 1.5) * UNIT);
    keep[0].push({ box: f.stair.boxes, code: 'prop_on_stair' });
    for (const c of [f.foot, f.head]) keep[0].push({ box: at(c), code: 'prop_on_stair' });
  }
  for (const s of layout.inner)
    for (const k of [s.storey, s.storey + 1]) keep[k].push({ box: s.hole, code: 'prop_on_stair' });

  for (const g of gateMouths(house, spec)) keep[0].push({ box: g.box, code: 'prop_on_path' });

  const union = new Set<string>(),
    high: Site['high'] = [];
  storeys.forEach((t, i) => {
    const g = t.grid,
      // by the height of the ground under the floor
      hang = new Map<number, Set<string>>();
    for (let z = g.z0; z < g.z0 + g.nz; z++)
      for (let x = g.x0; x < g.x0 + g.nx; x++)
        if (g.get(x, z)) {
          union.add(`${x},${z}`);
          if (i && !storeys[0].grid.get(x, z)) {
            const y = land.cell(x, z),
              s = hang.get(y);
            if (s) s.add(`${x},${z}`);
            else hang.set(y, new Set([`${x},${z}`]));
          }
        }
    for (const [y, cells] of hang)
      for (const r of cellRects(cells))
        high.push({
          box: box(r.x * UNIT, r.z * UNIT, (r.x + r.w) * UNIT, (r.z + r.d) * UNIT),
          // nothing at all fits where the floor lies on the earth
          h: y ? base[i] - y / 100 - 0.25 : base[i] - 0.25,
        });
  });
  const eave = spec.roof.eave + 0.05;
  const roofs = cellRects(union).map(r =>
    grow(box(r.x * UNIT, r.z * UNIT, (r.x + r.w) * UNIT, (r.z + r.d) * UNIT), eave),
  );
  for (const s of layout.stairs) roofs.push(s.boxes);

  const site: Site = {
    house,
    spec,
    layout,
    storeys,
    base,
    plot,
    inset: spec.yard.wall ? Math.max(0.1, spec.yard.wall.thick - 0.1) : spec.yard.fence ? 0.2 : 0.05,
    walls,
    keep,
    roofs,
    high,
    land,
    banks: banksOf(house, land),
    path: [],
    items: [],
  };
  site.path = walk(site).path;
  return site;
}

/** the walls of the sets, on the side of the lower ground */
function banksOf(house: House, land: Land): Box[] {
  const out: Box[] = [],
    Y = house.yard;
  if (land.flat) return out;
  const cells = (side: Side) => {
    const [dx, dz] = sideDir[side],
      set = new Set<string>();
    for (let z = Y.z; z < Y.z + Y.d; z++)
      for (let x = Y.x; x < Y.x + Y.w; x++)
        if (land.cell(x + dx, z + dz) > land.cell(x, z) + 100 * FLUSH) set.add(`${x},${z}`);
    return cellRects(set);
  };
  for (const side of [0, 1, 2, 3] as Side[])
    for (const r of cells(side)) {
      const x0 = r.x * UNIT,
        z0 = r.z * UNIT,
        x1 = x0 + r.w * UNIT,
        z1 = z0 + r.d * UNIT;
      // a rectangle of cells may be several deep where steps are narrow: every row has its wall
      if (side % 2)
        for (let k = 0; k < r.w; k++) {
          const at = side === 1 ? x0 + (k + 1) * UNIT : x0 + k * UNIT;
          out.push(box(at, z0, at + (side === 1 ? -0.15 : 0.15), z1));
        }
      else
        for (let k = 0; k < r.d; k++) {
          const at = side === 2 ? z0 + (k + 1) * UNIT : z0 + k * UNIT;
          out.push(box(x0, at, x1, at + (side === 2 ? -0.15 : 0.15)));
        }
    }
  return out;
}

/** the strip just inside the gate, and the point where the path starts */
export function gateMouth(
  house: House,
  spec: HouseSpec,
  g: Pick<Gate, 'side' | 'pos'> = house.yard.gate,
  w = spec.yard.gate?.w ?? 2,
) {
  const Y = house.yard,
    along: 'x' | 'z' = g.side === 0 || g.side === 2 ? 'x' : 'z';
  const u0 = (along === 'x' ? Y.x : Y.z) * UNIT + g.pos * UNIT - w / 2;
  const edge = [Y.z, Y.x + Y.w, Y.z + Y.d, Y.x][g.side] * UNIT,
    sign = g.side === 1 || g.side === 2 ? 1 : -1;
  const c = u0 + w / 2;
  return {
    box: wbox(along, u0, u0 + w, edge, edge - sign * 1.2),
    axis: along,
    a: u0,
    b: u0 + w,
    edge,
    sign,
    start: (along === 'x' ? [c, edge - sign * 0.6] : [edge - sign * 0.6, c]) as [number, number],
  };
}

/** the same for every gate; a yard without gates still has the way in at the place of the first */
export const gateMouths = (house: House, spec: HouseSpec) => [
  gateMouth(house, spec),
  ...spec.yard.gates.filter(g => g.index).map(g => gateMouth(house, spec, g, g.w)),
];

/** would a gate centred at `pos` (half metres along the street side) stand right before a door of the house? */
export function facesDoor(layout: Layout, yard: House['yard'], pos: number): boolean {
  const x = (yard.x + pos) * UNIT;
  return (
    yard.gate.side === 2 &&
    layout.openings.some(o => o.k === 'd' && o.storey === 0 && o.other === 0 && o.face === 2 && Math.abs(o.c - x) < 1.5)
  );
}
/** the position nearest to `want` that keeps `half` from both ends of the street side and is not in front of a door */
export function gateSpot(layout: Layout, yard: House['yard'], want: number, half: number): number {
  const all = Array.from({ length: Math.max(1, yard.w - 2 * half + 1) }, (_, i) => half + i).sort(
    (a, b) => Math.abs(a - want) - Math.abs(b - want),
  );
  return all.find(p => !facesDoor(layout, yard, p)) ?? all[0];
}

/** breadth first walk over half metre cells from the gate to every door and stair foot */
function walk(site: Site, block: Shape[] = []) {
  const { house, spec, layout } = site,
    Y = house.yard,
    t = site.storeys[0];
  const W = Y.w,
    D = Y.d,
    id = (x: number, z: number) => (z - Y.z) * W + (x - Y.x);
  const solid = new Uint8Array(W * D),
    { land } = site;
  /** a closed room upstairs that stands on this cell */
  const upstairs = (x: number, z: number) =>
    site.storeys.some((q, i) => {
      const r = i && q.grid.get(x, z);
      return !!r && !q.isOpen(r) && Math.abs(land.cell(x, z) / 100 - site.base[i]) < 0.6;
    });
  for (let z = Y.z; z < Y.z + D; z++)
    for (let x = Y.x; x < Y.x + W; x++) {
      const r = t.grid.get(x, z),
        cx = (x + 0.5) * UNIT,
        cz = (z + 0.5) * UNIT,
        cell = box(cx - 0.1, cz - 0.1, cx + 0.1, cz + 0.1);
      if (
        (r && !t.isOpen(r)) ||
        layout.stairs.some(s => hits(cell, s.boxes)) ||
        block.some(b => touches(b, cell)) ||
        (!land.flat && (upstairs(x, z) || land.flights.some(f => hits(cell, f.stair.boxes))))
      )
        solid[id(x, z)] = 1;
    }
  const cellOf = (p: [number, number]) => {
    const x = Math.min(Math.max(Math.floor(p[0] / UNIT), Y.x), Y.x + W - 1),
      z = Math.min(Math.max(Math.floor(p[1] / UNIT), Y.z), Y.z + D - 1);
    return id(x, z);
  };
  const from = new Int32Array(W * D).fill(-1),
    start = cellOf(gateMouth(house, spec).start),
    queue = [start];
  from[start] = start;
  // steps lead from one level to the next, nothing else does
  const leaps = land.flights.flatMap((f): [number, number][] => [
      [id(...f.foot), id(...f.head)],
      [id(...f.head), id(...f.foot)],
    ]),
    level = (x: number, z: number) => land.cell(x + Y.x, z + Y.z);
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h],
      x = k % W,
      z = (k - x) / W;
    for (const [dx, dz] of sideDir) {
      const i = x + dx,
        j = z + dz,
        n = j * W + i;
      if (i < 0 || j < 0 || i >= W || j >= D || from[n] >= 0 || solid[n]) continue;
      if (!land.flat && Math.abs(level(i, j) - level(x, z)) > 100 * FLUSH) continue;
      from[n] = k;
      queue.push(n);
    }
    for (const [a, n] of leaps)
      if (a === k && from[n] < 0 && !solid[n]) {
        from[n] = k;
        queue.push(n);
      }
  }
  const targets: [number, number][] = [];
  for (const o of layout.openings)
    if (o.k === 'd' && (o.storey === 0 || !land.flat) && (o.other === 0 || (!o.storey && t.isOpen(o.other)))) {
      const sign = o.face === 1 || o.face === 2 ? 1 : -1,
        p = o.line * UNIT + sign * 0.5,
        q: [number, number] = o.axis === 'x' ? [o.c, p] : [p, o.c];
      // a door upstairs counts when the ground reaches up to it
      if (!o.storey || Math.abs(land.at(...q) - site.base[o.storey]) <= FLUSH) targets.push(q);
    }
  for (const k of site.keep[0])
    if (k.code === 'prop_on_stair' && k.box.x1 - k.box.x0 < 1.45 && k.box.z1 - k.box.z0 < 1.45)
      targets.push([(k.box.x0 + k.box.x1) / 2, (k.box.z0 + k.box.z1) / 2]);
  const reached: boolean[] = [],
    used = new Set<number>();
  for (const p of targets) {
    let k = cellOf(p);
    reached.push(from[k] >= 0);
    if (from[k] < 0) continue;
    while (k !== start) {
      used.add(k);
      k = from[k];
    }
  }
  const path = [...used].map(k => {
    const x = (Y.x + (k % W)) * UNIT,
      z = (Y.z + Math.floor(k / W)) * UNIT;
    return box(x - 0.1, z - 0.1, x + UNIT + 0.1, z + UNIT + 0.1);
  });
  return { reached, path };
}

const onFloor = (t: StoreyTopology, x: number, z: number) => t.grid.get(Math.floor(x / UNIT), Math.floor(z / UNIT));

/** what hangs higher than the other thing reaches does not get in its way: a clock over a sofa */
const over = (a: string, b: string) => !!LIFT[a] && LIFT[a] >= (LIFT[b] ?? 0) + PARTS[b].size[1];
const passes = (a: string, b: string) => over(a, b) || over(b, a);
/** may stand (or, for a curtain, must hang) in front of a window */
export const underWindow = (k: string) => k === 'int_curtain' || (PARTS[k].size[1] < 1 && !LIFT[k]);

/** the storeys whose walls and doors a thing on the ground has beside it: the lowest, and those that lie level with a set */
function rowsAt(site: Site, p: Prop, y: number): number[] {
  if (y || site.land.flat) return [y];
  const g = site.land.at(p.x * PROP_UNIT, p.z * PROP_UNIT);
  return g ? [0, ...site.base.flatMap((b, i) => (i && Math.abs(b - g) < 1 ? [i] : []))] : [0];
}

/** is the back of a wall piece against a house wall or the yard wall? */
function againstWall(site: Site, p: Prop, y: number): boolean {
  const a = (p.r * Math.PI) / 12,
    x = p.x * PROP_UNIT,
    z = p.z * PROP_UNIT,
    bx = x - 0.3 * Math.sin(a),
    bz = z - 0.3 * Math.cos(a);
  const near = box(Math.min(x, bx), Math.min(z, bz), Math.max(x, bx) + 0.01, Math.max(z, bz) + 0.01);
  if (rowsAt(site, p, y).some(i => site.walls[i].some(w => hits(near, w)))) return true;
  if (!y && site.banks.some(w => hits(near, w))) return true;
  const q = site.plot;
  const m = site.inset + 0.05;
  return (
    y === 0 && site.house.yard.wall !== 'none' && (bx < q.x0 + m || bx > q.x1 - m || bz < q.z0 + m || bz > q.z1 - m)
  );
}

/** inside a closed room of the ground storey */
const indoors = (site: Site, x: number, z: number) => {
  const t = site.storeys[0],
    id = onFloor(t, x, z);
  return !!id && !t.isOpen(id);
};

/** put there by hand: it only has to be on the plot, or upstairs on a floor */
function free(site: Site, p: Prop, y: number): CheckCode | null {
  const x = p.x * PROP_UNIT,
    z = p.z * PROP_UNIT,
    q = site.plot;
  if (y || PARTS[p.k].place === 'roof')
    return onFloor(PARTS[p.k].place === 'roof' ? site.storeys[site.storeys.length - 1] : site.storeys[y], x, z)
      ? null
      : 'prop_in_air';
  return x < q.x0 || x > q.x1 || z < q.z0 || z > q.z1 ? 'prop_off_plot' : null;
}

/** what is wrong with putting `p` among the items already there (not the walking path: see checkHouse) */
export function fits(site: Site, p: Prop, skip = -1): CheckCode | null {
  const info = isProp(p.k) ? PARTS[p.k] : null;
  if (!info) return 'prop_unknown';
  const y = p.y ?? 0,
    t = site.storeys[y];
  if (!t) return 'prop_in_air';
  if (p.f) return free(site, p, y);
  if (info.place === 'roof')
    return onFloor(site.storeys[site.storeys.length - 1], p.x * PROP_UNIT, p.z * PROP_UNIT) ? null : 'prop_in_air';
  const s = footprint(p),
    pts = corners(s);
  if (y === 0) {
    const q = site.plot,
      m = info.pivot === 'wall' ? 0 : site.inset;
    if (pts.some(([x, z]) => x < q.x0 + m || x > q.x1 - m || z < q.z0 + m || z > q.z1 - m)) return 'prop_off_plot';
    // with both feet on one level
    if (!site.land.flat) {
      const g = site.land.at(s.x, s.z);
      if (pts.some(([x, z]) => Math.abs(site.land.at(s.x + (x - s.x) * 0.9, s.z + (z - s.z) * 0.9) - g) > FLUSH))
        return 'prop_in_air';
    }
  } else if (pts.some(([x, z]) => !onFloor(t, s.x + (x - s.x) * 0.9, s.z + (z - s.z) * 0.9))) return 'prop_in_air';
  // a wall piece may touch the wall it hangs on
  const solid =
    info.pivot === 'wall' ? { ...s, x: s.x + 0.06 * s.s, z: s.z + 0.06 * s.c, hz: Math.max(0.02, s.hz - 0.06) } : s;
  const rows = rowsAt(site, p, y);
  if (rows.some(i => site.walls[i].some(w => touches(solid, w)))) return 'prop_in_wall';
  if (!y && site.banks.some(w => touches(solid, w))) return 'prop_in_wall';
  if (info.pivot === 'wall' && !againstWall(site, p, y)) return 'prop_off_wall';
  // no clock across a window
  if (info.pivot === 'wall' && !underWindow(p.k)) {
    const ends = corners({ ...solid, hx: Math.max(0.02, solid.hx - 0.02) });
    for (const o of site.layout.openings)
      if (o.storey === y) {
        const X = o.axis === 'x',
          line = o.line * UNIT,
          us = ends.map(c => c[X ? 0 : 1]),
          across = Math.abs(Math.sin((p.r * Math.PI) / 12)) > 0.5;
        if (
          across !== X &&
          Math.abs((X ? p.z : p.x) * PROP_UNIT - line) < 0.8 &&
          Math.max(...us) > o.c - o.w / 2 &&
          Math.min(...us) < o.c + o.w / 2
        )
          return 'prop_off_wall';
      }
  }
  if (y === 0) {
    if ((isTree(info) || info.category === 'outbuilding') && indoors(site, s.x, s.z)) return 'prop_in_wall';
    if (site.high.some(h => info.size[1] > h.h && touches(s, h.box))) return 'prop_in_wall';
    if (isTree(info)) {
      const c = crown(p.k, p.x * PROP_UNIT, p.z * PROP_UNIT);
      if (site.roofs.some(r => hits(c, r))) return 'prop_in_wall';
    }
  }
  if (!info.flat) {
    for (const i of rows) for (const k of site.keep[i]) if (touches(s, k.box)) return k.code;
    for (let i = 0; i < site.items.length; i++) {
      const o = site.items[i];
      if (i === skip || o.y !== y || o.info.flat) continue;
      // a pergola shelters the small things under it
      if ((o.k === 'crt_arbour_vine_3x3' && info.porch) || (p.k === 'crt_arbour_vine_3x3' && o.info.porch)) continue;
      if (overlaps(s, o.shape) && !passes(p.k, o.k)) return 'prop_overlap';
    }
  }
  return null;
}

export function addItem(site: Site, p: Prop): void {
  site.items.push({ k: p.k, y: p.y ?? 0, info: PARTS[p.k], shape: footprint(p) });
}

export interface SpotOptions {
  r?: number;
  reach?: number;
  y?: number;
  /** keep off the walking path */
  clear?: boolean;
  /** in a closed room, where nothing is put otherwise */
  inside?: boolean;
  /** extra condition on the candidate */
  where?: (p: Prop) => boolean;
}
/** the nearest free place for a part around (x, z) metres, or null */
export function freeSpot(site: Site, k: string, x: number, z: number, o: SpotOptions = {}): Prop | null {
  const reach = o.reach ?? 1;
  for (let d = 0; d <= reach + 1e-9; d += 0.25) {
    const n = d ? Math.ceil(d * 12) : 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const p: Prop = {
        k,
        x: Math.round((x + d * Math.cos(a)) / PROP_UNIT),
        z: Math.round((z + d * Math.sin(a)) / PROP_UNIT),
        r: o.r ?? 0,
      };
      if (o.y) p.y = o.y;
      // nothing is furnished behind closed walls
      if (
        fits(site, p) ||
        (!o.y && !o.inside && indoors(site, p.x * PROP_UNIT, p.z * PROP_UNIT)) ||
        (o.where && !o.where(p))
      )
        continue;
      if (o.clear && !PARTS[k].flat && site.path.length) {
        const s = footprint(p);
        if (!o.y && site.path.some(b => touches(s, b))) continue;
      }
      return p;
    }
  }
  return null;
}

/** stretches of house wall (outer faces, per storey) and of yard wall with no door or window in them */
export function wallRuns(site: Site, storey = 0): WallRun[] {
  const { house, layout } = site,
    t = site.storeys[storey],
    out: WallRun[] = [];
  const cut = (run: WallRun, holes: [number, number][]) => {
    let parts: [number, number][] = [[run.a, run.b]];
    for (const [a, b] of holes)
      parts = parts.flatMap(([p, q]): [number, number][] => [
        [p, Math.min(q, a - 0.1)],
        [Math.max(p, b + 0.1), q],
      ]);
    for (const [a, b] of parts) if (b - a > 0.45) out.push({ ...run, a, b });
  };
  const faces: { axis: 'x' | 'z'; line: number; from: number; to: number; side: Side; open: boolean }[] = [];
  for (const g of t.segments) {
    const no = !g.neg || t.isOpen(g.neg),
      po = !g.pos || t.isOpen(g.pos);
    if (no === po) continue;
    const id = no ? g.neg : g.pos,
      side: Side = g.axis === 'x' ? (no ? 0 : 2) : no ? 3 : 1;
    // upstairs only the walls behind a gallery have floor in front of them
    if (storey && !(id && isOpen(t.rooms.get(id)!))) continue;
    faces.push({ axis: g.axis, line: g.line, from: g.from, to: g.to, side, open: !!id });
  }
  for (const f of faces) {
    const sign = f.side === 1 || f.side === 2 ? 1 : -1;
    cut(
      {
        storey,
        axis: f.axis,
        at: f.line * UNIT + sign * 0.19,
        a: f.from * UNIT + 0.1,
        b: f.to * UNIT - 0.1,
        r: FACE_R[f.side],
        yard: false,
      },
      layout.openings
        .filter(o => o.storey === storey && o.axis === f.axis && o.line === f.line)
        .map(o => [o.c - o.w / 2, o.c + o.w / 2]),
    );
  }
  if (!storey && house.yard.wall !== 'none') {
    const q = site.plot,
      gates = gateMouths(house, site.spec),
      at = [house.yard.gate, ...site.spec.yard.gates.filter(g => g.index)];
    for (const side of [0, 1, 2, 3] as Side[]) {
      const axis: 'x' | 'z' = side === 0 || side === 2 ? 'x' : 'z',
        sign = side === 1 || side === 2 ? 1 : -1;
      const edge = [q.z0, q.x1, q.z1, q.x0][side];
      cut(
        {
          storey,
          axis,
          at: edge - sign * site.inset,
          a: (axis === 'x' ? q.x0 : q.z0) + 0.4,
          b: (axis === 'x' ? q.x1 : q.z1) - 0.4,
          r: FACE_R[(side + 2) % 4],
          yard: true,
        },
        gates.filter((_, i) => at[i].side === side).map(g => [g.a, g.b]),
      );
    }
  }
  return out;
}

/** the inner faces of closed rooms, for sofas, hearths and cupboards; `low` things may stand under a window */
export function innerRuns(site: Site, storey: number, low = false, only = 0): WallRun[] {
  const t = site.storeys[storey],
    thick = site.spec.storeys[storey].thickness,
    out: WallRun[] = [];
  for (const q of t.rooms.values()) {
    if (t.isOpen(q.id) || (only && q.id !== only)) continue;
    for (const side of [0, 1, 2, 3] as Side[]) {
      const X = side === 0 || side === 2,
        axis = X ? 'x' : 'z',
        sign = side === 1 || side === 2 ? 1 : -1;
      const line = [q.z, q.x + q.w, q.z + q.d, q.x][side],
        a = X ? q.x : q.z,
        b = a + (X ? q.w : q.d);
      let outer = false;
      for (let u = a; u < b && !outer; u++) {
        const n = X ? t.grid.get(u, sign > 0 ? line : line - 1) : t.grid.get(sign > 0 ? line : line - 1, u);
        outer = !n || t.isOpen(n);
      }
      const deep = Math.ceil((outer ? thick - 0.15 : 0.1) / PROP_UNIT) * PROP_UNIT;
      let parts: [number, number][] = [[a * UNIT + deep, b * UNIT - deep]];
      for (const o of site.layout.openings)
        if (o.storey === storey && o.axis === axis && o.line === line && (o.k === 'd' || !low))
          parts = parts.flatMap(([p, r]): [number, number][] => [
            [p, Math.min(r, o.c - o.w / 2 - 0.05)],
            [Math.max(p, o.c + o.w / 2 + 0.05), r],
          ]);
      for (const [p, r] of parts)
        if (r - p > 0.45)
          out.push({ storey, axis, at: line * UNIT - sign * deep, a: p, b: r, r: FACE_R[(side + 2) % 4], yard: false });
    }
  }
  return out;
}
/** exactly there: as it is when it fits, else marked as put by hand; null = not on the plot */
export function byHandAt(site: Site, p: Prop): Prop | null {
  const { f: _, ...q } = p;
  if (!fits(site, q)) return q;
  return fits(site, { ...q, f: 1 }) ? null : { ...q, f: 1 };
}

/** Everything the editor should complain about. Openings and stairs have their own list: planLayout. */
export function checkHouse(house: House): CheckProblem[] {
  const site = makeSite(house),
    out: CheckProblem[] = [];
  house.floors.forEach((f, storey) => {
    for (const r of f.rooms) {
      if (!storey && r.bays?.length) out.push({ code: 'bay_hidden', storey, room: r.id });
      // a closed room may reach 1.5 m past what carries it, no further
      if (!storey || isOpen(r)) continue;
      const low = site.storeys[storey - 1].grid;
      const carried = (x: number, z: number) => {
        for (let j = -3; j <= 3; j++)
          for (let i = -3; i <= 3; i++)
            if (low.get(x + i, z + j) || bears(site.land, x + i, z + j, site.base[storey])) return true;
        return false;
      };
      let air = false;
      for (let z = r.z; z < r.z + r.d && !air; z++) for (let x = r.x; x < r.x + r.w && !air; x++) air = !carried(x, z);
      if (air) out.push({ code: 'storey_in_air', storey, room: r.id });
    }
  });
  house.props.forEach((p, i) => {
    const code = fits(site, p);
    if (code) out.push({ code, prop: i });
    // the next ones are compared with this one, so a pair is reported once
    // what was put down by hand is nobody's trouble
    if (isProp(p.k) && !p.f) addItem(site, p);
    else
      site.items.push({
        k: p.k,
        y: -1,
        info: { category: '', size: [0, 0, 0], pivot: '' },
        shape: { x: 0, z: 0, hx: 0, hz: 0, c: 1, s: 0 },
      });
  });
  // things that close the way from the gate
  const open = walk(site);
  const solid = site.items.filter(o => o.y === 0 && !o.info.flat);
  const shut = walk(
    site,
    solid.map(o => o.shape),
  );
  if (open.reached.some((ok, i) => ok && !shut.reached[i])) {
    house.props.forEach((_, i) => {
      const o = site.items[i];
      if (o.y === 0 && !o.info.flat && open.path.some(b => touches(o.shape, b)) && !out.some(e => e.prop === i))
        out.push({ code: 'prop_on_path', prop: i });
    });
  }
  return out;
}

/** Call after anything that reshapes the house or the yard: things that are now in the way move to the nearest free place, or go. */
export function settle(given: House): House {
  const house = fixGates(fixSets(given));
  const bad = new Set(checkHouse(house).flatMap(p => (p.prop === undefined ? [] : [p.prop])));
  if (!bad.size) return house;
  const site = makeSite(house);
  const props: (Prop | null)[] = house.props.map((p, i) => (bad.has(i) ? null : p));
  for (const p of props) if (p && isProp(p.k)) addItem(site, p);
  house.props.forEach((p, i) => {
    if (!bad.has(i) || !isProp(p.k)) return;
    const y = Math.min(p.y ?? 0, house.floors.length - 1),
      x = p.x * PROP_UNIT,
      z = p.z * PROP_UNIT;
    let next: Prop | null = null;
    // furniture stays in its room: a wall piece is asked for the floor in front of it, its own point may lie in the wall
    const t = site.storeys[y],
      a = (p.r * Math.PI) / 12,
      front = PARTS[p.k].pivot === 'wall' ? 0.4 : 0;
    const home = onFloor(t, x + front * Math.sin(a), z + front * Math.cos(a)),
      inside = !!home && !t.isOpen(home);
    if (p.f && PARTS[p.k].place !== 'roof') {
      // it stays where it was put, at most it is pushed back onto the plot or falls to the ground
      const q = site.plot,
        up = y && onFloor(site.storeys[y], x, z);
      next = {
        ...p,
        x: Math.round(Math.min(Math.max(x, q.x0), q.x1) / PROP_UNIT),
        z: Math.round(Math.min(Math.max(z, q.z0), q.z1) / PROP_UNIT),
      };
      if (up) next.y = y;
      else delete next.y;
      addItem(site, next);
      props[i] = next;
      return;
    }
    if (PARTS[p.k].pivot === 'wall') {
      // the nearest stretch of wall that takes it
      const spots = (inside ? innerRuns(site, y, underWindow(p.k), home) : wallRuns(site, y))
        .flatMap(w => {
          const half = PARTS[p.k].size[0] / 2,
            out: [number, number, number][] = [];
          for (let u = w.a + half; u <= w.b - half + 1e-6; u += 0.5)
            out.push(w.axis === 'x' ? [u, w.at, w.r] : [w.at, u, w.r]);
          return out;
        })
        .sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z));
      for (const [u, v, r] of spots)
        if ((next = freeSpot(site, p.k, u, v, { y, r, reach: 0, clear: true, inside }))) break;
    } else if (inside) {
      const where = (q: Prop) => onFloor(t, q.x * PROP_UNIT, q.z * PROP_UNIT) === home;
      next =
        freeSpot(site, p.k, x, z, { y, r: p.r, reach: 9, clear: true, inside, where }) ??
        freeSpot(site, p.k, x, z, { y, r: p.r, reach: 9, inside, where });
    } else
      next =
        freeSpot(site, p.k, x, z, { y, r: p.r, reach: 9, clear: true }) ??
        freeSpot(site, p.k, x, z, { y, r: p.r, reach: 9 });
    if (!next) return;
    if (p.t) next.t = p.t;
    addItem(site, next);
    props[i] = next;
  });
  // a second round for what only shows up together (a blocked way); it can only get shorter
  const moved: House = { ...house, props: props.filter(p => p !== null) };
  const still = new Set(checkHouse(moved).flatMap(p => (p.prop === undefined ? [] : [p.prop])));
  return still.size ? { ...moved, props: moved.props.filter((_, i) => !still.has(i)) } : moved;
}
