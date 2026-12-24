// All kit parts of a house live in three BatchedMeshes: solid parts, parts with joints (they move) and leaf cards (alpha cut out).
// Without WEBGL_multi_draw (Firefox) three.js loops over the draws itself: about 1 ms for 400 parts, no second code path.
import {
  BackSide,
  BatchedMesh,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  FrontSide,
  type Material,
  Matrix4,
  type Object3D,
  Quaternion,
  Vector3,
  Vector4,
} from 'three';
import type { Box3, BuiltModel, KitPlacement } from '../core/contracts.ts';
import { FLAG, LAYER } from '../core/model.ts';
import { withoutFlames } from './fx.ts';
import { findRound, type Round, spotAt, WALKERS } from './herd.ts';
import { JOINTS, jointsOf } from './joints.ts';
import type { PartGeometry } from './kitfile.ts';
import { createUber, LEAVES, MOVING, SHELTERED, type UberUniforms, WALKS } from './material.ts';

/** room for this many parts to begin with; it grows when a house needs more */
const PLACEMENTS = 1024;
type Uber = ReturnType<typeof createUber>;
/** what the wind and life move */
export interface Garden {
  moving: BatchedMesh | null;
  leaves: BatchedMesh | null;
  /** flames, smoke, birds (fx.ts) */
  air: Object3D | null;
}

function geometry(p: PartGeometry, keep: number[], joints: ReturnType<typeof jointsOf> = null): BufferGeometry | null {
  if (!keep.length) return null;
  // compact: BatchedMesh copies every vertex of a geometry, used or not
  const map = new Int32Array(p.position.length / 3).fill(-1),
    order: number[] = [];
  const index = new Uint16Array(keep.length);
  keep.forEach((v, i) => {
    if (map[v] < 0) {
      map[v] = order.length;
      order.push(v);
    }
    index[i] = map[v];
  });
  const pick = <T extends Float32Array | Int8Array | Uint8Array>(a: T, n: number): T => {
    const r = new (a.constructor as new (n: number) => T)(order.length * n);
    order.forEach((v, k) => {
      for (let c = 0; c < n; c++) r[k * n + c] = a[v * n + c];
    });
    return r;
  };
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pick(p.position, 3), 3));
  g.setAttribute('normal', new BufferAttribute(pick(p.normal, 4), 4, true));
  g.setAttribute('aUv', new BufferAttribute(pick(p.aUv, 2), 2));
  g.setAttribute('color', new BufferAttribute(pick(p.color, 4), 4, true));
  g.setAttribute('aData', new BufferAttribute(pick(p.aData, 4), 4));
  if (joints) {
    g.setAttribute('aPivot', new BufferAttribute(pick(joints.pivot, 4), 4));
    g.setAttribute('aSwing', new BufferAttribute(pick(joints.swing, 4), 4));
  }
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

