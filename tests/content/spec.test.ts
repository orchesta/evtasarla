import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COLOURS, WOODS } from '../../app/core/colours.ts';
import type { House, StyleId } from '../../app/core/model.ts';
import * as model from '../../app/core/model.ts';
import { paletteOf, resolveSpec, STYLES } from '../../app/core/spec.ts';
import provinces from '../../app/data/provinces.json' with { type: 'json' };
import sources from '../../app/data/sources.json' with { type: 'json' };
import { PARTS, partSizes } from '../../tools/content/parts.ts';
import { sampleHouse } from '../../tools/content/sample.ts';

const json = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));

/** walks a spec: finite numbers, valid colours and layers, existing parts */
function faults(x: unknown, path = 'spec', out: string[] = []): string[] {
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) out.push(`${path} = ${x}`);
  } else if (typeof x === 'string') {
    if (/(tint|Tint|^spec\.wood\.\w+)$/.test(path) && !/^#[0-9a-f]{6}$/.test(x)) out.push(`${path} colour ${x}`);
    if (/^(opn_|str_|prj_|roof_|crt_)/.test(x) && !PARTS.has(x)) out.push(`${path} part ${x}`);
  } else if (x === undefined) out.push(`${path} undefined`);
  else if (x && typeof x === 'object') {
    const layer = (x as { layer?: number }).layer;
    if ('layer' in x && !model.LAYER_NAMES.some(n => model.LAYER[n] === layer)) out.push(`${path} layer ${layer}`);
    for (const [k, v] of Object.entries(x)) faults(v, `${path}.${k}`, out);
  }
  return out;
}

/** every opening size within what its part can be stretched to */
function sizeFaults(part: string, w: number, h: number): string[] {
  const p = PARTS.get(part)!;
  return (['x', 'y'] as const).flatMap((axis, i) => {
    const native = p.size[i],
      v = i ? h : w,
      can = p.stretch?.axis.includes(axis);
    const lo = can ? native * (p.stretch?.min ?? 1) : native,
      hi = can ? native * (p.stretch?.max ?? 1) : native;
    return v >= lo - 0.011 && v <= hi + 0.011
      ? []
      : [`${part} ${axis} ${v} outside ${lo.toFixed(2)}..${hi.toFixed(2)}`];
  });
}

function check(h: House): string[] {
  const s = resolveSpec(h),
    out = faults(s);
  for (const c of Object.values(s.windows.classes)) out.push(...sizeFaults(c.part, c.w, c.h));
  for (const d of Object.values(s.doors)) out.push(...sizeFaults(d.part, d.w, d.h));
  return out;
}

describe('resolveSpec', () => {
  it('holds for every style, finish, roof kind, cover and choice', () => {
    const bad = new Set<string>();
    let i = 0;
    for (const style of model.STYLE_IDS)
      for (const finish of model.FINISH_IDS)
        for (const kind of model.ROOF_KINDS)
          for (const cover of model.ROOF_COVERS) {
            const h = sampleHouse(style, i);
            for (const f of h.floors) f.finish = finish;
            const pick = <T>(list: readonly T[], k = 0) => list[(i + k) % list.length];
            h.floors[0].tint = i % 3 ? pick(model.COLOUR_IDS) : undefined;
            h.floors[0].h = [180, 260, 500][i % 3];
            h.floors[1].h = [180, 300, 420, 500][i % 4];
            h.roof = {
              kind,
              cover,
              pitch: i % 36,
              eave: 20 + (i % 131),
              chimneys: i % 2 ? 'auto' : i % 9,
              pediment: i % 2 === 0,
            };
            h.yard.wall = pick(model.YARD_WALLS);
            h.yard.gate.kind = pick(model.GATE_KINDS, 1);
            h.yard.ground = pick(model.GROUNDS, 2);
            h.look = {
              window: pick(model.WINDOW_IDS),
              shutter: pick(model.SHUTTER_IDS, 1),
              streetGround: pick(model.STREET_GROUND_IDS),
              door: i % 5 ? pick(model.DOOR_IDS, 2) : undefined,
              post: pick(model.POST_IDS),
              rail: pick(model.RAIL_IDS),
              bracket: pick(model.BRACKET_IDS),
              arch: i % 4 ? pick(model.ARCH_IDS) : undefined,
              wood: i % 3 ? pick(model.WOOD_IDS) : undefined,
            };
            h.province = i % 82 || null;
            for (const f of check(h)) bad.add(`${style}/${finish}: ${f}`);
            i++;
          }
    expect(i).toBe(11 * 14 * 5 * 7);
    expect([...bad].slice(0, 20)).toEqual([]);
  });
  it('does not throw on odd houses', () => {
    const h = sampleHouse('ege');
    for (const odd of [
      { ...h, floors: [] },
      { ...h, style: 'x' as StyleId },
      { ...h, floors: [h.floors[0]] },
      { ...h, seed: -5 },
      { ...h, look: {} as House['look'] },
      { ...h, floors: [{ h: NaN, finish: 'x' as never, tint: 'toString' as never, rooms: [] }] },
      {
        ...h,
        floors: [...h.floors, ...h.floors],
        roof: { kind: 'x', cover: 'x', pitch: 0, eave: 0, chimneys: -3 } as never,
      },
    ])
      expect(check(odd as House)).toEqual([]);
  });
  it('survives holes in the arrays and an unknown arch', () => {
    const h = sampleHouse('ege');
    const holes = { ...h, floors: [{ ...h.floors[0], rooms: [null] }, null] } as unknown as House;
    expect(check(holes)).toEqual([]);
    expect(check({ ...h, floors: [null, h.floors[1]] } as unknown as House)).toEqual([]);
    h.look.arch = 'zigzag' as never;
    expect([...model.ARCH_IDS, 'none']).toContain(resolveSpec(h).open.arch);
  });
  it('lays the button walls of Akseki without mortar', () => {
    const s = resolveSpec(sampleHouse('akdeniz'));
    for (const f of s.storeys) expect(f.wall.layer).toBe(model.LAYER.rubble);
    expect(s.yard.wall!.mat.layer).toBe(model.LAYER.rubble);
  });
  it('is pure, and houses of one style differ by seed', () => {
    for (const style of model.STYLE_IDS) {
      const a = sampleHouse(style, 7);
      expect(resolveSpec(a)).toEqual(resolveSpec(structuredClone(a)));
      const used = new Set(Array.from({ length: 60 }, (_, seed) => paletteOf(sampleHouse(style, seed)).id));
      expect(used.size).toBe(STYLES[style].palettes.length);
    }
  });
  it('takes the colour from the storey tint, then the palette', () => {
    const h = sampleHouse('mardin', 2);
    h.floors[1].tint = 'bal';
    expect(resolveSpec(h).storeys[1].wall.tint).toBe(COLOURS.bal);
    delete h.floors[1].tint;
    expect(resolveSpec(h).storeys[1].wall.tint).toBe(paletteOf(h).wall);
    h.look.wood = 'mavi';
    expect(resolveSpec(h).wood.joinery).toBe(WOODS.mavi.joinery);
  });
  it('stays under 0.3 ms a call', () => {
    const houses = model.STYLE_IDS.map(s => sampleHouse(s, 3));
    for (let i = 0; i < 2000; i++) resolveSpec(houses[i % houses.length]);
    const t0 = performance.now();
    for (let i = 0; i < 5000; i++) resolveSpec(houses[i % houses.length]);
    expect((performance.now() - t0) / 5000).toBeLessThan(0.3);
  });
});

