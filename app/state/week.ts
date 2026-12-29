// Taking part in the theme of the week: a wish kept on this device, over on Monday.
import { signal } from '@preact/signals';
import { type ThemeId, themeOf, weekAt } from '../core/theme.ts';

const STORE = 'evtasarla.week';
const now = () => weekAt(Date.now() / 1000);
let kept = 0;
try {
  kept = Number(localStorage.getItem(STORE));
} catch {
  /* storage blocked */
}
const week = signal(kept);
function set(to: number): void {
  week.value = to;
  try {
    if (to) localStorage.setItem(STORE, String(to));
    else localStorage.removeItem(STORE);
  } catch {
    /* storage blocked: known until the page is left */
  }
}

/** the theme the visitor builds for, null = none */
export const joined = (): ThemeId | null => (week.value === now() ? themeOf(week.value) : null);
/** how often somebody asked to be taken to it; the editor listens */
export const asked = signal(0);
export function joinTheme(): void {
  set(now());
  asked.value++;
}
export const leaveTheme = (): void => set(0);
