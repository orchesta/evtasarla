// The house in the scene: its built surfaces, its kit parts, and what of them has to be seen now. Without the roof, from
// inside, in another season, with something new in the visitor's hand.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  type Material,
  Matrix4,
  Mesh,
  type Scene,
  type Vector3,
  type WebGLRenderer,
} from 'three';
import type { BuiltModel, KitPlacement, PickProxy, SectionId, SurfaceBuffers, Viewer } from '../core/contracts.ts';
import type { SeasonId } from '../core/model.ts';
import { Fx } from './fx.ts';
import { type Garden, KitLayer } from './kit.ts';
import { Marks } from './marks.ts';
import { createUber, type UberUniforms } from './material.ts';
import { PartLoader } from './parts.ts';
import { pick } from './pick.ts';
import type { TextureLibrary } from './textures.ts';

const SECTIONS = ['shell', 'roof', 'site', 'inside'] as const satisfies readonly SectionId[];
const REFUSED = '#e06a50';
type Ghost = NonNullable<Parameters<Viewer['ghost']>[0]>;

function toGeometry(b: SurfaceBuffers): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(b.position.subarray(0, b.vertexCount * 3), 3));
  g.setAttribute('normal', new BufferAttribute(b.normal.subarray(0, b.vertexCount * 4), 4, true));
  g.setAttribute('aUv', new BufferAttribute(b.aUv.subarray(0, b.vertexCount * 2), 2));
  g.setAttribute('color', new BufferAttribute(b.color.subarray(0, b.vertexCount * 4), 4, true));
  g.setAttribute('aData', new BufferAttribute(b.aData.subarray(0, b.vertexCount * 4), 4));
  g.setIndex(new BufferAttribute(b.index.subarray(0, b.indexCount), 1));
  return g;
}

const NOTHING: SurfaceBuffers = {
  position: new Float32Array(9),
  normal: new Int8Array(12),
  aUv: new Float32Array(6),
  color: new Uint8Array(12),
  aData: new Uint8Array(12),
  index: new Uint32Array(3),
  vertexCount: 3,
  indexCount: 3,
};

export interface HouseHost {
  renderer: WebGLRenderer;
  scene: Scene;
  u: UberUniforms;
  tex: TextureLibrary;
  base: string;
  /** how often the curves of the kit parts are split */
  curves: number;
  /** somebody walks about, perhaps inside */
  walking(): boolean;
  /** what stands in the scene is another: shadows and picture have to be drawn again */
  changed(): void;
}

export class HouseView {
  model: BuiltModel | null = null;
  season: SeasonId = 'summer';
  /** the roof is taken off, to look into the rooms */
  bare = false;
  readonly kit: KitLayer;
  readonly marks = new Marks();
  /** flames, smoke, birds */
  readonly fx: Fx;
  private readonly o: HouseHost;
  private readonly look: ReturnType<typeof createUber>;
  private readonly meshes = {} as Record<SectionId, Mesh>;
  private readonly parts: PartLoader;
  /** a picture is being taken: roof on, nothing carried, whatever the visitor does meanwhile */
  private posing = false;
  /** what is being brought in from the panel and is not part of the house yet */
  private ghosts: KitPlacement[] = [];
  private shifted = false;
  /** what somebody has chosen or carries: an animal waits at its place meanwhile */
  private held = -1;
  private gone = false;
  /** what a part of the house needs never changes, and most parts stay from one change to the next */
  private readonly layers = new WeakMap<SurfaceBuffers, Set<number>>();

  constructor(o: HouseHost) {
    this.o = o;
    this.look = createUber(o.u, 'surface', true);
    for (const id of SECTIONS) {
      const m = new Mesh(new BufferGeometry(), this.look.material);
      m.customDepthMaterial = this.look.depth;
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.visible = false;
      m.matrixAutoUpdate = false;
      this.meshes[id] = m;
      o.scene.add(m);
    }
    const root = new Group();
    o.scene.add(root, this.marks.root);
    this.kit = new KitLayer(root, o.u);
    this.fx = new Fx(o.u);
    this.kit.stepped = (...a) => this.fx.shade(...a);
    o.scene.add(this.fx.mesh);
    this.parts = new PartLoader(this.kit, o.base, o.curves, () => this.model && this.arrived());
  }

