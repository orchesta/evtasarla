// Raised ground: levels, doors and walls against it, steps, and everything the editor does with a set.
import { describe, expect, test } from 'vitest';
import { buildModel } from '../../app/core/build/index.ts';
import { checkHouse } from '../../app/core/check.ts';
import { blankHouse, setYard } from '../../app/core/edit.ts';
import { generateHouse, random } from '../../app/core/generate.ts';
import { floorCm, landOf, setCm } from '../../app/core/ground.ts';
import { planLayout } from '../../app/core/layout.ts';
import type { House, Room, Terrace } from '../../app/core/model.ts';
import { LIMITS } from '../../app/core/model.ts';
import * as S from '../../app/core/sets.ts';
import { decodeHouse, encodeHouse } from '../../app/core/share.ts';
import { resolveSpec } from '../../app/core/spec.ts';
import { barriers, floorsUnder, stride } from '../../app/core/stroll.ts';
import { validateHouse } from '../../app/core/validate.ts';

const room = (id: number, k: Room['k'], x: number, z: number, w: number, d: number): Room => ({ id, k, x, z, w, d });
/** a stable in front, the living floor over it and over the hill behind */
function hillside(
  sets: Terrace[] = [{ x: 0, z: 0, w: 50, d: 20, h: 280, on: 1, steps: [{ side: 2, pos: 42 }] }],
): House {
  const h = structuredClone(blankHouse(generateHouse({ seed: 11, style: 'dogu', floors: 1 })));
  h.yard = { ...h.yard, x: 0, z: 0, w: 50, d: 44, wall: 'none', sets };
  h.floors = [
    { h: 280, finish: 'rubble', rooms: [room(1, 'ahir', 14, 20, 14, 8), room(2, 'kiler', 28, 20, 8, 8)] },
    { h: 270, finish: 'plaster', rooms: [room(1, 'sofa', 14, 12, 8, 16), room(2, 'basoda', 22, 12, 14, 16)] },
  ];
  h.props = [];
  const v = validateHouse(h);
  if (!v.ok) throw new Error(JSON.stringify(v));
  return v.house;
}
const plan = (h: House) => planLayout(h, resolveSpec(h));
// people may leave an upper storey without support while they build; the editor tells them
const sound = (h: House) => {
  expect(validateHouse(h).ok).toBe(true);
  expect(checkHouse(h).filter(p => p.code !== 'storey_in_air')).toEqual([]);
};

describe('the lie of the land', () => {
  test('a plot without sets is as level as it always was', () => {
    const land = landOf(generateHouse({ seed: 3, style: 'safranbolu' }));
    expect(land.flat).toBe(true);
    expect(land.at(5, 5)).toBe(0);
    expect(floorsUnder(generateHouse({ seed: 3, style: 'safranbolu' }))).toBeNull();
  });
  test('the highest set counts, rooms of the ground storey are dug in', () => {
    const land = landOf(
      hillside([
        { x: 0, z: 0, w: 50, d: 24, h: 280 },
        { x: 0, z: 0, w: 50, d: 6, h: 420 },
      ]),
    );
    expect([land.cell(2, 2), land.cell(2, 10), land.cell(2, 30)]).toEqual([420, 280, 0]);
    expect(land.cell(16, 22)).toBe(0); // the stable
    expect(land.raw(16, 22)).toBe(280);
  });
  test('an upper storey stands on the set, its door leads to the garden, buried walls have no openings', () => {
    const h = hillside(),
      { openings, problems } = plan(h);
    expect(problems).toEqual([]);
    expect(openings.some(o => o.storey === 1 && o.k === 'd' && !o.other)).toBe(true);
    expect(checkHouse(h)).toEqual([]); // the hill carries what stands over it
    // the back of the ground storey lies against the hill
    expect(openings.filter(o => o.storey === 0 && o.axis === 'x' && o.line === 20)).toEqual([]);
    sound(h);
  });
  test('a set that follows a floor changes with it', () => {
    const h = hillside();
    h.floors[0].h = 320;
    expect(setCm(h, h.yard.sets![0])).toBe(320);
  });
  test('links and the checks of the server know sets', () => {
    const h = hillside();
    expect(decodeHouse(encodeHouse(h))?.yard.sets).toEqual(h.yard.sets);
    const bad = structuredClone(h) as unknown as { yard: { sets: unknown[] } };
    bad.yard.sets = [{ x: 0, z: 0, w: 50, d: 20, h: 99999 }];
    expect(validateHouse(bad).ok).toBe(false);
    bad.yard.sets = Array.from({ length: LIMITS.sets + 1 }, () => ({ x: 0, z: 0, w: 4, d: 4, h: 100 }));
    expect(validateHouse(bad).ok).toBe(false);
  });
});

