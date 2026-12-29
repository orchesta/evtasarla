import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateHouse } from '../../app/core/generate.ts';

const PREFIX = 'evtasarla.draft.';
const stored = new Map<string, string>();
let blocked = false;
const check = () => {
  if (blocked) throw new Error('blocked');
};
const storage = {
  get length() {
    check();
    return stored.size;
  },
  key: (i: number) => {
    check();
    return [...stored.keys()][i] ?? null;
  },
  getItem: (k: string) => {
    check();
    return stored.get(k) ?? null;
  },
  setItem: (k: string, v: string) => {
    check();
    stored.set(k, v);
  },
  removeItem: (k: string) => {
    check();
    stored.delete(k);
  },
};
const keys = () => [...stored.keys()].filter(k => k.startsWith(PREFIX));
const load = () => import('../../app/state/house.ts');
const made = generateHouse({ seed: 7, province: 37 });
const named = (name: string) => ({ ...made, name });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: 1_000_000 });
  vi.stubGlobal('localStorage', storage);
  stored.clear();
  blocked = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('undo and redo', () => {
  it('walks back and forth, and a new change drops the redo steps', async () => {
    const s = await load();
    s.begin(named('a'));
    s.change(named('b'));
    s.change(named('c'));
    s.undo();
    expect(s.house.value!.name).toBe('b');
    expect(s.lastChange.value!.kind).toBe('undo');
    s.redo();
    expect(s.house.value!.name).toBe('c');
    s.undo();
    s.change(named('d'), { stage: 3 });
    expect(s.canRedo.value).toBe(false);
    expect(s.lastChange.value).toEqual({ kind: 'change', stage: 3 });
  });

  it('lets three houses pass by as one step', async () => {
    const s = await load();
    s.begin(named('a'));
    s.change(named('b'), { fresh: true });
    s.change(named('c'), { fresh: true, swap: true });
    s.change(named('d'), { fresh: true, swap: true });
    expect(s.house.value!.name).toBe('d');
    s.undo();
    expect(s.house.value!.name).toBe('a');
    expect(s.canUndo.value).toBe(false);
  });

  it('knows what a house began as, also after a reload; another house begins anew', async () => {
    const s = await load();
    s.begin(named('a'));
    const id = s.draft.value!.id,
      first = () => s.startOf(s.house.value!).name;
    s.change({ ...s.house.value!, seed: 1 });
    s.change({ ...s.house.value!, name: 'a2' });
    s.published(id, 'abc', 'a3');
    expect(first()).toBe('a');
    vi.advanceTimersByTime(500);
    const again = await load();
    again.resume(id);
    expect(again.startOf(again.house.value!)).toEqual(named('a'));
    s.change(named('b'), { fresh: true });
    s.change({ ...s.house.value!, seed: 2 });
    expect(first()).toBe('b');
    s.undo();
    s.undo();
    expect(first()).toBe('a');
  });

  it('joins quick changes with the same key into one step', async () => {
    const s = await load();
    s.begin(named('a'));
    s.change(named('b'), { key: 'k' });
    vi.advanceTimersByTime(500);
    s.change(named('c'), { key: 'k' });
    vi.advanceTimersByTime(700);
    s.change(named('d'), { key: 'k' });
    s.undo();
    expect(s.house.value!.name).toBe('c');
    s.undo();
    expect(s.house.value!.name).toBe('a');
    expect(s.canUndo.value).toBe(false);
  });

  it('keeps 100 steps and ignores the same object', async () => {
    const s = await load();
    s.begin(named('0'));
    s.change(s.house.value!);
    expect(s.canUndo.value).toBe(false);
    for (let i = 1; i <= 105; i++) s.change(named(String(i)));
    let steps = 0;
    while (s.canUndo.value) {
      s.undo();
      steps++;
    }
    expect(steps).toBe(100);
    expect(s.house.value!.name).toBe('5');
  });
});

describe('the undo button of a message', () => {
  it('goes back to the house before that change, also when others followed', async () => {
    const said: (() => void)[] = [];
    vi.doMock('../../app/ui/toast.ts', () => ({
      toast: (_: string, o?: { action?: { run(): void } }) => o?.action && said.push(o.action.run),
    }));
    const s = await load();
    vi.doUnmock('../../app/ui/toast.ts');
    s.begin(named('a'));
    s.change(named('b'), { toast: 'rebuilt' });
    s.change(named('c'));
    said[0]();
    expect(s.house.value!.name).toBe('a');
    // pressed again there is nothing left to take back
    said[0]();
    expect(s.house.value!.name).toBe('a');
    s.redo();
    expect(s.house.value!.name).toBe('b');
  });
});

