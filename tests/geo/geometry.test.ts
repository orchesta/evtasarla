import assert from 'node:assert/strict';
import { test } from 'vitest';
import { resizeRoom, rhythm, wallPieces } from '../../app/core/geo/openings.ts';
import { BRACKET_SPACING, openEdges, overhang, POST_SPAN, postFoot } from '../../app/core/geo/overhang.ts';
import { area, vkey } from '../../app/core/geo/poly.ts';
import { flightSteps, interiorStair, placeStair, stairHeightAt } from '../../app/core/geo/stairs.ts';
import type { OffsetEdge, Pt } from '../../app/core/geo/topology.ts';
import {
  buildGrid,
  MIN_CLEAR,
  offsetLoop,
  signedArea,
  storeyTopology,
  traceLoops,
  wallCaps,
} from '../../app/core/geo/topology.ts';
import type { FaceMesh, Hole } from '../../app/core/geo/walls.ts';
import { headPolyline, latticeU, meshFace } from '../../app/core/geo/walls.ts';
import { applyWobble, makeWobble, WOBBLE_STEP } from '../../app/core/geo/wobble.ts';
import type { Arch, Bay } from '../../app/core/model.ts';
import { F, R } from './fixtures.ts';
import { rng } from './helpers.ts';

const pts = (l: OffsetEdge[]): Pt[] => l.map(e => e.p0);
const closedLoop = (l: OffsetEdge[]) => l.forEach((e, i) => assert.deepEqual(e.p1, l[(i + 1) % l.length].p0));
const topo = (...rooms: Parameters<typeof F>) => storeyTopology(F(...rooms));

// ---------------- topology ----------------
test('single room: one outer loop, outer face 0.15 out, inner face by thickness', () => {
  const t = storeyTopology(F(R(1, 'oda', 0, 0, 8, 6)), 0.5);
  assert.equal(t.facade.length, 1);
  assert.ok(Math.abs(signedArea(pts(t.facade[0])) + 4.3 * 3.3) < 1e-9);
  assert.ok(Math.abs(signedArea(pts(t.inner.get(1)![0])) + 3.3 * 2.3) < 1e-9);
  assert.equal(t.segments.length, 4);
});
test('collinear neighbours with different offsets get a jog', () => {
  const g = buildGrid([R(1, 'oda', 0, 0, 4, 4), R(2, 'oda', 4, 0, 4, 4)]).grid;
  const loop = traceLoops(
    g,
    id => id === 1 || id === 2,
    i => String(i),
  )[0];
  const out = offsetLoop(
    loop,
    loop.map(e => (e.inId === 1 ? 0.15 : 0.3)),
  );
  closedLoop(out);
  assert.equal(out.filter(e => e.src === -1).length, 2);
  assert.ok(Math.abs(Math.abs(signedArea(pts(out))) - (2.15 * 2.3 + 2.3 * 2.6)) < 1e-9);
});
test('union of rectangles (bay) has reflex corners and a single inner loop', () => {
  const t = topo(R(1, 'oda', 0, 0, 8, 6, { bays: [{ side: 2, pos: 2, w: 4, d: 2, kind: 'kutu' }] }));
  assert.equal(t.facade[0].length, 8);
  assert.equal(t.inner.get(1)!.length, 1);
  closedLoop(t.inner.get(1)![0]);
});
test('rooms of one group have no wall between them and share one inner face', () => {
  const t = topo(R(1, 'sofa', 0, 0, 8, 6, { g: 1 }), R(2, 'sofa', 8, 0, 4, 6, { g: 1 }));
  assert.equal(t.group(2), 1);
  assert.ok(t.segments.every(s => !(s.neg && s.pos)));
  assert.equal(t.inner.size, 1);
  assert.ok(Math.abs(signedArea(pts(t.inner.get(1)![0])) + 5.3 * 2.3) < 1e-9);
});
test('courtyard: two loops with opposite orientation, hole offset goes into the courtyard', () => {
  const t = topo(R(1, 'oda', 0, 0, 12, 4), R(2, 'oda', 0, 4, 4, 4), R(3, 'oda', 8, 4, 4, 4), R(4, 'oda', 0, 8, 12, 4));
  assert.equal(t.facade.length, 2);
  const a = t.facade.map(l => signedArea(pts(l))).sort((x, y) => x - y);
  assert.ok(a[0] < 0 && a[1] > 0);
  assert.ok(Math.abs(a[1] - 1.7 * 1.7) < 1e-9, `hole ${a[1]}`);
});
test('rooms touching only at a corner give two separate loops', () => {
  const t = topo(R(1, 'oda', 0, 0, 4, 4), R(2, 'oda', 4, 4, 4, 4));
  assert.equal(t.facade.length, 2);
  for (const l of t.facade) {
    closedLoop(l);
    assert.equal(l.length, 4);
  }
});
test('narrow part: insets are limited so inner faces never cross', () => {
  const t = storeyTopology(
    F(R(1, 'oda', 0, 0, 6, 6, { bays: [{ side: 1, pos: 2, w: 2, d: 3, kind: 'kutu' }] }), R(2, 'kiler', 12, 0, 1, 6)),
    0.6,
  );
  const thin = pts(t.inner.get(2)![0]);
  assert.ok(signedArea(thin) < 0, 'not inverted');
  const xs = thin.map(p => p[0]);
  assert.ok(Math.max(...xs) - Math.min(...xs) >= MIN_CLEAR - 1e-9);
});
test('closed room next to hayat: the shared wall is part of the facade', () => {
  const t = topo(R(1, 'oda', 0, 0, 8, 6), R(2, 'hayat', 0, 6, 8, 4));
  assert.ok(t.facade[0].some(e => e.neighbour === 2));
  assert.ok(!t.inner.has(2));
});
test('a colliding or oversize bay is hidden, not deleted', () => {
  const bay: Bay = { side: 1, pos: 0, w: 4, d: 2, kind: 'kutu' };
  const r = buildGrid([R(1, 'oda', 0, 0, 6, 6, { bays: [bay] }), R(2, 'oda', 6, 0, 4, 4)]);
  assert.ok(r.hiddenBays.has(bay));
});
test('both faces of a partition are one wall piece', () => {
  const t = topo(R(1, 'oda', 0, 0, 8, 8), R(2, 'oda', 8, 0, 8, 8));
  assert.equal(wallPieces(t, 0).filter(r => r.axis === 'z' && r.line === 8).length, 1);
});
test('a screened side of an open room is a wall piece, an open side is not', () => {
  const t = topo(R(1, 'oda', 0, 0, 8, 6), R(2, 'hayat', 0, 6, 8, 4, { open: [2] }));
  const screens = wallPieces(t, 0).filter(w => w.room === 2);
  assert.deepEqual(screens.map(w => w.face).sort(), [1, 3]);
  assert.ok(openEdges(t, 1).beams.every(b => Math.abs(b.a[1] - 5.075) < 1e-9));
});

