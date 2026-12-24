// Odd but valid houses (everything validate.ts accepts), and the checks every build context has to pass.
import assert from 'node:assert/strict';
import { makeContext } from '../../app/core/context.ts';
import type { BuildContext } from '../../app/core/contracts.ts';
import { wallPieces } from '../../app/core/geo/openings.ts';
import { sideOpen } from '../../app/core/geo/overhang.ts';
import { vkey } from '../../app/core/geo/poly.ts';
import type { Roof } from '../../app/core/geo/roof.ts';
import type { Bay, FaceSpec, Floor, House, Room, Side, StairSpec } from '../../app/core/model.ts';
import {
  BAY_KINDS,
  DOOR_IDS,
  FINISH_IDS,
  ROOF_COVERS,
  ROOF_KINDS,
  ROOM_KINDS,
  STAIR_RUNS,
  STREET_GROUND_IDS,
  STYLE_IDS,
  UNIT,
  WINDOW_IDS,
} from '../../app/core/model.ts';
import { validateHouse } from '../../app/core/validate.ts';
import { R } from './fixtures.ts';
import { rng } from './helpers.ts';

/** the same seed always gives the same house: rooms thrown, packed or nested, with every optional field */
export function oddHouse(seed: number): House {
  const rnd = rng(seed * 2654435761 + 17);
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1)),
    pick = <T>(a: readonly T[]) => a[int(0, a.length - 1)],
    maybe = (p: number) => rnd() < p;
  const side = () => int(0, 3) as Side;
  const mode = seed % 5; // 0 jumble, 1 packed grid, 2 tiny or huge, 3 courtyard with holes, 4 stacked and shifted
  const floorCount = maybe(0.08) ? 4 : pick([1, 1, 2, 2, 2, 3]);

  const extras = (r: Room, upper: boolean) => {
    if (maybe(0.12)) r.g = int(1, 2);
    if (maybe(0.2)) r.open = [...new Set(Array.from({ length: int(0, 3) }, side))];
    if (maybe(0.08)) r.to = int(1, 8);
    if (maybe(0.08)) r.chamfer = int(1, 15);
    if (upper && maybe(0.2))
      r.bays = Array.from(
        { length: int(1, 4) },
        (): Bay => ({
          side: side(),
          pos: int(-2, Math.max(0, r.w - 3)),
          w: int(1, 8),
          d: int(1, 3),
          kind: pick(BAY_KINDS),
          pediment: maybe(0.2),
        }),
      );
    if (maybe(0.15))
      r.faces = Array.from({ length: 4 }, (): FaceSpec | null =>
        maybe(0.4)
          ? null
          : {
              mode: pick(['auto', 'blind', 'custom'] as const),
              items: Array.from({ length: int(0, 4) }, () =>
                maybe(0.3)
                  ? { k: 'd' as const, t: pick(DOOR_IDS), p: int(0, 2 * r.w) }
                  : { k: 'w' as const, t: pick(WINDOW_IDS), p: int(0, 2 * r.w) },
              ),
            },
      );
    if (upper && maybe(0.25)) {
      const s: StairSpec = { side: side(), run: pick(STAIR_RUNS), mat: pick(['wood', 'stone'] as const) };
      if (maybe(0.5)) s.pos = int(-5, 45);
      if (maybe(0.3)) s.dir = pick([1, -1] as const);
      r.stair = s;
    }
    return r;
  };

  const plan = (): Room[] => {
    const out: Room[] = [];
    const add = (x: number, z: number, w: number, d: number) => {
      if (out.length < 24) out.push(R(out.length + 1, pick(ROOM_KINDS), x, z, w, d));
    };
    if (mode === 1) {
      const nx = int(1, maybe(0.05) ? 6 : 3),
        nz = int(1, maybe(0.05) ? 4 : 2),
        xs = [0],
        zs = [0];
      for (let i = 0; i < nx; i++) xs.push(xs[i] + int(1, 9));
      for (let j = 0; j < nz; j++) zs.push(zs[j] + int(1, 9));
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) if (maybe(0.9)) add(xs[i], zs[j], xs[i + 1] - xs[i], zs[j + 1] - zs[j]);
    } else if (mode === 2) {
      const big = maybe(0.1);
      const n = maybe(0.5) ? 1 : int(2, !big && maybe(0.2) ? 24 : 6);
      for (let i = 0, x = 0; i < n; i++) {
        const w = big ? int(10, 20) : maybe(0.5) ? 1 : int(1, 3),
          d = big ? int(10, 20) : int(1, 12);
        add(x, maybe(0.2) ? int(-3, 3) : 0, w, d);
        x += w + (maybe(0.1) ? 1 : 0);
      }
    } else if (mode === 3) {
      const a = int(4, 9),
        b = int(4, 9),
        c = int(2, 10),
        d = int(2, 10);
      add(0, 0, a, b);
      add(a, 0, c, b);
      add(a + c, 0, a, b);
      add(0, b, a, d);
      add(a + c, b, a, d);
      add(0, b + d, a, b);
      add(a, b + d, c, b);
      add(a + c, b + d, a, b);
      if (maybe(0.3)) add(a + c + a, b + d + b, a, b); // corner to corner
      if (maybe(0.3)) add(a, b, c, d);
    } else {
      for (let i = int(1, 5); i > 0; i--) add(int(0, 14), int(0, 14), int(1, 10), int(1, 10));
    }
    return out;
  };

  const base = plan();
  const floors: Floor[] = Array.from({ length: floorCount }, (_, i) => {
    let rooms = mode === 0 || (i && maybe(0.2)) ? plan() : base.map(r => ({ ...r }));
    if (mode === 4 && i) {
      const dx = int(-4, 4),
        dz = int(-4, 4),
        grow = int(-3, 3);
      rooms = rooms.map(r => ({
        ...r,
        x: r.x + dx,
        z: r.z + dz,
        w: Math.max(1, r.w + grow),
        d: Math.max(1, r.d + grow),
      }));
    }
    rooms = rooms
      .filter((_r, k) => k === 0 || !i || maybe(0.85))
      .map((r, k) => extras({ ...r, id: k + 1, k: maybe(0.7) ? r.k : pick(ROOM_KINDS) }, i > 0));
    return { h: maybe(0.15) ? pick([180, 500]) : int(22, 36) * 10, finish: pick(FINISH_IDS), rooms };
  });
  const all = floors.flatMap(f => f.rooms);
  const x0 = Math.min(0, ...all.map(r => r.x)),
    z0 = Math.min(0, ...all.map(r => r.z));
  const x1 = Math.max(...all.map(r => r.x + r.w)),
    z1 = Math.max(...all.map(r => r.z + r.d));
  const m = pick([0, 1, 3, 8]);
  return {
    v: 1,
    rules: 1,
    name: 'odd',
    style: pick(STYLE_IDS),
    seed,
    province: maybe(0.5) ? int(1, 81) : null,
    floors,
    roof: {
      kind: pick(ROOF_KINDS),
      cover: pick(ROOF_COVERS),
      pitch: maybe(0.3) ? pick([0, 35]) : int(0, 35),
      eave: maybe(0.3) ? pick([20, 150]) : int(20, 150),
      chimneys: maybe(0.7) ? 'auto' : int(0, 8),
      pediment: maybe(0.2),
    },
    yard: {
      x: x0 - m,
      z: z0 - m,
      w: Math.max(16, Math.min(70, x1 - x0 + 2 * m)),
      d: Math.max(16, Math.min(70, z1 - z0 + 2 * m)),
      wall: 'tas',
      gate: { side: side(), pos: int(0, 10), kind: 'cift' },
      ground: 'toprak',
    },
    props: [],
    look: { window: pick(WINDOW_IDS), shutter: 'tahta', streetGround: pick(STREET_GROUND_IDS) },
    env: { time: 'day', season: 'summer' },
  };
}

