// Roofs with real tiles: every clay tile, shingle, slate and ridge cap is geometry, laid along the roof planes.

import { mix } from '../colours.ts';
import type { Mat } from '../contracts.ts';
import { clipHalf } from '../geo/poly.ts';
import type { Roof } from '../geo/roof.ts';
import { tileColumns, wallTopProfile } from '../geo/roof.ts';
import type { Pt } from '../geo/topology.ts';
import { OUTER_FACE, offsetLoop, traceLoops } from '../geo/topology.ts';
import { makeWobble } from '../geo/wobble.ts';
import type { RoofCover } from '../model.ts';
import { FLAG, isOpen, UNIT } from '../model.ts';
import { type BuildEnv, mat, pickBox, plain, type Sink } from './env.ts';
import { Face } from './face.ts';
import { KIT, OUT, place, rotOf, sizeOf } from './kit.ts';
import type { SurfaceWriter, V3 } from './mesh.ts';
import { solidGrid, timber, type WallEdge } from './walls.ts';

/** column width of half-round tiles and exposed length of a tile, m */
export const TILE_W = 0.22,
  TILE_L = 0.33;

/** a frame on a roof plane: o = point, e = to the right when looking up the slope, s = up the slope, n = out of the roof */
export interface Frame {
  o: V3;
  e: V3;
  s: V3;
  n: V3;
}

// arc of a half-round tile from left to right
const arc = (k: number) =>
  Array.from({ length: k + 1 }, (_, i) => {
    const a = Math.PI * (1 - i / k);
    return [Math.cos(a), Math.sin(a)] as const;
  });
const ARC4 = arc(4),
  ARC3 = arc(3),
  ARC6 = arc(6);

/** half-round tile lying along the slope from l0 to l1: radius r0 at its lower end, r1 at the upper; h0, h1 = height of its edges over the plane; t = shift across */
function halfRound(
  w: SurfaceWriter,
  f: Frame,
  t: number,
  l0: number,
  l1: number,
  r0: number,
  r1: number,
  h0: number,
  h1: number,
  a: readonly (readonly [number, number])[],
  cap: number,
  tilt = 0,
): void {
  const { o, e, s, n } = f,
    k = a.length,
    b = w.vertexCount;
  for (let q = 0; q < 2; q++) {
    const r = q ? r1 : r0,
      h = q ? h1 : h0,
      l = q ? l1 : l0,
      tt = t + (q ? tilt : 0);
    for (let i = 0; i < k; i++) {
      const c = a[i][0],
        d = a[i][1],
        x = tt + c * r,
        y = h + d * r * 0.86;
      w.vertex(
        o[0] + e[0] * x + n[0] * y + s[0] * l,
        o[1] + e[1] * x + n[1] * y + s[1] * l,
        o[2] + e[2] * x + n[2] * y + s[2] * l,
        e[0] * c + n[0] * d,
        e[1] * c + n[1] * d,
        e[2] * c + n[2] * d,
        l,
        i * 0.07,
        (0.5 + 0.5 * d) * (q ? 0.8 : 1),
      );
    }
  }
  for (let i = 0; i + 1 < k; i++) {
    w.tri(b + i, b + i + 1, b + k + i + 1);
    w.tri(b + i, b + k + i + 1, b + k + i);
  }
  if (!cap) return;
  // the lower end: a dark crescent that separates the courses
  const c0 = w.vertexCount;
  for (let i = 0; i < k; i++) {
    const x = t + a[i][0] * r0,
      y = h0 + a[i][1] * r0 * 0.86;
    w.vertex(
      o[0] + e[0] * x + n[0] * y + s[0] * l0,
      o[1] + e[1] * x + n[1] * y + s[1] * l0,
      o[2] + e[2] * x + n[2] * y + s[2] * l0,
      -s[0],
      -s[1],
      -s[2],
      x,
      y,
      cap,
    );
  }
  for (let i = 1; i + 1 < k; i++) w.tri(c0, c0 + k - i, c0 + k - i - 1);
}
/** hand-made tiles are never one colour: most alike, some weathered grey-green, some pale, some burnt */
const TONES = new Map<string, Mat[]>();
function fired(m: Mat, rnd: () => number): Mat {
  let t = TONES.get(m.tint);
  if (!t) {
    const q = (to: string, k: number): Mat => ({ ...m, tint: mix(m.tint, to, k) });
    t = [m, m, m, m, m, q('#8a8168', 0.38), q('#c8a272', 0.36), q('#5d3d2e', 0.42), q('#b5623f', 0.4)];
    TONES.set(m.tint, t);
  }
  return t[(rnd() * t.length) | 0];
}
/** brightness of one tile */
function clay(rnd: () => number): number {
  const r = rnd();
  return r < 0.07 ? 0.5 + 0.2 * rnd() : r > 0.95 ? 1.3 + 0.2 * rnd() : 0.8 + 0.4 * rnd();
}

