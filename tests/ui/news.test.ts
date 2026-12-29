import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MineItem } from '../../app/api/types.ts';
import { compare, type Kept } from '../../app/state/news.ts';

const item = (id: string, count: number, remixes = 0, more: Partial<MineItem> = {}): MineItem => ({
  id,
  ok: true,
  hidden: false,
  listed: true,
  design: { id, name: `Ev ${id}`, rating: { count, avg: 4 }, remixes } as MineItem['design'],
  ...more,
});
const none: Kept = { known: {}, unread: [] };

describe('news from the own houses', () => {
  it('tells every tea once and keeps it until it is read', () => {
    const first = compare(none, [item('a', 2), item('b', 0)]);
    expect(first.fresh).toEqual([{ id: 'a', name: 'Ev a', teas: 2, remixes: 0 }]);
    const same = compare(first.next, [item('a', 2), item('b', 0)]);
    expect(same.fresh).toEqual([]);
    expect(same.next.unread).toEqual(first.fresh);
    const more = compare(same.next, [item('a', 3, 1), item('b', 0)]);
    expect(more.fresh).toEqual([{ id: 'a', name: 'Ev a', teas: 1, remixes: 1 }]);
    expect(more.next.unread).toEqual([{ id: 'a', name: 'Ev a', teas: 3, remixes: 1 }]);
    const read = compare({ ...more.next, unread: [] }, [item('a', 3, 1)]);
    expect([read.fresh, read.next.unread]).toEqual([[], []]);
  });
  it('says nothing about deleted and hidden houses, nor when a number goes down', () => {
    expect(compare(none, [{ id: 'x', ok: false }, item('y', 4, 0, { hidden: true })]).fresh).toEqual([]);
    expect(compare({ known: { a: [5, 2] }, unread: [] }, [item('a', 4, 1)]).fresh).toEqual([]);
  });
});

describe('taking part in the theme', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 30, 12) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it('ends on Monday and can be left before', async () => {
    const { asked, joined, joinTheme, leaveTheme } = await import('../../app/state/week.ts');
    expect(joined()).toBeNull();
    joinTheme();
    expect([joined(), asked.value]).toEqual(['yilbasi', 1]);
    vi.setSystemTime(Date.UTC(2027, 0, 3, 20, 59));
    expect(joined()).toBe('yilbasi');
    vi.setSystemTime(Date.UTC(2027, 0, 3, 21, 1));
    expect(joined()).toBeNull();
    joinTheme();
    expect(joined()).toBe('kardan');
    leaveTheme();
    expect(joined()).toBeNull();
  });
});
