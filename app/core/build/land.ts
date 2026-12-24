// Raised ground: the tops of the sets, the walls of stones that hold them, the steps in front, and the hillside next to
// the plot. Everything stands on the same half metre cells as the plan; a wall reaches 0.15 m out of its grid line.
import type { Mat } from '../contracts.ts';
import { cellRects } from '../geo/overhang.ts';
import type { Pt } from '../geo/topology.ts';
import { OUTER_FACE } from '../geo/topology.ts';
import { floorCm } from '../ground.ts';
import type { Side } from '../model.ts';
import { clamp, LAYER, UNIT } from '../model.ts';
import { type BuildEnv, mat, pickQuads, plain, type Sink } from './env.ts';
import type { Face } from './face.ts';
import { OUT } from './kit.ts';
import type { V3 } from './mesh.ts';
import { faceTo, stair } from './shell.ts';
import { looseTop, noise, pebble, type R4 } from './site.ts';

const ROUGH = new Set<number>([LAYER.rubble, LAYER.rubble_lime, LAYER.rubble_dark, LAYER.basalt]);

/** a stretch of wall from a to b along one grid line; foot = it starts on the ground below, cope = its top is an edge */
interface Run {
  a: number;
  b: number;
  foot: boolean;
  cope: boolean;
  set: number;
}
/** the raised cells as rectangles, m: shade gathers at their feet */
export function raisedBoxes(e: BuildEnv): R4[] {
  const { land, ground: G } = e.c;
  if (land.flat) return [];
  const cells = new Set<string>();
  for (let z = Math.floor(G.z0 / UNIT); z < G.z1 / UNIT; z++)
    for (let x = Math.floor(G.x0 / UNIT); x < G.x1 / UNIT; x++) if (land.cell(x, z)) cells.add(`${x},${z}`);
  return cellRects(cells).map(r => ({
    x0: r.x * UNIT,
    z0: r.z * UNIT,
    x1: (r.x + r.w) * UNIT,
    z1: (r.z + r.d) * UNIT,
  }));
}
/** closed rooms of the upper storeys that stand on the ground, m */
export function roomsOnLand(e: BuildEnv): R4[] {
  const { land, storeys, base } = e.c;
  if (land.flat) return [];
  return storeys.flatMap((t, i) => {
    const g = t.grid,
      cells = new Set<string>();
    if (i)
      for (let z = g.z0; z < g.z0 + g.nz; z++)
        for (let x = g.x0; x < g.x0 + g.nx; x++) {
          const id = g.get(x, z);
          if (id && !t.isOpen(id) && Math.abs(land.cell(x, z) / 100 - base[i]) < 0.6) cells.add(`${x},${z}`);
        }
    return cellRects(cells).map(r => ({
      x0: r.x * UNIT,
      z0: r.z * UNIT,
      x1: (r.x + r.w) * UNIT,
      z1: (r.z + r.d) * UNIT,
    }));
  });
}

/** @param warp the uneven outline of the model base
 *  @param path cells of the way to the house where it is paved */