/** a run of half-round tiles from the eave upwards, `len` metres along the slope. The busiest loop of a build: writes the vertex arrays itself */
export function tileRun(
  w: SurfaceWriter,
  f: Frame,
  m: Mat,
  len: number,
  rnd: () => number,
  hi: boolean,
  first = -0.05,
  under = true,
  round = false,
): void {
  // small screens get longer tiles: a quarter fewer courses, and nobody can tell
  const TL = hi || !under ? TILE_L : TILE_L * 1.33,
    rows = Math.max(1, Math.ceil((len - first - 0.04) / TL)),
    { o, e, s, n } = f,
    A = round ? ARC6 : hi ? ARC4 : ARC3,
    k5 = A.length;
  w.reserve(rows * (12 + 3 * k5), rows * 3 * (8 + 3 * k5));
  // what stays the same for the whole run: normals and shading
  const pack = (x: number, y: number, z: number) =>
    (Math.round(x * 127) & 255) | ((Math.round(y * 127) & 255) << 8) | ((Math.round(z * 127) & 255) << 16);
  const N = new Uint32Array(w.n.buffer),
    C = new Uint32Array(w.c.buffer),
    D = new Uint32Array(w.d.buffer),
    P = w.p,
    T = w.t,
    I = w.i;
  const nArc = A.map(([c, d]) => pack(e[0] * c + n[0] * d, e[1] * c + n[1] * d, e[2] * c + n[2] * d)),
    nCh = [0.5, 0, -0.5].map((c, i) => {
      const d = i === 1 ? 1 : 0.866;
      return pack(e[0] * c + n[0] * d, e[1] * c + n[1] * d, e[2] * c + n[2] * d);
    }),
    nLow = pack(-s[0], -s[1], -s[2]);
  let v = w.vertexCount,
    q = w.indexCount,
    R = 0,
    G = 0,
    B = 0,
    data = 0;
  const colour = (ao: number) => {
    const k = Math.sqrt(ao);
    return ((R * k + 0.5) & 255) | (((G * k + 0.5) & 255) << 8) | (((B * k + 0.5) & 255) << 16);
  };
  const put = (x: number, y: number, l: number, normal: number, u: number, t: number, col: number) => {
    const a = v * 3;
    P[a] = o[0] + e[0] * x + n[0] * y + s[0] * l;
    P[a + 1] = o[1] + e[1] * x + n[1] * y + s[1] * l;
    P[a + 2] = o[2] + e[2] * x + n[2] * y + s[2] * l;
    N[v] = normal;
    T[v * 2] = u;
    T[v * 2 + 1] = t;
    C[v] = col;
    D[v] = data;
    v++;
  };
  const tone = (shade: number) => {
    w.paint(fired(m, rnd), 0, shade).rand(rnd());
    R = w.r;
    G = w.g;
    B = w.b;
    data = (w.layer | (w.flags << 8) | (w.stg << 16) | (w.rnd << 24)) >>> 0;
  };
  for (let k = 0; k < rows; k++) {
    const l0 = first + k * TL + (k ? 0.012 * (rnd() - 0.5) : 0),
      l1 = Math.min(len + 0.02, first + (k + 1) * TL + 0.05);
    if (l1 - l0 < 0.03) break;
    // hollow tile first, half a course lower
    tone(clay(rnd) * 0.9);
    let b = v;
    const cEdge = colour(0.4),
      cMid = colour(0.56),
      lc = l0 - 0.02,
      mid = TILE_W / 2,
      lip = hi || k === 0,
      eave = k === 0;
    for (let r = 0; r < 2; r++) {
      const h = r ? 0.004 : 0.022,
        l = r ? l1 : lc;
      put(mid - 0.062, h + 0.03, l, nCh[0], l, 0, cEdge);
      put(mid, h, l, nCh[1], l, 0.09, cMid);
      put(mid + 0.062, h + 0.03, l, nCh[2], l, 0.18, cEdge);
    }
    for (let i = 0; i < 2; i++) {
      I[q++] = b + i;
      I[q++] = b + i + 1;
      I[q++] = b + 4 + i;
      I[q++] = b + i;
      I[q++] = b + 4 + i;
      I[q++] = b + 3 + i;
    }
    // the end of the hollow tile is in the shadow of the next course: only the one at the eave can be seen into
    if (eave && under) {
      b = v;
      const c = colour(0.35);
      for (let r = 0; r < 2; r++) {
        const d = r ? 0.02 : 0;
        put(mid - 0.062, 0.052 - d, lc, nLow, mid - 0.062, 0.052 - d, c);
        put(mid, 0.022 - d, lc, nLow, mid, 0.022 - d, c);
        put(mid + 0.062, 0.052 - d, lc, nLow, mid + 0.062, 0.052 - d, c);
      }
      for (let i = 0; i < 2; i++) {
        I[q++] = b + i;
        I[q++] = b + 3 + i;
        I[q++] = b + 4 + i;
        I[q++] = b + i;
        I[q++] = b + 4 + i;
        I[q++] = b + i + 1;
      }
    }
    // the covering tile
    tone(clay(rnd));
    const j = 0.008 * (rnd() - 0.5),
      r0 = 0.079 + 0.005 * rnd(),
      r1 = r0 - 0.011,
      h0 = 0.042 + 0.005 * rnd(),
      tilt = 0.01 * (rnd() - 0.5);
    b = v;
    for (let i = 0; i < k5; i++)
      put(j + A[i][0] * r0, h0 + A[i][1] * r0 * 0.86, l0, nArc[i], l0, i * 0.07, colour(0.5 + 0.5 * A[i][1]));
    for (let i = 0; i < k5; i++)
      put(
        j + tilt + A[i][0] * r1,
        0.018 + A[i][1] * r1 * 0.86,
        l1,
        nArc[i],
        l1,
        i * 0.07,
        colour((0.5 + 0.5 * A[i][1]) * 0.8),
      );
    for (let i = 0; i + 1 < k5; i++) {
      I[q++] = b + i;
      I[q++] = b + i + 1;
      I[q++] = b + k5 + i + 1;
      I[q++] = b + i;
      I[q++] = b + k5 + i + 1;
      I[q++] = b + k5 + i;
    }
    if (!lip) continue;
    // its lower end: a dark crescent that separates the courses
    b = v;
    const c = colour(k ? 0.32 : 0.42);
    for (let i = 0; i < k5; i++) {
      const x = j + A[i][0] * r0,
        y = h0 + A[i][1] * r0 * 0.86;
      put(x, y, l0, nLow, x, y, c);
    }
    for (let i = 1; i + 1 < k5; i++) {
      I[q++] = b;
      I[q++] = b + k5 - i;
      I[q++] = b + k5 - i - 1;
    }
  }
  w.vertexCount = v;
  w.indexCount = q;
}
/** interlocking factory tiles: flat pans with a rolled edge */
function flatTileRun(
  w: SurfaceWriter,
  f: Frame,
  m: Mat,
  len: number,
  rnd: () => number,
  hi: boolean,
  width: number,
): void {
  const L = 0.335,
    rows = Math.max(1, Math.ceil((len + 0.01) / L)),
    a = width / 2;
  const P = (x: number, y: number, l: number): V3 => [
    f.o[0] + f.e[0] * x + f.n[0] * y + f.s[0] * l,
    f.o[1] + f.e[1] * x + f.n[1] * y + f.s[1] * l,
    f.o[2] + f.e[2] * x + f.n[2] * y + f.s[2] * l,
  ];
  const prof: [number, number][] = [
    [-a, 0.012],
    [-a + 0.05, 0.004],
    [a - 0.055, 0.004],
    [a - 0.04, 0.03],
    [a - 0.012, 0.03],
    [a, 0.012],
  ];
  for (let k = 0; k < rows; k++) {
    const l0 = -0.05 + k * L,
      l1 = Math.min(len + 0.02, l0 + L + 0.01),
      up = 0.042,
      lo = 0.02;
    if (l1 - l0 < 0.02) break;
    w.paint(m, 0, 0.82 + 0.36 * rnd()).rand(rnd());
    for (let i = 0; i + 1 < prof.length; i++) {
      const [x0, y0] = prof[i],
        [x1, y1] = prof[i + 1],
        s0 = i === 1 ? 1 : 0.86;
      w.quad(P(x0, y0 + up, l0), P(x1, y1 + up, l0), P(x1, y1 + lo, l1), P(x0, y0 + lo, l1), x0, l0, [
        s0,
        s0,
        0.7,
        0.7,
      ]);
    }
    if (hi || !k)
      w.quad(P(-a, lo - 0.005, l0), P(a, lo - 0.005, l0), P(a, 0.012 + up, l0), P(-a, 0.012 + up, l0), 0, 0, 0.4);
  }
}
/** ribbed metal sheets */
function sheetRun(
  w: SurfaceWriter,
  f: Frame,
  m: Mat,
  len: number,
  rnd: () => number,
  width: number,
  sheet: number,
): void {
  const P = (x: number, y: number, l: number): V3 => [
    f.o[0] + f.e[0] * x + f.n[0] * y + f.s[0] * l,
    f.o[1] + f.e[1] * x + f.n[1] * y + f.s[1] * l,
    f.o[2] + f.e[2] * x + f.n[2] * y + f.s[2] * l,
  ];
  const a = width / 2,
    prof: [number, number][] = [
      [-a, 0.012],
      [a - 0.05, 0.012],
      [a - 0.035, 0.045],
      [a - 0.015, 0.045],
      [a, 0.012],
    ];
  for (let l = -0.06, k = 0; l < len; l += 1.9, k++) {
    const r = random2(sheet * 31 + k),
      l1 = Math.min(len + 0.02, l + 1.96);
    w.paint(m, 0, 0.8 + 0.4 * r).rand(r);
    for (let i = 0; i + 1 < prof.length; i++)
      w.quad(
        P(prof[i][0], prof[i][1] + 0.03, l),
        P(prof[i + 1][0], prof[i + 1][1] + 0.03, l),
        P(prof[i + 1][0], prof[i + 1][1] + 0.018, l1),
        P(prof[i][0], prof[i][1] + 0.018, l1),
        prof[i][0] + rnd() * 0.001,
        l,
        i === 0 ? 1 : 0.85,
      );
  }
}
const random2 = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

