// Railings and fences as the builder places them: kit panels, or a few boards of its own where triangles are scarce.
import type { BuildEnv, Sink } from './env.ts';
import { mat } from './env.ts';
import type { Face } from './face.ts';
import { KIT, place, rotOf, sizeOf } from './kit.ts';

/** a panel may be this much longer than it was drawn before another one is added */
const STRETCH = 1.15;
/** panels above this many triangles are replaced by plain timber at detail low */
const HEAVY = 200;

/** railing along a face, its top `spec.open.railH` above y */
export function railRun(e: BuildEnv, out: Sink, f: Face, part: string, y: number, stage: number): void {
  const { spec } = e.c,
    H = spec.open.railH,
    iron = part === 'str_rail_iron_1m';
  if (e.lean && (KIT[part]?.tris ?? 0) > HEAVY) {
    const w = out.s,
      m = iron ? mat('metal', '#3a3b3d') : mat('wood', spec.wood.rail),
      t = iron ? 0.02 : 0.045,
      was = w.stg;
    w.stage(stage).paint(m).rand(0.4);
    f.bar(w, 0, f.w, y + H - 0.06, y + H, -0.035, 0.035);
    f.bar(w, 0, f.w, y + 0.08, y + 0.13, -0.025, 0.025, 'xX');
    const n = Math.max(1, Math.round(f.w / (iron ? 0.16 : 0.2)));
    for (let k = 0; k < n; k++) {
      const u = ((k + 0.5) * f.w) / n;
      f.bar(w, u - t / 2, u + t / 2, y + 0.13, y + H - 0.06, -t / 2, t / 2, 'yY');
    }
    w.stage(was);
    return;
  }
  const k = sizeOf(part),
    n = Math.max(1, Math.round(f.w / (k[0] * STRETCH))),
    d = f.w / n;
  for (let j = 0; j < n; j++) {
    const p = f.at((j + 0.5) * d, y, 0);
    out.kit.push(
      place(part, p[0], p[1], p[2], rotOf(f.nx, f.nz), iron ? '#ffffff' : spec.wood.rail, stage, [
        d / k[0],
        H / k[1],
        1,
      ]),
    );
  }
}

/** a run of yard fence of height 1.1 m, `inset` behind the face */
export function fenceRun(e: BuildEnv, out: Sink, f: Face, part: string, inset: number): void {
  const { spec } = e.c;
  if (e.lean && (KIT[part]?.tris ?? 0) > HEAVY) {
    const w = out.s,
      m = mat('wood', spec.wood.rail),
      wattle = part.includes('wattle'),
      rnd = e.rng(f.p0[0] * 20, f.p0[1] * 20, 59);
    w.stage(7);
    const posts = Math.max(1, Math.round(f.w / (wattle ? 0.6 : 0.28)));
    for (let k = 0; k <= posts; k++) {
      const u = Math.min(Math.max((k * f.w) / posts, 0.04), f.w - 0.04);
      w.paint(m, 0, 0.8 + 0.35 * rnd()).rand(rnd());
      f.bar(w, u - 0.035, u + 0.035, -0.02, 1.02 + 0.08 * rnd(), -inset - 0.03, -inset + 0.03, 'y');
    }
    for (const y of wattle ? [0.12, 0.34, 0.56, 0.78] : [0.3, 0.8]) {
      w.paint(m, 0, 0.7 + 0.35 * rnd()).rand(rnd());
      f.bar(w, 0, f.w, y, y + (wattle ? 0.17 : 0.07), -inset - 0.02, -inset + 0.02, 'xX');
    }
    return;
  }
  const s = sizeOf(part),
    n = Math.max(1, Math.round(f.w / (s[0] * STRETCH))),
    d = f.w / n;
  for (let k = 0; k < n; k++) {
    const p = f.at((k + 0.5) * d, 0, -inset);
    out.kit.push(place(part, p[0], p[1], p[2], rotOf(f.nx, f.nz), spec.wood.rail, 7, [d / s[0], 1, 1]));
  }
}

/** the two open leaves of a shutter pair on a small screen: boards and two battens each, beside a hole `w` wide */
export function shutterLeaves(
  e: BuildEnv,
  out: Sink,
  f: Face,
  u: number,
  sill: number,
  w: number,
  h: number,
  stage: number,
): void {
  const s = out.s,
    was = s.stg;
  s.stage(stage).paint(mat('wood', e.c.spec.wood.shutter)).rand(0.3);
  for (const side of [-1, 1]) {
    const a = u + side * (w / 2 + 0.04),
      b = u + side * (w + 0.02),
      u0 = Math.min(a, b),
      u1 = Math.max(a, b);
    f.bar(s, u0, u1, sill, sill + h, 0.008, 0.036, 'z');
    for (const k of [0.18, 0.78]) f.bar(s, u0 + 0.02, u1 - 0.02, sill + h * k, sill + h * k + 0.07, 0.036, 0.05, 'z');
  }
  s.stage(was);
}

/** a bracket on a small screen: a strut under a short head, `drop` high and `depth` deep, from the wall point p towards dir */
export function strut(
  e: BuildEnv,
  out: Sink,
  p: readonly [number, number, number],
  dx: number,
  dz: number,
  drop: number,
  depth: number,
): void {
  const s = out.s,
    was = s.stg,
    T = 0.055,
    ex = -dz * T,
    ez = dx * T;
  s.stage(6).paint(mat('wood', e.c.spec.wood.frame)).rand(0.4);
  const [x, y, z] = p,
    top = y + drop;
  // across x along x up must be right handed: across points to the left of the direction
  s.beam([x + ex, top - 0.09, z + ez], [-2 * ex, 0, -2 * ez], [0, 0.09, 0], [dx * depth, 0, dz * depth], 'z');
  s.beam(
    [x + ex, y, z + ez],
    [-2 * ex, 0, -2 * ez],
    [0, 0.1, 0],
    [dx * depth * 0.85, drop - 0.12, dz * depth * 0.85],
    'z',
  );
  s.stage(was);
}
