// Projections (soffits, brackets, posts), open-room posts and railings.

import type { Rect, Room, Side } from '../model.ts';
import { UNIT } from '../model.ts';
import type { Pt, StoreyTopology, WallSegment } from './topology.ts';

export const BRACKET_MAX_DEPTH = 3; // units (1.5 m); deeper projections stand on posts
export const BRACKET_SPACING = 1.2,
  BRACKET_END = 0.12;
export const POST_SPAN = 2.75,
  POST_OUT = 0.075; // post centre outward from the grid line (0.15 post)
export const RAIL_PANEL = 0.9;

export const DIRS: readonly Pt[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export function evenSpan(a: number, b: number, max: number): number[] {
  const n = Math.max(1, Math.ceil((b - a) / max - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
}

export interface Bracket {
  x: number;
  z: number;
  dir: Pt;
  depth: number /* m */;
  storey: number;
}
export interface Post {
  x: number;
  z: number;
  y0: number;
  y1: number;
  storey: number;
}
export interface Overhang {
  soffits: Rect[];
  brackets: Bracket[];
  posts: { x: number; z: number; storey: number }[];
}

/** Cells of `up` with nothing below in `low`, as maximal rows-then-columns rectangles. */
export function cellRects(cells: Set<string>): Rect[] {
  const list = [...cells].map(k => k.split(',').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const left = new Set(cells),
    out: Rect[] = [];
  for (const [x, z] of list) {
    if (!left.has(`${x},${z}`)) continue;
    let w = 1,
      d = 1;
    while (left.has(`${x + w},${z}`)) w++;
    const rowFree = (zz: number) => {
      for (let i = 0; i < w; i++) if (!left.has(`${x + i},${zz}`)) return false;
      return true;
    };
    while (rowFree(z + d)) d++;
    for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) left.delete(`${x + i},${z + j}`);
    out.push({ x, z, w, d });
  }
  return out;
}

/** @param earth cells where the ground itself reaches up to this storey and carries it */
export function overhang(
  low: StoreyTopology,
  up: StoreyTopology,
  storey: number,
  earth?: (x: number, z: number) => boolean,
): Overhang {
  const g = up.grid,
    over = new Set<string>(),
    // what carries: the storey below, and with earth all of the ground around this one
    L = earth ? { x0: g.x0 - 1, z0: g.z0 - 1, nx: g.nx + 2, nz: g.nz + 2 } : low.grid;
  const isLow = (x: number, z: number) => low.grid.get(x, z) !== 0 || !!earth?.(x, z);
  const isOver = (x: number, z: number) => g.get(x, z) !== 0 && !isLow(x, z);
  for (let z = g.z0; z < g.z0 + g.nz; z++)
    for (let x = g.x0; x < g.x0 + g.nx; x++) if (isOver(x, z)) over.add(`${x},${z}`);
  const brackets: Bracket[] = [],
    posts: Overhang['posts'] = [];
  // runs of equal depth along every lower face
  for (let s = 0; s < 4; s++) {
    const [dx, dz] = DIRS[s],
      along = dx ? 1 : 0;
    const found = new Map<string, number[]>();
    for (let z = L.z0; z < L.z0 + L.nz; z++)
      for (let x = L.x0; x < L.x0 + L.nx; x++) {
        if (!isLow(x, z)) continue;
        let d = 0;
        while (isOver(x + dx * (d + 1), z + dz * (d + 1))) d++;
        if (!d) continue;
        const c: Pt = [x, z],
          line = c[1 - along] + (s === 1 || s === 2 ? 1 : 0),
          k = `${line},${d}`;
        const l = found.get(k);
        if (l) l.push(c[along]);
        else found.set(k, [c[along]]);
      }
    for (const [k, list] of found) {
      const [line, depth] = k.split(',').map(Number);
      list.sort((a, b) => a - b);
      for (let i = 0; i < list.length; ) {
        let j = i;
        while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
        const a = list[i] * UNIT,
          b = (list[j] + 1) * UNIT;
        const pt = (u: number, p: number): Pt => (along ? [p, u] : [u, p]);
        if (depth <= BRACKET_MAX_DEPTH) {
          for (const u of evenSpan(a + BRACKET_END, b - BRACKET_END, BRACKET_SPACING)) {
            const [x, z] = pt(u, line * UNIT);
            brackets.push({ x, z, dir: [dx, dz], depth: depth * UNIT, storey });
          }
        } else if (
          list.slice(i, j + 1).some(u => {
            const c: Pt = along ? [line - (s === 1 ? 1 : 0), u] : [u, line - (s === 2 ? 1 : 0)];
            const id = up.grid.get(c[0] + dx, c[1] + dz);
            return id !== 0 && !up.isOpen(id);
          })
        ) {
          // closed rooms only: the posts of open rooms come from openEdges and continue down (postFoot)
          const p = (line + (dx + dz) * depth) * UNIT - (dx + dz) * POST_OUT;
          for (const u of evenSpan(a + POST_OUT, b - POST_OUT, POST_SPAN)) {
            const [x, z] = pt(u, p);
            posts.push({ x, z, storey });
          }
        }
        i = j + 1;
      }
    }
  }
  // diagonal bracket where only the corner cell of the projection is left unsupported
  for (const k of over) {
    const [x, z] = k.split(',').map(Number);
    for (const [sx, sz] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      if (isLow(x - sx, z - sz) && isOver(x - sx, z) && isOver(x, z - sz))
        brackets.push({
          x: (x + (sx < 0 ? 1 : 0)) * UNIT,
          z: (z + (sz < 0 ? 1 : 0)) * UNIT,
          dir: [sx * Math.SQRT1_2, sz * Math.SQRT1_2],
          depth: UNIT * Math.SQRT2,
          storey,
        });
    }
  }
  return { soffits: cellRects(over), brackets, posts };
}

/** Lowest storey a post of an open room on `storey` has to reach: down until a floor is under it. */
export function postFoot(storeys: StoreyTopology[], storey: number, p: Pt): number {
  let s = storey;
  const under = (t: StoreyTopology) =>
    [-0.1, 0.1].some(dx =>
      [-0.1, 0.1].some(dz => t.grid.get(Math.floor((p[0] + dx) / UNIT), Math.floor((p[1] + dz) / UNIT)) !== 0),
    );
  while (s > 0 && !under(storeys[s - 1])) s--;
  return s;
}

export interface RailRun {
  a: Pt;
  b: Pt;
  side: Side;
  panels: number;
  storey: number;
}
export interface Gap {
  side: Side;
  line: number /* units */;
  from: number;
  to: number /* m */;
}

export type OpenEdges = ReturnType<typeof openEdges>;

/** Is this side of an open room built as posts (true) or as a screen wall? A teras is always open. */
export const sideOpen = (r: Room, side: Side) => r.k === 'teras' || !r.open || r.open.includes(side);

/**
 * Outside edges of open rooms: posts, railing runs and beams. `gaps` are stair landings.
 * Screened sides are left out; a teras has railings only. Post heights are filled in by the caller.
 */
export function openEdges(t: StoreyTopology, storey: number, gaps: Gap[] = [], rail = storey > 0) {
  const posts = new Map<string, Post>(),
    railings: RailRun[] = [],
    beams: { a: Pt; b: Pt; room: number; arch: boolean }[] = [];
  const sides = new Map<string, [number, number]>(); // grid point -> outward push
  const edges: { s: WallSegment; side: Side; room: number }[] = [];
  for (const s of t.segments) {
    const room = s.neg || s.pos;
    if ((s.neg && s.pos) || !t.isOpen(room)) continue;
    const side: Side = s.axis === 'x' ? (s.neg ? 2 : 0) : s.neg ? 1 : 3;
    if (!sideOpen(t.rooms.get(room)!, side)) continue;
    edges.push({ s, side, room });
    for (const a of [s.from, s.to]) {
      const k = s.axis === 'x' ? `${a},${s.line}` : `${s.line},${a}`;
      const p = sides.get(k) ?? [0, 0];
      p[0] = DIRS[side][0] || p[0];
      p[1] = DIRS[side][1] || p[1];
      sides.set(k, p);
    }
  }
  const flush = (x: number, z: number) =>
    [
      [0, 0],
      [-1, 0],
      [0, -1],
      [-1, -1],
    ].some(([i, j]) => {
      const id = t.grid.get(x + i, z + j);
      return id !== 0 && !t.isOpen(id);
    });
  for (const { s, side, room } of edges) {
    const h = s.axis === 'x';
    const node = (u: number): Pt => (h ? [u, s.line] : [s.line, u]);
    const end = (a: number): Pt => {
      const g = node(a),
        o = sides.get(`${g[0]},${g[1]}`)!;
      return [g[0] * UNIT + o[0] * POST_OUT, g[1] * UNIT + o[1] * POST_OUT];
    };
    const kind = t.rooms.get(room)!.k,
      eyvan = kind === 'eyvan',
      roofed = kind !== 'teras';
    const A = end(s.from),
      B = end(s.to),
      ax = h ? 0 : 1;
    const stations = evenSpan(A[ax], B[ax], eyvan ? 1e9 : POST_SPAN);
    const pts = stations.map((u): Pt => (h ? [u, A[1]] : [A[0], u]));
    if (roofed) {
      beams.push({ a: A, b: B, room, arch: eyvan });
      pts.forEach((p, i) => {
        const gridEnd = i === 0 ? node(s.from) : i === pts.length - 1 ? node(s.to) : null;
        if (gridEnd && flush(gridEnd[0], gridEnd[1])) return; // the wall carries the beam
        posts.set(`${p[0].toFixed(3)},${p[1].toFixed(3)}`, { x: p[0], z: p[1], y0: 0, y1: 0, storey });
      });
    }
    if (!rail || (eyvan && storey === 0)) continue;
    for (let i = 0; i + 1 < pts.length; i++) {
      let spans: [number, number][] = [[pts[i][ax], pts[i + 1][ax]]];
      for (const g of gaps)
        if (g.side === side && g.line === s.line)
          spans = spans
            .flatMap(([a, b]): [number, number][] => [
              [a, Math.min(b, g.from)],
              [Math.max(a, g.to), b],
            ])
            .filter(([a, b]) => b - a > 0.2);
      for (const [a, b] of spans)
        railings.push({
          a: h ? [a, A[1]] : [A[0], a],
          b: h ? [b, A[1]] : [A[0], b],
          side,
          panels: Math.max(1, Math.round((b - a) / RAIL_PANEL)),
          storey,
        });
    }
  }
  return { posts: [...posts.values()], railings, beams };
}