// ---------------- walls ----------------
function checkFace(width: number, y1: number, holes: Hole[], extraU: number[] = []): FaceMesh {
  const m = meshFace({ width, y0: 0, y1, holes, extraU });
  let sum = 0;
  for (const t of m.tris) {
    const a = area(t);
    assert.ok(a > 0, 'winding');
    sum += a;
  }
  const holeArea = m.outlines.reduce((s, o) => s + area(o), 0);
  assert.ok(Math.abs(sum - (width * y1 - holeArea)) < 1e-6, `area ${sum} vs ${width * y1 - holeArea}`);
  // no T junctions: every directed edge has a twin, or lies on the face border or on a hole outline
  const edges = new Set<string>();
  for (const t of m.tris)
    for (let i = 0; i < 3; i++) {
      const k = vkey(t[i]) + '|' + vkey(t[(i + 1) % 3]);
      assert.ok(!edges.has(k), 'overlap');
      edges.add(k);
    }
  const onHole = new Set<string>();
  for (const o of m.outlines) o.forEach((p, i) => onHole.add(vkey(o[(i + 1) % o.length]) + '|' + vkey(p)));
  for (const t of m.tris)
    for (let i = 0; i < 3; i++) {
      const p = t[i],
        q = t[(i + 1) % 3];
      if (edges.has(vkey(q) + '|' + vkey(p))) continue;
      const border =
        (p[0] === q[0] && (p[0] === 0 || Math.abs(p[0] - width) < 1e-9)) ||
        (p[1] === q[1] && (p[1] === 0 || p[1] === y1));
      assert.ok(
        border || onHole.has(vkey(q) + '|' + vkey(p)) || onHole.has(vkey(p) + '|' + vkey(q)),
        `T-junction at ${p} ${q}`,
      );
    }
  const rnd = rng(5);
  for (let k = 0; k < 300; k++) {
    const x = rnd() * width,
      y = rnd() * y1;
    const n = m.tris.filter(t =>
      t.every((a, i) => {
        const b = t[(i + 1) % 3];
        return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) > 0;
      }),
    ).length;
    assert.ok(n <= 1, 'covered twice');
  }
  return m;
}
const Ho = (u: number, w: number, sill: number, top: number, arch: Arch = 'flat'): Hole => ({ u, w, sill, top, arch });
test('plain wall', () => assert.equal(checkFace(4, 3, []).tris.length, 6));
for (const arch of ['flat', 'segment', 'round', 'pointed', 'lobed'] as Arch[])
  test(`${arch} opening: area, winding, no T-junctions`, () => {
    checkFace(3, 3, [Ho(1.5, 1.1, 0.9, 2.4, arch)]);
  });
