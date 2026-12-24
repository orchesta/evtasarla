// House validation and text cleaning, shared by the browser and the server. Pure: no DOM, no platform code.
// validateHouse() never throws and returns a fresh copy built from known keys only.

import words from '../data/words.json' with { type: 'json' };
import type { House } from './model.ts';
import {
  ARCH_IDS,
  BAY_KINDS,
  BRACKET_IDS,
  COLOUR_IDS,
  DOOR_IDS,
  FINISH_IDS,
  GATE_KINDS,
  GROUNDS,
  JETTY_IDS,
  LIMITS,
  MODEL_VERSION,
  PLAN_IDS,
  PLOT_IDS,
  POST_IDS,
  RAIL_IDS,
  ROOF_COVERS,
  ROOF_KINDS,
  ROOM_KINDS,
  RULESET,
  SEASON_IDS,
  SHUTTER_IDS,
  SIZE_IDS,
  STAIR_RUNS,
  STREET_GROUND_IDS,
  STYLE_IDS,
  TIME_IDS,
  WINDOW_IDS,
  WOOD_IDS,
  YARD_WALLS,
} from './model.ts';

export type IssueCode =
  | 'missing'
  | 'type'
  | 'enum'
  | 'integer'
  | 'range'
  | 'format'
  | 'unknown_key'
  | 'duplicate'
  | 'area'
  | 'too_many'
  | 'too_deep'
  | 'too_large'
  | 'unsupported_version'
  | 'text_too_long'
  | 'link_not_allowed';
export interface Issue {
  path: string;
  code: IssueCode;
}
export type Validation = { ok: true; house: House; errors: Issue[] } | { ok: false; house: null; errors: Issue[] };

// ------------------------------------------------------------------ text
// control, format (bidi, zero width), private use, surrogates, line separators and blank looking letters
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u115F\u1160\u2800\u3164\uFFA0]/gu;
const LINK =
  /https?:|www\.|\.(com|net|org|io|xyz|ru|ly|me|co|tr|gg|site|online|shop|app|dev|link)\b|\S@\S+\.\S|(\d[\s().-]?){9,}/i;

/** NFC, no invisible characters, no stacked accents, single spaces. Applying it twice changes nothing. */
export function tidyText(s: string): string {
  for (let i = 0; i < 4; i++) {
    const next = s
      .replace(/\s/g, ' ')
      .replace(INVISIBLE, '')
      .replace(/\p{M}{3,}/gu, '')
      .normalize('NFC')
      .replace(/ +/g, ' ')
      .trim();
    if (next === s) break;
    s = next;
  }
  return s;
}
export function cleanText(
  v: unknown,
  max: number,
): { text: string; code: 'type' | 'text_too_long' | 'link_not_allowed' | null } {
  if (typeof v !== 'string') return { text: '', code: 'type' };
  if (v.length > max * 8) return { text: '', code: 'text_too_long' };
  const text = tidyText(v);
  if ([...text].length > max) return { text: '', code: 'text_too_long' };
  if (LINK.test(text)) return { text: '', code: 'link_not_allowed' };
  return { text, code: null };
}

// ------------------------------------------------------------------ profanity (Turkish and English; the list is data)
interface WordList {
  strict: { word: string[]; stem: string[] };
  loose: { word: string[]; stem: string[]; any: string[] };
  en: { word: string[]; stem: string[] };
  allow: string[];
}
const LIST: WordList = words;
const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '@': 'a',
  $: 's',
  '€': 'e',
};
const FOLD: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
const fold = (s: string) => s.replace(/[çğıöşüâîû]/g, c => FOLD[c]);

