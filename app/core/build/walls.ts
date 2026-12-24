// The skin of a storey: wall faces with their holes, then what makes a wall a himis, dugmeli, log or stone wall.
import type { Mat, Opening, StoreySpec } from '../contracts.ts';
import { wallTopProfile } from '../geo/roof.ts';
import type { Grid, LoopEdge, StoreyTopology } from '../geo/topology.ts';
import { bayRect, OUTER_FACE, offsetLoop, traceLoops } from '../geo/topology.ts';
import type { Hole } from '../geo/walls.ts';
import { headPolyline, latticeU, meshFace } from '../geo/walls.ts';
import { WOBBLE_STEP } from '../geo/wobble.ts';
import { bears } from '../ground.ts';
import type { Side } from '../model.ts';
import { clamp, UNIT } from '../model.ts';
import { type BuildEnv, mat } from './env.ts';
import { Face } from './face.ts';
import { sideOf } from './kit.ts';
import type { SurfaceWriter, V3 } from './mesh.ts';

/** window plane behind the outer face, m */
export const REVEAL = 0.18;
/** the timber casing of a kit window covers this much of the wall around its hole */
const CASING = 0.115;

export interface WallHole {
  hole: Hole;
  o: Opening | null;
  index: number;
  part: string;
}
export interface WallEdge {
  face: Face;
  storey: number;
  room: number;
  neighbour: number;
  side: Side;
  /** looks onto a gallery or eyvan */
  open: boolean;
  /** distance from the grid line; more than 0.15 where an upper storey leans out */
  out: number;
  lean: boolean;
  /** 1 = the next wall turns away (outer corner), -1 = inner corner, 0 = the wall goes on */
  turn: -1 | 0 | 1;
  turn0: -1 | 0 | 1;
  /** projects over the storey below */
  over: boolean;
  bay: number;
  holes: WallHole[];
  st: StoreySpec;
  mat: Mat;
  /** the wall, or a part of it, ends under a sloping roof */
  sloped: boolean;
  /** stretches of the face (u) that run up to a higher storey while the rest stops under a roof */
  through: [number, number][];
  /** profile of the roof along the face, relative to the wall plate */
  top: { u: number; y: number }[];
  plate: number;
  uo: number;
  units: LoopEdge | null;
}

const inside = (e: LoopEdge): [number, number] => {
  // the cell on the inner side of the edge, at its middle
  const mx = (e.a[0] + e.b[0]) / 2,
    mz = (e.a[1] + e.b[1]) / 2,
    dx = Math.sign(e.b[0] - e.a[0]),
    dz = Math.sign(e.b[1] - e.a[1]);
  return [Math.floor(mx + dz * 0.5 - (dz ? 0 : 0.01)), Math.floor(mz - dx * 0.5 - (dx ? 0 : 0.01))];
};
/** cells along both sides of an edge */
function* along(e: LoopEdge): Generator<{ in: [number, number]; out: [number, number] }> {
  const dx = Math.sign(e.b[0] - e.a[0]),
    dz = Math.sign(e.b[1] - e.a[1]),
    n = Math.abs(e.b[0] - e.a[0]) + Math.abs(e.b[1] - e.a[1]);
  for (let k = 0; k < n; k++) {
    const mx = e.a[0] + dx * (k + 0.5),
      mz = e.a[1] + dz * (k + 0.5);
    yield {
      in: [Math.floor(mx + dz * 0.5), Math.floor(mz - dx * 0.5)],
      out: [Math.floor(mx - dz * 0.5), Math.floor(mz + dx * 0.5)],
    };
  }
}

const solid = new WeakMap<StoreyTopology, Grid>();
/** the cells that have walls around them: an open balcony (bay of kind 'balkon') is a floor in the air, not a volume */
export function solidGrid(t: StoreyTopology): Grid {
  let g = solid.get(t);
  if (g) return g;
  const out = new Set<number>(),
    raw = t.grid;
  for (const r of t.rooms.values())
    if (!t.isOpen(r.id))
      for (const b of r.bays ?? []) {
        if (b.kind !== 'balkon') continue;
        const q = bayRect(r, b);
        for (let z = q.z; z < q.z + q.d; z++)
          for (let x = q.x; x < q.x + q.w; x++) if (raw.get(x, z) === r.id) out.add((z - raw.z0) * raw.nx + x - raw.x0);
      }
  if (!out.size) g = raw;
  else {
    const cells = raw.cells.slice();
    for (const k of out) cells[k] = 0;
    g = {
      x0: raw.x0,
      z0: raw.z0,
      nx: raw.nx,
      nz: raw.nz,
      cells,
      get(x, z) {
        const i = x - raw.x0,
          j = z - raw.z0;
        return i < 0 || j < 0 || i >= raw.nx || j >= raw.nz ? 0 : cells[j * raw.nx + i];
      },
    };
  }
  solid.set(t, g);
  return g;
}

