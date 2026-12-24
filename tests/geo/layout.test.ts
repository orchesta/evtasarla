import assert from 'node:assert/strict';
import { test } from 'vitest';
import { makeContext } from '../../app/core/context.ts';
import type { BuildContext, Opening } from '../../app/core/contracts.ts';
import { wallPieces } from '../../app/core/geo/openings.ts';
import { STAIR, stairHeightAt } from '../../app/core/geo/stairs.ts';
import type { Pt } from '../../app/core/geo/topology.ts';
import { meshFace } from '../../app/core/geo/walls.ts';
import { planLayout } from '../../app/core/layout.ts';
import type { House, ProblemCode, ReadyHouse } from '../../app/core/model.ts';
import { isOpen, UNIT } from '../../app/core/model.ts';
import { resolveSpec } from '../../app/core/spec.ts';
import houses from '../../app/data/houses.json' with { type: 'json' };
import { F, H, R } from './fixtures.ts';
import { randomHouse } from './plans.ts';

const ready = houses as unknown as ReadyHouse[];
const FORBIDDEN: ProblemCode[] = [
  'unreachable',
  'no_stair',
  'opening_rejected',
  'landing_blocked',
  'stair_blocked',
  'stair_off_plot',
  'room_overlap',
];

/** what the assembler does with the openings: cut them into every wall face on their grid line */
function cutFaces(c: BuildContext): string[] {
  const bad: string[] = [];
  const face = (i: number, p0: Pt, p1: Pt, line: number) => {
    const axis = Math.abs(p1[0] - p0[0]) > Math.abs(p1[1] - p0[1]) ? 'x' : 'z',
      a = axis === 'x' ? 0 : 1,
      sg = Math.sign(p1[a] - p0[a]);
    const width = Math.abs(p1[a] - p0[a]);
    if (width < 1e-4) return;
    const holes = c.layout.openings
      .filter(
        o =>
          o.storey === i &&
          o.axis === axis &&
          o.line === line &&
          o.c > Math.min(p0[a], p1[a]) &&
          o.c < Math.max(p0[a], p1[a]),
      )
      .map(o => ({ u: (o.c - p0[a]) * sg, w: o.w, sill: o.sill, top: o.top, arch: o.arch }));
    for (const h of meshFace({ width, y0: 0, y1: c.height[i], holes }).rejected)
      bad.push(`storey ${i} line ${line} u ${h.u.toFixed(2)} w ${h.w} of ${width.toFixed(2)}`);
  };
  c.storeys.forEach((t, i) => {
    for (const loop of t.facade)
      for (const e of loop) face(i, e.p0, e.p1, Math.round((e.p0[0] === e.p1[0] ? e.p0[0] : e.p0[1]) / UNIT));
    for (const [id, loops] of t.inner)
      loops.forEach((loop, l) => {
        for (const e of loop)
          if (e.src >= 0) {
            const u = t.innerSrc.get(id)![l][e.src];
            face(i, e.p1, e.p0, u.side === 0 || u.side === 2 ? u.a[1] : u.a[0]);
          }
      });
  });
  return bad;
}

function faults(c: BuildContext): string[] {
  const out = c.layout.problems
    .filter(p => FORBIDDEN.includes(p.code))
    .map(p => `${p.code} ${p.storey}:${p.room ?? ''}`);
  const walls = c.storeys.map((t, i) => wallPieces(t, i));
  const list = c.layout.openings;
  const name = (o: Opening) => `${o.k} ${o.storey}:${o.axis}${o.line}@${o.c}`;
  list.forEach((o, i) => {
    const a = o.c - o.w / 2,
      b = o.c + o.w / 2;
    if (!walls[o.storey].some(w => w.axis === o.axis && w.line === o.line && a >= w.a + 0.099 && b <= w.b - 0.099))
      out.push(`not inside one wall: ${name(o)}`);
    if (o.top > c.height[o.storey] - 0.19 || o.sill < 0 || o.top - o.sill < 0.3 || o.w < 0.19)
      out.push(`size: ${name(o)} ${o.sill}..${o.top} x ${o.w}`);
    for (const p of list.slice(i + 1))
      if (
        p.storey === o.storey &&
        p.axis === o.axis &&
        p.line === o.line &&
        Math.abs(p.c - o.c) < (p.w + o.w) / 2 + 0.05
      )
        out.push(`overlap: ${name(o)} ${name(p)}`);
    // no flight along this wall covers it
    for (const s of c.layout.stairs) {
      if (
        s.mode !== 'along' ||
        o.storey >= s.storey ||
        s.gap.line !== o.line ||
        s.side !== o.face ||
        (o.axis === 'x') !== (s.side === 0 || s.side === 2)
      )
        continue;
      const foot = c.base[s.storey] - s.height - c.base[o.storey];
      for (let u = a; u <= b; u += 0.1) {
        const y = stairHeightAt(s, u);
        if (y > 0 && foot + y > (o.k === 'd' ? 0.05 : o.sill + 0.05) && foot + y - STAIR.slab < o.top - 0.01) {
          out.push(`under a stair: ${name(o)}`);
          break;
        }
      }
    }
  });
  return [...out, ...cutFaces(c)];
}

