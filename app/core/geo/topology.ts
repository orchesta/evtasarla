import type { Bay, Floor, Problem, Rect, Room, Side } from '../model.ts';
import { OPEN_KINDS, UNIT } from '../model.ts';

export const OUTER_FACE = 0.15; // outer face of a facade, outward from the grid line (m)
export const PARTITION_HALF = 0.1; // half thickness of a partition (m)
export const MIN_CLEAR = 0.04; // smallest clear width left between two facing wall faces (m)

export type Pt = [number, number];
export interface Grid {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  cells: Int32Array;
  get(x: number, z: number): number;
}
export interface LoopEdge {
  a: Pt;
  b: Pt;
  side: Side;
  tag: string;
  inId: number;
  outId: number;
}
export interface OffsetEdge {
  p0: Pt;
  p1: Pt;
  src: number /* index of the LoopEdge, -1 for a jog */;
}
export interface WallSegment {
  axis: 'x' | 'z'; // direction the wall runs
  line: number; // z for axis x, x for axis z (units)
  from: number;
  to: number;
  neg: number;
  pos: number; // room ids on the lower / higher coordinate side, 0 = outside
}

export function bayRect(r: Rect, b: Bay): Rect {
  switch (b.side) {
    case 0:
      return { x: r.x + b.pos, z: r.z - b.d, w: b.w, d: b.d };
    case 2:
      return { x: r.x + b.pos, z: r.z + r.d, w: b.w, d: b.d };
    case 3:
      return { x: r.x - b.d, z: r.z + b.pos, w: b.d, d: b.w };
    default:
      return { x: r.x + r.w, z: r.z + b.pos, w: b.d, d: b.w };
  }
}

/** Cell map of one storey. Earlier rooms win on overlap. A bay that does not fit or collides is hidden, not deleted. */
export function buildGrid(rooms: Room[]): { grid: Grid; problems: Problem[]; hiddenBays: Set<Bay> } {
  const problems: Problem[] = [];
  const hiddenBays = new Set<Bay>();
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  const grow = (r: Rect) => {
    x0 = Math.min(x0, r.x);
    z0 = Math.min(z0, r.z);
    x1 = Math.max(x1, r.x + r.w);
    z1 = Math.max(z1, r.z + r.d);
  };
  for (const r of rooms) {
    grow(r);
    for (const b of r.bays ?? []) grow(bayRect(r, b));
  }
  if (!rooms.length) {
    x0 = z0 = x1 = z1 = 0;
  }
  const nx = x1 - x0,
    nz = z1 - z0;
  const cells = new Int32Array(nx * nz);
  const grid: Grid = {
    x0,
    z0,
    nx,
    nz,
    cells,
    get(x, z) {
      const i = x - x0,
        j = z - z0;
      return i < 0 || j < 0 || i >= nx || j >= nz ? 0 : cells[j * nx + i];
    },
  };
  const free = (r: Rect) => {
    for (let z = r.z; z < r.z + r.d; z++) for (let x = r.x; x < r.x + r.w; x++) if (grid.get(x, z)) return false;
    return true;
  };
  const paint = (r: Rect, id: number) => {
    for (let z = r.z; z < r.z + r.d; z++)
      for (let x = r.x; x < r.x + r.w; x++) {
        const k = (z - z0) * nx + (x - x0);
        if (!cells[k]) cells[k] = id;
      }
  };
  for (const r of rooms) {
    if (!free(r)) problems.push({ code: 'room_overlap', room: r.id });
    paint(r, r.id);
  }
  for (const r of rooms)
    for (const b of r.bays ?? []) {
      const len = b.side === 0 || b.side === 2 ? r.w : r.d;
      const br = bayRect(r, b);
      if (b.pos < 0 || b.pos + b.w > len || b.w < 2 || b.d < 1 || !free(br)) {
        hiddenBays.add(b);
        problems.push({ code: 'bay_hidden', room: r.id });
        continue;
      }
      paint(br, r.id);
    }
  return { grid, problems, hiddenBays };
}

/** Outward normal of a directed loop edge. Outer loops run counter-clockwise seen from above (north up). */
export function outwardOf(a: Pt, b: Pt): Pt {
  return [-Math.sign(b[1] - a[1]) || 0, Math.sign(b[0] - a[0]) || 0];
}
const sideOf = (dx: number, dz: number): Side => (dx < 0 ? 0 : dx > 0 ? 2 : dz > 0 ? 3 : 1);

