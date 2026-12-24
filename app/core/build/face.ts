// One vertical wall face in its own coordinates: u to the right (seen from the front), y up, n towards the viewer.

import type { Pt } from '../geo/topology.ts';
import type { Hole } from '../geo/walls.ts';
import type { SurfaceWriter, V3 } from './mesh.ts';

export type Span = [number, number];

export class Face {
  readonly p0: Pt;
  readonly p1: Pt;
  readonly w: number;
  readonly rx: number;
  readonly rz: number;
  readonly nx: number;
  readonly nz: number;
  y0: number;
  y1: number;
  holes: Hole[];
  /** what stands on raised ground is drawn as if it stood on the yard, and lifted */
  lift = 0;
  constructor(p0: Pt, p1: Pt, y0: number, y1: number, holes: Hole[] = []) {
    this.p0 = p0;
    this.p1 = p1;
    this.y0 = y0;
    this.y1 = y1;
    this.holes = holes;
    const dx = p1[0] - p0[0],
      dz = p1[1] - p0[1],
      l = Math.hypot(dx, dz) || 1e-9;
    this.w = l;
    this.rx = dx / l;
    this.rz = dz / l;
    this.nx = -dz / l;
    this.nz = dx / l;
  }
  at(u: number, y: number, n = 0): V3 {
    return [this.p0[0] + this.rx * u + this.nx * n, y + this.lift, this.p0[1] + this.rz * u + this.nz * n];
  }
  /** box standing on the face: u0..u1, y0..y1, from depth n0 to n1. Letters to skip: x X (ends), y Y (under, top), z Z (back, front) */
  bar(
    w: SurfaceWriter,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    n0: number,
    n1: number,
    skip = '',
    ao?: (x: number, y: number, z: number) => number,
  ): void {
    if (u1 - u0 < 1e-3 || y1 - y0 < 1e-3) return;
    const d = n1 - n0;
    w.beam(
      this.at(u0, y0, n0),
      [this.rx * (u1 - u0), 0, this.rz * (u1 - u0)],
      [0, y1 - y0, 0],
      [this.nx * d, 0, this.nz * d],
      skip,
      ao,
    );
  }
  /** slanted timber in the plane of the face from (u0,y0) to (u1,y1), `t` wide */
  brace(w: SurfaceWriter, u0: number, y0: number, u1: number, y1: number, t: number, n0: number, n1: number): void {
    const du = u1 - u0,
      dy = y1 - y0,
      l = Math.hypot(du, dy);
    if (l < 0.05) return;
    const flip = du < 0,
      a = flip ? [u1, y1] : [u0, y0],
      cu = Math.abs(du) / l,
      cy = (flip ? -dy : dy) / l,
      d = n1 - n0;
    // across = up-left of the direction, so that along x across points to the viewer
    w.beam(
      this.at(a[0] + (cy * t) / 2, a[1] - (cu * t) / 2, n0),
      [this.rx * cu * l, cy * l, this.rz * cu * l],
      [-this.rx * cy * t, cu * t, -this.rz * cy * t],
      [this.nx * d, 0, this.nz * d],
      'zxX',
    );
  }
  /** parts of a..b that no hole (grown by m) covers anywhere between y0 and y1 */
  spans(y0: number, y1: number, m = 0, a = 0, b = this.w): Span[] {
    let out: Span[] = [[a, b]];
    for (const h of this.holes) {
      if (h.top + m <= y0 + 1e-4 || h.sill - m >= y1 - 1e-4) continue;
      const l = h.u - h.w / 2 - m,
        r = h.u + h.w / 2 + m;
      out = out.flatMap(([p, q]): Span[] =>
        r <= p || l >= q
          ? [[p, q]]
          : [
              [p, Math.min(q, l)],
              [Math.max(p, r), q],
            ],
      );
    }
    return out.filter(([p, q]) => q - p > 0.015);
  }
  /** the same for a column u0..u1: free height ranges */
  rises(u0: number, u1: number, m = 0, a = this.y0, b = this.y1): Span[] {
    let out: Span[] = [[a, b]];
    for (const h of this.holes) {
      if (h.u + h.w / 2 + m <= u0 + 1e-4 || h.u - h.w / 2 - m >= u1 - 1e-4) continue;
      const l = h.sill - m,
        r = h.top + m;
      out = out.flatMap(([p, q]): Span[] =>
        r <= p || l >= q
          ? [[p, q]]
          : [
              [p, Math.min(q, l)],
              [Math.max(p, r), q],
            ],
      );
    }
    return out.filter(([p, q]) => q - p > 0.015);
  }
}
