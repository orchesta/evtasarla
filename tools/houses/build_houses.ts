// Authoring source of app/data/houses.json.
//   node tools/houses/build_houses.ts <id,…>    makes these houses anew and leaves the others as they are
//   node tools/houses/build_houses.ts all       every house; the yards may be furnished differently than before, so all
//                                               pictures have to be taken again (tools/pictures/make.ts)
// Plans are in half metres. The yard is fitted round the house (margins in metres: west, east, north, south) and the
// yard is furnished by naming groups and parts with a zone: fl f fr (front), w e (sides), bl b br (behind).
import { readFileSync, writeFileSync } from 'node:fs';
import type { Site } from '../../app/core/check.ts';
import { addItem, checkHouse, freeSpot, gateSpot, makeSite, PARTS, wallRuns } from '../../app/core/check.ts';
import type { GroupId } from '../../app/core/generate.ts';
import { dressGallery, GROUPS, inView, placeGroup, random } from '../../app/core/generate.ts';
import { floorCm, stepsFor } from '../../app/core/ground.ts';
import { derive } from '../../app/core/layout.ts';
import type {
  Bay,
  BayKind,
  ColourId,
  FinishId,
  Floor,
  House,
  PlanId,
  Prop,
  ReadyHouse,
  Roof,
  Room,
  RoomKind,
  SeasonId,
  Side,
  StyleId,
  TimeId,
  Yard,
} from '../../app/core/model.ts';
import { LIMITS, UNIT } from '../../app/core/model.ts';
import { paletteOf, resolveSpec } from '../../app/core/spec.ts';

const R = (k: RoomKind, x: number, z: number, w: number, d: number, o: Partial<Room> = {}): Room => ({
  id: 0,
  k,
  x,
  z,
  w,
  d,
  ...o,
});
const F = (h: number, finish: FinishId, rooms: Room[], tint?: ColourId): Floor => ({
  h,
  finish,
  ...(tint ? { tint } : {}),
  rooms: rooms.map((q, i) => ({ ...q, id: i + 1 })),
});
const open = (...s: Side[]) => ({ open: s });
const bay = (side: Side, pos: number, w: number, d = 2, kind: BayKind = 'kutu'): Bay => ({ side, pos, w, d, kind });
const stair = (side: Side, pos: number, run: 'along' | 'out' | 'in', mat: 'wood' | 'stone' = 'wood') => ({
  stair: { side, pos, run, mat },
});
/** cut stone all round a house whose side to the view is a stone-filled frame */
const CUT = { finish: 'ashlar' } satisfies Partial<Room>;
const CORNER = {
  faces: [null, { mode: 'auto', finish: 'ashlar' }, null, { mode: 'auto', finish: 'ashlar' }],
} satisfies Partial<Room>;
const tile = (kind: Roof['kind'] = 'hip', eave = 60, o: Partial<Roof> = {}): Roof => ({
  kind,
  cover: 'alaturka',
  pitch: 20,
  eave,
  chimneys: 'auto',
  ...o,
});
const flat = (eave = 30, chimneys: Roof['chimneys'] = 'auto'): Roof => ({
  kind: 'flat',
  cover: 'toprak',
  pitch: 0,
  eave,
  chimneys,
});
const look = (
  window: House['look']['window'],
  shutter: House['look']['shutter'] = 'tahta',
  streetGround: House['look']['streetGround'] = 'blind',
): House['look'] => ({ window, shutter, streetGround });

type Zone = 'fl' | 'f' | 'fr' | 'w' | 'e' | 'bl' | 'b' | 'br';
type Put = [what: GroupId | string, zone: Zone, max?: number];
interface Def {
  id: string;
  title: [string, string];
  story: [string, string];
  province: number;
  sources: string[];
  style: StyleId;
  palette: string;
  plan: PlanId;
  size?: 's' | 'm' | 'l';
  floors: Floor[];
  roof: Roof;
  look: House['look'];
  yard: {
    margin: [number, number, number, number];
    wall: Yard['wall'];
    ground: Yard['ground'];
    gate: Yard['gate']['kind'];
    side?: Side;
    /** earth up to the first floor behind the house; how far it reaches past the back wall of the ground storey, metres */
    hill?: number;
  };
  put: Put[];
  time?: TimeId;
  season?: SeasonId;
}

function place(site: Site, props: Prop[], [what, zone, max]: Put, seed: number): boolean {
  const q = site.plot,
    t = site.storeys[0].grid;
  const x0 = t.x0 * UNIT,
    x1 = (t.x0 + t.nx) * UNIT,
    z0 = t.z0 * UNIT,
    z1 = (t.z0 + t.nz) * UNIT,
    third = (x1 - x0) / 3;
  const rect: Record<Zone, [number, number, number, number]> = {
    fl: [q.x0, x0 + third * 0.6, z1 + 0.8, q.z1],
    f: [x0 + third * 0.6, x1 - third * 0.6, z1 + 0.8, q.z1],
    fr: [x1 - third * 0.6, q.x1, z1 + 0.8, q.z1],
    w: [q.x0, x0, z0, z1],
    e: [x1, q.x1, z0, z1],
    bl: [q.x0, x0 + third, q.z0, z0],
    b: [x0 + third, x1 - third, q.z0, z0],
    br: [x1 - third, q.x1, q.z0, z0],
  };
  const [a, b, c, d] = rect[zone];
  const group = Object.hasOwn(GROUPS, what) ? GROUPS[what as GroupId] : null;
  const part = group ? (group.items[0][0] as string) : what,
    info = PARTS[part];
  if (info.pivot === 'wall') {
    const mx = (a + b) / 2,
      mz = (c + d) / 2;
    const spots = wallRuns(site)
      .flatMap(w => {
        const half = info.size[0] / 2,
          out: { x: number; z: number; r: number }[] = [];
        for (let u = w.a + half; u <= w.b - half + 1e-6; u += 0.25)
          out.push({ x: w.axis === 'x' ? u : w.at, z: w.axis === 'x' ? w.at : u, r: w.r });
        return out;
      })
      .sort((p, s) => Math.hypot(p.x - mx, p.z - mz) - Math.hypot(s.x - mx, s.z - mz));
    for (const s of spots) {
      if (group) {
        if (placeGroup(site, props, what as GroupId, s.x, s.z, s.r, max, 0)) return true;
        continue;
      }
      const p = freeSpot(site, part, s.x, s.z, { r: s.r, reach: 0, clear: true });
      if (p) {
        addItem(site, p);
        props.push(p);
        return true;
      }
    }
    return false;
  }
  const r = zone === 'w' ? 6 : zone === 'e' ? 18 : 0;
  const rnd = random(seed, props.length);
  // the middle of the zone first, then anywhere in it, then anywhere at all
  for (let i = 0; i < 120; i++) {
    const wide = i >= 80;
    const x = i === 0 ? (a + b) / 2 : wide ? q.x0 + rnd.next() * (q.x1 - q.x0) : a + rnd.next() * (b - a);
    const z = i === 0 ? (c + d) / 2 : wide ? q.z0 + rnd.next() * (q.z1 - q.z0) : c + rnd.next() * Math.max(0, d - c);
    if (group) {
      if (placeGroup(site, props, what as GroupId, x, z, r, max)) return true;
      continue;
    }
    // no tree between the south-west camera and the front
    const hides = info.category === 'tree' && info.size[1] > 2.8;
    const p = freeSpot(site, part, x, z, {
      r: what.startsWith('anm') ? rnd.int(0, 23) : r,
      reach: 0.5,
      clear: true,
      where: hides ? s => !inView(site, s.x / 4, s.z / 4, info.size[0] / 2) : undefined,
    });
    if (p) {
      addItem(site, p);
      props.push(p);
      return true;
    }
  }
  return false;
}