/**
 * Boundary loops of a cell set. Consecutive unit edges with the same direction and tag are merged.
 * At a pinch vertex (two cells touching only at a corner) each loop keeps hugging its own cell.
 */
export function traceLoops(
  grid: Grid,
  inside: (id: number) => boolean,
  tag: (inId: number, outId: number) => string,
): LoopEdge[][] {
  interface U {
    x: number;
    z: number;
    dx: number;
    dz: number;
    tag: string;
    inId: number;
    outId: number;
    used: boolean;
  }
  const from = new Map<number, U[]>();
  const all: U[] = [];
  const key = (x: number, z: number) => (z - grid.z0) * (grid.nx + 1) + (x - grid.x0);
  const add = (x: number, z: number, dx: number, dz: number, inId: number, outId: number) => {
    const u = { x, z, dx, dz, tag: tag(inId, outId), inId, outId, used: false };
    all.push(u);
    const k = key(x, z);
    const l = from.get(k);
    if (l) l.push(u);
    else from.set(k, [u]);
  };
  const isIn = (x: number, z: number) => {
    const id = grid.get(x, z);
    return id !== 0 && inside(id);
  };
  for (let z = grid.z0; z < grid.z0 + grid.nz; z++)
    for (let x = grid.x0; x < grid.x0 + grid.nx; x++) {
      if (!isIn(x, z)) continue;
      const id = grid.get(x, z);
      if (!isIn(x, z - 1)) add(x + 1, z, -1, 0, id, grid.get(x, z - 1));
      if (!isIn(x - 1, z)) add(x, z, 0, 1, id, grid.get(x - 1, z));
      if (!isIn(x, z + 1)) add(x, z + 1, 1, 0, id, grid.get(x, z + 1));
      if (!isIn(x + 1, z)) add(x + 1, z + 1, 0, -1, id, grid.get(x + 1, z));
    }
  const loops: LoopEdge[][] = [];
  for (const start of all) {
    if (start.used) continue;
    const units: U[] = [];
    let u: U | undefined = start;
    while (u && !u.used) {
      u.used = true;
      units.push(u);
      const nxt: U[] = from.get(key(u.x + u.dx, u.z + u.dz)) ?? [];
      const c: U = u;
      const rank = (v: U) => (v.dx === c.dz && v.dz === -c.dx ? 0 : v.dx === c.dx && v.dz === c.dz ? 1 : 2);
      u = nxt.filter(v => !v.used).sort((p, q) => rank(p) - rank(q))[0];
    }
    const same = (p: U, q: U) => p.dx === q.dx && p.dz === q.dz && p.tag === q.tag;
    let s = units.findIndex((v, i) => !same(units[(i + units.length - 1) % units.length], v));
    if (s < 0) s = 0;
    const loop: LoopEdge[] = [];
    let prev: U | null = null;
    for (let i = 0; i < units.length; i++) {
      const v = units[(s + i) % units.length];
      const end: Pt = [v.x + v.dx, v.z + v.dz];
      if (prev && same(prev, v)) loop[loop.length - 1].b = end;
      else loop.push({ a: [v.x, v.z], b: end, side: sideOf(v.dx, v.dz), tag: v.tag, inId: v.inId, outId: v.outId });
      prev = v;
    }
    loops.push(loop);
  }
  return loops;
}

