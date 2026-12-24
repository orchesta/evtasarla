import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Box, EdgeKind, OutlineEdge } from '../../app/core/geo/roof.ts';
import { buildRoof, tileColumns, wallTopProfile } from '../../app/core/geo/roof.ts';
import { B, checkRoof, inOutline, rng, types } from './helpers.ts';

const hip = (cells: Box[], eave = 0.9, extra = {}) => buildRoof({ cells, eave, pitch: 0.5, ...extra });
const gableOn =
  (...ends: [OutlineEdge['side'], number][]) =>
  (e: OutlineEdge): EdgeKind =>
    ends.some(([s, l]) => e.side === s && Math.abs(e.line - l) < 1e-6) ? 'gable' : 'eave';

const allEave: [string, Box[], number][] = [
  ['rectangle', [B(0, 0, 9, 6)], 0.9],
  ['square (pyramid)', [B(0, 0, 6, 6)], 0.9],
  ['L', [B(0, 0, 8, 6), B(0, 6, 3, 9)], 0.9],
  ['T', [B(0, 0, 12, 5), B(4, 5, 8, 10)], 0.9],
  ['U', [B(0, 0, 12, 4), B(0, 4, 4, 9), B(8, 4, 12, 9)], 0.6],
  ['plus', [B(4, 0, 8, 4), B(0, 4, 12, 8), B(4, 8, 8, 12)], 0.9],
  ['notch wider than the eaves', [B(0, 0, 4, 6), B(4, 2, 7, 6), B(7, 0, 11, 6)], 0.9],
  ['notch narrower than twice the eave (outline self-overlap)', [B(0, 0, 4, 6), B(4, 2, 5, 6), B(5, 0, 9, 6)], 0.9],
  ['bay 0.5 m deep', [B(0, 0, 9, 6), B(3, 6, 6, 6.5)], 0.9],
  ['bay 1.0 m deep, big eave', [B(0, 0, 9, 6), B(3, 6, 6, 7)], 1.5],
  ['courtyard hole', [B(0, 0, 14, 4), B(0, 4, 4, 9), B(10, 4, 14, 9), B(0, 9, 14, 13)], 0.9],
  ['hole smaller than the eaves (closes)', [B(0, 0, 9, 4), B(0, 4, 4, 5.5), B(5, 4, 9, 5.5), B(0, 5.5, 9, 9)], 0.9],
  ['rooms touching at a corner', [B(0, 0, 4, 4), B(4, 4, 8, 8)], 0.6],
  ['two components, small gap (eaves merge)', [B(0, 0, 4, 5), B(5, 0, 9, 4)], 0.9],
  ['two separate components', [B(0, 0, 4, 5), B(10, 0, 14, 4)], 0.9],
  ['one cell wide wing', [B(0, 0, 6, 4), B(6, 1, 10, 1.5)], 0.6],
  ['stair-step outline', [B(0, 0, 3, 3), B(3, 1, 6, 5), B(6, 2.5, 9, 8)], 0.9],
  ['eave 0.55 off the lattice', [B(0, 0, 7, 5), B(2, 5, 4.5, 8)], 0.55],
];
for (const [name, cells, eave] of allEave) test(`hip: ${name}`, () => checkRoof(hip(cells, eave), { allEave: true }));

test('rectangle has 4 faces, 4 hips, 1 ridge; ridge height = pitch * (half width)', () => {
  const r = hip([B(0, 0, 9, 6)]);
  assert.equal(r.faces.length, 4);
  assert.deepEqual(types(r), { hip: 4, ridge: 1 });
  assert.ok(Math.abs(r.y(4.5, 3) - 0.5 * 3) < 1e-9);
  assert.ok(Math.abs(r.y(0, 0)) < 1e-9, 'wall corner sits on the plate');
});
test('L has one valley', () => assert.equal(types(hip([B(0, 0, 8, 6), B(0, 6, 3, 9)])).valley, 1));

test('gables on the short ends: ridge runs to the gable, triangle profile', () => {
  const r = hip([B(0, 0, 9, 6)], 0.9, { gableOver: 0.35, kindOf: gableOn([1, 9], [3, 0]) });
  checkRoof(r);
  assert.equal(r.faces.length, 2);
  assert.deepEqual(types(r), { ridge: 1 });
  const p = wallTopProfile(r, [9.15, -0.15], [9.15, 6.15]);
  const top = Math.max(...p.map(q => q.y));
  assert.ok(Math.abs(top - 0.5 * 3) < 1e-6, `gable height ${top}`);
});
test('uc omuz: three slopes and one gable', () => {
  const r = hip([B(0, 0, 9, 6)], 0.9, { kindOf: gableOn([1, 9]) });
  checkRoof(r);
  assert.equal(r.faces.length, 3);
});
test('gables on both ends of an L', () => {
  const r = hip([B(0, 0, 9, 5), B(0, 5, 4, 10)], 0.7, { kindOf: gableOn([1, 9], [2, 10]) });
  checkRoof(r);
  assert.equal(types(r).valley, 1);
});
test('gables on a U', () =>
  checkRoof(hip([B(0, 0, 12, 4), B(0, 4, 4, 9), B(8, 4, 12, 9)], 0.6, { kindOf: gableOn([2, 9]) })));
