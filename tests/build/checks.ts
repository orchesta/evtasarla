// What has to hold for any BuiltModel, whatever the house.
import assert from 'node:assert/strict';
import { KIT } from '../../app/core/build/kit.ts';
import type { BuiltModel, SectionId } from '../../app/core/contracts.ts';
import type { House } from '../../app/core/model.ts';
import { STAGES } from '../../app/core/model.ts';

export function checkModel(h: House, m: BuiltModel, name: string): void {
  const P = m.bounds.plot,
    out = 3;
  const inside = (x: number, y: number, z: number) =>
    x >= P.min[0] - out && x <= P.max[0] + out && z >= P.min[2] - out && z <= P.max[2] + out && y >= -1.6 && y <= 40;
  for (const id of Object.keys(m.sections) as SectionId[]) {
    const s = m.sections[id],
      at = `${name} ${id}`;
    assert.equal(s.indexCount % 3, 0, at);
    assert.ok(s.position.length >= s.vertexCount * 3 && s.index.length >= s.indexCount, at);
    let bad = '';
    for (let v = 0; v < s.vertexCount && !bad; v++) {
      const x = s.position[v * 3],
        y = s.position[v * 3 + 1],
        z = s.position[v * 3 + 2];
      if (!Number.isFinite(x + y + z) || !inside(x, y, z)) bad = `vertex at ${x},${y},${z}`;
      const n = Math.hypot(s.normal[v * 4], s.normal[v * 4 + 1], s.normal[v * 4 + 2]) / 127;
      if (Math.abs(n - 1) > 0.03) bad = `normal of length ${n}`;
      if (!Number.isFinite(s.aUv[v * 2] + s.aUv[v * 2 + 1])) bad = 'uv';
      if (s.aData[v * 4 + 2] >= STAGES) bad = `stage ${s.aData[v * 4 + 2]}`;
    }
    for (let k = 0; k < s.indexCount && !bad; k++)
      if (s.index[k] >= s.vertexCount) bad = `index ${s.index[k]} of ${s.vertexCount}`;
    assert.equal(bad, '', at);
  }
  for (const k of m.kit) {
    const at = `${name} ${k.part}`;
    assert.ok(KIT[k.part], `${at} is not in kit.json`);
    assert.ok([k.x, k.y, k.z, k.rotY, k.sx, k.sy, k.sz].every(Number.isFinite), `${at} is not finite`);
    assert.ok(
      k.sx > 0.05 && k.sy > 0.05 && k.sz > 0.05 && k.sx < 8 && k.sy < 8 && k.sz < 8,
      `${at} is stretched ${k.sx} ${k.sy} ${k.sz}`,
    );
    assert.ok(Number.isInteger(k.stage) && k.stage >= 0 && k.stage < STAGES, `${at} stage ${k.stage}`);
    assert.match(k.tint, /^#[0-9a-f]{6}$/i, at);
    // props stand where the user put them; everything else belongs to the plot
    if (!/^(crt_|anm_|int_)/.test(k.part)) assert.ok(inside(k.x, k.y, k.z), `${at} at ${k.x},${k.y},${k.z}`);
    if (k.pick !== undefined) assert.equal(m.picks[k.pick]?.kind, 'prop', `${at} pick`);
  }
  for (const p of m.picks) {
    const at = `${name} pick ${p.kind}`;
    assert.ok(p.tris.length && p.tris.length % 9 === 0, at);
    for (let k = 0; k < p.tris.length; k++) {
      const a = k % 3,
        v = p.tris[k];
      assert.ok(v >= p.box.min[a] - 1e-4 && v <= p.box.max[a] + 1e-4, `${at}: ${v} outside its box`);
    }
    assert.ok(p.storey >= 0 && p.storey < h.floors.length, at);
    if (p.kind === 'window' || p.kind === 'door') assert.ok(m.layout.openings[p.index!], `${at}: opening ${p.index}`);
    if (p.kind === 'cumba')
      assert.ok(
        h.floors[p.storey].rooms.find(r => r.id === p.room)?.bays?.[p.index!],
        `${at}: bay ${p.room}/${p.index}`,
      );
    if (p.kind === 'prop') assert.ok(h.props[p.index!], at);
  }
  let triangles = 0;
  for (const s of [m.sections.shell, m.sections.roof, m.sections.site]) triangles += s.indexCount / 3;
  for (const k of m.kit) triangles += KIT[k.part].tris ?? 0;
  assert.equal(m.stats.triangles, triangles, name);
}

/** two builds of the same house are the same, byte for byte */
export function same(a: BuiltModel, b: BuiltModel, name: string): void {
  for (const id of Object.keys(a.sections) as SectionId[]) {
    const x = a.sections[id],
      y = b.sections[id];
    assert.equal(x.vertexCount, y.vertexCount, `${name} ${id}`);
    assert.equal(x.indexCount, y.indexCount, `${name} ${id}`);
    for (const key of ['position', 'normal', 'aUv', 'color', 'aData', 'index'] as const)
      assert.ok(
        Buffer.from(x[key].buffer, x[key].byteOffset, x[key].byteLength).equals(
          Buffer.from(y[key].buffer, y[key].byteOffset, y[key].byteLength),
        ),
        `${name} ${id} ${key} differs`,
      );
  }
  assert.deepEqual(a.kit, b.kit, name);
  assert.deepEqual(a.picks, b.picks, name);
}
