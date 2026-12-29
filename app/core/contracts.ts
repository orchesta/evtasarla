// Interfaces between the modules. Types only: nothing here runs.
// House --resolveSpec--> HouseSpec --buildContext--> BuildContext --buildModel--> BuiltModel --Viewer--> picture

import type { OpenEdges, Overhang } from './geo/overhang.ts';
import type { Roof } from './geo/roof.ts';
import type { InteriorStair, Stair } from './geo/stairs.ts';
import type { StoreyTopology } from './geo/topology.ts';
import type { Land } from './ground.ts';
import type {
  Arch,
  Env,
  FinishId,
  House,
  PlanId,
  PlotId,
  Problem,
  RoofCover,
  RoofKind,
  RoomKind,
  SeasonId,
  Side,
  SizeId,
  StreetGround,
  StyleId,
  Text2,
} from './model.ts';

// ================================================================== look, fully resolved (metres and hex colours only)
/** a paint: texture layer + the colour it should have on average ('#rrggbb') + FLAG bits */
export interface Mat {
  layer: number;
  tint: string;
  flags?: number;
}

export type WindowClassId = 'main' | 'lower' | 'small' | 'slit' | 'vent';
export interface WindowClass {
  part: string;
  w: number;
  h: number;
  sill: number;
  arch: Arch;
  /** smallest wall between two */
  pier: number;
  /** from a corner */
  margin: number;
}
export type DoorClassId = 'main' | 'room' | 'service';
export interface DoorClass {
  part: string;
  w: number;
  h: number;
  arch: Arch;
}

export interface StoreySpec {
  finish: FinishId;
  thickness: number;
  wobble: number;
  wall: Mat;
  /** faces that look onto a hayat or eyvan, and indoor faces */
  inner: Mat;
  plinth: (Mat & { h: number; out: number }) | null;
  /** building corners: timber boards or alternating long and short stones */
  corner: (Mat & { kind: 'timber' | 'quoin'; w: number; out: number }) | null;
  /** strip along the top of the storey */
  band: (Mat & { kind: 'timber' | 'stone' | 'paint'; h: number; out: number }) | null;
  /** timber pattern on the face */
  frame: 'none' | 'himis' | 'goz' | 'muska' | 'hatil' | 'dugmeli';
  frameMat: Mat;
}
export interface RoofSpec {
  kind: RoofKind;
  cover: RoofCover;
  /** rise / run */
  slope: number;
  /** m, horizontal, from the grid line */
  eave: number;
  gableOver: number;
  tile: Mat;
  ridge: Mat;
  soffit: 'boxed' | 'rafters';
  soffitMat: Mat;
  fascia: Mat;
  pediment: boolean;
  parapet: { h: number; thick: number; mat: Mat } | null;
  spouts: { part: string; spacing: number } | null;
  /** flat earth roof */
  earth: { thickness: number; mat: Mat; edge: 'brush' | 'logs' | 'stone' | 'none' } | null;
  chimney: { part: string; count: number; above: number; tint: string };
}
export interface YardSpec {
  /** solid wall, or null when a fence part or nothing is used */
  wall: { mat: Mat; h: number; thick: number; coping: 'tile' | 'stone' | 'mud' | 'none' } | null;
  fence: string | null;
  gate: { part: string; w: number; h: number; tint: string } | null;
  /** every gate that stands, index 0 = yard.gate, n = yard.more[n - 1] */
  gates: { part: string; w: number; h: number; tint: string; side: Side; pos: number; index: number }[];
  ground: Mat;
  path: Mat;
  street: Mat;
  /** ground outside the plot and the cut sides of the model base */
  outside: Mat;
  earth: Mat;
  /** ground on top of every set that has its own */
  sets?: (Mat | null)[];
  rock: number;
}
export interface HouseSpec {
  style: StyleId;
  storeys: StoreySpec[];
  wood: { frame: string; joinery: string; shutter: string; rail: string; deck: string; soffit: string; accent: string };
  windows: {
    classes: Record<WindowClassId, WindowClass>;
    byRoom: Record<RoomKind, { cls: WindowClassId | 'none'; max: number }>;
    /** class used on the ground storey of a house with upper storeys */
    lower: WindowClassId;
    streetGround: StreetGround;
  };
  shutter: { part: string | null; on: 'all' | 'street' | 'none'; chance: number };
  grille: { part: string | null; on: 'lower' | 'all' | 'none'; chance: number };
  topLight: { part: string; w: number; h: number; gap: number; chance: number; rooms: RoomKind[] } | null;
  /** painted, timber or stone frame around openings, built by the engine (null: the part brings its own) */
  surround: (Mat & { w: number; out: number }) | null;
  doors: Record<DoorClassId, DoorClass>;
  open: {
    post: string;
    postTint: string;
    spacing: number;
    rail: string | null;
    railH: number;
    arch: Arch | 'none';
    archMat: Mat;
    floor: Mat;
  };
  bracket: string;
  /** depth of the small overhang of a whole upper storey, m (0 = none) */
  jetty: number;
  roof: RoofSpec;
  stair: { mat: Mat; rail: string | null; width: number };
  yard: YardSpec;
}
/** app/core/spec.ts */
export type ResolveSpec = (house: House) => HouseSpec;

