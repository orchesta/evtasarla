// The page the pictures are taken on (driven by make.ts): one real viewer, and what turns its renders into files.

import type { Box3, BuiltModel, CameraPose, PickKind, PickProxy, PictureOptions } from '../../app/core/contracts.ts';
import type { Env } from '../../app/core/model.ts';
import { fit } from '../../app/render/camera.ts';
import { createViewer } from '../../app/render/viewer.ts';
import { cardIds, makeCard } from './cards.ts';
import { houseIds, makeHouse, makeOg, makeStyle, styleIds } from './posters.ts';

/** a finished file: path under public/ and its bytes */
export interface Out {
  path: string;
  data: string;
}
export const viewer = await createViewer({ canvas: document.getElementById('c') as HTMLCanvasElement, level: 'high' });
const debug = (
  viewer as unknown as {
    debug: { tex: { uniforms: { uTexSize: { value: number } }; complete: boolean; sharpen(n: number): void } };
  }
).debug;
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** puts a house on the table and waits until its parts and sharp textures are in */
export async function load(model: BuiltModel, env: Env): Promise<void> {
  viewer.setEnv(env);
  let off = () => {};
  const shown = new Promise<void>(r => {
    off = viewer.on('sharp', () => r());
  });
  viewer.setModel(model);
  await Promise.race([shown, sleep(15000)]);
  off();
  debug.tex.sharpen(1024);
  for (let i = 0; i < 300 && !(debug.tex.uniforms.uTexSize.value >= 1024 && debug.tex.complete); i++) {
    viewer.resize();
    await sleep(50);
  }
}

/** a render of the loaded house; `pose.radius` is half the shorter side of the picture in metres at the target */
export async function render(
  width: number,
  height: number,
  pose: CameraPose,
  env: Env,
  more: Partial<PictureOptions> = {},
): Promise<ImageBitmap> {
  const blob = await viewer.picture({
    width,
    height,
    view: pose,
    env,
    safe: { x: 0, y: 0, w: 1, h: 1 },
    type: 'image/png',
    ...more,
  });
  return createImageBitmap(blob);
}
/** the closest pose that keeps the whole box inside a picture of this shape */
export const frame = (box: Box3, az: number, el: number, width: number, height: number, margin = 1.06): CameraPose =>
  fit(box, az, el, width, height, height, margin);
export const at = (target: [number, number, number], radius: number, az: number, el: number): CameraPose => ({
  target,
  radius,
  az,
  el,
});

export function union(boxes: Box3[]): Box3 {
  const out: Box3 = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const b of boxes)
    for (let i = 0; i < 3; i++) {
      out.min[i] = Math.min(out.min[i], b.min[i]);
      out.max[i] = Math.max(out.max[i], b.max[i]);
    }
  return out;
}
export const centre = (b: Box3): [number, number, number] => [
  (b.min[0] + b.max[0]) / 2,
  (b.min[1] + b.max[1]) / 2,
  (b.min[2] + b.max[2]) / 2,
];
export const picks = (m: BuiltModel, kind: PickKind, keep: (p: PickProxy) => boolean = () => true) =>
  m.picks.filter(p => p.kind === kind && keep(p));
/** the pick of this kind nearest to a point */
export function nearest(list: PickProxy[], to: [number, number, number]): PickProxy {
  const d = (p: PickProxy) => Math.hypot(...centre(p.box).map((v, i) => v - to[i]));
  if (!list.length) throw new Error('nothing to look at');
  return list.reduce((a, b) => (d(b) < d(a) ? b : a));
}
export function canvas(width: number, height: number, background?: string) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  if (background) {
    g.fillStyle = background;
    g.fillRect(0, 0, width, height);
  }
  return { c, g };
}
/** scaled down from a larger render: cleaner edges and less noise to compress */
export function scaled(
  src: CanvasImageSource,
  width: number,
  height: number,
  filter = 'none',
  background?: string,
): HTMLCanvasElement {
  const { c, g } = canvas(width, height, background);
  g.filter = filter;
  g.drawImage(src, 0, 0, width, height);
  return c;
}
/** encodes at the given quality, lower if the file would be larger than the limit */
export async function file(path: string, c: HTMLCanvasElement, quality: number, maxKB: number): Promise<Out> {
  const type = path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  let blob: Blob;
  for (let q = quality; ; q -= 0.05) {
    blob = await new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('encode'))), type, q));
    if (blob.size <= maxKB * 1024 || q < 0.4) break;
  }
  const data = await new Promise<string>(ok => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.readAsDataURL(blob);
  });
  return { path, data };
}

const KINDS = {
  cards: { ids: cardIds, make: makeCard },
  houses: { ids: houseIds, make: makeHouse },
  styles: { ids: styleIds, make: makeStyle },
  og: { ids: () => ['og-default'], make: makeOg },
};
await Promise.all([document.fonts.load('700 40px Sansita'), document.fonts.load('500 27px Asap')]);
Object.assign(window, {
  studio: {
    list: (kind: keyof typeof KINDS) => KINDS[kind].ids(),
    make: (kind: keyof typeof KINDS, id: string) => KINDS[kind].make(id),
  },
});