export function buildLand(e: BuildEnv, out: Sink, warp: (x: number, z: number) => Pt, path: ReadonlySet<string>): void {
  const { c } = e,
    { land, house, ground: G, storeys } = c,
    Y = c.spec.yard,
    w = out.s,
    seed = house.seed;
  if (land.flat) return;
  const X0 = Math.floor(G.x0 / UNIT + 1e-6),
    Z0 = Math.floor(G.z0 / UNIT + 1e-6),
    X1 = Math.ceil(G.x1 / UNIT - 1e-6),
    Z1 = Math.ceil(G.z1 / UNIT - 1e-6),
    W = X1 - X0;
  const level = new Int32Array(W * (Z1 - Z0));
  for (let z = Z0; z < Z1; z++) for (let x = X0; x < X1; x++) level[(z - Z0) * W + x - X0] = land.cell(x, z);
  /** outside the model the ground goes on as at its edge */
  const at = (x: number, z: number) => level[(clamp(z, Z0, Z1 - 1) - Z0) * W + clamp(x, X0, X1 - 1) - X0];
  const inPlot = (x: number, z: number) => {
    const q = house.yard;
    return x >= q.x && z >= q.z && x < q.x + q.w && z < q.z + q.d;
  };
  /** a floor of the house lies on this cell: the ground itself is not seen */
  const covered = (x: number, z: number) =>
    storeys.some((t, i) => t.grid.get(x, z) !== 0 && Math.abs(floorCm(house, i) - at(x, z)) < 5);
  /** up to where closed rooms stand on this cell, cm: their own walls hold the earth */
  const housed = (x: number, z: number) => {
    let top = 0;
    storeys.forEach((t, i) => {
      const id = t.grid.get(x, z);
      if (id && !t.isOpen(id) && floorCm(house, i) <= Math.max(top, at(x, z)) + 5) top = floorCm(house, i + 1);
    });
    return top;
  };

  /** Corner (i, j) of the ground that is at least `cm` high, pushed out to the face of its wall. (qx, qz) = the cell asking,
   *  seen from the corner: where two high cells touch only there, each gets a corner of its own. */
  const corner = (i: number, j: number, cm: number, qx: number, qz: number): Pt => {
    const low = (x: number, z: number) => (at(x, z) < cm ? 1 : 0),
      a = low(i - 1, j - 1),
      b = low(i, j - 1),
      d = low(i - 1, j),
      f = low(i, j);
    let sx = Math.sign(b + f - a - d),
      sz = Math.sign(d + f - a - b);
    if (a + b + d + f === 2 && a === f) {
      sx = -qx;
      sz = -qz;
    }
    return warp(clamp(i * UNIT + sx * OUTER_FACE, G.x0, G.x1), clamp(j * UNIT + sz * OUTER_FACE, G.z0, G.z1));
  };

  // ---------------- the tops
  const quads = new Map<number, V3[][]>(),
    mark = (set: number, q: V3[]) => {
      const l = quads.get(set);
      if (l) l.push(q);
      else quads.set(set, [q]);
    };
  const groups = new Map<string, { m: Mat; cells: [number, number][] }>(),
    tops = new Map<string, { set: number; cm: number; cells: Set<string> }>();
  for (let z = Z0; z < Z1; z++)
    for (let x = X0; x < X1; x++) {
      const cm = at(x, z);
      if (!cm || covered(x, z)) continue;
      const mine = inPlot(x, z),
        set = land.owner(x, z),
        m = !mine ? Y.outside : path.has(`${x},${z}`) ? Y.path : (Y.sets?.[set] ?? Y.ground),
        key = `${m.layer}${m.tint}`,
        g = groups.get(key);
      if (g) g.cells.push([x, z]);
      else groups.set(key, { m, cells: [[x, z]] });
      if (mine) {
        const k = `${set}:${cm}`,
          t = tops.get(k) ?? { set, cm, cells: new Set<string>() };
        t.cells.add(`${x},${z}`);
        tops.set(k, t);
      }
    }
  w.stage(0).rand(0.62);
  for (const { m, cells } of groups.values()) {
    w.paint(m);
    const ids = new Map<string, number>();
    const v = (i: number, j: number, cm: number, qx: number, qz: number) => {
      const p = corner(i, j, cm, qx, qz),
        key = `${p[0].toFixed(3)},${p[1].toFixed(3)},${cm}`;
      let id = ids.get(key);
      if (id === undefined) {
        const round: [number, number][] = [
            [i - 1, j - 1],
            [i, j - 1],
            [i - 1, j],
            [i, j],
          ],
          even = round.every(([x, z]) => at(x, z) === cm && !covered(x, z)),
          dark = round.some(([x, z]) => at(x, z) > cm || covered(x, z) || housed(x, z) > cm),
          rise = even
            ? 0.022 * (noise(seed, p[0] * 0.45, p[1] * 0.45) + 0.5 * noise(seed + 9, p[0] * 1.1, p[1] * 1.1))
            : 0;
        id = w.vertex(
          p[0],
          cm / 100 + rise,
          p[1],
          0,
          1,
          0,
          p[0],
          -p[1],
          (dark ? 0.7 : 1) * (0.97 + 0.06 * noise(seed + 5, p[0] * 0.8, p[1] * 0.8)),
        );
        ids.set(key, id);
      }
      return id;
    };
    for (const [x, z] of cells) {
      const cm = at(x, z),
        a = v(x, z + 1, cm, 1, -1),
        b = v(x + 1, z + 1, cm, -1, -1),
        d = v(x + 1, z, cm, -1, 1),
        f = v(x, z, cm, 1, 1);
      w.tri(a, b, d);
      w.tri(a, d, f);
    }
  }
  for (const { set, cm, cells } of tops.values())
    for (const r of cellRects(cells)) {
      const y = cm / 100 + 0.02,
        [x0, z0, x1, z1] = [r.x * UNIT, r.z * UNIT, (r.x + r.w) * UNIT, (r.z + r.d) * UNIT];
      mark(set, [
        [x0, y, z1],
        [x1, y, z1],
        [x1, y, z0],
        [x0, y, z0],
      ]);
    }

  // ---------------- the walls that hold them, one band per step in height
  const own = Y.wall && ROUGH.has(Y.wall.mat.layer) ? Y.wall.mat : c.spec.storeys[0].wall,
    stone: Mat = ROUGH.has(own.layer) ? { layer: own.layer, tint: own.tint } : mat('rubble', '#a59b8a'),
    levels = [...new Set(level)].filter(v => v > 0).sort((a, b) => a - b);
  levels.forEach((cm, k) => {
    const under = k ? levels[k - 1] : 0;
    for (const side of [0, 1, 2, 3] as Side[]) {
      const [nx, nz] = OUT[side],
        X = nz !== 0;
      const lines = X ? [Z0, Z1] : [X0, X1],
        along = X ? [X0, X1] : [Z0, Z1];
      for (let q = lines[0]; q < lines[1]; q++) {
        let run = null as Run | null;
        const close = () => {
          const r = run;
          run = null;
          if (!r) return;
          const line = side === 1 || side === 2 ? q + 1 : q,
            inward = side === 1 || side === 2 ? -1 : 1,
            P = (u: number, d: number) => (X ? corner(u, line, cm, d, inward) : corner(line, u, cm, inward, d)),
            y0 = under / 100 - (r.foot ? 0.1 : 0),
            y1 = cm / 100,
            f = faceTo(P(r.a, 1), P(r.b, -1), side, y0, y1),
            mid = Math.min(y1, under / 100 + 0.5);
          w.stage(0).paint(stone).rand(0.27);
          w.quad(
            f.at(0, y0),
            f.at(f.w, y0),
            f.at(f.w, mid),
            f.at(0, mid),
            r.a * UNIT,
            y0,
            r.foot ? [0.66, 0.66, 0.96, 0.96] : 0.96,
          );
          if (y1 > mid + 1e-3) w.quad(f.at(0, mid), f.at(f.w, mid), f.at(f.w, y1), f.at(0, y1), r.a * UNIT, mid, 1);
          if (r.set >= 0) mark(r.set, [f.at(0, y0, 0.02), f.at(f.w, y0, 0.02), f.at(f.w, y1, 0.02), f.at(0, y1, 0.02)]);
          if (r.cope) copes(e, out, f, y1, stone, side);
        };
        for (let u = along[0]; u <= along[1]; u++) {
          const [x, z] = X ? [u, q] : [q, u],
            ox = x + nx,
            oz = z + nz;
          let next: Run | null = null;
          if (u < along[1] && at(x, z) >= cm && at(ox, oz) < cm && housed(ox, oz) < cm) {
            const mine = inPlot(x, z);
            next = {
              a: u,
              b: u + 1,
              foot: at(ox, oz) === under,
              cope: at(x, z) === cm && !covered(x, z),
              set: mine ? land.owner(x, z) : -1,
            };
            // near its edge the model is uneven: piece by piece
            if (run && mine && run.set === next.set && run.foot === next.foot && run.cope === next.cope) {
              run.b = u + 1;
              continue;
            }
          }
          close();
          run = next;
        }
      }
    }
  });

  // ---------------- cut earth where the hillside ends with the model
  const rnd = e.rng(97),
    soil = { ...Y.earth, tint: '#4d3f2f' },
    pebbles = mat('rock', '#8a7f70');
  const cut = (x: number, z: number, side: Side) => {
    const cm = at(x, z);
    if (!cm) return;
    const [nx, nz] = OUT[side],
      X = nz !== 0,
      line = side === 1 || side === 2 ? 1 : 0,
      inward = line ? -1 : 1,
      A = X ? corner(x, z + line, cm, 1, inward) : corner(x + line, z, cm, inward, 1),
      B = X ? corner(x + 1, z + line, cm, -1, inward) : corner(x + line, z + 1, cm, inward, -1),
      f = faceTo(A, B, side, 0, cm / 100),
      u = X ? x * UNIT : z * UNIT,
      y = cm / 100;
    if (f.w < 0.02) return;
    w.stage(0).paint(soil).rand(0.3);
    w.quad(f.at(0, y - 0.12, 0.03), f.at(f.w, y - 0.12, 0.03), f.at(f.w, y), f.at(0, y), u, y, [0.92, 0.92, 1, 1]);
    w.paint(Y.earth).rand(0.32);
    w.quad(
      f.at(0, -0.13, 0.02),
      f.at(f.w, -0.13, 0.02),
      f.at(f.w, y - 0.1, 0.02),
      f.at(0, y - 0.1, 0.02),
      u,
      -0.13,
      [0.82, 0.82, 0.95, 0.95],
    );
    for (let n = Math.round(f.w * y * (0.5 + Y.rock) * (e.hi ? 1.2 : 0.4) * 2 * rnd()); n > 0; n--) {
      const p = f.at(f.w * rnd(), 0.1 + (y - 0.4) * rnd(), 0),
        s = 0.07 + 0.12 * rnd();
      if (p[1] > 0) pebble(w, pebbles, p[0] - nx * 0.01, p[1], p[2] - nz * 0.01, s * 1.4, s, s, rnd, 0.8);
    }
  };
  for (let x = X0; x < X1; x++) cut(x, Z0, 0);
  for (let z = Z0; z < Z1; z++) {
    cut(X0, z, 3);
    cut(X1 - 1, z, 1);
  }

  // ---------------- steps
  const slabs = plain(stone);
  for (const f of land.flights)
    stair(e, out, f.stair, { y1: f.y1, mat: { ...slabs, tint: slabs.tint }, side: stone, set: f.set });

  for (const [set, q] of quads) if (set >= 0) out.picks.push(pickQuads('set', 0, q, { index: set }));
}