/** all outer walls of storey i with their holes, looks and corners */
export function wallLoops(e: BuildEnv, i: number): WallEdge[][] {
  const { c } = e,
    { spec } = c,
    t = c.storeys[i],
    low = c.storeys[i - 1],
    up = c.storeys[i + 1];
  const roof = c.roofs[i],
    plate = c.base[i] + c.height[i];
  const grid = solidGrid(t),
    below = low && solidGrid(low),
    above = up && solidGrid(up);
  const loops = traceLoops(
    grid,
    id => !t.isOpen(id),
    (a, b) => `${a}:${b}`,
  );
  return loops.map(lp => {
    const lean = lp.map(s => {
      if (!i || !spec.jetty || t.isOpen(s.outId)) return false;
      for (const q of along(s)) if (below.get(...q.out) || bears(c.land, ...q.out, c.base[i])) return false;
      return true;
    });
    const edges = offsetLoop(
      lp,
      lean.map(l => OUTER_FACE + (l ? spec.jetty : 0)),
    );
    let uo = 0,
      last = 0;
    const out = cutCorners(
      e,
      i,
      edges.map((g): WallEdge => {
        const s = g.src >= 0 ? lp[g.src] : null;
        if (s) last = g.src;
        const ref = lp[last],
          room = t.rooms.get(ref.inId)!,
          face = new Face(g.p0, g.p1, c.base[i] - (i ? 0 : 0.04), plate);
        const side = sideOf(face.nx, face.nz),
          open = !!s && t.isOpen(s.outId);
        const [cx, cz] = s ? inside(s) : [0, 0];
        const bay = s
          ? (room.bays ?? []).findIndex(b => {
              const r = bayRect(room, b);
              return cx >= r.x && cx < r.x + r.w && cz >= r.z && cz < r.z + r.d;
            })
          : -1;
        const drawn = s ? (room.faces?.[side]?.finish ?? room.finish) : room.finish,
          kind = bay < 0 ? '' : room.bays![bay].kind;
        const own =
          drawn ??
          (kind === 'tas'
            ? spec.storeys[i].finish === 'basalt'
              ? 'basalt'
              : 'ashlar'
            : kind === 'kafes'
              ? 'boards'
              : undefined);
        const st = e.look(i, own);
        let over = false;
        if (s && i)
          for (const q of along(s)) if (!below.get(...q.in) && !bears(c.land, ...q.in, c.base[i])) over = true;
        // under a sloping roof the wall ends below the tiles; under a higher storey it runs through
        const top = roof ? wallTopProfile(roof, g.p0, g.p1).map(q => ({ u: q.t * face.w, y: q.y })) : [];
        // which stretches of the face have a storey standing on them
        const through: [number, number][] = [];
        let bare = !s;
        if (s && up)
          for (const q of along(s)) {
            if (!above.get(...q.in)) {
              bare = true;
              continue;
            }
            const dx = Math.sign(s.b[0] - s.a[0]),
              dz = Math.sign(s.b[1] - s.a[1]);
            const u = ((q.in[0] + 0.5) * UNIT - face.p0[0]) * dx + ((q.in[1] + 0.5) * UNIT - face.p0[1]) * dz;
            const a = u - UNIT / 2,
              b = u + UNIT / 2,
              last = through[through.length - 1];
            if (last && a - last[1] < 0.01) last[1] = b;
            else through.push([a, b]);
          }
        else bare = true;
        for (const q of through) {
          if (q[0] < UNIT / 2) q[0] = 0;
          if (q[1] > face.w - UNIT / 2) q[1] = face.w;
        }
        // any part that has only tiles over it ends below them
        const sloped = !!roof && roof.pitch > 0 && bare;
        if (sloped) face.y1 = plate + Math.min(0, ...top.map(q => q.y)) - 0.04;
        const r: WallEdge = {
          face,
          storey: i,
          room: ref.inId,
          neighbour: s ? s.outId : 0,
          side,
          open,
          out: s && lean[g.src] ? OUTER_FACE + spec.jetty : OUTER_FACE,
          lean: !!s && lean[g.src],
          turn: 0,
          turn0: 0,
          over,
          bay,
          holes: [],
          st,
          mat: open && !own ? st.inner : st.wall,
          top,
          plate,
          uo,
          units: s,
          sloped,
          through: sloped ? through : [],
        };
        uo += face.w;
        if (s) addHoles(e, r, s);
        return r;
      }),
    );
    out.forEach((r, k) => {
      const n = out[(k + 1) % out.length],
        d = n.face.nx * r.face.rx + n.face.nz * r.face.rz;
      r.turn = n.turn0 = d > 0.5 ? 1 : d < -0.5 ? -1 : 0;
    });
    // one flat wall of several rooms under a gable: all of it ends at the same height, so its top band runs straight
    for (let pass = 0; pass < 2; pass++)
      out.forEach((r, k) => {
        const n = out[(k + 1) % out.length];
        if (r.turn || !r.sloped || !n.sloped || n === r) return;
        if (Math.abs((n.face.p0[0] - r.face.p0[0]) * r.face.nx + (n.face.p0[1] - r.face.p0[1]) * r.face.nz) > 0.01)
          return;
        r.face.y1 = n.face.y1 = Math.min(r.face.y1, n.face.y1);
      });
    for (const r of out) fitHoles(r);
    return out;
  });
}

