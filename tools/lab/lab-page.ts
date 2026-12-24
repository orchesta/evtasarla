// Workbench, not part of the app: shows kit parts, texture layers or a whole house in the real renderer.
//   /tools/lab/lab.html?parts=crt_well,opn_window_casement      parts in a row (openings stand in a wall)
//   /tools/lab/lab.html?parts=all&prefix=opn_&cat=window        many parts in a grid
//   /tools/lab/lab.html?layer=rubble&tint=%23d8c8a8             a 6 x 3 m wall and ground of one texture layer (layer=all: samples of every layer)
//   /tools/lab/lab.html?house=ege                               a ready house (id from app/data/houses.json)
// common: time=dawn|day|golden|dusk|night season=spring|summer|autumn|winter az= el= r= (half width in m) x= y= z= (target) stage=0..7 (built up to there)
// window.lab.ready resolves when kit and textures are in and the still picture is finished.

import { EMPTY, SurfaceWriter } from '../../app/core/build/mesh.ts';
import type { BuiltModel, KitPlacement, Mat, SurfaceBuffers } from '../../app/core/contracts.ts';
import { LAYER, LAYER_NAMES, type SeasonId, type TimeId } from '../../app/core/model.ts';
import kitIndex from '../../app/data/kit.json';
import layerIndex from '../../app/data/layers.json';
import { createViewer } from '../../app/render/viewer.ts';

interface PartInfo {
  pack: string;
  size: number[];
  pivot: string;
  category?: string;
  tint?: string;
  model?: boolean;
}
const PARTS = (kitIndex as unknown as { parts: Record<string, PartInfo> }).parts;
const tintOf = (name: string) =>
  (layerIndex as unknown as { layers: { name: string; tint: string }[] }).layers.find(l => l.name === name)?.tint ??
  '#b8ab98';
const q = new URLSearchParams(location.search),
  num = (k: string) => (q.has(k) ? Number(q.get(k)) : undefined);
const mat = (layer: keyof typeof LAYER, tint?: string): Mat => ({ layer: LAYER[layer], tint: tint ?? tintOf(layer) });
const info = document.getElementById('info')!;

function fake(site: SurfaceBuffers, kit: KitPlacement[], box: BuiltModel['bounds']['house']): BuiltModel {
  return {
    sections: { shell: EMPTY, roof: EMPTY, site, inside: EMPTY },
    kit,
    picks: [],
    layout: { openings: [], stairs: [], inner: [], screens: [], problems: [] },
    spec: null as never,
    bounds: { house: box, plot: box },
    stats: { triangles: site.indexCount / 3, kit: kit.length, ms: 0 },
  };
}
function plate(w: SurfaceWriter, x0: number, z0: number, x1: number, z1: number, m: Mat, y = 0) {
  w.paint(m).quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], x0, -z1);
}
/** wall in the plane z = 0 with one hole */
function wallWithHole(
  w: SurfaceWriter,
  cx: number,
  width: number,
  height: number,
  hole: { w: number; h: number; y: number } | null,
  m: Mat,
) {
  const x0 = cx - width / 2,
    x1 = cx + width / 2,
    z = 0;
  const q4 = (a: number, b: number, c: number, d: number) => {
    if (c - a > 1e-4 && d - b > 1e-4) w.quad([a, b, z], [c, b, z], [c, d, z], [a, d, z], a, b);
  };
  w.paint(m);
  if (!hole) return q4(x0, 0, x1, height);
  const l = cx - hole.w / 2,
    r = cx + hole.w / 2,
    b = hole.y,
    t = hole.y + hole.h;
  q4(x0, 0, l, height);
  q4(r, 0, x1, height);
  q4(l, 0, r, b);
  q4(l, t, r, height);
  const d = 0.18;
  w.quad([l, b, z], [l, b, z - d], [l, t, z - d], [l, t, z]);
  w.quad([r, b, z - d], [r, b, z], [r, t, z], [r, t, z - d]);
  w.quad([l, b, z], [r, b, z], [r, b, z - d], [l, b, z - d]);
  w.quad([l, t, z - d], [r, t, z - d], [r, t, z], [l, t, z]);
}