/** loose stones along the edge, except where the steps arrive */
function copes(e: BuildEnv, out: Sink, f: Face, y: number, stone: Mat, side: Side): void {
  let spans: [number, number][] = [[0, f.w]];
  for (const s of e.c.land.flights) {
    if (s.stair.side !== side || Math.abs(s.y1 - y) > 0.01) continue;
    const X = side === 0 || side === 2,
      line = s.stair.gap.line * UNIT,
      p = X ? [s.stair.landing[0], line, s.stair.landing[1]] : [line, s.stair.landing[0], s.stair.landing[1]];
    // across the face: does the flight belong to this wall?
    if (Math.abs((X ? f.p0[1] : f.p0[0]) - line) > OUTER_FACE + 0.02) continue;
    const c0 = X ? p[0] : p[1],
      c1 = p[2],
      a0 = X ? f.p0[0] : f.p0[1],
      dir = X ? f.rx : f.rz,
      [u0, u1] = [(c0 - a0) * dir, (c1 - a0) * dir].sort((a, b) => a - b);
    spans = spans
      .flatMap(([a, b]): [number, number][] =>
        u1 <= a || u0 >= b
          ? [[a, b]]
          : [
              [a, Math.min(b, u0)],
              [Math.max(a, u1), b],
            ],
      )
      .filter(([a, b]) => b - a > 0.15);
  }
  const rnd = e.rng(side, f.p0[0] * 20, f.p0[1] * 20, 59);
  for (const [a, b] of spans) looseTop(out.s, f, a, b, y, 0.34, plain(stone), rnd, 0.7);
}
