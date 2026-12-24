// Small convex polygon helpers shared by the roof and the meshers.
import type { Pt } from './topology.ts';
export const EPS = 1e-7;

/** Keep the part where a*x + b*z + c >= 0 (Sutherland-Hodgman). Intersections are computed from the
 *  lexicographically smaller endpoint so that both neighbours of an edge get bit-identical vertices. */
export function clipHalf(poly: Pt[], a: number, b: number, c: number): Pt[] {
  const out: Pt[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i],
      q = poly[(i + 1) % n];
    const fp = a * p[0] + b * p[1] + c,
      fq = a * q[0] + b * q[1] + c;
    if (fp >= -EPS) out.push(p);
    if ((fp > EPS && fq < -EPS) || (fp < -EPS && fq > EPS)) {
      const swap = p[0] > q[0] || (p[0] === q[0] && p[1] > q[1]);
      const s = swap ? q : p,
        t = swap ? p : q,
        fs = swap ? fq : fp,
        ft = swap ? fp : fq;
      const k = fs / (fs - ft);
      out.push([s[0] + (t[0] - s[0]) * k, s[1] + (t[1] - s[1]) * k]);
    }
  }
  return out;
}
export function area(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
export const vkey = (p: Pt) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;

/** Insert into every polygon edge the vertices (from `verts`, sorted by x) that lie strictly inside it: removes T-junctions. */
export function splitAtVertices(poly: Pt[], verts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i],
      q = poly[(i + 1) % poly.length];
    out.push(p);
    const dx = q[0] - p[0],
      dz = q[1] - p[1],
      len2 = dx * dx + dz * dz;
    const minx = Math.min(p[0], q[0]) - 1e-5,
      maxx = Math.max(p[0], q[0]) + 1e-5;
    const mid: [number, Pt][] = [];
    let k = 0,
      hi = verts.length;
    while (k < hi) {
      const m = (k + hi) >> 1;
      if (verts[m][0] < minx) k = m + 1;
      else hi = m;
    }
    for (; k < verts.length && verts[k][0] <= maxx; k++) {
      const v = verts[k];
      const t = ((v[0] - p[0]) * dx + (v[1] - p[1]) * dz) / len2;
      if (t <= 1e-6 || t >= 1 - 1e-6) continue;
      if (Math.abs((v[0] - p[0]) * dz - (v[1] - p[1]) * dx) / Math.sqrt(len2) < 2e-5) mid.push([t, v]);
    }
    mid.sort((m, n) => m[0] - n[0]);
    for (const m of mid) out.push(m[1]);
  }
  return out;
}
