// Texture library: two texture arrays (colour, normal + cavity) with just enough physical slots for the layers the
// current house needs (they grow when a house needs more). Logical layer ids (core/model.ts LAYER) are mapped to slots
// through uniforms. Until a layer has arrived its surface shows the plain tint colour, then the texture fades in.
import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from 'three';
import { MAX_LAYERS } from '../core/model.ts';
import { fileUrl } from './files.ts';

export interface LayerInfo {
  id: number;
  name: string;
  tile: number;
  tint: string;
  gain: number;
  gloss: number;
  normal: number;
  snow: number;
}
export interface LayerManifest {
  version: number;
  sizes: number[];
  /** one more size for a close look: colour only, with the normals of the largest ordinary size */
  fine?: number;
  ext: string;
  /** for browsers that cannot decode `ext`, smallest size only */
  fallback?: string;
  layers: LayerInfo[];
}

const FADE_MS = 260;
/** Room for a whole ordinary house. The walls ask first, the kit parts when their files are here: a set made for the walls
 *  alone would be thrown away a moment later, and all its pictures read and sent to the graphics card twice */
const FIRST = 22;
/** a file that did not come is asked for again after these pauses, and once more with every change of the house */
const RETRY_MS = [2_000, 10_000, 45_000];
/** irregular materials: pieces per repeat of the scan that are shuffled, so that a wide wall never shows the same patch twice (coursed ones would break) */
const SHUFFLE: Record<string, number> = {
  rubble: 1.7,
  rubble_lime: 1.7,
  rubble_dark: 1.7,
  flagstone: 1.6,
  basalt_paving: 1.6,
  mud: 2,
  lime: 2,
  grass: 2.4,
  soil: 2.2,
  rock: 1.6,
};

/** Close by every material shows its own grain: which scan gives it, how many metres one repeat of it covers, how strong */
const STONE = ['rock', 0.42, 0.75] as const,
  TIMBER = ['wood', 0.42, 0.6] as const;
const GRAIN: Record<string, readonly [from: string, metres: number, strength: number]> = {
  ...Object.fromEntries(
    ['rubble', 'rubble_lime', 'rubble_dark', 'ashlar', 'basalt', 'cobble', 'flagstone', 'basalt_paving', 'rock'].map(
      n => [n, STONE],
    ),
  ),
  ...Object.fromEntries(['boards', 'wood', 'log', 'shingle', 'bark'].map(n => [n, TIMBER])),
  brick: ['rock', 0.3, 0.6],
  tile: ['rock', 0.3, 0.55],
  mud: ['mud', 0.5, 0.85],
  adobe: ['mud', 0.5, 0.7],
  lime: ['mud', 0.45, 0.4],
  soil: ['soil', 0.55, 0.7],
  grass: ['grass', 0.6, 0.5],
  straw: ['straw', 0.4, 0.5],
};
/** how far the relief of a material stands out, metres */
const DEPTH: Record<string, number> = {
  rubble: 0.045,
  rubble_lime: 0.03,
  rubble_dark: 0.045,
  ashlar: 0.02,
  basalt: 0.03,
  adobe: 0.02,
  brick: 0.014,
  log: 0.03,
  cobble: 0.04,
  flagstone: 0.02,
  basalt_paving: 0.02,
  shingle: 0.015,
  boards: 0.01,
  rock: 0.008,
  soil: 0.02,
};
/** scans are flatter than the thing itself */
const RELIEF = 1.45;

function emptyArray(size: number, slots: number, srgb: boolean, anisotropy: number): DataArrayTexture {
  const t = new DataArrayTexture(null, size, size, slots);
  t.source.dataReady = false; // storage only, no upload
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
/** Upside down on purpose: v = 0 is the bottom of the picture and normal maps point up (+Y); array layers ignore flipY of an ImageBitmap.
 *  No canvas read-back anywhere: Firefox and Brave alter canvas pixels to stop fingerprinting */
async function bitmap(url: string): Promise<ImageBitmap> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return createImageBitmap(await r.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
    imageOrientation: 'flipY',
  });
}

