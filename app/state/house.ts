// The house in the editor: undo, redo and the drafts on this device (one localStorage entry each).
import { computed, signal } from '@preact/signals';
import type { House, StyleId } from '../core/model.ts';
import { mend, validateHouse } from '../core/validate.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import { suggestName } from './names.ts';

export interface DraftMeta {
  id: string;
  name: string;
  style: StyleId;
  province: number | null;
  saved: number;
  changes: number;
  remixOf?: { id: string; name: string; author: string };
  /** drawn by chance for this visitor, so nobody else has this house */
  random?: true;
  /** design id this draft edits */
  published?: string;
  /** small data URL */
  picture?: string;
}
export interface Change {
  /** same key within 600 ms = one undo step */ key?: string;
  /** which build stage pops */ stage?: number;
  /** text of a toast with an undo button */ toast?: string;
  /** another house altogether: "before and after" begins with it */ fresh?: true;
  /** takes the place of the house on screen without a step of its own to undo */ swap?: true;
}

const PREFIX = 'evtasarla.draft.',
  MAX_DRAFTS = 30,
  MAX_UNDO = 100;

const current = signal<House | null>(null),
  meta = signal<DraftMeta | null>(null);
const past = signal<House[]>([]),
  future = signal<House[]>([]);
export const house = computed(() => current.value);
export const draft = computed(() => meta.value);
export const lastChange = signal<{ stage?: number; kind: 'begin' | 'change' | 'undo' | 'redo' } | null>(null);
export const canUndo = computed(() => past.value.length > 0);
export const canRedo = computed(() => future.value.length > 0);
export const saveState = signal<'saved' | 'saving' | 'failed'>('saved');

/** the house each one began as, for "before and after" */
const starts = new WeakMap<House, House>();
export const startOf = (h: House): House => starts.get(h) ?? h;

// ------------------------------------------------------------------ storage
/** entries that could not be written stay here, so that the visit goes on */
const unsaved = new Map<string, string>();
/** the `saved` time of each entry as this tab last read or wrote it */
const seen = new Map<string, number>();
/** what each text said, so that a save does not read all the other houses again */
const known = new Map<string, { text: string; meta: DraftMeta | null }>();

function textOf(id: string): string | null {
  try {
    return unsaved.get(id) ?? localStorage.getItem(PREFIX + id);
  } catch {
    return null;
  }
}
/** false = only this visit has it */
function store(id: string, text: string): boolean {
  try {
    localStorage.setItem(PREFIX + id, text);
    unsaved.delete(id);
    return true;
  } catch {
    unsaved.set(id, text);
    return false;
  }
}

function metaOf(id: string): DraftMeta | null {
  const text = textOf(id);
  if (text === null) return null;
  let k = known.get(id);
  if (k?.text !== text) known.set(id, (k = { text, meta: read(id)?.meta ?? null }));
  return k.meta;
}

interface Entry {
  meta: DraftMeta;
  house: House;
  first?: House;
}
function read(id: string): Entry | null {
  try {
    const text = textOf(id);
    const entry = JSON.parse(text ?? 'null');
    const h = validateHouse(mend(entry?.house)).house,
      m = entry?.meta;
    if (!h || m?.id !== id || typeof m.saved !== 'number') return null;
    const remix = m.remixOf,
      first = entry.first && validateHouse(mend(entry.first)).house;
    return {
      house: h,
      ...(first ? { first } : {}),
      meta: {
        id,
        name: h.name,
        style: h.style,
        province: h.province,
        saved: m.saved,
        changes: Number(m.changes) || 0,
        ...(remix && typeof remix.id === 'string'
          ? { remixOf: { id: remix.id, name: String(remix.name), author: String(remix.author) } }
          : {}),
        ...(m.random === true ? { random: true as const } : {}),
        ...(typeof m.published === 'string' ? { published: m.published } : {}),
        ...(typeof m.picture === 'string' && m.picture.startsWith('data:image/') ? { picture: m.picture } : {}),
      },
    };
  } catch {
    return null;
  }
}

function scan(): DraftMeta[] {
  const ids = new Set(unsaved.keys());
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith(PREFIX)) ids.add(k.slice(PREFIX.length));
    }
  } catch {
    /* storage blocked */
  }
  return [...ids].flatMap(id => metaOf(id) ?? []).sort((a, b) => b.saved - a.saved);
}
export const drafts = signal<DraftMeta[]>(scan());

function erase(id: string): void {
  unsaved.delete(id);
  known.delete(id);
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    /* storage blocked */
  }
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
let timer: ReturnType<typeof setTimeout> | undefined,
  /** the house itself changed since the last save, not only its picture */
  touched = false;

function save(): void {
  clearTimeout(timer);
  timer = undefined;
  const h = current.value;
  let m = meta.value;
  if (!h || !m) return;
  // another tab wrote this draft since we last saw it: keep both
  const there = metaOf(m.id)?.saved;
  if (there !== undefined && there !== seen.get(m.id)) m = { ...m, id: newId() };
  const saved = touched ? Math.max(Date.now(), m.saved + 1) : m.saved;
  touched = false;
  meta.value = m = { ...m, saved };
  seen.set(m.id, saved);
  const first = startOf(h),
    text = JSON.stringify({ meta: m, house: h, ...(first === h ? {} : { first }) });
  saveState.value = store(m.id, text) ? 'saved' : 'failed';
  let list = scan();
  for (const old of list.slice(MAX_DRAFTS)) if (old.id !== m.id) erase(old.id);
  if (list.length > MAX_DRAFTS) list = scan();
  drafts.value = list;
}
function saveSoon(): void {
  clearTimeout(timer);
  if (saveState.value !== 'failed') saveState.value = 'saving';
  timer = setTimeout(save, 500);
}
const flush = () => {
  if (timer !== undefined) save();
};