// ================================================================== layout: ONE derivation of openings and stairs
export interface Opening {
  k: 'w' | 'd';
  storey: number;
  /** direction the wall runs; line = grid line in plan units; c = centre along the wall in metres */
  axis: 'x' | 'z';
  line: number;
  c: number;
  w: number;
  sill: number;
  top: number;
  arch: Arch;
  room: number;
  /** other side: room id, 0 = outside */
  other: number;
  /** side of `room` this wall is on */
  face: Side;
  cls: WindowClassId | DoorClassId;
  /** kit part */
  part: string;
  /** facade seen from the street */
  street: boolean;
  custom?: boolean;
  t?: string;
}
export interface Layout {
  openings: Opening[];
  /** outside stairs and stairs that arrive in an open room */
  stairs: Stair[];
  inner: (InteriorStair & { storey: number; room: number })[];
  /** outer walls of open rooms on sides that are not in room.open: a thin wall (outer face 0.15 m outside the grid line, 0.25 m thick) with ordinary openings */
  screens: ScreenWall[];
  problems: Problem[];
}
export interface ScreenWall {
  storey: number;
  room: number;
  side: Side;
  axis: 'x' | 'z';
  /** plan units */
  line: number;
  from: number;
  to: number;
}
/** app/core/layout.ts: used by geometry, editor, checker, score and server */
export type PlanLayout = (house: House, spec: HouseSpec) => Layout;