describe('drafts', () => {
  it('saves after 500 ms and comes back after a new visit', async () => {
    const s = await load();
    s.begin(named('a'));
    s.change(named('b'));
    expect(s.saveState.value).toBe('saving');
    vi.advanceTimersByTime(500);
    expect(s.saveState.value).toBe('saved');
    const id = s.draft.value!.id;
    vi.resetModules();
    const again = await load();
    expect(again.drafts.value.map(d => d.name)).toEqual(['b']);
    expect(again.resume(id)).toBe(true);
    expect(again.house.value).toEqual(named('b'));
  });

  it('remembers after a new visit that a house was drawn by chance', async () => {
    const s = await load();
    s.begin(named('a'), { random: true });
    const id = s.draft.value!.id;
    vi.resetModules();
    const again = await load();
    expect(again.resume(id)).toBe(true);
    expect(again.draft.value).toMatchObject({ random: true, changes: 0 });
    again.begin(named('b'));
    expect(again.draft.value!.random).toBeUndefined();
  });

  it('drops an untouched house when another begins, keeps a changed one', async () => {
    const s = await load();
    s.begin(named('untouched'));
    s.begin(named('kept'));
    s.change(named('kept too'));
    s.begin(named('new'));
    expect(s.drafts.value.map(d => d.name).sort()).toEqual(['kept too', 'new']);
  });

  it('keeps at most 30 and skips damaged entries', async () => {
    stored.set(PREFIX + 'bad', '{oops');
    stored.set(PREFIX + 'foreign', JSON.stringify({ meta: { id: 'foreign', saved: 1 }, house: { a: 1 } }));
    const s = await load();
    expect(s.drafts.value).toEqual([]);
    for (let i = 0; i < 34; i++) {
      s.begin(named('h' + i));
      s.change(named('h' + i));
      vi.advanceTimersByTime(600);
    }
    expect(s.drafts.value.length).toBe(30);
    expect(s.drafts.value[0].name).toBe('h33');
    expect(keys().length).toBe(32);
  });

  it('does not overwrite what another tab wrote', async () => {
    const s = await load();
    s.begin(named('a'));
    const id = s.draft.value!.id,
      theirs = JSON.parse(stored.get(PREFIX + id)!);
    theirs.meta.saved += 5000;
    theirs.house.name = 'theirs';
    stored.set(PREFIX + id, JSON.stringify(theirs));
    s.change(named('mine'));
    vi.advanceTimersByTime(500);
    expect(s.drafts.value.map(d => d.name).sort()).toEqual(['mine', 'theirs']);
  });

  it('goes on when storage throws', async () => {
    blocked = true;
    const s = await load();
    s.begin(named('a'));
    s.change(named('b'));
    vi.advanceTimersByTime(500);
    expect(s.saveState.value).toBe('failed');
    expect(s.drafts.value.map(d => d.name)).toEqual(['b']);
    expect(s.resume(s.draft.value!.id)).toBe(true);
  });

  it('a new picture does not make a draft the latest one', async () => {
    const s = await load();
    s.begin(named('a'));
    const { id, saved } = s.draft.value!;
    vi.advanceTimersByTime(4000);
    s.setPicture('data:image/png;base64,AA');
    vi.advanceTimersByTime(500);
    expect(s.drafts.value.find(d => d.id === id)).toMatchObject({ saved, picture: 'data:image/png;base64,AA' });
  });

  it('a name that is not allowed costs the name, not the house', async () => {
    const s = await load();
    s.begin(named('a'));
    const id = s.draft.value!.id;
    s.change({ ...s.house.value!, name: 'Dede.Co Konak' });
    vi.advanceTimersByTime(500);
    const again = await load();
    expect(again.resume(id)).toBe(true);
    expect(again.house.value!.name).toBe('');
  });

  it('a window beyond the end of its wall costs the window, not the house', async () => {
    const s = await load();
    s.begin(named('a'));
    const id = s.draft.value!.id,
      items = [
        { k: 'w', t: 'giyotin', p: -8 },
        { k: 'w', t: 'giyotin', p: 6 },
      ];
    const broken = structuredClone(s.house.value!);
    broken.floors[0].rooms[0].faces = [{ mode: 'custom', items } as never, null, null, null];
    s.change(broken);
    vi.advanceTimersByTime(500);
    const again = await load();
    expect(again.resume(id)).toBe(true);
    expect(again.house.value!.floors[0].rooms[0].faces![0]!.items).toEqual([items[1]]);
  });

  it('a house without a name gets one', async () => {
    const s = await load();
    s.begin(named(''));
    expect(s.house.value!.name.length).toBeGreaterThan(2);
    expect(s.draft.value!.name).toBe(s.house.value!.name);
  });

  it('marks the draft that was sent, also when another one is open by then', async () => {
    const s = await load();
    s.begin(named('a'));
    s.change({ ...s.house.value!, name: 'a2' });
    const sent = s.draft.value!.id;
    s.begin(named('b'));
    s.published(sent, 'abc', 'Konak');
    expect([s.draft.value!.name, s.draft.value!.published]).toEqual(['b', undefined]);
    expect(s.drafts.value.find(d => d.id === sent)).toMatchObject({ published: 'abc', name: 'Konak' });
  });

  it('a house deleted from the server leaves its drafts behind', async () => {
    const s = await load();
    s.begin(named('a'));
    s.published(s.draft.value!.id, 'abc', 'Konak');
    const first = s.draft.value!.id;
    s.begin(named('b'), { published: 'abc' });
    s.unpublished('abc');
    expect(s.draft.value!.published).toBeUndefined();
    expect(s.drafts.value.map(d => d.published)).toEqual([undefined, undefined]);
    expect(s.resume(first)).toBe(true);
    expect(s.house.value!.name).toBe('Konak');
  });

  it('remembers picture and publication, and removes', async () => {
    const s = await load();
    s.begin(named('a'), { remixOf: { id: 'x', name: 'y', author: 'z' } });
    s.setPicture('data:image/png;base64,AA');
    s.published(s.draft.value!.id, 'abc', 'Konak');
    expect(s.draft.value).toMatchObject({
      published: 'abc',
      name: 'Konak',
      picture: 'data:image/png;base64,AA',
      remixOf: { id: 'x' },
    });
    s.removeDraft(s.draft.value!.id);
    expect(s.house.value).toBeNull();
    expect(keys()).toEqual([]);
  });
});
