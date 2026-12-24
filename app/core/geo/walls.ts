// A wall face with holes, in face coordinates: u to the right (seen from the front), v = height (m).
import type { Arch } from '../model.ts';
import type { Pt } from './topology.ts';

export interface Hole {
  u: number /* centre */;
  w: number;
  sill: number;
  top: number;
  arch: Arch;
}
export const ARCH_SEGMENTS: Record<Arch, number> = { flat: 1, segment: 8, round: 12, pointed: 12, lobed: 24 };
export const AO_BASE = 0.5,
  AO_TOP = 0.7;

export function archRise(h: Hole): number {
  const k = { flat: 0, segment: 0.18, round: 0.5, pointed: 0.65, lobed: 0.45 }[h.arch];
  return Math.min(k * h.w, (h.top - h.sill) * 0.6);
}
/** Head outline from left to right as [u, v]. The ends sit on the spring line. */
export function headPolyline(h: Hole, detail = 1): Pt[] {
  const rise = archRise(h),
    spring = h.top - rise,
    l = h.u - h.w / 2;
  const n = Math.max(1, Math.round(ARCH_SEGMENTS[h.arch] * detail));
  const f = (t: number): number => {
    if (h.arch === 'flat') return 0;
    if (h.arch === 'pointed') {
      const x = t <= 0.5 ? t : 1 - t;
      return Math.sqrt(Math.max(0, 1 - (1 - x) ** 2)) / Math.sqrt(0.75);
    }
    if (h.arch === 'segment') {
      const c = h.w / 2,
        R = (c * c + rise * rise) / (2 * rise),
        x = (t - 0.5) * h.w;
      return (Math.sqrt(R * R - x * x) - (R - rise)) / rise;
    }
    if (h.arch === 'lobed')
      return (0.75 * Math.sin(Math.PI * t) ** 0.6 + 0.25 * Math.abs(Math.sin(3 * Math.PI * t))) / 1.0;
    return Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
  };
  const out: Pt[] = [];
  // round and pointed heads are steep at the ends: cluster samples there; lobes cluster at every cusp
  const ease = (s: number) => (1 - Math.cos(Math.PI * s)) / 2;
  const param = (i: number): number => {
    if (h.arch === 'round' || h.arch === 'pointed') return ease(i / n);
    if (h.arch === 'lobed' && n % 3 === 0) {
      const per = n / 3,
        k = Math.min(2, Math.floor(i / per));
      return (k + ease((i - k * per) / per)) / 3;
    }
    return i / n;
  };
  for (let i = 0; i <= n; i++) {
    const t = param(i);
    out.push([l + h.w * t, spring + (i === 0 || i === n ? 0 : rise * f(t))]);
  }
  return out;
}

export interface FaceInput {
  width: number;
  y0: number;
  y1: number;
  holes: Hole[];
  extraU?: number[];
  detail?: number;
}
export interface FaceMesh {
  tris: Pt[][]; // counter-clockwise seen from the front
  outlines: Pt[][]; // per accepted hole, CCW loop, split exactly like the face edges
  holes: Hole[];
  rejected: Hole[];
}
const ROW_SNAP = 2e-3;
const uniq = (a: number[], tol = 1e-4) => {
  // closer values are one vertex line
  a.sort((x, y) => x - y);
  const out: number[] = [];
  for (const v of a) if (!out.length || v - out[out.length - 1] > tol) out.push(v);
  return out;
};
const at = (line: Pt[], u: number): number => {
  let i = 1;
  while (i < line.length - 1 && line[i][0] < u - 1e-9) i++;
  const a = line[i - 1],
    b = line[i];
  return a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]);
};

