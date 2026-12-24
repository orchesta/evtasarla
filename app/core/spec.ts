// House -> HouseSpec: everything the geometry and the renderer need, in metres and hex colours.
// Pure, derived from the house alone (variation comes from house.seed), and tolerant of any odd but valid house.

import layersFile from '../data/layers.json' with { type: 'json' };
import provinces from '../data/provinces.json' with { type: 'json' };
import stylesFile from '../data/styles.json' with { type: 'json' };
import { COLOURS, isHex, mix, shade, WOODS } from './colours.ts';
import type { DoorClass, HouseSpec, Mat, ResolveSpec, StoreySpec, WindowClass, WindowClassId } from './contracts.ts';
import type {
  Arch,
  FinishId,
  Floor,
  House,
  JettyId,
  LayerName,
  RoofCover,
  RoofKind,
  RoomKind,
  StyleId,
} from './model.ts';
import {
  ARCH_IDS,
  clamp,
  EXT_THICKNESS,
  FINISH_IDS,
  FLAG,
  isOpen,
  LAYER,
  ROOF_COVERS,
  ROOF_KINDS,
  ROOM_KINDS,
  STYLE_IDS,
  WOBBLE_AMP,
} from './model.ts';

// ------------------------------------------------------------------ data
export interface Palette {
  id: string;
  tr: string;
  en: string;
  /** paint of plastered walls; in all-stone styles also the stone of the upper storeys */
  wall: string;
  /** natural stone of the lower storey */
  stone: string;
  timber: string;
  joinery: string;
  shutter: string;
  accent: string;
  roof: string;
  paint?: string;
  earth?: string;
  boards?: string;
  infill?: 'lime' | 'brick' | 'rubble';
  brick?: string;
}
type Sized = [part: string, w: number, h: number];
type Win = [part: string, w: number, h: number, sill: number, pier: number, margin: number];
export interface StyleData {
  name: { tr: string; en: string };
  desc: { tr: string; en: string };
  signals: { tr: string; en: string }[];
  evidence: string;
  finish: FinishId[];
  alt: FinishId[][];
  heights: { plinth: number; ground: number; upper: number; floors: number };
  windows: Record<WindowClassId, Win>;
  rooms: Partial<Record<RoomKind, [WindowClassId | 'none', number]>>;
  fam: string;
  kanatli: string;
  kemerli: string;
  street: [string, number];
  shutter: [string, string, number];
  grille: [string, string, number];
  topLight: [part: string, w: number, h: number, gap: number, chance: number] | null;
  surround: [layer: LayerName, w: number, out: number, on: string] | null;
  doors: { main: Sized; room: Sized; service: Sized };
  jetty: number;
  bays: [kind: string, depth: number, width: number][];
  open: { post: string; round: string; spacing: number; rail: string; railH: number; arch: Arch | 'none' };
  bracket: string;
  roof: { kind: RoofKind; cover: RoofCover; pitch: number; eave: number; soffit: 'boxed' | 'rafters' };
  chimney: [part: string, perRooms: number, above: number];
  stair: [mat: 'wood' | 'stone', width: number];
  wallLook: {
    rubble: 'rubble' | 'rubble_lime' | 'rubble_dark';
    corner: number;
    quoin: boolean;
    band: 'timber' | 'stone' | 'none';
    plinth: [string, number];
  };
  yard: {
    wall: House['yard']['wall'];
    h: number;
    thick: number;
    coping: 'tile' | 'stone' | 'mud' | 'none';
    gate: House['yard']['gate']['kind'];
    ground: string;
    path: string;
    street: string;
  };
  /** ground outside the plot, slope 0..1, rock 0..1 */
  site: [ground: 'grass' | 'soil' | 'rock', slope: number, rock: number];
  plans: Record<string, number>;
  size: Record<string, number>;
  props: Record<string, number>;
  trees: Record<string, number>;
  plants: Record<string, number>;
  animals: Record<string, number>;
  palettes: Palette[];
}
export const STYLES = stylesFile.styles as unknown as Record<StyleId, StyleData>;
type PartSize = [w: number, h: number, axes: string, min: number, max: number, tint: string];
const PART = stylesFile.parts as unknown as Record<string, PartSize>;
const TWEAK = new Map(
  (provinces as { plate: number; style: string; tweak?: { palette?: string; chimney?: string } }[])
    .filter(p => p.tweak)
    .map(p => [p.plate, p]),
);