// ------------------------------------------------------------------ a whole roof
interface Plane {
  f: Roof['faces'][number];
  a: number;
  b: number;
  c: number;
  cos: number;
  sin: number;
  e: Pt;
}
const planeOf = (roof: Roof, k: number): Plane => {
  const f = roof.faces[k],
    { a, b, c } = f.plane,
    cos = 1 / Math.hypot(1, roof.pitch);
  return { f, a, b, c, cos, sin: roof.pitch * cos, e: [-b, a] };
};
/** frame at eave coordinate u and plan distance s from the eave */
function frameAt(roof: Roof, p: Plane, u: number, s: number, plate: number): Frame {
  const q = p.a ? p.a * (s - p.c) : p.b * (s - p.c),
    x = p.a ? q : u,
    z = p.a ? u : q;
  return {
    o: [x, plate + roof.pitch * (s - roof.eave), z],
    e: [p.e[0], 0, p.e[1]],
    s: [p.a * p.cos, p.sin, p.b * p.cos],
    n: [-p.a * p.sin, p.cos, -p.b * p.sin],
  };
}
/** u ranges of a face at plan distance s */
function rowSpans(p: Plane, s: number): [number, number][] {
  const hits: number[] = [];
  for (const l of p.f.loops)
    for (let i = 0; i < l.length; i++) {
      const A = l[i],
        B = l[(i + 1) % l.length],
        da = p.a * A[0] + p.b * A[1] + p.c - s,
        db = p.a * B[0] + p.b * B[1] + p.c - s;
      if (da <= 0 === db <= 0) continue;
      const t = da / (da - db),
        ui = p.a ? 1 : 0;
      hits.push(A[ui] + (B[ui] - A[ui]) * t);
    }
  hits.sort((x, y) => x - y);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i + 1] - hits[i] > 0.03) out.push([hits[i], hits[i + 1]]);
  return out;
}

export function buildRoofs(e: BuildEnv, out: Sink, walls: WallEdge[][][]): void {
  const { c } = e;
  c.roofs.forEach((roof, i) => {
    if (roof) (roof.pitch > 0 ? pitched : flat)(e, out, roof, i, walls[i]);
  });
  c.storeys.forEach((_, i) => tops(e, out, i));
}

function cover(e: BuildEnv, w: SurfaceWriter, roof: Roof, plate: number, kind: RoofCover, m: Mat, i: number): void {
  const hi = !e.lean;
  if (kind === 'alaturka' || kind === 'marsilya' || kind === 'sac') {
    const width = kind === 'alaturka' ? TILE_W : kind === 'marsilya' ? 0.235 : 0.42;
    const planes = roof.faces.map((_, k) => planeOf(roof, k));
    for (const col of tileColumns(roof, width)) {
      const p = planes[col.face],
        f = frameAt(roof, p, col.u, col.s0, plate),
        len = (col.s1 - col.s0) / p.cos + 0.03,
        rnd = e.rng(col.face, col.u * 100, i, 3);
      // a column that starts at a hip or valley begins under the neighbouring face
      const start = col.s0 < 0.02 ? -0.05 : -0.1;
      if (kind === 'alaturka') tileRun(w, f, m, len, rnd, hi, start, true, e.round);
      else if (kind === 'marsilya') flatTileRun(w, f, m, len, rnd, hi, width);
      else sheetRun(w, f, m, len, rnd, width, Math.floor(col.u / 0.84) + col.face * 57);
    }
    return;
  }
  if (kind === 'hartama' || kind === 'tas') {
    const slate = kind === 'tas',
      L = slate ? 0.3 : 0.36,
      thick = slate ? 0.035 : 0.02;
    roof.faces.forEach((_, k) => {
      const p = planeOf(roof, k);
      if (!p.a && !p.b) return;
      let far = 0;
      for (const l of p.f.loops) for (const q of l) far = Math.max(far, p.a * q[0] + p.b * q[1] + p.c);
      const rnd = e.rng(k, i, 11);
      for (let s = 0; s < far - 0.02; s += L * p.cos) {
        for (const [u0, u1] of rowSpans(p, Math.min(far - 0.03, s + L * p.cos * 0.5))) {
          let u = u0 - 0.05 * rnd();
          while (u < u1 - 0.02) {
            const wide = slate ? 0.24 + 0.34 * rnd() : 0.11 + 0.13 * rnd(),
              g = 0.006,
              u2 = Math.min(u1 + 0.05, u + wide),
              jut = (slate ? 0.05 : 0.04) * (rnd() - 0.4);
            const f = frameAt(roof, p, (u + u2) / 2, s, plate),
              half = (u2 - u) / 2 - g,
              l0 = -0.05 - jut,
              l1 = L + 0.05,
              h0 = 0.022 + thick,
              h1 = 0.016,
              lean = 0.012 * (rnd() - 0.5);
            const P = (x: number, y: number, l: number): V3 => [
              f.o[0] + f.e[0] * x + f.n[0] * y + f.s[0] * l,
              f.o[1] + f.e[1] * x + f.n[1] * y + f.s[1] * l,
              f.o[2] + f.e[2] * x + f.n[2] * y + f.s[2] * l,
            ];
            w.paint(m, 0, 0.72 + 0.55 * rnd()).rand(rnd());
            const A = P(-half, h0 + lean, l0),
              B = P(half, h0 - lean, l0),
              C = P(half, h1, l1),
              D = P(-half, h1, l1);
            // wood grain runs up the slope
            w.poly(
              [A, B, C, D],
              slate
                ? [
                    [0, 0],
                    [2 * half, 0],
                    [2 * half, l1 - l0],
                    [0, l1 - l0],
                  ]
                : [
                    [0, 0],
                    [0, 2 * half],
                    [l1 - l0, 2 * half],
                    [l1 - l0, 0],
                  ],
              [1, 1, 0.7, 0.7],
            );
            const lowA = P(-half, h0 - thick, l0),
              lowB = P(half, h0 - thick, l0);
            w.quad(lowA, lowB, B, A, 0, 0, 0.55);
            if (hi) {
              w.poly(
                [P(-half, h1 - 0.01, l1), lowA, A, D],
                [
                  [0, 0],
                  [L, 0],
                  [L, thick],
                  [0, thick],
                ],
                0.5,
              );
              w.poly(
                [lowB, P(half, h1 - 0.01, l1), C, B],
                [
                  [0, 0],
                  [L, 0],
                  [L, thick],
                  [0, thick],
                ],
                0.5,
              );
            }
            u = u2;
          }
        }
      }
    });
    return;
  }
  if (kind === 'keci_kili') {
    hairCloth(e, w, roof, plate, m, i);
    return;
  }
  // earth or turf: one soft surface
  w.paint(m).rand(0.3);
  for (const q of roof.pieces) {
    const pl = roof.faces[q.face].plane;
    w.poly(
      q.poly.map(([x, z]): V3 => [x, plate + roof.pitch * (pl.a * x + pl.b * z + pl.c - roof.eave) + 0.09, z]),
      q.poly.map(([x, z]) => [x, -z] as const),
      1,
    );
  }
}