  /** one mesh of every kind that a house brings, for the shaders */
  samples(): { meshes: Mesh[]; dispose(): void } {
    const kit = this.kit.samples(),
      wall = new Mesh(toGeometry(NOTHING), this.look.material);
    wall.customDepthMaterial = this.look.depth;
    wall.castShadow = wall.receiveShadow = true;
    return {
      meshes: [wall, ...kit.meshes],
      dispose() {
        wall.geometry.dispose();
        kit.dispose();
      },
    };
  }
  /** @param loaded every part of this house has its file (or its box) */
  set(m: BuiltModel, loaded: () => void) {
    for (const id of SECTIONS) {
      const b = m.sections[id];
      if (this.model?.sections[id] === b) continue;
      const mesh = this.meshes[id];
      mesh.geometry.dispose();
      mesh.geometry = toGeometry(b);
      mesh.visible = b.indexCount > 0 && this.showing(id);
    }
    this.model = m;
    this.shifted = false;
    void this.parts.load(new Set(m.kit.map(k => k.part))).then(() => {
      if (this.model !== m || this.gone) return;
      loaded();
      this.arrived();
    });
    this.o.tex.need(this.used(m));
    if (this.complete) this.show(m.kit);
  }
  setSeason(s: SeasonId) {
    const other = s !== this.season;
    this.season = s;
    if (!other || !this.model || !this.complete) return; // snow, leaves and butterflies come with it
    this.show(this.model.kit);
    this.o.changed();
  }
  setBare(on: boolean) {
    this.bare = on;
    this.redress();
  }
  pose(on: boolean) {
    if (this.gone) return;
    this.posing = on;
    this.marks.root.visible = !on;
    this.redress();
  }
  /** roof, rooms and parts as they have to be seen now */
  redress() {
    this.veil();
    if (this.model && this.complete) this.show(this.model.kit);
    this.o.changed();
  }
  /** the roof and what is inside */
  veil() {
    this.kit.both(this.showing('inside'));
    for (const id of ['roof', 'inside'] as const)
      this.meshes[id].visible = !!this.model?.sections[id].indexCount && this.showing(id);
  }

  /** the first thing a ray meets among what is there now */
  hit(from: Vector3, d: Vector3): ReturnType<typeof pick> {
    const walking = this.o.walking(),
      strays: { p: PickProxy; x: number; z: number }[] = [];
    let met = pick(
      (this.model?.picks ?? []).filter((p, i) => {
        const away = p.kind === 'prop' ? this.kit.away(i) : null;
        if (away) strays.push({ p, ...away });
        return (
          !away &&
          (!p.only || p.only === this.season) &&
          (!p.inside || this.bare || walking) &&
          !(this.bare && (p.kind === 'roof' || p.kind === 'chimney'))
        );
      }),
      from,
      d,
    );
    // animals are met where they are, not where they belong
    for (const s of strays) {
      const r = pick(
        [s.p],
        from
          .clone()
          .setX(from.x - s.x)
          .setZ(from.z - s.z),
        d,
      );
      if (r.pick && r.t < met.t) met = r;
    }
    return met;
  }
  highlight(main: PickProxy | null, others: readonly PickProxy[], ok: boolean) {
    const held = main && this.model ? this.model.picks.indexOf(main) : -1;
    if (held !== this.held) {
      this.held = held;
      if (this.model && this.complete && !this.shifted) this.show(this.model.kit);
    }
    this.marks.clear();
    if (!ok) this.marks.allow(false);
    for (const p of others) if (p !== main) this.marks.add(p, false);
    if (main) this.marks.add(main, true);
  }

  /** shows a thing of the house moved (m) and turned (radians) */
  shift(what: PickProxy, dx: number, dz: number, turn: number, ok: boolean, dy = 0) {
    if (!this.model) return;
    const id = this.model.picks.indexOf(what),
      first = this.model.kit.find(k => k.pick === id);
    if (!first) return;
    const c = Math.cos(turn),
      n = Math.sin(turn),
      red = new Color(0xd8432e);
    this.show(
      this.model.kit.map(k => {
        if (k.pick !== id) return k;
        const x = k.x - first.x,
          z = k.z - first.z;
        return {
          ...k,
          x: first.x + x * c + z * n + dx,
          y: k.y + dy,
          z: first.z - x * n + z * c + dz,
          rotY: k.rotY + turn,
          tint: ok ? k.tint : '#' + new Color(k.tint).lerp(red, 0.75).getHexString(),
        };
      }),
    );
    for (const h of this.marks.root.children)
      if (h.name === 'main') {
        h.matrixAutoUpdate = false;
        h.matrix
          .makeTranslation(first.x + dx, dy, first.z + dz)
          .multiply(new Matrix4().makeRotationY(turn))
          .multiply(new Matrix4().makeTranslation(-first.x, 0, -first.z));
      }
    this.marks.allow(ok);
    this.shifted = !!(dx || dz || turn || !ok);
    this.o.changed();
  }
  /** back to where it stands */
  unshift(what: PickProxy | null) {
    if (this.shifted && what) this.shift(what, 0, 0, 0, true);
  }