// ================================================================== geometry
/** fine = high with rounder tiles, for strong graphics cards */
export type Detail = 'low' | 'high' | 'fine';
/** how much the picture asks of the device */
export type Level = 'low' | 'mid' | 'high';
export interface Box2 {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
export interface Box3 {
  min: [number, number, number];
  max: [number, number, number];
}
export interface BuildContext {
  house: House;
  spec: HouseSpec;
  detail: Detail;
  /** floor level, height and wall thickness per storey, m. base[0] = 0 = yard level */
  base: number[];
  height: number[];
  thick: number[];
  storeys: StoreyTopology[];
  layout: Layout;
  /** per storey: what sticks out over the storey below (soffits, brackets, posts under deep projections); index 0 is empty */
  over: Overhang[];
  /** per storey: posts, railings and beams of the open rooms, with the gaps for stairs already cut out */
  edges: OpenEdges[];
  /** one roof per storey that has uncovered rooms; index = storey, y relative to base + height */
  roofs: (Roof | null)[];
  /** plot and the model base around it, m */
  plot: Box2;
  ground: Box2;
  /** how high the ground is, cell by cell */
  land: Land;
}
/** app/core/context.ts: the only place that converts degrees, centimetres and plan units to metres */
export type MakeContext = (house: House, detail?: Detail, spec?: HouseSpec) => BuildContext;
/**
 * One vertex format for engine surfaces and kit parts (three.js attribute names):
 *   position f32x3 m | normal i8x4 normalised | aUv f32x2 m | color u8x4 normalised: rgb = sqrt(linear tint * AO), a = tint mask
 *   aData u8x4: x layer, y FLAG bits, z build stage (surfaces) or sway weight (kit), w = random value of this stone / tile / board
 */
export interface SurfaceBuffers {
  position: Float32Array;
  normal: Int8Array;
  aUv: Float32Array;
  color: Uint8Array;
  aData: Uint8Array;
  index: Uint32Array;
  vertexCount: number;
  indexCount: number;
}
export interface KitPlacement {
  part: string;
  x: number;
  y: number;
  z: number;
  /** radians; 0 = the part's front looks south (+z), +PI/2 = east (+x) */
  rotY: number;
  sx: number;
  sy: number;
  sz: number;
  /** '#rrggbb', always given; '#ffffff' leaves the part's own colours */
  tint: string;
  stage: number;
  /** stands under a roof: no snow, no rain */
  sheltered?: boolean;
  /** index into BuiltModel.picks */
  pick?: number;
  /** only there in this season (snowman, heap of leaves) */
  only?: SeasonId;
}
export type PickKind =
  | 'window'
  | 'door'
  | 'wall'
  | 'cumba'
  | 'roof'
  | 'post'
  | 'rail'
  | 'stair'
  | 'chimney'
  | 'gate'
  | 'yardWall'
  | 'ground'
  | 'set'
  | 'prop';
/** something the user can tap. `tris` (xyz * 3 * n) is used for the hit test AND drawn as the amber highlight. */
export interface PickProxy {
  kind: PickKind;
  storey: number;
  room?: number;
  side?: Side;
  /** opening index in layout.openings, bay index in room.bays, prop index in house.props, set index in house.yard.sets */
  index?: number;
  /** only there in this season */
  only?: SeasonId;
  /** only there while the rooms are open to view */
  inside?: true;
  tris: Float32Array;
  box: Box3;
}
/** inside = the rooms as seen without a roof, hidden otherwise */
export type SectionId = 'shell' | 'roof' | 'site' | 'inside';
export interface BuiltModel {
  /** the same object as last time means nothing to upload */
  sections: Record<SectionId, SurfaceBuffers>;
  kit: KitPlacement[];
  picks: PickProxy[];
  layout: Layout;
  spec: HouseSpec;
  bounds: { house: Box3; plot: Box3 };
  stats: { triangles: number; kit: number; ms: number };
}
/** app/core/build/index.ts */
export type BuildModel = (house: House, detail?: Detail, previous?: BuiltModel | null) => BuiltModel;
/** app/stage/builder.ts: builds in a worker, so typing, dragging and sheets stay smooth while a house is made */
export interface Builder {
  /** The newest request wins: one that was overtaken resolves to null. Rejects only when the house cannot be built at all. */
  build(house: House): Promise<BuiltModel | null>;
  dispose(): void;
}
export type CreateBuilder = (detail: Detail) => Builder;

// ================================================================== renderer (app/render/viewer.ts)
export interface CameraPose {
  /** degrees, 0 = from the street (south), + = from the east */
  az: number;
  /** degrees above the horizon */
  el: number;
  /** m of half width that must stay visible */
  radius: number;
  target: [number, number, number];
}
export type ViewId = 'hero' | 'street' | 'corner' | 'yard' | 'roof' | 'hayat' | 'top';
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface PictureOptions {
  width: number;
  height: number;
  view?: ViewId | CameraPose;
  env?: Env;
  /** part of the picture (0..1) that must contain the whole house, default the full frame */
  safe?: { x: number; y: number; w: number; h: number };
  type?: 'image/jpeg' | 'image/webp' | 'image/png';
  quality?: number;
  /** how carefully the light is drawn; a stamp-sized picture needs few */
  samples?: number;
  /** transparent background instead of the sky (option thumbnails) */
  cutout?: boolean;
  overlay?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void | Promise<void>;
}
/** the house builds itself in the first three quarters, then the camera comes to rest */
export interface FilmOptions {
  width: number;
  height: number;
  seconds: number;
  fps: number;
  /** part of the picture that must contain the whole house, as in PictureOptions */
  safe?: { x: number; y: number; w: number; h: number };
  overlay?: (ctx: CanvasRenderingContext2D, t: number) => void;
  onProgress?: (p: number) => void;
  /** stops the work; film() then rejects with an AbortError */
  signal?: AbortSignal;
}
export interface FilmResult {
  blob: Blob;
  ext: 'mp4';
}
export interface ViewerEvents {
  tap: { x: number; y: number; pick: PickProxy | null };
  /** the grabbed thing is being dragged: metres on the ground from where it stood; `over` tells the same for ground that lies `up` m higher */
  grab: {
    phase: 'start' | 'move' | 'end' | 'cancel';
    dx: number;
    dz: number;
    over?: (up: number) => { dx: number; dz: number } | null;
  };
  camera: CameraPose;
  /** first frame with this house on screen; textures may still sharpen */
  first: void;
  /** all textures of this house are in */
  sharp: void;
  lost: void;
  restored: void;
  slow: void;
}
export interface ViewerOptions {
  canvas: HTMLCanvasElement;
  /** 'auto' measures the device */
  level?: Level | 'auto';
  /** orbit = one finger turns, two fingers, the right button or shift move over the ground; orbit-x = only sideways drags turn, vertical drags scroll the page; none = no input */
  input?: 'orbit' | 'orbit-x' | 'none';
  reducedMotion?: boolean;
  /** folder of kit/ and tex/, default '/' */
  base?: string;
}
export interface Viewer {
  readonly level: Level;
  /** what the builder should make for it */
  readonly detail: Detail;
  readonly pose: CameraPose;
  setModel(
    model: BuiltModel,
    opts?: {
      /** pop = small bounce of the changed stage; build = rebuild stage by stage */ animate?: 'none' | 'pop' | 'build';
      stage?: number;
    },
  ): void;
  setEnv(env: Env): void;
  /** part of the canvas covered by panels: the house is framed in what is left */
  setInsets(insets: Partial<Insets>): void;
  /**
   * Moves the camera. After view('hero') and the like the picture stays framed on its own when the house, the canvas or the insets change,
   * at the angle the user has turned to; that ends when the user zooms and starts again with the next view().
   */
  view(v: ViewId | CameraPose, opts?: { ms?: number }): void;
  zoom(factor: number): void;
  rotate(degrees: number): void;
  /** slow turntable until the user touches the canvas, or for so many ms */
  turn(on: boolean, ms?: number): void;
  /** the same canvas serves the home page (orbit-x), the design page (orbit-x) and the editor (orbit) */
  setInput(mode: 'orbit' | 'orbit-x' | 'none'): void;
  /** follows the setting "less motion" */
  setMotion(reduced: boolean): void;
  /** snow, smoke, animals and leaves at rest: the editor, where somebody works on the house */
  setQuiet(on: boolean): void;
  /** they move for a moment although it is quiet: something new has been found */
  glimpse(ms?: number): void;
  pick(clientX: number, clientY: number): PickProxy | null;
  /** main gets the strong outline, others a weak one */
  highlight(
    main: PickProxy | null,
    others?: readonly PickProxy[],
    /** false: in red, it does not go there */ ok?: boolean,
  ): void;
  /** what is under the pointer and where exactly the ray meets it, m */
  hit(clientX: number, clientY: number): { pick: PickProxy; at: [number, number, number] } | null;
  /** the point under the pointer on a level, m above the yard */
  ground(clientX: number, clientY: number, level: number): { x: number; z: number } | null;
  /** a part that is being brought in and is not in the house yet; red when ok is false; null takes it away */
  ghost(g: { part: string; x: number; y: number; z: number; rotY: number; tint?: string } | null, ok?: boolean): void;
  /** looks into the rooms from above; pictures and films always have the roof on */
  setRoofless(on: boolean): void;
  /** eye height, first person: starts on the street in front of the house; view() ends it */
  walk(
    on: boolean,
    from?: { x: number; y: number; z: number; az: number },
    /** what stops the walker */ solid?: () => readonly {
      x0: number;
      z0: number;
      x1: number;
      z1: number;
      y0: number;
      y1: number;
    }[],
    /** what one can stand on at a point, the ground first; null = all on one level */
    floors?: () => ((x: number, z: number) => number[]) | null,
  ): void;
  readonly walking: boolean;
  /** keeps moving over the ground, -1..1 each, until called with zeros */
  push(right: number, ahead: number, up?: number): void;
  /** a drag that starts on this thing (the selected prop) moves it instead of turning the view; null = nothing can be dragged */
  setGrab(pick: PickProxy | null): void;
  /** shows the grabbed thing moved (m) and turned (radians) until the next setModel; ok = false: it does not fit there; dy = up onto a set */
  shiftGrab(dx: number, dz: number, turn?: number, ok?: boolean, dy?: number): void;
  /** canvas position of a point in the model, for labels */
  project(p: [number, number, number]): { x: number; y: number; visible: boolean };
  /** null = everything built */
  showStage(stage: number | null): void;
  playBuild(opts?: { ms?: number; onStage?: (stage: number) => void }): Promise<void>;
  picture(o: PictureOptions): Promise<Blob>;
  film(o: FilmOptions): Promise<FilmResult>;
  canFilm(): Promise<boolean>;
  on<K extends keyof ViewerEvents>(event: K, fn: (e: ViewerEvents[K]) => void): () => void;
  resize(): void;
  pause(): void;
  resume(): void;
  dispose(): void;
}
/** throws Error('no-webgl') when WebGL2 is missing */
export type CreateViewer = (o: ViewerOptions) => Promise<Viewer>;

// ================================================================== making houses (app/core/generate.ts)
export interface GenerateOptions {
  seed: number;
  style?: StyleId;
  province?: number | null;
  plan?: PlanId;
  size?: SizeId;
  /** storeys, 1..3 */
  floors?: number;
  plot?: PlotId;
}
/** a complete, valid house with yard, gate, trees and props; the same options always give the same house */
export type GenerateHouse = (o: GenerateOptions) => House;
/** another plan, size or number of storeys: new rooms; name, tradition, colours, look, roof and yard choices stay, props move out of the way */
export type Replan = (h: House, change: { plan?: PlanId; size?: SizeId; floors?: number }) => House;
/** another tradition: walls, roof, openings, yard and props follow it; name and environment stay, the plan stays when the tradition knows it */
export type Restyle = (h: House, style: StyleId, province?: number | null) => House;
/** puts one more prop of this kind where it makes sense (near its group, clear of doors, paths and other props); null when there is no room */
export type AddProp = (h: House, part: string) => House | null;

// ================================================================== easy mode options (app/core/options.ts)
export const TABS = ['ev', 'cephe', 'cumba', 'hayat', 'cati', 'avlu', 'ortam'] as const;
export type TabId = (typeof TABS)[number];
export interface OptionItem {
  id: string;
  /** string key */
  label: string;
  /** colour swatch instead of a picture */
  swatch?: string;
  /** picture under /img/opt/, without extension */
  thumb?: string;
  /** string key of the reason when this choice cannot apply to the current house */
  off?: string;
  /** one tap that makes it possible */
  fix?: { label: string; apply(h: House): House };
}
export interface OptionGroup {
  id: string;
  tab: TabId;
  /** string key */
  title: string;
  /** choice = one of; counter = how many of each (props) */
  kind: 'choice' | 'counter';
  items(h: House): OptionItem[];
  /** hidden groups are not shown at all (upper wall of a one-storey house) */
  visible?(h: House): boolean;
  value?(h: House): string | null;
  choose?(h: House, id: string): House;
  count?(h: House, id: string): number;
  add?(h: House, id: string): House;
  remove?(h: House, id: string): House;
  /** camera while this group is open, and what a tap on the model selects */
  view?: ViewId;
  picks?: PickKind[];
  /** which build stage pops when it changes */
  stage?: number;
}

// ================================================================== Usta score (app/core/usta.ts)
export interface UstaFinding {
  id: string;
  ok: boolean;
  weight: number;
  text: Text2;
  why: Text2;
  source: string;
  fix?: { label: Text2; apply(h: House): House };
}
export interface UstaResult {
  score: number;
  band: 'low' | 'mid' | 'high' | 'top';
  findings: UstaFinding[];
}