/** Strips of woven goat hair, sewn together side by side along the ridge: each a little lighter or darker than the next
 *  and lapped over the one below, with a thick seam between them. */
function hairCloth(e: BuildEnv, w: SurfaceWriter, roof: Roof, plate: number, m: Mat, i: number): void {
  const STRIP = 0.62, // along the slope, m
    LAP = 0.028,
    SEAM = 0.045,
    WEAVE = 0.4; // the cloth picture shown larger: coarse yarn
  const y = (p: Plane, x: number, z: number) => plate + roof.pitch * (p.a * x + p.b * z + p.c - roof.eave) + 0.075;
  const tone = (k: number, face: number) => {
    const r = e.rng(k, i, 29)();
    // now and then a strip of brown sheep's wool
    return (k % 5 === 3 ? 2.1 : 0.7 + 0.75 * r) * (0.94 + 0.12 * e.rng(k, face, 31)());
  };
  for (const q of roof.pieces) {
    const p = planeOf(roof, q.face),
      wide = STRIP * p.cos,
      at = ([x, z]: Pt) => p.a * x + p.b * z + p.c;
    const s = q.poly.map(at);
    for (let k = Math.floor(Math.min(...s) / wide + 1e-6); k * wide < Math.max(...s) - 1e-4; k++) {
      const part = clipHalf(clipHalf(q.poly, p.a, p.b, p.c - k * wide), -p.a, -p.b, (k + 1) * wide - p.c);
      if (part.length < 3) continue;
      w.paint(m, 0, tone(k, q.face)).rand(e.rng(k, i, 37)());
      w.poly(
        part.map((v): V3 => [v[0], y(p, v[0], v[1]) + LAP * (1 - (at(v) / wide - k)), v[1]]),
        part.map(([x, z]) =>
          p.a ? ([z * WEAVE, (x / p.cos) * WEAVE] as const) : ([x * WEAVE, (z / p.cos) * WEAVE] as const),
        ),
        part.map(v => 0.8 + 0.2 * Math.min(1, (at(v) / wide - k) * 4)),
      );
    }
  }
  roof.faces.forEach((_, n) => {
    const p = planeOf(roof, n);
    if (!p.a && !p.b) return;
    const wide = STRIP * p.cos;
    let far = 0;
    for (const l of p.f.loops) for (const v of l) far = Math.max(far, p.a * v[0] + p.b * v[1] + p.c);
    for (let s = wide; s < far - 0.05; s += wide)
      for (const [u0, u1] of rowSpans(p, s)) {
        const f = frameAt(roof, p, (u0 + u1) / 2, s, plate),
          half = (u1 - u0) / 2;
        const P = (x: number, h: number, l: number): V3 => [
          f.o[0] + f.e[0] * x + f.n[0] * h + f.s[0] * l,
          f.o[1] + f.e[1] * x + f.n[1] * h + f.s[1] * l,
          f.o[2] + f.e[2] * x + f.n[2] * h + f.s[2] * l,
        ];
        w.paint(m, 0, 1.25).rand(0.6);
        const top = 0.075 + LAP + 0.008;
        w.quad(P(-half, 0.07, -SEAM), P(half, 0.07, -SEAM), P(half, top, 0), P(-half, top, 0), 0, 0, [0.6, 0.6, 1, 1]);
        w.quad(P(-half, top, 0), P(half, top, 0), P(half, 0.07, SEAM), P(-half, 0.07, SEAM), 0, 0, [1, 1, 0.7, 0.7]);
      }
  });
}

function pitched(e: BuildEnv, out: Sink, roof: Roof, i: number, walls: WallEdge[][]): void {
  const { c } = e,
    { spec } = c,
    w = out.s,
    R = spec.roof,
    plate = c.base[i] + c.height[i],
    from = w.vertexCount,
    t = c.storeys[i];
  const clayRoof = R.cover === 'alaturka' || R.cover === 'marsilya',
    boxed = R.soffit === 'boxed',
    deep = boxed ? 0.13 : 0.07;

  // ---------------- underside of the eaves
  w.stage(4).paint(R.soffitMat).rand(0.15);
  const solid = solidGrid(t),
    covered = (p: Pt) => solid.get(Math.floor(p[0] / UNIT), Math.floor(p[1] / UNIT)) !== 0;
  for (const q of roof.pieces) {
    const m = q.poly.reduce((s, p) => [s[0] + p[0] / q.poly.length, s[1] + p[1] / q.poly.length] as Pt, [0, 0] as Pt);
    if (covered(m)) continue;
    const pl = roof.faces[q.face].plane,
      pts = q.poly
        .map(([x, z]): V3 => [x, plate + roof.pitch * (pl.a * x + pl.b * z + pl.c - roof.eave) - deep, z])
        .reverse();
    w.poly(
      pts,
      pts.map(p => (pl.a ? [p[2], p[0]] : [p[0], p[2]]) as [number, number]),
      0.72,
    );
  }
  // ---------------- rafters
  const frameM: Mat = mat('wood', spec.wood.frame, FLAG.sheltered);
  if (!boxed && e.hi)
    for (const o of roof.outline) {
      if (o.kind !== 'eave') continue;
      const horiz = o.side === 0 || o.side === 2,
        [nx, nz] = OUT[o.side],
        L = o.to - o.from,
        n = Math.max(1, Math.round(L / 0.55)),
        rnd = e.rng(o.side, o.line * 20, o.from * 20, 7);
      for (let k = 0; k <= n; k++) {
        const u = Math.min(Math.max(o.from + (k * L) / n, o.from + 0.08), o.to - 0.08),
          P = (s: number): Pt => (horiz ? [u, o.line - nz * s] : [o.line - nx * s, u]);
        // as long as the roof plane goes on in this direction, at most to the wall
        let s = roof.eave - 0.1;
        while (s > 0.12) {
          const d = roof.dist(...P(s));
          if (Math.abs(d - s) < 2e-3) break;
          s -= 0.1;
        }
        if (s < 0.2) continue;
        const a = P(0.03),
          b = P(s),
          ya = plate + roof.pitch * (0.03 - roof.eave) - deep,
          yb = plate + roof.pitch * (s - roof.eave) - deep,
          T = 0.042,
          H = 0.1,
          rx = horiz ? 1 : 0,
          rz = horiz ? 0 : 1;
        w.paint(frameM, 0, 0.8 + 0.3 * rnd()).rand(rnd());
        const dir: V3 = [b[0] - a[0], yb - ya, b[1] - a[1]],
          side: V3 = [rx * 2 * T, 0, rz * 2 * T];
        // make dir x up = +-side right handed
        const flip = -dir[2] * side[0] + dir[0] * side[2] < 0,
          sd: V3 = flip ? [-side[0], 0, -side[2]] : side;
        w.beam([a[0] - sd[0] / 2, ya - H, a[1] - sd[2] / 2], dir, [0, H, 0], sd, 'Y');
      }
    }
  // ---------------- board along the edge
  for (const o of roof.outline) {
    if (o.kind === 'wall') continue;
    const horiz = o.side === 0 || o.side === 2,
      P = (u: number): Pt => (horiz ? [u, o.line] : [o.line, u]),
      a = P(o.from),
      b = P(o.to),
      rnd = e.rng(o.side, o.line * 20, o.from * 20, 19);
    const f = facing(a, b, o.side),
      H = boxed ? 0.17 : 0.1;
    w.paint(R.fascia);
    if (o.kind === 'eave') {
      const y = plate - roof.pitch * roof.eave;
      timber(w, f, R.fascia, rnd, 0, f.w, y - H + 0.02, y + 0.03, -0.035, 0, '', 4.5);
      continue;
    }
    const [nx, nz] = OUT[o.side],
      prof = wallTopProfile(
        roof,
        [f.p0[0] - nx * 0.002, f.p0[1] - nz * 0.002],
        [f.p1[0] - nx * 0.002, f.p1[1] - nz * 0.002],
      );
    for (let k = 0; k + 1 < prof.length; k++) {
      const A = prof[k],
        B = prof[k + 1],
        u0 = A.t * f.w,
        u1 = B.t * f.w;
      if (u1 - u0 < 0.01) continue;
      w.paint(R.fascia, 0, 0.9 + 0.2 * rnd()).rand(rnd());
      const p = f.at(u0, plate + A.y - 0.17, -0.04);
      w.beam(p, [f.rx * (u1 - u0), B.y - A.y, f.rz * (u1 - u0)], [0, 0.2, 0], [f.nx * 0.04, 0, f.nz * 0.04]);
      // tiles laid over the verge
      if (clayRoof)
        capRun(
          w,
          f.at(u0, plate + A.y + 0.045, -0.05),
          f.at(u1, plate + B.y + 0.045, -0.05),
          R.tile,
          e.rng(o.side, k, 5),
          0.085,
          e.hi,
          false,
        );
    }
  }
  // ---------------- cover
  w.stage(5);
  cover(e, w, roof, plate, R.cover, R.tile, i);
  // ---------------- ridges and hips
  for (const [k, l] of roof.lines.entries()) {
    if (l.type === 'valley') {
      if (R.cover !== 'toprak' && R.cover !== 'keci_kili')
        valley(
          w,
          [l.a[0], plate + l.a[1], l.a[2]],
          [l.b[0], plate + l.b[1], l.b[2]],
          R.cover === 'sac' ? R.ridge : R.tile,
          e.rng(k, i, 31),
        );
      continue;
    }
    const up = l.a[1] <= l.b[1],
      a: V3 = [up ? l.a[0] : l.b[0], plate + Math.min(l.a[1], l.b[1]) + 0.05, up ? l.a[2] : l.b[2]],
      b: V3 = [up ? l.b[0] : l.a[0], plate + Math.max(l.a[1], l.b[1]) + 0.05, up ? l.b[2] : l.a[2]],
      rnd = e.rng(k, i, 29);
    if (R.cover === 'alaturka' || R.cover === 'marsilya' || R.cover === 'tas')
      capRun(w, a, b, R.cover === 'tas' ? R.tile : R.ridge, rnd, 0.115, e.hi, true);
    else if (R.cover === 'hartama' || R.cover === 'sac') ridgeBoards(w, a, b, R.ridge, rnd);
  }
  // old roofs sag a little
  w.displace(makeWobble(c.house.seed + 77, 0.03), from);
  chimneys(e, out, roof, i, walls);
  picks(out, roof, plate, i);
}
const facing = (a: Pt, b: Pt, side: number): Face => {
  const [nx, nz] = OUT[side];
  return -(b[1] - a[1]) * nx + (b[0] - a[0]) * nz > 0 ? new Face(a, b, 0, 1) : new Face(b, a, 0, 1);
};