test('pediment over a bay makes a cross gable with two valleys', () => {
  const r = hip([B(0, 0, 10, 6), B(3.5, 6, 6.5, 6.5)], 0.9, {
    gableOver: 0.4,
    pediments: [{ side: 2, line: 6.5, from: 3.5, to: 6.5 }],
  });
  checkRoof(r);
  assert.equal(types(r).valley, 2);
  assert.ok(Math.abs(r.y(5, 6.5) - 0.5 * 1.5) < 1e-6, `pediment peak = pitch * half facade width: ${r.y(5, 6.5)}`);
});
test('lean-to against a higher storey: single slope rising to the wall', () => {
  const r = buildRoof({ cells: [B(0, 4, 10, 6)], blocked: [B(0, 0, 10, 4)], eave: 0.9, pitch: 0.5 });
  checkRoof(r);
  assert.ok(r.y(5, 4.01) > r.y(5, 6));
  assert.ok(r.outline.some(e => e.kind === 'wall'));
  assert.ok(!inOutline(r, 5, 3.9), 'never enters the higher storey');
});
test('lean-to wrapping the outside corner of a higher storey', () => {
  const r = buildRoof({ cells: [B(0, 0, 8, 8)], blocked: [B(0, 0, 5, 5)], eave: 0.9, pitch: 0.4 });
  checkRoof(r);
});
test('ring of roof around a higher storey in the middle', () =>
  checkRoof(buildRoof({ cells: [B(0, 0, 10, 10)], blocked: [B(3, 3, 7, 7)], eave: 0.6, pitch: 0.5 })));
test('all four edges gable is reported, not crashed', () => {
  const r = hip([B(0, 0, 5, 5)], 0.9, { kindOf: () => 'gable' });
  assert.ok(r.uncovered > 1);
});
test('per half-metre cell boxes give the same roof as big rectangles', () => {
  const cells: Box[] = [];
  for (let x = 0; x < 9; x += 0.5) for (let z = 0; z < 6; z += 0.5) cells.push(B(x, z, x + 0.5, z + 0.5));
  const r = hip(cells);
  assert.equal(r.faces.length, 4);
  checkRoof(r, { allEave: true, samples: 300 });
});
test('tile columns cover each face area', () => {
  const r = hip([B(0, 0, 8, 6), B(0, 6, 3, 9)]);
  const a = tileColumns(r, 0.22).reduce((s, c) => s + (c.s1 - c.s0) * 0.22, 0);
  const want = r.faces.reduce((s, f) => s + f.area, 0);
  assert.ok(Math.abs(a - want) / want < 0.02, `${a} vs ${want}`);
});

function randomCells(seed: number): Box[] {
  const rnd = rng(seed),
    out: Box[] = [];
  const n = 2 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) {
    const x = Math.floor(rnd() * 12) / 2,
      z = Math.floor(rnd() * 12) / 2;
    out.push(B(x, z, x + 1 + Math.floor(rnd() * 10) / 2, z + 1 + Math.floor(rnd() * 10) / 2));
  }
  return out;
}
test('fuzz: 200 random hip roofs equal the oracle and are watertight', () => {
  for (let s = 1; s <= 200; s++) {
    try {
      checkRoof(hip(randomCells(s), [0.5, 0.6, 0.9, 1.2, 1.5][s % 5]), { allEave: true, samples: 150 });
    } catch (e) {
      throw new Error(`seed ${s}: ${(e as Error).message}`);
    }
  }
});
test('fuzz: 300 random lean-to / gable mixes stay watertight and continuous', () => {
  const bad: string[] = [];
  for (let s = 1; s <= 300; s++) {
    const rnd = rng(s * 977),
      cells = randomCells(s);
    const cx = Math.floor(rnd() * 8),
      cz = Math.floor(rnd() * 8);
    const blocked = s % 2 ? [B(cx / 2, cz / 2, cx / 2 + 2.5, cz / 2 + 2)] : [];
    const r = buildRoof({
      cells,
      blocked,
      eave: 0.9,
      pitch: 0.5,
      kindOf: e => (s % 3 === 0 && (e.side === 1 || e.side === 3) && e.to - e.from <= 2.5 ? 'gable' : 'eave'),
    });
    if (!r.outline.length || r.uncovered > 1e-6) continue;
    try {
      checkRoof(r, { samples: 100 });
    } catch (e) {
      bad.push(`seed ${s}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.deepEqual(bad, []);
});