// ------------------------------------------------------------------ colour of each scan, when nothing else is said
const NATURAL: Record<LayerName, string> = {
  flat: '#ffffff',
  rubble: '#a0917a',
  rubble_lime: '#b4a68d',
  rubble_dark: '#7d766d',
  ashlar: '#c6ad84',
  basalt: '#4c4d4f',
  mud: '#a98c66',
  adobe: '#a3855d',
  lime: '#e4dfd3',
  boards: '#7d5d42',
  wood: '#6e4f37',
  log: '#70533a',
  brick: '#a4644a',
  tile: '#a95c41',
  shingle: '#7d7063',
  cobble: '#8d867b',
  flagstone: '#a59c8d',
  basalt_paving: '#57585b',
  grass: '#72803f',
  soil: '#806649',
  straw: '#b0975c',
  bark: '#5d4a38',
  leaf: '#ffffff',
  cloth: '#d4ccbc',
  rock: '#8c8173',
  metal: '#8d9195',
  kilim: '#ffffff',
};
// app/data/layers.json ({id | name, tint} per layer) wins over the built-in colours
for (const r of ((layersFile as { layers?: unknown }).layers ?? []) as {
  id?: unknown;
  name?: unknown;
  tint?: unknown;
}[]) {
  const name =
    [r.name, r.id].find((n): n is LayerName => typeof n === 'string' && Object.hasOwn(LAYER, n)) ??
    (Object.keys(LAYER) as LayerName[]).find(k => LAYER[k] === r.id);
  // leaf and kilim tints are multipliers, not colours
  if (name && name !== 'leaf' && name !== 'kilim' && isHex(r.tint)) NATURAL[name] = r.tint;
}

const mat = (layer: LayerName, tint?: string, flags?: number): Mat =>
  flags
    ? { layer: LAYER[layer], tint: tint ?? NATURAL[layer], flags }
    : { layer: LAYER[layer], tint: tint ?? NATURAL[layer] };

// ------------------------------------------------------------------ fixed tables
const PART_ARCH: Record<string, Arch> = {
  opn_window_stone_arch: 'round',
  opn_window_round_head: 'round',
  opn_window_lobed: 'lobed',
  opn_window_top_arched: 'round',
  opn_window_vent_round: 'round',
  opn_door_stone_arch: 'segment',
  opn_door_glazed_arch: 'round',
};
/** parts that come with their own stone frame */
const FRAMED = new Set(['opn_window_stone_arch', 'opn_window_stone_lintel', 'opn_window_lobed']);
const BY_ROOM: Record<RoomKind, [WindowClassId | 'none', number]> = {
  oda: ['main', 2],
  basoda: ['main', 3],
  sofa: ['main', 4],
  hayat: ['main', 4],
  eyvan: ['none', 0],
  mutfak: ['small', 2],
  kiler: ['slit', 1],
  ahir: ['slit', 2],
  samanlik: ['vent', 2],
  tandir: ['none', 0],
  hela: ['small', 1],
  merdiven: ['small', 1],
  taslik: ['small', 1],
  teras: ['none', 0],
};
const DOOR_PART = {
  tek: 'opn_door_plank_single',
  cift: 'opn_door_double_panel',
  kemerli: 'opn_door_stone_arch',
  tahta: 'opn_door_plank_double',
} as const;
const POST_STONE = 'str_column_stone';
const RAIL_PART = {
  cita: 'str_rail_cross_1m',
  daraba: 'str_rail_plank_1m',
  torna: 'str_rail_turned_1m',
  demir: 'str_rail_iron_1m',
  yok: null,
} as const;
const BRACKET_PART = {
  elibogrunde: 'prj_bracket_eliboh',
  payanda: 'prj_bracket_strut',
  bagdadi: 'prj_bracket_curved_plank',
  konsol: 'prj_bracket_stone_corbel',
} as const;
export const GATE_PART = {
  cift: 'crt_gate_cart',
  sacakli: 'crt_gate_tiled',
  kemerli: 'crt_gate_arch_stone',
  cit: 'crt_gate_wood_simple',
} as const;
const GROUND_LAYER: Record<string, LayerName> = {
  cim: 'grass',
  toprak: 'soil',
  kaldirim: 'cobble',
  sal_tasi: 'flagstone',
  bazalt: 'basalt_paving',
  soil: 'soil',
  grass: 'grass',
  rock: 'rock',
};
const TIMBERED: ReadonlySet<FinishId> = new Set<FinishId>(['plaster', 'himis', 'goz_dolma', 'muska_dolma', 'boards']);
const MASONRY: ReadonlySet<FinishId> = new Set<FinishId>(['rubble', 'rubble_hatil', 'dugmeli', 'ashlar', 'basalt']);
const FRAME: Partial<Record<FinishId, StoreySpec['frame']>> = {
  himis: 'himis',
  goz_dolma: 'goz',
  muska_dolma: 'muska',
  rubble_hatil: 'hatil',
  dugmeli: 'dugmeli',
};