/** cap tiles from a up to b, bedded in lime mortar */
export function capRun(
  w: SurfaceWriter,
  a: V3,
  b: V3,
  m: Mat,
  rnd: () => number,
  r: number,
  hi: boolean,
  mortar: boolean,
): void {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    L = Math.hypot(...d);
  if (L < 0.12) return;
  const s: V3 = [d[0] / L, d[1] / L, d[2] / L],
    h = Math.hypot(s[0], s[2]) || 1e-9;
  // right when looking along s, and up at a right angle to s
  const e: V3 = [-s[2] / h, 0, s[0] / h],
    n: V3 = [(-s[0] * s[1]) / h, h, (-s[2] * s[1]) / h];
  const f: Frame = { o: a, e, s, n };
  if (mortar) {
    w.paint(LIME, 0, 0.95).rand(rnd());
    const x = r * 0.92,
      o: V3 = [a[0] - e[0] * x - n[0] * 0.05, a[1] - n[1] * 0.05, a[2] - e[2] * x - n[2] * 0.05];
    w.beam(
      o,
      [s[0] * L, s[1] * L, s[2] * L],
      [n[0] * 0.07, n[1] * 0.07, n[2] * 0.07],
      [e[0] * 2 * x, 0, e[2] * 2 * x],
      'y',
      () => 0.85,
    );
  }
  const n0 = Math.max(1, Math.round(L / 0.36)),
    step = L / n0;
  for (let k = 0; k < n0; k++) {
    w.paint(fired(m, rnd), 0, clay(rnd)).rand(rnd());
    halfRound(
      w,
      f,
      0.012 * (rnd() - 0.5),
      k * step - (k ? 0 : 0.05),
      (k + 1) * step + 0.05,
      r,
      r * 0.86,
      0.018 + 0.006 * rnd(),
      -0.004,
      hi ? ARC6 : ARC4,
      k ? 0.35 : 0.5,
      0.014 * (rnd() - 0.5),
    );
  }
}
const LIME: Mat = mat('lime', '#c9bda8');
function ridgeBoards(w: SurfaceWriter, a: V3, b: V3, m: Mat, rnd: () => number): void {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    h = Math.hypot(d[0], d[2]) || 1e-9,
    e: V3 = [-d[2] / h, 0, d[0] / h];
  // two planks that meet in a flat V
  const o: V3 = [a[0], a[1] + 0.045, a[2]],
    x = 0.17,
    y = 0.05;
  w.paint(m, 0, 0.85 + 0.3 * rnd()).rand(rnd());
  w.beam(o, d, [0, 0.022, 0], [e[0] * x, -y, e[2] * x]);
  w.paint(m, 0, 0.85 + 0.3 * rnd()).rand(rnd());
  w.beam([o[0] - e[0] * x, o[1] - y, o[2] - e[2] * x], d, [0, 0.022, 0], [e[0] * x, y, e[2] * x]);
}

/** the trough where two slopes meet: a lapped channel that covers the cut ends of both tile fields */
function valley(w: SurfaceWriter, a: V3, b: V3, m: Mat, rnd: () => number): void {
  if (a[1] > b[1]) [a, b] = [b, a];
  const dx = b[0] - a[0],
    dz = b[2] - a[2],
    h = Math.hypot(dx, dz);
  if (h < 0.15) return;
  const ex = (-dz / h) * 0.14,
    ez = (dx / h) * 0.14,
    n = Math.max(1, Math.round(Math.hypot(h, b[1] - a[1]) / 0.34));
  for (let k = 0; k < n; k++) {
    const at = (t: number, side: number, y: number): V3 => [
      a[0] + dx * t + ex * side,
      a[1] + (b[1] - a[1]) * t + y,
      a[2] + dz * t + ez * side,
    ];
    const t0 = k / n - (k ? 0 : 0.3 / n),
      t1 = (k + 1) / n + 0.12 / n,
      lift = 0.018;
    w.paint(m, 0, 0.55 + 0.2 * rnd()).rand(rnd());
    for (const side of [-1, 1]) {
      const q: V3[] = [at(t0, 0, 0.085 + lift), at(t1, 0, 0.085), at(t1, side, 0.13), at(t0, side, 0.13 + lift)];
      // counter-clockwise seen from above, whichever side of the valley line it is on
      if ((q[1][2] - q[0][2]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][2] - q[0][2]) < 0) q.reverse();
      w.poly(
        q,
        [
          [0, 0],
          [0.34, 0],
          [0.34, 0.14],
          [0, 0.14],
        ],
        0.8,
      );
    }
  }
}

