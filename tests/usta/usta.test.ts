import { describe, expect, it } from 'vitest';
import type { House, Side } from '../../app/core/model.ts';
import { judge } from '../../app/core/usta.ts';
import { validateHouse } from '../../app/core/validate.ts';
import sources from '../../app/data/sources.json' with { type: 'json' };
import data from '../../app/data/usta.json' with { type: 'json' };
import { generated, READY } from './houses.ts';

const many = generated(250);
/** no windows, no tree, no water, wrong roof for the tradition, a blank front */
function careless(h: House): House {
  const c = structuredClone(h);
  const blind = () => [0, 1, 2, 3].map(() => ({ mode: 'blind' as const }));
  for (const f of c.floors)
    for (const r of f.rooms) {
      r.faces = blind();
      delete r.bays;
      r.open = r.open?.filter((s: Side) => s !== 2);
    }
  c.props = [];
  c.yard.wall = 'none';
  c.yard.gate.kind = 'none';
  const flat = c.roof.kind === 'flat';
  c.roof = {
    kind: flat ? 'gable' : 'flat',
    cover: flat ? 'sac' : 'toprak',
    pitch: flat ? 25 : 0,
    eave: 20,
    chimneys: 0,
  };
  c.look.shutter = 'yok';
  return c;
}
const scores = (list: House[]) => list.map(h => judge(h).score).sort((a, b) => a - b);

describe('usta score', () => {
  it('gives a fresh house about 75', () => {
    const s = scores(many);
    expect(s[s.length >> 1]).toBeGreaterThanOrEqual(71);
    expect(s[s.length >> 1]).toBeLessThanOrEqual(79);
    expect(s.filter(x => x >= 65 && x <= 85).length / s.length).toBeGreaterThanOrEqual(0.75);
  }, 30000);

  it('honours the ready houses', () => {
    const all = READY.map(r => ({ id: r.id, ...judge(r.house) }));
    expect(all.filter(r => r.score < 85).map(r => `${r.id} ${r.score}`)).toEqual([]);
  });

  it('gives the full hundred to a house that lacks nothing, and to no other', () => {
    const wrong = [...many.slice(0, 80), ...READY.map(r => r.house)].flatMap(start => {
      let h = start,
        r = judge(h);
      for (let i = 0; i < 12; i++) {
        const fix = r.findings.find(f => !f.ok && f.fix)?.fix;
        if (!fix) break;
        h = fix.apply(h);
        r = judge(h);
      }
      return (r.score === 100) === r.findings.every(f => f.ok) ? [] : `${h.name} ${r.score}`;
    });
    expect(wrong).toEqual([]);
  }, 60000);

  it('is not fooled by a careless house', () => {
    const s = scores(many.slice(0, 60).map(careless));
    expect(s.at(-1)).toBeLessThan(50);
  });

  it('every one-tap fix raises the score and keeps the house valid', () => {
    const bad: string[] = [],
      offered = new Set<string>();
    const list = [...many.slice(0, 40), ...many.slice(0, 20).map(careless), ...READY.map(r => r.house)];
    list.forEach((h, n) => {
      const frozen = JSON.stringify(h),
        before = judge(h);
      for (const f of before.findings) {
        if (!f.fix) continue;
        offered.add(f.id);
        const next = f.fix.apply(h),
          after = judge(next);
        if (after.score <= before.score) bad.push(`${f.id} house ${n}: ${before.score} -> ${after.score}`);
        if (!validateHouse({ ...next, name: 'Ev' }).ok) bad.push(`${f.id} house ${n}: invalid`);
      }
      if (JSON.stringify(h) !== frozen) bad.push(`house ${n} was mutated`);
    });
    expect(bad.slice(0, 10)).toEqual([]);
    for (const id of [
      'yard_tree',
      'yard_water',
      'yard_animals',
      'yard_flowers',
      'facade_eave',
      'reg_roof',
      'facade_shutter',
      'facade_cumba',
    ])
      expect([...offered]).toContain(id);
  }, 60000);

  it('speaks both languages and names a real source', () => {
    const known = new Set(
      (Array.isArray(sources) ? sources : (sources as { sources: { id: string }[] }).sources).map(s => s.id),
    );
    for (const [id, c] of Object.entries(
      data.checks as Record<string, { source: string; ok: object[]; no: object[]; why: object; fix?: object }>,
    )) {
      expect(known, id).toContain(c.source);
      for (const t of [...c.ok, ...c.no, c.why, ...(c.fix ? [c.fix] : [])] as { tr: string; en: string }[]) {
        expect(t.tr && t.en, id).toBeTruthy();
        expect(t.tr + t.en, id).not.toContain('—');
      }
    }
  });

  it('never throws on odd houses', () => {
    const base = many[0];
    const odd: House[] = [
      { ...base, seed: -7, floors: [{ h: 180, finish: 'goat_hair', rooms: [] }], props: [] },
      { ...base, floors: [{ h: 500, finish: 'log', rooms: [{ id: 1, k: 'hela', x: -120, z: -120, w: 1, d: 1 }] }] },
      {
        ...base,
        floors: [0, 1, 2, 3].map(() => structuredClone(base.floors[0])),
        roof: { ...base.roof, kind: 'cadir', cover: 'keci_kili' },
      },
    ];
    for (const h of odd) {
      const r = judge(h);
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
      for (const f of r.findings) if (f.fix) expect(() => f.fix!.apply(h)).not.toThrow();
    }
  });

  it('judges in a few milliseconds', () => {
    const t = many
      .slice(0, 100)
      .map(h => {
        // the best of three: other tests run at the same time and take the processor away now and then
        const once = () => {
          const t0 = performance.now();
          judge(h);
          return performance.now() - t0;
        };
        return Math.min(once(), once(), once());
      })
      .sort((a, b) => a - b);
    expect(t[50]).toBeLessThan(8);
  });
});
