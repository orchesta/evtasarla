import { expect, test } from 'vitest';
import { buildModel } from '../../app/core/build/index.ts';
import type { House } from '../../app/core/model.ts';
import ready from '../../app/data/houses.json' with { type: 'json' };
import { findRound, spotAt, WALKERS } from '../../app/render/herd.ts';

const houses = ready as unknown as { id: string; house: House }[];

test('animals walk round and come home, never through a wall or over the edge', () => {
  let walkers = 0,
    rounds = 0;
  for (const { id, house } of houses) {
    const m = buildModel(house);
    for (const k of m.kit) {
      if (!WALKERS[k.part]) continue;
      walkers++;
      const r = findRound(k, m);
      if (!r) continue;
      rounds++;
      expect(findRound(k, m)).toEqual(r);
      expect(spotAt(r, 0)).toEqual({ x: k.x, z: k.z, rotY: k.rotY, step: 0 });
      const end = spotAt(r, r.total - 1e-6);
      expect(Math.hypot(end.x - k.x, end.z - k.z)).toBeLessThan(1e-3);
      expect(Math.cos(end.rotY - k.rotY)).toBeCloseTo(1, 5);
      const solid = m.picks.filter(
        (p, i) => i !== k.pick && p.kind !== 'ground' && p.box.min[1] <= 0.7 && p.box.max[1] >= 0.06,
      );
      let last = spotAt(r, 0);
      for (let t = 0; t < r.total; t += 0.1) {
        const s = spotAt(r, t);
        // no leaps
        expect(Math.hypot(s.x - last.x, s.z - last.z)).toBeLessThan(0.1);
        last = s;
        expect(Math.hypot(s.x - k.x, s.z - k.z)).toBeLessThanOrEqual(r.gait.far + 1e-6);
        const inside = solid.find(({ box: b }) => s.x > b.min[0] && s.x < b.max[0] && s.z > b.min[2] && s.z < b.max[2]);
        expect(inside && `${id}: ${k.part} in ${inside.kind} ${inside.index}`).toBeUndefined();
      }
    }
  }
  expect(walkers).toBeGreaterThan(20);
  expect(rounds / walkers).toBeGreaterThan(0.6);
});