describe('sets by hand', () => {
  test('a room becomes earth of the same place and size, level with the floor above', () => {
    const h = hillside([]),
      r = h.floors[0].rooms[0],
      next = S.roomToSet(h, r.id)!;
    expect(next.floors[0].rooms.some(q => q.id === r.id)).toBe(false);
    expect(next.yard.sets).toHaveLength(1);
    expect(next.yard.sets![0]).toMatchObject({ x: r.x, z: r.z, w: r.w, d: r.d, on: 1 });
    expect(landOf(next).cell(r.x + 1, r.z + 1)).toBe(floorCm(next, 1));
    expect(next.floors[1]).toEqual(h.floors[1]);
    sound(next);
  });
  test('it moves, grows and stays on the plot', () => {
    let h = S.addSet(hillside([]), { x: 2, z: 2, w: 8, d: 8 })!;
    h = S.placeSet(h, 0, { x: 4, z: 3, w: 8, d: 8 })!;
    expect(h.yard.sets![0]).toMatchObject({ x: 4, z: 3 });
    h = S.pullSet(h, 0, 3, 2)!;
    expect(h.yard.sets![0]).toMatchObject({ x: 2, w: 10 });
    expect(S.placeSet(h, 0, { x: -1, z: 3, w: 8, d: 8 })).toBeNull();
    expect(S.pullSet(h, 0, 3, -9)).toBeNull();
    sound(h);
  });
  test('near a floor the height snaps to it, elsewhere it is free', () => {
    let h = S.addSet(hillside([]), { x: 0, z: 30, w: 10, d: 8 }, 120)!;
    expect(h.yard.sets![0].on).toBeUndefined();
    h = S.setHeight(h, 0, 272);
    expect(h.yard.sets![0]).toMatchObject({ on: 1, h: 280 });
    h = S.setHeight(h, 0, 200);
    expect(h.yard.sets![0].on).toBeUndefined();
    expect(setCm(h, h.yard.sets![0])).toBe(200);
  });
  test('top, steps and removal', () => {
    let h = S.addSet(hillside([]), { x: 0, z: 28, w: 14, d: 8 }, 120)!;
    expect(S.stepsSeen(h, 0)).toBe(1);
    h = S.setTop(h, 0, 'toprak');
    expect(h.yard.sets![0].top).toBe('toprak');
    h = S.setTop(h, 0, null);
    expect('top' in h.yard.sets![0]).toBe(false);
    h = S.dropSteps(h, 0);
    expect(S.stepsSeen(h, 0)).toBe(0);
    h = S.addSteps(h, 0)!;
    expect(S.stepsSeen(h, 0)).toBe(1);
    expect('sets' in S.removeSet(h, 0).yard).toBe(false);
  });
  test('a ready slope rises behind the house, another one takes its place, own sets stay', () => {
    for (const seed of [1, 2, 3, 4]) {
      const h = generateHouse({ seed, style: 'dogu', plot: 'duz' }),
        two = S.slope(h, 2)!,
        three = S.slope(two, 3)!;
      expect(two.yard.sets!.map(s => s.h)).toEqual([120, 240]);
      expect(two.floors).toEqual(h.floors);
      expect(three.yard.sets).toHaveLength(3);
      expect(S.stepsSeen(two, 0) + S.stepsSeen(two, 1)).toBe(2);
      sound(two);
      sound(three);
      const own = S.autoSet(two)!;
      expect(S.slope(own, 3)!.yard.sets).toHaveLength(4);
    }
  });
  test('a tap on the card always finds a place', () => {
    for (const seed of [1, 5, 9]) {
      const h = S.autoSet(generateHouse({ seed, plot: 'duz' }))!;
      expect(h.yard.sets).toHaveLength(1);
      sound(h);
    }
  });
});