  /** a part that is being brought in; null takes it away */
  ghost(g: Ghost | null, ok: boolean) {
    this.marks.clear();
    if (!g) {
      const was = this.ghosts.length;
      this.ghosts = [];
      if (was && this.model) this.show(this.model.kit);
      this.o.changed();
      return;
    }
    const tint = ok ? (g.tint ?? '#ffffff') : REFUSED;
    const mine: KitPlacement = { ...g, sx: 1, sy: 1, sz: 1, tint, stage: 7 };
    this.ghosts = [mine];
    const draw = () => {
      if (this.ghosts[0] !== mine || !this.model || this.gone) return;
      this.marks.clear();
      this.outline(g, ok);
      this.show(this.model.kit);
      this.o.changed();
    };
    if (this.kit.has(g.part)) draw();
    else
      void this.parts.load([g.part]).then(() => {
        if (this.gone || !this.model) return;
        this.o.tex.need(new Set([...this.used(this.model), ...this.kit.layersOf(g.part)]));
        draw();
      });
  }
  private outline(g: Ghost, ok: boolean) {
    const b = this.kit.box(g.part);
    if (!b) return;
    const c = Math.abs(Math.cos(g.rotY)),
      n = Math.abs(Math.sin(g.rotY)),
      hx = ((b.max[0] - b.min[0]) * c + (b.max[2] - b.min[2]) * n) / 2,
      hz = ((b.max[0] - b.min[0]) * n + (b.max[2] - b.min[2]) * c) / 2;
    const box: PickProxy['box'] = { min: [g.x - hx, g.y, g.z - hz], max: [g.x + hx, g.y + 1, g.z + hz] };
    this.marks.add({ kind: 'prop', storey: 0, tris: new Float32Array(), box }, true);
    if (!ok) this.marks.allow(false);
  }

  get garden(): Garden {
    return { ...this.kit.garden, air: this.fx.any ? this.fx.mesh : null };
  }
  dispose() {
    this.gone = true;
    this.fx.dispose();
    this.parts.dispose();
    this.marks.dispose();
    for (const m of Object.values(this.meshes)) m.geometry.dispose();
    for (const m of [this.look.material, this.look.depth] as Material[]) m.dispose();
    this.kit.dispose();
  }

  private get complete(): boolean {
    return !!this.model?.kit.every(k => this.kit.has(k.part));
  }
  private get open(): boolean {
    return this.bare && !this.posing;
  }
  private showing(id: SectionId): boolean {
    return id === 'roof' ? !this.open : id === 'inside' ? this.open || this.o.walking() : true;
  }
  private show(list: readonly KitPlacement[]) {
    const onRoof = (k: KitPlacement) => k.stage === 4 || k.stage === 5 || k.part === 'roof_stork_nest';
    const now = [
      ...list.filter(k => (!k.only || k.only === this.season) && !(this.open && onRoof(k))),
      ...(this.posing ? [] : this.ghosts),
    ];
    const { model } = this;
    this.kit.set(now, model, this.posing ? -1 : this.held);
    if (model)
      this.fx.set(now, {
        ...model.bounds,
        season: this.season,
        walkers: this.kit.herd,
        box: p => this.kit.box(p),
      });
  }
  /** a file has come, perhaps with other textures */
  private arrived() {
    this.show(this.model!.kit);
    this.o.tex.need(this.used(this.model!));
    this.o.changed();
  }
  private layersIn(b: SurfaceBuffers): Set<number> {
    let s = this.layers.get(b);
    if (!s) {
      this.layers.set(b, (s = new Set()));
      for (let i = 0, n = b.vertexCount * 4; i < n; i += 4) s.add(b.aData[i]);
    }
    return s;
  }
  private used(m: BuiltModel): Set<number> {
    const s = new Set<number>();
    for (const b of Object.values(m.sections)) for (const l of this.layersIn(b)) s.add(l);
    for (const p of new Set(m.kit.map(k => k.part))) for (const l of this.kit.layersOf(p)) s.add(l);
    return s;
  }
}
