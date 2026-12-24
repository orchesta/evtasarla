import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { FLAG } from '../../app/core/model.ts';
import { FIRES, withoutFlames } from '../../app/render/fx.ts';
import { decodePart } from '../../app/render/kitfile.ts';

const part = (id: string) =>
  decodePart(
    new Uint8Array(inflateRawSync(readFileSync(new URL(`../../public/kit/${id}.bin`, import.meta.url)).subarray(4))),
  );
const glow = (p: ReturnType<typeof part>) => [...p.index].filter(v => p.aData[v * 4 + 1] & FLAG.emissive);

test.each(Object.keys(FIRES))('%s: the modelled flames go, the embers and everything else stay', id => {
  const p = part(id),
    q = withoutFlames(p),
    { at, wide } = FIRES[id];
  expect(q.index.length).toBeLessThan(p.index.length);
  expect(p.index.length - q.index.length).toBe(glow(p).length - glow(q).length);
  expect(glow(q).length).toBeGreaterThan(0);
  // the fire burns where the tongues were
  const gone = glow(p).filter(v => !glow(q).includes(v)),
    mean = (c: number) => gone.reduce((s, v) => s + p.position[v * 3 + c], 0) / gone.length;
  expect(Math.hypot(mean(0) - at[0], mean(2) - at[2])).toBeLessThan(wide);
  expect(Math.min(...gone.map(v => p.position[v * 3 + 1]))).toBeCloseTo(at[1], 1);
});

test('parts without a fire stay as they are', () => {
  const p = part('crt_well');
  expect(withoutFlames(p)).toBe(p);
});
