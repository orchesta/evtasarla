// evtasarla: the one data model. Everything else (geometry, renderer, editor, server) imports from here.
// Pure TypeScript with erasable syntax only: runs in the browser, in a Worker and under Node type stripping.
//
// UNITS inside a House (nothing else is allowed in saved data):
//   plan coordinates   integers, 1 = 0.5 m. x east, z south, y up. Sides 0 N, 1 E, 2 S, 3 W. The street is SOUTH.
//   opening position p integers, 1 = 0.25 m, from the W (N/S walls) or N (E/W walls) end of the room side
//   prop x, z          integers, 1 = 0.25 m, same origin as rooms. r = steps of 15 degrees, 0 faces south, 6 faces east
//   storey height h    centimetres      roof pitch  DEGREES      roof eave  CENTIMETRES
// Geometry works in metres and converts in core/context.ts. Nobody else converts.

export const MODEL_VERSION = 1;
/** Bump when a derivation rule changes the look of houses that are already published; keep the old branch. */
export const RULESET = 1;
export const UNIT = 0.5; // m per plan unit
export const PROP_UNIT = 0.25; // m per prop / opening step

// ------------------------------------------------------------------ ids (string keys: style.<id>, room.<id>, opt.<group>.<id>)
export const STYLE_IDS = [
  'ege',
  'safranbolu',
  'marmara',
  'karadeniz',
  'konya',
  'kapadokya',
  'dogu',
  'mardin',
  'diyarbakir',
  'akdeniz',
  'antep',
] as const;
export type StyleId = (typeof STYLE_IDS)[number];

export const ROOM_KINDS = [
  'oda',
  'basoda',
  'sofa',
  'hayat',
  'eyvan',
  'mutfak',
  'kiler',
  'ahir',
  'samanlik',
  'tandir',
  'hela',
  'merdiven',
  'taslik',
  'teras',
] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];
/** rooms without outer walls: posts, arches or nothing instead */
export const OPEN_KINDS: ReadonlySet<RoomKind> = new Set<RoomKind>(['hayat', 'eyvan', 'teras']);

/** Wall material only. Colour is separate (Floor.tint): 'honey ashlar' = ashlar + bal. */
export const FINISH_IDS = [
  'rubble',
  'rubble_hatil',
  'dugmeli',
  'ashlar',
  'basalt',
  'mud',
  'adobe',
  'plaster',
  'himis',
  'goz_dolma',
  'muska_dolma',
  'boards',
  'log',
  'goat_hair',
] as const;
export type FinishId = (typeof FINISH_IDS)[number];
export const COLOUR_IDS = ['beyaz', 'krem', 'asi', 'gul', 'civit', 'yesil', 'toprak', 'bal'] as const;
export type ColourId = (typeof COLOUR_IDS)[number];
export const WOOD_IDS = ['koyu', 'mese', 'asi', 'mavi', 'yesil'] as const;
export type WoodId = (typeof WOOD_IDS)[number];

export const WINDOW_IDS = ['giyotin', 'kanatli', 'kemerli', 'kucuk'] as const;
export type WindowId = (typeof WINDOW_IDS)[number];
export const SHUTTER_IDS = ['yok', 'tahta', 'panjur', 'kafes'] as const;
export type ShutterId = (typeof SHUTTER_IDS)[number];
export const DOOR_IDS = ['tek', 'cift', 'kemerli', 'tahta'] as const;
export type DoorId = (typeof DOOR_IDS)[number];
export const POST_IDS = ['kare', 'yuvarlak', 'tas'] as const;
export type PostId = (typeof POST_IDS)[number];
export const RAIL_IDS = ['cita', 'daraba', 'torna', 'demir', 'yok'] as const;
export type RailId = (typeof RAIL_IDS)[number];
export const BRACKET_IDS = ['elibogrunde', 'payanda', 'bagdadi', 'konsol'] as const;
export type BracketId = (typeof BRACKET_IDS)[number];
/** how far the walls of the upper storeys stand out over the ground storey */
export const JETTY_IDS = ['yok', 'az', 'cok'] as const;
export type JettyId = (typeof JETTY_IDS)[number];
export const ARCH_IDS = ['flat', 'segment', 'round', 'pointed', 'lobed'] as const;
export type Arch = (typeof ARCH_IDS)[number];
export const STREET_GROUND_IDS = ['blind', 'small', 'windows'] as const;
export type StreetGround = (typeof STREET_GROUND_IDS)[number];