class TextureSet {
  readonly size: number;
  /** size of the normal maps */
  readonly relief: number;
  readonly colour: DataArrayTexture;
  readonly normal: DataArrayTexture;
  /** slot -> layer id, -1 = free */
  readonly slots: number[];
  readonly ready = new Set<number>();
  constructor(size: number, slots: number, anisotropy: number, relief = size) {
    this.size = size;
    this.relief = relief;
    this.slots = new Array<number>(slots).fill(-1);
    this.colour = emptyArray(size, slots, true, anisotropy);
    this.normal = emptyArray(relief, slots, false, anisotropy);
  }
  dispose() {
    this.colour.dispose();
    this.normal.dispose();
  }
}

export class TextureLibrary {
  /** uL0: 1/tile, slot, gain, snow | uL1: gloss, normal strength, fade 0..1, 1 = own colours or -pieces to shuffle */
  readonly uniforms: {
    uTexA: { value: DataArrayTexture };
    uTexN: { value: DataArrayTexture };
    uL0: { value: Vector4[] };
    uL1: { value: Vector4[] };
    /** close by: slot of the grain, finer by, strength, gain */
    uL2: { value: Vector4[] };
    uDepth: { value: number[] };
    uTexSize: { value: number };
  };
  private readonly info = new Map<number, LayerInfo>();
  private readonly byName = new Map<string, LayerInfo>();
  private readonly base: string;
  private readonly manifest: LayerManifest;
  private readonly aniso: number;
  private readonly start: number;
  private active: TextureSet;
  private next: TextureSet | null = null;
  private wanted = new Set<number>();
  private queue: { set: TextureSet; layer: number; a: ImageBitmap; n: ImageBitmap }[] = [];
  private loading = new Set<string>();
  /** file -> how often it did not come; until it does, its surfaces keep the plain colour */
  private failed = new Map<string, number>();
  private fades = new Map<number, number>();
  private readonly wake: () => void;
  private dead = false;
  /** this browser needs the fallback files */
  private old = false;
  /** the largest set worth trying: less after sharper files did not come or the graphics memory ran out */
  private limit = Infinity;

  constructor(renderer: WebGLRenderer, manifest: LayerManifest, base: string, wake: () => void) {
    this.manifest = manifest;
    this.base = base;
    this.wake = wake;
    this.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    for (const l of manifest.layers) {
      this.info.set(l.id, l);
      this.byName.set(l.name, l);
    }
    this.start = manifest.sizes[0] ?? 4;
    this.active = new TextureSet(4, 1, 1); // the real one is made when the first house says how many layers it needs
    this.uniforms = {
      uTexA: { value: this.active.colour },
      uTexN: { value: this.active.normal },
      uTexSize: { value: this.active.size },
      uL0: { value: Array.from({ length: MAX_LAYERS }, () => new Vector4(1, 0, 1, 1)) },
      uL1: { value: Array.from({ length: MAX_LAYERS }, () => new Vector4(0.1, 1, 0, 0)) },
      uL2: { value: Array.from({ length: MAX_LAYERS }, () => new Vector4(0, 1, 0, 1)) },
      uDepth: { value: new Array<number>(MAX_LAYERS).fill(0) },
    };
    for (const l of manifest.layers) {
      this.uniforms.uL0.value[l.id].set(l.name === 'leaf' ? 1 : 1 / l.tile, 0, l.gain, l.snow);
      this.uniforms.uL1.value[l.id].set(
        l.gloss,
        l.normal * RELIEF,
        0,
        l.name === 'leaf' || l.name === 'kilim' ? 1 : -(SHUFFLE[l.name] ?? 0),
      );
      this.uniforms.uDepth.value[l.id] = DEPTH[l.name] ?? 0;
    }
  }
  /** the grain shows as soon as the scan it comes from is there */
  private grain(): void {
    for (const l of this.info.values()) {
      const g = GRAIN[l.name],
        from = g && this.byName.get(g[0]),
        to = this.uniforms.uL2.value[l.id];
      if (!g || !from) continue;
      const fade = this.uniforms.uL1.value[from.id].z;
      to.set(this.uniforms.uL0.value[from.id].y, l.tile / g[1], fade * g[2], from.gain);
    }
  }
  /** real average colour of a scan */
  tint(id: number): string {
    return this.info.get(id)?.tint ?? '#b0a898';
  }