function finite(o: unknown): void {
  if (typeof o === 'number') {
    if (!Number.isFinite(o)) assert.fail('NaN or Infinity in the context');
  } else if (o && typeof o === 'object') for (const k in o) finite((o as Record<string, unknown>)[k]);
}

/** every directed edge has a twin at the same height, or lies on the drip outline */
function watertight(r: Roof): void {
  const height = (f: number, p: [number, number]) => {
    const q = r.faces[f].plane;
    return q.a * p[0] + q.b * p[1] + q.c;
  };
  const edges = new Map<string, number>();
  for (const w of r.pieces)
    w.poly.forEach((p, i) => {
      const k = vkey(p) + '|' + vkey(w.poly[(i + 1) % w.poly.length]);
      assert.ok(!edges.has(k), 'roof overlaps itself');
      edges.set(k, w.face);
    });
  for (const w of r.pieces)
    w.poly.forEach((p, i) => {
      const q = w.poly[(i + 1) % w.poly.length],
        twin = edges.get(vkey(q) + '|' + vkey(p));
      if (twin !== undefined) return assert.ok(Math.abs(height(twin, p) - height(w.face, p)) < 1e-6, 'roof step');
      const x = (p[0] + q[0]) / 2,
        z = (p[1] + q[1]) / 2;
      assert.ok(
        r.outline.some(e => {
          const v = e.side === 1 || e.side === 3,
            c = v ? x : z,
            a = v ? z : x;
          return Math.abs(c - e.line) < 1e-5 && a > e.from - 1e-5 && a < e.to + 1e-5;
        }),
        'crack in the roof',
      );
    });
}

