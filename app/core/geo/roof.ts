// Pitched roofs over any rectilinear region. Height = L-infinity distance to the eave edges of the
// offset outline (equal to the straight skeleton of a rectilinear polygon when every edge is an eave).
// Gable and wall edges are simply not sources of distance. All in metres.

import type { RoofSpec } from '../contracts.ts';
import type { Side } from '../model.ts';
import { UNIT } from '../model.ts';
import { area, clipHalf, EPS, splitAtVertices, vkey } from './poly.ts';
import type { LoopEdge, Pt, StoreyTopology } from './topology.ts';
import { bayRect, outwardOf, traceLoops } from './topology.ts';
import { WOBBLE_STEP } from './wobble.ts';

export type EdgeKind = 'eave' | 'gable' | 'wall';
export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
export interface OutlineEdge {
  side: Side /* outward */;
  line: number;
  from: number;
  to: number;
  kind: EdgeKind;
}
export interface RoofInput {
  cells: Box[]; // region to roof (grid footprint)
  blocked?: Box[]; // higher storey: the roof stops against it
  eave: number;
  gableOver?: number;
  pitch: number;
  kindOf?: (e: OutlineEdge) => EdgeKind; // for edges of the un-offset region; default eave
  lattice?: number; // triangle split spacing for the wobble (m)
  /** Small cross gable (alinlik) over a stretch of facade: side and wall line, from..to = facade width. */
  pediments?: { side: Side; line: number; from: number; to: number }[];
}
/** plan distance to the virtual eave line: d = a*x + b*z + c, with exactly one of a, b = +-1 */
export interface Plane {
  a: number;
  b: number;
  c: number;
}
export interface Face {
  plane: Plane;
  loops: Pt[][];
  area: number /* plan */;
}
export interface RoofLine {
  type: 'ridge' | 'hip' | 'valley';
  a: [number, number, number];
  b: [number, number, number];
}
export interface TileColumn {
  face: number;
  u: number;
  s0: number;
  s1: number /* plan distance from eave */;
}
export interface Roof {
  faces: Face[];
  lines: RoofLine[];
  outline: OutlineEdge[]; // offset (drip) outline
  pieces: { poly: Pt[]; face: number }[]; // convex, watertight
  pitch: number;
  eave: number;
  uncovered: number; // plan area no eave can see (invalid gable flags), m2
  dist(x: number, z: number): number; // NaN outside
  /** y relative to the wall plate at the grid line */
  y(x: number, z: number): number;
}

// ---- compressed grid -------------------------------------------------------
interface CGrid {
  xs: number[];
  zs: number[];
  nx: number;
  nz: number;
  on: Uint8Array;
}
function coords(vals: number[]): number[] {
  const sorted = Float64Array.from(vals).sort(); // the typed sort needs no comparator and is several times faster
  const out: number[] = [];
  for (const v of sorted) if (!out.length || v - out[out.length - 1] > 1e-6) out.push(v);
  return out;
}
function idx(a: number[], v: number): number {
  let lo = 0,
    hi = a.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m] < v - 1e-6) lo = m + 1;
    else hi = m;
  }
  return lo;
}
function paint(g: CGrid, b: Box, v: number): void {
  const i0 = idx(g.xs, b.x0),
    i1 = idx(g.xs, b.x1),
    j0 = idx(g.zs, b.z0),
    j1 = idx(g.zs, b.z1);
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) g.on[j * g.nx + i] = v;
}
const at = (g: CGrid, i: number, j: number) => (i < 0 || j < 0 || i >= g.nx || j >= g.nz ? 0 : g.on[j * g.nx + i]);

/** Boundary edges of the set cells, merged while side and tag agree. */
function boundary<T extends string>(
  g: CGrid,
  tag: (i: number, j: number, side: Side, line: number, a0: number, a1: number) => T,
) {
  const out: { side: Side; line: number; from: number; to: number; tag: T }[] = [];
  for (const side of [0, 1, 2, 3] as const) {
    const h = side === 0 || side === 2;
    const nl = h ? g.nz : g.nx,
      na = h ? g.nx : g.nz;
    for (let l = 0; l < nl; l++) {
      let cur: (typeof out)[number] | null = null;
      for (let a = 0; a < na; a++) {
        const i = h ? a : l,
          j = h ? l : a;
        const oi = i + (side === 1 ? 1 : side === 3 ? -1 : 0),
          oj = j + (side === 2 ? 1 : side === 0 ? -1 : 0);
        if (!at(g, i, j) || at(g, oi, oj)) {
          cur = null;
          continue;
        }
        const lines = h ? g.zs : g.xs,
          along = h ? g.xs : g.zs;
        const line = lines[l + (side === 1 || side === 2 ? 1 : 0)];
        const t = tag(oi, oj, side, line, along[a], along[a + 1]);
        if (cur && cur.tag === t) cur.to = along[a + 1];
        else out.push((cur = { side, line, from: along[a], to: along[a + 1], tag: t }));
      }
    }
  }
  return out;
}