/** many-sided bays: the outer corners are cut at 45 degrees and the cut faces get a window of their own */
function cutCorners(e: BuildEnv, i: number, loop: WallEdge[]): WallEdge[] {
  const t = e.c.storeys[i],
    roof = e.c.roofs[i],
    n = loop.length,
    c0 = new Array<number>(n).fill(0),
    c1 = new Array<number>(n).fill(0);
  const bayOf = (r: WallEdge) => {
    const b = r.bay < 0 ? undefined : t.rooms.get(r.room)?.bays?.[r.bay];
    return b?.kind === 'cokgen' ? b : undefined;
  };
  loop.forEach((r, k) => {
    if (bayOf(r)?.side !== r.side) return;
    const p = (k + n - 1) % n,
      q = (k + 1) % n,
      A = loop[p],
      B = loop[q];
    if ([A, B].some(x => !bayOf(x) || x.bay !== r.bay || x.room !== r.room)) return;
    const c = Math.min(0.62 * Math.min(A.face.w, B.face.w), 0.28 * r.face.w);
    if (c >= 0.2) c1[p] = c0[k] = c1[k] = c0[q] = c;
  });
  if (!c0.some(v => v > 0)) return loop;
  const out: WallEdge[] = [],
    on = (f: Face, u: number): [number, number] => [f.p0[0] + f.rx * u, f.p0[1] + f.rz * u];
  const make = (
    r: WallEdge,
    p0: [number, number],
    p1: [number, number],
    du: number,
    holes: WallHole[],
    slant: boolean,
  ): WallEdge => {
    const face = new Face(p0, p1, r.face.y0, r.face.y1);
    const top = !roof
      ? []
      : slant
        ? [
            { u: 0, y: roof.y(...p0) },
            { u: face.w, y: roof.y(...p1) },
          ]
        : wallTopProfile(roof, p0, p1).map(q => ({ u: q.t * face.w, y: q.y }));
    return {
      ...r,
      face,
      holes,
      top: top.some(q => Number.isNaN(q.y)) ? r.top : top,
      uo: r.uo + du,
      units: slant ? null : r.units,
    };
  };
  loop.forEach((r, k) => {
    const a = c0[k],
      b = c1[k],
      f = r.face;
    if (!a && !b) {
      out.push(r);
      return;
    }
    const W = f.w - a - b,
      wins = r.holes.filter(h => h.o?.k === 'w'),
      light = r.holes.find(h => !h.o);
    const fits = (h: WallHole) => h.hole.u - h.hole.w / 2 > 0.1 && h.hole.u + h.hole.w / 2 < W - 0.1;
    const moved = r.holes
      .filter(h => h.o && (h.o.k === 'd' || !(a && b)))
      .map(h => ({ ...h, hole: { ...h.hole, u: h.hole.u - a } }))
      .filter(fits);
    const window = (h: WallHole, u: number, w: number): WallHole[] => [
      { ...h, hole: { ...h.hole, u, w } },
      ...(light && light.hole.w <= w ? [{ ...light, index: h.index, hole: { ...light.hole, u } }] : []),
    ];
    if (a && b && wins.length && !moved.length) {
      const w0 = wins[0].hole.w,
        ww = Math.min(w0, W - 0.2),
        m = Math.min(wins.length, Math.max(1, Math.floor((W - 0.06) / (ww + 0.14)))),
        first = (wins.length - m) >> 1;
      if (ww >= 0.34)
        for (let q = 0; q < m; q++) moved.push(...window(wins[first + q], W / 2 + (q - (m - 1) / 2) * (ww + 0.14), ww));
    }
    out.push(
      make(
        r,
        on(f, a),
        on(f, f.w - b),
        a,
        moved.sort((p, q) => p.hole.u - q.hole.u),
        false,
      ),
    );
    if (!b) return;
    const nx = loop[(k + 1) % n],
      front = bayOf(r)!.side === r.side ? r : nx,
      L = b * Math.SQRT2,
      src = front.holes.filter(h => h.o?.k === 'w'),
      like = src[front === r ? src.length - 1 : 0],
      w = like ? Math.min(like.hole.w, L - 0.2) : 0;
    const top = front.holes.find(h => !h.o);
    out.push(
      make(
        front,
        on(f, f.w - b),
        on(nx.face, c0[(k + 1) % n]),
        0,
        w < 0.34
          ? []
          : [
              { ...like, hole: { ...like.hole, u: L / 2, w } },
              ...(top && top.hole.w <= w ? [{ ...top, index: like.index, hole: { ...top.hole, u: L / 2 } }] : []),
            ],
        true,
      ),
    );
  });
  return out;
}

function addHoles(e: BuildEnv, r: WallEdge, s: LoopEdge): void {
  const { layout, spec, base } = e.c,
    f = r.face,
    y = base[r.storey];
  const axis = s.a[1] === s.b[1] ? 'x' : 'z',
    a = axis === 'x' ? 0 : 1,
    line = axis === 'x' ? s.a[1] : s.a[0],
    sg = Math.sign(s.b[a] - s.a[a]);
  const lo = Math.min(s.a[a], s.b[a]) * UNIT,
    hi = Math.max(s.a[a], s.b[a]) * UNIT;
  layout.openings.forEach((o, index) => {
    if (o.storey !== r.storey || o.axis !== axis || o.line !== line || o.c <= lo || o.c >= hi) return;
    r.holes.push({
      o,
      index,
      part: o.part,
      hole: { u: (o.c - f.p0[a]) * sg, w: o.w, sill: y + o.sill, top: y + o.top, arch: o.arch },
    });
  });
  const room = e.c.storeys[r.storey].rooms.get(r.room)!,
    H = e.c.height[r.storey];
  // the door out to an open balcony, in the wall it hangs on
  (room.bays ?? []).forEach(b => {
    if (b.kind !== 'balkon' || e.c.storeys[r.storey].isOpen(room.id) || b.side !== r.side) return;
    const q = bayRect(room, b),
      h = axis === 'x';
    if (e.c.storeys[r.storey].grid.get(q.x, q.z) !== room.id) return;
    const own = b.side === 0 ? q.z + q.d : b.side === 2 ? q.z : b.side === 3 ? q.x + q.w : q.x;
    const a0 = (h ? q.x : q.z) * UNIT,
      a1 = a0 + b.w * UNIT;
    if (own !== line || a1 <= lo + 0.01 || a0 >= hi - 0.01) return;
    const d = spec.doors.room,
      dw = Math.min(d.w, a1 - a0 - 0.2),
      dh = Math.min(d.h, H - 0.28);
    if (dw < 0.55 || dh < 1.4) return;
    const put = (
      c: number,
      w: number,
      sill: number,
      top: number,
      kind: 'w' | 'd',
      part: string,
      arch: Hole['arch'],
    ) => {
      const o: Opening = {
        k: kind,
        storey: r.storey,
        axis,
        line,
        c,
        w,
        sill,
        top,
        arch,
        room: room.id,
        other: 0,
        face: b.side,
        cls: kind === 'd' ? 'room' : 'main',
        part,
        street: false,
      };
      r.holes.push({ o, index: -1, part, hole: { u: (c - f.p0[a]) * sg, w, sill: y + sill, top: y + top, arch } });
    };
    const mid = (a0 + a1) / 2,
      narrow = dw < d.w * 0.8;
    put(mid, dw, 0, dh, 'd', narrow ? 'opn_door_plank_single' : d.part, narrow ? 'flat' : d.arch);
    const win = spec.windows.classes.main,
      side = (a1 - a0 - dw) / 2;
    if (side >= win.w + 0.3)
      for (const k of [-1, 1])
        put(
          mid + k * (dw / 2 + side / 2),
          win.w,
          Math.min(win.sill, dh - 0.5),
          Math.min(win.sill + win.h, H - 0.25),
          'w',
          win.part,
          win.arch,
        );
  });
  // a closed room whose side is left open (a shed, a workshop front): one wide dark opening, no wall across it
  if (!e.c.storeys[r.storey].isOpen(room.id) && room.open?.includes(r.side) && !r.holes.length && f.w > 0.9) {
    r.holes.push({
      o: null,
      index: -1,
      part: '',
      hole: { u: f.w / 2, w: f.w - 0.44, sill: y + (r.storey ? 0.02 : 0.01), top: y + H - 0.32, arch: 'flat' },
    });
  }

  const tl = spec.topLight;
  if (tl && !r.open && e.chance(r.storey, r.side, 71) < tl.chance)
    for (const h of [...r.holes]) {
      if (h.o?.k !== 'w' || h.o.cls !== 'main' || !tl.rooms.includes(e.c.storeys[r.storey].rooms.get(r.room)!.k))
        continue;
      const sill = h.hole.top + tl.gap,
        top = sill + tl.h;
      if (top > f.y1 - 0.12) continue;
      r.holes.push({
        o: null,
        index: h.index,
        part: tl.part,
        hole: { u: h.hole.u, w: tl.w, sill, top, arch: tl.part.endsWith('square') ? 'flat' : 'round' },
      });
    }
  r.holes.sort((p, q) => p.hole.u - q.hole.u || p.hole.sill - q.hole.sill);
}

