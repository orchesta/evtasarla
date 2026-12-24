// Orbit camera: pose in plain numbers, framing that respects covered parts of the canvas, inertia, zoom towards the finger.

import { PerspectiveCamera, Vector3 } from 'three';
import type { Box3, CameraPose, Insets } from '../core/contracts.ts';
import { clamp } from '../core/model.ts';
import { type Barrier, type Floors, stride } from '../core/stroll.ts';

export const FOV = 30;
/** field of view while walking about: rooms need a wide one */
const WALK_FOV = 62;
const TAN = Math.tan((FOV * Math.PI) / 360),
  RAD = Math.PI / 180;

/** camera axes for a direction given in degrees */
export function axes(az: number, el: number) {
  const a = az * RAD,
    e = el * RAD;
  const back = new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  const right = new Vector3(Math.cos(a), 0, -Math.sin(a));
  return { back, right, up: new Vector3().crossVectors(back, right) };
}
/** smallest pose that shows the whole box inside a free area of `fw` x `fh` pixels on a canvas of height `h` */
export function fit(box: Box3, az: number, el: number, fw: number, fh: number, h: number, margin = 1.04): CameraPose {
  const { back, right, up } = axes(az, el),
    tx = (TAN * fw) / h,
    ty = (TAN * fh) / h;
  const pts: Vector3[] = [];
  for (let i = 0; i < 8; i++)
    pts.push(
      new Vector3(i & 1 ? box.max[0] : box.min[0], i & 2 ? box.max[1] : box.min[1], i & 4 ? box.max[2] : box.min[2]),
    );
  const target = new Vector3(
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
  );
  let d = 20;
  for (let k = 0; k < 6; k++) {
    const loc = pts.map(p => {
      const v = p.clone().sub(target);
      return [v.dot(right), v.dot(up), v.dot(back)] as const;
    });
    d = Math.max(...loc.map(([x, y, z]) => z + Math.max(Math.abs(x) / tx, Math.abs(y) / ty)));
    const px = loc.map(([x, , z]) => x / (d - z)),
      py = loc.map(([, y, z]) => y / (d - z));
    target
      .addScaledVector(right, ((Math.min(...px) + Math.max(...px)) / 2) * d)
      .addScaledVector(up, ((Math.min(...py) + Math.max(...py)) / 2) * d);
  }
  return { az, el, radius: d * margin * TAN * (Math.min(fw, fh) / h), target: [target.x, target.y, target.z] };
}