const sgn = (s: Side) => (s === 1 || s === 2 ? 1 : -1); // outward sign on the perpendicular axis

export function buildRoof(inp: RoofInput): Roof {
  const { eave, pitch } = inp;
  const gableOver = inp.gableOver ?? Math.min(eave, 0.35);
  const blocked = inp.blocked ?? [];
  const lattice = inp.lattice ?? 2;
  // 1. edges of the raw region
  const allX: number[] = [],
    allZ: number[] = [];
  for (const b of [...inp.cells, ...blocked]) {
    allX.push(b.x0, b.x1);
    allZ.push(b.z0, b.z1);
  }
  const mk = (xs: number[], zs: number[]): CGrid => {
    const X = coords(xs),
      Z = coords(zs);
    return {
      xs: X,
      zs: Z,
      nx: X.length - 1,
      nz: Z.length - 1,
      on: new Uint8Array(Math.max(0, (X.length - 1) * (Z.length - 1))),
    };
  };
  const all = mk(allX.slice(), allZ.slice()),
    allB: CGrid = { ...all, on: new Uint8Array(all.on.length) };
  for (const b of inp.cells) paint(all, b, 1);
  for (const b of blocked) paint(allB, b, 1);
  // keep only the grid lines where something changes (callers may pass one box per half-metre cell)
  const col = (i: number, j: number) => at(all, i, j) + 2 * at(allB, i, j);
  const rawXs = all.xs.filter(
    (_x, i) => i === 0 || i === all.nx || all.zs.some((_z, j) => col(i - 1, j) !== col(i, j)),
  );
  const rawZs = all.zs.filter(
    (_z, j) => j === 0 || j === all.nz || all.xs.some((_x, i) => col(i, j - 1) !== col(i, j)),
  );
  const raw = mk(rawXs.slice(), rawZs.slice());
  for (const b of inp.cells) paint(raw, b, 1);
  const blk: CGrid = { ...raw, on: new Uint8Array(raw.on.length) };
  for (const b of blocked) paint(blk, b, 1);
  for (let k = 0; k < raw.on.length; k++) if (blk.on[k]) raw.on[k] = 0;
  const kindOf = inp.kindOf ?? (() => 'eave' as const);
  const rawEdges = boundary(
    raw,
    (oi, oj, side, line, a0, a1): EdgeKind =>
      at(blk, oi, oj) ? 'wall' : kindOf({ side, line, from: a0, to: a1, kind: 'eave' }),
  );
  // 2. offset = union of the region and one strip per edge (self-overlaps and filled notches come free)
  const offOf = (k: EdgeKind) => (k === 'eave' ? eave : k === 'gable' ? gableOver : 0);
  const ends = new Map<string, number[]>();
  const endPt = (e: (typeof rawEdges)[number], v: number): Pt =>
    e.side === 0 || e.side === 2 ? [v, e.line] : [e.line, v];
  rawEdges.forEach((e, n) => {
    for (const v of [e.from, e.to]) {
      const k = vkey(endPt(e, v));
      const l = ends.get(k);
      if (l) l.push(n);
      else ends.set(k, [n]);
    }
  });
  const strips = rawEdges.map((e, n) => {
    const h = e.side === 0 || e.side === 2,
      o = offOf(e.tag);
    const ext = (v: number, dir: number) => {
      let x = 0;
      for (const m of ends.get(vkey(endPt(e, v)))!) {
        const f = rawEdges[m];
        if (m === n || (f.side === 0 || f.side === 2) === h) continue;
        if (sgn(f.side) === dir) x = Math.max(x, offOf(f.tag)); // convex corner
      }
      return x;
    };
    const a0 = e.from - ext(e.from, -1),
      a1 = e.to + ext(e.to, 1);
    const l0 = Math.min(e.line, e.line + sgn(e.side) * o),
      l1 = Math.max(e.line, e.line + sgn(e.side) * o);
    return { e, o, a0, a1, box: h ? { x0: a0, x1: a1, z0: l0, z1: l1 } : { x0: l0, x1: l1, z0: a0, z1: a1 } };
  });
  const xs = rawXs.slice(),
    zs = rawZs.slice();
  for (const s of strips) {
    xs.push(s.box.x0, s.box.x1);
    zs.push(s.box.z0, s.box.z1);
  }
  for (const p of inp.pediments ?? []) (p.side === 0 || p.side === 2 ? xs : zs).push(p.from - eave, p.to + eave);
  const g = mk(xs, zs);
  for (const b of inp.cells) paint(g, b, 1);
  for (const s of strips) paint(g, s.box, 1);
  const gblk: CGrid = { ...g, on: new Uint8Array(g.on.length) };
  for (const b of blocked) paint(gblk, b, 1);
  for (let k = 0; k < g.on.length; k++) if (gblk.on[k]) g.on[k] = 0;
  const outline: OutlineEdge[] = boundary(g, (oi, oj, side, line, a0, a1): EdgeKind => {
    if (at(gblk, oi, oj)) return 'wall';
    let kind: EdgeKind | null = null;
    for (const s of strips) {
      if (
        s.e.side !== side ||
        Math.abs(s.e.line + sgn(side) * s.o - line) > 1e-6 ||
        a1 <= s.a0 + 1e-6 ||
        a0 >= s.a1 - 1e-6
      )
        continue;
      if (s.e.tag === 'eave') return 'eave';
      kind = s.e.tag;
    }
    return kind ?? 'eave';
  }).map(e => ({ side: e.side, line: e.line, from: e.from, to: e.to, kind: e.tag }));
  for (const p of inp.pediments ?? []) {
    const lo = p.from - eave,
      hi = p.to + eave;
    for (let k = outline.length - 1; k >= 0; k--) {
      const e = outline[k],
        out = (e.line - p.line) * sgn(p.side);
      const a = Math.max(e.from, lo),
        b = Math.min(e.to, hi);
      if (e.side !== p.side || e.kind !== 'eave' || out < -1e-6 || out > eave + 1e-6 || b - a < 1e-6) continue;
      const parts: OutlineEdge[] = [{ ...e, from: a, to: b, kind: 'gable' }];
      if (a - e.from > 1e-6) parts.push({ ...e, to: a });
      if (e.to - b > 1e-6) parts.push({ ...e, from: b });
      outline.splice(k, 1, ...parts);
    }
  }

  // 3. Lower envelope, cell by cell, with sources flowing through the region.
  // A source is one eave edge; its value is the L-infinity distance to that segment: max(|perp|, overshoot).
  // A source reaches a cell only through a neighbour in which it is (somewhere on the shared side) the
  // minimum. At the fixed point both cells of every shared side know each other's winners, so their heights
  // agree there: the surface is continuous by construction, whatever is flagged gable or wall.
  const eaves = outline
    .filter(e => e.kind === 'eave')
    .map(e => {
      const h = e.side === 0 || e.side === 2;
      return {
        ...e,
        h,
        s: sgn(e.side),
        li: idx(h ? g.zs : g.xs, e.line),
        fi: idx(h ? g.xs : g.zs, e.from),
        ti: idx(h ? g.xs : g.zs, e.to),
      };
    });
  interface Piece {
    poly: Pt[];
    pl: Plane | null;
    src: number;
  }
  const val = (p: Plane, q: Pt) => p.a * q[0] + p.b * q[1] + p.c;
  function insert(list: Piece[], pl: Plane, src: number, dom: [number, number, number] | null): Piece[] {
    const out: Piece[] = [];
    for (const pc of list) {
      let inD = pc.poly;
      if (dom) {
        inD = clipHalf(pc.poly, dom[0], dom[1], dom[2]);
        if (inD.length < 3 || Math.abs(area(inD)) < 1e-9) {
          out.push(pc);
          continue;
        }
        const rest = clipHalf(pc.poly, -dom[0], -dom[1], -dom[2]);
        if (rest.length >= 3 && Math.abs(area(rest)) > 1e-9) out.push({ poly: rest, pl: pc.pl, src: pc.src });
      }
      if (!pc.pl) {
        out.push({ poly: inD, pl, src });
        continue;
      }
      const da = pl.a - pc.pl.a,
        db = pl.b - pc.pl.b,
        dc = pl.c - pc.pl.c;
      let lo = Infinity,
        hi = -Infinity;
      for (const q of inD) {
        const v = da * q[0] + db * q[1] + dc;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      if (lo >= -EPS) out.push({ poly: inD, pl: pc.pl, src: pc.src });
      else if (hi <= EPS) out.push({ poly: inD, pl, src });
      else {
        const n = clipHalf(inD, -da, -db, -dc),
          o = clipHalf(inD, da, db, dc);
        if (n.length >= 3 && Math.abs(area(n)) > 1e-9) out.push({ poly: n, pl, src });
        if (o.length >= 3 && Math.abs(area(o)) > 1e-9) out.push({ poly: o, pl: pc.pl, src: pc.src });
      }
    }
    return out;
  }
  const nc = g.nx * g.nz;
  const lists: (Piece[] | null)[] = new Array(nc).fill(null);
  const tried = new Uint8Array(nc * eaves.length);
  const dirty: number[] = [];
  const queued = new Uint8Array(nc);
  function offer(k: number, n: number): void {
    if (tried[k * eaves.length + n]) return;
    tried[k * eaves.length + n] = 1;
    const i = k % g.nx,
      j = (k - i) / g.nx,
      e = eaves[n];
    const x0 = g.xs[i],
      x1 = g.xs[i + 1],
      z0 = g.zs[j],
      z1 = g.zs[j + 1];
    let list: Piece[] = lists[k] ?? [
      {
        poly: [
          [x0, z0],
          [x0, z1],
          [x1, z1],
          [x1, z0],
        ],
        pl: null,
        src: -1,
      },
    ];
    const ci = e.h ? j : i,
      ai = e.h ? i : j; // cell index across / along the edge
    const sg = (e.s > 0 ? ci < e.li : ci >= e.li) ? e.s : -e.s; // inner or outer side of the edge line
    const perp: Plane = e.h ? { a: 0, b: -sg, c: sg * e.line } : { a: -sg, b: 0, c: sg * e.line };
    let over: Plane | null = null;
    if (ai + 1 <= e.fi) over = e.h ? { a: -1, b: 0, c: e.from } : { a: 0, b: -1, c: e.from };
    else if (ai >= e.ti) over = e.h ? { a: 1, b: 0, c: -e.to } : { a: 0, b: 1, c: -e.to };
    if (!over) list = insert(list, perp, n, null);
    else {
      const d: [number, number, number] = [perp.a - over.a, perp.b - over.b, perp.c - over.c];
      list = insert(list, perp, n, d);
      list = insert(list, over, n, [-d[0], -d[1], -d[2]]);
    }
    lists[k] = list;
    if (!queued[k] && list.some(p => p.src === n)) {
      queued[k] = 1;
      dirty.push(k);
    }
  }
  eaves.forEach((e, n) => {
    const l = e.s > 0 ? e.li - 1 : e.li;
    for (let a = e.fi; a < e.ti; a++) offer(e.h ? l * g.nx + a : a * g.nx + l, n);
  });
  for (let head = 0; head < dirty.length; head++) {
    const k = dirty[head],
      i = k % g.nx,
      j = (k - i) / g.nx;
    queued[k] = 0;
    for (const [di, dj] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      if (!at(g, i + di, j + dj)) continue;
      const axis = di ? 0 : 1,
        c = di ? g.xs[i + (di > 0 ? 1 : 0)] : g.zs[j + (dj > 0 ? 1 : 0)];
      for (const p of lists[k]!)
        if (p.src >= 0 && p.poly.some(q => Math.abs(q[axis] - c) < 1e-6)) offer((j + dj) * g.nx + i + di, p.src);
    }
  }
  const pieces: Piece[] = [];
  for (let k = 0; k < nc; k++) {
    if (!g.on[k]) continue;
    const i = k % g.nx,
      j = (k - i) / g.nx;
    pieces.push(
      ...(lists[k] ?? [
        {
          poly: [
            [g.xs[i], g.zs[j]],
            [g.xs[i], g.zs[j + 1]],
            [g.xs[i + 1], g.zs[j + 1]],
            [g.xs[i + 1], g.zs[j]],
          ] as Pt[],
          pl: null,
          src: -1,
        },
      ]),
    );
  }

  // 4. faces = union of pieces with the same plane
  const vmap = new Map<string, Pt>();
  for (const p of pieces)
    p.poly = p.poly.map(q => {
      const k = vkey(q);
      let v = vmap.get(k);
      if (!v) vmap.set(k, (v = q));
      return v;
    });
  const verts = [...vmap.values()].sort((a, b) => a[0] - b[0]);
  const faces: Face[] = [];
  const faceOf = new Map<string, number>();
  let uncovered = 0;
  const work: { poly: Pt[]; face: number }[] = [];
  for (const p of pieces) {
    const poly = splitAtVertices(p.poly, verts);
    if (!p.pl) uncovered += Math.abs(area(poly));
    const pl = p.pl ?? { a: 0, b: 0, c: eave }; // no eave anywhere: flat patch at the plate
    const k = `${pl.a},${pl.b},${Math.round(pl.c * 1e5)}`;
    let f = faceOf.get(k);
    if (f === undefined) {
      faceOf.set(k, (f = faces.length));
      faces.push({ plane: pl, loops: [], area: 0 });
    }
    faces[f].area += Math.abs(area(poly));
    work.push({ poly, face: f });
  }
  const edgeKey = (p: Pt, q: Pt) => vkey(p) + '|' + vkey(q);
  const perFace: Map<string, [Pt, Pt]>[] = faces.map(() => new Map());
  for (const w of work)
    for (let i = 0; i < w.poly.length; i++) {
      const p = w.poly[i],
        q = w.poly[(i + 1) % w.poly.length];
      const m = perFace[w.face];
      if (!m.delete(edgeKey(q, p))) m.set(edgeKey(p, q), [p, q]);
    }
  perFace.forEach((m, f) => {
    const next = new Map<string, [Pt, Pt][]>();
    for (const e of m.values()) {
      const k = vkey(e[0]);
      const l = next.get(k);
      if (l) l.push(e);
      else next.set(k, [e]);
    }
    for (;;) {
      let start: [Pt, Pt] | undefined;
      for (const l of next.values())
        if (l.length) {
          start = l[0];
          break;
        }
      if (!start) break;
      const loop: Pt[] = [];
      let e: [Pt, Pt] | undefined = start;
      while (e) {
        const l = next.get(vkey(e[0]))!;
        l.splice(l.indexOf(e), 1);
        loop.push(e[0]);
        e = next.get(vkey(e[1]))?.[0];
      }
      faces[f].loops.push(loop);
    }
  });

  // 5. ridge / hip / valley: edges shared by two different faces
  const owner = new Map<string, { p: Pt; q: Pt; f: number }>();
  const raws: { p: Pt; q: Pt; fa: number; fb: number; type: RoofLine['type'] }[] = [];
  perFace.forEach((m, f) => {
    for (const [p, q] of m.values()) {
      const o = owner.get(edgeKey(q, p));
      if (!o) {
        owner.set(edgeKey(p, q), { p, q, f });
        continue;
      }
      const A = faces[o.f].plane,
        B = faces[f].plane;
      // a point just inside face o.f (left of p->q for the winding used here)
      const dx = o.q[0] - o.p[0],
        dz = o.q[1] - o.p[1],
        len = Math.hypot(dx, dz);
      const mid: Pt = [(o.p[0] + o.q[0]) / 2 + (dz / len) * 1e-3, (o.p[1] + o.q[1]) / 2 - (dx / len) * 1e-3];
      const convex = val(A, mid) <= val(B, mid) + 1e-9;
      const level = Math.abs(val(A, p) - val(A, q)) < 1e-6;
      raws.push({ p: o.p, q: o.q, fa: o.f, fb: f, type: !convex ? 'valley' : level ? 'ridge' : 'hip' });
    }
  });
  const y = (d: number) => pitch * (d - eave);
  const lines: RoofLine[] = mergeCollinear(raws).map(r => ({
    type: r.type,
    a: [r.p[0], y(val(faces[r.fa].plane, r.p)), r.p[1]],
    b: [r.q[0], y(val(faces[r.fa].plane, r.q)), r.q[1]],
  }));

  // 6. split by the wobble lattice (identical on both sides of every edge, so still watertight)
  const out: { poly: Pt[]; face: number }[] = [];
  for (const w of work) {
    let polys = [w.poly];
    for (const axis of [0, 1]) {
      const next: Pt[][] = [];
      for (const p of polys) {
        let lo = Infinity,
          hi = -Infinity;
        for (const q of p) {
          lo = Math.min(lo, q[axis]);
          hi = Math.max(hi, q[axis]);
        }
        let rest = p;
        for (let k = Math.floor(lo / lattice + 1) * lattice; k < hi - 1e-6; k += lattice) {
          const a = axis === 0 ? 1 : 0,
            b = axis === 1 ? 1 : 0;
          const left = clipHalf(rest, -a, -b, k);
          if (left.length >= 3) next.push(left);
          rest = clipHalf(rest, a, b, -k);
        }
        if (rest.length >= 3) next.push(rest);
      }
      polys = next;
    }
    for (const p of polys) out.push({ poly: p, face: w.face });
  }

  let bounds: number[][] | null = null; // only roofs that are queried pay for this
  const boundsOf = ({ poly }: { poly: Pt[] }) => {
    const b = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of poly) {
      if (x < b[0]) b[0] = x;
      if (x > b[1]) b[1] = x;
      if (z < b[2]) b[2] = z;
      if (z > b[3]) b[3] = z;
    }
    return b;
  };
  const dist = (x: number, z: number) => {
    const bb = (bounds ??= out.map(boundsOf));
    for (let i = 0; i < out.length; i++) {
      const b = bb[i],
        w = out[i];
      if (x >= b[0] - 1e-9 && x <= b[1] + 1e-9 && z >= b[2] - 1e-9 && z <= b[3] + 1e-9 && inConvex(w.poly, x, z))
        return val(faces[w.face].plane, [x, z]);
    }
    return NaN;
  };
  return { faces, lines, outline, pieces: out, pitch, eave, uncovered, dist, y: (x, z) => y(dist(x, z)) };
}

