// Free placing: as many yard gates as wanted, things on top of each other, furniture in closed rooms.
import { assert, test } from 'vitest';
import { buildModel } from '../../app/core/build/index.ts';
import { addItem, byHandAt, checkHouse, makeSite, PARTS, settle } from '../../app/core/check.ts';
import { addRoom, blankHouse, fitOut, furnishRoom, setYard } from '../../app/core/edit.ts';
import { addGate, autoGate, gateAt, gateHalf, gatesOf, removeGate } from '../../app/core/gates.ts';
import { generateHouse, replan, restyle } from '../../app/core/generate.ts';
import { type House, STYLE_IDS } from '../../app/core/model.ts';
import { FURNITURE } from '../../app/core/options.ts';
import { decodeHouse, encodeHouse } from '../../app/core/share.ts';
import { validateHouse } from '../../app/core/validate.ts';

const valid = (h: House) => {
  const v = validateHouse(h);
  assert.deepEqual(v.errors, []);
  assert.deepEqual(v.house, h);
};
const apart = (h: House) => {
  const all = gatesOf(h).filter(g => g.kind !== 'none');
  for (const a of all)
    for (const b of all)
      if (a !== b && a.side === b.side)
        assert.ok(Math.abs(a.pos - b.pos) >= gateHalf(a.kind) + gateHalf(b.kind), JSON.stringify(all));
};

test('four yard gates and more, in every tradition', () => {
  for (const style of STYLE_IDS) {
    let h = generateHouse({ seed: 5, style });
    const had = gatesOf(h).filter(g => g.kind !== 'none').length;
    for (const kind of ['sacakli', 'cit', 'kemerli', 'cift'] as const) {
      const g = autoGate(h, kind);
      assert.ok(g, style);
      h = addGate(h, g)!;
    }
    assert.equal(gatesOf(h).length, had + 4, style);
    valid(h);
    apart(h);
    assert.deepEqual(decodeHouse(encodeHouse(h)), h);
    const m = buildModel(h);
    assert.equal(m.picks.filter(p => p.kind === 'gate').length, had + 4, style);
    assert.equal(m.kit.filter(k => k.part.startsWith('crt_gate_')).length, had + 4, style);
    // they stay with the house
    for (const next of [setYard(h, 'x', h.yard.w + 9)!, replan(h, { size: 'l' })]) {
      valid(next);
      apart(next);
      assert.ok(gatesOf(next).length >= had + 3);
    }
    const less = removeGate(removeGate(h, 0), 0);
    assert.equal(gatesOf(less).length, had + 2);
  }
});

test('a gate goes to the nearest edge', () => {
  const h = blankHouse(generateHouse({ seed: 2 }));
  assert.deepEqual(gateAt(h, 'cit', 18, 8).gate, { side: 1, pos: 16, kind: 'cit' });
  assert.deepEqual(gateAt(h, 'cit', 9, 0.2).gate, { side: 0, pos: 18, kind: 'cit' });
  assert.deepEqual(gateAt(h, 'cit', 0, 16.4).gate, { side: 2, pos: 2, kind: 'cit' });
});

test('things may overlap when put there by hand, and nothing moves them', () => {
  let h = generateHouse({ seed: 9, style: 'safranbolu' });
  const site = makeSite(h);
  for (const p of h.props) addItem(site, p);
  const r = h.floors[0].rooms.find(q => q.k !== 'hayat')!,
    mid = { x: r.x * 2 + r.w, z: r.z * 2 + r.d };
  const wall = { x: r.x * 2, z: mid.z };
  const put = [
    ['crt_well', wall],
    ['crt_tree_plane', mid],
    ['crt_gate_tiled', wall],
    ['crt_fence_wood_2m', wall],
  ].map(([k, at]) => byHandAt(site, { k: k as string, ...(at as typeof mid), r: 3 }));
  for (const p of put) {
    assert.ok(p);
    assert.equal(p.f, 1);
  }
  assert.equal(byHandAt(site, { k: 'crt_well', x: -400, z: 0, r: 0 }), null);
  h = { ...h, props: [...h.props, ...put.map(p => p!)] };
  valid(h);
  assert.deepEqual(
    checkHouse(h).filter(p => p.prop !== undefined),
    [],
  );
  assert.equal(settle(h), h);
  buildModel(h);
  // another tradition keeps them
  const other = restyle({ ...h, gen: { ...h.gen!, edited: true } }, 'mardin');
  assert.equal(other.props.filter(p => p.f).length, 4);
  // a smaller plot pushes them in
  const small = setYard(h, 'z', 16)!;
  assert.equal(small.props.filter(p => p.f).length, 4);
  assert.deepEqual(
    checkHouse(small).filter(p => p.prop !== undefined),
    [],
  );
});

test('furniture finds its place in a closed room', () => {
  let h: House = blankHouse(generateHouse({ seed: 4, style: 'ege' }));
  h = addRoom(h, 0, 'basoda', { x: 8, z: 8, w: 18, d: 16 })!;
  const id = h.floors[0].rooms[0].id;
  let straight = 0;
  for (const k of FURNITURE) {
    assert.ok(PARTS[k], k);
    const next = furnishRoom(h, k, 0, id);
    assert.ok(next, k);
    if (!next.props.at(-1)!.f) straight++;
    h = next;
  }
  valid(h);
  assert.ok(straight >= FURNITURE.length - 3, `${straight} of ${FURNITURE.length} without overlap`);
  buildModel(h);
});

test('furniture stays indoors, off the windows and out of the fire when rooms are added', () => {
  let h: House = blankHouse(generateHouse({ seed: 4, style: 'safranbolu' }));
  const rooms = [
    ['basoda', 8, 8, 12, 10],
    ['mutfak', 20, 8, 10, 10],
    ['oda', 8, 18, 11, 10],
    ['sofa', 19, 18, 11, 10],
  ] as const;
  let n = 0;
  for (const [k, x, z, w, d] of rooms) {
    h = fitOut(addRoom(h, 0, k, { x, z, w, d })!, 0, addRoom(h, 0, k, { x, z, w, d })!.floors[0].rooms.at(-1)!.id)!;
    const now = h.props.filter(p => p.k.startsWith('int_'));
    assert.ok(now.length > n, k);
    n = now.length;
    for (const p of now) {
      const a = (p.r * Math.PI) / 12,
        u = p.x / 2 + 0.8 * Math.sin(a),
        v = p.z / 2 + 0.8 * Math.cos(a);
      assert.ok(
        h.floors[0].rooms.some(r => u > r.x && u < r.x + r.w && v > r.z && v < r.z + r.d),
        `${p.k} is outside after ${k}`,
      );
    }
  }
  assert.ok(h.props.some(p => p.k === 'int_counter_kitchen'));
  assert.deepEqual(checkHouse(h), []);
});