export class Rig {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 260);
  pose: CameraPose = { az: -32, el: 18, radius: 10, target: [0, 2, 0] };
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  /** limits, set from the model */
  home: CameraPose = { ...this.pose };
  minR = 1.4;
  maxR = 24;
  /** the point looked at stays over the plot, m */
  reach = { x0: -20, z0: -20, x1: 20, z1: 20 };
  /** somebody's eyes instead of a view from outside; az and el as in a pose, so +el looks down */
  walk: { x: number; y: number; z: number; az: number; el: number } | null = null;
  /** what stops the walker */
  solid: () => readonly Barrier[] = () => [];
  floors: () => Floors | null = () => null;
  private w = 1;
  private h = 1;
  private vel = { az: 0, el: 0 };
  private flight: { from: CameraPose; to: CameraPose; t: number; ms: number } | null = null;
  size(w: number, h: number) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
  }
  free() {
    return {
      w: Math.max(40, this.w - this.insets.left - this.insets.right),
      h: Math.max(40, this.h - this.insets.top - this.insets.bottom),
    };
  }
  get height() {
    return this.h;
  }

  apply(pose = this.pose, w = this.w, h = this.h, insets = this.insets, camera = this.camera) {
    const f = { w: Math.max(40, w - insets.left - insets.right), h: Math.max(40, h - insets.top - insets.bottom) };
    const d = pose.radius / (TAN * (Math.min(f.w, f.h) / h));
    const eyes = camera === this.camera && pose === this.pose ? this.walk : null;
    camera.fov = eyes ? WALK_FOV : FOV;
    if (eyes) {
      const { back } = axes(eyes.az, eyes.el);
      camera.position.set(eyes.x, eyes.y, eyes.z);
      camera.up.set(0, 1, 0);
      camera.lookAt(eyes.x - back.x, eyes.y - back.y, eyes.z - back.z);
      camera.near = 0.08;
      camera.far = 140;
      camera.aspect = w / h;
      camera.setViewOffset(w, h, (insets.right - insets.left) / 2, (insets.bottom - insets.top) / 2, w, h);
      camera.updateMatrixWorld();
      return 4;
    }
    const { back } = axes(pose.az, clamp(pose.el, -10, 89.4));
    camera.position.set(pose.target[0], pose.target[1], pose.target[2]).addScaledVector(back, d);
    if (camera.position.y < 0.25) camera.position.y = 0.25; // never look from below the ground
    camera.up.set(0, 1, 0);
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    camera.near = Math.max(0.15, d * 0.02);
    camera.far = d + 120;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, (insets.right - insets.left) / 2, (insets.bottom - insets.top) / 2, w, h);
    camera.updateMatrixWorld();
    return d;
  }
  /** where the camera is going, or where it is */
  goal(): CameraPose {
    return this.flight?.to ?? this.pose;
  }
  drag(dx: number, dy: number, dt: number) {
    if (this.walk) {
      this.walk.az += dx * 0.16;
      this.walk.el = clamp(this.walk.el - dy * 0.16, -70, 75);
      return;
    }
    this.flight = null;
    const k = 0.32 * Math.min(1, this.pose.radius / 6 + 0.35);
    this.pose = { ...this.pose, az: this.pose.az - dx * k, el: clamp(this.pose.el + dy * k * 0.8, 1, 88) };
    const f = 1 / Math.max(8, dt);
    this.vel.az = this.vel.az * 0.4 - dx * k * f * 0.6;
    this.vel.el = this.vel.el * 0.4 + dy * k * 0.8 * f * 0.6;
  }
  /** finger down: stop everything */
  hold() {
    this.vel.az = this.vel.el = 0;
    this.flight = null;
  }
  release(quick: boolean) {
    if (!quick) this.vel.az = this.vel.el = 0;
  }
  /** moves the point looked at over the ground, m along the screen (right, into the picture) and up */
  slide(right: number, ahead: number, up = 0) {
    const w = this.walk,
      a = (w ?? this.pose).az * RAD,
      x = Math.cos(a) * right - Math.sin(a) * ahead,
      z = -Math.sin(a) * right - Math.cos(a) * ahead,
      b = this.reach;
    if (w) {
      stride(
        w,
        clamp(w.x + x, b.x0 - 12, b.x1 + 12) - w.x,
        clamp(w.z + z, b.z0 - 12, b.z1 + 12) - w.z,
        this.solid(),
        this.floors(),
      );
      w.y = clamp(w.y + up, 0.4, 24);
      return;
    }
    this.flight = null;
    this.vel.az = this.vel.el = 0;
    const t = this.pose.target;
    this.pose = {
      ...this.pose,
      target: [clamp(t[0] + x, b.x0, b.x1), clamp(t[1] + up, 0, 16), clamp(t[2] + z, b.z0, b.z1)],
    };
  }
  /** the ground follows the pointer */
  pan(dx: number, dy: number) {
    const f = this.free(),
      m = (2 * this.pose.radius) / Math.min(f.w, f.h);
    if (this.walk) this.slide(-dx * 0.012, dy * 0.012);
    else this.slide(-dx * m, (dy * m) / Math.max(0.34, Math.sin(this.pose.el * RAD)));
  }
  zoomBy(f: number, towards?: Vector3 | null) {
    if (this.walk) {
      this.slide(0, -Math.log(f) * 2.4);
      return;
    }
    this.flight = null;
    const r0 = this.pose.radius,
      r1 = clamp(r0 * f, this.minR, this.maxR),
      t = new Vector3(...this.pose.target);
    if (towards && r1 < r0) t.lerp(towards, (1 - r1 / r0) * 0.9);
    else if (r1 > r0)
      t.lerp(new Vector3(...this.home.target), clamp((r1 - r0) / Math.max(0.01, this.home.radius - r0), 0, 1));
    this.pose = { ...this.pose, radius: r1, target: [t.x, t.y, t.z] };
  }
  fly(to: CameraPose, ms: number) {
    this.vel.az = this.vel.el = 0;
    if (ms <= 0) {
      this.pose = { ...to };
      this.flight = null;
      return;
    }
    let az = to.az;
    while (az - this.pose.az > 180) az -= 360;
    while (az - this.pose.az < -180) az += 360;
    this.flight = { from: { ...this.pose }, to: { ...to, az }, t: 0, ms };
  }
  /** true while the camera still moves on its own */
  step(dt: number): boolean {
    const f = this.flight;
    if (f) {
      f.t = Math.min(1, f.t + dt / f.ms);
      const k = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2,
        m = (a: number, b: number) => a + (b - a) * k;
      this.pose = {
        az: m(f.from.az, f.to.az),
        el: m(f.from.el, f.to.el),
        radius: m(f.from.radius, f.to.radius),
        target: [0, 1, 2].map(i => m(f.from.target[i], f.to.target[i])) as [number, number, number],
      };
      if (f.t >= 1) this.flight = null;
      return true;
    }
    if (Math.abs(this.vel.az) < 0.003 && Math.abs(this.vel.el) < 0.003) return false;
    this.pose = {
      ...this.pose,
      az: this.pose.az + this.vel.az * dt,
      el: clamp(this.pose.el + this.vel.el * dt, 1, 88),
    };
    const d = Math.exp(-dt / 170);
    this.vel.az *= d;
    this.vel.el *= d;
    return true;
  }
}
