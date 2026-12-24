import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { checkHouse, isProp, PARTS } from '../../app/core/check.ts';
import { addProp, generateHouse, generateOther, plansFor, replan, restyle } from '../../app/core/generate.ts';
import { planLayout } from '../../app/core/layout.ts';
import type { House, ReadyHouse } from '../../app/core/model.ts';
import { LIMITS, PLAN_IDS, PLOT_IDS, SIZE_IDS, STYLE_IDS } from '../../app/core/model.ts';
import { resolveSpec } from '../../app/core/spec.ts';
import { validateHouse } from '../../app/core/validate.ts';
import { difference, type Traits, traits } from '../../app/core/variety.ts';
import ready from '../../app/data/houses.json' with { type: 'json' };

function faults(h: House): string[] {
  const out = checkHouse(h).map(p => `${p.code} ${p.prop === undefined ? `${p.storey}:${p.room}` : h.props[p.prop].k}`);
  out.push(...planLayout(h, resolveSpec(h)).problems.map(p => `${p.code} ${p.storey}:${p.room ?? ''}`));
  const v = validateHouse(h);
  if (!v.ok) out.push(...v.errors.map(e => `${e.path} ${e.code}`));
  if (h.props.length > LIMITS.easyProps) out.push(`${h.props.length} props`);
  if (h.floors.some(f => f.rooms.length > LIMITS.roomsPerFloor)) out.push('too many rooms');
  return out;
}
// the machine may be busy: what is timed is the median below, not the test
vi.setConfig({ testTimeout: 60000 });
const options = (seed: number) => ({
  seed,
  style: STYLE_IDS[seed % 11],
  plan: PLAN_IDS[(seed * 5 + (seed >> 4)) % 12],
  size: SIZE_IDS[(seed >> 2) % 3],
  floors: 1 + ((seed >> 3) % 3),
  plot: PLOT_IDS[(seed + (seed >> 5)) % 4],
});