/**
 * A hole the layout measured along the grid line can miss the face it ends up in: a leaning storey moves the side walls of a
 * cumba outward, and a wall that juts out next to it takes a strip away. Such a hole slides into the wall, or is left out.
 */
function fitHoles(r: WallEdge): void {
  const W = r.face.w,
    m0 = r.turn0 < 0 ? 0.13 : 0.06,
    m1 = r.turn < 0 ? 0.13 : 0.06;
  const bad = (h: Hole) =>
    h.u - h.w / 2 < (r.turn0 < 0 ? 0.1 : 0.025) || h.u + h.w / 2 > W - (r.turn < 0 ? 0.1 : 0.025);
  for (const q of r.holes.filter(h => h.o && bad(h.hole))) {
    const h = q.hole,
      w = Math.min(h.w, W - m0 - m1),
      min = q.o!.k === 'd' ? 0.65 : 0.36;
    const u = clamp(h.u, m0 + w / 2, W - m1 - w / 2);
    const clash =
      w < min ||
      r.holes.some(
        p =>
          p !== q &&
          p.index !== q.index &&
          Math.abs(p.hole.u - u) < (p.hole.w + w) / 2 + 0.08 &&
          p.hole.sill < h.top &&
          p.hole.top > h.sill,
      );
    const lights = r.holes.filter(p => !p.o && p.part && p.index === q.index && q.index >= 0);
    if (clash) r.holes = r.holes.filter(p => p !== q && !lights.includes(p));
    else {
      for (const p of lights) p.hole = { ...p.hole, u };
      q.hole = { ...h, u, w };
    }
  }
}

// ------------------------------------------------------------------ the wall itself
/** paints a face with holes, their reveals and a dark back. `ao(y)` darkens the foot and the head of the wall */
export function wallFace(
  e: BuildEnv,
  w: SurfaceWriter,
  f: Face,
  m: Mat,
  uo: number,
  ao: (y: number) => number,
  depth = REVEAL,
  back = true,
): void {
  if (f.w < 1e-3 || f.y1 - f.y0 < 0.02) return;
  const axisAligned = Math.abs(f.rx) > 0.999 || Math.abs(f.rz) > 0.999;
  const g = meshFace({
    width: f.w,
    y0: f.y0,
    y1: f.y1,
    holes: f.holes,
    extraU: axisAligned ? latticeU(f.p0, f.p1, WOBBLE_STEP) : [],
    detail: e.hi ? 1 : 0.5,
  });
  f.holes = g.holes;
  w.paint(m);
  const ids = new Map<number, number>();
  const vert = (q: readonly [number, number]): number => {
    const k = Math.round(q[0] * 1e4) * 1048576 + Math.round((q[1] + 1) * 1e4);
    let v = ids.get(k);
    if (v === undefined) {
      const p = f.at(q[0], q[1]);
      ids.set(k, (v = w.vertex(p[0], p[1], p[2], f.nx, 0, f.nz, uo + q[0], q[1], ao(q[1]))));
    }
    return v;
  };
  for (const t of g.tris) w.tri(vert(t[0]), vert(t[1]), vert(t[2]));
  if (!depth) return;
  g.outlines.forEach(line => {
    w.paint(m);
    for (let k = 0; k < line.length; k++) {
      const a = line[k],
        b = line[(k + 1) % line.length];
      if (Math.abs(a[0] - b[0]) < 1e-5 && Math.abs(a[1] - b[1]) < 1e-5) continue;
      const A = ao(a[1]) * 0.9,
        B = ao(b[1]) * 0.9;
      w.quad(
        f.at(a[0], a[1], 0),
        f.at(b[0], b[1], 0),
        f.at(b[0], b[1], -depth),
        f.at(a[0], a[1], -depth),
        uo + a[0],
        a[1],
        [A, B, B * 0.62, A * 0.62],
      );
    }
    if (!back) return;
    // whatever stands in the hole hides this; it shows while the window is still loading
    w.paint(DARK);
    let cu = 0,
      cy = 0;
    for (const q of line) {
      cu += q[0] / line.length;
      cy += q[1] / line.length;
    }
    const o = f.at(cu, cy, -depth),
      mid = w.vertex(o[0], o[1], o[2], f.nx, 0, f.nz, 0, 0);
    const ring = line.map(q => {
      const p = f.at(q[0], q[1], -depth);
      return w.vertex(p[0], p[1], p[2], f.nx, 0, f.nz, 0, 0);
    });
    ring.forEach((v, k) => w.tri(mid, v, ring[(k + 1) % ring.length]));
  });
}
const DARK: Mat = mat('flat', '#15110d', 32);