test('door reaching the floor next to two windows and a top light above one', () => {
  checkFace(
    7,
    3.1,
    [
      Ho(1, 0.8, 0.6, 1.9),
      Ho(3, 0.9, 0, 2.1, 'round'),
      Ho(5.2, 0.8, 0.6, 1.9, 'lobed'),
      Ho(5.2, 0.44, 2.3, 2.9, 'pointed'),
    ],
    latticeU([0, 0], [7, 0], 2),
  );
});
test('arch crossing the AO rows and neighbours at different heights', () => {
  checkFace(5, 3, [Ho(1.5, 1.6, 0.2, 2.9, 'round'), Ho(3.6, 0.9, 1.4, 2.6, 'segment')]);
});
test('overlapping and out-of-face holes are rejected, the mesh stays valid', () => {
  const m = checkFace(3, 3, [Ho(1, 1, 0.5, 2), Ho(1.6, 1, 0.5, 2), Ho(2.9, 0.8, 0.5, 2), Ho(2.3, 0.5, 1, 3.2)]);
  assert.equal(m.holes.length, 1);
  assert.equal(m.rejected.length, 3);
});
test('fuzz: 150 random hole sets', () => {
  const rnd = rng(99),
    arches: Arch[] = ['flat', 'segment', 'round', 'pointed', 'lobed'];
  for (let k = 0; k < 150; k++) {
    const holes = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => {
      const sill = rnd() < 0.2 ? 0 : rnd() * 1.8;
      return Ho(0.5 + rnd() * 5, 0.2 + rnd() * 1.4, sill, sill + 0.3 + rnd() * 1.4, arches[Math.floor(rnd() * 5)]);
    });
    checkFace(6, 3.2, holes, [1.3, 3.3, 5.3]);
  }
});
test('lobed head has cusps', () => {
  const y = headPolyline(Ho(0, 1.2, 0, 2, 'lobed')).map(q => q[1]);
  let dips = 0;
  for (let i = 1; i + 1 < y.length; i++) if (y[i] < y[i - 1] - 1e-9 && y[i] < y[i + 1] - 1e-9) dips++;
  assert.equal(dips, 2);
});

// ---------------- window rhythm ----------------
test('rhythm: symmetric, never thinner than the pier, lines up with the storey above', () => {
  for (let len = 0.7; len < 9; len += 0.13) {
    const c = rhythm(0, len, 0.7, 0.4, 5, []);
    assert.ok(c.length >= 1);
    c.forEach((x, i) => {
      assert.ok(x - 0.35 >= -1e-9 && x + 0.35 <= len + 1e-9);
      assert.ok(Math.abs(x + c[c.length - 1 - i] - len) < 1e-9);
      if (i) assert.ok(x - c[i - 1] - 0.7 >= 0.4 - 1e-9);
    });
  }
  assert.deepEqual(rhythm(0, 6, 0.6, 0.4, 2, [1, 2.5, 3.5, 5]), [1, 5]);
});

// ---------------- resize ----------------
test('resize keeps custom openings and bays in place; moving takes them along', () => {
  const room = R(1, 'oda', 0, 0, 12, 8, { faces: [{ mode: 'custom', items: [{ k: 'w', t: 'kanatli', p: 4 }] }] });
  const shrunk = resizeRoom(room, { x: 2, z: 0, w: 6, d: 8 });
  assert.equal(shrunk.faces![0]!.items![0].p, 0);
  assert.deepEqual(resizeRoom(shrunk, { x: 0, z: 0, w: 12, d: 8 }).faces![0]!.items, room.faces![0]!.items);
  assert.equal(resizeRoom(room, { x: 4, z: 2, w: 12, d: 8 }, true).faces![0]!.items![0].p, 4);
});

