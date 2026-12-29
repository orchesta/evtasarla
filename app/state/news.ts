// What came to the visitor's published houses since they last looked. The counts seen so far stay on this device.
import { signal } from '@preact/signals';
import { ApiError } from '../api/client.ts';
import type { MineItem } from '../api/types.ts';
import { t } from '../i18n/index.ts';
import { go, url } from '../router.tsx';
import { toast } from '../ui/toast.ts';
import { api } from './api.ts';
import { online } from './net.ts';

export interface News {
  id: string;
  name: string;
  teas: number;
  remixes: number;
}
export interface Kept {
  /** teas and remixes that were already told, per house */
  known: Record<string, [number, number]>;
  unread: News[];
}

/** fresh = what this look has found; next also holds what was found earlier and not read yet */
export function compare(kept: Kept, items: MineItem[]): { next: Kept; fresh: News[] } {
  const next: Kept = { known: {}, unread: [] },
    fresh: News[] = [];
  for (const { id, design, hidden } of items) {
    if (!design || hidden) continue;
    const now: [number, number] = [design.rating.count, design.remixes],
      before = kept.known[id] ?? [0, 0],
      old = kept.unread.find(n => n.id === id);
    next.known[id] = now;
    const teas = Math.max(0, now[0] - before[0]),
      remixes = Math.max(0, now[1] - before[1]);
    if (teas || remixes) fresh.push({ id, name: design.name, teas, remixes });
    if (teas || remixes || old)
      next.unread.push({
        id,
        name: design.name,
        teas: teas + (old?.teas ?? 0),
        remixes: remixes + (old?.remixes ?? 0),
      });
  }
  return { next, fresh };
}

const STORE = 'evtasarla.news',
  AGAIN = 10 * 60_000;
function load(): Kept {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? 'null');
    if (v && typeof v.known === 'object' && Array.isArray(v.unread)) return v;
  } catch {
    /* storage blocked or damaged */
  }
  return { known: {}, unread: [] };
}
let kept = load();
/** not read yet */
export const news = signal(kept.unread);
function save(next: Kept): void {
  kept = next;
  news.value = next.unread;
  try {
    localStorage.setItem(STORE, JSON.stringify(next));
  } catch {
    /* storage blocked: told again at the next visit */
  }
}
export const newsRead = (): void => {
  if (kept.unread.length) save({ ...kept, unread: [] });
};
export const forgetNews = (): void => save({ known: {}, unread: [] });

/** "3 yeni çay, 1 yeni uyarlama" */
export const newsText = (n: News): string =>
  [n.teas && t('news.teas', { n: n.teas }), n.remixes && t('news.remixes', { n: n.remixes })]
    .filter(Boolean)
    .join(', ');

let looked = -AGAIN;
/** asks the server, at most every ten minutes and only for somebody who has published a house */
export async function lookForNews(): Promise<void> {
  if (!online.peek() || performance.now() - looked < AGAIN || !api.myHouses().length) return;
  looked = performance.now();
  try {
    const { next, fresh } = compare(kept, await api.mine());
    save(next);
    if (!fresh.length) return;
    const [one] = fresh;
    if (fresh.length > 1)
      toast(t('news.many', { n: fresh.length }), {
        ms: 9000,
        action: { label: t('news.seeAll'), run: () => go(url('my')) },
      });
    else
      toast(t(one.teas ? 'news.tea' : 'news.house', { name: one.name, what: newsText(one) }), {
        ms: 9000,
        action: { label: t('news.see'), run: () => go(url('design', { id: one.id })) },
      });
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
  }
}