describe('data', () => {
  it('styles.json is up to date with parts.json and small', () => {
    const file = json('../../app/data/styles.json');
    expect(file.parts).toEqual(partSizes());
    expect(Object.keys(file.styles).sort()).toEqual([...model.STYLE_IDS].sort());
    expect(JSON.stringify(file).length).toBeLessThan(41_000);
  });
  it('refers only to parts of parts.json', () => {
    const refs = JSON.stringify(json('../../app/data/styles.json')).match(/"(opn|str|prj|roof|crt|anm|int)_\w+"/g)!;
    expect([...new Set(refs.map(r => r.slice(1, -1)))].filter(id => !PARTS.has(id))).toEqual([]);
  });
  it('style defaults use ids of the model', () => {
    for (const s of Object.values(STYLES)) {
      for (const id of Object.keys(s.plans)) expect(model.PLAN_IDS).toContain(id);
      for (const id of [...s.finish, ...s.alt.flat()]) expect(model.FINISH_IDS).toContain(id);
      expect(model.YARD_WALLS).toContain(s.yard.wall);
      expect(model.GATE_KINDS).toContain(s.yard.gate);
      expect(model.GROUNDS).toContain(s.yard.ground);
      expect(model.ROOF_KINDS).toContain(s.roof.kind);
      expect(model.ROOF_COVERS).toContain(s.roof.cover);
      for (const [kind] of s.bays) expect(model.BAY_KINDS).toContain(kind);
    }
  });
  it('style sizes are within the parts', () => {
    const bad: string[] = [];
    for (const s of Object.values(STYLES)) {
      for (const [part, w, h] of Object.values(s.windows)) bad.push(...sizeFaults(part, w / 100, h / 100));
      for (const [part, w, h] of Object.values(s.doors)) bad.push(...sizeFaults(part, w / 100, h / 100));
      if (s.topLight) bad.push(...sizeFaults(s.topLight[0], s.topLight[1] / 100, s.topLight[2] / 100));
    }
    expect(bad).toEqual([]);
  });
  it('has all 81 provinces with known styles and tweaks', () => {
    expect(provinces.map(p => p.plate)).toEqual(Array.from({ length: 81 }, (_, i) => i + 1));
    for (const p of provinces as {
      style: StyleId;
      evidence: string;
      name: string;
      tweak?: { palette?: string; chimney?: string };
    }[]) {
      expect(model.STYLE_IDS).toContain(p.style);
      expect(['studied', 'thin', 'assigned']).toContain(p.evidence);
      if (p.tweak?.palette) expect(STYLES[p.style].palettes.map(x => x.id)).toContain(p.tweak.palette);
      if (p.tweak?.chimney) expect(PARTS.has(p.tweak.chimney)).toBe(true);
    }
  });
  it('keeps research notes out of the sources page', () => {
    const shown = sources.map(x => [x.title, ...x.authors, (x as { venue?: string }).venue ?? ''].join(' '));
    expect(shown.filter(x => /uploader|kanal \/|not on first page/i.test(x))).toEqual([]);
  });
  it('every fact names a listed source', () => {
    const ids = new Set(sources.map(s => s.id));
    const facts = json('../../app/data/facts.json').facts as { id: string; src: string }[];
    expect(facts.filter(f => !ids.has(f.src)).map(f => f.id)).toEqual([]);
  });
});