function build(d: Def): ReadyHouse {
  const floors: Floor[] = structuredClone(d.floors);
  const rooms = floors.flatMap(f => f.rooms);
  const [mw, me, mn, ms] = d.yard.margin.map(v => v / UNIT);
  const minX = Math.min(...rooms.map(q => q.x)),
    minZ = Math.min(...rooms.map(q => q.z));
  for (const q of rooms) {
    q.x += mw - minX;
    q.z += mn - minZ;
  }
  const W = Math.max(...rooms.map(q => q.x + q.w)) + me,
    D = Math.max(...rooms.map(q => q.z + q.d)) + ms;
  const house: House = {
    v: 1,
    rules: 1,
    name: d.title[0],
    style: d.style,
    seed: 1,
    province: d.province,
    floors,
    roof: d.roof,
    yard: {
      x: 0,
      z: 0,
      w: W,
      d: D,
      wall: d.yard.wall,
      ground: d.yard.ground,
      gate: { side: d.yard.side ?? 2, pos: 2, kind: d.yard.gate },
    },
    props: [],
    look: d.look,
    env: { time: d.time ?? 'golden', season: d.season ?? 'summer' },
    gen: { plan: d.plan, size: d.size ?? 'm', edited: true },
  };
  while (paletteOf(house).id !== d.palette) if (++house.seed > 500) throw new Error(`${d.id}: no palette ${d.palette}`);
  if (d.yard.hill !== undefined) {
    const back = Math.min(...house.floors[0].rooms.map(q => q.z)) + d.yard.hill / UNIT;
    house.yard.sets = [{ x: 0, z: 0, w: W, d: back, h: floorCm(house, 1), on: 1 }];
    const steps = stepsFor(house, 0);
    if (steps) house.yard.sets[0].steps = [steps];
  }
  const spec = resolveSpec(house),
    derived = derive(house, spec);
  const g = house.yard.gate,
    half = Math.ceil((spec.yard.gate?.w ?? 2) / UNIT / 2) + 1;
  const door = derived.layout.openings.find(o => o.cls === 'main' && o.axis === 'x');
  const at = door ? door.c / UNIT : derived.layout.stairs[0] ? derived.layout.stairs[0].from / UNIT : W / 2;
  // beside the door, not in front of it
  g.pos = g.side === 2 ? gateSpot(derived.layout, house.yard, Math.round(at) + 6, half) : D - half - 2;

  const site = makeSite(house, spec, derived);
  const props: Prop[] = [];
  const m = derived.layout.openings.find(o => o.cls === 'main');
  if (m) {
    const out = m.face === 1 || m.face === 2 ? 1 : -1,
      p = m.line * UNIT + out * 0.45;
    for (const s of [-1, 1]) {
      const u = m.c + s * (m.w / 2 + 0.3);
      const pot = freeSpot(site, 'crt_pot_geranium', m.axis === 'x' ? u : p, m.axis === 'x' ? p : u, { reach: 0.25 });
      if (pot) {
        addItem(site, pot);
        props.push(pot);
      }
    }
  }
  dressGallery(site, props, random(house.seed, 3));
  const need = (p: Put) => (/^(oven|tandir|well|fountain|basin|crt_pool)/.test(p[0]) ? 0 : 1);
  for (const item of [...d.put].sort((a, b) => need(a) - need(b))) {
    const before = props.length;
    if (!place(site, props, item, house.seed)) console.log(`${d.id}: no place for ${item[0]} in ${item[1]}`);
    // a group that does not fit the budget is left out whole; the player keeps a dozen places
    else if (props.length > LIMITS.easyProps - 12) props.length = before;
  }
  house.props = props;

  const bad = [
    ...derived.layout.problems.map(p => `${p.code} ${p.storey}:${p.room ?? ''}`),
    ...checkHouse(house).map(p => `${p.code} ${p.prop ?? p.room}`),
  ];
  if (bad.length) console.log(`${d.id}: ${bad.join(', ')}`);
  return {
    id: d.id,
    title: { tr: d.title[0], en: d.title[1] },
    story: { tr: d.story[0], en: d.story[1] },
    province: d.province,
    sources: d.sources,
    house,
  };
}

