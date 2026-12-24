// What is under the finger: a ray against the pick proxies the geometry engine made. No GPU read-back.
import { type PerspectiveCamera, Vector3 } from 'three';
import type { PickProxy } from '../core/contracts.ts';

export function rayAt(cam: PerspectiveCamera, nx: number, ny: number): { o: Vector3; d: Vector3 } {
  const o = new Vector3().setFromMatrixPosition(cam.matrixWorld);
  return { o, d: new Vector3(nx, ny, 0.5).unproject(cam).sub(o).normalize() };
}
function hitsBox(o: Vector3, d: Vector3, min: readonly number[], max: readonly number[], far: number): boolean {
  let t0 = 0,
    t1 = far;
  for (let k = 0; k < 3; k++) {
    const p = o.getComponent(k),
      v = d.getComponent(k);
    if (Math.abs(v) < 1e-9) {
      if (p < min[k] - 0.01 || p > max[k] + 0.01) return false;
      continue;
    }
    let a = (min[k] - 0.01 - p) / v,
      b = (max[k] + 0.01 - p) / v;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}
/** nearest proxy, or null; `at` receives the distance */
export function pick(proxies: readonly PickProxy[], o: Vector3, d: Vector3): { pick: PickProxy | null; t: number } {
  let best: PickProxy | null = null,
    far = Infinity;
  for (const p of proxies) {
    if (!hitsBox(o, d, p.box.min, p.box.max, far)) continue;
    const T = p.tris;
    for (let i = 0; i < T.length; i += 9) {
      const ax = T[i],
        ay = T[i + 1],
        az = T[i + 2],
        e1x = T[i + 3] - ax,
        e1y = T[i + 4] - ay,
        e1z = T[i + 5] - az,
        e2x = T[i + 6] - ax,
        e2y = T[i + 7] - ay,
        e2z = T[i + 8] - az;
      const px = d.y * e2z - d.z * e2y,
        py = d.z * e2x - d.x * e2z,
        pz = d.x * e2y - d.y * e2x,
        det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-10) continue;
      const tx = o.x - ax,
        ty = o.y - ay,
        tz = o.z - az,
        u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y,
        qy = tz * e1x - tx * e1z,
        qz = tx * e1y - ty * e1x,
        v = (d.x * qx + d.y * qy + d.z * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      // small things win over the wall they sit on
      const bias = p.kind === 'wall' || p.kind === 'ground' || p.kind === 'set' || p.kind === 'roof' ? 0 : 0.12;
      if (t > 0.05 && t - bias < far) {
        far = t - bias;
        best = p;
      }
    }
  }
  return { pick: best, t: far };
}