export function meshFace(f: FaceInput): FaceMesh {
  const holes: Hole[] = [],
    rejected: Hole[] = [];
  for (const h of f.holes) {
    const l = h.u - h.w / 2,
      r = h.u + h.w / 2;
    const fits =
      h.w > 0.05 &&
      h.top - h.sill > 0.05 &&
      l >= 0.02 &&
      r <= f.width - 0.02 &&
      h.sill >= f.y0 - 1e-6 &&
      h.top <= f.y1 - 0.02;
    const clash = holes.some(
      o => l < o.u + o.w / 2 + 0.02 && r > o.u - o.w / 2 - 0.02 && h.sill < o.top + 0.02 && h.top > o.sill - 0.02,
    );
    (fits && !clash ? holes : rejected).push(h);
  }
  const rawHeads = holes.map(h => headPolyline(h, f.detail ?? 1));
  // Row heights closer than 2 mm become one row, and every sill / spring / head value within 2 mm of a row
  // takes that row's value. Without this, near-coincident heights leave hairline T-junctions.
  const rows = uniq(
    [f.y0, f.y1, f.y0 + AO_BASE, f.y1 - AO_TOP, ...holes.map(h => h.sill), ...rawHeads.map(l => l[0][1])].filter(
      v => v >= f.y0 - 1e-9 && v <= f.y1 + 1e-9,
    ),
    ROW_SNAP,
  );
  const snap = (v: number) => rows.find(r => Math.abs(r - v) <= ROW_SNAP) ?? v;
  const heads = rawHeads.map(l => l.map(([u, v]): Pt => [u, snap(v)]));
  const sills = holes.map(h => snap(h.sill));
  const springs = heads.map(l => l[0][1]);
  const us = [0, f.width, ...(f.extraU ?? []).filter(u => u > 1e-6 && u < f.width - 1e-6)];
  for (const line of heads)
    for (let i = 0; i < line.length; i++) {
      us.push(line[i][0]);
      if (!i) continue;
      const a = line[i - 1],
        b = line[i];
      for (const r of rows)
        if ((a[1] - r) * (b[1] - r) < -1e-12) us.push(a[0] + ((b[0] - a[0]) * (r - a[1])) / (b[1] - a[1]));
    }
  const U = uniq(us);
  const head = (i: number, u: number) => snap(at(heads[i], u));
  const tris: Pt[][] = [];
  const emit = (a: Pt, b: Pt, c: Pt) => {
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 1e-10) tris.push([a, b, c]);
  };
  for (let s = 0; s + 1 < U.length; s++) {
    const a = U[s],
      b = U[s + 1],
      mid = (a + b) / 2;
    const here = holes
      .map((_, i) => i)
      .filter(i => mid > holes[i].u - holes[i].w / 2 && mid < holes[i].u + holes[i].w / 2)
      .sort((i, j) => holes[i].sill - holes[j].sill);
    let lo: [number, number] = [f.y0, f.y0];
    const solids: { lo: [number, number]; hi: [number, number] }[] = [];
    for (const i of here) {
      solids.push({ lo, hi: [sills[i], sills[i]] });
      lo = [head(i, a), head(i, b)];
    }
    solids.push({ lo, hi: [f.y1, f.y1] });
    for (const so of solids) {
      const cuts: [number, number][] = [so.lo];
      // a row that only touches one end of a slanted boundary still needs its vertex there
      const lo0 = Math.min(...so.lo),
        lo1 = Math.max(...so.lo),
        hi0 = Math.min(...so.hi),
        hi1 = Math.max(...so.hi);
      for (const r of rows) if (r > lo0 + 1e-7 && r > lo1 - 1e-7 && r < hi1 - 1e-7 && r < hi0 + 1e-7) cuts.push([r, r]);
      cuts.push(so.hi);
      for (let c = 0; c + 1 < cuts.length; c++) {
        const p: Pt = [a, cuts[c][0]],
          q: Pt = [b, cuts[c][1]],
          t: Pt = [b, cuts[c + 1][1]],
          v: Pt = [a, cuts[c + 1][0]];
        emit(p, q, t);
        emit(p, t, v);
      }
    }
  }
  const outlines = holes.map((h, i) => {
    const l = h.u - h.w / 2,
      r = h.u + h.w / 2,
      inU = U.filter(u => u >= l - 1e-4 && u <= r + 1e-4);
    const jamb = rows.filter(v => v > sills[i] + 1e-6 && v < springs[i] - 1e-6);
    const loop: Pt[] = inU.map(u => [u, sills[i]] as Pt);
    for (const v of jamb) loop.push([inU[inU.length - 1], v]);
    for (let k = inU.length - 1; k >= 0; k--) loop.push([inU[k], head(i, inU[k])]);
    for (let k = jamb.length - 1; k >= 0; k--) loop.push([inU[0], jamb[k]]);
    return loop;
  });
  return { tris, outlines, holes, rejected };
}

/** Vertex AO factor at height v of a face spanning y0..y1. */
export function aoAt(v: number, y0: number, y1: number): number {
  if (v < y0 + AO_BASE) return 0.72 + (0.28 * (v - y0)) / AO_BASE;
  if (v > y1 - AO_TOP) return 1 - (0.22 * (v - (y1 - AO_TOP))) / AO_TOP;
  return 1;
}

/** u values where the face p0->p1 crosses the wobble lattice. */
export function latticeU(p0: Pt, p1: Pt, step: number): number[] {
  const ax = Math.abs(p1[0] - p0[0]) > Math.abs(p1[1] - p0[1]) ? 0 : 1;
  const len = Math.abs(p1[ax] - p0[ax]),
    lo = Math.min(p0[ax], p1[ax]),
    out: number[] = [];
  for (let k = Math.ceil(lo / step) * step; k <= lo + len; k += step) out.push(Math.abs(k - p0[ax]));
  return out;
}
