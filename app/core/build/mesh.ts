// Writes triangles in the shared vertex format (contracts.ts SurfaceBuffers). Flat typed arrays that grow; no objects per vertex.
import type { Mat, SurfaceBuffers } from '../contracts.ts';
import { LAYER } from '../model.ts';

/** pictures of masonry: their courses must stay level, whatever the shape of the block */
const COURSED = new Set<number>([
  LAYER.rubble,
  LAYER.rubble_lime,
  LAYER.rubble_dark,
  LAYER.ashlar,
  LAYER.basalt,
  LAYER.adobe,
  LAYER.brick,
  LAYER.shingle,
]);

export type V3 = readonly [number, number, number];
export type V2 = readonly [number, number];

const LIN = new Map<string, [number, number, number]>();
const ch = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** '#rrggbb' -> linear rgb */
export function linear(hex: string): [number, number, number] {
  let c = LIN.get(hex);
  if (!c) {
    c = [1, 3, 5].map(i => ch((parseInt(hex.slice(i, i + 2), 16) || 0) / 255)) as [number, number, number];
    if (LIN.size > 500) LIN.clear();
    LIN.set(hex, c);
  }
  return c;
}
/** small deterministic generator (mulberry32) */
export function random(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SurfaceWriter {
  private cap: number;
  private icap: number;
  /** the raw arrays, for the few loops that write thousands of vertices themselves (after reserve()) */
  p: Float32Array;
  n: Int8Array;
  t: Float32Array;
  c: Uint8Array;
  d: Uint8Array;
  i: Uint32Array;
  vertexCount = 0;
  indexCount = 0;
  // current paint
  r = 255;
  g = 255;
  b = 255;
  layer = 0;
  flags = 0;
  stg = 0;
  rnd = 0;

  constructor(vertices = 8192) {
    this.cap = vertices;
    this.icap = vertices * 2;
    this.p = new Float32Array(vertices * 3);
    this.n = new Int8Array(vertices * 4);
    this.t = new Float32Array(vertices * 2);
    this.c = new Uint8Array(vertices * 4);
    this.d = new Uint8Array(vertices * 4);
    this.i = new Uint32Array(this.icap);
  }
  /** `shade` multiplies the colour (tone differences between boards or stones) */
  paint(m: Mat, extraFlags = 0, shade = 1): this {
    const [r, g, b] = linear(m.tint);
    this.r = 255 * Math.sqrt(Math.min(1, r * shade));
    this.g = 255 * Math.sqrt(Math.min(1, g * shade));
    this.b = 255 * Math.sqrt(Math.min(1, b * shade));
    this.layer = m.layer;
    this.flags = (m.flags ?? 0) | extraFlags;
    return this;
  }
  stage(s: number): this {
    this.stg = s;
    return this;
  }
  /** 0..1; faces that share it share the texture offset */
  rand(v: number): this {
    this.rnd = Math.min(255, Math.max(0, (v * 256) | 0));
    return this;
  }

  private grow(v: number, i: number): void {
    if (v > this.cap) {
      while (v > this.cap) this.cap *= 2;
      const f = <T extends Float32Array | Int8Array | Uint8Array>(a: T, k: number): T => {
        const b = new (a.constructor as new (n: number) => T)(this.cap * k);
        b.set(a as never);
        return b;
      };
      this.p = f(this.p, 3);
      this.n = f(this.n, 4);
      this.t = f(this.t, 2);
      this.c = f(this.c, 4);
      this.d = f(this.d, 4);
    }
    if (i > this.icap) {
      while (i > this.icap) this.icap *= 2;
      const b = new Uint32Array(this.icap);
      b.set(this.i);
      this.i = b;
    }
  }
  /** makes room for so many more vertices and indices */
  reserve(v: number, i: number): void {
    if (this.vertexCount + v > this.cap || this.indexCount + i > this.icap)
      this.grow(this.vertexCount + v, this.indexCount + i);
  }
  /** normal must have unit length; ao 0..1 */
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, ao = 1): number {
    const k = this.vertexCount++;
    if (k >= this.cap) this.grow(k + 1, 0);
    const a = k * 3,
      q = k * 4,
      s = Math.sqrt(Math.max(0, ao));
    this.p[a] = x;
    this.p[a + 1] = y;
    this.p[a + 2] = z;
    this.n[q] = Math.round(nx * 127);
    this.n[q + 1] = Math.round(ny * 127);
    this.n[q + 2] = Math.round(nz * 127);
    this.t[k * 2] = u;
    this.t[k * 2 + 1] = v;
    this.c[q] = this.r * s + 0.5;
    this.c[q + 1] = this.g * s + 0.5;
    this.c[q + 2] = this.b * s + 0.5;
    this.c[q + 3] = 0;
    this.d[q] = this.layer;
    this.d[q + 1] = this.flags;
    this.d[q + 2] = this.stg;
    this.d[q + 3] = this.rnd;
    return k;
  }
  tri(a: number, b: number, c: number): void {
    if (this.indexCount + 3 > this.icap) this.grow(0, this.indexCount + 3);
    this.i[this.indexCount++] = a;
    this.i[this.indexCount++] = b;
    this.i[this.indexCount++] = c;
  }
  /** flat convex polygon, counter-clockwise seen from the front. ao: one value or one per corner */
  poly(pts: readonly V3[], uv: readonly V2[], ao: number | readonly number[] = 1): void {
    const m = pts.length;
    let nx = 0,
      ny = 0,
      nz = 0;
    for (let k = 0; k < m; k++) {
      const p = pts[k],
        q = pts[(k + 1) % m];
      nx += (p[1] - q[1]) * (p[2] + q[2]);
      ny += (p[2] - q[2]) * (p[0] + q[0]);
      nz += (p[0] - q[0]) * (p[1] + q[1]);
    }
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < 1e-9) return;
    nx /= l;
    ny /= l;
    nz /= l;
    const b = this.vertexCount;
    for (let k = 0; k < m; k++)
      this.vertex(pts[k][0], pts[k][1], pts[k][2], nx, ny, nz, uv[k][0], uv[k][1], typeof ao === 'number' ? ao : ao[k]);
    for (let k = 1; k + 1 < m; k++) this.tri(b, b + k, b + k + 1);
  }
  /** quad with uv in metres: u along a->b, v along a->d, starting at (u0, v0) */
  quad(a: V3, b: V3, c: V3, d: V3, u0 = 0, v0 = 0, ao: number | readonly number[] = 1): void {
    const w = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      h = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    this.poly(
      [a, b, c, d],
      [
        [u0, v0],
        [u0 + w, v0],
        [u0 + w, v0 + h],
        [u0, v0 + h],
      ],
      ao,
    );
  }
  /**
   * Box from its lower corner, axes given as vectors (right handed: ax x ay = az direction). Grain runs along the longest edge.
   * skip: letters of faces to leave out, 'x' = start side of ax, 'X' = end side.
   */
  beam(o: V3, ax: V3, ay: V3, az: V3, skip = '', ao: (x: number, y: number, z: number) => number = () => 1): void {
    const L = [ax, ay, az].map(v => Math.hypot(v[0], v[1], v[2])),
      at = (i: number, j: number, k: number): V3 => [
        o[0] + ax[0] * i + ay[0] * j + az[0] * k,
        o[1] + ax[1] * i + ay[1] * j + az[1] * k,
        o[2] + ax[2] * i + ay[2] * j + az[2] * k,
      ];
    const coursed = COURSED.has(this.layer);
    const face = (key: string, c: [number, number, number][], lu: number, lv: number) => {
      if (skip.includes(key)) return;
      const p = c.map(q => at(...q)),
        flip = lv > lu && !coursed;
      // uv: long side is always U
      this.poly(
        p,
        flip
          ? [
              [0, 0],
              [0, lu],
              [lv, lu],
              [lv, 0],
            ]
          : [
              [0, 0],
              [lu, 0],
              [lu, lv],
              [0, lv],
            ],
        c.map(q => ao(...q)),
      );
    };
    face(
      'z',
      [
        [1, 0, 0],
        [0, 0, 0],
        [0, 1, 0],
        [1, 1, 0],
      ],
      L[0],
      L[1],
    );
    face(
      'Z',
      [
        [0, 0, 1],
        [1, 0, 1],
        [1, 1, 1],
        [0, 1, 1],
      ],
      L[0],
      L[1],
    );
    face(
      'x',
      [
        [0, 0, 0],
        [0, 0, 1],
        [0, 1, 1],
        [0, 1, 0],
      ],
      L[2],
      L[1],
    );
    face(
      'X',
      [
        [1, 0, 1],
        [1, 0, 0],
        [1, 1, 0],
        [1, 1, 1],
      ],
      L[2],
      L[1],
    );
    face(
      'y',
      [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
      ],
      L[0],
      L[2],
    );
    face(
      'Y',
      [
        [0, 1, 1],
        [1, 1, 1],
        [1, 1, 0],
        [0, 1, 0],
      ],
      L[0],
      L[2],
    );
  }
  /** axis aligned box, min corner + size */
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    skip = '',
    ao?: (x: number, y: number, z: number) => number,
  ): void {
    this.beam([x, y, z], [w, 0, 0], [0, h, 0], [0, 0, d], skip, ao);
  }
  /** moves every vertex from `from` on: hand-made irregularity */
  displace(f: (x: number, z: number) => readonly number[], from = 0): void {
    const p = this.p;
    for (let k = from * 3, e = this.vertexCount * 3; k < e; k += 3) {
      const w = f(p[k], p[k + 2]);
      p[k] += w[0];
      p[k + 1] += w[1];
      p[k + 2] += w[2];
    }
  }
  finish(): SurfaceBuffers {
    const v = this.vertexCount,
      i = this.indexCount;
    // a well filled buffer is handed over as it is, only a half empty one is worth a copy
    const cut = <T extends Float32Array | Int8Array | Uint8Array | Uint32Array>(a: T, n: number): T =>
      (n > a.length * 0.7 ? a.subarray(0, n) : a.slice(0, n)) as T;
    return {
      position: cut(this.p, v * 3),
      normal: cut(this.n, v * 4),
      aUv: cut(this.t, v * 2),
      color: cut(this.c, v * 4),
      aData: cut(this.d, v * 4),
      index: cut(this.i, i),
      vertexCount: v,
      indexCount: i,
    };
  }
  reset(): void {
    this.vertexCount = 0;
    this.indexCount = 0;
  }
}
export const EMPTY: SurfaceBuffers = new SurfaceWriter(4).finish();