  /** layers the current model uses; anything else may lose its slot */
  need(ids: Iterable<number>): void {
    this.wanted = new Set([...ids].filter(i => this.info.has(i)));
    for (const i of [...this.wanted]) {
      const from = this.byName.get(GRAIN[this.info.get(i)!.name]?.[0] ?? '');
      if (from) this.wanted.add(from.id);
    }
    const room = this.next ?? this.active,
      first = this.active.size < this.start;
    if (first || room.slots.length < this.wanted.size) {
      const set = this.room(Math.max(this.start, room.size), Math.max(first ? FIRST : 12, this.wanted.size + 3));
      this.next?.dispose();
      this.next = null;
      if (first) this.use(set);
      else this.next = set;
    }
    this.fill(this.active);
    if (this.next) this.fill(this.next);
  }
  private use(set: TextureSet): void {
    this.active.dispose();
    this.active = set;
    this.uniforms.uTexA.value = set.colour;
    this.uniforms.uTexN.value = set.normal;
    this.uniforms.uTexSize.value = set.relief;
  }
  private room(size: number, slots: number): TextureSet {
    return new TextureSet(size, slots, this.aniso, Math.min(size, Math.max(...this.manifest.sizes)));
  }
  /** size of the finest colours, 0 = there are none (any more) */
  get fine(): number {
    const f = this.manifest.fine ?? 0;
    return f <= this.limit ? f : 0;
  }
  /** sharper textures: loads the whole set in the background and swaps when it is complete */
  sharpen(size: number): void {
    if (this.dead || this.old || size <= this.active.size || size > this.limit || this.next) return;
    // the first set comes first: it is there sooner, and it shows whether this browser reads the format
    if (this.active.size < this.start || !this.complete) return;
    if (size !== this.manifest.fine && !this.manifest.sizes.includes(size)) return;
    this.next = this.room(size, Math.max(12, this.wanted.size + 1));
    this.fill(this.next);
  }
  get size(): number {
    return this.active.size;
  }
  /** pictures are here that the graphics card does not have yet */
  get busy(): boolean {
    return this.queue.length > 0;
  }
  /** nothing left to load for the current model */
  get complete(): boolean {
    return (
      [...this.wanted].every(i => this.active.ready.has(i) || this.failed.has(`${this.active.size}/${i}`)) &&
      !this.fades.size
    );
  }

  private fill(set: TextureSet): void {
    for (const id of this.wanted) {
      if (set.slots.includes(id)) {
        if ((this.failed.get(`${set.size}/${id}`) ?? 0) > RETRY_MS.length) void this.load(set, id);
        continue;
      }
      let s = set.slots.indexOf(-1);
      if (s < 0) s = set.slots.findIndex(l => !this.wanted.has(l));
      if (s < 0) continue; // a bigger set is on its way
      const old = set.slots[s];
      if (old >= 0) {
        set.ready.delete(old);
        if (set === this.active) this.uniforms.uL1.value[old].z = 0;
      }
      set.slots[s] = id;
      void this.load(set, id);
    }
  }
  private async load(set: TextureSet, id: number): Promise<void> {
    const key = `${set.size}/${id}`,
      job = `${set.colour.id}/${id}`,
      l = this.info.get(id)!;
    if (this.loading.has(job)) return;
    this.loading.add(job);
    try {
      const pair = () =>
        Promise.all(
          ['a', 'n'].map(k =>
            bitmap(
              fileUrl(
                this.base,
                'tex',
                `${k === 'a' ? set.size : set.relief}/${l.name}_${k}.${this.old ? this.manifest.fallback : this.manifest.ext}`,
              ),
            ),
          ),
        );
      const [a, n] = await pair().catch(e => {
        // the file came but could not be read: an old browser
        if (!this.manifest.fallback || !(e instanceof DOMException) || set.size !== this.start) throw e;
        this.old = true;
        this.giveUp(); // sharper files come in the new format only
        return pair();
      });
      if (this.dead) return;
      this.failed.delete(key);
      this.queue.push({ set, layer: id, a, n });
    } catch (e) {
      const times = (this.failed.get(key) ?? 0) + 1;
      this.failed.set(key, times);
      if (times === 1 && !(this.old && set.size > this.start)) console.warn('texture missing:', l.name, e);
      if (times > RETRY_MS.length && set === this.next) this.giveUp();
      else if (times <= RETRY_MS.length)
        setTimeout(
          () => {
            const used = (set === this.active || set === this.next) && set.slots.includes(id);
            if (used && !this.dead && !set.ready.has(id)) void this.load(set, id);
          },
          RETRY_MS[times - 1],
        );
    } finally {
      this.loading.delete(job);
      this.wake();
    }
  }

