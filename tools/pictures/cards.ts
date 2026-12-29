// A picture for every option card of easy mode: one house per group, the choice applied to it, and the camera close to what changes.
import { buildModel } from '../../app/core/build/index.ts';
import { SurfaceWriter } from '../../app/core/build/mesh.ts';
import type { Box3, BuiltModel, CameraPose, OptionGroup, PickKind } from '../../app/core/contracts.ts';
import { generateHouse, plansFor, replan } from '../../app/core/generate.ts';
import {
  type House,
  LAYER,
  PLAN_IDS,
  type ReadyHouse,
  type SeasonId,
  STYLE_IDS,
  type TimeId,
} from '../../app/core/model.ts';
import { FURNITURE, OPTIONS, withBays, withRoofKind } from '../../app/core/options.ts';
import houses from '../../app/data/houses.json';
import kitIndex from '../../app/data/kit.json';
import { drawPlan, drawStair } from './plan.ts';
import { at, canvas, centre, file, frame, load, nearest, type Out, picks, render, scaled, union } from './studio.ts';

const W = 576,
  H = 432,
  BG = '#191b1d';
const READY = houses as unknown as ReadyHouse[];
const PARTS = (kitIndex as unknown as { parts: Record<string, { size: number[]; pivot: string; tint?: string }> })
  .parts;
const ready = (id: string) => structuredClone(READY.find(r => r.id === id)!.house);
const group = (id: string) => OPTIONS.find(g => g.id === id)!;

// ------------------------------------------------------------------ the houses the pictures are taken from
const BASES = {
  ege: { seed: 4, style: 'ege', plan: 'uc_oda', size: 'm', floors: 2 },
  safranbolu: { seed: 2, style: 'safranbolu', plan: 'l_sofa', size: 'm', floors: 2 },
  marmara: { seed: 3, style: 'marmara', plan: 'ic_sofa', size: 'm', floors: 2 },
  mardin: { seed: 5, style: 'mardin', plan: 'revak', size: 'm', floors: 2 },
  konya: { seed: 6, style: 'konya', plan: 'mabeyn', size: 'm', floors: 1 },
  // no gallery in front of the street side: windows, doors, walls and bays are in plain sight
  closed: { seed: 2, style: 'safranbolu', plan: 'ic_sofa', size: 'm', floors: 2 },
} as const;
type Base = keyof typeof BASES;
const base = (b: Base): House => ({ ...generateHouse(BASES[b]), env: { time: 'golden', season: 'summer' } });
/** nothing in front of the walls */
function bare(h: House): House {
  const c = structuredClone(h);
  c.props = [];
  c.yard.wall = 'none';
  c.yard.gate.kind = 'none';
  return c;
}
const edit = (h: House, change: (c: House) => void) => {
  const c = structuredClone(h);
  change(c);
  return c;
};
/** the card's choice on the card's house; says so when the card cannot do it */
function choose(h: House, g: OptionGroup, id: string): House {
  const next = g.choose!(h, id);
  if (next === h && g.value!(h) !== id) console.warn(`${g.id}/${id}: choose() left the house as it was`);
  return next;
}