/** strips between the top of a wall and the roof above it (gable triangles) */
export function gableFill(
  w: SurfaceWriter,
  f: Face,
  prof: readonly { u: number; y: number }[],
  plate: number,
  from: number,
  uo: number,
  n = 0,
): boolean {
  let any = false;
  for (let k = 0; k + 1 < prof.length; k++) {
    const a = prof[k],
      b = prof[k + 1],
      ya = plate + a.y - 0.04,
      yb = plate + b.y - 0.04;
    if (ya <= from + 0.005 && yb <= from + 0.005) continue;
    any = true;
    let ua = a.u,
      ub = b.u,
      ta = ya,
      tb = yb;
    // start where the roof passes the top of the wall
    if (ta < from) {
      ua += ((ub - ua) * (from - ta)) / (tb - ta);
      ta = from;
    }
    if (tb < from) {
      ub -= ((ub - ua) * (from - tb)) / (ta - tb);
      tb = from;
    }
    const pts: V3[] = [f.at(ua, from, n), f.at(ub, from, n)],
      uv: [number, number][] = [
        [uo + ua, from],
        [uo + ub, from],
      ];
    if (tb > from + 1e-4) {
      pts.push(f.at(ub, tb, n));
      uv.push([uo + ub, tb]);
    }
    if (ta > from + 1e-4) {
      pts.push(f.at(ua, ta, n));
      uv.push([uo + ua, ta]);
    }
    if (pts.length > 2) w.poly(pts, uv, 0.82);
  }
  return any;
}

// ------------------------------------------------------------------ dressing
/** breaks a long timber into pieces of believable length, each with its own tone */
export function timber(
  w: SurfaceWriter,
  f: Face,
  m: Mat,
  rnd: () => number,
  u0: number,
  u1: number,
  y0: number,
  y1: number,
  n0: number,
  n1: number,
  skip = 'z',
  long = 3.6,
): void {
  let a = u0;
  while (a < u1 - 1e-3) {
    let b = a + long * (0.65 + 0.6 * rnd());
    if (u1 - b < long * 0.35) b = u1;
    w.paint(m, 0, 0.84 + 0.3 * rnd()).rand(rnd());
    f.bar(w, a, b, y0, y1, n0, n1 * (0.9 + 0.2 * rnd()), skip);
    a = b;
  }
}