test('all ready houses: complete context, no problems, every opening cut cleanly', () => {
  for (const r of ready) {
    const c = makeContext(r.house);
    assert.deepEqual(c.layout.problems, [], r.id);
    assert.deepEqual(faults(c), [], r.id);
    assert.equal(c.over.length, c.storeys.length);
    assert.equal(c.over[0].brackets.length + c.over[0].soffits.length, 0);
    assert.ok(c.edges.every(e => e.posts.every(p => p.y1 > p.y0)));
    assert.ok(c.ground.x0 <= c.plot.x0 - 2.5 && c.ground.z1 >= c.plot.z1 + 4.5);
    for (let i = 1; i < c.storeys.length; i++)
      assert.ok(
        c.layout.stairs.some(s => s.storey === i) || c.layout.inner.some(s => s.storey === i - 1),
        `${r.id}: no way up to ${i}`,
      );
  }
});

test('500 random plans: every room reached, nothing blocked, cut off or overlapping', () => {
  const bad: string[] = [];
  for (let seed = 1; seed <= 500; seed++) {
    const h = randomHouse(seed),
      f = faults(makeContext(h));
    if (f.length) bad.push(`seed ${seed} ${h.style}: ${f.slice(0, 3).join(' | ')}`);
  }
  assert.deepEqual(bad.slice(0, 15), [], `${bad.length} houses`);
}, 25000);

test('the same house always gives the same layout', () => {
  for (const h of [ready[0].house, ready[3].house, randomHouse(11)]) {
    assert.deepEqual(planLayout(h, resolveSpec(h)), planLayout(structuredClone(h), resolveSpec(h)));
  }
});

test('open sides, screens, entered-from, blind and drawn walls', () => {
  const custom = { mode: 'custom' as const, items: [{ k: 'd' as const, t: 'tek', p: 8 }] };
  const h = H([
    F(
      R(1, 'oda', 0, 0, 8, 8, { faces: [{ mode: 'blind' }, null, custom] }),
      R(2, 'oda', 8, 0, 8, 8),
      R(3, 'kiler', 16, 0, 6, 8, { to: 2 }),
      R(4, 'hayat', 0, 8, 22, 6, { open: [2] }),
    ),
  ]);
  const l = planLayout(h, resolveSpec(h));
  assert.deepEqual(l.problems, []);
  assert.deepEqual(l.screens.map(s => s.side).sort(), [1, 3]);
  assert.ok(!l.openings.some(o => o.axis === 'x' && o.line === 0 && o.c < 4), 'blind wall');
  const mine = l.openings.filter(o => o.k === 'd' && (o.room === 1 || o.other === 1));
  assert.deepEqual(
    mine.map(o => [o.custom, o.c]),
    [[true, 2]],
  );
  const kiler = l.openings.filter(o => o.k === 'd' && (o.room === 3 || o.other === 3));
  assert.ok(kiler.length === 1 && (kiler[0].room === 2 || kiler[0].other === 2));
});

test('a stair to a closed sofa gets a landing with the door behind it', () => {
  const h = H([
    F(R(1, 'kiler', 0, 0, 8, 8), R(2, 'ahir', 8, 0, 12, 8)),
    F(R(1, 'oda', 0, 0, 8, 8), R(2, 'sofa', 8, 0, 12, 8, { stair: { side: 2, run: 'along', pos: 6, mat: 'stone' } })),
  ]);
  const l = planLayout(h, resolveSpec(h));
  assert.deepEqual(l.problems, []);
  const s = l.stairs[0],
    mid = (s.landing[0] + s.landing[1]) / 2;
  assert.ok(l.openings.some(o => o.k === 'd' && o.storey === 1 && o.line === 8 && Math.abs(o.c - mid) < 0.15));
});