/** Signed area in (x,z): negative for outer loops, positive for holes. */
export function signedArea(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i],
      q = pts[(i + 1) % pts.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

/** Inward insets must not cross on narrow parts: shrink facing pairs so MIN_CLEAR remains. */
function limitInsets(loops: LoopEdge[][], inset: number[][]): void {
  const flat: { e: LoopEdge; l: number; i: number }[] = [];
  loops.forEach((lp, l) => lp.forEach((e, i) => flat.push({ e, l, i })));
  for (const p of flat)
    for (const q of flat) {
      if ((p.e.side + 2) % 4 !== q.e.side) continue;
      const h = p.e.side === 0 || p.e.side === 2; // edge runs along x
      const c = h ? 1 : 0,
        a = h ? 0 : 1;
      // gap measured from p towards the inside of the region
      const inSign = p.e.side === 0 || p.e.side === 3 ? 1 : -1;
      const gap = (q.e.a[c] - p.e.a[c]) * inSign * UNIT;
      if (gap <= 0) continue;
      const lo = Math.max(Math.min(p.e.a[a], p.e.b[a]), Math.min(q.e.a[a], q.e.b[a]));
      const hi = Math.min(Math.max(p.e.a[a], p.e.b[a]), Math.max(q.e.a[a], q.e.b[a]));
      if (hi <= lo) continue;
      const sum = inset[p.l][p.i] + inset[q.l][q.i];
      if (sum > gap - MIN_CLEAR) {
        const f = (gap - MIN_CLEAR) / sum;
        inset[p.l][p.i] *= f;
        inset[q.l][q.i] *= f;
      }
    }
}

/**
 * Offset a rectilinear loop, outward positive, one distance per edge (metres).
 * Collinear neighbours with different offsets get a jog edge (src = -1).
 */
export function offsetLoop(loop: LoopEdge[], off: number[]): OffsetEdge[] {
  const n = loop.length;
  const normals = loop.map(e => outwardOf(e.a, e.b));
  const starts: Pt[] = [],
    ends: Pt[] = [];
  const jogs: (OffsetEdge | null)[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + n - 1) % n;
    const v: Pt = [loop[i].a[0] * UNIT, loop[i].a[1] * UNIT];
    const m = normals[j],
      k = normals[i];
    if (m[0] === k[0] && m[1] === k[1]) {
      const p: Pt = [v[0] + m[0] * off[j], v[1] + m[1] * off[j]];
      const q: Pt = [v[0] + k[0] * off[i], v[1] + k[1] * off[i]];
      ends[j] = p;
      starts[i] = q;
      jogs[i] = Math.abs(off[i] - off[j]) > 1e-9 ? { p0: p, p1: q, src: -1 } : null;
    } else {
      const p: Pt = [v[0] + m[0] * off[j] + k[0] * off[i], v[1] + m[1] * off[j] + k[1] * off[i]];
      ends[j] = p;
      starts[i] = p;
      jogs[i] = null;
    }
  }
  const out: OffsetEdge[] = [];
  for (let i = 0; i < n; i++) {
    const jg = jogs[i];
    if (jg) out.push(jg);
    out.push({ p0: starts[i], p1: ends[i], src: i });
  }
  return out;
}

export function wallSegments(grid: Grid, same: (a: number, b: number) => boolean = (a, b) => a === b): WallSegment[] {
  const out: WallSegment[] = [];
  for (const axis of ['x', 'z'] as const) {
    const h = axis === 'x';
    const l0 = h ? grid.z0 : grid.x0,
      ln = h ? grid.nz : grid.nx,
      a0 = h ? grid.x0 : grid.z0,
      an = h ? grid.nx : grid.nz;
    for (let line = l0; line <= l0 + ln; line++) {
      let cur: WallSegment | null = null;
      for (let a = a0; a < a0 + an; a++) {
        const neg = h ? grid.get(a, line - 1) : grid.get(line - 1, a);
        const pos = h ? grid.get(a, line) : grid.get(line, a);
        if (same(neg, pos)) {
          cur = null;
          continue;
        }
        if (cur && cur.neg === neg && cur.pos === pos) cur.to = a + 1;
        else out.push((cur = { axis, line, from: a, to: a + 1, neg, pos }));
      }
    }
  }
  return out;
}

export interface FacadeEdge extends OffsetEdge {
  room: number;
  neighbour: number;
  side: Side;
}
export interface StoreyTopology {
  grid: Grid;
  rooms: Map<number, Room>;
  segments: WallSegment[]; // every boundary, open rooms included
  facade: FacadeEdge[][]; // outer faces of the closed volume (also walls that face a hayat)
  skin: LoopEdge[][]; // union of all cells, open rooms included (units)
  inner: Map<number, OffsetEdge[][]>; // closed rooms only: inner wall faces
  innerSrc: Map<number, LoopEdge[][]>;
  problems: Problem[];
  isOpen(id: number): boolean;
  /** rooms with the same g are one space: the id that stands for it (0 = outside) */
  group(id: number): number;
}

