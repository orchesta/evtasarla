// Rounder shapes without larger files. The parts are sent as few triangles with good normals; on strong devices every edge
// that bends is split where the curve through both normals runs. Flat faces and straight edges stay as they are. An edge
// is judged once for all its triangles, so nothing tears.
import type { PartGeometry } from './kitfile.ts';

/** metres a split has to move the middle of an edge to be worth it */
const WORTH = 0.0005;
/** more than this share of the edge is no curve: the normals were bent on purpose (blades, fur) */
const WILD = 0.22;
/** vertices are the same point below this distance (m) */
const STEP = 0.0002;
const FULL = 60_000;

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

interface Edge {
  /** normals at both ends as the first triangle has them, lower point first */
  a: V3;
  b: V3;
  /** the same of the second triangle, when they differ: a rim or a crease */
  a2?: V3;
  b2?: V3;
  count: number;
}
type Mesh = Omit<PartGeometry, 'index'> & { index: ArrayLike<number> };

/** the way on from an end of the edge: in the plane of the normal, or along the crease between two surfaces */
function tangent(d: V3, n: V3, n2: V3 | undefined): V3 | null {
  if (!n2) {
    const k = dot(d, n);
    return [d[0] - n[0] * k, d[1] - n[1] * k, d[2] - n[2] * k];
  }
  const c = cross(n, n2),
    l = dot(c, c);
  if (l < 0.06) return null;
  const k = dot(d, c) / l;
  return [c[0] * k, c[1] * k, c[2] * k];
}

function round(p: Mesh): Mesh | null {
  const n = p.position.length / 3,
    points = new Map<number, number>(),
    at = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [0, 1, 2].map(c => Math.round(p.position[i * 3 + c] / STEP) + 65536),
      key = (x * 131072 + y) * 131072 + z;
    let id = points.get(key);
    if (id === undefined) points.set(key, (id = points.size));
    at[i] = id;
  }
  const pos = (i: number): V3 => [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]],
    nor = (i: number): V3 => {
      const v: V3 = [p.normal[i * 4], p.normal[i * 4 + 1], p.normal[i * 4 + 2]],
        l = Math.hypot(...v) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    };
  const edges = new Map<number, Edge>(),
    name = (i: number, j: number) => (at[i] < at[j] ? at[i] * 1e6 + at[j] : at[j] * 1e6 + at[i]);
  const T = p.index.length;
  for (let t = 0; t < T; t += 3)
    for (let k = 0; k < 3; k++) {
      let i = p.index[t + k],
        j = p.index[t + ((k + 1) % 3)];
      if (at[i] === at[j]) continue;
      if (at[i] > at[j]) [i, j] = [j, i];
      const e = edges.get(name(i, j)),
        a = nor(i),
        b = nor(j);
      if (!e) edges.set(name(i, j), { a, b, count: 1 });
      else {
        e.count++;
        if (dot(e.a, a) < 0.995 || dot(e.b, b) < 0.995) {
          e.a2 = a;
          e.b2 = b;
        }
      }
    }
  /** where the middle of an edge belongs; null = where it is */
  const middles = new Map<number, V3 | null>();
  const middle = (i: number, j: number): V3 | null => {
    const id = name(i, j);
    let m = middles.get(id);
    if (m !== undefined) return m;
    m = null;
    const e = edges.get(id);
    if (e && e.count <= 2) {
      const [lo, hi] = at[i] < at[j] ? [i, j] : [j, i],
        A = pos(lo),
        B = pos(hi),
        d: V3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]],
        s = tangent(d, e.a, e.a2),
        f = tangent(d, e.b, e.b2);
      if (s && f && dot(e.a, e.b) > 0.2) {
        const off: V3 = [(s[0] - f[0]) / 8, (s[1] - f[1]) / 8, (s[2] - f[2]) / 8],
          by = Math.hypot(...off);
        if (by > WORTH && by < WILD * Math.hypot(...d))
          m = [(A[0] + B[0]) / 2 + off[0], (A[1] + B[1]) / 2 + off[1], (A[2] + B[2]) / 2 + off[2]];
      }
    }
    middles.set(id, m);
    return m;
  };

  const position = Array.from(p.position),
    normal = Array.from(p.normal),
    aUv = Array.from(p.aUv),
    color = Array.from(p.color),
    aData = Array.from(p.aData),
    index: number[] = [],
    made = new Map<number, number>();
  const split = (i: number, j: number): number => {
    const m = middle(i, j);
    if (!m) return -1;
    const id = i < j ? i * 1e6 + j : j * 1e6 + i,
      old = made.get(id);
    if (old !== undefined) return old;
    const v = position.length / 3,
      a = nor(i),
      b = nor(j),
      h: V3 = [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
      l = Math.hypot(...h) || 1;
    position.push(...m);
    normal.push(...h.map(c => Math.round((c / l) * 127)), 0);
    for (let c = 0; c < 2; c++) aUv.push((aUv[i * 2 + c] + aUv[j * 2 + c]) / 2);
    for (let c = 0; c < 4; c++) color.push((color[i * 4 + c] + color[j * 4 + c]) >> 1);
    // layer, flags and random belong to the piece; the sway runs on
    aData.push(aData[i * 4], aData[i * 4 + 1], (aData[i * 4 + 2] + aData[j * 4 + 2]) >> 1, aData[i * 4 + 3]);
    made.set(id, v);
    return v;
  };
  for (let t = 0; t < T; t += 3) {
    const v = [p.index[t], p.index[t + 1], p.index[t + 2]],
      m = v.map((i, k) => split(i, v[(k + 1) % 3])),
      cut = m.filter(q => q >= 0).length;
    if (!cut) index.push(...v);
    else if (cut === 3) index.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
    else {
      // turn the triangle so that its first edge is split and, with two splits, the last one is not
      const k = [0, 1, 2].find(q => m[q] >= 0 && (cut === 1 || m[(q + 1) % 3] >= 0))!,
        [a, b, c] = [v[k], v[(k + 1) % 3], v[(k + 2) % 3]],
        ab = m[k];
      if (cut === 1) index.push(a, ab, c, ab, b, c);
      else {
        const bc = m[(k + 1) % 3];
        index.push(ab, b, bc, a, ab, bc, a, bc, c);
      }
    }
  }
  if (index.length === T || position.length / 3 > FULL) return null;
  return {
    ...p,
    position: new Float32Array(position),
    normal: new Int8Array(normal),
    aUv: new Float32Array(aUv),
    color: new Uint8Array(color),
    aData: new Uint8Array(aData),
    index,
  };
}

/** @param times 0 = as it came, 1 = every curve once, 2 = twice */
export function refine(p: PartGeometry, times: number): PartGeometry {
  let now: Mesh = p;
  for (let k = 0; k < times; k++) {
    const next = round(now);
    if (!next) break;
    now = next;
  }
  return now === p ? p : { ...now, index: new Uint16Array(now.index) };
}