class Batch {
  readonly mesh: BatchedMesh;
  private readonly ids = new Map<string, number>();
  used = 0;
  private room = PLACEMENTS;
  constructor(parts: [string, BufferGeometry][], m: Uber) {
    const verts = parts.reduce((s, [, g]) => s + g.getAttribute('position').count, 0),
      idx = parts.reduce((s, [, g]) => s + g.index!.count, 0);
    const b = new BatchedMesh(PLACEMENTS, verts, idx, m.material);
    b.customDepthMaterial = m.depth;
    b.perObjectFrustumCulled = false;
    b.sortObjects = false;
    b.frustumCulled = false;
    b.matrixAutoUpdate = false;
    b.castShadow = b.receiveShadow = true;
    for (const [id, g] of parts) {
      this.ids.set(id, b.addGeometry(g));
      g.dispose();
    }
    const first = this.ids.values().next().value!;
    for (let i = 0; i < PLACEMENTS; i++) {
      b.addInstance(first);
      b.setVisibleAt(i, false);
    }
    b.setColorAt(0, new Vector4(1, 1, 1, 0) as unknown as Color); // the colour texture must exist before the shader compiles
    this.mesh = b;
  }
  set(list: readonly { part: string; m: Matrix4; c: Vector4 }[]) {
    const b = this.mesh;
    if (list.length > this.room) {
      const first = this.ids.values().next().value!;
      b.setInstanceCount(list.length);
      for (; this.room < list.length; this.room++) b.setVisibleAt(b.addInstance(first), false);
    }
    let n = 0;
    for (const it of list) {
      const id = this.ids.get(it.part);
      if (id === undefined) continue;
      b.setGeometryIdAt(n, id);
      b.setMatrixAt(n, it.m);
      b.setColorAt(n, it.c as unknown as Color);
      b.setVisibleAt(n, true);
      n++;
    }
    for (let i = n; i < this.used; i++) b.setVisibleAt(i, false);
    this.used = n;
  }
  /** where the instance n is now, and its step */
  move(n: number, m: Matrix4, c: Vector4) {
    this.mesh.setMatrixAt(n, m);
    this.mesh.setColorAt(n, c as unknown as Color);
  }
  has(part: string): boolean {
    return this.ids.has(part);
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/** the smallest part there can be: only its shaders count */
const CRUMB: PartGeometry = {
  id: '',
  position: new Float32Array(9),
  normal: new Int8Array(12),
  aUv: new Float32Array(6),
  color: new Uint8Array(12),
  aData: new Uint8Array(12),
  index: new Uint16Array([0, 1, 2]),
  min: [0, 0, 0],
  max: [0, 0, 0],
};

/** what throws a shadow: half width, half length, height of the back */
export interface Body {
  wide: number;
  long: number;
  high: number;
}
/** somebody who walks about */
interface Walker {
  /** its place in the batch */
  at: number;
  home: KitPlacement;
  round: Round | null;
  colour: Vector4;
}
/** kept from one change of the house to the next, unless something stands in the way now */
type Free = Pick<BuiltModel, 'picks' | 'bounds'>;

export class KitLayer {
  private readonly parent: Object3D;
  /** kept while the batches come and go, so that no shader is compiled twice */
  private readonly looks: { solid: Uber; moving: Uber; leaf: Uber };
  private readonly parts = new Map<string, PartGeometry>();
  private solid: Batch | null = null;
  /** animals, flags, washing */
  private moving: Batch | null = null;
  private leaf: Batch | null = null;
  private walkers: Walker[] = [];
  private clock = 0;
  /** called when somebody has taken a step */
  stepped: (i: number, at: [number, number, number], heading: number, body: Body) => void = () => {};
  constructor(parent: Object3D, u: UberUniforms) {
    this.parent = parent;
    this.looks = { solid: createUber(u, 'kit'), moving: createUber(u, 'moves'), leaf: createUber(u, 'leaf') };
  }

  /** one batch of every kind, for the shaders, before the first part has come */
  samples(): { meshes: BatchedMesh[]; dispose(): void } {
    const all = Object.values(this.looks).map(l => new Batch([['', geometry(CRUMB, [0, 1, 2])!]], l));
    return { meshes: all.map(b => b.mesh), dispose: () => all.forEach(b => void b.dispose()) };
  }
  /** from inside the rooms doors and windows are seen from behind, where the parts have no faces of their own */
  both(on: boolean) {
    const side = on ? DoubleSide : FrontSide;
    for (const m of [this.looks.solid.material, this.looks.moving.material] as Material[]) {
      if (m.side === side) continue;
      m.side = side;
      m.shadowSide = BackSide;
      m.needsUpdate = true;
    }
  }
  private get batches() {
    return [this.solid, this.moving, this.leaf];
  }
  get garden(): Omit<Garden, 'air'> {
    const seen = (b: Batch | null) => (b?.used ? b.mesh : null);
    return { moving: seen(this.moving), leaves: seen(this.leaf) };
  }
  has(part: string): boolean {
    return this.parts.has(part);
  }
  layersOf(part: string): number[] {
    const p = this.parts.get(part);
    if (!p) return [];
    const s = new Set<number>();
    for (let i = 0; i < p.aData.length; i += 4) s.add(p.aData[i]);
    return [...s];
  }
  get herd(): number {
    return this.walkers.length;
  }
  box(part: string): Box3 | null {
    const p = this.parts.get(part);
    return p ? { min: p.min, max: p.max } : null;
  }

  /** adds parts and rebuilds the batches; call once per loaded file */
  add(list: readonly PartGeometry[]): void {
    for (const p of list) this.parts.set(p.id, withoutFlames(p));
    const solids: [string, BufferGeometry][] = [],
      movers: [string, BufferGeometry][] = [],
      leaves: [string, BufferGeometry][] = [];
    for (const p of this.parts.values()) {
      const a: number[] = [],
        b: number[] = [],
        water: number[] = [],
        joints = jointsOf(p),
        still = !!joints && !JOINTS[p.id];
      for (let i = 0; i < p.index.length; i += 3) {
        const v = p.index[i] * 4,
          to = p.aData[v] === LAYER.leaf ? b : still && p.aData[v + 1] & FLAG.water ? water : a;
        to.push(p.index[i], p.index[i + 1], p.index[i + 2]);
      }
      const s = geometry(p, a, still ? null : joints),
        w = geometry(p, water, joints),
        l = geometry(p, b);
      if (s) (s.hasAttribute('aPivot') ? movers : solids).push([p.id, s]);
      if (w) movers.push([p.id, w]);
      if (l) leaves.push([p.id, l]);
    }
    for (const b of this.batches)
      if (b) {
        this.parent.remove(b.mesh);
        b.dispose();
      }
    this.solid = solids.length ? new Batch(solids, this.looks.solid) : null;
    this.moving = movers.length ? new Batch(movers, this.looks.moving) : null;
    this.leaf = leaves.length ? new Batch(leaves, this.looks.leaf) : null;
    this.moving?.mesh.layers.enable(MOVING);
    this.leaf?.mesh.layers.enable(LEAVES);
    for (const b of this.batches) if (b) this.parent.add(b.mesh);
  }

  /** @param free where animals may walk; `held` = the pick somebody has in hand: it stays where it is */
  set(list: readonly KitPlacement[], free: Free | null = null, held = -1): void {
    const up = new Vector3(0, 1, 0),
      q = new Quaternion(),
      p = new Vector3(),
      s = new Vector3(),
      col = new Color();
    this.walkers = [];
    let n = 0;
    const items = list.map(k => {
      const m = new Matrix4().compose(p.set(k.x, k.y, k.z), q.setFromAxisAngle(up, k.rotY), s.set(k.sx, k.sy, k.sz));
      col.set(k.tint);
      const c = new Vector4(col.r, col.g, col.b, k.stage + (k.sheltered ? SHELTERED : 0));
      if (this.moving?.has(k.part)) {
        if (WALKERS[k.part] && free) {
          c.w += WALKS + 64 * (this.walkers.length % 8);
          this.walkers.push({ at: n, home: k, round: k.pick === held ? null : findRound(k, free), colour: c });
        }
        n++;
      }
      return { part: k.part, m, c };
    });
    for (const b of this.batches) b?.set(items);
    this.clock = Number.NaN;
  }
  /** everybody to where they are at this second */
  walk(time: number): void {
    if (time === this.clock || !this.moving) return;
    this.clock = time;
    const m = new Matrix4(),
      q = new Quaternion(),
      up = new Vector3(0, 1, 0);
    this.walkers.forEach((w, i) => {
      const { home: k, round } = w,
        s = round ? spotAt(round, time) : { x: k.x, z: k.z, rotY: k.rotY, step: 0 },
        bob = s.step ? Math.abs(Math.sin(s.step * Math.PI * 2)) * 0.012 : 0,
        b = this.box(k.part)!;
      m.compose(new Vector3(s.x, k.y + bob, s.z), q.setFromAxisAngle(up, s.rotY), new Vector3(k.sx, k.sy, k.sz));
      this.moving!.move(w.at, m, w.colour.setW(Math.floor(w.colour.w) + s.step));
      this.stepped(i, [s.x, k.y, s.z], s.rotY, {
        wide: b.max[0],
        long: (b.max[2] - b.min[2]) / 2,
        high: b.max[1] * 0.85,
      });
    });
  }
  /** how far the animal of this pick is from home now */
  away(pick: number): { x: number; z: number } | null {
    const w = this.walkers.find(q => q.home.pick === pick);
    if (!w?.round || Number.isNaN(this.clock)) return null;
    const s = spotAt(w.round, this.clock);
    return { x: s.x - w.home.x, z: s.z - w.home.z };
  }
  dispose(): void {
    for (const b of this.batches) b?.dispose();
    for (const m of Object.values(this.looks)) {
      m.material.dispose();
      m.depth.dispose();
    }
  }
}
