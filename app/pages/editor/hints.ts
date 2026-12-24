// A few one-time tips, one at a time; doing the thing dismisses them for good on this device.
import { signal } from '@preact/signals';

export type HintId = 'pickCard' | 'rotate' | 'tapHouse' | 'dice' | 'publish';
const ORDER: HintId[] = ['pickCard', 'rotate', 'tapHouse', 'dice', 'publish'];
const STORE = 'evtasarla.hints';

function load(): HintId[] {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '[]');
  } catch {
    return [];
  }
}
const done = signal<HintId[]>(load());
export const hint = () => ORDER.find(id => !done.value.includes(id)) ?? null;
export function hintDone(id: HintId): void {
  if (done.peek().includes(id)) return;
  done.value = [...done.peek(), id];
  try {
    localStorage.setItem(STORE, JSON.stringify(done.peek()));
  } catch {
    /* storage blocked */
  }
}