// ------------------------------------------------------------------ the houses
const defs: Def[] = [
  {
    id: 'birgi_hayatli',
    title: ['Birgi hayatlı evi', 'Birgi house with a hayat'],
    province: 35,
    sources: ['V1'],
    style: 'ege',
    palette: 'birgi',
    plan: 'eyvanli',
    story: [
      'Yazın bütün ev hayatta yaşar; iki oda, aradaki eyvandan birbirine selam verir.',
      'All summer the household lives on the open porch, while the two rooms greet each other across the eyvan.',
    ],
    floors: [
      F(260, 'rubble', [R('kiler', 4, 2, 11, 7), R('kiler', 15, 2, 7, 7, { g: 1 }), R('ahir', 22, 2, 11, 7)]),
      F(
        300,
        'plaster',
        [
          R('oda', 4, 2, 11, 7, { bays: [bay(3, 2, 4)] }),
          R('eyvan', 15, 2, 7, 7, open(2)),
          R('basoda', 22, 2, 11, 7, { bays: [bay(1, 2, 4)] }),
          R('hayat', 4, 9, 29, 6, { ...open(1, 2, 3), ...stair(2, 19, 'along', 'stone') }),
        ],
        'beyaz',
      ),
    ],
    roof: tile('hip', 110),
    look: look('kanatli'),
    yard: { margin: [4, 5, 3, 9], wall: 'tas', ground: 'kaldirim', gate: 'sacakli' },
    put: [
      ['oven', 'e'],
      ['well', 'fr'],
      ['crt_tree_plane', 'br'],
      ['crt_tree_pomegranate', 'w'],
      ['coop', 'fl'],
      ['wood', 'w', 2],
      ['crt_tree_fruit', 'bl'],
      ['crt_vine_wall', 'e'],
      ['crt_bush', 'f'],
      ['jars', 'e', 2],
    ],
  },
  {
    id: 'kula_hayatli',
    title: ['Kula evi', 'Kula courtyard house'],
    province: 45,
    sources: ['2084100', 'V2'],
    style: 'ege',
    palette: 'kula',
    plan: 'uc_oda',
    story: [
      'Alt pencere dünyaya, üstteki küçük renkli pencere göğe bakar; köşkte kahvenin tadı bir başkadır.',
      'The lower window watches the world and the small coloured one above watches the sky; coffee tastes better in the köşk.',
    ],
    floors: [
      F(260, 'rubble', [R('kiler', 3, 3, 9, 9), R('ahir', 12, 3, 8, 9), R('mutfak', 20, 3, 7, 7)]),
      F(300, 'plaster', [
        R('basoda', 3, 3, 9, 9, { bays: [bay(3, 3, 4, 1)] }),
        R('oda', 12, 3, 8, 9),
        R('oda', 20, 3, 7, 9),
        R('hayat', 3, 12, 24, 5, { g: 1, ...open(1, 2, 3), ...stair(2, 1, 'along') }),
        R('hayat', 20, 17, 7, 4, { g: 1, ...open(1, 2, 3) }),
      ]),
    ],
    roof: tile('hip', 100),
    look: look('giyotin'),
    yard: { margin: [4, 4, 2.5, 9], wall: 'tas', ground: 'sal_tasi', gate: 'kemerli' },
    put: [
      ['basin', 'fl'],
      ['crt_tree_pomegranate', 'e'],
      ['oven', 'fr'],
      ['shade', 'f'],
      ['crt_tree_fruit', 'bl'],
      ['crt_tree_olive', 'br'],
      ['jars', 'w', 3],
      ['crt_vine_wall', 'w'],
      ['crt_bush', 'fr'],
    ],
  },
  {
    id: 'mugla_evi',
    title: ['Muğla evi', 'Muğla house'],
    province: 48,
    sources: ['319333'],
    style: 'ege',
    palette: 'kirec',
    plan: 'uc_oda',
    story: [
      'Sokağa sırtını, avluya yüzünü dönmüş; bacaları uzaktan "buradayız" der.',
      'It turns its back to the street and its face to the courtyard, and its chimneys say "here we are" from afar.',
    ],
    floors: [
      F(250, 'rubble', [R('ahir', 2, 2, 8, 8), R('mutfak', 10, 2, 7, 8), R('kiler', 17, 2, 8, 8)]),
      F(
        290,
        'plaster',
        [
          R('oda', 2, 2, 8, 8, { bays: [bay(3, 2, 4, 1)] }),
          R('oda', 10, 2, 7, 8),
          R('basoda', 17, 2, 8, 8, { bays: [bay(1, 2, 4, 1)] }),
          R('hayat', 2, 10, 23, 5, { ...open(1, 2, 3), ...stair(1, 2, 'out', 'stone') }),
        ],
        'beyaz',
      ),
    ],
    roof: tile('hip', 80, { chimneys: 3 }),
    look: look('kanatli'),
    yard: { margin: [4, 6, 2.5, 9], wall: 'kirec', ground: 'kaldirim', gate: 'sacakli' },
    put: [
      ['oven', 'fr'],
      ['arbour', 'fl'],
      ['well', 'fr'],
      ['crt_tree_olive', 'w'],
      ['crt_tree_pomegranate', 'br'],
      ['coop', 'e', 3],
      ['wood', 'w', 2],
      ['crt_tree_olive', 'bl'],
      ['crt_vine_wall', 'fr'],
      ['crt_bush', 'f'],
      ['crt_bush', 'fr'],
    ],
  },
  {
    id: 'safranbolu_konagi',
    title: ['Safranbolu konağı', 'Safranbolu mansion'],
    province: 78,
    sources: ['175466', 'V1'],
    style: 'safranbolu',
    palette: 'beyaz_konak',
    plan: 'orta_sofa',
    size: 'l',
    story: [
      'Komşunun güneşini kesmeden büyümüş; her odası kendi başına bir ev.',
      "It grew tall without stealing a neighbour's sun, and every room is a little home of its own.",
    ],
    floors: [
      F(300, 'rubble', [
        R('kiler', 4, 3, 8, 8),
        R('merdiven', 12, 3, 8, 8),
        R('ahir', 20, 3, 8, 8),
        R('kiler', 4, 11, 8, 14, { g: 1 }),
        R('taslik', 12, 11, 8, 14),
        R('ahir', 20, 11, 8, 14),
      ]),
      ...[0, 1].map(() =>
        F(
          280,
          'plaster',
          [
            R('oda', 4, 3, 8, 8, { chamfer: 4 }),
            R('merdiven', 12, 3, 8, 8, { g: 1 }),
            R('oda', 20, 3, 8, 8, { chamfer: 8 }),
            R('sofa', 4, 11, 8, 6, { g: 1, bays: [bay(3, 1, 4, 2, 'cokgen')] }),
            R('sofa', 12, 11, 8, 6, { g: 1 }),
            R('hela', 20, 11, 4, 6),
            R('kiler', 24, 11, 4, 6),
            R('basoda', 4, 17, 8, 8, { chamfer: 2, bays: [bay(2, 1, 6), bay(3, 2, 4, 1)] }),
            R('sofa', 12, 17, 8, 8, { g: 1, bays: [bay(2, 2, 4, 1)] }),
            R('oda', 20, 17, 8, 8, { chamfer: 1, bays: [bay(2, 1, 6)] }),
          ],
          'beyaz',
        ),
      ),
    ],
    roof: tile('hip', 90, { chimneys: 6 }),
    look: look('giyotin'),
    yard: { margin: [4, 5, 4, 8], wall: 'tas', ground: 'kaldirim', gate: 'sacakli' },
    put: [
      ['oven', 'fr'],
      ['fountain', 'fr'],
      ['wood', 'e'],
      ['crt_tree_plane', 'br'],
      ['crt_tree_fruit', 'fr'],
      ['crt_tree_fruit', 'bl'],
      ['well', 'e'],
      ['coop', 'b'],
      ['veg', 'w'],
      ['crt_vine_wall', 'w'],
      ['shade', 'fl'],
      ['crt_bush', 'fl'],
      ['jars', 'e', 3],
    ],
  },
  {
    id: 'bartin_evi',
    title: ['Bartın evi', 'Bartın timber house'],
    province: 74,
    sources: ['1080391'],
    style: 'safranbolu',
    palette: 'bartin',
    plan: 'ic_sofa',
    story: [
      'Koyu tahtaları, beyaz pencereleri ve ortadaki çıkmasıyla her bayrama hazır.',
      'Dark boards, white windows and a bay dead centre: dressed for a holiday all year round.',
    ],
    floors: [
      F(260, 'plaster', [R('merdiven', 4, 4, 6, 7), R('taslik', 10, 4, 14, 16), R('mutfak', 4, 11, 6, 9)], 'bal'),
      ...[0, 1].map(i =>
        F(280, 'boards', [
          R('merdiven', 4, 4, 6, 7, { g: 1 }),
          R('sofa', 10, 4, 14, 7, { g: 1 }),
          R('oda', 4, 11, 8, 9),
          R('sofa', 12, 11, 4, 9, { g: 1, ...(i === 0 ? { bays: [bay(2, 0, 4, 2, 'balkon')] } : {}) }),
          R('basoda', 16, 11, 8, 9),
        ]),
      ),
    ],
    roof: tile('hip', 70, { pediment: true }),
    look: look('giyotin', 'tahta', 'windows'),
    yard: { margin: [4.5, 5, 3, 8], wall: 'cit', ground: 'cim', gate: 'cit' },
    put: [
      ['oven', 'fr'],
      ['well', 'fr'],
      ['veg', 'e'],
      ['coop', 'w'],
      ['laundry', 'bl'],
      ['crt_tree_fruit', 'br'],
      ['crt_tree_fruit', 'w'],
      ['wood', 'e'],
      ['shade', 'fl'],
      ['crt_bush', 'f'],
      ['crt_bush', 'fr'],
      ['crt_tree_plane', 'bl'],
    ],
  },
  {
    id: 'osmaneli_ipekci',
    title: ['Osmaneli ipekçi evi', 'Osmaneli silk-maker house'],
    province: 11,
    sources: ['3377218'],
    style: 'marmara',
    palette: 'kirmizi_beyaz',
    plan: 'ic_sofa',
    size: 'l',
    story: [
      'Üst katta ipek böceği hışırdar, ortadaki çıkmadan bütün meydan görünür.',
      'Silkworms rustle upstairs, and the whole square is in view from the middle bay.',
    ],
    floors: [
      F(300, 'rubble', [R('ahir', 4, 3, 9, 12), R('taslik', 13, 3, 14, 12), R('kiler', 27, 3, 9, 12)]),
      F(280, 'himis', [
        R('oda', 4, 3, 9, 12),
        R('sofa', 13, 3, 14, 12, stair(0, 1, 'in')),
        R('basoda', 27, 3, 9, 12),
        R('hela', 36, 3, 3, 4),
      ]),
      F(270, 'plaster', [
        R('oda', 4, 3, 9, 12),
        R('sofa', 13, 3, 14, 12, { ...stair(0, 1, 'in'), bays: [bay(2, 4, 6, 2, 'balkon')] }),
        R('oda', 27, 3, 9, 12),
      ]),
    ],
    roof: tile('hip', 60, { chimneys: 2 }),
    look: look('kanatli', 'tahta', 'small'),
    yard: { margin: [4, 4, 4, 7], wall: 'cit', ground: 'toprak', gate: 'cift' },
    put: [
      ['oven', 'fr'],
      ['well', 'fl'],
      ['wood', 'e'],
      ['crt_tree_fruit', 'w'],
      ['crt_tree_fruit', 'e'],
      ['coop', 'fr'],
      ['crt_tree_poplar', 'bl'],
      ['crt_tree_poplar', 'br'],
      ['veg', 'b'],
      ['crt_bush', 'f'],
      ['jars', 'w', 3],
      ['crt_tree_olive', 'bl'],
    ],
  },
  {
    id: 'duzce_mavi',
    title: ['Düzce mavi ev', 'The blue house of Düzce'],
    province: 81,
    sources: ['1140829'],
    style: 'marmara',
    palette: 'civit',
    plan: 'orta_sofa',
    size: 's',
    story: [
      'Küçücük, masmavi; arka odalar kapısını yan çevirip sofaya yer açmış.',
      'Tiny and very blue; the back rooms turned their doors sideways to give the hall more room.',
    ],
    floors: [
      F(
        300,
        'plaster',
        [
          R('oda', 5, 3, 7, 10, { chamfer: 4 }),
          R('sofa', 12, 3, 6, 20),
          R('oda', 18, 3, 7, 10, { chamfer: 8 }),
          R('basoda', 5, 13, 7, 10),
          R('oda', 18, 13, 7, 10),
        ],
        'civit',
      ),
    ],
    roof: tile('hip', 55, { cover: 'marsilya' }),
    look: look('kanatli', 'panjur', 'windows'),
    yard: { margin: [4.5, 4.5, 3.5, 7], wall: 'cit', ground: 'cim', gate: 'cit' },
    put: [
      ['oven', 'fr'],
      ['coop', 'e'],
      ['well', 'fl'],
      ['veg', 'fr'],
      ['veg', 'w'],
      ['crt_tree_fruit', 'br'],
      ['wood', 'b', 2],
      ['laundry', 'bl'],
      ['crt_bush', 'f'],
      ['crt_bush', 'f'],
      ['crt_tree_plane', 'bl'],
      ['crt_vine_wall', 'e'],
      ['shade', 'fr'],
    ],
  },
  {
    id: 'akseki_dugmeli',
    title: ['Akseki düğmeli evi', 'Akseki button-wall house'],
    province: 7,
    sources: ['2363319'],
    style: 'akdeniz',
    palette: 'akseki',
    plan: 'orta_sofa',
    size: 'l',
    story: [
      'Duvarından ahşap düğmeler fışkırır; taşı harçsız gibi durur, ustası sabır küpüdür.',
      'Timber "buttons" stick out of its walls: the stones look as if nothing but patience holds them.',
    ],
    floors: [
      F(260, 'dugmeli', [
        R('kiler', 8, 3, 8, 12),
        R('samanlik', 16, 3, 16, 7),
        R('kiler', 32, 3, 6, 7),
        R('taslik', 16, 10, 7, 15),
        R('ahir', 23, 10, 9, 15),
        R('kiler', 8, 15, 8, 10),
      ]),
      F(300, 'dugmeli', [
        R('oda', 8, 3, 8, 7, { chamfer: 4 }),
        R('eyvan', 16, 3, 7, 7, { g: 1 }),
        R('oda', 23, 3, 9, 7, { chamfer: 8 }),
        R('mutfak', 32, 3, 6, 7),
        R('sofa', 8, 10, 8, 7, { g: 1, bays: [bay(3, 1, 5)] }),
        R('sofa', 16, 10, 7, 7, { g: 1, top: 'kubbe' }),
        R('sofa', 23, 10, 9, 7, { g: 1, bays: [bay(1, 1, 5)] }),
        R('oda', 8, 17, 8, 8, { chamfer: 2 }),
        R('merdiven', 16, 17, 7, 8, { g: 1, bays: [bay(2, 1, 5)] }),
        R('basoda', 23, 17, 9, 8, { chamfer: 1, bays: [bay(1, 2, 4, 1)] }),
      ]),
    ],
    roof: tile('hip', 70, { chimneys: 5 }),
    look: look('giyotin'),
    yard: { margin: [5, 4.5, 3, 8], wall: 'tas', ground: 'toprak', gate: 'cift' },
    put: [
      ['oven', 'fl'],
      ['well', 'w'],
      ['wood', 'e'],
      ['crt_tree_olive', 'br'],
      ['crt_tree_pine', 'bl'],
      ['goats', 'fr'],
      ['crt_tree_pomegranate', 'fr'],
      ['shade', 'f'],
      ['crt_tree_cypress', 'e'],
      ['crt_vine_wall', 'e'],
      ['jars', 'w', 3],
      ['anm_dog', 'fl'],
    ],
  },
  {
    id: 'rize_goz_dolma',
    title: ['Rize göz dolma evi ve serender', 'Rize göz dolma house with serender'],
    province: 53,
    sources: ['651186', '605505', '1080029', '1165304'],
    style: 'karadeniz',
    palette: 'ahsap_tas',
    plan: 'ashaneli',
    story: [
      'Mısır serenderde kurur, fare tekerden döner, aşhanede sohbet hiç sönmez.',
      'The maize dries in the serender, mice turn back at the stone discs, and talk never dies in the kitchen.',
    ],
    floors: [
      F(240, 'rubble', [R('ahir', 6, 3, 18, 10), R('samanlik', 6, 13, 18, 13)]),
      F(280, 'goz_dolma', [
        R('mutfak', 6, 3, 18, 10, { top: 'isiklik', ...stair(1, 2, 'out', 'stone') }),
        R('sofa', 6, 13, 18, 5),
        R('oda', 6, 18, 9, 8),
        R('basoda', 15, 18, 9, 8),
      ]),
    ],
    roof: tile('gable', 120, { pitch: 25 }),
    look: look('kanatli', 'tahta', 'windows'),
    season: 'autumn',
    yard: { margin: [5, 7, 4, 8], wall: 'none', ground: 'cim', gate: 'none' },
    put: [
      ['fountain', 'fl'],
      ['oven', 'fr'],
      ['serender', 'fr'],
      ['corn', 'fl'],
      ['wood', 'w'],
      ['crt_tree_plane', 'bl'],
      ['crt_tree_pine', 'br'],
      ['cows', 'e'],
      ['stack', 'br', 2],
      ['autumn', 'f'],
      ['crt_tree_pine', 'bl'],
      ['coop', 'w'],
      ['crt_bush', 'f'],
      ['crt_bush', 'fl'],
      ['anm_dog', 'f'],
      ['crt_bush', 'e'],
    ],
  },
  {
    id: 'rize_konak',
    title: ['Rize konağı', 'Mansion in the hills of Rize'],
    province: 53,
    sources: ['REYHAN2011', 'CEBECI2021'],
    style: 'karadeniz',
    palette: 'ahsap_tas',
    plan: 'ashaneli',
    size: 'l',
    story: [
      'Vadiden bakana üç kat, arkadan gelene iki. Üstteki cumbada oturan, gelen misafiri herkesten önce görür.',
      'Three storeys from the valley, two from the path behind. Whoever sits in the bay on top sees the guests first.',
    ],
    floors: [
      F(310, 'ashlar', [R('ahir', 0, 9, 10, 22), R('taslik', 10, 9, 7, 22), R('ahir', 17, 9, 10, 22)]),
      F(320, 'goz_dolma', [
        R('oda', 0, 0, 8, 7, CUT),
        R('sofa', 0, 7, 8, 8, CUT),
        R('mutfak', 8, 0, 10, 15, CUT),
        R('taslik', 18, 0, 9, 15, CUT),
        R('kiler', 0, 15, 9, 8, CUT),
        R('sofa', 9, 15, 9, 16),
        R('kiler', 18, 15, 9, 8, CUT),
        R('oda', 0, 23, 9, 8, CORNER),
        R('oda', 18, 23, 9, 8, CORNER),
      ]),
      F(300, 'goz_dolma', [
        R('oda', 0, 0, 8, 8, CUT),
        R('sofa', 0, 8, 8, 7, CUT),
        R('sofa', 8, 0, 10, 15, CUT),
        R('oda', 18, 0, 9, 8, CUT),
        R('oda', 18, 8, 9, 7, CUT),
        R('oda', 0, 15, 9, 8, CUT),
        R('sofa', 9, 15, 9, 16, { bays: [bay(2, 1, 7, 3)] }),
        R('oda', 18, 15, 9, 8, CUT),
        R('oda', 0, 23, 9, 8, CORNER),
        R('basoda', 18, 23, 9, 8, CORNER),
      ]),
    ],
    roof: tile('hip', 100, { pitch: 17 }),
    look: look('giyotin', 'yok', 'windows'),
    yard: { margin: [4, 6.5, 2.5, 6], wall: 'none', ground: 'cim', gate: 'none', hill: 3 },
    put: [
      ['serender', 'fr'],
      ['fountain', 'w'],
      ['oven', 'e'],
      ['wood', 'w'],
      ['crt_tree_pine', 'bl'],
      ['crt_tree_pine', 'br'],
      ['crt_tree_plane', 'br'],
      ['crt_tea_row', 'fl'],
      ['crt_tea_row', 'fl'],
      ['crt_tea_row', 'fl'],
      ['cows', 'fr'],
      ['coop', 'w'],
      ['crt_bush', 'f'],
      ['crt_bush', 'fl'],
      ['anm_dog', 'f'],
      ['crt_beehive', 'w'],
      ['crt_bush', 'e'],
    ],
  },
  {
    id: 'uzungol_ashaneli',
    title: ['Uzungöl aşhaneli evi', 'Uzungöl kitchen-hearth house'],
    province: 61,
    sources: ['605505'],
    style: 'karadeniz',
    palette: 'kutuk',
    plan: 'ashaneli',
    story: [
      'Ortada ocağı hiç sönmeyen bir aşhane, ışığı tepeden alır; evin kalbi orada atar.',
      'A kitchen whose hearth never cools takes its light from the roof, and the heart of the house beats there.',
    ],
    floors: [
      F(240, 'rubble', [R('ahir', 9, 3, 16, 8), R('samanlik', 9, 11, 16, 7), R('kiler', 25, 3, 7, 15)]),
      F(270, 'log', [
        R('kiler', 9, 3, 6, 8),
        R('mutfak', 15, 3, 10, 8, { top: 'isiklik' }),
        R('oda', 25, 3, 7, 8),
        R('kiler', 9, 11, 6, 7),
        R('sofa', 15, 11, 10, 7),
        R('oda', 25, 11, 7, 7),
        R('hayat', 9, 18, 20, 5, { ...open(1, 2, 3), ...stair(3, 0, 'out', 'stone') }),
      ]),
    ],
    roof: tile('gable', 130, { pitch: 25 }),
    look: look('kanatli', 'tahta', 'windows'),
    season: 'winter',
    time: 'day',
    yard: { margin: [6, 6, 3.5, 8], wall: 'cit', ground: 'cim', gate: 'cit' },
    put: [
      ['oven', 'fr'],
      ['serender', 'fr'],
      ['wood', 'e'],
      ['crt_tree_pine', 'bl'],
      ['crt_tree_pine', 'br'],
      ['winter', 'f'],
      ['stack', 'w', 1],
      ['crt_tree_pine', 'w'],
      ['wood', 'bl'],
      ['anm_dog', 'fl'],
      ['crt_snow_pile', 'fl'],
      ['crt_bush', 'fr'],
      ['fountain', 'fl'],
    ],
  },
  {
    id: 'konya_mabeynli',
    title: ['Konya mabeynli kerpiç ev', 'Konya adobe house with a mabeyn'],
    province: 42,
    sources: ['688329'],
    style: 'konya',
    palette: 'saman',
    plan: 'mabeyn',
    story: [
      'İki oda arasında bir mabeyn: misafir de soluklanır, ayakkabı da.',
      'A little in-between room separates the two: guests catch their breath there, and so do the shoes.',
    ],
    floors: [
      F(300, 'mud', [
        R('oda', 6, 6, 8, 10),
        R('sofa', 14, 6, 6, 10),
        R('basoda', 20, 6, 9, 10),
        R('mutfak', 29, 6, 8, 10),
        R('hayat', 14, 16, 6, 4, open(1, 2, 3)),
      ]),
    ],
    roof: flat(30),
    look: look('kanatli', 'yok', 'windows'),
    yard: { margin: [3.5, 3, 2.5, 7.5], wall: 'kerpic', ground: 'toprak', gate: 'cift' },
    put: [
      ['oven', 'fr'],
      ['well', 'fl'],
      ['crt_tree_poplar', 'bl'],
      ['crt_tree_poplar', 'bl'],
      ['crt_tree_poplar', 'br'],
      ['tandir', 'f'],
      ['stack', 'w'],
      ['sheep', 'fr'],
      ['cart', 'fl'],
      ['veg', 'e'],
      ['coop', 'br'],
      ['crt_tree_fruit', 'w'],
      ['crt_vine_wall', 'fr'],
    ],
  },
  {
    id: 'konya_konak',
    title: ['İki katlı Konya kerpiç konağı', 'Two-storey Konya adobe mansion'],
    province: 42,
    sources: ['688329'],
    style: 'konya',
    palette: 'badana',
    plan: 'uc_oda',
    story: [
      'Köyün en yüksek toprak damı onundur; horozu bile bunu bilir, ona göre öter.',
      'It owns the highest earth roof in the village; even the rooster knows it and crows accordingly.',
    ],
    floors: [
      F(280, 'mud', [
        R('oda', 6, 4, 7, 13),
        R('mutfak', 13, 4, 6, 13),
        R('kiler', 19, 4, 7, 13),
        R('hayat', 6, 17, 20, 5, open(1, 2, 3)),
      ]),
      F(300, 'mud', [
        R('oda', 6, 4, 7, 13),
        R('sofa', 13, 4, 6, 13, stair(1, 2, 'out', 'stone')),
        R('basoda', 19, 4, 7, 13),
      ]),
    ],
    roof: flat(30),
    look: look('kanatli', 'yok', 'windows'),
    yard: { margin: [3.5, 3.5, 2.5, 7.5], wall: 'kerpic', ground: 'toprak', gate: 'cift' },
    put: [
      ['oven', 'e'],
      ['well', 'fl'],
      ['crt_tree_poplar', 'bl'],
      ['crt_tree_poplar', 'bl'],
      ['coop', 'fr'],
      ['stack', 'w', 2],
      ['tandir', 'fr'],
      ['crt_tree_fruit', 'br'],
      ['wood', 'e'],
      ['cart', 'fl'],
      ['crt_dung_stack', 'br'],
      ['dog', 'f'],
    ],
  },
  {
    id: 'tahtali_tas',
    title: ['Tahtalı taş evi', 'Tahtalı mountain stone house'],
    province: 42,
    sources: ['688329'],
    style: 'konya',
    palette: 'mavi_kapi',
    plan: 'mabeyn',
    story: [
      'Damdaki sırıklar kirpi gibi durur; koyunlar da evin halkındandır.',
      'Its roof poles bristle like a hedgehog, and the sheep count as family.',
    ],
    floors: [
      F(270, 'rubble_hatil', [
        R('samanlik', 3, 3, 6, 18),
        R('oda', 9, 3, 9, 8),
        R('oda', 18, 3, 8, 8, { to: 5 }),
        R('sofa', 9, 11, 9, 10),
        R('basoda', 18, 11, 8, 10),
        R('ahir', 26, 3, 7, 18),
      ]),
    ],
    roof: flat(35),
    look: look('kucuk', 'yok', 'small'),
    yard: { margin: [3, 3, 2.5, 7], wall: 'tas', ground: 'toprak', gate: 'cit' },
    put: [
      ['sheep', 'fl'],
      ['sheep', 'fr', 2],
      ['tandir', 'f'],
      ['dung', 'e'],
      ['stack', 'w'],
      ['wood', 'e'],
      ['crt_tree_poplar', 'bl'],
      ['crt_tree_poplar', 'br'],
      ['well', 'fr'],
      ['dog', 'f'],
      ['cart', 'fl'],
      ['oven', 'w'],
      ['crt_tree_poplar', 'bl'],
    ],
  },
  {
    id: 'erzurum_tandir',
    title: ['Erzurum tandır evi', 'Erzurum tandır house'],
    province: 25,
    sources: ['1180172'],
    style: 'dogu',
    palette: 'boz_tas',
    plan: 'iki_oda',
    story: [
      'Dışarıda diz boyu kar, içeride tandır; kırlangıç örtüden bir parça gök görünür.',
      'Knee-deep snow outside, the tandır glowing inside, and a square of sky through the swallow-lantern ceiling.',
    ],
    floors: [
      F(300, 'rubble_hatil', [
        R('samanlik', 5, 3, 6, 9),
        R('tandir', 11, 3, 12, 12, { top: 'kirlangic' }),
        R('merdiven', 23, 3, 5, 12),
        R('oda', 28, 3, 8, 12),
      ]),
      F(270, 'adobe', [R('merdiven', 23, 3, 5, 12), R('basoda', 28, 3, 8, 12)]),
    ],
    roof: flat(30),
    look: look('kucuk', 'tahta', 'small'),
    season: 'winter',
    time: 'dusk',
    yard: { margin: [4.5, 4, 3, 8], wall: 'tas', ground: 'toprak', gate: 'cift' },
    put: [
      ['oven', 'fr'],
      ['dung', 'e'],
      ['wood', 'w'],
      ['stack', 'fl'],
      ['crt_tree_poplar', 'br'],
      ['crt_tree_poplar', 'br'],
      ['cart', 'fr'],
      ['winter', 'f'],
      ['sheep', 'w', 2],
      ['dog', 'f'],
      ['fountain', 'fr'],
      ['crt_snow_pile', 'bl'],
      ['crt_tree_pine', 'bl'],
    ],
  },
  {
    id: 'bayburt_tas',
    title: ['Bayburt taş evi', 'Bayburt stone house'],
    province: 69,
    sources: ['897335'],
    style: 'dogu',
    palette: 'kirecli',
    plan: 'mabeyn',
    story: [
      'Pencereye para vermemiş, duvara vermiş; kış gelince haklı çıkmış.',
      'It spent nothing on windows and everything on walls, and winter proved it right.',
    ],
    floors: [
      F(280, 'rubble', [
        R('basoda', 5, 3, 20, 8, { to: 2 }),
        R('tandir', 5, 11, 20, 9, { top: 'kirlangic' }),
        R('oda', 5, 20, 8, 7),
        R('taslik', 13, 20, 4, 7),
        R('oda', 17, 20, 8, 7),
      ]),
    ],
    roof: flat(30, 3),
    look: look('kucuk', 'yok', 'small'),
    yard: { margin: [5, 5, 3, 7], wall: 'tas', ground: 'toprak', gate: 'cift' },
    put: [
      ['oven', 'fr'],
      ['wood', 'e'],
      ['dung', 'w'],
      ['stack', 'fr'],
      ['crt_tree_poplar', 'bl'],
      ['crt_tree_poplar', 'bl'],
      ['crt_tree_poplar', 'br'],
      ['cart', 'fl'],
      ['sheep', 'e'],
      ['dog', 'f'],
      ['fountain', 'fl'],
      ['cows', 'w', 1],
      ['coop', 'br'],
      ['crt_dung_stack', 'br'],
      ['laundry', 'bl'],
    ],
  },
  {
    id: 'mardin_terasli',
    title: ['Mardin teraslı, revaklı evi', 'Mardin house with arcade and terrace'],
    province: 47,
    sources: ['200982', '76170'],
    style: 'mardin',
    palette: 'bal',
    plan: 'revak',
    story: [
      'Alttakinin damı üsttekinin terası; yaz gecesi yıldızlar yorgan olur.',
      'The roof below is the terrace above, and on summer nights the stars are the quilt.',
    ],
    floors: [
      F(
        360,
        'ashlar',
        [
          R('mutfak', 3, 3, 8, 11),
          R('eyvan', 11, 3, 8, 11, open(2)),
          R('oda', 19, 3, 8, 11),
          R('ahir', 27, 3, 9, 11),
          R('hayat', 3, 14, 24, 5, open(1, 2, 3)),
        ],
        'bal',
      ),
      F(
        340,
        'ashlar',
        [
          R('oda', 3, 3, 8, 8),
          R('eyvan', 11, 3, 7, 8, open(2)),
          R('basoda', 18, 3, 8, 8),
          R('teras', 3, 11, 31, 8, stair(2, 24, 'along', 'stone')),
        ],
        'bal',
      ),
    ],
    roof: flat(20),
    look: look('kemerli', 'yok'),
    yard: { margin: [3.5, 4, 2.5, 11], wall: 'tas', ground: 'sal_tasi', gate: 'kemerli' },
    put: [
      ['oven', 'fr'],
      ['basin', 'fl'],
      ['well', 'fr'],
      ['crt_tree_pomegranate', 'fr'],
      ['crt_tree_fruit', 'w'],
      ['jars', 'e', 4],
      ['taht', 'f'],
      ['fountain', 'w'],
      ['crt_vine_wall', 'e'],
      ['goats', 'br'],
      ['crt_tree_fruit', 'br'],
      ['crt_bush', 'fl'],
      ['crt_tin_planter', 'f'],
    ],
  },
  {
    id: 'midyat_evi',
    title: ['Midyat evi', 'Midyat house'],
    province: 47,
    sources: ['76170'],
    style: 'mardin',
    palette: 'gun_batimi',
    plan: 'revak',
    story: [
      'Taşı dantel gibi işlenmiş; komşu ustalar gizlice bakıp iç çekmiş.',
      'Its stone is carved like lace, and neighbouring masons sneak a look and sigh.',
    ],
    floors: [
      F(340, 'ashlar', [
        R('kiler', 5, 3, 8, 9),
        R('mutfak', 13, 3, 9, 9),
        R('ahir', 22, 3, 8, 9),
        R('hayat', 5, 12, 25, 5, open(1, 2, 3)),
      ]),
      F(340, 'ashlar', [
        R('oda', 5, 3, 8, 9),
        R('eyvan', 13, 3, 9, 9, open(2)),
        R('basoda', 22, 3, 8, 9),
        R('teras', 5, 12, 25, 6, stair(2, 15, 'along', 'stone')),
      ]),
    ],
    roof: flat(20),
    look: look('kemerli', 'yok'),
    time: 'dusk',
    yard: { margin: [4, 4, 2.5, 10], wall: 'tas', ground: 'sal_tasi', gate: 'kemerli' },
    put: [
      ['well', 'fl'],
      ['crt_tree_fruit', 'e'],
      ['oven', 'fr'],
      ['jars', 'w', 4],
      ['taht', 'f'],
      ['crt_tree_pomegranate', 'w'],
      ['shade', 'fr'],
      ['crt_vine_wall', 'fl'],
      ['crt_tin_planter', 'f'],
      ['crt_tree_fruit', 'bl'],
      ['goats', 'br', 2],
    ],
  },
  {
    id: 'diyarbakir_avlulu',
    title: ['Diyarbakır bazalt avlulu evi', 'Diyarbakır basalt courtyard house'],
    province: 21,
    sources: ['432169', '432138'],
    style: 'diyarbakir',
    palette: 'karacadag',
    plan: 'avlulu',
    size: 'l',
    story: [
      'Dışı kara taş, içi serin avlu; yazın eyvana çekilen bir daha çıkmak istemez.',
      'Black stone outside, a cool court inside: whoever retreats to the eyvan in summer refuses to leave.',
    ],
    // the courtyard is open to the south so that the arcades face the street camera
    floors: [
      F(350, 'basalt', [
        R('mutfak', 0, 0, 11, 9),
        R('eyvan', 11, 0, 14, 9, open(2)),
        R('basoda', 25, 0, 11, 9),
        R('oda', 0, 9, 9, 9),
        R('oda', 27, 9, 9, 9),
        R('oda', 27, 18, 9, 9),
        R('hela', 0, 18, 5, 5),
      ]),
      F(360, 'basalt', [
        R('basoda', 0, 0, 11, 9),
        R('eyvan', 11, 0, 14, 9, open(2)),
        R('basoda', 25, 0, 11, 9),
        R('oda', 27, 9, 9, 9),
        R('teras', 0, 9, 9, 9),
        R('hayat', 11, 9, 14, 4, { ...open(1, 2, 3), ...stair(2, 0, 'along', 'stone') }),
      ]),
    ],
    roof: flat(45),
    look: look('kemerli', 'yok'),
    yard: { margin: [2, 2.5, 2, 9], wall: 'bazalt', ground: 'bazalt', gate: 'kemerli' },
    put: [
      ['crt_tree_cypress', 'bl'],
      ['crt_tree_fruit', 'br'],
      ['arbour', 'f'],
      ['oven', 'f'],
      ['crt_pool_round', 'f'],
      ['crt_tree_fruit', 'fl'],
      ['crt_tree_pomegranate', 'fr'],
      ['taht', 'fl'],
      ['well', 'w'],
      ['jars', 'f', 4],
      ['crt_pot_geranium', 'f'],
      ['crt_pot_geranium', 'f'],
      ['crt_pot_geranium', 'f'],
      ['shade', 'fr'],
      ['crt_vine_wall', 'fr'],
      ['crt_vine_wall', 'fl'],
      ['crt_bush', 'f'],
      ['anm_cat', 'f'],
    ],
  },
  {
    id: 'antep_evi',
    title: ['Antep avlulu taş evi', 'Antep courtyard house'],
    province: 27,
    sources: ['V2'],
    style: 'antep',
    palette: 'krem',
    plan: 'avlulu',
    size: 'l',
    story: [
      'Avlunun döşemesi nakışlı, merdiveni taştan; küpler sıraya dizilmiş, bekler.',
      'A patterned courtyard floor, a stone stair, and the jars wait politely in a row.',
    ],
    floors: [
      F(360, 'ashlar', [
        R('kiler', 0, 0, 10, 9),
        R('mutfak', 10, 0, 10, 9),
        R('ahir', 20, 0, 8, 9),
        R('oda', 19, 9, 9, 10),
        R('kiler', 19, 19, 9, 8),
      ]),
      F(340, 'ashlar', [
        R('oda', 0, 0, 10, 9),
        R('basoda', 10, 0, 10, 9),
        R('eyvan', 20, 0, 8, 9, open(2)),
        R('oda', 19, 9, 9, 10),
        R('hayat', 0, 9, 19, 4, { ...open(2, 3), ...stair(2, 4, 'along', 'stone') }),
      ]),
    ],
    roof: tile('hip', 45, { pitch: 16 }),
    look: look('kemerli', 'yok'),
    yard: { margin: [2.5, 2.5, 2, 10], wall: 'tas', ground: 'sal_tasi', gate: 'kemerli' },
    put: [
      ['oven', 'fr'],
      ['basin', 'fl'],
      ['crt_tree_pomegranate', 'fl'],
      ['crt_tree_fruit', 'fr'],
      ['jars', 'w', 4],
      ['well', 'f'],
      ['shade', 'fr'],
      ['fountain', 'w'],
      ['crt_vine_wall', 'fr'],
      ['crt_pot_geranium', 'fl'],
      ['crt_pot_geranium', 'f'],
      ['taht', 'fl'],
    ],
  },
  {
    id: 'yoruk_evi',
    title: ['Yörük evi', 'Tiny Yörük house'],
    province: 33,
    sources: ['4815178'],
    style: 'akdeniz',
    palette: 'sakar',
    plan: 'iki_oda',
    size: 's',
    story: [
      'İki göz oda, bir hayat, koca bir ağaç: daha ne olsun?',
      'Two rooms, a porch and one enormous tree: what more could anyone want?',
    ],
    floors: [F(260, 'rubble', [R('oda', 8, 6, 7, 7), R('oda', 15, 6, 7, 7), R('hayat', 8, 13, 14, 5, open(1, 2, 3))])],
    roof: tile('gable', 60),
    look: look('kucuk', 'tahta', 'windows'),
    season: 'spring',
    yard: { margin: [5, 5, 4, 8], wall: 'cit', ground: 'toprak', gate: 'cit' },
    put: [
      ['well', 'fl'],
      ['crt_tree_plane', 'br'],
      ['tandir', 'fl'],
      ['wood', 'w'],
      ['goats', 'fr'],
      ['dog', 'f'],
      ['coop', 'e', 3],
      ['churn', 'w'],
      ['crt_tree_pomegranate', 'bl'],
      ['crt_beehive', 'bl'],
      ['crt_beehive', 'bl'],
      ['laundry', 'b'],
      ['crt_bush', 'fr'],
      ['crt_bush', 'fl'],
    ],
  },
  {
    id: 'nevsehir_kemerli',
    title: ['Nevşehir kemerli taş evi', 'Arched stone house of Nevşehir'],
    province: 50,
    sources: ['89593'],
    style: 'kapadokya',
    palette: 'tuf',
    plan: 'avlulu',
    story: [
      'Sarı taş ustanın elinde kemer olmuş; akşam güneşi vurunca bütün avlu ışır.',
      'In the mason’s hands the yellow stone turned into arches; when the evening sun hits, the whole courtyard glows.',
    ],
    floors: [
      F(300, 'ashlar', [
        R('ahir', 0, 0, 9, 9),
        R('kiler', 9, 0, 8, 9),
        R('kiler', 17, 0, 9, 9),
        R('mutfak', 18, 9, 8, 10),
      ]),
      F(340, 'ashlar', [
        R('oda', 0, 0, 9, 9),
        R('eyvan', 9, 0, 8, 9, open(2)),
        R('basoda', 17, 0, 9, 9),
        R('oda', 18, 9, 8, 10),
        R('hayat', 0, 9, 18, 5, { ...open(2, 3), ...stair(2, 2, 'along', 'stone') }),
      ]),
    ],
    roof: flat(20),
    look: look('kemerli', 'yok'),
    yard: { margin: [3.5, 3, 2.5, 10], wall: 'tas', ground: 'sal_tasi', gate: 'kemerli' },
    put: [
      ['well', 'fr'],
      ['jars', 'w', 4],
      ['tandir', 'fl'],
      ['crt_tree_fruit', 'w'],
      ['oven', 'fr'],
      ['crt_tree_poplar', 'bl'],
      ['crt_vine_wall', 'e'],
      ['shade', 'f'],
      ['crt_pot_geranium', 'f'],
      ['coop', 'br', 3],
      ['crt_tree_fruit', 'fr'],
    ],
  },
  {
    id: 'kayseri_boz_tas',
    title: ['Kayseri boz taş evi', 'Grey stone house of Kayseri'],
    province: 38,
    sources: ['89593'],
    style: 'kapadokya',
    palette: 'boz',
    plan: 'mabeyn',
    story: [
      'Ağırbaşlı, boz, sağlam; ama kapısının önü her zaman saksı dolu.',
      'Grave, grey and solid, yet its doorstep is never without flower pots.',
    ],
    floors: [
      F(320, 'ashlar', [
        R('oda', 0, 0, 9, 11),
        R('sofa', 9, 0, 6, 11),
        R('basoda', 15, 0, 10, 11),
        R('mutfak', 25, 2, 7, 9),
        R('hayat', 9, 11, 6, 4, open(1, 2, 3)),
      ]),
    ],
    roof: flat(20, 3),
    look: look('kemerli', 'yok', 'windows'),
    yard: { margin: [3, 3, 2.5, 7], wall: 'tas', ground: 'toprak', gate: 'kemerli' },
    put: [
      ['tandir', 'fr'],
      ['well', 'fl'],
      ['wood', 'e'],
      ['crt_tree_fruit', 'bl'],
      ['crt_tree_poplar', 'br'],
      ['crt_tree_poplar', 'br'],
      ['stack', 'w'],
      ['veg', 'fr'],
      ['jars', 'w', 3],
      ['coop', 'b'],
      ['crt_vine_wall', 'fl'],
      ['shade', 'fl'],
      ['crt_pot_geranium', 'f'],
      ['crt_pot_geranium', 'f'],
      ['crt_tree_fruit', 'w'],
    ],
  },
  {
    id: 'nigde_terasli',
    title: ['Niğde teraslı taş evi', 'Niğde stone house with a terrace'],
    province: 51,
    sources: ['89593'],
    style: 'kapadokya',
    palette: 'pembe',
    plan: 'l_sofa',
    story: [
      'Pembe taşlı, alçak gönüllü; damın bir köşesi akşam oturmasına ayrılmış.',
      'Pink-stoned and modest, with one corner of the roof saved for sitting out in the evening.',
    ],
    floors: [
      F(280, 'ashlar', [
        R('kiler', 0, 0, 9, 9),
        R('mutfak', 9, 0, 8, 9),
        R('ahir', 17, 0, 9, 9),
        R('kiler', 17, 9, 9, 8),
      ]),
      F(320, 'ashlar', [
        R('oda', 0, 0, 9, 9),
        R('basoda', 9, 0, 8, 9),
        R('teras', 17, 0, 9, 9),
        R('oda', 17, 9, 9, 8, { g: 1 }),
        R('hayat', 0, 9, 17, 5, { ...open(2, 3), ...stair(2, 1, 'along', 'stone') }),
      ]),
    ],
    roof: flat(20),
    look: look('kemerli', 'yok'),
    yard: { margin: [3.5, 3.5, 3, 8], wall: 'tas', ground: 'toprak', gate: 'kemerli' },
    put: [
      ['oven', 'fl'],
      ['crt_tree_fruit', 'fr'],
      ['jars', 'w', 3],
      ['well', 'f'],
      ['wood', 'w'],
      ['crt_tree_poplar', 'bl'],
      ['veg', 'e'],
      ['crt_vine_wall', 'fr'],
      ['stack', 'br', 2],
      ['crt_pot_geranium', 'f'],
      ['crt_tree_pomegranate', 'fr'],
      ['coop', 'fr', 3],
    ],
  },
];

const file = new URL('../../app/data/houses.json', import.meta.url),
  wanted = process.argv[2]?.split(',') ?? [],
  all = wanted[0] === 'all',
  unknown = wanted.filter(id => !all && !defs.some(d => d.id === id));
if (!wanted.length || unknown.length) {
  console.error(
    unknown.length ? `unknown: ${unknown.join(' ')}` : 'usage: node tools/houses/build_houses.ts <id,…> | all',
  );
  process.exit(1);
}
const before = JSON.parse(readFileSync(file, 'utf8')) as ReadyHouse[];
const list = defs.map(d => (!all && !wanted.includes(d.id) && before.find(h => h.id === d.id)) || build(d));
writeFileSync(file, '[\n' + list.map(h => JSON.stringify(h)).join(',\n') + '\n]\n');
console.log(`${list.length} houses: ${list.map(h => `${h.id} ${h.house.props.length}p`).join(', ')}`);
