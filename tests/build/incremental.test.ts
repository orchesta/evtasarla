// A house changed step by step must look exactly like the same house built in one go: the parts kept from the build before
// may only be those that the change really leaves alone.
import { expect, it } from 'vitest';
import { buildModel } from '../../app/core/build/index.ts';
import type { BuiltModel } from '../../app/core/contracts.ts';
import type { House } from '../../app/core/model.ts';
import { OPTIONS } from '../../app/core/options.ts';
import houses from '../../app/data/houses.json';

const ready = (houses as unknown as { id: string; house: House }[]).map(r => [r.id, r.house] as const);

/** a generator with a fixed start, so that a failure can be repeated */
function dice(seed: number): (n: number) => number {
  let s = seed;
  return n => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

/** a short text for everything that is drawn or can be tapped */
function print(m: BuiltModel): Record<string, number> {
  const out: Record<string, number> = {};
  const sum = (a: ArrayLike<number>, n: number) => {
    let h = n;
    for (let i = 0; i < n; i++) h = (Math.imul(h, 31) + Math.round(a[i] * 1000)) | 0;
    return h;
  };
  for (const [id, b] of Object.entries(m.sections)) {
    out[`${id}.position`] = sum(b.position, b.vertexCount * 3);
    out[`${id}.color`] = sum(b.color, b.vertexCount * 4);
    out[`${id}.data`] = sum(b.aData, b.vertexCount * 4);
    out[`${id}.index`] = sum(b.index, b.indexCount);
  }
  const text = JSON.stringify([m.kit, m.picks.map(p => [p.kind, p.storey, p.room, p.side, p.index, p.box])]);
  out.things = sum(
    Array.from(text, c => c.charCodeAt(0)),
    text.length,
  );
  return out;
}

/** every other way up to the first floor: stairs belong to the upper storey but change the paths in the yard */
it.each([0, 1, 2])('another stair gives the same picture as building anew, part %i', part => {
  const stairs = OPTIONS.filter(g => g.id === 'stair' || g.id === 'stairMat');
  for (const [name, h] of ready.filter((_, i) => i % 3 === part))
    for (const g of stairs) {
      if (g.visible && !g.visible(h)) continue;
      const kept = buildModel(h);
      for (const item of g.items(h).filter(i => !i.off)) {
        const next = g.choose!(h, item.id);
        expect(print(buildModel(next, 'high', kept)), `${name}: ${g.id} = ${item.id}`).toEqual(print(buildModel(next)));
      }
    }
});

for (const [turn, detail] of (['high', 'low', 'fine'] as const).entries())
  it(`changing step by step gives the same picture as building anew, ${detail}`, () => {
    const roll = dice(11 + turn);
    for (const [name, first] of ready.filter((_, i) => i % 3 === turn)) {
      let h = first,
        kept = buildModel(h, detail);
      for (let step = 0, tries = 0; step < 6 && tries < 40; tries++) {
        const g = OPTIONS[roll(OPTIONS.length)];
        if (!g.choose || (g.visible && !g.visible(h))) continue;
        const items = g.items(h).filter(i => !i.off),
          item = items[roll(items.length)];
        const next = item && g.choose(h, item.id);
        if (!next || next === h) continue;
        h = next;
        step++;
        kept = buildModel(h, detail, kept);
        expect(print(kept), `${name}: ${g.id} = ${item.id}`).toEqual(print(buildModel(h, detail)));
      }
    }
  });
