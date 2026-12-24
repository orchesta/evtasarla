// Shared state of one build: the context, helpers for repeatable randomness, and the looks of single rooms or faces.
import type { BuildContext, KitPlacement, Mat, PickKind, PickProxy, StoreySpec } from '../contracts.ts';
import type { FinishId, LayerName } from '../model.ts';
import { LAYER } from '../model.ts';
import { resolveSpec } from '../spec.ts';
import type { V3 } from './mesh.ts';
import { random, SurfaceWriter } from './mesh.ts';

export interface Sink {
  s: SurfaceWriter;
  kit: KitPlacement[];
  picks: PickProxy[];
}
export const sink = (vertices = 8192): Sink => ({ s: new SurfaceWriter(vertices), kit: [], picks: [] });

/** depth of the floor construction between two storeys that shows from outside, m */
export const FLOOR = 0.2;
/** height of the beam over the posts of an open room */
export const BEAM = 0.2;

export const mat = (layer: LayerName, tint: string, flags?: number): Mat =>
  flags ? { layer: LAYER[layer], tint, flags } : { layer: LAYER[layer], tint };

export const MASONRY = new Set<number>([
  LAYER.rubble,
  LAYER.rubble_lime,
  LAYER.rubble_dark,
  LAYER.ashlar,
  LAYER.basalt,
  LAYER.cobble,
  LAYER.flagstone,
  LAYER.basalt_paving,
  LAYER.adobe,
  LAYER.brick,
]);
/** the same stone as one block: natural surface without the joints of a masonry picture */
export const plain = (m: Mat): Mat => (MASONRY.has(m.layer) ? { layer: LAYER.rock, tint: m.tint } : m);

export class BuildEnv {
  readonly c: BuildContext;
  readonly hi: boolean;
  readonly seed: number;
  /** plain timber for what costs most as kit parts (rails, fences, shutters, brackets) and longer tiles: detail low, or a house too big for high */
  readonly lean: boolean;
  /** half-round tiles that stay round from close by */
  readonly round: boolean;
  private readonly looks = new Map<string, StoreySpec>();
  constructor(c: BuildContext, thrift = false) {
    this.c = c;
    this.hi = c.detail !== 'low';
    this.lean = thrift || !this.hi;
    this.round = c.detail === 'fine' && !thrift;
    this.seed = c.house.seed | 0;
  }
  /** a generator that depends only on the place, so an edit elsewhere never changes this spot */
  rng(...key: number[]): () => number {
    let h = this.seed ^ 0x9e3779b1;
    for (const k of key) {
      h = Math.imul(h ^ (Math.round(k) | 0), 0x85ebca6b);
      h ^= h >>> 13;
    }
    return random(h);
  }
  chance(...key: number[]): number {
    return this.rng(...key)();
  }
  /** look of a storey, or of one room or face that has its own material */
  look(storey: number, finish?: FinishId | null): StoreySpec {
    const own = this.c.spec.storeys[storey];
    if (!finish || finish === own.finish) return own;
    const key = `${storey}:${finish}`;
    let s = this.looks.get(key);
    if (!s) {
      const h = this.c.house;
      s = resolveSpec({ ...h, floors: h.floors.map((f, i) => (i === storey ? { ...f, finish } : f)) }).storeys[storey];
      this.looks.set(key, s);
    }
    return s;
  }
  stage(storey: number): number {
    return storey ? 3 : 1;
  }
}

type PickMore = Pick<PickProxy, 'room' | 'side' | 'index' | 'only' | 'inside'>;
/** quads (4 corners each, counter-clockwise from the front) -> something the user can tap */
export function pickQuads(
  kind: PickKind,
  storey: number,
  quads: readonly (readonly V3[])[],
  more: PickMore = {},
): PickProxy {
  const tris = new Float32Array(quads.length * 18),
    min: V3 = [Infinity, Infinity, Infinity],
    max: V3 = [-Infinity, -Infinity, -Infinity];
  const lo = min as unknown as number[],
    hi = max as unknown as number[];
  let k = 0;
  for (const q of quads)
    for (const i of [0, 1, 2, 0, 2, 3])
      for (let a = 0; a < 3; a++) {
        const v = q[i][a];
        tris[k++] = v;
        if (v < lo[a]) lo[a] = v;
        if (v > hi[a]) hi[a] = v;
      }
  return { kind, storey, ...more, tris, box: { min: [...min], max: [...max] } };
}
export function pickBox(
  kind: PickKind,
  storey: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  more: PickMore = {},
): PickProxy {
  const a: V3 = [x0, y0, z0],
    b: V3 = [x1, y0, z0],
    c: V3 = [x1, y0, z1],
    d: V3 = [x0, y0, z1],
    e: V3 = [x0, y1, z0],
    f: V3 = [x1, y1, z0],
    g: V3 = [x1, y1, z1],
    h: V3 = [x0, y1, z1];
  return pickQuads(
    kind,
    storey,
    [
      [d, c, g, h],
      [c, b, f, g],
      [b, a, e, f],
      [a, d, h, e],
      [h, g, f, e],
    ],
    more,
  );
}
