// The ground the house stands on: a piece of land cut out like a model, street, path, yard walls, gate, props.

import { mix } from '../colours.ts';
import type { Mat } from '../contracts.ts';
import type { Pt } from '../geo/topology.ts';
import { OUTER_FACE } from '../geo/topology.ts';
import { FLUSH } from '../ground.ts';
import type { SeasonId, Side } from '../model.ts';
import { clamp, LAYER, LIFT, PROP_UNIT, UNIT } from '../model.ts';
import { type BuildEnv, mat, pickBox, pickQuads, plain, type Sink } from './env.ts';
import type { Face } from './face.ts';
import { KIT, OUT, place, SIDE_ROT, sizeOf } from './kit.ts';
import { buildLand, raisedBoxes, roomsOnLand } from './land.ts';
import type { SurfaceWriter, V3 } from './mesh.ts';
import { capRun, tileRun } from './roof.ts';
import { faceTo } from './shell.ts';
import { fenceRun } from './simple.ts';

/** thickness of the cut-out piece of land, m */
export const BASE = 0.95;
export interface R4 {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** smooth value noise, -1..1 */
export function noise(seed: number, x: number, z: number): number {
  const h = (i: number, j: number) => {
    let v = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ seed;
    v = Math.imul(v ^ (v >>> 15), 0x85ebca6b);
    v ^= v >>> 13;
    return ((v >>> 0) / 4294967295) * 2 - 1;
  };
  const i = Math.floor(x),
    j = Math.floor(z),
    u = x - i,
    v = z - j,
    a = u * u * (3 - 2 * u),
    b = v * v * (3 - 2 * v);
  return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
}
const distTo = (r: R4, x: number, z: number) =>
  Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

/** the second street of a corner plot: it comes from the back and joins the first one; null = there is none */
function laneOf(c: BuildEnv['c']): R4 | null {
  const { lane } = c.house.yard,
    { ground: G, plot: P } = c;
  if (!lane) return null;
  const [x0, x1] = lane === 1 ? [P.x1 + 0.15, G.x1 - 1.1] : [G.x0 + 1.1, P.x0 - 0.15];
  return { x0, x1, z0: G.z0, z1: P.z1 + 0.15 };
}
const within = (r: R4 | null, x: number, z: number, more = 0) =>
  !!r && x > r.x0 - more && x < r.x1 + more && z > r.z0 - more && z < r.z1 + more;

export function buildSite(e: BuildEnv, out: Sink): void {
  const { c } = e,
    { spec, house } = c,
    w = out.s,
    Y = spec.yard,
    G = c.ground,
    P = c.plot,
    seed = house.seed;
  // ---------------- what stands on the ground
  const solids: R4[] = [],
    roofed: R4[] = [];
  for (const r of c.storeys[0].rooms.values()) {
    const b = { x0: r.x * UNIT, z0: r.z * UNIT, x1: (r.x + r.w) * UNIT, z1: (r.z + r.d) * UNIT };
    (c.storeys[0].isOpen(r.id) ? roofed : solids).push(b);
  }
  const stairs: R4[] = c.layout.stairs.filter(s => c.base[s.storey] - s.height < 0.1).map(s => s.boxes);
  const segs = yardWalls(e, out),
    { land } = c,
    raised = raisedBoxes(e),
    upper = roomsOnLand(e);
  for (const f of land.flights) stairs.push(f.stair.boxes);

  // ---------------- path from the gate to the door
  const N = UNIT,
    path = walk(e, upper.length ? [...solids, ...upper] : solids, roofed, stairs);
  const onPath = (x: number, z: number) => path.cells.has(`${Math.floor(x / N)},${Math.floor(z / N)}`);

  // ---------------- the surface, as a fine net
  const step = e.hi ? 0.56 : 1.1,
    streetTo = G.z1 - 1.1,
    street = P.z1 + 0.15;
  const nx = Math.round((G.x1 - G.x0) / step),
    nz = Math.round((G.z1 - G.z0) / step),
    sx = (G.x1 - G.x0) / nx,
    sz = (G.z1 - G.z0) / nz;
  const walled = Y.wall !== null,
    lane = laneOf(c);
  const matAt = (x: number, z: number): Mat => {
    if ((z > street && z < streetTo) || within(lane, x, z)) return Y.street;
    if (x > P.x0 && x < P.x1 && z > P.z0 && z < P.z1) return path.paved && onPath(x, z) ? Y.path : Y.ground;
    return Y.outside;
  };
  const heightAt = (x: number, z: number): number => {
    // level where people walk and where walls stand, uneven in the open
    const edge = Math.min(x - G.x0, G.x1 - x, z - G.z0, G.z1 - z),
      inPlot = x > P.x0 - 0.7 && x < P.x1 + 0.7 && z > P.z0 - 0.7 && z < P.z1 + 0.7;
    const amp = (z > street - 0.3 && z < streetTo + 0.2) || within(lane, x, z, 0.2) ? 0.012 : inPlot ? 0.02 : 0.09;
    let near = 9;
    for (const s of solids) near = Math.min(near, distTo(s, x, z));
    const y =
      amp *
      (noise(seed, x * 0.45, z * 0.45) + 0.5 * noise(seed + 9, x * 1.1, z * 1.1)) *
      clamp((near - 0.2) / 1.2, 0, 1);
    return (
      y - 0.09 * (1 - clamp(edge / 0.7, 0, 1)) ** 2 - ((z > street && z < streetTo) || within(lane, x, z) ? 0.05 : 0)
    );
  };
  const aoAt = (x: number, z: number): number => {
    let near = 9;
    for (const s of solids) near = Math.min(near, distTo(s, x, z) - OUTER_FACE);
    let a = 0.66 + 0.34 * clamp(near / 0.9, 0, 1);
    for (const r of roofed) if (distTo(r, x, z) < 0.05) a = Math.min(a, 0.8);
    for (const r of raised) a = Math.min(a, 0.62 + 0.38 * clamp((distTo(r, x, z) - OUTER_FACE) / 0.7, 0, 1));
    if (walled) for (const s of segs) a = Math.min(a, 0.7 + 0.3 * clamp((distTo(s, x, z) - 0.02) / 0.6, 0, 1));
    return a * (0.97 + 0.06 * noise(seed + 5, x * 0.8, z * 0.8));
  };
  // outline of the land: rounded corners, slightly broken
  const RAD = 1.6;
  const warp = (x: number, z: number): Pt => {
    const dx = Math.min(x - G.x0, G.x1 - x),
      dz = Math.min(z - G.z0, G.z1 - z);
    let X = x,
      Z = z;
    if (dx < RAD && dz < RAD) {
      const u = 1 - dx / RAD,
        v = 1 - dz / RAD,
        a = u * Math.sqrt(1 - (v * v) / 2),
        b = v * Math.sqrt(1 - (u * u) / 2);
      X = x - G.x0 < G.x1 - x ? G.x0 + RAD * (1 - a) : G.x1 - RAD * (1 - a);
      Z = z - G.z0 < G.z1 - z ? G.z0 + RAD * (1 - b) : G.z1 - RAD * (1 - b);
    }
    const k = 1 - clamp(Math.min(dx, dz) / 0.8, 0, 1);
    return k > 0
      ? [X + 0.12 * k * noise(seed + 21, x * 1.3, z * 1.3), Z + 0.12 * k * noise(seed + 33, x * 1.3, z * 1.3)]
      : [X, Z];
  };
  w.stage(0).rand(0.62);
  const H = new Float32Array((nx + 1) * (nz + 1)),
    XY: Pt[] = [],
    AO = new Float32Array((nx + 1) * (nz + 1)),
    NOR: V3[] = [];
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i,
        p = warp(G.x0 + i * sx, G.z0 + j * sz);
      XY[k] = p;
      H[k] = heightAt(G.x0 + i * sx, G.z0 + j * sz);
      AO[k] = aoAt(p[0], p[1]);
    }
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const at = (a: number, b: number) => H[clamp(b, 0, nz) * (nx + 1) + clamp(a, 0, nx)],
        gx = (at(i + 1, j) - at(i - 1, j)) / (2 * sx),
        gz = (at(i, j + 1) - at(i, j - 1)) / (2 * sz),
        l = Math.hypot(gx, 1, gz);
      NOR.push([-gx / l, 1 / l, -gz / l]);
    }
  const hidden = (x0: number, z0: number, x1: number, z1: number) =>
    solids.some(s => x0 > s.x0 + 0.05 && x1 < s.x1 - 0.05 && z0 > s.z0 + 0.05 && z1 < s.z1 - 0.05);
  // one set of vertices per material
  const groups = new Map<string, { m: Mat; cells: [number, number][] }>();
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = G.x0 + (i + 0.5) * sx,
        z = G.z0 + (j + 0.5) * sz;
      if (hidden(x - sx, z - sz, x + sx, z + sz)) continue;
      const m = matAt(x, z),
        key = `${m.layer}${m.tint}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { m, cells: [] }));
      g.cells.push([i, j]);
    }
  for (const { m, cells } of groups.values()) {
    w.paint(m);
    const ids = new Map<number, number>();
    const v = (i: number, j: number) => {
      const k = j * (nx + 1) + i;
      let q = ids.get(k);
      if (q === undefined) {
        const n = NOR[k];
        ids.set(k, (q = w.vertex(XY[k][0], H[k], XY[k][1], n[0], n[1], n[2], XY[k][0], -XY[k][1], AO[k])));
      }
      return q;
    };
    for (const [i, j] of cells) {
      const a = v(i, j + 1),
        b = v(i + 1, j + 1),
        cc = v(i + 1, j),
        d = v(i, j);
      w.tri(a, b, cc);
      w.tri(a, cc, d);
    }
  }
  cutSides(e, w, nx, nz, XY, H);
  buildLand(e, out, warp, path.paved ? path.cells : new Set());
  /** what people and things stand on */
  const surface = land.flat ? heightAt : (x: number, z: number) => land.at(x, z) || heightAt(x, z);
  stones(e, w, path, surface);
  kerb(e, w, street, streetTo, heightAt);
  tufts(
    e,
    out,
    upper.length ? [...solids, ...upper] : solids,
    roofed,
    stairs,
    segs,
    path.cells,
    street,
    streetTo,
    surface,
  );
  props(e, out, surface);
  out.picks.push(
    pickQuads('ground', 0, [
      [
        [P.x0, 0.02, P.z1],
        [P.x1, 0.02, P.z1],
        [P.x1, 0.02, P.z0],
        [P.x0, 0.02, P.z0],
      ],
    ]),
  );
}

/** cut earth around the piece of land: dark topsoil, then subsoil with stones in it */
function cutSides(e: BuildEnv, w: SurfaceWriter, nx: number, nz: number, XY: Pt[], H: Float32Array): void {
  const { c } = e,
    Y = c.spec.yard,
    ring: number[] = [],
    id = (i: number, j: number) => j * (nx + 1) + i,
    seed = c.house.seed;
  for (let i = 0; i < nx; i++) ring.push(id(i, nz));
  for (let j = nz; j > 0; j--) ring.push(id(nx, j));
  for (let i = nx; i > 0; i--) ring.push(id(i, 0));
  for (let j = 0; j < nz; j++) ring.push(id(0, j));
  const n = ring.length,
    C: Pt = [(c.ground.x0 + c.ground.x1) / 2, (c.ground.z0 + c.ground.z1) / 2];
  // rows: depth below the surface, how far the cut leans in, shade
  const rows = e.hi
    ? [
        [0, 0, 1],
        [0.1, -0.015, 0.95],
        [0.12, 0.03, 0.9],
        [0.4, 0.07, 0.85],
        [0.7, 0.16, 0.6],
        [BASE, 0.34, 0.3],
      ]
    : [
        [0, 0, 1],
        [0.12, 0.02, 0.92],
        [BASE, 0.3, 0.32],
      ];
  const top = { ...Y.earth, tint: '#4d3f2f' },
    along = new Float32Array(n + 1);
  for (let k = 0; k < n; k++)
    along[k + 1] =
      along[k] + Math.hypot(XY[ring[(k + 1) % n]][0] - XY[ring[k]][0], XY[ring[(k + 1) % n]][1] - XY[ring[k]][1]);
  const pt = (k: number, r: number): { p: V3; n: V3 } => {
    const a = XY[ring[(k + n - 1) % n]],
      b = XY[ring[(k + 1) % n]],
      q = XY[ring[k % n]],
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz) || 1;
    let ox = -dz / l,
      oz = dx / l;
    if (ox * (q[0] - C[0]) + oz * (q[1] - C[1]) < 0) {
      ox = -ox;
      oz = -oz;
    }
    const [d, inn] = rows[r],
      g = r > 1 ? 0.05 * noise(seed + 41 + r, along[k % n] * 1.4, r * 3.1) : 0,
      y = H[ring[k % n]] - d * (1 + (r > 2 ? 0.12 * noise(seed + 47, along[k % n] * 0.6, r) : 0));
    const up = r > 2 ? -0.26 : 0.1,
      len = Math.hypot(ox, up, oz);
    return { p: [q[0] - ox * (inn + g), y, q[1] - oz * (inn + g)], n: [ox / len, up / len, oz / len] };
  };
  for (let r = 0; r + 1 < rows.length; r++) {
    w.paint(r === 0 ? top : Y.earth).rand(0.3 + r * 0.02);
    const b = w.vertexCount;
    for (let k = 0; k <= n; k++)
      for (const q of [r, r + 1]) {
        const v = pt(k, q);
        w.vertex(v.p[0], v.p[1], v.p[2], ...v.n, along[k], v.p[1], rows[q][2]);
      }
    for (let k = 0; k < n; k++) {
      const a = b + k * 2;
      w.tri(a + 1, a + 3, a + 2);
      w.tri(a + 1, a + 2, a);
    }
  }
  // stones that stick out of the cut
  const rnd = e.rng(91),
    m = mat('rock', '#8a7f70'),
    count = Math.round(along[n] * (0.5 + Y.rock) * (e.hi ? 1 : 0.4));
  for (let k = 0; k < count; k++) {
    const i = (rnd() * n) | 0,
      q = pt(i, Math.min(rows.length - 1, 2)),
      d = 0.18 + 0.5 * rnd(),
      s = 0.08 + 0.14 * rnd() * (0.7 + Y.rock);
    pebble(w, m, q.p[0] - q.n[0] * 0.02, H[ring[i]] - d, q.p[2] - q.n[2] * 0.02, s * 1.4, s, s, rnd, 0.75 - d * 0.5);
  }
}
/** small rough stone: a cut octahedron */
export function pebble(
  w: SurfaceWriter,
  m: Mat,
  x: number,
  y: number,
  z: number,
  a: number,
  b: number,
  d: number,
  rnd: () => number,
  ao = 1,
): void {
  const r = rnd() * 6.28,
    C = Math.cos(r),
    S = Math.sin(r),
    j = () => 0.75 + 0.5 * rnd();
  const P: V3[] = [];
  for (const [h, k] of [
    [-0.45, 0.85],
    [0.35, 1],
    [0.8, 0.55],
  ])
    for (let i = 0; i < 5; i++) {
      const t = (i / 5) * 6.283 + h,
        u = Math.cos(t) * a * k * j(),
        v = Math.sin(t) * d * k * j();
      P.push([x + u * C - v * S, y + b * h * j(), z + u * S + v * C]);
    }
  w.paint(m, 0, 0.8 + 0.4 * rnd()).rand(rnd());
  for (let l = 0; l < 2; l++)
    for (let i = 0; i < 5; i++) {
      const n = (i + 1) % 5,
        A = P[l * 5 + n],
        B = P[l * 5 + i],
        C2 = P[l * 5 + 5 + i],
        D = P[l * 5 + 5 + n];
      w.quad(A, B, C2, D, rnd(), rnd(), l ? ao : ao * 0.7);
    }
  const t = P.slice(10).reverse();
  w.poly(
    t,
    t.map(p => [p[0], p[2]] as const),
    ao,
  );
}

// ------------------------------------------------------------------ path
interface Walk {
  cells: Set<string>;
  /** broken where steps lead up */
  lines: Pt[][];
  paved: boolean;
}
/** shortest way from the gate to the front door around everything that stands in between */
function walk(e: BuildEnv, solids: R4[], roofed: R4[], stairs: R4[]): Walk {
  const { c } = e,
    { house, layout, plot: P } = c,
    g = house.yard.gate,
    empty: Walk = { cells: new Set(), lines: [], paved: false },
    { land } = c;
  // a door upstairs that opens onto raised ground is a front door like any other
  const doors = layout.openings.filter(o => {
      if (o.k !== 'd' || o.other) return false;
      if (!o.storey) return true;
      const [nx, nz] = OUT[o.face],
        [x, z] = o.axis === 'x' ? [o.c, o.line * UNIT + nz * 0.3] : [o.line * UNIT + nx * 0.3, o.c];
      return !land.flat && Math.abs(land.at(x, z) - c.base[o.storey]) <= FLUSH;
    }),
    main =
      doors.find(o => o.cls === 'main') ??
      layout.openings.find(o => o.k === 'd' && o.storey === 0 && o.cls === 'main') ??
      doors[0];
  let goal: Pt | null = null;
  const front = layout.openings.find(o => o.k === 'd' && o.cls === 'main');
  const up =
    front && front.storey > 0
      ? layout.stairs
          .filter(s => s.storey <= front.storey && c.base[s.storey] - s.height < 0.1)
          .sort((a, b) => b.storey - a.storey)[0]
      : undefined;
  if (up) {
    // just beyond the lowest step
    const B = up.boxes,
      [nx, nz] = OUT[up.side];
    if (up.mode === 'along') {
      const u = up.dir > 0 ? up.to + 0.4 : up.from - 0.4;
      goal = nz ? [u, (B.z0 + B.z1) / 2] : [(B.x0 + B.x1) / 2, u];
    } else
      goal = [
        nx ? (nx > 0 ? B.x1 + 0.4 : B.x0 - 0.4) : (B.x0 + B.x1) / 2,
        nz ? (nz > 0 ? B.z1 + 0.4 : B.z0 - 0.4) : (B.z0 + B.z1) / 2,
      ];
  } else if (main) {
    const [nx, nz] = OUT[main.face];
    goal = main.axis === 'x' ? [main.c, main.line * UNIT + nz * 0.75] : [main.line * UNIT + nx * 0.75, main.c];
  } else if (roofed[0]) goal = [(roofed[0].x0 + roofed[0].x1) / 2, roofed[0].z1 + 0.5];
  if (!goal || g.kind === 'none') return empty;
  const along = g.pos * UNIT,
    h = g.side === 0 || g.side === 2;
  const start: Pt = h
    ? [P.x0 + along, g.side === 2 ? P.z1 - 0.8 : P.z0 + 0.8]
    : [g.side === 1 ? P.x1 - 0.8 : P.x0 + 0.8, P.z0 + along];
  // the door may open straight onto the street
  if (goal[0] < P.x0 || goal[0] > P.x1 || goal[1] < P.z0 || goal[1] > P.z1) return empty;
  const X0 = Math.floor(P.x0 / UNIT),
    Z0 = Math.floor(P.z0 / UNIT),
    W = Math.round((P.x1 - P.x0) / UNIT),
    D = Math.round((P.z1 - P.z0) / UNIT);
  const cost = new Float32Array(W * D).fill(1),
    id = (x: number, z: number) => (Math.floor(z / UNIT) - Z0) * W + Math.floor(x / UNIT) - X0;
  for (let j = 0; j < D; j++)
    for (let i = 0; i < W; i++) {
      const x = (X0 + i + 0.5) * UNIT,
        z = (Z0 + j + 0.5) * UNIT;
      let near = 9;
      for (const s of solids) near = Math.min(near, distTo(s, x, z));
      if (near < 0.3 || stairs.some(s => distTo(s, x, z) < 0.1)) cost[j * W + i] = 1e6;
      else if (near < 0.8 || i < 2 || j < 2 || i > W - 3 || j > D - 3) cost[j * W + i] = 2.5;
    }
  // steps lead from one level to another, nothing else does
  const cell = (q: readonly [number, number]) => (q[1] - Z0) * W + q[0] - X0,
    leaps = land.flights.flatMap((f): [number, number][] => [
      [cell(f.foot), cell(f.head)],
      [cell(f.head), cell(f.foot)],
    ]),
    level = land.flat
      ? null
      : Float32Array.from({ length: W * D }, (_, k) => land.cell(X0 + (k % W), Z0 + Math.floor(k / W)));
  for (const p of house.props) {
    if (p.y || p.k.startsWith('anm_')) continue;
    const s = sizeOf(p.k),
      r = Math.min(Math.max(s[0], s[2]) / 2, 1.6) + 0.35,
      x = p.x * PROP_UNIT,
      z = p.z * PROP_UNIT,
      a = (v: number, o: number) => Math.floor(v / UNIT) - o;
    for (let j = Math.max(0, a(z - r, Z0)); j <= Math.min(D - 1, a(z + r, Z0)); j++)
      for (let i = Math.max(0, a(x - r, X0)); i <= Math.min(W - 1, a(x + r, X0)); i++)
        if (Math.hypot((X0 + i + 0.5) * UNIT - x, (Z0 + j + 0.5) * UNIT - z) < r) cost[j * W + i] += 6;
  }
  const s0 = id(...start),
    t0 = id(...goal);
  if (s0 < 0 || t0 < 0 || s0 >= W * D || t0 >= W * D) return empty;
  cost[s0] = cost[t0] = 1;
  const best = new Float32Array(W * D).fill(Infinity),
    prev = new Int32Array(W * D).fill(-1),
    heap: number[] = [s0],
    done = new Uint8Array(W * D);
  best[s0] = 0;
  const push = (n: number) => {
    let k = heap.push(n) - 1;
    while (k) {
      const p = (k - 1) >> 1;
      if (best[heap[p]] <= best[n]) break;
      heap[k] = heap[p];
      k = p;
    }
    heap[k] = n;
  };
  const pop = (): number => {
    const top = heap[0],
      last = heap.pop()!,
      L = heap.length;
    if (L) {
      let k = 0;
      for (;;) {
        let a = 2 * k + 1;
        if (a >= L) break;
        if (a + 1 < L && best[heap[a + 1]] < best[heap[a]]) a++;
        if (best[heap[a]] >= best[last]) break;
        heap[k] = heap[a];
        k = a;
      }
      heap[k] = last;
    }
    return top;
  };
  while (heap.length) {
    const k = pop();
    if (k === t0) break;
    if (done[k]) continue;
    done[k] = 1;
    const i = k % W,
      j = (k - i) / W;
    for (const [a, n] of leaps)
      if (a === k && best[k] + 3 < best[n] - 1e-5) {
        best[n] = best[k] + 3;
        prev[n] = k;
        push(n);
      }
    for (let dz = -1; dz < 2; dz++)
      for (let dx = -1; dx < 2; dx++) {
        const a = i + dx,
          b = j + dz;
        if ((!dx && !dz) || a < 0 || b < 0 || a >= W || b >= D) continue;
        const n = b * W + a;
        if (level && Math.abs(level[n] - level[k]) > 100 * FLUSH) continue;
        const v = best[k] + (dx && dz ? 1.42 : 1) * cost[n];
        if (v < best[n] - 1e-5) {
          best[n] = v;
          prev[n] = k;
          push(n);
        }
      }
  }
  if (best[t0] > 1e5) return empty;
  let line: Pt[] = [goal],
    last = -1;
  const lines = [line];
  for (let k = t0; k >= 0; k = prev[k]) {
    const i = k % W,
      j = (k - i) / W;
    if (last >= 0 && (Math.abs((last % W) - i) > 1 || Math.abs(Math.floor(last / W) - j) > 1)) lines.push((line = []));
    line.push([(X0 + i + 0.5) * UNIT, (Z0 + j + 0.5) * UNIT]);
    last = k;
  }
  line.push(start, h ? [start[0], start[1] + (g.side === 2 ? 1 : -1)] : [start[0] + (g.side === 1 ? 1 : -1), start[1]]);
  // soften the corners
  for (const l of lines)
    for (let k = 0; k < 3; k++)
      for (let i = 1; i + 1 < l.length; i++)
        l[i] = [(l[i - 1][0] + 2 * l[i][0] + l[i + 1][0]) / 4, (l[i - 1][1] + 2 * l[i][1] + l[i + 1][1]) / 4];
  const cells = new Set<string>();
  for (const [x, z] of lines.flat())
    for (const [dx, dz] of [
      [0, 0],
      [0.4, 0],
      [-0.4, 0],
      [0, 0.4],
      [0, -0.4],
    ])
      cells.add(`${Math.floor((x + dx) / UNIT)},${Math.floor((z + dz) / UNIT)}`);
  const paved = c.spec.yard.path.layer !== LAYER.flagstone;
  return { cells, lines, paved };
}
const PAVED = new Set<number>([LAYER.cobble, LAYER.flagstone, LAYER.basalt_paving]);
/** a path of single flat stones, each with its own outline; a paved yard needs none */
function stones(e: BuildEnv, w: SurfaceWriter, path: Walk, y: (x: number, z: number) => number): void {
  const { c } = e;
  if (path.paved || path.lines.flat().length < 3 || PAVED.has(c.spec.yard.ground.layer)) return;
  const rnd = e.rng(103),
    m = { ...plain(c.spec.yard.path), tint: mix(c.spec.yard.path.tint, '#b7a88e', 0.6) },
    done: Pt[] = [],
    R = 0.29;
  for (const line of path.lines)
    for (let k = 0; k + 1 < line.length; k++) {
      const a = line[k],
        b = line[k + 1],
        L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = 0; s < L; s += 0.12) {
        const t = s / L,
          x = a[0] + (b[0] - a[0]) * t,
          z = a[1] + (b[1] - a[1]) * t,
          nx = -(b[1] - a[1]) / L,
          nz = (b[0] - a[0]) / L;
        for (const o of [-0.34, 0.02, 0.36]) {
          const q: Pt = [x + nx * o + 0.08 * (rnd() - 0.5), z + nz * o + 0.08 * (rnd() - 0.5)];
          if (done.some(d => Math.hypot(d[0] - q[0], d[1] - q[1]) < R * 1.62)) continue;
          done.push(q);
          slab(w, m, q[0], y(q[0], q[1]), q[1], R * (0.74 + 0.36 * rnd()), 0.03, rnd);
        }
      }
    }
}
/** flat irregular stone lying on the ground */
export function slab(
  w: SurfaceWriter,
  m: Mat,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  rnd: () => number,
): void {
  // longer one way than the other, five to eight uneven corners
  const n = 5 + ((rnd() * 4) | 0),
    off = rnd() * 6.28,
    long = 0.1 + 0.16 * rnd(),
    top: V3[] = [],
    foot: V3[] = [],
    tilt = 0.02 * (rnd() - 0.5),
    tilt2 = 0.02 * (rnd() - 0.5);
  for (let i = 0; i < n; i++) {
    const a = off - ((i + 0.8 * (rnd() - 0.5)) / n) * 6.283,
      q = r * (0.82 + 0.26 * rnd()) * (1 + long * Math.cos(2 * (a - off))),
      C = Math.cos(a),
      S = Math.sin(a);
    top.push([x + C * q * 0.93, y + h + tilt * C + tilt2 * S, z + S * q * 0.93]);
    foot.push([x + C * q, y - 0.03, z + S * q]);
  }
  w.paint({ ...m, flags: 0 }, 0, 0.82 + 0.36 * rnd()).rand(rnd());
  w.poly(
    top,
    top.map(p => [p[0], -p[2]] as const),
    1,
  );
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    w.poly(
      [foot[i], foot[k], top[k], top[i]],
      [
        [0, 0],
        [0.3, 0],
        [0.3, 0.06],
        [0, 0.06],
      ],
      [0.5, 0.5, 0.92, 0.92],
    );
  }
}
/** a row of rough stones along both edges of the street */
function kerb(e: BuildEnv, w: SurfaceWriter, z0: number, z1: number, y: (x: number, z: number) => number): void {
  const { c } = e,
    lane = laneOf(c),
    G = c.ground,
    rnd = e.rng(107),
    m = mat('rock', '#8f8678'),
    door = c.layout.openings
      .filter(o => o.k === 'd' && o.storey === 0 && o.face === 2 && Math.abs(o.line * UNIT - c.plot.z1) < 0.6)
      .map(o => [o.c, o.w] as const),
    gates = c.spec.yard.gates.filter(q => q.side === 2);
  for (const z of [z0 + 0.06, z1 + 0.02])
    for (let x = G.x0 + 0.5; x < G.x1 - 0.5; ) {
      const L = 0.24 + 0.3 * rnd();
      const gate =
        z < z1 &&
        (gates.some(q => Math.abs(x - (c.plot.x0 + q.pos * UNIT)) < q.w / 2) ||
          door.some(d => Math.abs(d[0] - x) < d[1] / 2 + 0.4));
      const solid = z < z1 && c.plot.z1 - 0.3 < z && c.spec.yard.wall;
      if (!gate && !solid && !(z < z1 && lane && x + L > lane.x0 && x < lane.x1)) {
        w.paint(m, 0, 0.75 + 0.45 * rnd()).rand(rnd());
        const q = y(x + L / 2, z);
        w.beam(
          [x + 0.01, q - 0.05, z - 0.06 + 0.03 * rnd()],
          [L - 0.02, 0.01 * (rnd() - 0.5), 0.02 * (rnd() - 0.5)],
          [0, 0.11 + 0.03 * rnd(), 0],
          [0, 0, 0.13 + 0.03 * rnd()],
          'y',
        );
      }
      x += L;
    }
  if (!lane) return;
  const east = c.house.yard.lane === 1,
    inner = east ? lane.x0 : lane.x1,
    ways = c.spec.yard.gates.filter(q => q.side === c.house.yard.lane);
  for (const x of [lane.x0, lane.x1])
    for (let z = lane.z0 + 0.5; z < z0 - 0.2; ) {
      const L = 0.24 + 0.3 * rnd(),
        yard = x === inner && z > c.plot.z0 - 0.2;
      // where the wall of the yard stands on the edge there is no kerb, and none in front of a gate
      if (
        !(yard && c.spec.yard.wall) &&
        !(yard && ways.some(q => Math.abs(z - (c.plot.z0 + q.pos * UNIT)) < q.w / 2 + 0.3))
      ) {
        w.paint(m, 0, 0.75 + 0.45 * rnd()).rand(rnd());
        w.beam(
          [x - 0.06 + 0.03 * rnd(), y(x, z + L / 2) - 0.05, z + L - 0.01],
          [0.02 * (rnd() - 0.5), 0.01 * (rnd() - 0.5), -(L - 0.02)],
          [0, 0.11 + 0.03 * rnd(), 0],
          [0.13 + 0.03 * rnd(), 0, 0],
          'y',
        );
      }
      z += L;
    }
}

// ------------------------------------------------------------------ yard wall, fence, gate
/** width of the piers of a gate part as a share of its overall width */
const SOLID: Partial<Record<string, number>> = { crt_gate_tiled: 2.6 / 2.9 };
function yardWalls(e: BuildEnv, out: Sink): R4[] {
  const { c } = e,
    { spec } = c,
    Y = spec.yard,
    P = c.plot,
    w = out.s,
    segs: R4[] = [];
  const T = Y.wall?.thick ?? 0.1,
    o = OUTER_FACE,
    solids = [...c.storeys[0].rooms.values()].filter(r => !c.storeys[0].isOpen(r.id));
  // some gates carry a roof wider than their piers: the wall runs on up to the piers, not to the eaves
  const pierW = (g: (typeof Y.gates)[number]) => g.w * (SOLID[g.part] ?? 1);
  for (const side of [0, 1, 2, 3] as Side[]) {
    const h = side === 0 || side === 2,
      line = side === 0 ? P.z0 : side === 2 ? P.z1 : side === 3 ? P.x0 : P.x1,
      lo = h ? P.x0 : P.z0,
      hi = h ? P.x1 : P.z1;
    let spans: [number, number][] = [[lo - (h ? o : 0), hi + (h ? o : 0)]];
    // the house itself closes the yard where it stands on the edge
    for (const r of solids) {
      const near =
        side === 0
          ? r.z * UNIT - line
          : side === 2
            ? line - (r.z + r.d) * UNIT
            : side === 3
              ? r.x * UNIT - line
              : line - (r.x + r.w) * UNIT;
      if (near > 0.45) continue;
      const a = (h ? r.x : r.z) * UNIT - o + 0.02,
        b = (h ? r.x + r.w : r.z + r.d) * UNIT + o - 0.02;
      spans = spans
        .flatMap(([p, q]): [number, number][] =>
          b <= p || a >= q
            ? [[p, q]]
            : [
                [p, Math.min(q, a)],
                [Math.max(p, b), q],
              ],
        )
        .filter(([p, q]) => q - p > 0.12);
    }
    const gates = Y.gates.filter(g => g.side === side);
    for (const g of gates)
      spans = spans
        .flatMap(([p, q]): [number, number][] => {
          const at = lo + g.pos * UNIT,
            k = pierW(g) / 2 - 0.03;
          return at + k <= p || at - k >= q
            ? [[p, q]]
            : [
                [p, Math.min(q, at - k)],
                [Math.max(p, at + k), q],
              ];
        })
        .filter(([p, q]) => q - p > 0.12);
    const [nx, nz] = OUT[side],
      Q = (u: number): Pt => (h ? [u, line + nz * o] : [line + nx * o, u]);
    // every stretch stands on the ground just inside it
    const rowIn = side === 0 ? c.house.yard.z : side === 3 ? c.house.yard.x : Math.round(line / UNIT) - 1,
      height = (u: number) => {
        const k = clamp(Math.floor(u / UNIT + 1e-6), Math.round(lo / UNIT), Math.round(hi / UNIT) - 1);
        return (h ? c.land.cell(k, rowIn) : c.land.cell(rowIn, k)) / 100;
      };
    if (!c.land.flat)
      spans = spans
        .flatMap(([a, b]): [number, number][] => {
          const cuts = [a];
          for (let k = Math.ceil(a / UNIT + 0.01); k * UNIT < b - 0.01; k++)
            if (height((k - 0.5) * UNIT) !== height((k + 0.5) * UNIT)) cuts.push(k * UNIT);
          return cuts.map((p, i) => [p, cuts[i + 1] ?? b]);
        })
        .filter(([a, b]) => b - a > 0.12);
    if (Y.wall || Y.fence)
      for (const [a, b] of spans) {
        const f = faceTo(Q(a), Q(b), side, -0.05, Y.wall?.h ?? 1);
        f.lift = height((a + b) / 2);
        if (Y.wall) {
          solidWall(e, out, f, side);
          const q0 = f.at(0, 0, 0),
            q1 = f.at(f.w, 0, -T);
          segs.push({
            x0: Math.min(q0[0], q1[0]),
            x1: Math.max(q0[0], q1[0]),
            z0: Math.min(q0[2], q1[2]),
            z1: Math.max(q0[2], q1[2]),
          });
        } else fenceRun(e, out, f, Y.fence!, 0.1);
        const y1 = Y.wall ? Y.wall.h + 0.1 : 1.05;
        out.picks.push(
          pickQuads(
            'yardWall',
            0,
            [
              [f.at(0, 0, 0.02), f.at(f.w, 0, 0.02), f.at(f.w, y1, 0.02), f.at(0, y1, 0.02)],
              [f.at(f.w, 0, -T - 0.02), f.at(0, 0, -T - 0.02), f.at(0, y1, -T - 0.02), f.at(f.w, y1, -T - 0.02)],
            ],
            { side },
          ),
        );
      }
    for (const g of gates) {
      const p = Q(lo + g.pos * UNIT),
        s = sizeOf(g.part),
        back = Y.wall ? T / 2 : 0.1,
        y = height(lo + g.pos * UNIT);
      out.kit.push(place(g.part, p[0] - nx * back, y, p[1] - nz * back, SIDE_ROT[side], g.tint, 7, [g.w / s[0], 1, 1]));
      const x = p[0],
        z = p[1],
        k = g.w / 2;
      out.picks.push(
        h
          ? pickBox('gate', 0, x - k, y, z - T, x + k, y + g.h, z + 0.05, { side, index: g.index })
          : pickBox('gate', 0, x - T, y, z - k, x + T, y + g.h, z + k, { side, index: g.index }),
      );
      // threshold stones
      const rnd = e.rng(111 + g.index);
      w.stage(7);
      for (let u = -k + 0.2; u < k - 0.25; ) {
        const L = 0.4 + 0.3 * rnd(),
          f = faceTo(h ? [x - k, z] : [x, z - k], h ? [x + k, z] : [x, z + k], side, 0, 1);
        f.lift = y;
        w.paint(mat('flagstone', '#9c9283'), 0, 0.85 + 0.3 * rnd()).rand(rnd());
        f.bar(w, u + k, Math.min(u + k + L - 0.01, 2 * k - 0.2), -0.06, 0.03 + 0.015 * rnd(), -T, 0.3, 'y');
        u += L;
      }
    }
  }
  return segs;
}
function solidWall(e: BuildEnv, out: Sink, f: Face, side: Side): void {
  const Y = e.c.spec.yard.wall!,
    w = out.s,
    T = Y.thick,
    H = Y.h,
    rnd = e.rng(side, f.p0[0] * 20, f.p0[1] * 20, 53),
    n = Math.max(1, Math.round(f.w / 1.5));
  w.stage(7)
    .paint(Y.mat)
    .rand(0.21 + side * 0.13);
  const ao = [0.72, 0.72, 1, 1],
    M = 0.5;
  // both faces, split at half a metre for the dark foot
  for (let k = 0; k < n; k++) {
    const a = (k * f.w) / n,
      b = ((k + 1) * f.w) / n;
    w.quad(f.at(a, -0.05), f.at(b, -0.05), f.at(b, M), f.at(a, M), a, -0.05, ao);
    w.quad(f.at(a, M), f.at(b, M), f.at(b, H), f.at(a, H), a, M, 1);
    w.quad(f.at(b, -0.05, -T), f.at(a, -0.05, -T), f.at(a, M, -T), f.at(b, M, -T), 7 - b, -0.05, ao);
    w.quad(f.at(b, M, -T), f.at(a, M, -T), f.at(a, H, -T), f.at(b, H, -T), 7 - b, M, 1);
  }
  for (const [u, s] of [
    [0, -1],
    [f.w, 1],
  ] as const) {
    const A = f.at(u, -0.05, s > 0 ? 0 : -T),
      B = f.at(u, -0.05, s > 0 ? -T : 0),
      C = f.at(u, H, s > 0 ? -T : 0),
      D = f.at(u, H, s > 0 ? 0 : -T);
    w.quad(A, B, C, D, 0, 0, [0.72, 0.72, 1, 1]);
  }
  w.quad(f.at(0, H, 0), f.at(f.w, H, 0), f.at(f.w, H, -T), f.at(0, H, -T), 0, 0, 0.9);
  // ---------------- the top
  const stone = plain(Y.mat);
  if (Y.coping === 'tile') {
    // a small roof of its own: two rows of half-round tiles and a ridge
    const R = e.c.spec.roof,
      clayM = R.cover === 'alaturka' || R.cover === 'marsilya' ? R.tile : mat('tile', '#a4644a'),
      ridge = R.cover === 'alaturka' || R.cover === 'marsilya' ? R.ridge : mat('tile', '#8c5540');
    const half = T / 2 + 0.13,
      rise = 0.17,
      L = Math.hypot(half, rise),
      c = half / L,
      s = rise / L,
      top = H + 0.05 + rise,
      cols = Math.max(1, Math.round(f.w / 0.25)),
      d = f.w / cols;
    w.paint(mat('lime', '#b3a891')).rand(0.1);
    f.bar(w, 0, f.w, H - 0.005, H + 0.05, -T - 0.018, 0.018, 'y');
    for (const q of [1, -1]) {
      // on a small screen the two slopes of the coping are the tile picture itself
      w.paint(e.hi ? mat('lime', '#b9ad98') : clayM).rand(0.1);
      const N = q > 0 ? 0.13 : -T - 0.13,
        A = (u: number, y: number, k: number) => f.at(u, y, k);
      if (q > 0) w.quad(A(0, top - rise, N), A(f.w, top - rise, N), A(f.w, top, -T / 2), A(0, top, -T / 2), 0, 0, 0.6);
      else w.quad(A(f.w, top - rise, N), A(0, top - rise, N), A(0, top, -T / 2), A(f.w, top, -T / 2), 0, 0, 0.6);
      for (let k = 0; e.hi && k < cols; k++) {
        const u = (k + 0.5) * d,
          E: V3 = [f.rx * q, 0, f.rz * q];
        tileRun(
          w,
          { o: f.at(u, top - rise, N), e: E, s: [-f.nx * q * c, s, -f.nz * q * c], n: [f.nx * q * s, c, f.nz * q * s] },
          clayM,
          L,
          rnd,
          e.hi,
          -0.03,
          false,
          // few tiles, seen from close by
          e.hi,
        );
      }
    }
    for (const u of [0, f.w]) {
      const a = f.at(u, H + 0.05, 0.13),
        b = f.at(u, H + 0.05, -T - 0.13),
        t = f.at(u, top + 0.03, -T / 2);
      w.paint(mat('lime', '#cfc4b0')).rand(0.1);
      if (u)
        w.poly(
          [a, b, t],
          [
            [0, 0],
            [T, 0],
            [T / 2, rise],
          ],
          0.9,
        );
      else
        w.poly(
          [b, a, t],
          [
            [0, 0],
            [T, 0],
            [T / 2, rise],
          ],
          0.9,
        );
    }
    capRun(w, f.at(0, top + 0.03, -T / 2), f.at(f.w, top + 0.03, -T / 2), ridge, rnd, 0.095, e.hi, true);
  } else if (Y.coping === 'mud') {
    const prof = [
        [0.05, -0.02],
        [0.06, 0.06],
        [-T * 0.2, 0.17],
        [-T * 0.8, 0.17],
        [-T - 0.06, 0.06],
        [-T - 0.05, -0.02],
      ],
      m = Math.max(1, Math.round(f.w / 0.8)),
      P = e.c.plot,
      h = side % 2 === 0,
      lo = (h ? P.x0 : P.z0) - OUTER_FACE,
      hi = (h ? P.x1 : P.z1) + OUTER_FACE;
    // how far an end lies from the corner of the yard, or null where the wall stops at a gate or at the house
    const [c0, c1] = [f.p0, f.p1].map(p => {
      const v = p[h ? 0 : 1],
        d = Math.min(v - lo, hi - v);
      return d <= OUTER_FACE + 0.01 ? d : null;
    });
    // the runs of two sides meet in a mitre
    const point = (k: number, i: number): V3 => {
      const [n, y] = prof[i],
        u = (k * f.w) / m;
      if (!k && c0 !== null) return f.at(-c0 - n, H + y, n);
      if (k === m && c1 !== null) return f.at(f.w + c1 + n, H + y, n);
      return f.at(u, H + y + 0.018 * noise(e.seed + 3, u * 1.3, i * 2.7 + side * 9), n);
    };
    w.paint(mat('mud', stone.tint)).rand(0.4);
    for (let k = 0; k < m; k++) {
      for (let i = 0; i + 1 < prof.length; i++)
        w.quad(
          point(k, i),
          point(k + 1, i),
          point(k + 1, i + 1),
          point(k, i + 1),
          (k * f.w) / m,
          i * 0.2,
          i === 0 || i === 4 ? 0.8 : 1,
        );
    }
    for (const k of [0, m]) {
      if ((k ? c1 : c0) !== null) continue;
      const p = prof.map((_, i) => point(k, i));
      if (!k) p.reverse();
      w.poly(
        p,
        p.map((_, i) => [i * 0.1, 0] as const),
        0.9,
      );
    }
  } else if (Y.coping === 'stone') {
    for (let u = 0; u < f.w - 0.02; ) {
      const L = 0.42 + 0.4 * rnd(),
        b = f.w - u - L < 0.3 ? f.w : u + L;
      w.paint(stone, 0, 0.9 + 0.28 * rnd()).rand(rnd());
      f.bar(w, u + 0.004, b - 0.004, H, H + 0.085 + 0.02 * rnd(), -T - 0.05 - 0.02 * rnd(), 0.05 + 0.02 * rnd(), '');
      u = b;
    }
  } else {
    looseTop(w, f, 0, f.w, H, T, stone, rnd);
  }
}
/** loose top course from u0 to u1, T deep, every stone different; `flat` = how high its stones are compared to a yard wall */
export function looseTop(
  w: SurfaceWriter,
  f: Face,
  u0: number,
  u1: number,
  H: number,
  T: number,
  stone: Mat,
  rnd: () => number,
  flat = 1,
): void {
  for (let u = u0; u < u1 - 0.02; ) {
    const L = 0.2 + 0.3 * rnd(),
      b = u1 - u - L < 0.18 ? u1 : u + L,
      h = (0.07 + 0.13 * rnd()) * flat,
      two = rnd() < 0.6,
      mid = -T * (0.35 + 0.3 * rnd());
    const put = (n0: number, n1: number, hh: number) => {
      w.paint(stone, 0, 0.78 + 0.45 * rnd()).rand(rnd());
      const t = 0.012 * (rnd() - 0.5);
      w.beam(
        f.at(u + 0.006, H - 0.02, n0),
        [f.rx * (b - u - 0.012), t, f.rz * (b - u - 0.012)],
        [0, hh + 0.02, 0],
        [f.nx * (n1 - n0), t, f.nz * (n1 - n0)],
        'y',
      );
    };
    if (two) {
      put(-T - 0.01 * rnd(), mid - 0.004, h * (0.8 + 0.4 * rnd()));
      put(mid + 0.004, 0.015 * rnd(), h);
    } else put(-T - 0.012 * rnd(), 0.015 * rnd(), h);
    u = b;
  }
}

// ------------------------------------------------------------------ grass, props
function tufts(
  e: BuildEnv,
  out: Sink,
  solids: R4[],
  roofed: R4[],
  stairs: R4[],
  segs: R4[],
  path: Set<string>,
  street: number,
  streetTo: number,
  y: (x: number, z: number) => number,
): void {
  const { c } = e,
    G = c.ground,
    P = c.plot,
    Y = c.spec.yard,
    rnd = e.rng(127),
    lane = laneOf(c),
    green = (m: Mat) => m.layer === LAYER.grass;
  const area = (G.x1 - G.x0) * (G.z1 - G.z0),
    want = Math.round(area * (e.hi ? 0.34 : 0.12));

  // grass by what it costs, so a heavier tuft in the kit does not eat the budget
  let left = Math.min(Math.round((e.hi ? 5000 : 1600) / Math.max(44, KIT.crt_grass_tuft?.tris ?? 44)), want);
  for (let tries = 0; tries < want * 5 && left > 0; tries++) {
    const x = G.x0 + 0.3 + rnd() * (G.x1 - G.x0 - 0.6),
      z = G.z0 + 0.3 + rnd() * (G.z1 - G.z0 - 0.6),
      k = rnd();
    if ((z > street - 0.1 && z < streetTo + 0.1) || within(lane, x, z, 0.1)) continue;
    if (path.has(`${Math.floor(x / UNIT)},${Math.floor(z / UNIT)}`)) continue;
    let d = 9;
    for (const r of solids) d = Math.min(d, distTo(r, x, z) - OUTER_FACE);
    for (const r of segs) d = Math.min(d, distTo(r, x, z));
    if (!c.land.flat && nearStep(e, x, z)) continue;
    if (d < 0.12 || roofed.some(r => distTo(r, x, z) < 0.1) || stairs.some(r => distTo(r, x, z) < 0.1)) continue;
    const inside = x > P.x0 && x < P.x1 && z > P.z0 && z < P.z1,
      lush = green(inside ? Y.ground : Y.outside);
    // weeds gather at the foot of walls
    if (k > (d < 0.4 ? 1 : lush ? 0.62 : inside ? 0.05 : 0.3)) continue;
    const q = 0.55 + 0.6 * rnd();
    out.kit.push(
      place('crt_grass_tuft', x, y(x, z) - 0.01, z, rnd() * 6.28, '#ffffff', 0, [q, q * (0.8 + 0.4 * rnd()), q]),
    );
    left--;
  }
  if (Y.rock > 0.05)
    for (let k = 0, n = Math.round(area * 0.02 * Y.rock * 3); k < n; k++) {
      const x = G.x0 + 0.8 + rnd() * (G.x1 - G.x0 - 1.6),
        z = G.z0 + 0.8 + rnd() * (G.z1 - G.z0 - 1.6);
      if (
        (x > P.x0 - 0.5 && x < P.x1 + 0.5 && z > P.z0 - 0.5) ||
        (z > street - 0.3 && z < streetTo + 0.3) ||
        within(lane, x, z, 0.3)
      )
        continue;
      const q = 0.35 + 0.55 * rnd(),
        id = rnd() < 0.6 ? 'crt_rock_a' : 'crt_rock_b';
      out.kit.push(place(id, x, y(x, z) - 0.06, z, rnd() * 6.28, '#ffffff', 0, [q, q * (0.8 + 0.4 * rnd()), q]));
    }
}
/** right at the edge of a set, above or below it */
const nearStep = (e: BuildEnv, x: number, z: number) => {
  const y = e.c.land.at(x, z);
  return [-0.28, 0.28].some(d => e.c.land.at(x + d, z) !== y || e.c.land.at(x, z + d) !== y);
};
function props(e: BuildEnv, out: Sink, y: (x: number, z: number) => number): void {
  const { c } = e;
  c.house.props.forEach((p, index) => {
    const info = KIT[p.k];
    if (!info) return;
    const x = p.x * PROP_UNIT,
      z = p.z * PROP_UNIT,
      i = clamp(p.y ?? 0, 0, c.storeys.length - 1),
      cx = Math.floor(x / UNIT),
      cz = Math.floor(z / UNIT),
      t = c.storeys[i],
      id = t.grid.get(cx, cz);
    let py = i ? c.base[i] + 0.014 : id ? 0.043 : y(x, z);
    if (info.place === 'roof') {
      let k = c.roofs.length - 1;
      for (; k >= 0; k--) {
        const r = c.roofs[k],
          v = r ? r.y(x, z) : NaN;
        if (!Number.isNaN(v)) {
          py = c.base[k] + c.height[k] + v + (r!.pitch > 0 ? 0.12 : (c.spec.roof.earth?.thickness ?? 0.12));
          break;
        }
      }
      if (k < 0) return;
    }
    py += LIFT[p.k] ?? 0;
    const sheltered = id !== 0 && t.rooms.get(id)!.k !== 'teras' && info.place !== 'roof',
      s = info.size,
      size = [s[0], s[1], s[2]] as const,
      rot = p.r * (Math.PI / 12);
    // trees and bushes differ a little in size, everything else is as made
    const grow = info.category === 'tree' || info.category === 'plant' ? 0.9 + 0.22 * e.chance(index, 131) : 1;
    const only = ONLY[p.k],
      q = place(p.k, x, py, z, rot, p.t ?? info.tint ?? '#ffffff', 7, [grow, grow, grow], sheltered);
    out.kit.push({ ...q, pick: out.picks.length, ...(only ? { only } : {}) });
    const C = Math.abs(Math.cos(rot)),
      S = Math.abs(Math.sin(rot)),
      hx = ((size[0] * C + size[2] * S) / 2) * 0.92,
      hz = ((size[0] * S + size[2] * C) / 2) * 0.92;
    const tree = info.category === 'tree',
      lean = tree ? 0.62 : 1;
    out.picks.push(
      pickBox('prop', i, x - hx * lean, py, z - hz * lean, x + hx * lean, py + size[1] * grow, z + hz * lean, {
        index,
        ...(only ? { only } : {}),
      }),
    );
  });
}
/** things that exist in one season only */
export const ONLY: Partial<Record<string, SeasonId>> = {
  crt_snowman: 'winter',
  crt_newyear_tree: 'winter',
  crt_snow_pile: 'winter',
  crt_leaf_pile: 'autumn',
};