export function storeyTopology(floor: Floor, extThickness = 0.5): StoreyTopology {
  const { grid, problems } = buildGrid(floor.rooms);
  // a room that earlier ones cover completely is not there at all
  const present = new Set(grid.cells),
    list = floor.rooms.filter(r => r.id !== 0 && present.has(r.id));
  const rooms = new Map(list.map(r => [r.id, r]));
  const isOpen = (id: number) => id !== 0 && OPEN_KINDS.has(rooms.get(id)!.k);
  const closed = (id: number) => !isOpen(id);
  const reps = new Map<number, number>(),
    first = new Map<string, number>();
  for (const r of list)
    if (r.g !== undefined) {
      const k = `${r.g}:${isOpen(r.id)}`;
      if (!first.has(k)) first.set(k, r.id);
      reps.set(r.id, first.get(k)!);
    }
  const group = (id: number) => reps.get(id) ?? id;
  const facadeLoops = traceLoops(grid, closed, (i, o) => `${i}:${o}`);
  const facade = facadeLoops.map(lp =>
    offsetLoop(
      lp,
      lp.map(() => OUTER_FACE),
    ).map((e): FacadeEdge => {
      const s = e.src >= 0 ? lp[e.src] : null;
      return { ...e, room: s ? s.inId : 0, neighbour: s ? s.outId : 0, side: s ? s.side : 0 };
    }),
  );
  const inner = new Map<number, OffsetEdge[][]>(),
    innerSrc = new Map<number, LoopEdge[][]>();
  const inside = Math.max(0.05, extThickness - OUTER_FACE);
  // one entry per space: grouped rooms share the entry of their first room
  for (const r of list) {
    if (isOpen(r.id) || group(r.id) !== r.id) continue;
    // tracing only the cells the space covers keeps many-roomed storeys fast
    const own = list.filter(q => group(q.id) === r.id).flatMap(q => [q, ...(q.bays ?? []).map(b => bayRect(q, b))]);
    const x0 = Math.min(...own.map(q => q.x)),
      z0 = Math.min(...own.map(q => q.z));
    const view = {
      ...grid,
      x0,
      z0,
      nx: Math.max(...own.map(q => q.x + q.w)) - x0,
      nz: Math.max(...own.map(q => q.z + q.d)) - z0,
    };
    const loops = traceLoops(
      view,
      id => group(id) === r.id,
      (_i, o) => (o && closed(o) ? 'p' : 'e'),
    );
    const ins = loops.map(lp => lp.map(e => (e.tag === 'p' ? PARTITION_HALF : inside)));
    limitInsets(loops, ins);
    inner.set(
      r.id,
      loops.map((lp, l) =>
        offsetLoop(
          lp,
          ins[l].map(v => -v),
        ),
      ),
    );
    innerSrc.set(r.id, loops);
  }
  const skin = traceLoops(
    grid,
    () => true,
    () => '',
  );
  const segments = wallSegments(grid, (a, b) => group(a) === group(b));
  return { grid, rooms, segments, facade, skin, inner, innerSrc, problems, isOpen, group };
}

function inLoop(e: OffsetEdge[], x: number, z: number): boolean {
  let n = false;
  for (const { p0, p1 } of e)
    if (p0[1] > z !== p1[1] > z && x < p0[0] + ((p1[0] - p0[0]) * (z - p0[1])) / (p1[1] - p0[1])) n = !n;
  return n;
}
/** Solid wall footprint (between the facade and the rooms' inner faces): the poche caps of a cut-away. */
export function wallCaps(t: StoreyTopology): { x0: number; z0: number; x1: number; z1: number }[] {
  const loops: OffsetEdge[][] = [...t.facade, ...[...t.inner.values()].flat()];
  const uniq = (k: 0 | 1) =>
    [...new Set(loops.flatMap(l => l.map(e => Math.round(e.p0[k] * 1e5) / 1e5)))].sort((a, b) => a - b);
  const xs = uniq(0),
    zs = uniq(1),
    out: { x0: number; z0: number; x1: number; z1: number }[] = [];
  const rooms = [...t.inner.values()];
  for (let j = 0; j + 1 < zs.length; j++) {
    let run: (typeof out)[number] | null = null;
    for (let i = 0; i + 1 < xs.length; i++) {
      const x = (xs[i] + xs[i + 1]) / 2,
        z = (zs[j] + zs[j + 1]) / 2;
      const solid =
        t.facade.reduce((n, l) => (inLoop(l, x, z) ? !n : n), false) &&
        !rooms.some(ls => ls.reduce((n, l) => (inLoop(l, x, z) ? !n : n), false));
      if (!solid) run = null;
      else if (run) run.x1 = xs[i + 1];
      else out.push((run = { x0: xs[i], z0: zs[j], x1: xs[i + 1], z1: zs[j + 1] }));
    }
  }
  return out;
}