/** foot, corners, bands, frames and claddings of one wall edge */
export function dress(e: BuildEnv, w: SurfaceWriter, r: WallEdge, next: WallEdge, band: boolean): void {
  const f = r.face,
    st = r.st,
    rnd = e.rng(r.storey, r.side, f.p0[0] * 20, f.p0[1] * 20, 5);
  let y0 = f.y0,
    y1 = f.y1;
  // ---------------- foot
  const p = st.plinth;
  if (p && r.storey === 0) {
    w.paint(p).rand(0.31);
    for (const [a, b] of f.spans(f.y0, p.h)) {
      const b1 = b > f.w - 1e-3 && r.turn > 0 ? b + p.out : b;
      f.bar(w, a, b1, f.y0, p.h, 0, p.out, 'zy', (_x, y) => (y ? 0.95 : 0.7));
    }
    y0 = p.h;
  }
  // ---------------- band along the top
  const bd = st.band;
  if (bd && band && !r.open) {
    const b1 = f.w + (r.turn > 0 ? bd.out : 0);
    if (bd.kind === 'stone') {
      // a small cornice of cut stones
      let a = 0;
      const n = Math.max(1, Math.round(b1 / 0.75)),
        L = b1 / n;
      for (let k = 0; k < n; k++, a += L) {
        w.paint(bd, 0, 0.93 + 0.14 * rnd()).rand(rnd());
        f.bar(w, a + 0.003, a + L - 0.003, y1 - bd.h, y1 - bd.h * 0.45, 0, bd.out * 0.55, 'z');
        f.bar(w, a + 0.003, a + L - 0.003, y1 - bd.h * 0.45, y1, 0, bd.out, 'z');
      }
    } else timber(w, f, bd, rnd, 0, b1, y1 - bd.h, y1, 0, bd.out);
    y1 -= bd.h;
  }
  // ---------------- outer corner between this wall and the next
  const cr = st.corner;
  if (cr && r.turn > 0 && !(r.open && next.open)) {
    const g = next.face,
      top = Math.min(f.y1, g.y1),
      W = f.w;
    const block = (la: number, lb: number, a: number, b: number, o: number) =>
      w.beam(
        f.at(W - la, a, -lb),
        [f.rx * (la + o), 0, f.rz * (la + o)],
        [0, b - a, 0],
        [f.nx * (lb + o), 0, f.nz * (lb + o)],
      );
    if (cr.kind === 'timber') {
      w.paint(cr, 0, 0.9 + 0.2 * rnd()).rand(rnd());
      block(cr.w, cr.w, y0, top - (band && bd ? bd.h * 0.5 : 0), cr.out);
    } else {
      let y = y0,
        k = (rnd() * 2) | 0;
      while (y < top - 0.05) {
        const h = Math.min(0.24 + 0.1 * rnd(), top - y),
          long = 0.4 + 0.12 * rnd(),
          short = 0.22 + 0.06 * rnd();
        w.paint(cr, 0, 0.86 + 0.26 * rnd()).rand(rnd());
        block(k % 2 ? long : short, k % 2 ? short : long, y + 0.006, y + h - 0.006, cr.out * (0.6 + 0.7 * rnd()));
        y += h;
        k++;
      }
    }
  }
  if (r.open && st.frame !== 'dugmeli' && st.frame !== 'hatil') return;
  const cw = st.corner?.kind === 'timber' ? st.corner.w : 0.13;
  switch (st.frame) {
    case 'himis':
      himis(w, r, rnd, y0, y1, cw);
      break;
    case 'goz':
    case 'muska':
      lattice(e, w, r, rnd, y0, y1, cw, st.frame === 'muska');
      break;
    case 'hatil':
    case 'dugmeli':
      bonded(w, r, rnd, y0, y1);
      break;
  }
  if (st.finish === 'boards') siding(w, r, rnd, y0, y1);
  if (st.finish === 'log') logs(w, r, rnd, y0, f.y1);
  // ---------------- timber lintels in rubble and mud
  if (['rubble', 'mud', 'adobe', 'rubble_hatil'].includes(st.finish))
    for (const h of f.holes) {
      if (h.arch !== 'flat' || h.w < 0.45) continue;
      const a = Math.max(0.02, h.u - h.w / 2 - 0.24 - 0.1 * rnd()),
        b = Math.min(f.w - 0.02, h.u + h.w / 2 + 0.24 + 0.1 * rnd());
      w.paint(st.frameMat, 0, 0.85 + 0.25 * rnd()).rand(rnd());
      f.bar(w, a, b, h.top, Math.min(h.top + 0.17, f.y1 - 0.01), 0, 0.012, 'z');
    }
}

/** posts at corners and openings, rails at sill and head, braces in the blind bays */
function himis(w: SurfaceWriter, r: WallEdge, rnd: () => number, y0: number, y1: number, cw: number): void {
  const f = r.face,
    m = r.st.frameMat,
    T = 0.12,
    O = 0.016,
    W = f.w;
  if (W < 0.3) return;
  const wins = r.holes.filter(h => h.o?.k === 'w' && h.hole.w > 0.35 && f.holes.includes(h.hole)).map(h => h.hole);
  const all = r.holes.filter(h => f.holes.includes(h.hole) && h.o).map(h => h.hole);
  const sill = wins.length ? Math.min(...wins.map(h => h.sill)) - 0.05 : y0 + 0.85;
  const head = all.length ? Math.max(...all.map(h => h.top)) + CASING : y1 - 0.55;
  // posts: [from, to]
  const posts: [number, number][] = [
    [0, cw],
    [W - cw, W],
  ];
  const free = (a: number, b: number) => !posts.some(p => a < p[1] + 0.1 && b > p[0] - 0.1);
  for (const h of all) {
    const l = h.u - h.w / 2 - CASING,
      q = h.u + h.w / 2 + CASING;
    if (free(l - T, l)) posts.push([l - T, l]);
    if (free(q, q + T)) posts.push([q, q + T]);
  }
  posts.sort((a, b) => a[0] - b[0]);
  const bays: { a: number; b: number; hole: Hole | null }[] = [];
  const add: [number, number][] = [];
  for (let k = 0; k + 1 < posts.length; k++) {
    const a = posts[k][1],
      b = posts[k + 1][0],
      hole = all.find(h => h.u > a && h.u < b) ?? null;
    if (hole) {
      bays.push({ a, b, hole });
      continue;
    }
    const n = Math.max(1, Math.round((b - a) / 1.05)),
      s = (b - a + T) / n;
    for (let j = 0; j < n; j++) {
      bays.push({ a: a + j * s, b: a + (j + 1) * s - T, hole: null });
      if (j) add.push([a + j * s - T, a + j * s]);
    }
  }
  const put = (u0: number, u1: number, a: number, b: number, o = O) => {
    w.paint(m, 0, 0.84 + 0.3 * rnd()).rand(rnd());
    f.bar(w, u0, u1, a, b, 0, o * (0.85 + 0.35 * rnd()), 'z');
  };
  for (const [a, b] of [...posts, ...add]) for (const [c, d] of f.rises(a, b, 0, y0, y1)) put(a, b, c, d, O * 1.15);
  for (const [a, b] of f.spans(y0, y0 + T)) timber(w, f, m, rnd, a, b, y0, y0 + T, 0, O * 1.3);
  for (const [a, b] of f.spans(y1 - T, y1)) timber(w, f, m, rnd, a, b, y1 - T, y1, 0, O * 1.3);
  bays.forEach((q, k) => {
    const bw = q.b - q.a;
    if (bw < 0.12) return;
    if (q.hole) {
      const s = q.hole.sill - 0.05,
        h = q.hole.top + CASING;
      if (s - T > y0 + T) {
        put(q.a, q.b, s - T, s);
        if (bw > 0.75) put((q.a + q.b - T) / 2, (q.a + q.b + T) / 2, y0 + T, s - T, O * 0.8);
      }
      if (h + T < y1 - T) put(q.a, q.b, h, h + T);
      return;
    }
    const s = clamp(sill, y0 + T + 0.3, y1 - T - 0.6),
      h = clamp(head, s + 0.5, y1 - T - 0.02);
    put(q.a, q.b, s - T, s);
    if (h + T < y1 - T - 0.05) put(q.a, q.b, h, h + T);
    if (bw < 0.4) return;
    // braces rise towards the nearer end of the wall
    const left = (q.a + q.b) / 2 < W / 2,
      t = Math.min(h, y1 - T);
    if (k === 0 || k === bays.length - 1 || rnd() < 0.55) {
      w.paint(m, 0, 0.84 + 0.3 * rnd()).rand(rnd());
      if (left) f.brace(w, q.b, s, q.a, t, T * 0.9, 0, O * 0.8);
      else f.brace(w, q.a, s, q.b, t, T * 0.9, 0, O * 0.8);
    } else put((q.a + q.b - T) / 2, (q.a + q.b + T) / 2, s, t, O * 0.8);
  });
}