export type Side = 0 | 1 | 2 | 3;
export const BAY_KINDS = ['kutu', 'cokgen', 'tas', 'kafes', 'balkon'] as const;
export type BayKind = (typeof BAY_KINDS)[number];
/** Cumba. pos, w, d in half metres; d 1..3. Upper storeys only. A bay that no longer fits is hidden, never deleted. */
export interface Bay {
  side: Side;
  pos: number;
  w: number;
  d: number;
  kind: BayKind;
  pediment?: boolean;
}
export interface FaceItem {
  k: 'w' | 'd';
  t: string /* WindowId or DoorId */;
  p: number;
}
/** auto = rules place the openings, blind = none, custom = exactly `items` */
export interface FaceSpec {
  mode: 'auto' | 'blind' | 'custom';
  finish?: FinishId;
  items?: FaceItem[];
}
export const STAIR_RUNS = ['auto', 'along', 'out', 'in'] as const;
/**
 * Stair stored on the room it ARRIVES in; it climbs from the storey below.
 * along = hugs the wall outside, out = runs away from it, in = inside this room, auto = geometry chooses.
 * pos: landing position along the side in half metres.
 */
export interface StairSpec {
  side: Side;
  run: (typeof STAIR_RUNS)[number];
  pos?: number;
  dir?: 1 | -1;
  mat: 'wood' | 'stone';
}

export interface Rect {
  x: number;
  z: number;
  w: number;
  d: number;
}
export interface Room extends Rect {
  id: number;
  k: RoomKind;
  /** rooms with the same g on one storey have no wall between them */
  g?: number;
  /** sides built as posts / arches instead of wall */
  open?: Side[];
  /** entered from this room id */
  to?: number;
  /** cut corners, bits: 1 NW, 2 NE, 4 SE, 8 SW */
  chamfer?: number;
  top?: 'kirlangic' | 'kubbe' | 'isiklik';
  finish?: FinishId;
  bays?: Bay[];
  /** index = Side */
  faces?: (FaceSpec | null)[];
  stair?: StairSpec;
}
export interface Floor {
  h: number;
  finish: FinishId;
  tint?: ColourId;
  rooms: Room[];
}

export const ROOF_KINDS = ['hip', 'gable', 'uc_omuz', 'flat', 'cadir'] as const;
export type RoofKind = (typeof ROOF_KINDS)[number];
export const ROOF_COVERS = ['alaturka', 'marsilya', 'toprak', 'hartama', 'sac', 'tas', 'keci_kili'] as const;
export type RoofCover = (typeof ROOF_COVERS)[number];
export interface Roof {
  kind: RoofKind;
  cover: RoofCover;
  pitch: number;
  eave: number;
  chimneys: 'auto' | number;
  pediment?: boolean;
}

export const YARD_WALLS = ['none', 'tas', 'kerpic', 'cit', 'bazalt', 'kirec'] as const;
export type YardWall = (typeof YARD_WALLS)[number];
export const GATE_KINDS = ['none', 'cift', 'sacakli', 'kemerli', 'cit'] as const;
export type GateKind = (typeof GATE_KINDS)[number];
export const GROUNDS = ['cim', 'toprak', 'kaldirim', 'sal_tasi', 'bazalt'] as const;
export type Ground = (typeof GROUNDS)[number];
/** pos = half metres from the west (north) end of its side */
export interface Gate {
  side: Side;
  pos: number;
  kind: GateKind;
}
/** stone steps in front of a set; pos = their middle, half metres from the west (north) end of the side */
export interface SetSteps {
  side: Side;
  pos: number;
}
/** A piece of the plot that lies higher, held by a wall of stones ("set"). Where two of them meet the higher one counts.
 *  h = cm above the yard; on = level with the floor of this storey, whatever that is just now; top = its ground, default the yard's */
export interface Terrace extends Rect {
  h: number;
  on?: number;
  top?: Ground;
  steps?: SetSteps[];
}
/** gate = where the path to the house starts; more = any further gates */
export interface Yard extends Rect {
  wall: YardWall;
  gate: Gate;
  more?: Gate[];
  ground: Ground;
  sets?: Terrace[];
  /** a second street along the east (1) or the west (3) side; the first one always runs along the south */
  lane?: 1 | 3;
}

