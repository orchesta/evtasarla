// Building by hand: whatever is clicked, the result is a house that can be saved, built and shown.
import { expect, test } from 'vitest';
import { buildModel } from '../../app/core/build/index.ts';
import * as E from '../../app/core/edit.ts';
import { generateHouse, random } from '../../app/core/generate.ts';
import type { House, Side } from '../../app/core/model.ts';
import { BAY_KINDS, DOOR_IDS, FINISH_IDS, ROOM_KINDS, STYLE_IDS, UNIT, WINDOW_IDS } from '../../app/core/model.ts';
import { validateHouse } from '../../app/core/validate.ts';
import walls from './walls.json' with { type: 'json' };

const start = (style = 'ege' as House['style']) => E.blankHouse(generateHouse({ seed: 5, style }));
const sound = (h: House) => {
  const v = validateHouse(h);
  expect(v.errors).toEqual([]);
  expect(E.layoutOf(h).problems.filter(p => p.code === 'room_overlap')).toEqual([]);
};
const has = <T>(v: T | null): T => {
  expect(v).not.toBeNull();
  return v!;
};

test('from an empty plot to a two storey house with a bay', () => {
  let h = start();
  expect(E.isBlank(h)).toBe(true);
  sound(h);
  expect(buildModel(h).layout.openings).toEqual([]);
  h = has(E.autoRoom(h, 0, 'taslik'));
  h = has(E.autoRoom(h, 0, 'mutfak'));
  h = has(E.autoRoom(h, 0, 'ahir'));
  h = has(E.addStorey(h));
  expect(h.floors).toHaveLength(2);
  expect(h.floors[1].rooms.map(r => r.k)).toEqual(['sofa', 'oda', 'oda']);
  const r = h.floors[1].rooms[0];
  h = has(E.addBay(h, 1, r.id, 2, 'kutu', (r.x + r.w / 2) * UNIT));
  sound(h);
  const m = buildModel(h);
  expect(m.picks.some(p => p.kind === 'cumba')).toBe(true);
  expect(m.picks.some(p => p.kind === 'roof')).toBe(true);
  expect(m.layout.stairs.length + m.layout.inner.length).toBeGreaterThan(0);
  expect(m.layout.problems).toEqual([]);
});

test('one wall can get a window without losing the others, and give it back', () => {
  let h = has(E.autoRoom(start(), 0, 'oda'));
  const r = h.floors[0].rooms[0],
    on = (x: House) => E.layoutOf(x).openings.filter(o => o.face === 0).length;
  const was = on(h);
  // dropped on a window it takes its place
  const first = E.layoutOf(h).openings.find(o => o.face === 0)!;
  const swapped = has(E.addOpening(h, 0, r.id, 0, 'w', 'kucuk', first.c));
  expect(on(swapped)).toBe(was);
  expect(E.layoutOf(swapped).openings.filter(o => o.t === 'kucuk')).toHaveLength(1);
  h = E.setFace(h, 0, r.id, 0, 'blind');
  expect(on(h)).toBe(0);
  h = has(E.stretch(E.setFace(h, 0, r.id, 0, 'auto'), 'x', 14));
  const wide = h.floors[0].rooms[0],
    many = on(h);
  h = has(E.addOpening(h, 0, wide.id, 0, 'w', 'kucuk', (wide.x + 1.5) * UNIT));
  expect(on(h)).toBe(many + 1);
  sound(h);
  const i = E.layoutOf(h).openings.findIndex(o => o.face === 0 && o.t === 'kucuk');
  const at = E.layoutOf(h).openings[i].c;
  const moved = has(E.moveOpening(h, i, at + 0.25));
  expect(E.layoutOf(moved).openings.find(o => o.t === 'kucuk' && o.face === 0)!.c).toBeCloseTo(at + 0.25, 1);
  expect(on(has(E.removeOpening(h, i)))).toBe(many);
});

test('a bay keeps its windows when its wall is drawn by hand', () => {
  let h = has(E.addStorey(has(E.addRoom(start(), 0, 'oda', { x: 10, z: 10, w: 14, d: 10 }))));
  h = has(E.addBay(h, 1, 1, 2, 'kutu', 10));
  const front = (x: House) => E.layoutOf(x).openings.filter(o => o.storey === 1 && o.face === 2 && o.line > 20).length;
  expect(front(h)).toBeGreaterThan(0);
  const n = front(h);
  expect(front(has(E.addOpening(h, 1, 1, 2, 'd', 'tek', 5.8)))).toBe(n);
});