function parts(): BuiltModel {
  const cat = q.get('cat'),
    prefix = q.get('prefix');
  const ids =
    q.get('parts') === 'all'
      ? Object.keys(PARTS).filter(
          k =>
            (!cat || PARTS[k].category === cat) &&
            (!prefix || k.startsWith(prefix)) &&
            (q.has('missing') || PARTS[k].model !== false),
        )
      : q.get('parts')!.split(',');
  const w = new SurfaceWriter(),
    kit: KitPlacement[] = [];
  const cols = num('cols') ?? Math.ceil(Math.sqrt(ids.length * 1.7)),
    rows = Math.ceil(ids.length / cols),
    wall = mat((q.get('wall') ?? 'lime') as keyof typeof LAYER, q.get('wall') ? undefined : '#d9cdb8');
  const cellW = Array.from({ length: cols }, (_, c) =>
    Math.max(...ids.filter((_i, k) => k % cols === c).map(i => (PARTS[i]?.size[0] ?? 1) + 0.7)),
  );
  let depth = 0,
    z = 0,
    xmax = 0,
    top = 1;
  for (let r = 0; r < rows; r++) {
    const row = ids.slice(r * cols, r * cols + cols);
    const d = Math.max(...row.map(i => PARTS[i]?.size[2] ?? 1)) + 1.4;
    let x = 0;
    row.forEach((id, c) => {
      const p = PARTS[id] ?? { size: [1, 1, 1], pivot: 'floor', pack: '' },
        cx = x + cellW[c] / 2,
        [pw, ph] = p.size;
      let y = 0,
        pz = -z;
      if (p.pivot === 'hole') {
        const s = ph > 1.75 ? 0 : 0.7;
        const from = w.vertexCount;
        wallWithHole(
          w,
          cx,
          cellW[c],
          Math.max(2.6, ph + s + 0.4),
          { w: Math.min(pw, id.includes('shutter') ? pw * 0.46 : pw), h: ph, y: s },
          wall,
        );
        w.displace(() => [0, 0, -z], from);
        y = s;
      } else if (p.pivot === 'wall') {
        const from = w.vertexCount;
        y = ph < 0.9 ? 1.2 : 0.2;
        wallWithHole(w, cx, cellW[c], Math.max(2.4, y + ph + 0.4), null, wall);
        w.displace(() => [0, 0, -z], from);
      } else if (p.pivot === 'hang') y = ph + 1.2;
      else pz -= d / 2;
      kit.push({
        part: id,
        x: cx,
        y,
        z: p.pivot === 'floor' ? pz + 0.3 : pz,
        rotY: ((num('turn') ?? 0) * Math.PI) / 180,
        sx: 1,
        sy: 1,
        sz: 1,
        tint: q.get('tint') ?? PARTS[id]?.tint ?? '#ffffff',
        stage: 0,
      });
      top = Math.max(top, y + ph);
      x += cellW[c];
    });
    xmax = Math.max(xmax, x);
    z += d;
    depth = z;
  }
  const g = mat((q.get('ground') ?? 'soil') as keyof typeof LAYER);
  plate(w, -2, -depth - 1, xmax + 2, 3, g);
  info.textContent = ids.join('  ');
  return fake(w.finish(), kit, { min: [0, 0, -depth], max: [xmax, top, 0.4] });
}
function layer(): BuiltModel {
  const w = new SurfaceWriter(),
    name = q.get('layer')!;
  if (name === 'all') {
    const names = LAYER_NAMES.filter(n => n !== 'flat');
    names.forEach((n, i) => {
      const x = (i % 7) * 2.2,
        y = Math.floor(i / 7) * 2.2;
      w.paint(mat(n)).quad([x, y, 0], [x + 2, y, 0], [x + 2, y + 2, 0], [x, y + 2, 0]);
    });
    info.textContent = names.join('  ');
    return fake(w.finish(), [], { min: [0, 0, -0.1], max: [15.2, 8.6, 0.1] });
  }
  const m = mat(name as keyof typeof LAYER, q.get('tint') ?? undefined),
    W = num('w') ?? 6,
    H = num('h') ?? 3;
  w.paint(m).quad([0, 0, 0], [W, 0, 0], [W, H, 0], [0, H, 0]);
  w.quad([W, 0, 0], [W, 0, -3], [W, H, -3], [W, H, 0]);
  w.paint(mat((q.get('ground') ?? name) as keyof typeof LAYER, q.has('ground') ? undefined : m.tint)).quad(
    [-2, 0, 5],
    [W + 4, 0, 5],
    [W + 4, 0, -4],
    [-2, 0, -4],
  );
  info.textContent = `${name} ${m.tint}`;
  return fake(w.finish(), [], { min: [0, 0, -1], max: [W, H, 1] });
}
async function house(id: string): Promise<BuiltModel> {
  const make = import.meta.glob('../../app/core/build/index.ts'),
    data = import.meta.glob('../../app/data/houses.json');
  const b = (await make['../../app/core/build/index.ts']()) as { buildModel: (h: unknown, d?: string) => BuiltModel };
  const list = ((await data['../../app/data/houses.json']()) as { default: { id: string; house: unknown }[] }).default;
  const h = q.has('json') ? { house: JSON.parse(q.get('json')!) } : (list.find(x => x.id === id) ?? list[0]);
  const t = performance.now(),
    m = b.buildModel(h.house, q.get('detail') ?? undefined);
  info.textContent = `${id}  ${m.stats.triangles} tris  ${m.kit.length} parts  ${(performance.now() - t).toFixed(1)} ms  ${m.layout.problems.map(p => p.code).join(' ')}`;
  return m;
}

const v = await createViewer({
  canvas: document.getElementById('c') as HTMLCanvasElement,
  level: (q.get('level') as 'low' | 'mid' | 'high' | null) ?? 'high',
});
v.setEnv({ time: (q.get('time') ?? 'golden') as TimeId, season: (q.get('season') ?? 'summer') as SeasonId });
const m = q.has('house') || q.has('json') ? await house(q.get('house') ?? '') : q.has('layer') ? layer() : parts();
const sharp = new Promise<void>(r => {
  v.on('sharp', () => r());
});
v.setModel(m);
if (q.has('open')) v.setRoofless(true);
if (q.has('stage')) v.showStage(num('stage')!);
const target = q.has('x') || q.has('y') || q.has('z');
v.view((q.get('view') as never) ?? 'hero', { ms: 0 });
if (q.has('az') || q.has('el') || q.has('r') || target) {
  const p = v.pose;
  v.view(
    {
      az: num('az') ?? p.az,
      el: num('el') ?? p.el,
      radius: num('r') ?? p.radius,
      target: target ? [num('x') ?? p.target[0], num('y') ?? p.target[1], num('z') ?? p.target[2]] : p.target,
    },
    { ms: 0 },
  );
}
const ready = Promise.race([sharp, new Promise(r => setTimeout(r, 15000))]).then(
  () => new Promise(r => setTimeout(r, 1000)),
);
Object.assign(window, { lab: { viewer: v, model: m, ready } });