/** k = kit part id (crt_ yard, anm_ animals, int_ furniture, roof_stork_nest). y = storey it stands on, default 0.
 *  f = put exactly there by hand: it may touch, overlap and stand in the way, and nothing moves it */
export interface Prop {
  k: string;
  x: number;
  z: number;
  r: number;
  y?: number;
  t?: string /* #rrggbb */;
  f?: 1;
}

/** choices that apply to the whole house; a missing field means "as the style does it" */
export interface Look {
  window: WindowId;
  shutter: ShutterId;
  streetGround: StreetGround;
  door?: DoorId;
  post?: PostId;
  rail?: RailId;
  bracket?: BracketId;
  jetty?: JettyId;
  arch?: Arch;
  wood?: WoodId;
}
export const TIME_IDS = ['dawn', 'day', 'golden', 'dusk', 'night'] as const;
export type TimeId = (typeof TIME_IDS)[number];
export const SEASON_IDS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type SeasonId = (typeof SEASON_IDS)[number];
export interface Env {
  time: TimeId;
  season: SeasonId;
}

export const PLAN_IDS = [
  'tek_oda',
  'iki_oda',
  'uc_oda',
  'eyvanli',
  'l_sofa',
  'u_sofa',
  'ic_sofa',
  'orta_sofa',
  'mabeyn',
  'ashaneli',
  'revak',
  'avlulu',
] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export const SIZE_IDS = ['s', 'm', 'l'] as const;
export type SizeId = (typeof SIZE_IDS)[number];
/** level ground, land that rises behind the house, a narrow plot between two others, the corner of two streets */
export const PLOT_IDS = ['duz', 'yamac', 'dar', 'kose'] as const;
export type PlotId = (typeof PLOT_IDS)[number];
/** how easy mode can regenerate the plan; edited = true once rooms were changed by hand */
export interface Gen {
  plan: PlanId;
  size: SizeId;
  /** a missing one is level ground */
  plot?: PlotId;
  edited?: boolean;
}

export interface House {
  v: typeof MODEL_VERSION;
  rules: number;
  name: string;
  style: StyleId;
  seed: number;
  province: number | null /* plate code 1..81 */;
  floors: Floor[]; // bottom up, 1..4
  roof: Roof;
  yard: Yard;
  props: Prop[];
  look: Look;
  env: Env;
  gen?: Gen;
}
export interface Text2 {
  tr: string;
  en: string;
}
export interface ReadyHouse {
  id: string;
  title: Text2;
  story: Text2;
  province: number;
  sources: string[];
  playful?: boolean;
  house: House;
}

/** Shared by client and server. */
export const LIMITS = {
  bodyBytes: 64 * 1024,
  houseChars: 48 * 1024,
  floors: 4,
  roomsPerFloor: 24,
  props: 300,
  easyProps: 150,
  gates: 12,
  sets: 24,
  /** cm */
  setH: [20, 1200],
  setSteps: 4,
  depth: 12,
  nodes: 6000,
  arrayLen: 300,
  name: 40,
  nameMin: 2,
  author: 24,
  coord: 120,
  roomSize: 40,
  planAreaUnits: 10000,
  storeyH: [180, 500],
  pitch: [0, 35],
  eave: [20, 150],
  yardSize: [16, 70],
} as const;

// ------------------------------------------------------------------ wall facts used by geometry, checker and furnisher
/** exterior wall thickness, m */
export const EXT_THICKNESS: Record<FinishId, number> = {
  rubble: 0.55,
  rubble_hatil: 0.55,
  dugmeli: 0.55,
  mud: 0.55,
  adobe: 0.55,
  ashlar: 0.5,
  basalt: 0.5,
  log: 0.3,
  plaster: 0.3,
  boards: 0.25,
  goz_dolma: 0.25,
  muska_dolma: 0.25,
  himis: 0.25,
  goat_hair: 0.2,
};
/** hand-made irregularity, m */
export const WOBBLE_AMP: Record<FinishId, number> = {
  rubble: 0.02,
  rubble_hatil: 0.02,
  dugmeli: 0.02,
  mud: 0.025,
  adobe: 0.02,
  ashlar: 0.004,
  basalt: 0.004,
  log: 0.006,
  plaster: 0.008,
  boards: 0.006,
  goz_dolma: 0.006,
  muska_dolma: 0.006,
  himis: 0.006,
  goat_hair: 0,
};