/** Pieces wind with negative signed area in (x,z), i.e. counter-clockwise seen from above. */
export function inConvex(p: Pt[], x: number, z: number): boolean {
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    if ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) > 1e-9) return false;
  }
  return true;
}

function mergeCollinear<T extends { p: Pt; q: Pt; fa: number; fb: number; type: string }>(segs: T[]): T[] {
  const list = segs.slice();
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < list.length; i++)
      for (let j = 0; j < list.length; j++) {
        if (i === j) continue;
        const a = list[i],
          b = list[j];
        if (a.fa !== b.fa || a.fb !== b.fb || a.type !== b.type || vkey(a.q) !== vkey(b.p)) continue;
        const cross = (a.q[0] - a.p[0]) * (b.q[1] - b.p[1]) - (a.q[1] - a.p[1]) * (b.q[0] - b.p[0]);
        if (Math.abs(cross) > 1e-7) continue;
        list[i] = { ...a, q: b.q };
        list.splice(j, 1);
        changed = true;
        if (j < i) i--;
        j--;
      }
  }
  return list;
}

/** Half-round tile columns. u runs along the eave; aligned to a global phase so coplanar faces continue. */
export function tileColumns(roof: Roof, width = 0.22): TileColumn[] {
  const out: TileColumn[] = [];
  roof.faces.forEach((f, fi) => {
    const { a, b, c } = f.plane;
    if (!a && !b) return;
    const ui = a ? 1 : 0,
      vi = a ? 0 : 1,
      m = a || b;
    let lo = Infinity,
      hi = -Infinity;
    for (const l of f.loops)
      for (const p of l) {
        lo = Math.min(lo, p[ui]);
        hi = Math.max(hi, p[ui]);
      }
    for (let k = Math.floor(lo / width); (k + 0.5) * width < hi; k++) {
      const u = (k + 0.5) * width;
      const hits: number[] = [];
      for (const l of f.loops)
        for (let i = 0; i < l.length; i++) {
          const p = l[i],
            q = l[(i + 1) % l.length];
          if (p[ui] <= u === q[ui] <= u) continue;
          hits.push(m * (p[vi] + ((q[vi] - p[vi]) * (u - p[ui])) / (q[ui] - p[ui])) + c);
        }
      hits.sort((x, y) => x - y);
      for (let i = 0; i + 1 < hits.length; i += 2)
        if (hits[i + 1] - hits[i] > 0.02) out.push({ face: fi, u, s0: hits[i], s1: hits[i + 1] });
    }
  });
  return out;
}