test('500 seeds over styles, plans, sizes and storeys: valid, clean, repeatable and quick', () => {
  const bad: string[] = [],
    times: number[] = [];
  for (let seed = 1; seed <= 500; seed++) {
    const o = options(seed),
      t = performance.now(),
      h = generateHouse(o);
    times.push(performance.now() - t);
    const f = faults(h);
    if (h.props.length < 12 || h.props.length > 28) f.push(`${h.props.length} props in a new house`);
    assert.deepEqual(
      [h.style, h.gen, h.floors.length],
      [o.style, { plan: o.plan, size: o.size, ...(o.plot === 'duz' ? {} : { plot: o.plot }) }, o.floors],
      `seed ${seed}`,
    );
    if (seed % 10 === 0) assert.deepEqual(generateHouse(o), h, `seed ${seed} is not repeatable`);
    if (f.length) bad.push(`seed ${seed} ${o.style} ${o.plan} ${o.size} ${o.floors}: ${f.slice(0, 4).join(' | ')}`);
  }
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} houses`);
  times.sort((a, b) => a - b);
  // about three times what it takes while all test files run side by side: finds a real slowdown, not a busy machine
  assert.ok(times[250] < 36, `median ${times[250].toFixed(1)} ms`);
});

test('plots: a hillside has earth behind the house, a corner a second street, and both survive another plan', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const o = options(seed),
      h = generateHouse(o);
    assert.equal(!!h.yard.sets?.length, o.plot === 'yamac', `seed ${seed}`);
    assert.equal(!!h.yard.lane, o.plot === 'kose', `seed ${seed}`);
    const b = replan(h, { size: o.size === 'l' ? 's' : 'l' });
    assert.deepEqual([b.gen!.plot, b.yard.lane], [h.gen!.plot, h.yard.lane], `replan ${seed}`);
    if (o.plot !== 'yamac') continue;
    // the earth moves with the back of the house, unless somebody shaped it
    const back = Math.min(...b.floors[0].rooms.map(r => r.z)),
      s = b.yard.sets![0];
    assert.ok(s.z + s.d >= back - 2, `replan ${seed}: a gap behind the house`);
    const own = structuredClone(h);
    own.yard.sets = [{ ...own.yard.sets![0], h: 70, on: undefined }];
    delete own.yard.sets[0].on;
    assert.equal(replan(own, { size: 's' }).yard.sets![0].h, 70);
  }
});

test('the dice: no two houses in a row are alike', () => {
  for (const style of STYLE_IDS) {
    let seen: Traits[] = [],
      plain = 0,
      chosen = 0,
      last: Traits | null = null;
    for (let i = 1; i <= 25; i++) {
      const a = traits(generateHouse({ seed: i * 31, style })),
        b = traits(generateOther({ seed: i * 31, style }, seen));
      if (last) plain += difference(a, last);
      last = a;
      if (seen.length) {
        const d = difference(b, seen[seen.length - 1]);
        chosen += d;
        assert.ok(d >= 3, `${style} ${i}: ${d}`);
      }
      seen = [...seen, b].slice(-4);
    }
    assert.ok(chosen > plain, `${style}: ${chosen} against ${plain}`);
  }
});

test('options left open: any seed, any province', () => {
  for (let seed = -5; seed < 80; seed++) {
    const h = generateHouse({ seed: seed * 7919, province: seed > 0 ? seed : undefined });
    assert.deepEqual(faults(h), [], `seed ${seed * 7919}`);
    assert.ok(plansFor(h.style).includes(h.gen!.plan));
  }
});

test('replan and restyle keep what the player chose', () => {
  for (let seed = 1; seed <= 33; seed++) {
    const h = generateHouse(options(seed));
    h.name = 'Bizim ev';
    h.env = { time: 'night', season: 'winter' };
    const b = replan(h, { plan: PLAN_IDS[(seed + 3) % 12], size: SIZE_IDS[seed % 3], floors: 1 + (seed % 3) });
    assert.deepEqual(faults(b), [], `replan ${seed}`);
    assert.deepEqual(
      [b.name, b.env, b.style, b.seed, b.province, b.look, b.yard.wall, b.floors.length],
      [h.name, h.env, h.style, h.seed, h.province, h.look, h.yard.wall, 1 + (seed % 3)],
    );
    const back = replan(b, { plan: h.gen!.plan, size: h.gen!.size, floors: h.floors.length });
    assert.deepEqual(faults(back), [], `replan back ${seed}`);
    const style = STYLE_IDS[(seed + 4) % 11],
      c = restyle(h, style);
    assert.deepEqual(faults(c), [], `restyle ${seed} to ${style}`);
    assert.deepEqual(
      [c.name, c.env, c.style, c.gen!.plan],
      [h.name, h.env, style, plansFor(style).includes(h.gen!.plan) ? h.gen!.plan : plansFor(style)[0]],
    );
    assert.deepEqual(faults(restyle(c, h.style, h.province)), [], `restyle back ${seed}`);
  }
});

test('ready houses: all traditions, clean, and they survive a restyle', () => {
  const list = ready as unknown as ReadyHouse[];
  assert.equal(new Set(list.map(r => r.id)).size, list.length);
  assert.deepEqual([...new Set(list.map(r => r.house.style))].sort(), [...STYLE_IDS].sort());
  assert.ok(list.filter(r => r.house.style === 'kapadokya').length >= 3);
  for (const r of list) {
    assert.deepEqual(faults(r.house), [], r.id);
    assert.ok(r.story.tr && r.story.en && r.title.en && r.sources.length, r.id);
    // hand drawn rooms stay
    const other = restyle(r.house, r.house.style === 'ege' ? 'konya' : 'ege');
    assert.deepEqual(
      other.floors.map(f => f.rooms.length),
      r.house.floors.map(f => f.rooms.length),
      r.id,
    );
    assert.deepEqual(checkHouse(other), [], `${r.id} restyled`);
  }
});

test('one more, please: props up to the limit', () => {
  const wanted = Object.keys(PARTS).filter(k => isProp(k) && PARTS[k].place !== 'roof');
  let added = 0,
    tried = 0;
  for (let seed = 1; seed <= 8; seed++) {
    let h = generateHouse(options(seed * 3));
    for (let i = 0; i < 40 && h.props.length < LIMITS.easyProps; i++) {
      const k = wanted[(seed * 11 + i * 7) % wanted.length],
        next = addProp(h, k);
      tried++;
      if (!next) continue;
      added++;
      assert.equal(next.props.length, h.props.length + 1);
      assert.equal(next.props[next.props.length - 1].k, k);
      h = next;
    }
    assert.deepEqual(faults(h), [], `seed ${seed}`);
    while (h.props.length < LIMITS.easyProps) h = addProp(h, 'crt_pot_geranium')!;
    assert.equal(addProp(h, 'crt_pot_geranium'), null);
  }
  assert.ok(added > tried * 0.85, `only ${added} of ${tried} found a place`);
  assert.equal(addProp(generateHouse({ seed: 1 }), 'opn_door_stable'), null);
});

test('variety: no two of 40 houses of one tradition share an outline', () => {
  for (const style of STYLE_IDS) {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const h = generateHouse({ seed, style });
      const cells = h.floors.map(f =>
        f.rooms.flatMap(r => [
          r,
          ...(r.bays ?? []).map(b => ({
            x: r.x + (b.side === 1 ? r.w : b.side === 3 ? -b.d : b.pos),
            z: r.z + (b.side === 2 ? r.d : b.side === 0 ? -b.d : b.pos),
            w: b.side % 2 ? b.d : b.w,
            d: b.side % 2 ? b.w : b.d,
          })),
        ]),
      );
      const x0 = Math.min(...cells.flat().map(r => r.x)),
        z0 = Math.min(...cells.flat().map(r => r.z));
      seen.add(
        JSON.stringify(
          cells.map(f =>
            f
              .flatMap(r =>
                Array.from(
                  { length: r.w * r.d },
                  (_, i) => `${r.x - x0 + (i % r.w)},${r.z - z0 + Math.floor(i / r.w)}`,
                ),
              )
              .sort(),
          ),
        ),
      );
    }
    assert.equal(seen.size, 40, style);
  }
});