globalThis.addEventListener?.('pagehide', flush);
globalThis.document?.addEventListener('visibilitychange', () => {
  if (document.hidden) flush();
});
globalThis.addEventListener?.('storage', (e: StorageEvent) => {
  if (!e.key || e.key.startsWith(PREFIX)) drafts.value = scan();
});

// ------------------------------------------------------------------ the house
function open(h: House, m: DraftMeta, stage?: number): void {
  current.value = h;
  meta.value = m;
  past.value = [];
  future.value = [];
  lastKey = undefined;
  lastChange.value = { kind: 'begin', stage };
}

/** a house without a name gets one */
export function begin(given: House, from: Pick<DraftMeta, 'remixOf' | 'random' | 'published'> = {}): void {
  flush();
  const h = given.name ? given : { ...given, name: suggestName(given) };
  // a house nobody touched is not worth a place among the drafts
  const old = meta.value;
  if (old && !old.changes && !old.published) erase(old.id);
  open(h, { id: newId(), name: h.name, style: h.style, province: h.province, saved: Date.now(), changes: 0, ...from });
  touched = true;
  save();
}

export function resume(id: string): boolean {
  flush();
  const entry = read(id);
  if (!entry) return false;
  seen.set(id, entry.meta.saved);
  if (entry.first) starts.set(entry.house, entry.first);
  open(entry.house, entry.meta);
  return true;
}

let lastKey: string | undefined,
  lastTime = 0;

function set(h: House, kind: 'change' | 'undo' | 'redo', stage?: number, changes = 0): void {
  current.value = h;
  meta.value = {
    ...meta.value!,
    name: h.name,
    style: h.style,
    province: h.province,
    changes: meta.value!.changes + changes,
  };
  lastChange.value = { kind, stage };
  touched = true;
  saveSoon();
}

export function change(next: House, c: Change = {}): void {
  const now = Date.now(),
    h = current.value;
  if (!h || next === h) return;
  const same = past.value.length > 0 && (c.swap || (c.key !== undefined && c.key === lastKey && now - lastTime < 600));
  if (!same) past.value = [...past.value, h].slice(-MAX_UNDO);
  lastKey = c.key;
  lastTime = now;
  future.value = [];
  if (!c.fresh && !starts.has(next)) starts.set(next, startOf(h));
  set(next, 'change', c.stage, 1);
  const before = past.value.at(-1)!;
  if (c.toast) toast(c.toast, { action: { label: t('editor.undo'), run: () => undoTo(before) } });
}

/** back to the house before a certain change, also when others followed it */
function undoTo(before: House): void {
  while (past.value.includes(before)) undo();
}

export function undo(): void {
  const to = past.value.at(-1),
    h = current.value;
  if (!to || !h) return;
  past.value = past.value.slice(0, -1);
  future.value = [...future.value, h];
  lastKey = undefined;
  set(to, 'undo');
}

export function redo(): void {
  const to = future.value.at(-1),
    h = current.value;
  if (!to || !h) return;
  future.value = future.value.slice(0, -1);
  past.value = [...past.value, h];
  lastKey = undefined;
  set(to, 'redo');
}

export function removeDraft(id: string): void {
  if (meta.value?.id === id) {
    clearTimeout(timer);
    timer = undefined;
    current.value = null;
    meta.value = null;
    past.value = [];
    future.value = [];
    lastChange.value = null;
  }
  erase(id);
  drafts.value = scan();
}

/** removes a draft and returns the way to bring it back */
export function takeDraft(id: string): () => void {
  if (meta.value?.id === id) flush();
  const text = textOf(id);
  removeDraft(id);
  return () => {
    if (text === null) return;
    store(id, text);
    drafts.value = scan();
  };
}

export function setPicture(dataUrl: string): void {
  if (!meta.value) return;
  meta.value = { ...meta.value, picture: dataUrl };
  saveSoon();
}

/** the house of this draft is now the design `id` on the server, under `name`; it need not be on screen any more */
export function published(draftId: string, id: string, name: string): void {
  const h = current.value;
  if (h && meta.value?.id === draftId) {
    if (h.name !== name) {
      const next = { ...h, name };
      starts.set(next, startOf(h));
      current.value = next;
    }
    meta.value = { ...meta.value, name, published: id };
    touched = true;
    return save();
  }
  const entry = read(draftId);
  if (!entry) return;
  store(
    draftId,
    JSON.stringify({ ...entry, meta: { ...entry.meta, name, published: id }, house: { ...entry.house, name } }),
  );
  drafts.value = scan();
}

/** the design `id` is gone from the server: the houses it was made from are plain drafts again */
export function unpublished(id: string): void {
  if (meta.value?.published === id) {
    const { published: _, ...rest } = meta.value;
    meta.value = rest;
    save();
  }
  for (const d of drafts.value) {
    const entry = d.published === id ? read(d.id) : null;
    if (!entry) continue;
    const { published: _, ...rest } = entry.meta;
    store(d.id, JSON.stringify({ ...entry, meta: rest }));
  }
  drafts.value = scan();
}