test('run in, a stairwell below, or no open room: the stair is inside, and never no_stair', () => {
  for (const [low, up] of [
    ['taslik', 'sofa'],
    ['merdiven', 'merdiven'],
    ['ahir', 'oda'],
  ] as const) {
    const h = H([F(R(1, low, 0, 0, 12, 10)), F(R(1, up, 0, 0, 12, 10))]);
    const l = planLayout(h, resolveSpec(h));
    assert.equal(l.inner.length, 1);
    assert.deepEqual(l.problems, []);
  }
});

test('a lean-to never covers the windows of the storey above', () => {
  const h = H([F(R(1, 'ahir', 0, 0, 16, 16)), F(R(1, 'oda', 0, 0, 16, 8))], { roof: { pitch: 30 } });
  const c = makeContext(h);
  const ws = c.layout.openings.filter(o => o.storey === 1 && o.line === 8 && o.k === 'w');
  assert.ok(ws.length > 0);
  for (const o of ws) assert.ok(o.sill >= c.roofs[0]!.y(o.c, 4.17) + c.base[0] + c.height[0] - c.base[1] + 0.05);
});

test('windows are symmetric on a plain wall of any length', () => {
  for (let w = 4; w <= 24; w++) {
    const h = H([F(R(1, 'oda', 0, 0, w, 8))]);
    const ws = planLayout(h, resolveSpec(h)).openings.filter(o => o.k === 'w' && o.axis === 'x' && o.line === 0);
    assert.ok(ws.length >= 1, `w=${w}`);
    ws.forEach((o, i) => assert.ok(Math.abs(o.c + ws[ws.length - 1 - i].c - w * UNIT) < 1e-2, `symmetric w=${w}`));
  }
});

test('every house with a living room has exactly one front door', () => {
  for (const h of [...ready.map(r => r.house), ...Array.from({ length: 100 }, (_, i) => randomHouse(i + 1))]) {
    const l = planLayout(h, resolveSpec(h)),
      main = l.openings.filter(o => o.k === 'd' && o.cls === 'main').length;
    assert.ok(
      main <= 1 &&
        (main === 1 || !l.openings.some(o => o.k === 'd' && o.cls === 'room' && o.storey === 0 && o.other === 0)),
      `${h.seed} ${h.style}: ${main}`,
    );
  }
});

test('flights stacked in one hall do not start on each other, and a buried room is not a room', () => {
  const sofa = (stair: boolean) =>
    R(1, 'sofa', 0, 0, 14, 12, stair ? { stair: { side: 0, run: 'in', mat: 'wood' } } : {});
  const c = makeContext(H([F(sofa(false), R(2, 'oda', 2, 2, 4, 4)), F(sofa(true)), F(sofa(true))]));
  assert.ok(!c.storeys[0].rooms.has(2));
  const [a, b] = c.layout.inner.map(s => s.hole);
  assert.ok(a.z1 <= b.z0 + 0.05 || b.z1 <= a.z0 + 0.05 || a.x1 <= b.x0 + 0.05 || b.x1 <= a.x0 + 0.05);
});

test('speed: median planLayout under 3 ms, makeContext under 10 ms', () => {
  const list = [...ready.map(r => r.house), ...Array.from({ length: 60 }, (_, i) => randomHouse(i + 1))];
  const median = (fn: (h: House) => unknown) => {
    list.forEach(fn);
    const t = list
      .map(h => {
        const t0 = performance.now();
        fn(h);
        return performance.now() - t0;
      })
      .sort((a, b) => a - b);
    return t[t.length >> 1];
  };
  const specs = new Map(list.map(h => [h, resolveSpec(h)]));
  const layout = median(h => planLayout(h, specs.get(h)!)),
    context = median(h => makeContext(h));
  console.log(`planLayout ${layout.toFixed(2)} ms, makeContext ${context.toFixed(2)} ms (medians)`);
  assert.ok(layout < 3 && context < 10);
  assert.ok(list.some(h => h.floors.some(f => f.rooms.some(isOpen))));
});
