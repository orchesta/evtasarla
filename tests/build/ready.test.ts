import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { buildModel } from '../../app/core/build/index.ts';
import { KIT } from '../../app/core/build/kit.ts';
import type { House, ReadyHouse } from '../../app/core/model.ts';
import { STAGES } from '../../app/core/model.ts';
import ready from '../../app/data/houses.json' with { type: 'json' };
import { checkModel, same } from './checks.ts';

const houses = ready as unknown as ReadyHouse[];

describe('the ready houses', () => {
  const stages = new Set<number>();
  it('build, within the triangle budget, the same way twice', () => {
    for (const { id, house } of houses) {
      const high = buildModel(house),
        low = buildModel(house, 'low');
      checkModel(house, high, id);
      checkModel(house, low, `${id} low`);
      assert.ok(high.stats.triangles <= 200_000, `${id}: ${high.stats.triangles} triangles at detail high`);
      // The aim for low is 80k. The builder cannot reach it while single windows, doors and props have 500 to 4000 triangles
      // and no light version; these two limits keep what it has won.
      assert.ok(low.stats.triangles <= 150_000, `${id}: ${low.stats.triangles} triangles at detail low`);
      const own = Object.values(low.sections).reduce((n, s) => n + s.indexCount / 3, 0);
      assert.ok(own <= 60_000, `${id}: ${own} triangles of its own at detail low`);
      for (const s of Object.values(high.sections))
        for (let v = 0; v < s.vertexCount; v++) stages.add(s.aData[v * 4 + 2]);
      for (const k of high.kit) stages.add(k.stage);
    }
    same(buildModel(houses[0].house), buildModel(houses[0].house), houses[0].id);
  }, 60_000);

  it('build at detail fine: rounder tiles, everything else as at detail high', () => {
    let rounder = 0;
    for (const { id, house } of houses) {
      const high = buildModel(house),
        fine = buildModel(house, 'fine');
      checkModel(house, fine, `${id} fine`);
      assert.ok(fine.stats.triangles <= 280_000, `${id}: ${fine.stats.triangles} triangles at detail fine`);
      // the biggest houses are built thriftier at detail high, but not here
      if (fine.stats.triangles <= 200_000) {
        assert.deepEqual(fine.kit, high.kit, id);
        assert.deepEqual(fine.picks, high.picks, id);
      }
      if (fine.stats.triangles > high.stats.triangles) rounder++;
    }
    assert.ok(rounder > 0);
  }, 60_000);

  it('uses every build stage from 0 to 7', () => {
    assert.deepEqual(
      [...stages].sort((a, b) => a - b),
      Array.from({ length: STAGES }, (_, i) => i),
    );
  });

  it('puts walls and their openings in the stage of their storey', () => {
    const { house } = houses.find(h => h.house.floors.length > 2)!;
    const m = buildModel(house);
    for (const k of m.kit) {
      if (KIT[k.part].category !== 'window') continue;
      assert.ok(k.stage === 2 || k.stage === 3 || k.stage === 6, `${k.part} in stage ${k.stage}`);
    }
    for (const p of m.picks.filter(q => q.kind === 'window'))
      assert.ok(m.layout.openings[p.index!].storey === p.storey);
  });

  it('gives an unchanged section back as the same object', () => {
    const h: House = structuredClone(houses[0].house),
      a = buildModel(h);
    h.env = { ...h.env, time: 'night' };
    const b = buildModel(h, 'high', a);
    assert.ok(
      a.sections.shell === b.sections.shell &&
        a.sections.roof === b.sections.roof &&
        a.sections.site === b.sections.site,
    );
  });
});