function openings(c: BuildContext): void {
  const walls = c.storeys.map((t, i) => wallPieces(t, i)),
    list = c.layout.openings;
  list.forEach((o, i) => {
    const a = o.c - o.w / 2,
      b = o.c + o.w / 2,
      at = `${o.k} ${o.storey}:${o.axis}${o.line}@${o.c}`;
    assert.ok(
      walls[o.storey].some(w => w.axis === o.axis && w.line === o.line && a >= w.a + 0.099 && b <= w.b - 0.099),
      `off the wall: ${at}`,
    );
    assert.ok(
      o.w > 0.12 && o.sill >= 0 && o.top - o.sill >= 0.3 && o.top <= c.height[o.storey] - 0.19,
      `size: ${at} ${o.w} ${o.sill}..${o.top}`,
    );
    for (let j = i + 1; j < list.length; j++) {
      const p = list[j];
      assert.ok(
        !(
          p.storey === o.storey &&
          p.axis === o.axis &&
          p.line === o.line &&
          Math.abs(p.c - o.c) < (p.w + o.w) / 2 + 0.03
        ),
        `overlap: ${at}`,
      );
    }
  });
}

/** its own walk from the yard through doors, open rooms and stairs: whatever it misses must have been reported */
function reach(c: BuildContext): void {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    if (!parent.has(k)) parent.set(k, k);
    while (parent.get(k) !== k) k = parent.get(k)!;
    return k;
  };
  const join = (a: string, b: string) => parent.set(find(a), find(b));
  const node = (i: number, id: number) => (id ? `${i}:${c.storeys[i].group(id)}` : 'yard');
  c.storeys.forEach((t, i) => {
    for (const s of t.segments) {
      if (s.neg && s.pos) {
        if (t.isOpen(s.neg) && t.isOpen(s.pos)) join(node(i, s.neg), node(i, s.pos));
        continue;
      }
      const id = s.neg || s.pos,
        r = t.rooms.get(id)!,
        side: Side = s.axis === 'x' ? (s.neg ? 2 : 0) : s.neg ? 1 : 3;
      if (!i && (t.isOpen(id) ? sideOpen(r, side) : r.open?.includes(side))) join('yard', node(0, id));
    }
  });
  for (const o of c.layout.openings)
    if (o.k === 'd' && (o.other || !o.storey)) join(node(o.storey, o.room), node(o.storey, o.other));
  for (const s of c.layout.stairs) join('yard', node(s.storey, s.room));
  for (const s of c.layout.inner) {
    const up = c.storeys[s.storey + 1].grid.get(
      Math.floor((s.hole.x0 + s.hole.x1) / 2 / UNIT),
      Math.floor((s.hole.z0 + s.hole.z1) / 2 / UNIT),
    );
    assert.ok(up, 'a stair that arrives nowhere');
    join(node(s.storey, s.room), node(s.storey + 1, up));
  }
  c.storeys.forEach((t, i) => {
    for (const id of t.rooms.keys())
      assert.ok(
        find(node(i, id)) === find('yard') ||
          c.layout.problems.some(p => p.code === 'unreachable' && p.storey === i && p.room === id),
        `room ${i}:${id} is cut off and not reported`,
      );
  });
}

/** builds the odd houses of these seeds and checks everything that must hold for any valid house */
export function checkOdd(from: number, to: number): void {
  let slowest = 0;
  for (let seed = from; seed <= to; seed++) {
    const h: House = oddHouse(seed);
    assert.ok(validateHouse(h).ok, `seed ${seed} is not a valid house`);
    try {
      const t0 = performance.now(),
        c = makeContext(h);
      slowest = Math.max(slowest, performance.now() - t0);
      finite({ layout: c.layout, over: c.over, edges: c.edges, roofs: c.roofs, ground: c.ground });
      if (seed % 4 === 0) for (const r of c.roofs) if (r) watertight(r); // the slowest of the checks
      openings(c);
      reach(c);
      for (const s of [...c.layout.stairs, ...c.layout.inner]) assert.ok(s.riser < 0.2, 'steep stair');
    } catch (e) {
      throw new Error(`seed ${seed}: ${(e as Error).message}`);
    }
  }
  assert.ok(slowest < 1500, `slowest house ${slowest.toFixed(0)} ms`);
}
