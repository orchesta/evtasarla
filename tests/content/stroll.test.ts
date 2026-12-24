import { expect, test } from 'vitest';
import { addRoom, blankHouse, fitOut, layoutOf } from '../../app/core/edit.ts';
import { generateHouse } from '../../app/core/generate.ts';
import type { House, RoomKind } from '../../app/core/model.ts';
import { barriers, lookout, stride } from '../../app/core/stroll.ts';

function home(): House {
  let h = blankHouse(generateHouse({ seed: 4, style: 'safranbolu' }));
  for (const [k, x, z, w, d] of [
    ['basoda', 8, 8, 12, 10],
    ['mutfak', 20, 8, 10, 10],
    ['oda', 8, 18, 11, 10],
    ['sofa', 19, 18, 11, 10],
  ] as [RoomKind, number, number, number, number][]) {
    h = addRoom(h, 0, k, { x, z, w, d })!;
    h = fitOut(h, 0, h.floors[0].rooms.at(-1)!.id) ?? h;
  }
  return h;
}
const h = home(),
  solid = barriers(h),
  doors = layoutOf(h).openings.filter(o => o.k === 'd');

test('walls stop a walker, on either side and however fast', () => {
  let tried = 0;
  for (const r of h.floors[0].rooms) {
    // towards the corners, except where a door leads out
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const at = {
        x: (r.x + r.w / 2 + (dx * (r.w - 3)) / 2) / 2,
        y: 1.6,
        z: (r.z + r.d / 2 + (dz * (r.d - 3)) / 2) / 2,
      };
      if (
        doors.some(
          o => Math.hypot((o.axis === 'x' ? o.c : o.line / 2) - at.x, (o.axis === 'x' ? o.line / 2 : o.c) - at.z) < 1.3,
        )
      )
        continue;
      tried++;
      stride(at, dx * 6, 0, solid);
      stride(at, 0, dz * 6, solid);
      expect(at.x > r.x / 2 && at.x < (r.x + r.w) / 2 && at.z > r.z / 2 && at.z < (r.z + r.d) / 2, r.k).toBe(true);
    }
  }
  expect(tried).toBeGreaterThan(8);
});

test('every door lets a walker through', () => {
  expect(doors.length).toBeGreaterThan(3);
  for (const o of doors)
    for (const s of [1, -1]) {
      const line = o.line / 2,
        at = o.axis === 'x' ? { x: o.c, y: 1.6, z: line - s } : { x: line - s, y: 1.6, z: o.c };
      stride(at, o.axis === 'x' ? 0 : 2 * s, o.axis === 'x' ? 2 * s : 0, solid);
      expect(o.axis === 'x' ? at.z : at.x).toBeCloseTo(line + s, 3);
    }
});

test('walking starts in the room, with at least two metres in view', () => {
  for (const r of h.floors[0].rooms) {
    const at = lookout(h, 0, r.id)!,
      a = (at.az * Math.PI) / 180;
    expect(at.x > r.x / 2 && at.x < (r.x + r.w) / 2 && at.z > r.z / 2 && at.z < (r.z + r.d) / 2).toBe(true);
    const to = { ...at };
    stride(to, -2 * Math.sin(a), -2 * Math.cos(a), solid);
    expect(Math.hypot(to.x - at.x, to.z - at.z)).toBeGreaterThan(1.9);
  }
});