  /** the sharper set will never be complete: the present one stays */
  private giveUp(): void {
    if (!this.next || this.next.size <= this.active.size) return;
    this.limit = this.next.size - 1;
    this.next.dispose();
    this.next = null;
  }

  /** call once per frame before drawing. true = the picture changes, draw again */
  update(renderer: WebGLRenderer, dt: number): boolean {
    let changed = false;
    if (this.queue.length) {
      const jobs = this.queue.splice(0, 4),
        last = new Map<TextureSet, number>();
      jobs.forEach((j, i) => last.set(j.set, i));
      jobs.forEach((j, i) => {
        const slot = j.set.slots.indexOf(j.layer);
        if (slot >= 0) {
          for (const [img, dst] of [
            [j.a, j.set.colour],
            [j.n, j.set.normal],
          ] as const) {
            const src = new Texture(img);
            src.flipY = false;
            dst.flipY = false;
            dst.mipmapsAutoUpdate = last.get(j.set) === i; // one mip chain per batch
            renderer.copyTextureToTexture(src, dst, null, new Vector3(0, 0, slot));
          }
          j.set.ready.add(j.layer);
          if (j.set === this.active) {
            this.uniforms.uL0.value[j.layer].y = slot;
            this.fades.set(j.layer, 0);
          }
        }
        j.a.close();
        j.n.close();
      });
      changed = true;
    }
    const nx = this.next;
    if (
      nx &&
      !this.queue.length &&
      // more room may open with a gap, sharper pictures only when all are there
      [...this.wanted].every(
        i => nx.ready.has(i) || (nx.size === this.active.size && this.failed.has(`${nx.size}/${i}`)),
      )
    ) {
      this.use(nx);
      this.next = null;
      for (const i of this.info.keys()) this.uniforms.uL1.value[i].z = 0;
      nx.slots.forEach((l, s) => {
        if (l >= 0 && nx.ready.has(l)) {
          this.uniforms.uL0.value[l].y = s;
          this.uniforms.uL1.value[l].z = 1;
        }
      });
      this.fades.clear();
      changed = true;
    }
    for (const [id, t] of this.fades) {
      const v = Math.min(1, t + dt / FADE_MS);
      this.uniforms.uL1.value[id].z = v * v * (3 - 2 * v);
      if (v >= 1) this.fades.delete(id);
      else this.fades.set(id, v);
      changed = true;
    }
    if (changed) this.grain();
    return changed || this.queue.length > 0;
  }

  /** uploaded bitmaps are not kept, so a restored context starts from the (cached) files again */
  restore(): void {
    this.next?.dispose();
    this.next = null;
    this.queue = [];
    this.fades.clear();
    if (this.active.size > Math.max(...this.manifest.sizes)) {
      // perhaps the finest colours were too much for this device
      this.limit = this.active.size - 1;
      this.use(this.room(this.start, this.active.slots.length));
      for (const l of this.info.keys()) this.uniforms.uL1.value[l].z = 0;
      this.fill(this.active);
      return;
    }
    const a = this.active;
    a.ready.clear();
    a.colour.needsUpdate = a.normal.needsUpdate = true;
    for (const id of a.slots)
      if (id >= 0) {
        this.uniforms.uL1.value[id].z = 0;
        void this.load(a, id);
      }
  }
  dispose(): void {
    this.dead = true;
    this.active.dispose();
    this.next?.dispose();
  }
}
