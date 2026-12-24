// What is chosen or carried: a glow on walls and openings, a ring on the ground around single things.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
} from 'three';
import type { Box3, PickProxy } from '../core/contracts.ts';

const YES = { fill: 0xffa24a, line: 0xffc27a },
  NO = { fill: 0xff4a30, line: 0xff7a5c };

/** a mark on the ground around a prop, so that the prop itself stays visible: a rounded ring with a light fill */
function ringAround(b: Box3): Float32Array {
  const at = (grow: number) =>
    Array.from({ length: 24 }, (_, i) => {
      const a = ((i + 0.5) / 24) * Math.PI * 2,
        r = 0.16 + grow,
        c = Math.cos(a),
        n = Math.sin(a);
      return [(c > 0 ? b.max[0] : b.min[0]) + c * r, b.min[1] + 0.025, (n > 0 ? b.max[2] : b.min[2]) + n * r];
    });
  const [p, q] = [at(0.07), at(0)],
    o: number[] = [],
    mid = [(b.min[0] + b.max[0]) / 2, b.min[1] + 0.025, (b.min[2] + b.max[2]) / 2];
  for (let i = 0; i < 24; i++) {
    const j = (i + 1) % 24;
    for (let k = 0; k < 4; k++) o.push(...p[i], ...q[i], ...p[j], ...p[j], ...q[i], ...q[j]);
    o.push(...q[i], ...mid, ...q[j]);
  }
  return new Float32Array(o);
}

export class Marks {
  readonly root = new Group();
  private readonly fill = new MeshBasicMaterial({
    color: YES.fill,
    side: DoubleSide,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    blending: AdditiveBlending,
  });
  private readonly soft = this.fill.clone();
  private readonly line = new LineBasicMaterial({
    color: YES.line,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  constructor() {
    this.soft.opacity = 0.1;
  }

  /** red where the thing may not stand */
  allow(ok: boolean): void {
    this.fill.color.set((ok ? YES : NO).fill);
    this.line.color.set((ok ? YES : NO).line);
  }
  clear(): void {
    this.allow(true);
    for (const c of [...this.root.children]) {
      (c as Mesh).geometry.dispose();
      this.root.remove(c);
    }
  }
  /** strong = the chosen thing itself (its objects are called 'main'), otherwise what belongs to it */
  add(p: PickProxy, strong: boolean): void {
    const ring = p.kind === 'prop',
      g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(ring ? ringAround(p.box) : p.tris, 3));
    const m = new Mesh(g, strong ? this.fill : this.soft);
    m.renderOrder = 5;
    m.frustumCulled = false;
    m.name = strong ? 'main' : '';
    this.root.add(m);
    if (!strong || ring) return;
    const l = new LineSegments(new EdgesGeometry(g, 25), this.line);
    l.renderOrder = 6;
    l.frustumCulled = false;
    l.name = 'main';
    this.root.add(l);
  }
  dispose(): void {
    this.clear();
    for (const m of [this.fill, this.soft, this.line]) m.dispose();
  }
}
