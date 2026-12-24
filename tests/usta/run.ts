import type { OptionGroup, OptionItem } from '../../app/core/contracts.ts';
import type { House } from '../../app/core/model.ts';
import { resolveSpec } from '../../app/core/spec.ts';
import { validateHouse } from '../../app/core/validate.ts';
import { generated, layoutOf, READY } from './houses.ts';

export const houses = [...READY.map(r => r.house), ...generated(39)];
/** layout problems that count, and what a player can see: resolved look, openings and stairs, things in the yard, sky */
const measured = new WeakMap<House, { faults: string[]; look: string }>();
export const measure = (h: House) => {
  let m = measured.get(h);
  if (!m) {
    const l = layoutOf(h);
    measured.set(
      h,
      (m = {
        faults: l.problems.map(p => p.code).filter(c => c !== 'opening_under_roof'),
        look: JSON.stringify([resolveSpec(h), { ...l, problems: null }, h.props, h.env]),
      }),
    );
  }
  return m;
};
/** a few groups only change the model that is built from the house */
const changed = (a: House, b: House, group: string) =>
  measure(a).look !== measure(b).look ||
  (['bay', 'cumbaPlace', 'bayDepth', 'pediment'].includes(group) &&
    JSON.stringify(a.floors) !== JSON.stringify(b.floors)) ||
  (['yardSize', 'lane'].includes(group) && JSON.stringify(a.yard) !== JSON.stringify(b.yard));

export interface Report {
  bad: string[];
  keys: Set<string>;
  fixes: Map<string, [House, OptionGroup, OptionItem]>;
}
export function run(groups: OptionGroup[], list: House[]): Report {
  const out: Report = { bad: [], keys: new Set(), fixes: new Map() };
  list.forEach((h, n) => {
    const frozen = JSON.stringify(h);
    for (const g of groups) {
      out.keys.add(g.title);
      if (g.visible && !g.visible(h)) continue;
      const items = g.items(h),
        current = g.value?.(h);
      if (current != null && !items.some(i => i.id === current))
        out.bad.push(`${g.id} ${n}: value ${current} has no card`);
      for (const item of items) {
        const where = `${g.id}.${item.id} house ${n}`;
        out.keys.add(item.label);
        if (item.off) {
          out.keys.add(item.off);
          if (item.id === current) out.bad.push(`${where}: the current choice is off`);
          if (item.fix) {
            out.keys.add(item.fix.label);
            out.fixes.set(`${g.id} ${item.off}`, [h, g, item]);
          }
          continue;
        }
        if (g.kind === 'counter') continue;
        const c = g.choose!(h, item.id);
        const v = validateHouse({ ...c, name: c.name || 'Ev' });
        if (!v.ok) out.bad.push(`${where}: invalid ${JSON.stringify(v.errors[0])}`);
        if (g.value!(c) !== item.id) out.bad.push(`${where}: value is ${g.value!(c)}`);
        if (g.choose!(c, item.id) !== c) out.bad.push(`${where}: a second tap changes the house`);
        if (measure(c).faults.length > measure(h).faults.length) out.bad.push(`${where}: layout ${measure(c).faults}`);
        // a number of chimneys may equal what 'as usual' gives
        if (current !== item.id && g.id !== 'chimney' && !changed(h, c, g.id))
          out.bad.push(`${where}: nothing to see (was ${current})`);
      }
    }
    if (JSON.stringify(h) !== frozen) out.bad.push(`house ${n} was mutated`);
  });
  return out;
}
