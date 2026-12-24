// The things that once went wrong, each with a small house that shows it.

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { buildModel } from '../../app/core/build/index.ts';
import { KIT } from '../../app/core/build/kit.ts';
import { makeContext } from '../../app/core/context.ts';
import type { ReadyHouse, Roof } from '../../app/core/model.ts';
import ready from '../../app/data/houses.json' with { type: 'json' };
import { F, H, R } from '../geo/fixtures.ts';
import { checkModel } from './checks.ts';

const up = (kind: 'balkon' | 'kutu', roof?: Partial<Roof>, d = 2) =>
  H([F(R(1, 'kiler', 0, 0, 10, 8)), F(R(1, 'oda', 0, 0, 10, 8, { bays: [{ side: 2, pos: 2, w: 6, d, kind }] }))], {
    roof,
  });

describe('open balconies', () => {
  for (const d of [1, 3])
    for (const roof of [undefined, { kind: 'flat' as const, cover: 'toprak' as const, pitch: 0 }]) {
      it(`have a floor, a railing and a door, and no walls (depth ${d}, ${roof ? 'flat' : 'pitched'} roof)`, () => {
        const h = up('balkon', roof, d),
          m = buildModel(h);
        checkModel(h, m, 'balkon');
        // the wall of the room runs on along the grid line z = 4 m; nothing tappable as wall sticks out in front of it
        for (const p of m.picks)
          if (p.kind === 'wall' && p.storey === 1) assert.ok(p.box.max[2] < 4.6, `a wall at z ${p.box.max[2]}`);
        const bay = m.picks.filter(p => p.kind === 'cumba');
        assert.equal(bay.length, 1);
        const inFront = m.kit.filter(k => k.z > 3.9 && k.x > 0.9 && k.x < 4.1 && k.y > 2.9);
        assert.ok(
          inFront.some(k => KIT[k.part].category === 'door'),
          'no door',
        );
        assert.ok(
          inFront.some(k => k.part.startsWith('str_rail_')),
          'no railing',
        );
      });
    }
  it('are closed volumes for the other kinds of bay', () => {
    const m = buildModel(up('kutu'));
    assert.ok(m.picks.some(p => p.kind === 'cumba' && p.box.max[2] > 4.6));
  });
});

describe('what sits on a roof', () => {
  for (const top of ['kubbe', 'kirlangic', 'isiklik'] as const)
    for (const flat of [false, true]) {
      it(`${top} on a ${flat ? 'flat' : 'pitched'} roof rests on it`, () => {
        const h = H([F(R(1, 'sofa', 0, 0, 10, 10, { top }))], {
          roof: flat ? { kind: 'flat', cover: 'toprak', pitch: 0 } : { pitch: 30 },
        });
        const m = buildModel(h),
          c = makeContext(h);
        checkModel(h, m, top);
        if (top === 'kirlangic')
          assert.ok(
            m.kit.some(k => k.part === 'roof_kirlangic_mound'),
            'no mound',
          );
        // the base goes down to the lowest tile under it
        const s = m.sections.roof;
        let low = Infinity;
        for (let v = 0; v < s.vertexCount; v++)
          if (Math.abs(s.position[v * 3] - 2.5) < 2.4 && Math.abs(s.position[v * 3 + 2] - 2.5) < 2.4)
            low = Math.min(low, s.position[v * 3 + 1]);
        assert.ok(low <= c.base[0] + c.height[0] + 0.5, `floats at ${low}`);
      });
    }
  it('is left out when a storey stands on the room', () => {
    const h = H([F(R(1, 'sofa', 0, 0, 8, 8, { top: 'kubbe' })), F(R(1, 'oda', 0, 0, 8, 8))]);
    checkModel(h, buildModel(h), 'covered dome');
  });
});

describe('walls under lower roofs', () => {
  it('end below the tiles', () => {
    for (const { id, house } of ready as unknown as ReadyHouse[]) {
      const c = makeContext(house),
        s = buildModel(house).sections.shell;
      let worst = 0;
      c.roofs.forEach((roof, i) => {
        if (!roof || roof.pitch <= 0) return;
        const above = c.storeys[i + 1],
          plate = c.base[i] + c.height[i];
        for (let v = 0; v < s.vertexCount; v++) {
          const x = s.position[v * 3],
            y = s.position[v * 3 + 1],
            z = s.position[v * 3 + 2];
          if (y < plate - 1 || y > plate + 0.25) continue;
          const q = roof.y(x, z);
          if (Number.isNaN(q)) continue;
          // walls of the storey above stand through this roof, and rightly
          if (
            above &&
            [-0.55, 0, 0.55].some(dx =>
              [-0.55, 0, 0.55].some(dz => above.grid.get(Math.floor((x + dx) * 2), Math.floor((z + dz) * 2))),
            )
          )
            continue;
          worst = Math.max(worst, y - plate - q);
        }
      });
      assert.ok(worst < 0.1, `${id}: ${worst.toFixed(2)} m through the tiles`);
    }
  });
});

describe('an open side of a closed room', () => {
  it('is an opening, not a wall', () => {
    const h = H([F(R(1, 'ahir', 0, 0, 10, 8, { open: [2] }))]),
      m = buildModel(h);
    checkModel(h, m, 'open side');
    assert.ok(!m.layout.openings.some(o => o.face === 2 && o.k === 'w'));
  });
});