/** Black Sea filling: a grid of thin laths with a stone in each eye, or triangles (muska) */
function lattice(
  e: BuildEnv,
  w: SurfaceWriter,
  r: WallEdge,
  rnd: () => number,
  y0: number,
  y1: number,
  cw: number,
  muska: boolean,
): void {
  const f = r.face,
    m = r.st.frameMat,
    W = f.w,
    T = 0.11,
    S = 0.042,
    O = 0.014;
  if (W < 0.3) return;
  const nx = Math.max(1, Math.round((W - 2 * cw) / (muska ? 0.36 : 0.27))),
    dx = (W - 2 * cw) / nx;
  const ny = Math.max(1, Math.round((y1 - y0 - 2 * T) / (muska ? 0.36 : 0.235))),
    dy = (y1 - y0 - 2 * T) / ny;
  const tone = () => w.paint(m, 0, 0.82 + 0.34 * rnd()).rand(rnd());
  for (const [a, b] of f.spans(y0, y0 + T)) timber(w, f, m, rnd, a, b, y0, y0 + T, 0, O * 1.8);
  for (const [a, b] of f.spans(y1 - T, y1)) timber(w, f, m, rnd, a, b, y1 - T, y1, 0, O * 1.8);
  const every = Math.max(3, Math.round(1.5 / dx));
  for (let i = 0; i <= nx; i++) {
    const big = i === 0 || i === nx || i % every === 0,
      t = big ? T : S,
      u = cw + i * dx;
    const a = i === 0 ? 0 : i === nx ? W - cw : u - t / 2,
      b = i === 0 ? cw : i === nx ? W : u + t / 2;
    for (const [c, d] of f.rises(a, b, 0.09, y0 + T, y1 - T)) {
      tone();
      f.bar(w, a, b, c, d, 0, big ? O * 1.6 : O, 'zyY');
    }
  }
  for (let j = 1; j < ny; j++) {
    const y = y0 + T + j * dy;
    for (const [a, b] of f.spans(y - S / 2, y + S / 2, 0.09)) {
      tone();
      f.bar(w, a, b, y - S / 2, y + S / 2, 0, O * 0.85, 'zxX');
    }
  }
  if (muska)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const u0 = cw + i * dx,
          u1 = u0 + dx,
          a = y0 + T + j * dy,
          b = a + dy;
        if (f.spans(a, b, 0.09, u0, u1).reduce((s, q) => s + q[1] - q[0], 0) < dx - 0.01) continue;
        tone();
        if ((i + j) % 2) f.brace(w, u0, a, u1, b, S, e.hi ? 0 : O * 0.6, O * 0.7);
        else f.brace(w, u0, b, u1, a, S, e.hi ? 0 : O * 0.6, O * 0.7);
      }
}

/** timber bond beams in dry stone; dugmeli walls add the ends of the cross ties */
function bonded(w: SurfaceWriter, r: WallEdge, rnd: () => number, y0: number, y1: number): void {
  const f = r.face,
    m = r.st.frameMat,
    button = r.st.frame === 'dugmeli',
    T = button ? 0.085 : 0.1,
    step = button ? 0.46 : 0.78;
  const n = Math.max(1, Math.round((y1 - y0) / step)),
    d = (y1 - y0 - T) / n,
    ext = r.turn > 0 ? 0.05 : 0;
  const cols = Math.max(1, Math.round(f.w / 0.74)),
    du = f.w / cols;
  for (let k = button ? 0 : 1; k <= n; k++) {
    const y = y0 + k * d;
    for (const [a, b] of f.spans(y, y + T))
      timber(w, f, m, rnd, a, b > f.w - 1e-3 ? b + (k % 2 ? ext : 0) : b, y, y + T, 0, 0.014, 'z', 4.4);
    if (!button || k === n) continue;
    for (let i = 0; i < cols; i++) {
      const u = (i + 0.5) * du;
      if (!f.spans(y - 0.05, y + T + 0.05, 0.13, u - 0.07, u + 0.07).some(q => q[1] - q[0] > 0.135)) continue;
      // end of a cross tie: a squared log that sticks out of the wall
      const q = u + 0.03 * (rnd() - 0.5),
        h = 0.05 + 0.012 * rnd(),
        long = 0.13 + 0.09 * rnd();
      w.paint(m, 0, 0.8 + 0.36 * rnd()).rand(rnd());
      f.bar(
        w,
        q - 0.05,
        q + 0.05,
        y + T / 2 - h,
        y + T / 2 + h,
        0,
        long * (r.open ? 0.4 : 1),
        'z',
        (_u, v, n) => (n ? 1 : 0.7) * (v ? 1 : 0.85),
      );
    }
  }
}