// ------------------------------------------------------------------ flat roofs
function flat(e: BuildEnv, out: Sink, roof: Roof, i: number, walls: WallEdge[][]): void {
  const { c } = e,
    { spec } = c,
    w = out.s,
    R = spec.roof,
    plate = c.base[i] + c.height[i],
    t = c.storeys[i],
    from = w.vertexCount,
    up = c.storeys[i + 1];
  const E = R.earth,
    thick = E?.thickness ?? 0.16,
    pp = R.parapet,
    topY = plate + (pp ? 0.12 : thick);
  const bare = (x: number, z: number) => {
    const id = t.grid.get(x, z);
    return id !== 0 && t.rooms.get(id)!.k !== 'teras' && !up?.grid.get(x, z);
  };
  // ---------------- surface
  w.stage(5)
    .paint(E ? E.mat : R.tile)
    .rand(0.3);
  for (const q of roof.pieces)
    w.poly(
      q.poly.map(([x, z]): V3 => [x, topY + 0.02 * Math.sin(x * 1.7 + z * 0.6) + 0.015 * Math.sin(z * 2.3), z]),
      q.poly.map(([x, z]) => [x, -z] as const),
      1,
    );
  if (pp) {
    // walls run on as a parapet with a course of flat stones
    const mask = { ...t.grid, get: (x: number, z: number) => (bare(x, z) ? 1 : 0) };
    for (const loop of traceLoops(
      mask,
      () => true,
      () => '',
    )) {
      const edges = offsetLoop(
        loop,
        loop.map(() => OUTER_FACE),
      );
      edges.forEach((g, k) => {
        const u = loop[g.src],
          [cx, cz] = [
            Math.floor((u.a[0] + u.b[0]) / 2 - OUT[u.side][0] * 0.5 - (u.side % 2 ? 0 : 0.01)),
            Math.floor((u.a[1] + u.b[1]) / 2 - OUT[u.side][1] * 0.5 - (u.side % 2 ? 0.01 : 0)),
          ];
        const ox = cx + OUT[u.side][0],
          oz = cz + OUT[u.side][1];
        if (up?.grid.get(ox, oz)) return; // leans against a higher storey
        const f = new Face(g.p0, g.p1, plate - 0.02, plate + pp.h),
          n = edges[(k + 1) % edges.length],
          nx = n.p1[0] - n.p0[0],
          nz = n.p1[1] - n.p0[1],
          turn = -nz * f.rx + nx * f.rz > 1e-6 ? 1 : -nz * f.rx + nx * f.rz < -1e-6 ? -1 : 0;
        w.paint(pp.mat).rand(0.17 + i * 0.29);
        w.quad(f.at(0, f.y0), f.at(f.w, f.y0), f.at(f.w, f.y1), f.at(0, f.y1), 0, f.y0, [0.9, 0.9, 1, 1]);
        w.quad(
          f.at(f.w, topY - 0.05, -pp.thick),
          f.at(0, topY - 0.05, -pp.thick),
          f.at(0, f.y1, -pp.thick),
          f.at(f.w, f.y1, -pp.thick),
          0,
          f.y0,
          [0.7, 0.7, 0.95, 0.95],
        );
        const over = 0.04,
          L0 = turn > 0 ? f.w + over : f.w,
          m = Math.max(1, Math.round(L0 / 0.62)),
          d = L0 / m,
          r2 = e.rng(k, i, 67);
        for (let q = 0; q < m; q++) {
          w.paint(plain(pp.mat), 0, 0.92 + 0.2 * r2()).rand(r2());
          f.bar(w, q * d + 0.003, (q + 1) * d - 0.003, f.y1, f.y1 + 0.07 + 0.01 * r2(), -pp.thick - over, over, '');
        }
        // spouts throw the rain clear of the wall
        if (R.spouts && f.w > 1.6) {
          const c1 = Math.max(1, Math.round(f.w / R.spouts.spacing));
          for (let q = 0; q < c1; q++) {
            const p = f.at(((q + 0.5) * f.w) / c1, topY - 0.02, 0);
            out.kit.push(place(R.spouts.part, p[0], p[1], p[2], rotOf(f.nx, f.nz), '#ffffff', 5));
          }
        }
      });
    }
  } else {
    // ---------------- edge of an earth roof: poles, brush or slabs under a rim of earth
    for (const o of roof.outline) {
      if (o.kind === 'wall') continue;
      const horiz = o.side === 0 || o.side === 2,
        P = (u: number): Pt => (horiz ? [u, o.line] : [o.line, u]),
        f = facing(P(o.from), P(o.to), o.side),
        r2 = e.rng(o.side, o.line * 20, o.from * 20, 71),
        edge = E?.edge ?? 'stone',
        rot = rotOf(f.nx, f.nz);
      w.stage(5)
        .paint(E ? E.mat : R.tile)
        .rand(0.3);
      // rounded rim
      const y1 = topY + 0.01,
        y0 = plate + (edge === 'none' ? 0 : 0.1),
        rim = 0.1;
      w.quad(
        f.at(0, y0, 0),
        f.at(f.w, y0, 0),
        f.at(f.w, y1 - rim, 0),
        f.at(0, y1 - rim, 0),
        0,
        y0,
        [0.7, 0.7, 0.9, 0.9],
      );
      w.quad(
        f.at(0, y1 - rim, 0),
        f.at(f.w, y1 - rim, 0),
        f.at(f.w, y1 + 0.012, -rim),
        f.at(0, y1 + 0.012, -rim),
        0,
        0,
        0.98,
      );
      w.stage(4);
      if (edge === 'brush') {
        const n = Math.max(1, Math.round(f.w)),
          d = f.w / n;
        for (let k = 0; k < n; k++) {
          const p = f.at((k + 0.5) * d, plate - 0.02, -0.2);
          out.kit.push(place('roof_brush_fringe', p[0], p[1], p[2], rot, '#ffffff', 5, [d * 1.02, 1, 1]));
        }
      }
      if (edge === 'stone') {
        let u = 0;
        while (u < f.w - 0.02) {
          const L = 0.4 + 0.35 * r2(),
            b = f.w - u - L < 0.25 ? f.w : u + L;
          w.paint(R.fascia, 0, 0.85 + 0.3 * r2()).rand(r2());
          f.bar(
            w,
            u + 0.004,
            b - 0.004,
            plate + 0.03 + 0.012 * r2(),
            plate + 0.1 + 0.015 * r2(),
            -0.35,
            0.06 + 0.05 * r2(),
          );
          u = b;
        }
      } else {
        timber(w, f, mat('wood', spec.wood.frame), r2, 0, f.w, plate + 0.0, plate + 0.1, -0.12, 0.0, '', 3);
      }
      if (edge === 'logs' || edge === 'brush') {
        const n = Math.max(1, Math.round(f.w / 0.62)),
          d = f.w / n;
        for (let k = 0; k < n; k++) {
          const p = f.at((k + 0.5) * d + 0.08 * (r2() - 0.5), plate - 0.2, -(roof.eave - OUTER_FACE));
          out.kit.push(
            place(
              'roof_log_end',
              p[0],
              p[1],
              p[2],
              rot,
              '#ffffff',
              4,
              [0.9 + 0.2 * r2(), 1, Math.max(0.5, (roof.eave + 0.05 + 0.1 * r2()) / 0.45)],
              true,
            ),
          );
        }
      }
      if (R.spouts && f.w > 2) {
        const n = Math.max(1, Math.round(f.w / (R.spouts.spacing * 1.3)));
        for (let k = 0; k < n; k++) {
          const p = f.at(((k + 0.5) * f.w) / n, plate + 0.1, -0.12);
          out.kit.push(place(R.spouts.part, p[0], p[1], p[2], rot, '#ffffff', 5));
        }
      }
    }
    // underside of the overhang
    w.stage(4).paint(R.soffitMat).rand(0.15);
    for (const q of roof.pieces) {
      const m = q.poly.reduce((s, p) => [s[0] + p[0] / q.poly.length, s[1] + p[1] / q.poly.length] as Pt, [0, 0] as Pt);
      if (solidGrid(t).get(Math.floor(m[0] / UNIT), Math.floor(m[1] / UNIT))) continue;
      const pts = q.poly.map(([x, z]): V3 => [x, plate + 0.0, z]).reverse();
      w.poly(
        pts,
        pts.map(p => [p[0], p[2]] as const),
        0.6,
      );
    }
  }
  w.displace(makeWobble(c.house.seed + 77, pp ? 0.008 : 0.025), from);
  chimneys(e, out, roof, i, walls, topY);
  picks(out, roof, topY, i);
}