/** Roof underside along a wall line: fill from the plate up to this profile (gable triangles, filled notches). */
export function wallTopProfile(roof: Roof, p0: Pt, p1: Pt): { t: number; y: number }[] {
  const dx = p1[0] - p0[0],
    dz = p1[1] - p0[1];
  const ts = [0, 1];
  const mnx = Math.min(p0[0], p1[0]) - 1e-6,
    mxx = Math.max(p0[0], p1[0]) + 1e-6,
    mnz = Math.min(p0[1], p1[1]) - 1e-6,
    mxz = Math.max(p0[1], p1[1]) + 1e-6;
  for (const w of roof.pieces)
    for (let i = 0; i < w.poly.length; i++) {
      const a = w.poly[i],
        b = w.poly[(i + 1) % w.poly.length];
      if (
        (a[0] < mnx && b[0] < mnx) ||
        (a[0] > mxx && b[0] > mxx) ||
        (a[1] < mnz && b[1] < mnz) ||
        (a[1] > mxz && b[1] > mxz)
      )
        continue;
      const ex = b[0] - a[0],
        ez = b[1] - a[1],
        den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a[0] - p0[0]) * ez - (a[1] - p0[1]) * ex) / den,
        s = ((a[0] - p0[0]) * dz - (a[1] - p0[1]) * dx) / den;
      if (t > 1e-6 && t < 1 - 1e-6 && s >= -1e-6 && s <= 1 + 1e-6) ts.push(t);
    }
  ts.sort((a, b) => a - b);
  const out: { t: number; y: number }[] = [];
  for (const t of ts) {
    if (out.length && t - out[out.length - 1].t < 1e-6) continue;
    const y = roof.y(p0[0] + dx * t, p0[1] + dz * t);
    out.push({ t, y: Number.isNaN(y) ? 0 : y });
  }
  return out;
}

