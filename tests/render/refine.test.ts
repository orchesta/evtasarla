import { readdirSync, readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { decodePart, type PartGeometry } from '../../app/render/kitfile.ts';
import { refine } from '../../app/render/refine.ts';

const dir = new URL('../../public/kit/', import.meta.url);
const part = (id: string) =>
  decodePart(new Uint8Array(inflateRawSync(readFileSync(new URL(`${id}.bin`, dir)).subarray(4))));

/** edges of the shape that belong to one triangle only: holes, or the open ends it always had (m) */
function open(p: PartGeometry): number {
  const seen = new Map<string, number>(),
    at = (i: number) => [0, 1, 2].map(c => Math.round(p.position[i * 3 + c] * 5000)).join();
  for (let t = 0; t < p.index.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [at(p.index[t + k]), at(p.index[t + ((k + 1) % 3)])].sort();
      if (a !== b) seen.set(`${a}|${b}`, (seen.get(`${a}|${b}`) ?? 0) + 1);
    }
  let sum = 0;
  for (const [k, n] of seen)
    if (n === 1) {
      const [a, b] = k.split('|').map(s => s.split(',').map(Number));
      sum += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 5000;
    }
  return sum;
}
/** a tube around y with six sides, closed by two flat ends */
function drum(): PartGeometry {
  const P: number[] = [],
    N: number[] = [],
    I: number[] = [],
    n = 6;
  const at = (k: number, y: number, up: number) => {
    const a = (k * 2 * Math.PI) / n,
      c = Math.cos(a),
      s = Math.sin(a);
    P.push(c, y, s);
    N.push(...(up ? [0, up * 127, 0, 0] : [Math.round(c * 127), 0, Math.round(s * 127), 0]));
    return P.length / 3 - 1;
  };
  const low = Array.from({ length: n }, (_, k) => at(k, 0, 0)),
    high = Array.from({ length: n }, (_, k) => at(k, 1, 0)),
    lid = Array.from({ length: n }, (_, k) => at(k, 1, 1)),
    foot = Array.from({ length: n }, (_, k) => at(k, 0, -1));
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    I.push(low[k], high[k], high[j], low[k], high[j], low[j]);
    if (k && k < n - 1) I.push(lid[0], lid[k + 1], lid[k], foot[0], foot[k], foot[k + 1]);
  }
  const v = P.length / 3;
  return {
    id: 'drum',
    position: new Float32Array(P),
    normal: new Int8Array(N),
    aUv: new Float32Array(v * 2),
    color: new Uint8Array(v * 4),
    aData: new Uint8Array(v * 4),
    index: new Uint16Array(I),
    min: [-1, 0, -1],
    max: [1, 1, 1],
  };
}

test('a six-sided drum becomes round, its rim too, and stays closed', () => {
  const p = drum(),
    q = refine(p, 2);
  expect(open(p)).toBe(0);
  expect(open(q)).toBeCloseTo(0, 6);
  const rim = new Set<string>();
  for (let i = 0; i < q.position.length; i += 3) {
    const [x, y, z] = q.position.subarray(i, i + 3);
    if (y !== 1) continue;
    const r = Math.hypot(x, z);
    if (r > 0.9) {
      expect(r).toBeCloseTo(1, 1);
      rim.add(`${x.toFixed(3)} ${z.toFixed(3)}`);
    }
  }
  expect(rim.size).toBe(24);
});

test('zero times is the part itself, straight parts stay as they are', () => {
  const p = drum();
  expect(refine(p, 0)).toBe(p);
  expect(refine(p, -1)).toBe(p);
});

describe('every kit part', () => {
  const ids = readdirSync(dir)
    .filter(f => f.endsWith('.bin'))
    .map(f => f.slice(0, -4));
  test('keeps its size, gains no holes and stays small enough', () => {
    const wrong: string[] = [];
    for (const id of ids) {
      const p = part(id),
        q = refine(p, 1);
      let over = 0;
      for (let i = 0; i < q.position.length; i++) {
        const c = i % 3;
        over = Math.max(over, q.position[i] - p.max[c], p.min[c] - q.position[i]);
      }
      if (over > 0.02) wrong.push(`${id} grows by ${over.toFixed(3)} m`);
      // open ends may get a little longer because they are round now
      if (open(q) > open(p) * 1.12 + 0.02) wrong.push(`${id} opens: ${open(p).toFixed(2)} -> ${open(q).toFixed(2)} m`);
    }
    expect(wrong).toEqual([]);
  });
});