/** Lower case (Turkish i rules), digits used as letters, punctuation inside words removed, spaced letters joined. */
function tokens(input: string): string[] {
  let s = input
    .normalize('NFC')
    .replace(/İ/g, 'i')
    .replace(/I/g, input === input.toUpperCase() ? 'ı' : 'i')
    .toLowerCase();
  // leet only when the digit or sign touches a letter, so "Ev 1453" stays a number
  s = s.replace(/[0134578@$€]/g, (c, i: number) =>
    /\p{L}/u.test(s[i - 1] ?? '') || /\p{L}/u.test(s[i + 1] ?? '') ? LEET[c] : c,
  );
  const raw = s
    .split(/[\s,;:/|()[\]{}"+=&?]+/)
    .map(t => t.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
  const out: string[] = [];
  let run = '';
  for (const t of raw) {
    if ([...t].length === 1) {
      run += t;
      continue;
    } // s i k t i r
    if (run) {
      out.push(run);
      run = '';
    }
    out.push(t);
  }
  if (run) out.push(run);
  return out;
}
/** A token and its variants with stretched letters shortened. Real double letters are not touched. */
const variants = (t: string) => [...new Set([t, t.replace(/(.)\1{2,}/gu, '$1'), t.replace(/(.)\1{2,}/gu, '$1$1')])];
let allow: string[] | null = null;

export function isRude(text: string): boolean {
  allow ??= LIST.allow.flatMap(a => [a, fold(a)]);
  for (const tok of tokens(text)) {
    for (const v of variants(tok)) {
      if (allow.some(a => v.startsWith(a))) continue;
      const f = fold(v);
      if (LIST.strict.word.includes(v) || LIST.strict.stem.some(w => v.startsWith(w))) return true;
      if (LIST.loose.word.some(w => f === fold(w)) || LIST.loose.stem.some(w => f.startsWith(fold(w)))) return true;
      if (LIST.loose.any.some(w => f.includes(fold(w)))) return true;
      if (LIST.en.word.includes(v) || LIST.en.stem.some(w => v.startsWith(w))) return true;
    }
  }
  return false;
}

/** A house read from a draft or a link: a name that is not allowed must not cost the whole house. */
function dropBadName(house: unknown): unknown {
  const h = house as { name?: unknown } | null;
  return h && typeof h === 'object' && cleanText(h.name, LIMITS.name).code ? { ...h, name: '' } : house;
}

/** A house read from a draft or a link, without what would cost the whole house: a name that is not allowed, and
 *  doors and windows before the start of their wall, which moving one could leave behind up to 1.0.2. */
export function mend(house: unknown): unknown {
  const h = dropBadName(house) as Partial<House> | null;
  if (!Array.isArray(h?.floors)) return h;
  const loose = (i: unknown) => Number((i as { p?: unknown } | null)?.p) < 0;
  return {
    ...h,
    floors: h.floors.map(f =>
      Array.isArray(f?.rooms) &&
      f.rooms.some(r => Array.isArray(r?.faces) && r.faces.some(s => s?.items?.some?.(loose)))
        ? {
            ...f,
            rooms: f.rooms.map(r =>
              Array.isArray(r?.faces)
                ? {
                    ...r,
                    faces: r.faces.map(s =>
                      Array.isArray(s?.items) ? { ...s, items: s.items.filter(i => !loose(i)) } : s,
                    ),
                  }
                : r,
            ),
          }
        : f,
    ),
  };
}

export type NameCode = 'name_required' | 'invalid_text' | 'text_too_long' | 'link_not_allowed' | 'rude_text';
function checkText(v: unknown, max: number): { name: string; code: NameCode | null } {
  const t = cleanText(v, max);
  if (t.code) return { name: '', code: t.code === 'type' ? 'invalid_text' : t.code };
  return { name: t.text, code: t.text && isRude(t.text) ? 'rude_text' : null };
}
const READABLE = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;
/** The name of a house that is about to be published. */
export function checkName(v: unknown): { name: string; code: NameCode | null } {
  const r = checkText(v, LIMITS.name);
  // accents, joiners and punctuation alone would show as an empty or meaningless title
  if (!r.code && ([...r.name.replace(/\p{M}/gu, '')].length < LIMITS.nameMin || !READABLE.test(r.name)))
    return { name: r.name, code: 'name_required' };
  return r;
}
/** The nickname; empty is allowed. */
export function checkAuthor(v: unknown): { name: string; code: NameCode | null } {
  const r = checkText(v ?? '', LIMITS.author);
  return r.code || READABLE.test(r.name) ? r : { name: '', code: null };
}

// ------------------------------------------------------------------ house
type Rec = Record<string, unknown>;
const MAX_ERRORS = 40;
const COLOUR = /^#[0-9a-fA-F]{6}$/;
/** kit ids of things that can stand in a yard or a room */
const PROP_ID = /^(?:(?:crt|anm|int)_[a-z0-9_]{1,40}|roof_stork_nest)$/;
const MAX_ID = 1_000_000,
  MAX_BAYS = 8,
  MAX_ITEMS = 40,
  MAX_CHIMNEYS = 8;
const C = LIMITS.coord;

class Stop extends Error {}
let errors: Issue[] = [];
function err(path: string, code: IssueCode): void {
  errors.push({ path, code });
  if (errors.length >= MAX_ERRORS) throw new Stop();
}

/** Bounds the whole input before anything else looks at it (also ends cycles). */
function measure(v: unknown, depth: number, count: { n: number }): void {
  if (++count.n > LIMITS.nodes) {
    err('', 'too_large');
    throw new Stop();
  }
  if (typeof v === 'string') {
    if (v.length > 4096) {
      err('', 'too_large');
      throw new Stop();
    }
    return;
  }
  if (v === null || typeof v !== 'object') return;
  if (depth >= LIMITS.depth) {
    err('', 'too_deep');
    throw new Stop();
  }
  if (Array.isArray(v)) {
    if (v.length > LIMITS.arrayLen) {
      err('', 'too_many');
      throw new Stop();
    }
    for (const x of v) measure(x, depth + 1, count);
    return;
  }
  const keys = Object.keys(v);
  if (keys.length > 64) {
    err('', 'too_many');
    throw new Stop();
  }
  for (const k of keys) measure((v as Rec)[k], depth + 1, count);
}

/** An object with only the listed keys, or null. */
function rec(v: unknown, path: string, keys: readonly string[]): Rec | null {
  if (v === undefined) {
    err(path, 'missing');
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    err(path, 'type');
    return null;
  }
  for (const k of Object.keys(v))
    if (!keys.includes(k)) err(path ? `${path}.${k.slice(0, 40)}` : k.slice(0, 40), 'unknown_key');
  return v as Rec;
}
function list(v: unknown, path: string, max: number, min = 0): unknown[] {
  if (v === undefined) {
    err(path, 'missing');
    return [];
  }
  if (!Array.isArray(v)) {
    err(path, 'type');
    return [];
  }
  if (v.length > max) {
    err(path, 'too_many');
    return [];
  }
  if (v.length < min) err(path, 'range');
  return Array.from(v);
}
function int(v: unknown, path: string, lo: number, hi: number): number {
  if (v === undefined) err(path, 'missing');
  else if (typeof v !== 'number') err(path, 'type');
  else if (!Number.isInteger(v)) err(path, 'integer');
  else if (v < lo || v > hi) err(path, 'range');
  else return v + 0; // -0 becomes 0
  return lo;
}
function one<T extends string | number>(v: unknown, path: string, ids: readonly T[]): T {
  if (ids.includes(v as T)) return v as T;
  err(path, v === undefined ? 'missing' : 'enum');
  return ids[0];
}
function str(v: unknown, path: string, re: RegExp): string {
  if (typeof v === 'string' && re.test(v)) return v;
  err(path, v === undefined ? 'missing' : 'format');
  return '';
}
function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') err(path, 'type');
  return v === true;
}
/** copies an optional field when it is present */
function opt<T>(out: object, src: Rec, key: string, path: string, f: (v: unknown, p: string) => T): void {
  if (src[key] !== undefined) (out as Rec)[key] = f(src[key], `${path}.${key}`);
}
const oneOf =
  <T extends string | number>(ids: readonly T[]) =>
  (v: unknown, p: string) =>
    one(v, p, ids);
const intIn = (lo: number, hi: number) => (v: unknown, p: string) => int(v, p, lo, hi);
const SIDES = [0, 1, 2, 3] as const;

function faceItem(v: unknown, p: string) {
  const o = rec(v, p, ['k', 't', 'p']);
  if (!o) return null;
  const k = one(o.k, p + '.k', ['w', 'd'] as const);
  return {
    k,
    t: one(o.t, p + '.t', k === 'd' ? (DOOR_IDS as readonly string[]) : (WINDOW_IDS as readonly string[])),
    p: int(o.p, p + '.p', 0, 4 * C),
  };
}
function face(v: unknown, p: string) {
  if (v === null || v === undefined) return null;
  const o = rec(v, p, ['mode', 'finish', 'items']);
  if (!o) return null;
  const out = { mode: one(o.mode, p + '.mode', ['auto', 'blind', 'custom'] as const) };
  opt(out, o, 'finish', p, oneOf(FINISH_IDS));
  opt(out, o, 'items', p, (x, q) => list(x, q, MAX_ITEMS).map((it, i) => faceItem(it, `${q}[${i}]`)));
  return out;
}
function bay(v: unknown, p: string) {
  const o = rec(v, p, ['side', 'pos', 'w', 'd', 'kind', 'pediment']);
  if (!o) return null;
  const out = {
    side: one(o.side, p + '.side', SIDES),
    pos: int(o.pos, p + '.pos', -C, C),
    w: int(o.w, p + '.w', 1, LIMITS.roomSize),
    d: int(o.d, p + '.d', 1, 3),
    kind: one(o.kind, p + '.kind', BAY_KINDS),
  };
  opt(out, o, 'pediment', p, bool);
  return out;
}
function stair(v: unknown, p: string) {
  const o = rec(v, p, ['side', 'run', 'pos', 'dir', 'mat']);
  if (!o) return null;
  const out = {
    side: one(o.side, p + '.side', SIDES),
    run: one(o.run, p + '.run', STAIR_RUNS),
    mat: one(o.mat, p + '.mat', ['wood', 'stone'] as const),
  };
  opt(out, o, 'pos', p, intIn(-C, C));
  opt(out, o, 'dir', p, oneOf([1, -1] as const));
  return out;
}
const ROOM_KEYS = [
  'id',
  'k',
  'x',
  'z',
  'w',
  'd',
  'g',
  'open',
  'to',
  'chamfer',
  'top',
  'finish',
  'bays',
  'faces',
  'stair',
];
function room(v: unknown, p: string) {
  const o = rec(v, p, ROOM_KEYS);
  if (!o) return null;
  const out = {
    id: int(o.id, p + '.id', 1, MAX_ID),
    k: one(o.k, p + '.k', ROOM_KINDS),
    x: int(o.x, p + '.x', -C, C),
    z: int(o.z, p + '.z', -C, C),
    w: int(o.w, p + '.w', 1, LIMITS.roomSize),
    d: int(o.d, p + '.d', 1, LIMITS.roomSize),
  };
  opt(out, o, 'g', p, intIn(0, MAX_ID));
  opt(out, o, 'open', p, (x, q) => {
    const sides = list(x, q, 4).map((s, i) => one(s, `${q}[${i}]`, SIDES));
    if (new Set(sides).size !== sides.length) err(q, 'duplicate');
    return sides;
  });
  opt(out, o, 'to', p, intIn(0, MAX_ID));
  opt(out, o, 'chamfer', p, intIn(0, 15));
  opt(out, o, 'top', p, oneOf(['kirlangic', 'kubbe', 'isiklik'] as const));
  opt(out, o, 'finish', p, oneOf(FINISH_IDS));
  opt(out, o, 'bays', p, (x, q) => list(x, q, MAX_BAYS).map((b, i) => bay(b, `${q}[${i}]`)));
  opt(out, o, 'faces', p, (x, q) => list(x, q, 4).map((f, i) => face(f, `${q}[${i}]`)));
  opt(out, o, 'stair', p, stair);
  return out;
}
function floor(v: unknown, p: string) {
  const o = rec(v, p, ['h', 'finish', 'tint', 'rooms']);
  if (!o) return null;
  const out = {
    h: int(o.h, p + '.h', LIMITS.storeyH[0], LIMITS.storeyH[1]),
    finish: one(o.finish, p + '.finish', FINISH_IDS),
    rooms: [] as unknown[],
  };
  opt(out, o, 'tint', p, oneOf(COLOUR_IDS));
  const ids = new Set<number>();
  let area = 0;
  out.rooms = list(o.rooms, p + '.rooms', LIMITS.roomsPerFloor).map((r, i) => {
    const c = room(r, `${p}.rooms[${i}]`);
    if (!c) return c;
    if (ids.has(c.id)) err(`${p}.rooms[${i}].id`, 'duplicate');
    ids.add(c.id);
    area += c.w * c.d;
    return c;
  });
  if (area > LIMITS.planAreaUnits) err(p + '.rooms', 'area');
  return out;
}
function prop(v: unknown, p: string) {
  const o = rec(v, p, ['k', 'x', 'z', 'r', 'y', 't', 'f']);
  if (!o) return null;
  const out = {
    k: str(o.k, p + '.k', PROP_ID),
    x: int(o.x, p + '.x', -4 * C, 4 * C),
    z: int(o.z, p + '.z', -4 * C, 4 * C),
    r: int(o.r, p + '.r', 0, 23),
  };
  opt(out, o, 'y', p, intIn(0, LIMITS.floors - 1));
  opt(out, o, 't', p, (x, q) => str(x, q, COLOUR));
  opt(out, o, 'f', p, intIn(1, 1));
  return out;
}

function terrace(v: unknown, p: string): unknown {
  const s = rec(v, p, ['x', 'z', 'w', 'd', 'h', 'on', 'top', 'steps']);
  if (!s) return null;
  const out = {
    x: int(s.x, p + '.x', -C, C),
    z: int(s.z, p + '.z', -C, C),
    w: int(s.w, p + '.w', 1, LIMITS.yardSize[1]),
    d: int(s.d, p + '.d', 1, LIMITS.yardSize[1]),
    h: int(s.h, p + '.h', LIMITS.setH[0], LIMITS.setH[1]),
  };
  opt(out, s, 'on', p, intIn(1, LIMITS.floors));
  opt(out, s, 'top', p, oneOf(GROUNDS));
  opt(out, s, 'steps', p, (q, at) =>
    list(q, at, LIMITS.setSteps).map((step, i) => {
      const g = rec(step, `${at}[${i}]`, ['side', 'pos']);
      return (
        g && {
          side: one(g.side, `${at}[${i}].side`, SIDES),
          pos: int(g.pos, `${at}[${i}].pos`, 0, LIMITS.yardSize[1]),
        }
      );
    }),
  );
  return out;
}
const HOUSE_KEYS = [
  'v',
  'rules',
  'name',
  'style',
  'seed',
  'province',
  'floors',
  'roof',
  'yard',
  'props',
  'look',
  'env',
  'gen',
];
function house(input: unknown): unknown {
  const h = rec(input, '', HOUSE_KEYS);
  if (!h) return null;
  if (h.v !== MODEL_VERSION) {
    err('v', 'unsupported_version');
    return null;
  }
  if (Number.isInteger(h.rules) && (h.rules as number) > RULESET) {
    err('rules', 'unsupported_version');
    return null;
  }
  const name = cleanText(h.name, LIMITS.name);
  if (name.code) err('name', h.name === undefined ? 'missing' : name.code);

  const roof = rec(h.roof, 'roof', ['kind', 'cover', 'pitch', 'eave', 'chimneys', 'pediment']);
  const roofOut = roof && {
    kind: one(roof.kind, 'roof.kind', ROOF_KINDS),
    cover: one(roof.cover, 'roof.cover', ROOF_COVERS),
    pitch: int(roof.pitch, 'roof.pitch', LIMITS.pitch[0], LIMITS.pitch[1]),
    eave: int(roof.eave, 'roof.eave', LIMITS.eave[0], LIMITS.eave[1]),
    chimneys: roof.chimneys === 'auto' ? 'auto' : int(roof.chimneys, 'roof.chimneys', 0, MAX_CHIMNEYS),
  };
  if (roof && roofOut) opt(roofOut, roof, 'pediment', 'roof', bool);

  const yard = rec(h.yard, 'yard', ['x', 'z', 'w', 'd', 'wall', 'gate', 'more', 'ground', 'sets', 'lane']);
  const gateAt = (v: unknown, p: string) => {
    const g = rec(v, p, ['side', 'pos', 'kind']);
    return (
      g && {
        side: one(g.side, p + '.side', SIDES),
        pos: int(g.pos, p + '.pos', -2 * C, 2 * C),
        kind: one(g.kind, p + '.kind', GATE_KINDS),
      }
    );
  };
  const yardOut = yard && {
    x: int(yard.x, 'yard.x', -C, C),
    z: int(yard.z, 'yard.z', -C, C),
    w: int(yard.w, 'yard.w', LIMITS.yardSize[0], LIMITS.yardSize[1]),
    d: int(yard.d, 'yard.d', LIMITS.yardSize[0], LIMITS.yardSize[1]),
    wall: one(yard.wall, 'yard.wall', YARD_WALLS),
    gate: gateAt(yard.gate, 'yard.gate'),
    ground: one(yard.ground, 'yard.ground', GROUNDS),
  };
  if (yard && yardOut) {
    opt(yardOut, yard, 'more', 'yard', (v, p) => list(v, p, LIMITS.gates).map((g, i) => gateAt(g, `${p}[${i}]`)));
    opt(yardOut, yard, 'sets', 'yard', (v, p) => list(v, p, LIMITS.sets).map((s, i) => terrace(s, `${p}[${i}]`)));
    opt(yardOut, yard, 'lane', 'yard', oneOf([1, 3] as const));
  }

  const look = rec(h.look, 'look', [
    'window',
    'shutter',
    'streetGround',
    'door',
    'post',
    'rail',
    'bracket',
    'jetty',
    'arch',
    'wood',
  ]);
  const lookOut = look && {
    window: one(look.window, 'look.window', WINDOW_IDS),
    shutter: one(look.shutter, 'look.shutter', SHUTTER_IDS),
    streetGround: one(look.streetGround, 'look.streetGround', STREET_GROUND_IDS),
  };
  if (look && lookOut) {
    opt(lookOut, look, 'door', 'look', oneOf(DOOR_IDS));
    opt(lookOut, look, 'post', 'look', oneOf(POST_IDS));
    opt(lookOut, look, 'rail', 'look', oneOf(RAIL_IDS));
    opt(lookOut, look, 'bracket', 'look', oneOf(BRACKET_IDS));
    opt(lookOut, look, 'jetty', 'look', oneOf(JETTY_IDS));
    opt(lookOut, look, 'arch', 'look', oneOf(ARCH_IDS));
    opt(lookOut, look, 'wood', 'look', oneOf(WOOD_IDS));
  }
  const env = rec(h.env, 'env', ['time', 'season']);

  const out = {
    v: MODEL_VERSION,
    rules: int(h.rules, 'rules', 1, RULESET),
    name: name.text,
    style: one(h.style, 'style', STYLE_IDS),
    seed: int(h.seed, 'seed', -(2 ** 31), 2 ** 32 - 1),
    province: h.province === null ? null : int(h.province, 'province', 1, 81),
    floors: list(h.floors, 'floors', LIMITS.floors, 1).map((f, i) => floor(f, `floors[${i}]`)),
    roof: roofOut,
    yard: yardOut,
    props: list(h.props, 'props', LIMITS.props).map((p, i) => prop(p, `props[${i}]`)),
    look: lookOut,
    env: env && { time: one(env.time, 'env.time', TIME_IDS), season: one(env.season, 'env.season', SEASON_IDS) },
  };
  opt(out, h, 'gen', '', v => {
    const g = rec(v, 'gen', ['plan', 'size', 'plot', 'edited']);
    if (!g) return null;
    const gen = { plan: one(g.plan, 'gen.plan', PLAN_IDS), size: one(g.size, 'gen.size', SIZE_IDS) };
    opt(gen, g, 'plot', 'gen', oneOf(PLOT_IDS));
    opt(gen, g, 'edited', 'gen', bool);
    return gen;
  });
  return out;
}

export function validateHouse(input: unknown): Validation {
  errors = [];
  try {
    measure(input, 0, { n: 0 });
    const out = house(input);
    if (!errors.length && JSON.stringify(out).length > LIMITS.houseChars) err('', 'too_large');
    if (!errors.length) return { ok: true, house: out as House, errors: [] };
  } catch (e) {
    if (!(e instanceof Stop)) errors.push({ path: '', code: 'type' }); // hostile object (throwing getter, proxy)
  }
  return { ok: false, house: null, errors };
}