test('pulling a shared wall moves both rooms; the whole house stretches without gaps', () => {
  let h = has(E.addRoom(start(), 0, 'oda', { x: 6, z: 8, w: 8, d: 8 }));
  h = has(E.addRoom(h, 0, 'mutfak', { x: 14, z: 8, w: 8, d: 8 }));
  const p = E.pullSide(h, 0, 1, 1, 2).house!;
  expect(p.floors[0].rooms.map(r => [r.x, r.w])).toEqual([
    [6, 10],
    [16, 6],
  ]);
  expect(E.pullSide(h, 0, 1, 1, 6).no).toBe('tooSmall');
  const s = has(E.stretch(h, 'x', 24));
  expect(E.extent(s)).toMatchObject({ x: 6, w: 24 });
  expect(s.yard.w).toBe(h.yard.w + 8);
  expect(s.floors[0].rooms[0].x + s.floors[0].rooms[0].w).toBe(s.floors[0].rooms[1].x);
  expect(E.stretch(h, 'x', 4)).toBeNull();
  sound(s);
});

test.each(STYLE_IDS)(
  'random building in %s never breaks',
  style => {
    const r = random(STYLE_IDS.indexOf(style), 77);
    let h = r.chance(0.5) ? start(style) : generateHouse({ seed: r.int(1, 999), style }),
      done = 0;
    for (let i = 0; i < 45; i++) {
      const s = r.int(0, h.floors.length - 1),
        room = h.floors[s].rooms.length ? r.pick(h.floors[s].rooms) : null,
        side = r.int(0, 3) as Side;
      const u = room ? ((side % 2 ? room.z : room.x) + r.next() * (side % 2 ? room.d : room.w)) * UNIT : 0,
        n = E.layoutOf(h).openings.length;
      const next = r.pick([
        () => E.autoRoom(h, s, r.pick(ROOM_KINDS)),
        () => {
          const p = E.snapRoom(h, s, 'oda', r.int(0, 36), r.int(0, 32), 7, 7);
          return p.no ? null : E.addRoom(h, s, 'oda', p.rect);
        },
        () => E.addStorey(h),
        () => (r.chance(0.3) ? E.dropStorey(h) : null),
        () => room && E.pullSide(h, s, room.id, side, r.int(-3, 3)).house,
        () => room && E.moveRoom(h, s, room.id, room.x + r.int(-2, 2), room.z + r.int(-2, 2)),
        () => (room && r.chance(0.3) ? E.removeRoom(h, s, room.id) : null),
        () => room && E.copyRoom(h, s, room.id),
        () => room && E.setRoomKind(h, s, room.id, r.pick(ROOM_KINDS)),
        () => room && E.setRoomFinish(h, s, room.id, r.pick(FINISH_IDS)),
        () => E.stretch(h, r.pick(['x', 'z'] as const), r.int(8, 40)),
        () => E.setYard(h, r.pick(['x', 'z'] as const), r.int(16, 70)),
        () => E.setStoreyHeight(h, s, r.int(150, 520)),
        () => room && E.addOpening(h, s, room.id, side, 'w', r.pick(WINDOW_IDS), u),
        () => room && E.addOpening(h, s, room.id, side, 'd', r.pick(DOOR_IDS), u),
        () => (n ? E.moveOpening(h, r.int(0, n - 1), u) : null),
        () => (n ? E.removeOpening(h, r.int(0, n - 1)) : null),
        () => room && E.addBay(h, s, room.id, side, r.pick(BAY_KINDS), u),
        () => (room?.bays ? E.changeBay(h, s, room.id, 0, { w: r.int(1, 8), d: r.int(0, 4) }) : null),
        () => (room?.bays ? E.removeBay(h, s, room.id, 0) : null),
      ])();
      if (!next || next === h) continue;
      h = next;
      done++;
      sound(h);
      if (done % 6 === 0) {
        const m = buildModel(h, 'low');
        expect(m.sections.shell.position.every(Number.isFinite)).toBe(true);
        expect(m.sections.roof.position.every(Number.isFinite)).toBe(true);
      }
    }
    expect(done).toBeGreaterThan(12);
  },
  60000,
);

test('a window never leaves its wall: such a house could be neither published nor opened again', () => {
  // two houses built by hand in 1.0.2, just before the step that broke them
  const [remove, move] = walls as unknown as { i: number; u: number; house: House }[];
  for (const { house } of [remove, move]) sound(house);
  sound(has(E.removeOpening(remove.house, remove.i)));
  expect(E.moveOpening(move.house, move.i, move.u)).toBeNull();
});
