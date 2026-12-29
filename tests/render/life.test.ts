import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import type { WebGLRenderer } from 'three';
import { expect, test } from 'vitest';
import kit from '../../app/data/kit.json' with { type: 'json' };
import layers from '../../app/data/layers.json' with { type: 'json' };
import { WALKERS } from '../../app/render/herd.ts';
import { JOINTS, jointsOf } from '../../app/render/joints.ts';
import { decodePart } from '../../app/render/kitfile.ts';
import { Life } from '../../app/render/life.ts';
import { createUniforms } from '../../app/render/material.ts';
import { type LayerManifest, TextureLibrary } from '../../app/render/textures.ts';

const renderer = { capabilities: { getMaxAnisotropy: () => 8 } } as unknown as WebGLRenderer;
const uniforms = () => createUniforms(new TextureLibrary(renderer, layers as unknown as LayerManifest, '/', () => {}));
const part = (id: string) =>
  decodePart(
    new Uint8Array(inflateRawSync(readFileSync(new URL(`../../public/kit/${id}.bin`, import.meta.url)).subarray(4))),
  );

test.each(Object.keys(JOINTS))('%s: every joint moves its own region, softly', id => {
  expect(Object.keys(kit.parts)).toContain(id);
  const p = part(id),
    j = jointsOf(p)!,
    n = p.position.length / 3,
    joints = JOINTS[id];
  const largest = joints.map(() => 0);
  expect(joints.some(q => q.way === 'step')).toBe(id in WALKERS);
  for (let i = 0; i < n; i++) {
    const a = j.pivot[i * 4 + 3];
    if (!a) continue;
    const k = joints.findIndex(q => q.at.every((v, c) => Math.abs(v - j.pivot[i * 4 + c]) < 1e-6));
    largest[k] = Math.max(largest[k], a);
  }
  joints.forEach((q, k) => {
    expect(largest[k]).toBeGreaterThan(((q.degrees * Math.PI) / 180) * 0.8);
  });
  // whoever stands on the ground keeps the feet still, unless it walks
  if (id.startsWith('anm_'))
    for (let i = 0; i < n; i++)
      if (p.position[i * 3 + 1] < p.max[1] * 0.12 && j.swing[i * 4 + 3] !== 5) expect(j.pivot[i * 4 + 3]).toBe(0);
  // neighbours turn by nearly the same angle: nothing tears
  let worst = 0;
  if (id.startsWith('anm_'))
    for (let i = 0; i < p.index.length; i += 3) {
      const [a, b, c] = p.index.subarray(i, i + 3);
      for (const [v, w] of [
        [a, b],
        [b, c],
      ])
        worst = Math.max(worst, Math.abs(j.pivot[v * 4 + 3] - j.pivot[w * 4 + 3]));
    }
  expect(worst).toBeLessThan(1); // radians; the long neck feathers of the rooster bend most
});

test('parts without joints stay as they are', () => {
  expect(jointsOf(part('crt_bush'))).toBeNull();
});

test('the garden wakes slowly, falls asleep when nobody is there, and wakes again', () => {
  const u = uniforms(),
    life = new Life(u);
  let now = 1000;
  life.redrawn(now, 16);
  const run = (ms: number) => {
    let drawn = 0,
      more = true;
    for (const end = now + ms; now < end && more; now += 16) {
      const s = life.step(now);
      drawn += +s.draw;
      more = s.more;
    }
    return { drawn, more };
  };
  run(300);
  expect(u.uLife.value).toBeGreaterThan(0);
  expect(u.uLife.value).toBeLessThan(0.5);
  const second = run(3000);
  expect(u.uLife.value).toBe(1);
  expect(second.drawn).toBeLessThan(105); // about 30 pictures a second
  // the camera moves: the leaves of the new picture begin at rest, the animals go on
  life.redrawn(now, 16);
  expect([u.uLife.value, u.uSway.value]).toEqual([1, 0]);
  expect(run(60_000).more).toBe(false);
  expect([u.uLife.value, u.uSway.value]).toEqual([0, 0]);
  const slept = u.uTime.value;
  expect(run(1000)).toEqual({ drawn: 0, more: false });
  expect(u.uTime.value).toBe(slept);
  life.rouse(now);
  expect(run(2000).more).toBe(true);
  expect(u.uLife.value).toBe(1);
});

test('where nothing may move the clock stands at the beginning', () => {
  const u = uniforms(),
    life = new Life(u);
  life.redrawn(0, 40);
  expect(u.uTime.value).toBeGreaterThan(0);
  life.redrawn(40, 40, false);
  expect(u.uTime.value).toBe(0);
});

test('it is quiet where a house is designed, but for a look at a find', () => {
  const u = uniforms(),
    life = new Life(u);
  let now = 1000;
  const run = (ms: number) => {
    for (const end = now + ms; now < end; ) life.step((now += 32));
    return u.uLife.value;
  };
  life.glimpse(now, 5000);
  expect(life.able(now + 60_000)).toBe(true); // nothing to end where it is not quiet
  life.quiet(true);
  life.redrawn(now, 16, life.able(now));
  expect([life.able(now), run(3000)]).toEqual([false, 0]);
  life.glimpse(now, 5000);
  life.redrawn(now, 16, life.able(now));
  expect(run(2000)).toBe(1);
  life.rouse(now); // a finger on the house does not make it longer
  expect(run(6000)).toBe(0);
  expect(life.able(now)).toBe(false);
  life.quiet(false);
  life.redrawn(now, 16, life.able(now));
  expect(run(2000)).toBe(1);
});

test('a device that is too slow is left in peace', () => {
  const life = new Life(uniforms());
  life.redrawn(0, 16);
  let now = 0;
  while (life.able(now) && now < 20_000) life.step((now += 95));
  expect(life.able(now)).toBe(false);
  while (now < 25_000 && life.step((now += 95)).more);
  expect(life.step(now + 95)).toEqual({ draw: false, more: false });
});