/** overlapping boards: every board throws its own thin shadow */
function siding(w: SurfaceWriter, r: WallEdge, rnd: () => number, y0: number, y1: number): void {
  const f = r.face,
    n = Math.max(1, Math.round((y1 - y0) / 0.165)),
    h = (y1 - y0) / n,
    lo = 0.024,
    hi = 0.008;
  for (let k = 0; k < n; k++) {
    const a = y0 + k * h,
      b = a + h;
    for (const [u0, u1] of f.spans(a, b, 0.0)) {
      let s = u0;
      while (s < u1 - 1e-3) {
        let t = s + 1.6 + 2.6 * rnd();
        if (u1 - t < 0.7) t = u1;
        w.paint(r.mat, 0, 0.8 + 0.36 * rnd()).rand(rnd());
        const j = 0.003,
          x0 = s + (s > u0 ? j : 0),
          x1 = t - (t < u1 ? j : 0) + (t >= f.w - 1e-3 && r.turn > 0 ? lo : 0);
        w.quad(f.at(x0, a, lo), f.at(x1, a, lo), f.at(x1, b, hi), f.at(x0, b, hi), x0, a, [0.9, 0.9, 0.72, 0.72]);
        w.quad(f.at(x0, a, 0), f.at(x1, a, 0), f.at(x1, a, lo), f.at(x0, a, lo), x0, a, 0.6);
        s = t;
      }
    }
  }
}

/** squared logs that cross at the corners */
function logs(w: SurfaceWriter, r: WallEdge, rnd: () => number, y0: number, y1: number): void {
  const f = r.face,
    n = Math.max(1, Math.round((y1 - y0) / 0.21)),
    h = (y1 - y0) / n,
    O = 0.045,
    k0 = h * 0.14;
  for (let k = 0; k < n; k++) {
    const a = y0 + k * h,
      b = a + h;
    for (const [u0, u1] of f.spans(a, b, 0)) {
      // the top logs do not cross: under the eave a log that sticks out would come through the tiles
      const tucked = b <= y1 - 0.18 || !r.top.length,
        end = tucked && u1 > f.w - 1e-3 && r.turn > 0,
        start = tucked && u0 < 1e-3 && r.turn0 > 0;
      const x0 = u0 - (start && k % 2 ? 0.26 : 0),
        x1 = u1 + (end && k % 2 === 0 ? 0.26 : 0);
      w.paint(r.mat, 0, 0.78 + 0.4 * rnd()).rand(rnd());
      const P = (u: number, y: number, o: number) => f.at(u, y, o);
      const q = (ya: number, oa: number, yb: number, ob: number, v: number, s: number) =>
        w.quad(P(x0, ya, oa), P(x1, ya, oa), P(x1, yb, ob), P(x0, yb, ob), x0, v, s);
      q(a, 0, a + k0, O, a, 0.6);
      q(a + k0, O, b - k0, O, a + k0, 1);
      q(b - k0, O, b, 0, b - k0, 0.8);
      // the free end of a crossing log
      const box = (p: number, s: number) => f.bar(w, p, p + s, a + 0.012, b - 0.012, -0.16, O, '');
      if (start && k % 2) box(-0.27, 0.27);
      if (end && k % 2 === 0) box(f.w, 0.27);
    }
  }
}

/** a raised frame around a hole: stone, white wash or timber */
export function surround(
  w: SurfaceWriter,
  f: Face,
  h: Hole,
  m: Mat,
  from: number,
  width: number,
  out: number,
  foot: boolean,
  detail = 1,
): void {
  const head = headPolyline(h, detail),
    spring = head[0][1],
    l = h.u - h.w / 2,
    r = h.u + h.w / 2;
  // path along the hole edge: up the right side, over the head, down the left side
  const path: [number, number][] = [[r, h.sill], [r, spring], ...head.slice(1, -1).reverse(), [l, spring], [l, h.sill]];
  if (h.arch === 'flat') path.splice(1, path.length - 2, [r, h.top], [l, h.top]);
  const n = path.length,
    nor: [number, number][] = path.map((_, k) => {
      const a = path[Math.max(0, k - 1)],
        b = path[Math.min(n - 1, k + 1)];
      if (h.arch === 'flat' && (k === 1 || k === 2)) return [k === 1 ? 1 : -1, 1];
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        q = Math.hypot(dx, dy) || 1;
      return [dy / q, -dx / q];
    });
  const at = (k: number, d: number): [number, number] => [path[k][0] + nor[k][0] * d, path[k][1] + nor[k][1] * d];
  w.paint(m);
  let run = 0;
  for (let k = 0; k + 1 < n; k++) {
    const a = at(k, from),
      b = at(k + 1, from),
      c = at(k + 1, from + width),
      d = at(k, from + width),
      len = Math.hypot(path[k + 1][0] - path[k][0], path[k + 1][1] - path[k][1]);
    // front, outer edge, inner edge
    w.poly(
      [f.at(d[0], d[1], out), f.at(c[0], c[1], out), f.at(b[0], b[1], out), f.at(a[0], a[1], out)],
      [
        [run, width],
        [run + len, width],
        [run + len, 0],
        [run, 0],
      ],
    );
    w.quad(f.at(d[0], d[1], 0), f.at(c[0], c[1], 0), f.at(c[0], c[1], out), f.at(d[0], d[1], out), run, 0, 0.85);
    if (from > 0.001)
      w.quad(f.at(b[0], b[1], 0), f.at(a[0], a[1], 0), f.at(a[0], a[1], out), f.at(b[0], b[1], out), run, 0, 0.85);
    run += len;
  }
  if (foot) f.bar(w, l - from - width, r + from + width, h.sill - from - width, h.sill - from, 0, out * 1.4, 'z');
}
