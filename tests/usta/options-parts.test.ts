import { describe, expect, it } from 'vitest';
import { OPTIONS } from '../../app/core/options.ts';
import { validateHouse } from '../../app/core/validate.ts';
import { hasText } from './houses.ts';
import { houses, run } from './run.ts';

const groups = OPTIONS.filter(g => ['cumba', 'hayat', 'cati', 'avlu'].includes(g.tab));
/** groups that rebuild the house are slow: a sample of the houses is enough for them */
const REBUILD = new Set(['style', 'plan', 'planMore', 'size', 'storeys']);

describe('options of the parts: bays, gallery, roof, yard', () => {
  const choices = groups.filter(g => g.kind === 'choice');
  const small = run(
    choices.filter(g => !REBUILD.has(g.id)),
    houses,
  );
  const big = run(
    choices.filter(g => REBUILD.has(g.id)),
    houses.filter((_, i) => i % 8 === 0),
  );

  it('every card gives a valid, visibly different house that reports the choice', () => {
    expect([...small.bad, ...big.bad].slice(0, 12)).toEqual([]);
  });

  it('a fix makes its card available', () => {
    const stuck: string[] = [];
    for (const [name, [h, g, item]] of [...small.fixes, ...big.fixes]) {
      const c = item.fix!.apply(h);
      const after = g.items(c).find(i => i.id === item.id);
      if (!validateHouse({ ...c, name: 'Ev' }).ok || !after || (after.off && after.off === item.off)) stuck.push(name);
    }
    expect(stuck).toEqual([]);
  });

  it('has a text for every key', () => {
    const keys = new Set([
      ...small.keys,
      ...big.keys,
      ...groups.flatMap(g => [g.title, ...g.items(houses[0]).map(i => i.label)]),
    ]);
    expect([...keys].filter(k => !hasText(k))).toEqual([]);
  });

  it('counters add and remove one thing', () => {
    const bad: string[] = [];
    let added = 0,
      tried = 0;
    for (const h of houses.filter((_, i) => i % 6 === 0))
      for (const g of groups.filter(x => x.kind === 'counter')) {
        for (const item of g.items(h)) {
          if (item.off) continue;
          tried++;
          const c = g.add!(h, item.id);
          if (c === h) continue;
          added++;
          if (g.count!(c, item.id) !== g.count!(h, item.id) + 1) bad.push(`add ${item.id}`);
          if (!validateHouse({ ...c, name: 'Ev' }).ok) bad.push(`invalid ${item.id}`);
          if (g.count!(g.remove!(c, item.id), item.id) !== g.count!(h, item.id)) bad.push(`remove ${item.id}`);
        }
      }
    expect(bad).toEqual([]);
    expect(added / tried).toBeGreaterThan(0.9);
  }, 60000);
});
