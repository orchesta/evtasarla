// Generated and odd houses, split over two files so that they run side by side.
import assert from 'node:assert/strict';
import { buildModel } from '../../app/core/build/index.ts';
import { generateHouse } from '../../app/core/generate.ts';
import type { House } from '../../app/core/model.ts';
import { STYLE_IDS } from '../../app/core/model.ts';
import { oddHouse } from '../geo/odd.ts';
import { checkModel, same } from './checks.ts';

export function generated(from: number, to: number): void {
  for (let i = from; i < to; i++) {
    const h = generateHouse({ seed: 1000 + i * 7919, style: STYLE_IDS[i % STYLE_IDS.length], floors: 1 + (i % 3) });
    run(h, `generated ${i}`, i % 10 === 0);
    // the biggest three storeys are built the thrifty way; a little slack for what even that cannot save
    const n = buildModel(h).stats.triangles;
    assert.ok(n <= 215_000, `generated ${i}: ${n} triangles`);
  }
}
export function odd(from: number, to: number): void {
  for (let seed = from; seed < to; seed++) run(oddHouse(seed), `odd ${seed}`, seed % 10 === 0);
}
function run(h: House, name: string, twice: boolean): void {
  let m: ReturnType<typeof buildModel>;
  const detail = name.endsWith('3') || name.endsWith('7') ? 'low' : 'high';
  try {
    m = buildModel(h, detail);
  } catch (e) {
    throw new Error(`${name}: ${(e as Error).stack}`);
  }
  checkModel(h, m, name);
  if (twice) same(m, buildModel(h, detail), name);
}