// ------------------------------------------------------------------ chimneys, domes, lanterns
function chimneys(e: BuildEnv, out: Sink, roof: Roof, i: number, walls: WallEdge[][], flatY?: number): void {
  const { c } = e,
    { spec } = c,
    C = spec.roof.chimney,
    t = c.storeys[i],
    plate = c.base[i] + c.height[i],
    w = out.s;
  const top = c.storeys.length - 1,
    total = C.count;
  if (!total || (i !== top && i !== top - 1)) return;
  const part = KIT[C.part] ? C.part : 'roof_chimney_plaster',
    s = sizeOf(part),
    W = Math.max(s[0], s[2]) * 0.92;
  interface Spot {
    x: number;
    z: number;
    score: number;
  }
  const spots: Spot[] = [];
  let ridge = 0;
  for (const l of roof.lines) ridge = Math.max(ridge, l.a[1], l.b[1]);
  for (const r of t.rooms.values()) {
    if (isOpen(r) || ['ahir', 'samanlik', 'merdiven', 'hela', 'kiler', 'taslik'].includes(r.k)) continue;
    for (const side of [0, 1, 2, 3]) {
      const [nx, nz] = OUT[side],
        x = (r.x + r.w / 2 + (nx * r.w) / 2) * UNIT - nx * 0.32,
        z = (r.z + r.d / 2 + (nz * r.d) / 2) * UNIT - nz * 0.32;
      const y = flatY ?? roof.y(x, z);
      if (Number.isNaN(y) || (c.storeys[i + 1]?.grid.get(Math.floor(x / UNIT), Math.floor(z / UNIT)) ?? 0)) continue;
      if (
        [...t.rooms.values()].some(
          q =>
            q.top &&
            Math.hypot((q.x + q.w / 2) * UNIT - x, (q.z + q.d / 2) * UNIT - z) <
              Math.min(q.w, q.d) * UNIT * 0.55 + 0.45,
        )
      )
        continue;
      // a hearth stands between the windows, not in front of one, and rather not in the street front
      let near = Infinity;
      for (const l of walls)
        for (const q of l)
          if (q.room === r.id && q.side === side)
            for (const h of q.holes)
              near = Math.min(near, Math.hypot(q.face.at(h.hole.u, 0)[0] - x, q.face.at(h.hole.u, 0)[2] - z));
      // it leaves a pitched roof high up: a flue low on the slope would have to be very tall
      const low = flatY === undefined ? (ridge - y) * 1.6 : 0;
      spots.push({
        x,
        z,
        score:
          (near < 0.95 ? 2 : 0) +
          (side === 2 ? 1 : 0) +
          low +
          e.chance(r.id, side, 83) * 0.7 +
          (r.k === 'mutfak' || r.k === 'basoda' || r.k === 'tandir' ? -0.6 : 0),
      });
    }
  }
  spots.sort((a, b) => a.score - b.score);
  const used: Spot[] = [],
    want = i === top ? total : Math.max(0, total - t.rooms.size),
    min = 2.2;
  for (const p of spots) {
    if (used.length >= want) break;
    if (used.every(q => Math.hypot(q.x - p.x, q.z - p.z) > min)) used.push(p);
  }
  for (const p of used) {
    const surf = flatY ?? plate + roof.y(p.x, p.z),
      rise = flatY === undefined ? Math.max(0.2, Math.min(0.75, plate + ridge + C.above * 0.4 - s[1] - surf)) : 0.12,
      y = surf + rise;
    const stone = part === 'roof_chimney_stone' || part === 'roof_chimney_mugla',
      mud = part === 'roof_chimney_mud';
    const m: Mat = stone
      ? {
          ...(c.spec.storeys[0].plinth ?? c.spec.storeys[0].wall),
          tint: part === 'roof_chimney_mugla' ? '#e4ddd0' : c.spec.storeys[0].wall.tint,
          layer: part === 'roof_chimney_mugla' ? 8 : c.spec.storeys[0].wall.layer,
        }
      : mud
        ? mat('mud', spec.roof.earth?.mat.tint ?? '#a98c66')
        : mat('lime', C.tint === '#ffffff' ? '#e6dfd0' : C.tint);
    const from = w.vertexCount;
    w.stage(4)
      .paint({ ...m, flags: 0 })
      .rand(0.44);
    w.box(p.x - W / 2, surf - 0.5, p.z - W / 2, W, y - surf + 0.5, W, 'y', (_x, yy) => (yy ? 1 : 0.7));
    // mortar fillet where the shaft meets the tiles
    if (flatY === undefined) {
      w.paint(LIME, 0, 0.92).rand(0.1);
      w.box(p.x - W / 2 - 0.05, surf - 0.35, p.z - W / 2 - 0.05, W + 0.1, 0.35 + 0.1, W + 0.1, 'y');
    }
    w.displace(makeWobble(c.house.seed + 77, 0.03), from);
    out.kit.push(place(part, p.x, y, p.z, 0, part === 'roof_chimney_mugla' || stone || mud ? '#ffffff' : C.tint, 5));
    out.picks.push(
      pickBox(
        'chimney',
        i,
        p.x - W / 2 - 0.05,
        surf - 0.1,
        p.z - W / 2 - 0.05,
        p.x + W / 2 + 0.05,
        y + s[1],
        p.z + W / 2 + 0.05,
      ),
    );
  }
}
/** what sits on the roof over one room: dome, lantern, or the mound of a swallow ceiling, each on a base that meets the slope all round */
function tops(e: BuildEnv, out: Sink, i: number): void {
  const { c } = e,
    t = c.storeys[i],
    w = out.s,
    plate = c.base[i] + c.height[i],
    roof = c.roofs[i];
  if (!roof) return;
  const flatY = c.spec.roof.earth ? c.spec.roof.earth.thickness : 0.12;
  for (const r of t.rooms.values()) {
    if (!r.top) continue;
    const x = (r.x + r.w / 2) * UNIT,
      z = (r.z + r.d / 2) * UNIT,
      W = Math.min(r.w, r.d) * UNIT,
      m = c.spec.storeys[i].wall;
    if (Number.isNaN(roof.y(x, z))) continue; // a storey stands on this room
    const R = r.top === 'kubbe' ? W * 0.4 : r.top === 'isiklik' ? Math.min(0.9, W * 0.3) : Math.min(1.7, W * 0.39);
    // lowest and highest point of the roof under the base
    let lo = Infinity,
      hi = -Infinity;
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) {
        const v = roof.y(x + (a * R) / 2, z + (b * R) / 2);
        if (Number.isNaN(v)) continue;
        const q = plate + (roof.pitch > 0 ? v : flatY);
        lo = Math.min(lo, q);
        hi = Math.max(hi, q);
      }
    const slope = roof.pitch > 0;
    if (r.top === 'kirlangic') {
      const s = sizeOf('roof_kirlangic_mound'),
        k = Math.min(1.4, (W * 0.78) / s[0]);
      if (slope) {
        // a boarded curb carries the mound over the tiles
        w.stage(5).paint(mat('wood', c.spec.wood.frame)).rand(0.5);
        w.box(x - R, lo - 0.1, z - R, 2 * R, hi - lo + 0.15, 2 * R, 'y');
        w.paint(mat('wood', c.spec.wood.joinery), 0, 1.15).rand(0.3);
        w.box(x - R - 0.07, hi + 0.02, z - R - 0.07, 2 * R + 0.14, 0.08, 2 * R + 0.14);
      }
      out.kit.push(place('roof_kirlangic_mound', x, slope ? hi + 0.05 : hi - 0.03, z, 0, '#ffffff', 5, [k, k, k]));
    }
    if (r.top === 'kubbe') {
      const N = e.hi ? 20 : 12,
        M = e.hi ? 7 : 4,
        sides = 8,
        turn = Math.PI / 8;
      const stone = plain(m),
        neck = hi + (slope ? 0.28 : 0.26);
      // an eight-sided drum rises out of the roof, with a projecting course under the dome
      const ring = (rad: number, y0: number, y1: number, mt: Mat, shade: number) => {
        w.paint({ ...mt, flags: 0 }, 0, shade).rand(0.5);
        const P = (k: number, y: number): V3 => {
          const q = turn + (k / sides) * Math.PI * 2;
          return [x + rad * Math.sin(q), y, z + rad * Math.cos(q)];
        };
        for (let k = 0; k < sides; k++)
          w.quad(P(k, y0), P(k + 1, y0), P(k + 1, y1), P(k, y1), k * rad * 0.77, y0, [0.75, 0.75, 1, 1]);
        const lid = Array.from({ length: sides }, (_, k) => P(k, y1));
        w.poly(
          lid,
          lid.map(p => [p[0], -p[2]] as const),
          0.95,
        );
      };
      w.stage(5);
      ring((R + 0.12) * 1.08, lo - 0.12, neck - 0.08, m, 1);
      ring((R + 0.2) * 1.08, neck - 0.08, neck, stone, 1.08);
      w.paint({ ...stone, flags: 0 }, 0, 0.95).rand(0.5);
      const b = w.vertexCount;
      for (let j = 0; j <= M; j++)
        for (let k = 0; k <= N; k++) {
          const a = (k / N) * Math.PI * 2,
            q = ((j / M) * Math.PI) / 2,
            C = Math.cos(q),
            S = Math.sin(q);
          w.vertex(
            x + R * C * Math.sin(a),
            neck + R * 0.82 * S,
            z + R * C * Math.cos(a),
            C * Math.sin(a),
            S,
            C * Math.cos(a),
            a * R,
            q * R,
            0.75 + 0.25 * S,
          );
        }
      for (let j = 0; j < M; j++)
        for (let k = 0; k < N; k++) {
          const q = b + j * (N + 1) + k;
          w.tri(q, q + 1, q + N + 2);
          w.tri(q, q + N + 2, q + N + 1);
        }
      // finial
      w.paint(mat('metal', '#6d6a63')).rand(0.2);
      w.box(x - 0.04, neck + R * 0.82 - 0.04, z - 0.04, 0.08, 0.3, 0.08, 'y');
    }
    if (r.top === 'isiklik') {
      const wood = mat('wood', c.spec.wood.joinery),
        y = hi - 0.02;
      w.stage(5).paint(wood).rand(0.2);
      w.box(x - R, lo - 0.1, z - R, 2 * R, y + 0.2 - (lo - 0.1), 2 * R, 'y');
      for (const [nx, nz] of OUT) {
        const cx = x + nx * (R - 0.04),
          cz = z + nz * (R - 0.04),
          hx = Math.abs(nz) * (R - 0.04),
          hz = Math.abs(nx) * (R - 0.04);
        const f = facing([cx - hx, cz - hz], [cx + hx, cz + hz], nx > 0 ? 1 : nx < 0 ? 3 : nz > 0 ? 2 : 0),
          Y0 = y + 0.2,
          Y1 = y + 0.62;
        w.paint(mat('flat', '#8d9aa3', FLAG.glass));
        w.poly(
          [f.at(0, Y0), f.at(f.w, Y0), f.at(f.w, Y1), f.at(0, Y1)],
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
        );
        w.paint(wood);
        for (let k = 0; k <= 3; k++) {
          const u = (k / 3) * f.w;
          f.bar(w, Math.max(0, u - 0.03), Math.min(f.w, u + 0.03), Y0, Y1, -0.01, 0.03);
        }
      }
      w.paint(wood);
      w.box(x - R - 0.12, y + 0.62, z - R - 0.12, 2 * R + 0.24, 0.07, 2 * R + 0.24);
      if (slope) {
        // and a small hipped roof of the same tiles as the house
        const h = R + 0.14,
          top = y + 0.69,
          rise = R * 0.55,
          run = Math.hypot(h, rise),
          ring: [number, number][] = [
            [-h, h],
            [h, h],
            [h, -h],
            [-h, -h],
          ];
        w.paint(c.spec.roof.tile).rand(0.3);
        for (let k = 0; k < 4; k++) {
          const p0 = ring[k],
            p1 = ring[(k + 1) % 4];
          w.poly(
            [
              [x + p0[0], top, z + p0[1]],
              [x + p1[0], top, z + p1[1]],
              [x, top + rise, z],
            ],
            [
              [0, 0],
              [2 * h, 0],
              [h, run],
            ],
          );
        }
        w.paint(wood);
        w.box(x - 0.04, top + rise - 0.05, z - 0.04, 0.08, 0.2, 0.08, 'y');
      }
    }
  }
}
function picks(out: Sink, roof: Roof, plate: number, i: number): void {
  const tris: number[] = [],
    min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const q of roof.pieces) {
    const pl = roof.faces[q.face].plane,
      P = q.poly.map(([x, z]) => [x, plate + roof.pitch * (pl.a * x + pl.b * z + pl.c - roof.eave) + 0.13, z]);
    for (let k = 1; k + 1 < P.length; k++)
      for (const p of [P[0], P[k], P[k + 1]]) {
        tris.push(...p);
        for (let a = 0; a < 3; a++) {
          min[a] = Math.min(min[a], p[a]);
          max[a] = Math.max(max[a], p[a]);
        }
      }
  }
  out.picks.push({
    kind: 'roof',
    storey: i,
    tris: new Float32Array(tris),
    box: { min: min as [number, number, number], max: max as [number, number, number] },
  });
}