// ------------------------------------------------------------------ problems the layout can report (strings: rule.<code>)
export const PROBLEM_CODES = [
  'room_overlap',
  'bay_hidden',
  'unreachable',
  'no_stair',
  'stair_blocked',
  'landing_blocked',
  'stair_off_plot',
  'opening_under_roof',
  'opening_rejected',
  'roof_flat_patch',
] as const;
export type ProblemCode = (typeof PROBLEM_CODES)[number];
export interface Problem {
  code: ProblemCode;
  storey?: number;
  room?: number;
  detail?: string;
}

// ------------------------------------------------------------------ surfaces
/**
 * Logical texture layers, append only (ids are baked into kit files). One rule for all of them:
 *   albedo = texture.rgb * gain[layer] * tint,   tint = linear(hex)
 * Every scan is normalised per channel, so its mean equals the tint. Any layer can take any colour;
 * app/data/layers.json holds the real colour of the scan as the default tint, the tile size in metres and the gain.
 * Exception: leaf and kilim keep their own colours (tint = multiplier, default white).
 * UV is in METRES. Grain and courses run along U: wood, boards, log (length), ashlar, brick, adobe (courses).
 * V points up on walls and up the slope on roofs. leaf: uv = atlas 0..1 (4 x 4 cells, see LEAF_CELL).
 */
export const LAYER = {
  flat: 0,
  rubble: 1,
  rubble_lime: 2,
  rubble_dark: 3,
  ashlar: 4,
  basalt: 5,
  mud: 6,
  adobe: 7,
  lime: 8,
  boards: 9,
  wood: 10,
  log: 11,
  brick: 12,
  tile: 13,
  shingle: 14,
  cobble: 15,
  flagstone: 16,
  basalt_paving: 17,
  grass: 18,
  soil: 19,
  straw: 20,
  bark: 21,
  leaf: 22,
  cloth: 23,
  rock: 24,
  metal: 25,
  kilim: 26,
} as const;
export type LayerName = keyof typeof LAYER;
export const LAYER_NAMES = Object.keys(LAYER) as LayerName[];
export const MAX_LAYERS = 32;

/** cell = column + 4 * row, row 0 at the bottom (v = 0). A cell is one leafy twig on a transparent ground, stem at the bottom centre. */
export const LEAF_CELL = {
  broad_a: 0,
  broad_b: 1,
  olive_a: 2,
  olive_b: 3,
  pine_a: 4,
  pine_b: 5,
  poplar: 6,
  vine: 7,
  geranium: 8,
  rose: 9,
  blossom: 10,
  shrub: 11,
  grass_tuft: 12,
  straw_tuft: 13,
  cabbage: 14,
  litter: 15,
} as const;

/** bits of aData.y */
export const FLAG = {
  /** glass: sky reflection, warm light at night */
  glass: 1,
  /** fire, lamps: glows */
  emissive: 2,
  /** deciduous foliage: season colour, gone in winter */
  leaves: 4,
  /** grass: season colour */
  grass: 8,
  /** foliage that stays green */
  evergreen: 16,
  /** under a roof or indoors: no snow, no rain */
  sheltered: 32,
  /** blossom: visible in spring only */
  bloom: 64,
  /** pools and basins */
  water: 128,
} as const;

/** height above the floor of things that hang on a wall, m */
export const LIFT: Partial<Record<string, number>> = {
  crt_flag_tr: 2,
  int_sergen_1m: 1.6,
  crt_dry_peppers: 1.25,
  int_mirror_wall: 1,
  int_clock_wall: 1.35,
  int_shelf_copper: 1.25,
  int_curtain: 0.36,
  int_lamp_wall: 1.4,
};
/** build stages: 0 foundation and site, 1 ground walls, 2 ground openings, 3 upper floors and their openings, 4 roof frame, 5 roof cover, 6 projections, 7 courtyard */
export const STAGES = 8;

export const isOpen = (r: Room) => OPEN_KINDS.has(r.k);
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
