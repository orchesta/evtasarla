import type { WebGLRenderer } from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LAYER } from '../../app/core/model.ts';
import layers from '../../app/data/layers.json' with { type: 'json' };
import { type LayerManifest, TextureLibrary } from '../../app/render/textures.ts';

const renderer = {
  capabilities: { getMaxAnisotropy: () => 8 },
  copyTextureToTexture: () => {},
} as unknown as WebGLRenderer;
const manifest = layers as unknown as LayerManifest;
const WALLS = [LAYER.rubble, LAYER.lime, LAYER.leaf];
let asked: string[];
/** which files arrive and can be read */
let good: (url: string) => boolean;

beforeEach(() => {
  asked = [];
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    return { ok: true, blob: async () => url };
  });
  vi.stubGlobal('createImageBitmap', async (url: string) => {
    if (!good(url)) throw new DOMException('Cannot decode', 'InvalidStateError');
    return { close() {}, width: 4, height: 4 };
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function run(tex: TextureLibrary, ms: number) {
  for (let t = 0; t < ms; t += 100) {
    await vi.advanceTimersByTimeAsync(100);
    tex.update(renderer, 100);
  }
}
const shown = (tex: TextureLibrary) => WALLS.every(l => tex.uniforms.uL1.value[l].z === 1);

test('step by step sharper; the finest step brings colours only', async () => {
  good = () => true;
  const tex = new TextureLibrary(renderer, manifest, '/', () => {});
  tex.need(WALLS);
  await run(tex, 1000);
  expect([tex.size, shown(tex)]).toEqual([512, true]);
  tex.sharpen(1024);
  await run(tex, 1000);
  expect([tex.size, shown(tex)]).toEqual([1024, true]);
  expect(tex.fine).toBe(2048);
  tex.sharpen(tex.fine);
  await run(tex, 1000);
  expect([tex.size, shown(tex)]).toEqual([2048, true]);
  expect(tex.uniforms.uTexSize.value).toBe(1024); // of the normal maps, which hold the cut-out of the leaves
  expect(asked.filter(u => u.includes('/2048/') && u.includes('_n.'))).toEqual([]);
  // the graphics memory ran out: back to the start, and not that far again
  tex.restore();
  await run(tex, 1000);
  expect([tex.size, tex.fine, shown(tex)]).toEqual([512, 0, true]);
});

test('kit parts that come after the walls do not have everything loaded twice', async () => {
  good = () => true;
  const tex = new TextureLibrary(renderer, manifest, '/', () => {}),
    all = manifest.layers.slice(0, 18).map(l => l.id);
  tex.need(all.slice(0, 11));
  await vi.advanceTimersByTimeAsync(0);
  tex.need(all);
  await run(tex, 1500);
  expect(tex.complete).toBe(true);
  expect(asked.length).toBe(new Set(asked).size);
});

test('a browser that cannot read the sharp files keeps the plain ones', async () => {
  good = url => url.includes('.webp');
  const tex = new TextureLibrary(renderer, manifest, '/', () => {});
  tex.sharpen(1024); // the viewer asks in every frame, also before there is a house
  tex.need(WALLS);
  for (let i = 0; i < 40; i++) {
    tex.sharpen(1024);
    await run(tex, 1000);
  }
  expect([tex.size, shown(tex)]).toEqual([512, true]);
});

test('sharp files that never come do not blank the house', async () => {
  good = url => !url.includes('/1024/');
  const tex = new TextureLibrary(renderer, manifest, '/', () => {});
  tex.need(WALLS);
  await run(tex, 1000);
  tex.sharpen(1024);
  await run(tex, 70_000);
  expect([tex.size, shown(tex)]).toEqual([512, true]);
  const before = asked.length;
  tex.sharpen(1024);
  await run(tex, 5000);
  expect(asked.length).toBe(before);
});