// ---- which roof a storey gets ----------------------------------------------------
/** steps in a facade up to this many units (bays, small offsets) do not break an end */
const JOG = 4;
const len = (e: LoopEdge) => Math.abs(e.b[0] - e.a[0]) + Math.abs(e.b[1] - e.a[1]);
/** Gable candidates: ends of wings (both corners convex, no longer than either neighbour). A stepped facade counts as one side, its edges stay together. */
export function wingEnds(loops: LoopEdge[][]): LoopEdge[][] {
  const out: LoopEdge[][] = [];
  const convex = (p: LoopEdge, q: LoopEdge) => {
    const n = outwardOf(p.a, p.b);
    return (q.b[0] - q.a[0]) * n[0] + (q.b[1] - q.a[1]) * n[1] < 0;
  };
  const span = (r: LoopEdge[]) => {
    const e = r[0],
      l = r[r.length - 1];
    return e.side === 0 || e.side === 2 ? Math.abs(l.b[0] - e.a[0]) : Math.abs(l.b[1] - e.a[1]);
  };
  for (const lp of loops) {
    // begin at the longest edge, so that no stepped side is cut in two
    const from = lp.reduce((m, e, i) => (len(e) > len(lp[m]) ? i : m), 0),
      runs: LoopEdge[][] = [];
    for (let k = 0; k < lp.length; k++) {
      const run = [lp[(from + k) % lp.length]];
      while (
        k + 2 < lp.length &&
        len(lp[(from + k + 1) % lp.length]) <= JOG &&
        lp[(from + k + 2) % lp.length].side === run[0].side
      ) {
        run.push(lp[(from + k + 2) % lp.length]);
        k += 2;
      }
      runs.push(run);
    }
    const n = runs.length,
      ends = runs.map((e, i) => {
        const p = runs[(i + n - 1) % n],
          q = runs[(i + 1) % n];
        return (
          convex(p[p.length - 1], e[0]) && convex(e[e.length - 1], q[0]) && span(e) <= span(p) && span(e) <= span(q)
        );
      });
    // Two gables that meet at a corner leave the roof nothing to fall towards. Of such a pair (both sides are equally
    // long) the one that faces another gable stays, in a square the one to the east or west.
    const worth = (i: number) => (ends[(i + n / 2) % n] ? 2 : 0) + (runs[i][0].side & 1);
    for (let i = 0; i < n; i++) {
      const q = (i + 1) % n;
      if (n > 1 && ends[i] && ends[q]) ends[worth(i) < worth(q) ? i : q] = false;
    }
    out.push(...runs.filter((_, i) => ends[i]));
  }
  return out;
}