// ---------------- overhang, posts, railings ----------------
test('1 m projection: soffit, brackets at both ends and at most 1.2 m apart', () => {
  const o = overhang(topo(R(1, 'oda', 0, 0, 12, 8)), topo(R(1, 'oda', 0, 0, 12, 10)), 1);
  assert.deepEqual(o.soffits, [{ x: 0, z: 8, w: 12, d: 2 }]);
  const xs = o.brackets.map(b => b.x).sort((a, b) => a - b);
  assert.ok(Math.abs(xs[0] - 0.12) < 1e-9 && Math.abs(xs.at(-1)! - 5.88) < 1e-9);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] <= BRACKET_SPACING + 1e-9);
  assert.ok(o.brackets.every(b => b.depth === 1 && b.dir[1] === 1));
  assert.equal(o.posts.length, 0);
});
test('2 m projection stands on posts', () => {
  const o = overhang(topo(R(1, 'oda', 0, 0, 12, 8)), topo(R(1, 'oda', 0, 0, 12, 12)), 1);
  assert.equal(o.brackets.length, 0);
  assert.ok(o.posts.length >= 3);
});
test('corner projection adds a diagonal bracket', () => {
  const o = overhang(topo(R(1, 'oda', 0, 0, 8, 8)), topo(R(1, 'oda', 0, 0, 9, 9)), 1);
  assert.equal(o.brackets.filter(b => b.dir[0] && b.dir[1]).length, 1);
});
test('hayat posts: at corners, at most 2.75 m apart, none doubled, railing between', () => {
  const e = openEdges(topo(R(1, 'oda', 0, 0, 16, 6), R(2, 'hayat', 0, 6, 16, 4)), 1);
  assert.equal(new Set(e.posts.map(p => `${p.x},${p.z}`)).size, e.posts.length);
  const front = e.posts
    .filter(p => Math.abs(p.z - 5.075) < 1e-9)
    .map(p => p.x)
    .sort((a, b) => a - b);
  assert.ok(front.length >= 4);
  for (let i = 1; i < front.length; i++) assert.ok(front[i] - front[i - 1] <= POST_SPAN + 1e-9);
  assert.ok(e.railings.length > 0 && e.railings.every(r => r.panels >= 1));
});
test('eyvan gets one arch and no intermediate posts; upstairs it has a railing; a teras has railings only', () => {
  const t = topo(
    R(1, 'oda', 0, 0, 6, 8),
    R(2, 'eyvan', 6, 0, 8, 8),
    R(3, 'oda', 14, 0, 6, 8),
    R(4, 'oda', 6, -4, 8, 4),
  );
  const e = openEdges(t, 0);
  assert.equal(e.beams.filter(b => b.arch).length, 1);
  assert.equal(e.posts.length, 0);
  assert.ok(openEdges(t, 1).railings.length > 0);
  const teras = openEdges(topo(R(1, 'oda', 0, 0, 8, 6), R(2, 'teras', 0, 6, 8, 4)), 1);
  assert.ok(teras.railings.length > 0 && !teras.posts.length && !teras.beams.length);
});
test('posts reach down until a floor is under them', () => {
  const t = [topo(R(1, 'oda', 0, 0, 8, 6)), topo(R(1, 'oda', 0, 0, 8, 6), R(2, 'hayat', 0, 6, 8, 4))];
  assert.equal(postFoot(t, 1, [2, 5.075]), 0);
  assert.equal(postFoot(t, 1, [1, 1]), 1);
});