const m = (cm: number) => Math.round(cm) / 100;
const own = <T>(table: Record<string, T>, key: unknown): T | undefined =>
  typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** nearest size (m) the part can be stretched to */
function fit(part: string, w: number, h: number): { w: number; h: number } {
  const p = PART[part];
  if (!p) return { w, h };
  const [nw, nh, axes, min, max] = p;
  return {
    w: m(axes.includes('x') ? clamp(w * 100, Math.ceil(nw * min), Math.floor(nw * max)) : nw),
    h: m(axes.includes('y') ? clamp(h * 100, Math.ceil(nh * min), Math.floor(nh * max)) : nh),
  };
}

// ------------------------------------------------------------------ palette
/** centimetres */
export const JETTY: Record<JettyId, number> = { yok: 0, az: 20, cok: 50 };
/** only a light wall can stand on the ends of the joists */
export const canJut = (finish: FinishId | undefined) =>
  !!finish && !MASONRY.has(finish) && finish !== 'adobe' && finish !== 'mud' && finish !== 'log';
export const styleOf = (house: House): StyleId => (STYLE_IDS.includes(house?.style) ? house.style : 'ege');

/** The colour set of this house: by seed, so two houses of one style differ. A province may lean to one set. */
export function paletteOf(house: House): Palette {
  const style = styleOf(house),
    list = STYLES[style].palettes;
  let h = Math.imul((num(house?.seed, 0) | 0) ^ 0x5bd1e995, 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  const lean = TWEAK.get(house?.province as number);
  if (lean?.style === style && lean.tweak?.palette && h % 3 !== 0) {
    const found = list.find(p => p.id === lean.tweak!.palette);
    if (found) return found;
  }
  return list[(h >>> 8) % list.length];
}

// ------------------------------------------------------------------ walls
interface Ctx {
  style: StyleId;
  s: StyleData;
  p: Palette;
  wood: HouseSpec['wood'];
  allStone: boolean;
}

/** colour of the wall surface of one storey */
function wallMat(c: Ctx, finish: FinishId, tint: string | null, storey: number): Mat {
  const { s, p, style } = c,
    rubble = s.wallLook.rubble;
  const paint = tint ?? p.paint ?? p.wall;
  const stoneTint = c.allStone && storey > 0 ? p.wall : p.stone;
  // the basalt style's stone colours are dark: they must not paint its limestone, and the other way round
  const pale = style === 'diyarbakir' ? undefined : stoneTint;
  switch (finish) {
    case 'rubble':
    case 'rubble_hatil':
    case 'dugmeli':
      return mat(rubble, tint ?? pale);
    case 'ashlar':
      return mat('ashlar', tint ?? pale);
    case 'basalt':
      return mat('basalt', tint ?? (style === 'diyarbakir' ? stoneTint : undefined));
    case 'mud':
    case 'adobe':
      return mat(finish, tint ?? p.earth ?? (style === 'konya' ? p.wall : undefined));
    case 'himis':
      if (!tint && p.infill === 'brick') return mat('brick', p.brick);
      if (style === 'dogu') return mat('adobe', tint ?? p.earth);
      return mat('lime', paint);
    case 'goz_dolma':
    case 'muska_dolma':
      if (p.infill === 'lime') return mat('lime', paint);
      if (finish === 'muska_dolma' && style !== 'karadeniz') return mat('brick', tint ?? p.brick);
      return mat('rubble_lime', tint ?? (style === 'karadeniz' ? p.stone : undefined));
    case 'boards':
      return mat('boards', tint ?? p.boards);
    case 'log':
      return mat('log', tint ?? p.boards);
    case 'goat_hair':
      return mat('cloth', tint ?? '#35302a');
    default:
      return mat('lime', paint);
  }
}

function storeySpec(c: Ctx, floor: Floor | undefined, i: number, above: FinishId | null): StoreySpec {
  const finish: FinishId = FINISH_IDS.includes(floor?.finish as FinishId) ? floor!.finish : 'plaster';
  const tint = own(COLOURS, floor?.tint) ?? null;
  const { s, p, wood } = c,
    look = s.wallLook;
  const wall = wallMat(c, finish, tint, i);

  let inner: Mat;
  if (MASONRY.has(finish) && finish !== 'rubble_hatil' && finish !== 'dugmeli')
    inner = mat(
      finish === 'basalt' ? 'basalt' : finish === 'ashlar' ? 'ashlar' : look.rubble,
      wall.tint,
      FLAG.sheltered,
    );
  else if (finish === 'mud' || finish === 'adobe') inner = mat('mud', wall.tint, FLAG.sheltered);
  else if (finish === 'boards' || finish === 'log') inner = mat('boards', wall.tint, FLAG.sheltered);
  else if (finish === 'goat_hair') inner = mat('cloth', wall.tint, FLAG.sheltered);
  else
    inner = mat(
      'lime',
      tint ?? p.paint ?? (c.allStone || MASONRY.has(finish) ? COLOURS.beyaz : p.wall),
      FLAG.sheltered,
    );

  let plinth: StoreySpec['plinth'] = null;
  if (i === 0 && finish !== 'goat_hair') {
    const stone =
      finish === 'ashlar' || finish === 'basalt'
        ? mat(finish, shade(wall.tint, 0.82))
        : mat(
            look.rubble,
            shade(MASONRY.has(finish) ? wall.tint : c.style === 'diyarbakir' ? NATURAL.rubble_dark : p.stone, 0.84),
          );
    const low = finish === 'mud' || finish === 'adobe' ? 45 : 15;
    plinth = { ...stone, h: m(Math.max(look.plinth[1] || s.heights.plinth, low)), out: 0.05 };
  }

  const timbered = TIMBERED.has(finish);
  let corner: StoreySpec['corner'] = null;
  if (timbered && look.corner > 0)
    corner = { ...mat('wood', wood.frame), kind: 'timber', w: m(look.corner), out: 0.025 };
  else if (look.quoin && (finish === 'rubble' || finish === 'rubble_hatil'))
    corner = { ...mat('ashlar', mix(wall.tint, '#cabfa8', 0.35)), kind: 'quoin', w: 0.36, out: 0.02 };

  let band: StoreySpec['band'] = null;
  if (look.band === 'timber' && (timbered || (above !== null && TIMBERED.has(above))))
    band = { ...mat('wood', wood.frame), kind: 'timber', h: 0.16, out: 0.04 };
  else if (look.band === 'stone' && (MASONRY.has(finish) || finish === 'plaster')) {
    const pale = c.style === 'diyarbakir' ? '#c9c3b4' : mix(wall.tint, '#eee3cc', 0.3);
    band = { ...mat('ashlar', pale), kind: 'stone', h: 0.14, out: 0.07 };
  }

  const frame = FRAME[finish] ?? 'none';
  const frameTint = frame === 'hatil' || frame === 'dugmeli' ? mix(wood.frame, '#8f7a5e', 0.3) : wood.frame;
  return {
    finish,
    thickness: EXT_THICKNESS[finish],
    wobble: WOBBLE_AMP[finish],
    wall,
    inner,
    plinth,
    corner,
    band,
    frame,
    frameMat: mat('wood', frameTint),
  };
}

// ------------------------------------------------------------------ openings
function windowClass(
  part: string,
  w: number,
  h: number,
  sill: number,
  pier: number,
  margin: number,
  room: number,
): WindowClass {
  const top = room - 0.22; // lintel and floor above need this much
  let size = fit(part, w, h);
  if (sill + size.h > top) sill = Math.max(0.3, top - size.h);
  if (sill + size.h > top) size = fit(part, w, top - sill);
  if (sill + size.h > top && part !== 'opn_window_slit' && part !== 'opn_window_vent_round') {
    part = size.h > 1 ? 'opn_window_casement' : 'opn_window_village_small';
    size = fit(part, w, top - sill);
  }
  return {
    part,
    w: size.w,
    h: size.h,
    sill: Math.round(sill * 100) / 100,
    arch: PART_ARCH[part] ?? 'flat',
    pier: m(pier),
    margin: m(margin),
  };
}

const styleWindow = (w: Win, room: number) => windowClass(w[0], m(w[1]), m(w[2]), m(w[3]), w[4], w[5], room);

/** the window the user picked, in the proportions of the style */
function mainWindow(s: StyleData, choice: string, room: number): WindowClass {
  const [, w0, h0, sill0, pier, margin] = s.windows.main;
  if (choice === s.fam || !['giyotin', 'kanatli', 'kemerli', 'kucuk'].includes(choice))
    return styleWindow(s.windows.main, room);
  const part =
    choice === 'giyotin'
      ? 'opn_window_sash_2x4'
      : choice === 'kemerli'
        ? s.kemerli
        : choice === 'kucuk'
          ? 'opn_window_village_small'
          : s.kanatli;
  const small = choice === 'kucuk';
  const want = fit(part, small ? Math.min(m(w0) * 0.8, 0.68) : m(w0), small ? Math.min(m(h0) * 0.65, 0.85) : m(h0));
  const sill = small
    ? m(sill0) + Math.max(0, m(h0) - want.h) * 0.6
    : Math.max(0.35, m(sill0) - Math.max(0, want.h - m(h0)));
  return windowClass(part, want.w, want.h, sill, small ? pier * 1.3 : pier, margin, room);
}

function door(part: string, w: number, h: number, room: number): DoorClass {
  let size = fit(part, w, h);
  if (size.h > room - 0.12) size = fit(part, w, room - 0.12);
  if (size.h > room - 0.12) {
    part = 'opn_door_plank_single';
    size = fit(part, w, room - 0.12);
  }
  return { part, w: size.w, h: size.h, arch: PART_ARCH[part] ?? 'flat' };
}

// ------------------------------------------------------------------ the resolver
export const resolveSpec: ResolveSpec = (house: House): HouseSpec => {
  const style = styleOf(house),
    s = STYLES[style],
    p = paletteOf(house);
  const look = (house?.look ?? {}) as Partial<House['look']>;
  const floors: (Floor | undefined)[] =
    Array.isArray(house?.floors) && house.floors.length ? house.floors.map(f => f ?? undefined) : [undefined];
  const heightOf = (f: Floor | undefined, i: number) =>
    m(clamp(num(f?.h, i ? s.heights.upper : s.heights.ground), 180, 500));
  const groundH = heightOf(floors[0], 0);
  let upperH = floors.length > 1 ? 5 : groundH;
  for (let i = 1; i < floors.length; i++) upperH = Math.min(upperH, heightOf(floors[i], i));
  const lowestH = Math.min(groundH, upperH);

  const wd = own(WOODS, look.wood);
  const timber = wd?.frame ?? p.timber;
  const wood: HouseSpec['wood'] = {
    frame: timber,
    joinery: wd?.joinery ?? p.joinery,
    shutter: wd?.shutter ?? p.shutter,
    rail: wd?.rail ?? p.timber,
    deck: mix(timber, '#9c8666', 0.45),
    soffit: mix(timber, '#b5976e', 0.35),
    accent: p.accent,
  };
  const c: Ctx = { style, s, p, wood, allStone: MASONRY.has(s.finish[1]) };

  const storeys = floors.map((f, i) =>
    storeySpec(c, f, i, i + 1 < floors.length ? (floors[i + 1]?.finish ?? null) : null),
  );
  const top = storeys[storeys.length - 1];
  // stone of this house, for things that are not walls (arches, cornices, columns)
  const stoneTint = style === 'diyarbakir' ? p.stone : c.allStone ? p.wall : p.stone;
  const stoneLayer: LayerName =
    style === 'diyarbakir' ? 'basalt' : s.finish[1] === 'ashlar' ? 'ashlar' : s.wallLook.rubble;
  const stony = s.open.post === POST_STONE;

  // ---------------- windows
  const choice = look.window ?? s.fam;
  const main = mainWindow(s, choice, upperH);
  const lower = styleWindow(s.windows.lower, groundH);
  const streetGround = look.streetGround === 'blind' || look.streetGround === 'windows' ? look.streetGround : 'small';
  const byRoom = {} as HouseSpec['windows']['byRoom'];
  for (const k of ROOM_KINDS) {
    const [cls, max] = s.rooms[k] ?? BY_ROOM[k];
    byRoom[k] = { cls, max };
  }
  const windows: HouseSpec['windows'] = {
    classes: {
      main,
      lower,
      small: styleWindow(s.windows.small, lowestH),
      slit: styleWindow(s.windows.slit, lowestH),
      vent: styleWindow(s.windows.vent, lowestH),
    },
    byRoom,
    lower: streetGround === 'windows' ? 'main' : 'lower',
    streetGround,
  };

  const [shPart, shOn, shChance] = s.shutter;
  const shutterPart =
    look.shutter === 'yok'
      ? null
      : look.shutter === 'panjur'
        ? 'opn_shutter_louvre_pair'
        : look.shutter === 'kafes'
          ? 'opn_lattice_kafes'
          : look.shutter === 'tahta'
            ? shPart
            : shOn === 'none'
              ? null
              : shPart;
  const shutter: HouseSpec['shutter'] =
    shutterPart === null
      ? { part: null, on: 'none', chance: 0 }
      : // the user picked it, so most windows get it even where the region rarely does
        { part: shutterPart, on: shOn === 'all' ? 'all' : 'street', chance: Math.max(shChance, 0.8) };

  const [grPart, grOn, grChance] = s.grille;
  const grille: HouseSpec['grille'] =
    grOn === 'none' || !grChance
      ? { part: null, on: 'none', chance: 0 }
      : { part: grPart, on: grOn === 'all' ? 'all' : 'lower', chance: grChance };

  let topLight: HouseSpec['topLight'] = null;
  if (s.topLight && choice !== 'kucuk') {
    const [part, w, h, gap0, chance] = s.topLight;
    const size = fit(part, m(w), m(h));
    const gap = Math.min(m(gap0), upperH - 0.1 - main.sill - main.h - size.h);
    if (gap >= 0.08)
      topLight = { part, w: size.w, h: size.h, gap: Math.round(gap * 100) / 100, chance, rooms: ['basoda', 'oda'] };
  }

  const surround: HouseSpec['surround'] =
    s.surround && !FRAMED.has(main.part)
      ? { ...mat(s.surround[0], '#e8e3d6'), w: m(s.surround[1]), out: m(s.surround[2]) }
      : null;

  // ---------------- doors
  const picked = own(DOOR_PART as Record<string, string>, look.door);
  const [mainPart, mainW, mainH] = s.doors.main;
  const doors: HouseSpec['doors'] = {
    main: door(picked ?? mainPart, m(mainW), m(mainH), groundH),
    room: door(s.doors.room[0], m(s.doors.room[1]), m(s.doors.room[2]), lowestH),
    service: door(s.doors.service[0], m(s.doors.service[1]), m(s.doors.service[2]), groundH),
  };

  // ---------------- open sides
  const post =
    look.post === 'kare'
      ? 'str_post_square'
      : look.post === 'yuvarlak'
        ? s.open.round === POST_STONE
          ? 'str_post_turned'
          : s.open.round
        : look.post === 'tas'
          ? POST_STONE
          : s.open.post;
  const rail = own(RAIL_PART as Record<string, string | null>, look.rail);
  const railPart = rail === undefined ? s.open.rail : rail;
  const open: HouseSpec['open'] = {
    post,
    postTint: post === POST_STONE ? '#ffffff' : wood.frame,
    spacing: m(s.open.spacing),
    rail: railPart,
    railH: m(s.open.railH || 85),
    arch: ARCH_IDS.includes(look.arch as Arch) ? look.arch! : s.open.arch,
    archMat: post === POST_STONE || stony ? mat(stoneLayer, stoneTint) : mat('wood', wood.frame),
    floor: stony
      ? mat('flagstone', mix(NATURAL.flagstone, stoneTint, style === 'diyarbakir' ? 0.3 : 0.6), FLAG.sheltered)
      : style === 'konya'
        ? mat('soil', p.earth ?? p.wall, FLAG.sheltered)
        : mat('boards', wood.deck, FLAG.sheltered),
  };

  // ---------------- roof
  const r = (house?.roof ?? {}) as Partial<House['roof']>;
  const kind: RoofKind = ROOF_KINDS.includes(r.kind as RoofKind) ? r.kind! : s.roof.kind;
  const cover: RoofCover = ROOF_COVERS.includes(r.cover as RoofCover) ? r.cover! : s.roof.cover;
  const flat = kind === 'flat';
  // a pitched roof below about 8 degrees would read as broken
  const pitch = flat ? 0 : clamp(num(r.pitch, s.roof.pitch) || s.roof.pitch || 20, 8, 35);
  const jetty = floors.length > 1 && canJut(top.finish) ? m(JETTY[look.jetty as JettyId] ?? s.jetty) : 0;
  // the roof follows walls that were pushed out by choice; what a tradition does by itself has always stood under the ordinary eaves
  const eave = m(clamp(num(r.eave, s.roof.eave), 0, 150)) + (look.jetty ? Math.max(0, jetty - 0.2) : 0);
  // old hand-made tiles have browned: no brick red
  const clay = mix(p.roof, '#a07048', 0.5);
  const tiles: Record<RoofCover, [Mat, Mat]> = {
    alaturka: [mat('tile', clay), mat('tile', shade(clay, 0.82))],
    marsilya: [mat('tile', mix(clay, '#b5543a', 0.55)), mat('tile', shade(mix(clay, '#b5543a', 0.55), 0.8))],
    toprak: [mat('soil', p.earth ?? '#8e7658'), mat('soil', shade(p.earth ?? '#8e7658', 0.85))],
    hartama: [mat('shingle', '#7f7163'), mat('wood', '#5f4d3d')],
    sac:
      style === 'dogu'
        ? [mat('metal', '#8f7f74'), mat('metal', '#75665c')]
        : [mat('metal', '#8c9296'), mat('metal', '#6f767b')],
    tas: [mat('flagstone', mix(NATURAL.flagstone, stoneTint, 0.3)), mat('ashlar', shade(stoneTint, 0.85))],
    keci_kili: [mat('cloth', '#4a4039'), mat('cloth', '#2a2521')],
  };
  const parapetStyle = style === 'mardin' || style === 'kapadokya' || style === 'antep';
  const parapet: HouseSpec['roof']['parapet'] =
    flat && parapetStyle
      ? {
          h: style === 'kapadokya' ? 0.45 : 0.8,
          thick: 0.3,
          mat: mat(top.finish === 'basalt' ? 'basalt' : 'ashlar', stoneTint),
        }
      : null;
  const earthTint = p.earth ?? (style === 'konya' ? shade(p.wall, 0.86) : '#8a7356');
  const earth: HouseSpec['roof']['earth'] =
    flat && cover === 'toprak'
      ? {
          thickness: style === 'dogu' ? 0.38 : 0.3,
          mat: mat('soil', earthTint),
          edge: parapet ? 'none' : style === 'konya' ? 'brush' : c.allStone ? 'stone' : 'logs',
        }
      : null;
  const stoneEaves = flat && c.allStone;

  let chimneys = 0;
  const [chPart0, perRooms, above] = s.chimney;
  if (typeof r.chimneys === 'number') chimneys = clamp(Math.round(num(r.chimneys, 0)), 0, 8);
  else {
    const rooms = floors[floors.length - 1]?.rooms;
    let heated = 0;
    if (Array.isArray(rooms))
      for (const room of rooms)
        if (room && !isOpen(room) && room.k !== 'ahir' && room.k !== 'samanlik' && room.k !== 'merdiven') heated++;
    chimneys = heated ? clamp(Math.ceil(heated / perRooms), 1, 6) : 0;
  }
  const lean = TWEAK.get(house?.province as number);
  const chPart = (lean?.style === style && lean.tweak?.chimney) || chPart0;

  const roof: HouseSpec['roof'] = {
    kind,
    cover,
    slope: Math.tan((pitch * Math.PI) / 180),
    eave,
    gableOver: Math.round(eave * 60) / 100,
    tile: tiles[cover][0],
    ridge: tiles[cover][1],
    soffit: flat ? 'rafters' : s.roof.soffit,
    soffitMat: stoneEaves
      ? mat(stoneLayer, stoneTint, FLAG.sheltered)
      : mat(s.roof.soffit === 'boxed' && !flat ? 'boards' : 'wood', wood.soffit, FLAG.sheltered),
    fascia: stoneEaves
      ? mat(stoneLayer === 'basalt' ? 'basalt' : 'ashlar', shade(stoneTint, 1.08))
      : mat('wood', timber),
    pediment: !flat && r.pediment === true,
    parapet,
    earth,
    spouts: flat ? { part: 'roof_spout_timber', spacing: 3 } : null,
    chimney: { part: chPart, count: chimneys, above: m(above), tint: PART[chPart]?.[5] ?? '#ffffff' },
  };

  // ---------------- yard
  const y = (house?.yard ?? {}) as Partial<House['yard']>;
  const ys = s.yard;
  let wall: HouseSpec['yard']['wall'] = null;
  const styleWallH = m(ys.h) || 1.1;
  const rule = (wm: Mat, coping: 'tile' | 'stone' | 'mud' | 'none', h = styleWallH) => ({
    mat: wm,
    h,
    thick: m(ys.thick) || 0.5,
    coping: ys.wall === y.wall ? ys.coping : coping,
  });
  if (y.wall === 'tas')
    wall = rule(
      mat(s.finish[0] === 'ashlar' ? 'ashlar' : s.wallLook.rubble, style === 'diyarbakir' ? undefined : p.stone),
      'stone',
    );
  else if (y.wall === 'kerpic')
    wall = rule(mat('adobe', p.earth ?? (style === 'konya' ? p.wall : undefined)), 'mud', Math.min(styleWallH, 2.4));
  else if (y.wall === 'bazalt') wall = rule(mat('basalt', style === 'diyarbakir' ? p.stone : undefined), 'stone');
  else if (y.wall === 'kirec')
    wall = rule(mat('lime', mix(COLOURS.beyaz, p.paint ?? p.wall, 0.25)), 'tile', Math.min(styleWallH, 2.6));
  const fence =
    y.wall === 'cit'
      ? style === 'karadeniz' || style === 'akdeniz' || style === 'dogu'
        ? 'crt_fence_wattle_2m'
        : 'crt_fence_wood_2m'
      : null;
  const gates = [y.gate, ...(y.more ?? [])].flatMap((g, index): HouseSpec['yard']['gates'] => {
    const part = own(GATE_PART as Record<string, string>, g?.kind);
    return part && g
      ? [
          {
            part,
            w: m(PART[part]?.[0] ?? 250),
            h: m(PART[part]?.[1] ?? 250),
            tint: wood.joinery,
            side: g.side,
            pos: g.pos,
            index,
          },
        ]
      : [];
  });
  const first = gates.find(g => !g.index);
  const gate: HouseSpec['yard']['gate'] = first ? { part: first.part, w: first.w, h: first.h, tint: first.tint } : null;

  const groundLayer = own(GROUND_LAYER, y.ground) ?? GROUND_LAYER[ys.ground] ?? 'soil';
  let pathLayer = GROUND_LAYER[ys.path] ?? 'flagstone';
  if (pathLayer === groundLayer) pathLayer = groundLayer === 'flagstone' ? 'cobble' : 'flagstone';
  const groundMat = (l: LayerName) => mat(l, undefined, l === 'grass' ? FLAG.grass : undefined);
  const [siteGround, , rock] = s.site;
  const yard: HouseSpec['yard'] = {
    wall,
    fence,
    gate,
    gates,
    ground: groundMat(groundLayer),
    path: groundMat(pathLayer),
    street: groundMat(GROUND_LAYER[ys.street] ?? 'cobble'),
    outside: groundMat(GROUND_LAYER[siteGround] ?? 'grass'),
    earth: mat('soil', shade(siteGround === 'rock' ? mix(NATURAL.soil, NATURAL.rock, 0.5) : NATURAL.soil, 0.82)),
    rock,
    // null = like the yard around it
    ...(y.sets && {
      sets: y.sets.map(t => {
        const l = t.top && own(GROUND_LAYER, t.top);
        return l ? groundMat(l) : null;
      }),
    }),
  };

  const stairMat = house.floors[1]?.rooms.find(r => r.stair)?.stair?.mat ?? s.stair[0];
  return {
    style,
    storeys,
    wood,
    windows,
    shutter,
    grille,
    topLight,
    surround,
    doors,
    open,
    bracket: own(BRACKET_PART as Record<string, string>, look.bracket) ?? s.bracket,
    jetty,
    roof,
    stair: {
      mat:
        stairMat === 'stone'
          ? mat('flagstone', mix(NATURAL.flagstone, stoneTint, style === 'diyarbakir' ? 0.3 : 0.5))
          : mat('wood', wood.deck),
      rail: railPart === null ? null : stairMat === 'stone' && s.stair[0] === 'stone' ? 'str_rail_iron_1m' : railPart,
      width: m(s.stair[1]),
    },
    yard,
  };
};