test.each([1, 2, 3, 4, 5, 6])(
  'whatever is done with sets, the house stays sound (%i)',
  seed => {
    const r = random(seed, 99);
    let h = generateHouse({ seed: seed * 7 });
    for (let i = 0; i < 24; i++) {
      const n = S.setsOf(h).length,
        at = n ? r.int(0, n - 1) : 0,
        Y = h.yard,
        rect = { x: r.int(Y.x, Y.x + Y.w - 6), z: r.int(Y.z, Y.z + Y.d - 6), w: r.int(2, 14), d: r.int(2, 14) };
      const next = r.pick([
        () => S.addSet(h, rect, r.pick([undefined, 60, 150, 300])),
        () => S.autoSet(h),
        () => (n ? S.placeSet(h, at, rect) : null),
        () => (n ? S.pullSet(h, at, r.int(0, 3) as 0 | 1 | 2 | 3, r.int(-3, 3)) : null),
        () => (n ? S.setHeight(h, at, r.int(20, 700)) : null),
        () => (n ? S.addSteps(h, at) : null),
        () => (n ? S.removeSet(h, at) : null),
        () => (h.floors[0].rooms[1] ? S.roomToSet(h, r.pick(h.floors[0].rooms).id) : null),
        () => S.slope(h, r.int(2, 3)),
        () => setYard(h, 'z', r.int(16, 60)),
      ])();
      if (!next) continue;
      h = next;
      sound(h);
      if (i % 8 === 0) {
        const m = buildModel(h, 'low');
        expect(m.sections.shell.position.every(Number.isFinite)).toBe(true);
        expect(m.sections.site.position.every(Number.isFinite)).toBe(true);
      }
    }
  },
  60000,
);

describe('on foot', () => {
  const h = S.slope(blankHouse(generateHouse({ seed: 2, style: 'dogu' })), 2)!,
    floors = floorsUnder(h)!,
    solid = barriers(h),
    f = landOf(h).flights[0];
  test('steps lead up, the wall of a set does not', () => {
    const [x, z] = f.foot,
      at = { x: x / 2 + 0.25, y: 1.6, z: z / 2 + 0.25 };
    const go = (tx: number, tz: number) => stride(at, tx - at.x, tz - at.z, solid, floors);
    const b = f.stair.boxes,
      mid = (b.z0 + b.z1) / 2;
    if (f.stair.mode === 'along') go(at.x, mid);
    go((b.x0 + b.x1) / 2, f.stair.mode === 'along' ? mid : at.z);
    go((f.stair.landing[0] + f.stair.landing[1]) / 2, at.z);
    go((f.head[0] + 0.5) / 2, (f.head[1] + 0.5) / 2);
    expect(at.y).toBeCloseTo(1.6 + f.y1, 2);

    const low = { x: h.yard.x / 2 + 1, y: 1.6, z: (h.yard.z + h.yard.d) / 2 - 1 };
    stride(low, 0, -40, solid, floors);
    expect(low.y).toBeCloseTo(1.6, 2);
    expect(floors(low.x, low.z)[0]).toBe(0);
  });
  test('nobody walks over the edge', () => {
    const at = { x: h.yard.x / 2 + 1, y: 1.6 + 2.4, z: h.yard.z / 2 + 1 };
    stride(at, 0, 40, solid, floors);
    expect(floors(at.x, at.z)[0]).toBeCloseTo(2.4);
  });
});