/** The set cells of a grid as few rectangles (metres): equal runs of neighbouring rows are one. */
function boxes(on: ArrayLike<number>, g: { x0: number; z0: number; nx: number; nz: number }): Box[] {
  const out: Box[] = [];
  let open = new Map<number, Box>();
  for (let j = 0; j < g.nz; j++) {
    const next = new Map<number, Box>();
    for (let i = 0; i < g.nx; i++) {
      if (!on[j * g.nx + i]) continue;
      const a = i;
      while (i + 1 < g.nx && on[j * g.nx + i + 1]) i++;
      const key = a * 65536 + i,
        z = (g.z0 + j) * UNIT;
      let b = open.get(key);
      if (b) b.z1 = z + UNIT;
      else out.push((b = { x0: (g.x0 + a) * UNIT, z0: z, x1: (g.x0 + i + 1) * UNIT, z1: z + UNIT }));
      next.set(key, b);
    }
    open = next;
  }
  return out;
}

const LEAN_TO = { maxRise: 0.55, minPitch: 0.22 };
/** Roof over the rooms of storey i that nothing stands on; y is relative to the wall plate of that storey. */
/** outer face of a wall that leans out, m from its grid line: a bay is only tucked under the eave when its wall is too */
const LEAN_OUT = 0.35;
export function storeyRoof(spec: RoofSpec, seed: number, storeys: StoreyTopology[], i: number): Roof | null {
  const t = storeys[i],
    above = storeys[i + 1],
    flat = spec.kind === 'flat';
  const eave = flat ? Math.min(spec.eave, 0.35) : spec.eave,
    slope = flat ? 0 : spec.slope;
  const gableOver = flat ? eave : spec.gableOver;
  const gables: OutlineEdge[] = [];
  const pediments: { side: Side; line: number; from: number; to: number }[] = [];
  // shallow bays hide under the main eave instead of bending the roof
  const tucked = new Set<string>();
  const bays = [...t.rooms.values()].flatMap(r => (r.bays ?? []).map(b => ({ b, br: bayRect(r, b), room: r.id })));
  // a pediment asked for the whole roof goes over the widest street-side bay of the top storey
  const front =
    spec.pediment && !above && !bays.some(q => q.b.pediment)
      ? bays.filter(q => q.b.side === 2).sort((p, q) => q.b.w - p.b.w)[0]
      : undefined;
  for (const q of bays) {
    if (t.grid.get(q.br.x, q.br.z) !== q.room) continue; // a hidden bay
    const { b, br } = q,
      gabled = !flat && (b.pediment || q === front);
    if (!gabled && b.d * UNIT + LEAN_OUT <= eave - 0.2)
      for (let z = br.z; z < br.z + br.d; z++) for (let x = br.x; x < br.x + br.w; x++) tucked.add(`${x},${z}`);
    if (gabled) {
      const horiz = b.side === 0 || b.side === 2;
      const line = (b.side === 0 ? br.z : b.side === 2 ? br.z + br.d : b.side === 3 ? br.x : br.x + br.w) * UNIT;
      const from = (horiz ? br.x : br.z) * UNIT;
      pediments.push({ side: b.side, line, from, to: from + b.w * UNIT });
    }
  }
  const g = t.grid;
  const roofed = new Uint8Array(g.nx * g.nz);
  for (let j = 0, k = 0; j < g.nz; j++)
    for (let i = 0; i < g.nx; i++, k++) {
      const id = g.cells[k],
        x = g.x0 + i,
        z = g.z0 + j;
      if (id && !above?.grid.get(x, z) && !(tucked.size && tucked.has(`${x},${z}`)) && t.rooms.get(id)!.k !== 'teras')
        roofed[k] = 1;
    }
  const cells = boxes(roofed, g);
  if (!cells.length) return null;
  const blocked = above ? boxes(above.grid.cells, above.grid) : [];
  if (spec.kind === 'gable' || spec.kind === 'uc_omuz') {
    const mask = {
      ...g,
      get: (x: number, z: number) => {
        const i = x - g.x0,
          j = z - g.z0;
        return i < 0 || j < 0 || i >= g.nx || j >= g.nz ? 0 : roofed[j * g.nx + i];
      },
    };
    let ends = wingEnds(
      traceLoops(
        mask,
        () => true,
        () => '',
      ),
    );
    if (spec.kind === 'uc_omuz') {
      const k = (seed >>> 0) % Math.max(1, ends.length);
      ends = ends.slice(k, k + 1);
    }
    for (const e of ends.flat()) {
      const horiz = e.side === 0 || e.side === 2,
        a = horiz ? e.a[0] : e.a[1],
        b = horiz ? e.b[0] : e.b[1];
      gables.push({
        side: e.side,
        line: (horiz ? e.a[1] : e.a[0]) * UNIT,
        from: Math.min(a, b) * UNIT,
        to: Math.max(a, b) * UNIT,
        kind: 'gable',
      });
    }
  }
  const kindOf = (e: OutlineEdge): EdgeKind =>
    gables.some(
      q => q.side === e.side && Math.abs(q.line - e.line) < 1e-6 && e.from >= q.from - 1e-6 && e.to <= q.to + 1e-6,
    )
      ? 'gable'
      : 'eave';
  const input = { cells, blocked, eave, gableOver, pitch: slope, kindOf, lattice: WOBBLE_STEP, pediments };
  const roof = buildRoof(input);
  // a part whose every free edge ended up as a gable falls back to hips
  const done = roof.uncovered > 0.01 && gables.length ? buildRoof({ ...input, kindOf: undefined }) : roof;
  // a roof that leans against a higher storey must stay under that storey's window sills: flatten it
  if (!above || !done.outline.some(e => e.kind === 'wall')) return done;
  let rise = 0;
  for (const e of done.outline) {
    if (e.kind !== 'wall') continue;
    const horiz = e.side === 0 || e.side === 2,
      c = e.line + (e.side === 1 || e.side === 2 ? -0.01 : 0.01);
    for (const q of wallTopProfile(done, horiz ? [e.from, c] : [c, e.from], horiz ? [e.to, c] : [c, e.to]))
      rise = Math.max(rise, q.y);
  }
  if (rise <= LEAN_TO.maxRise + 0.01) return done;
  const pitch = Math.max(LEAN_TO.minPitch, (slope * (LEAN_TO.maxRise + slope * eave)) / (rise + slope * eave));
  return buildRoof({ ...input, kindOf: done.uncovered > 0.01 ? undefined : kindOf, pitch });
}
