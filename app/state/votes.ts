// The visitor's own teas. The server does not tell them back, so they are kept here; a tea poured offline waits in a queue.

import { ApiError } from '../api/client.ts';
import type { Rating } from '../api/types.ts';
import { api } from './api.ts';
import { nameAfterTea } from './me.ts';

const VOTES = 'evtasarla.votes',
  QUEUE = 'evtasarla.queue';
type Map = Record<string, number>;

function read(key: string): Map {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
function write(key: string, id: string, stars: number | null): void {
  const all = read(key);
  if (stars === null) delete all[id];
  else all[id] = stars;
  try {
    localStorage.setItem(key, JSON.stringify(all));
  } catch {
    /* storage blocked */
  }
}

export const myVote = (id: string): number => read(VOTES)[id] ?? 0;

const unreachable = (e: unknown) => e instanceof ApiError && (e.code === 'network' || e.code === 'timeout');

/** The new average, or null when the tea waits for the connection. Throws the ApiError when the server refuses. */
export async function pour(id: string, stars: number): Promise<Rating | null> {
  try {
    const { rating, me } = await api.rate(id, stars);
    write(VOTES, id, stars);
    write(QUEUE, id, null);
    await nameAfterTea(me);
    return rating;
  } catch (e) {
    if (!unreachable(e)) throw e;
    write(VOTES, id, stars);
    write(QUEUE, id, stars);
    return null;
  }
}

/** the server may take it another time */
const later = (e: unknown) => e instanceof ApiError && (e.fallback || e.code === 'busy' || e.code === 'rate_limited');

async function flush(): Promise<void> {
  for (const [id, stars] of Object.entries(read(QUEUE))) {
    try {
      await nameAfterTea((await api.rate(id, stars)).me);
    } catch (e) {
      if (later(e)) return;
      write(VOTES, id, null); // refused for good: the glasses must not look filled
    }
    write(QUEUE, id, null);
  }
}
addEventListener('online', () => void flush());
void flush();
