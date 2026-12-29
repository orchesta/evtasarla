// The visitor's own settings, saved on this device.
import { computed, effect, signal } from '@preact/signals';
import type { Level } from '../core/contracts.ts';

export type Motion = 'system' | 'less';
export type QualityChoice = 'auto' | Level;

const STORE = 'evtasarla.settings';
let saved: { motion?: unknown; haptics?: unknown; sound?: unknown; quality?: unknown } = {};
try {
  saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {};
} catch {
  /* storage blocked or damaged */
}

export const motion = signal<Motion>(saved.motion === 'less' ? 'less' : 'system');
export const haptics = signal(saved.haptics !== false);
export const sound = signal(saved.sound !== false);
export const quality = signal<QualityChoice>(
  saved.quality === 'high' || saved.quality === 'mid' || saved.quality === 'low' ? saved.quality : 'auto',
);
/** what the 3D view really draws with; null = it has not started */
export const drawn = signal<Level | null>(null);

const media = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const systemLess = signal(media?.matches ?? false);
media?.addEventListener('change', e => {
  systemLess.value = e.matches;
});
export const lessMotion = computed(() => motion.value === 'less' || systemLess.value);

effect(() => {
  const all = JSON.stringify({
    motion: motion.value,
    haptics: haptics.value,
    sound: sound.value,
    quality: quality.value,
  });
  const root = globalThis.document?.documentElement;
  if (motion.value === 'less') root?.setAttribute('data-motion', 'less');
  else root?.removeAttribute('data-motion');
  try {
    localStorage.setItem(STORE, all);
  } catch {
    /* storage blocked */
  }
});