// ---------------- stairs ----------------
test('step rule: riser <= 19 cm, lands exactly at the floor', () => {
  for (const h of [2.2, 2.6, 2.8, 3.2, 4]) {
    const s = flightSteps(h);
    assert.ok(s.riser <= 0.19 + 1e-9 && Math.abs(s.riser * s.n - h) < 1e-9);
  }
});
const far = { x0: -20, z0: -20, x1: 30, z1: 30 };
test('along stair: runs beside the gallery, railing gap at the landing', () => {
  const t = [topo(R(1, 'ahir', 0, 0, 16, 8)), topo(R(1, 'oda', 0, 0, 16, 8), R(2, 'hayat', 0, 8, 16, 4))];
  const s = placeStair(t[1].rooms.get(2)!, 1, 2.6, { width: 1, yard: far, storeys: t })!;
  assert.deepEqual(s.problems, []);
  assert.equal(s.mode, 'along');
  assert.ok(Math.abs(stairHeightAt(s, s.landing[0] + 0.5) - 2.6) < 1e-9);
  assert.ok(stairHeightAt(s, s.dir > 0 ? s.to - 0.01 : s.from + 0.01) < 0.2);
  for (const r of openEdges(t[1], 1, [s.gap]).railings.filter(r => r.side === 2))
    assert.ok(r.b[0] <= s.landing[0] + 1e-9 || r.a[0] >= s.landing[1] - 1e-9);
});
test('stair goes out when asked, and reports a plot that is too small', () => {
  const t = [
    topo(R(1, 'ahir', 0, 0, 6, 8)),
    topo(R(1, 'oda', 0, 0, 6, 8), R(2, 'hayat', 0, 8, 6, 4, { stair: { side: 2, run: 'out', mat: 'wood' } })),
  ];
  const s = placeStair(t[1].rooms.get(2)!, 1, 2.6, { width: 1, yard: far, storeys: t })!;
  assert.equal(s.mode, 'out');
  assert.deepEqual(s.problems, []);
  assert.ok(
    placeStair(t[1].rooms.get(2)!, 1, 2.6, {
      width: 1,
      yard: { x0: -0.5, z0: -0.5, x1: 3.5, z1: 6.5 },
      storeys: t,
    })!.problems.includes('stair_off_plot'),
  );
});
test('stair never crosses a wider ground floor', () => {
  const t = [topo(R(1, 'ahir', -6, 0, 28, 18)), topo(R(1, 'oda', 0, 0, 16, 8), R(2, 'hayat', 0, 8, 16, 4))];
  assert.ok(placeStair(t[1].rooms.get(2)!, 1, 2.6, { width: 1, yard: far, storeys: t })!.problems.length > 0);
});
test('stairwell: straight, dogleg or ladder; a flight along a wall leaves the rest of the room', () => {
  assert.equal(interiorStair(R(1, 'merdiven', 0, 0, 10, 3), 2.8).kind, 'straight');
  assert.equal(interiorStair(R(1, 'merdiven', 0, 0, 6, 5), 2.8).kind, 'dogleg');
  assert.equal(interiorStair(R(1, 'merdiven', 0, 0, 3, 3), 2.8).kind, 'ladder');
  const s = interiorStair(R(1, 'sofa', 0, 0, 14, 12), 2.8, { side: 0, width: 1 });
  assert.ok(s.hole.z1 - s.hole.z0 <= 1.001 && s.hole.z0 < 0.2 && s.hole.x1 <= 7);
});

// ---------------- wobble ----------------
test('wobble: vertical edges stay straight; lines stay straight between lattice nodes', () => {
  const w = makeWobble(4, 0.03),
    p = (x: number, y: number, z: number) => {
      const d = w(x, z);
      return [x + d[0], y + d[1], z + d[2]];
    };
  const a = p(3.15, 0, 5.15),
    b = p(3.15, 3, 5.15);
  assert.ok(Math.abs(a[0] - b[0]) < 1e-12 && Math.abs(a[2] - b[2]) < 1e-12 && Math.abs(b[1] - a[1] - 3) < 1e-12);
  const l = p(2, 1, 5.15),
    m = p(2.7, 1, 5.15),
    r = p(4, 1, 5.15);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(m[k] - (l[k] + (r[k] - l[k]) * 0.35)) < 1e-12);
  const big = new Float32Array([WOBBLE_STEP, 1, WOBBLE_STEP]);
  applyWobble(big, makeWobble(1, 0.02));
  assert.ok(Math.abs(big[0] - WOBBLE_STEP) <= 0.02);
});

// ---------------- cut-away ----------------
test('cut-away caps = facade area minus room interiors', () => {
  const t = topo(R(1, 'oda', 0, 0, 8, 8), R(2, 'oda', 8, 0, 8, 8));
  const sum = wallCaps(t).reduce((a, r) => a + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
  const want = 8.3 * 4.3 - [1, 2].reduce((a, id) => a + Math.abs(signedArea(pts(t.inner.get(id)![0]))), 0);
  assert.ok(Math.abs(sum - want) < 1e-6, `${sum} vs ${want}`);
});