// ------------------------------------------------------------------ looking at a house
type Cam = (m: BuiltModel, h: House) => CameraPose;
interface Shot {
  house: House;
  cam: Cam;
  /** what stands behind the house instead of the card colour */
  backdrop?: HTMLCanvasElement;
  lift?: number;
}
async function photo(
  { house, cam, backdrop, lift = 1.14 }: Shot,
  model = buildModel(house),
): Promise<HTMLCanvasElement> {
  await load(model, house.env);
  const img = await render(W, H, cam(model, house), house.env, { cutout: true });
  const c = scaled(img, 288, 216, `brightness(${lift}) contrast(1.05) saturate(1.08)`);
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'destination-over';
  if (backdrop) g.drawImage(backdrop, 0, 0);
  else {
    g.fillStyle = BG;
    g.fillRect(0, 0, 288, 216);
  }
  return c;
}
/** the sky of a time of day, with sun or moon where it stands then: at card size the light alone does not tell them apart */
function sky(time: TimeId): HTMLCanvasElement {
  const { c, g } = canvas(288, 216);
  const [top, low] = {
    dawn: ['#3d4a78', '#e7a6a0'],
    day: ['#3f7fc4', '#bfe0f2'],
    golden: ['#6a5a58', '#f2b35c'],
    dusk: ['#241f4d', '#d2603f'],
    night: ['#050a1c', '#1c2b58'],
  }[time];
  const paint = g.createLinearGradient(0, 0, 0, 190);
  paint.addColorStop(0, top);
  paint.addColorStop(1, low);
  g.fillStyle = paint;
  g.fillRect(0, 0, 288, 216);
  const [x, y, colour] = (
    {
      dawn: [34, 82, '#ffe3c4'],
      day: [232, 26, '#fffbe8'],
      golden: [250, 50, '#ffd27a'],
      dusk: [260, 88, '#ff8a55'],
      night: [246, 34, '#e8ecff'],
    } as const
  )[time];
  g.fillStyle = colour;
  g.beginPath();
  g.arc(x, y, 19, 0, Math.PI * 2);
  g.fill();
  if (time === 'night') {
    g.fillStyle = top;
    g.beginPath();
    g.arc(x - 9, y - 6, 17, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = colour;
    for (const [a, b] of [
      [30, 30],
      [70, 62],
      [118, 18],
      [172, 42],
      [204, 16],
      [272, 88],
      [18, 96],
    ])
      g.fillRect(a, b, 3, 3);
  }
  return c;
}
const boxFrame = (box: Box3, az: number, el: number, margin = 1.06) => frame(box, az, el, W, H, margin);
/** looks at the street-side pick of a kind nearest to the middle of the house's upper storey */
function facing(m: BuiltModel, kind: PickKind, storey: number, x = 0.5) {
  const b = m.bounds.house,
    list = picks(m, kind, p => p.storey === storey && (p.side === undefined || p.side === 2));
  return nearest(list.length ? list : picks(m, kind), [
    b.min[0] + (b.max[0] - b.min[0]) * x,
    storey * 3 + 1.5,
    b.max[2],
  ]);
}
/** the front door itself, not the door of the stable beside it */
const mainDoor: Cam = m => {
  const door = picks(m, 'door', p => m.layout.openings[p.index!]?.cls === 'main');
  const [x, y, z] = centre(nearest(door, [0, 1, m.bounds.house.max[2]]).box);
  return at([x, y + 0.05, z], 1.4, -14, 5);
};
const detail =
  (kind: PickKind, storey: number, radius: number, az: number, el: number, lift = 0): Cam =>
  m => {
    const [x, y, z] = centre(facing(m, kind, storey).box);
    return at([x, y + lift, z], radius, az, el);
  };
/** south-west corner of the building at a height */
const corner =
  (y: number, radius: number): Cam =>
  m => {
    const walls = union(picks(m, 'wall', p => p.side === 2 && p.storey === (y > 2.6 ? 1 : 0)).map(p => p.box));
    return at([walls.min[0] + radius * 0.5, y, walls.max[2]], radius, -36, 9);
  };

/** the same camera for every card of a group: framed on one house of the group */
const fixed = (of: House, pose: (m: BuiltModel) => CameraPose): Cam => {
  const p = pose(buildModel(of));
  return () => p;
};

// ------------------------------------------------------------------ one group after the other
const openHouse = () => bare(base('ege'));
const bayHouse = () => bare(base('safranbolu'));
const closedHouse = () => bare(base('closed'));
/** the walls in their own colours */
const unpainted = (h: House) =>
  edit(h, c => {
    for (const f of c.floors) delete f.tint;
  });
/** the storeys above the ground of the street side */
const front = (m: BuiltModel) =>
  union(m.picks.filter(p => (p.kind === 'wall' || p.kind === 'cumba') && p.storey > 0 && p.side === 2).map(p => p.box));

const SHOTS: Record<string, (id: string, g: OptionGroup) => Shot | HTMLCanvasElement> = {
  style: id => {
    const pick: Record<string, string> = {
      ege: 'birgi_hayatli',
      safranbolu: 'safranbolu_konagi',
      marmara: 'osmaneli_ipekci',
      karadeniz: 'rize_goz_dolma',
      konya: 'konya_konak',
      kapadokya: 'nevsehir_kemerli',
      dogu: 'erzurum_tandir',
      mardin: 'mardin_terasli',
      diyarbakir: 'diyarbakir_avlulu',
      akdeniz: 'akseki_dugmeli',
      antep: 'antep_evi',
    };
    const h = bare(ready(pick[id]));
    h.env = { time: 'golden', season: 'summer' };
    const open = id === 'mardin' || id === 'diyarbakir' || id === 'antep';
    return {
      house: h,
      cam: m => boxFrame(m.bounds.house, open ? 26 : -30, open ? 24 : 13, 1.02),
      lift: id === 'diyarbakir' ? 1.55 : 1.18,
    };
  },
  // drawn to one scale: in a picture of the house the three sizes look alike
  size: (id, g) => drawPlan(choose(bare(base('ege')), g, id), choose(bare(base('ege')), g, 'l')),
  storeys: (id, g) => {
    const b = bare(base('safranbolu')),
      three = choose(b, g, '3');
    const four = edit(three, c => {
      c.floors.push(structuredClone(c.floors[2]));
    });
    return {
      house: id === '4' ? four : choose(b, g, id),
      cam: fixed(four, m => boxFrame(m.bounds.house, -22, 7, 0.98)),
    };
  },
  wallLower: (id, g) => ({ house: choose(unpainted(closedHouse()), g, id), cam: corner(1.35, 1.3), lift: 1.2 }),
  wallUpper: (id, g) => ({ house: choose(unpainted(closedHouse()), g, id), cam: corner(4.25, 1.4), lift: 1.2 }),
  window: (id, g) => ({
    house: choose(
      edit(closedHouse(), c => {
        c.look.shutter = 'yok';
      }),
      g,
      id,
    ),
    cam: detail('window', 1, 0.82, -12, 3),
    lift: 1.04,
  }),
  shutter: (id, g) => ({ house: choose(closedHouse(), g, id), cam: detail('window', 1, 0.92, -20, 3), lift: 1.04 }),
  door: (id, g) => ({ house: choose(closedHouse(), g, id), cam: mainDoor, lift: 1.06 }),
  streetGround: id => {
    // the generator's own "small" and "windows" often come out alike, so the three fronts are laid out by hand
    const b = bare({
      ...generateHouse({ seed: 1, style: 'safranbolu', plan: 'ic_sofa', size: 'm', floors: 2 }),
      env: { time: 'golden', season: 'summer' },
    });
    b.floors[0].finish = 'plaster';
    const h = edit(b, c => {
      for (const r of c.floors[0].rooms) {
        const faces = (r.faces ?? [null, null, null, null]).slice();
        const items =
          id === 'blind'
            ? []
            : (r.w >= 7 ? [r.w - 3, r.w + 3] : [r.w]).map(p => ({
                k: 'w' as const,
                t: id === 'small' ? 'kucuk' : 'kanatli',
                p,
              }));
        const door = buildModel(b).layout.openings.some(
          o => o.storey === 0 && o.k === 'd' && o.room === r.id && o.face === 2,
        );
        if (!door) faces[2] = { mode: 'custom', items };
        r.faces = faces;
      }
    });
    return {
      house: h,
      cam: fixed(b, m =>
        boxFrame(union(picks(m, 'wall', p => p.side === 2 && p.storey === 0).map(p => p.box)), -10, 5, 0.86),
      ),
      lift: 1.08,
    };
  },
  bay: (id, g) => ({
    house: choose(closedHouse(), g, id),
    cam: m => boxFrame(union(picks(m, 'cumba').map(p => p.box)), 34, 2, 1.2),
  }),
  cumbaPlace: (id, g) => ({
    house: choose(closedHouse(), g, id),
    cam: fixed(withBays(closedHouse(), 'iki')!, m => boxFrame(front(m), -24, 6, 1.04)),
  }),
  bayDepth: (id, g) => {
    const b = withBays(closedHouse(), 'orta')!;
    return {
      house: choose(b, g, id),
      cam: fixed(choose(b, g, '3'), m => boxFrame(union(picks(m, 'cumba').map(p => p.box)), 66, 16, 1.25)),
    };
  },
  pediment: (id, g) => ({
    house: choose(withBays(closedHouse(), 'orta')!, g, id),
    cam: m => boxFrame(union(picks(m, 'cumba').map(p => p.box)), 8, 6, 1.45),
  }),
  bracket: (id, g) => ({
    house: choose(withBays(closedHouse(), 'orta')!, g, id),
    lift: 1.4,
    cam: m => {
      const b = union(picks(m, 'cumba').map(p => p.box));
      return at([b.min[0] + 0.55, b.min[1] - 0.15, b.max[2] - 0.25], 0.85, 52, -6);
    },
  }),
  hayatType: (id, g) => {
    const b = bare(base('ege')),
      h = id === 'yok' ? replan(b, { plan: 'iki_oda' }) : choose(b, g, id);
    return { house: h, cam: fixed(b, m => boxFrame(m.bounds.house, 14, 11, 0.9)), lift: 1.28 };
  },
  post: (id, g) => ({ house: choose(openHouse(), g, id), cam: detail('post', 1, 1.35, 22, 7), lift: 1.35 }),
  rail: (id, g) => {
    const b = id === 'usul' ? bare(base('safranbolu')) : openHouse();
    // framed on the house as it is: without a railing there is nothing to look for
    return { house: choose(b, g, id), cam: fixed(b, m => detail('rail', 1, 0.82, 14, 9, 0.05)(m, b)), lift: 1.35 };
  },
  arch: (id, g) => ({ house: choose(openHouse(), g, id), cam: detail('rail', 1, 1.25, 6, 3, 1.15), lift: 1.4 }),
  stair: id => drawStair(id as 'along'),
  stairMat: (id, g) => ({
    house: choose(openHouse(), g, id),
    cam: m => boxFrame(union(picks(m, 'stair').map(p => p.box)), 34, 16, 1.02),
    lift: 1.3,
  }),
  roofKind: (id, g) => {
    const h = id === 'cadir' ? bare(ready('yoruk_evi')) : choose(closedHouse(), g, id);
    if (id === 'cadir') {
      h.roof.kind = 'cadir';
      h.roof.cover = 'keci_kili';
      h.env = { time: 'golden', season: 'summer' };
    }
    // steeply from the front, so that both ends of the ridge show
    return { house: h, cam: m => boxFrame(m.bounds.house, 4, 50, 0.96), lift: id === 'cadir' ? 1.45 : 1.14 };
  },
  roofCover: (id, g) => {
    // earth wants a flat roof, goat hair a tent; the others a pitched one
    const h =
      id === 'toprak'
        ? withRoofKind(bayHouse(), 'flat')
        : id === 'keci_kili'
          ? edit(bare(ready('yoruk_evi')), c => {
              c.roof.kind = 'cadir';
              c.env = { time: 'golden', season: 'summer' };
            })
          : bayHouse();
    return {
      house:
        h.roof.cover === id
          ? h
          : id === 'keci_kili'
            ? edit(h, c => {
                c.roof.cover = 'keci_kili';
              })
            : choose(h, g, id),
      cam: m => {
        const b = m.bounds.house;
        return at([b.min[0] + 2, b.max[1] - 1.5, b.max[2] - 1.3], 1.75, -28, 34);
      },
      lift: id === 'keci_kili' ? 1.7 : 1.14,
    };
  },
  pitch: (id, g) => {
    const b = withRoofKind(closedHouse(), 'gable');
    return {
      house: choose(b, g, id),
      cam: fixed(choose(b, g, 'dik'), m => {
        const h = m.bounds.house;
        return boxFrame({ min: [h.min[0], h.max[1] - 4.2, h.min[2]], max: h.max }, -90, 4, 1.04);
      }),
    };
  },
  eave: (id, g) => {
    const b = withRoofKind(closedHouse(), 'hip');
    return {
      house: choose(b, g, id),
      cam: fixed(choose(b, g, 'genis'), m => {
        const h = m.bounds.house;
        return at([h.min[0] + 1.6, h.max[1] - 2.4, h.max[2] - 1], 2, -68, 16);
      }),
    };
  },
  chimney: (id, g) => {
    const b = closedHouse(),
      h =
        Number(id) > 6
          ? edit(b, c => {
              c.roof.chimneys = Number(id);
            })
          : choose(b, g, id);
    return {
      house: h,
      cam: fixed(choose(b, g, '6'), m => {
        const o = m.bounds.house;
        return boxFrame(
          { min: [o.min[0] + 1.4, o.max[1] - 1.7, o.min[2] + 1.4], max: [o.max[0] - 1.4, o.max[1], o.max[2] - 1.4] },
          -20,
          20,
          1,
        );
      }),
    };
  },
  yardWall: (id, g) => {
    const b = edit(base('ege'), c => {
      c.props = [];
      c.yard.gate.kind = 'none';
    });
    const h = choose(b, g, id);
    return {
      house: h,
      cam: fixed(choose(b, g, 'tas'), m => {
        const p = m.bounds.plot,
          y = h.yard;
        return at([y.x / 2 + 2.3, 1, Math.min(p.max[2], (y.z + y.d) / 2) - 0.6], 2.2, -36, 20);
      }),
      lift: 1.2,
    };
  },
  gate: (id, g) => {
    const b = edit(base('ege'), c => {
      c.props = [];
      c.yard.wall = 'tas';
      c.yard.gate.kind = 'cift';
    });
    return {
      house: choose(b, g, id),
      cam: fixed(b, m => {
        const gate = picks(m, 'gate')[0],
          [x, , z] = centre(gate.box);
        return at([x, 1.45, z], 1.95, [180, 90, 0, -90][gate.side!] - 16, 9);
      }),
    };
  },
  ground: (id, g) => {
    const b = edit(bare(base('ege')), c => {
      c.yard.wall = 'none';
    });
    return {
      house: choose(b, g, id),
      cam: fixed(b, () => {
        const y = b.yard;
        return at([(y.x + 4) / 2, 0, (y.z + y.d - 5) / 2], 1.3, -20, 58);
      }),
    };
  },
  yardSize: (id, g) => {
    const b = edit(base('ege'), c => {
      c.yard.wall = 'tas';
    });
    return {
      house: choose(b, g, id),
      cam: fixed(choose(b, g, 'l'), m => boxFrame(m.bounds.plot, -8, 62, 0.94)),
      lift: 1.22,
    };
  },
  lane: (id, g) => {
    const b = edit(base('ege'), c => {
      c.yard.wall = 'tas';
    });
    return {
      house: choose(b, g, id),
      cam: fixed(choose(b, g, 'sol'), m => boxFrame(m.bounds.plot, id === 'sag' ? 32 : -32, 48, 1.12)),
      lift: 1.22,
    };
  },
  jetty: (id, g) => {
    const b = bare(base('closed'));
    return {
      house: choose(b, g, id),
      cam: fixed(b, m => boxFrame(m.bounds.house, 52, 4, 0.74)),
      lift: 1.25,
    };
  },
  time: (id, g) => ({
    house: choose(bare(base('ege')), g, id),
    backdrop: sky(id as TimeId),
    lift: id === 'night' ? 1.25 : id === 'day' ? 1.5 : 1.2,
    cam: m => boxFrame(m.bounds.house, -30, 9, 0.9),
  }),
  season: (id, g) => {
    const b = edit(base('ege'), c => {
      c.yard.wall = 'none';
      c.yard.gate.kind = 'none';
    });
    const y = b.yard,
      south = (y.z + y.d) * 2 - 8,
      mid = y.x * 2 + y.w;
    b.props = [
      { k: 'crt_tree_fruit', x: mid - 12, z: south, r: 0 },
      { k: 'crt_tree_pomegranate', x: mid + 2, z: south + 2, r: 0 },
      { k: 'crt_tree_fruit', x: mid + 14, z: south - 2, r: 0 },
    ];
    return {
      house: choose(b, g, id),
      lift: 1.2,
      cam: fixed(b, m => boxFrame(union(picks(m, 'prop').map(p => p.box)), -6, 12, 1.02)),
    };
  },
};

// ------------------------------------------------------------------ one thing alone, on a round piece of ground
/** how each is turned so that it shows its side */
const TURN: Record<string, number> = {
  anm_hen: 62,
  anm_rooster: 62,
  anm_cat: 62,
  anm_dog: 62,
  anm_sheep: 62,
  anm_goat_kid: 62,
  anm_cow: 62,
  anm_donkey: 62,
  crt_cart_oxen: 55,
  crt_tractor: 40,
};
function alone(part: string): BuiltModel {
  const p = PARTS[part],
    [w, h, d] = p.size,
    turn = ((TURN[part] ?? 0) * Math.PI) / 180;
  const r = Math.max(w, d) * 0.56 + 0.12;
  const s = new SurfaceWriter();
  const rim = (i: number): [number, number, number] => [
    Math.cos((i / 48) * Math.PI * 2) * r,
    0,
    -Math.sin((i / 48) * Math.PI * 2) * r,
  ];
  s.paint({ layer: LAYER.soil, tint: '#77695a' });
  for (let i = 0; i < 48; i += 2) s.quad([0, 0, 0], rim(i), rim(i + 1), rim(i + 2), 0, 0);
  if (p.pivot === 'wall')
    s.paint({ layer: LAYER.lime, tint: '#cdbfa6' }).quad(
      [-r, 0, 0],
      [r, 0, 0],
      [r, h + 0.3, 0],
      [-r, h + 0.3, 0],
      0,
      0,
    );
  const surface = s.finish(),
    empty = new SurfaceWriter().finish();
  const box: Box3 = { min: [-r, 0, -r], max: [r, h, r] };
  return {
    sections: { shell: surface, roof: empty, site: empty, inside: empty },
    kit: [{ part, x: 0, y: 0, z: 0, rotY: turn, sx: 1, sy: 1, sz: 1, tint: p.tint ?? '#ffffff', stage: 0 }],
    picks: [],
    layout: { openings: [], stairs: [], inner: [], screens: [], problems: [] },
    spec: null as never,
    bounds: { house: box, plot: box },
    stats: { triangles: 0, kit: 1, ms: 0 },
  };
}
async function thing(part: string): Promise<HTMLCanvasElement> {
  const p = PARTS[part],
    [w, h, d] = p.size,
    side = Math.max(w, d) / 2;
  const house = { env: { time: 'golden' as TimeId, season: 'summer' as SeasonId } } as House;
  const box: Box3 = { min: [-side * 0.95, -0.05, -side * 0.7], max: [side * 0.95, h, side * 0.7] };
  return photo({ house, cam: () => boxFrame(box, p.pivot === 'wall' ? -18 : -30, 17, 1.02), lift: 1.2 }, alone(part));
}

// ------------------------------------------------------------------ the list
const planStyle = (plan: (typeof PLAN_IDS)[number]) =>
  (
    ({
      tek_oda: 'marmara',
      ashaneli: 'karadeniz',
      avlulu: 'kapadokya',
      revak: 'mardin',
      mabeyn: 'konya',
      ic_sofa: 'safranbolu',
      orta_sofa: 'safranbolu',
    }) as Record<string, (typeof STYLE_IDS)[number]>
  )[plan] ??
  STYLE_IDS.find(s => plansFor(s).includes(plan)) ??
  'ege';
/** choices a card can have that none of the base houses offers */
const EXTRA: Record<string, string[]> = {
  storeys: ['4'],
  chimney: ['7', '8'],
  roofKind: ['cadir'],
  roofCover: ['keci_kili'],
  rail: ['usul'],
  hayatType: ['yok'],
};
const isThing = (g: string) => g === 'trees' || g === 'animals' || g === 'items' || g === 'plants' || g === 'inside';

export function cardIds(): string[] {
  const all = Object.keys(BASES).map(b => base(b as Base));
  const out = new Set([
    ...PLAN_IDS.map(p => `plan/${p}`),
    ...FURNITURE.map(p => `inside/${p}`),
    'items/crt_newyear_tree',
    'items/crt_snowman',
    'items/crt_snow_pile',
    'items/crt_leaf_pile',
  ]);
  for (const g of OPTIONS) {
    if (g.id === 'plan' || g.id === 'planMore') continue;
    for (const h of all) for (const i of g.items(h)) if (i.thumb) out.add(i.thumb);
    for (const id of EXTRA[g.id] ?? []) out.add(`${g.id}/${id}`);
  }
  return [...out];
}
export async function makeCard(card: string): Promise<Out[]> {
  const [g, id] = card.split('/');
  let c: HTMLCanvasElement;
  if (g === 'plan') {
    const plan = id as (typeof PLAN_IDS)[number];
    c = scaled(
      drawPlan(generateHouse({ seed: 2, style: planStyle(plan), plan, size: 'm', floors: plan === 'tek_oda' ? 1 : 2 })),
      288,
      216,
    );
  } else if (isThing(g)) c = await thing(id);
  else {
    const shot = SHOTS[g];
    if (!shot) throw new Error(`no picture defined for the group ${g}`);
    const made = shot(id, group(g));
    c = made instanceof HTMLCanvasElement ? scaled(made, 288, 216) : await photo(made);
  }
  return [await file(`img/opt/${card}.webp`, c, 0.68, 11)];
}
