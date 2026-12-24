import assert from 'node:assert/strict';
import { vkey } from '../../app/core/geo/poly.ts';
import type { Box, Roof } from '../../app/core/geo/roof.ts';
import { inConvex } from '../../app/core/geo/roof.ts';

export const B = (x0: number, z0: number, x1: number, z1: number): Box => ({ x0, z0, x1, z1 });
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** even-odd test against the drip outline */
export function inOutline(r: Roof, x: number, z: number): boolean {
  let n = 0;
  for (const e of r.outline) if ((e.side === 1 || e.side === 3) && e.line > x && z > e.from && z < e.to) n++;
  return n % 2 === 1;
}
function bounds(r: Roof) {
  const xs = r.outline.flatMap(e => (e.side === 1 || e.side === 3 ? [e.line] : [e.from, e.to]));
  const zs = r.outline.flatMap(e => (e.side === 1 || e.side === 3 ? [e.from, e.to] : [e.line]));
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
}

/** Independent oracle for all-eave roofs: L-infinity distance to the outside of the drip outline. */
export function oracle(r: Roof): (x: number, z: number) => number {
  const xs = [...new Set(r.outline.flatMap(e => (e.side === 1 || e.side === 3 ? [e.line] : [e.from, e.to])))].sort(
    (a, b) => a - b,
  );
  const zs = [...new Set(r.outline.flatMap(e => (e.side === 1 || e.side === 3 ? [e.from, e.to] : [e.line])))].sort(
    (a, b) => a - b,
  );
  const X = [-1e3, ...xs, 1e3],
    Z = [-1e3, ...zs, 1e3],
    out: Box[] = [];
  for (let i = 0; i + 1 < X.length; i++)
    for (let j = 0; j + 1 < Z.length; j++)
      if (!inOutline(r, (X[i] + X[i + 1]) / 2, (Z[j] + Z[j + 1]) / 2)) out.push(B(X[i], Z[j], X[i + 1], Z[j + 1]));
  return (x, z) => Math.min(...out.map(b => Math.max(b.x0 - x, x - b.x1, b.z0 - z, z - b.z1)));
}

/** Exactly one face over every point of the offset region, watertight mesh, continuous, never below the eave. */
export function checkRoof(r: Roof, opts: { allEave?: boolean; samples?: number; uncovered?: boolean } = {}) {
  if (!opts.uncovered) assert.ok(r.uncovered < 1e-6, `uncovered area ${r.uncovered}`);
  const [x0, x1, z0, z1] = bounds(r),
    rnd = rng(12345),
    want = opts.allEave ? oracle(r) : null;
  for (let k = 0; k < (opts.samples ?? 1500); k++) {
    const x = x0 - 0.2 + rnd() * (x1 - x0 + 0.4),
      z = z0 - 0.2 + rnd() * (z1 - z0 + 0.4);
    const hits = r.pieces.filter(p => inConvex(p.poly, x, z));
    assert.equal(hits.length, inOutline(r, x, z) ? 1 : 0, `cover at ${x},${z}: ${hits.length}`);
    if (!hits.length) continue;
    const d = r.dist(x, z);
    assert.ok(d >= -1e-9, 'below the eave');
    if (want) assert.ok(Math.abs(d - want(x, z)) < 1e-7, `height at ${x},${z}: ${d} vs ${want(x, z)}`);
  }
  // mesh: every directed edge has its twin, or lies on the drip outline; twins agree in height
  const h = (f: number, p: [number, number]) => {
    const q = r.faces[f].plane;
    return q.a * p[0] + q.b * p[1] + q.c;
  };
  const edges = new Map<string, number>();
  for (const w of r.pieces)
    w.poly.forEach((p, i) => {
      const k = vkey(p) + '|' + vkey(w.poly[(i + 1) % w.poly.length]);
      assert.ok(!edges.has(k), 'edge used twice in one direction (overlap) ' + k);
      edges.set(k, w.face);
    });
  for (const w of r.pieces)
    w.poly.forEach((p, i) => {
      const q = w.poly[(i + 1) % w.poly.length],
        twin = edges.get(vkey(q) + '|' + vkey(p));
      if (twin !== undefined) {
        assert.ok(
          Math.abs(h(twin, p) - h(w.face, p)) < 1e-6 && Math.abs(h(twin, q) - h(w.face, q)) < 1e-6,
          `height step at ${p} ${q}`,
        );
        return;
      }
      const mx = (p[0] + q[0]) / 2,
        mz = (p[1] + q[1]) / 2;
      const on = r.outline.some(e => {
        const vert = e.side === 1 || e.side === 3,
          c = vert ? mx : mz,
          a = vert ? mz : mx;
        return Math.abs(c - e.line) < 1e-5 && a > e.from - 1e-5 && a < e.to + 1e-5;
      });
      assert.ok(on, `crack: open edge ${p} -> ${q}`);
    });
}
export function types(r: Roof): Record<string, number> {
  const count: Record<string, number> = {};
  for (const l of r.lines) count[l.type] = (count[l.type] ?? 0) + 1;
  return count;
}
