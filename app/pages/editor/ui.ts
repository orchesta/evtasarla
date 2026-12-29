// What the editor screen itself remembers: the open tab and group, the selection, the screen's shape.
import { signal } from '@preact/signals';
import { type PickProxy, TABS, type TabId } from '../../core/contracts.ts';
import type { House } from '../../core/model.ts';

/** building by hand comes before the tabs of ready choices */
export type EdTab = TabId | 'kur';
export const ALL_TABS: readonly EdTab[] = ['kur', ...TABS];

export const tab = signal<EdTab>('cephe');
/** the group shown on phones, per tab */
export const groups = signal<Partial<Record<EdTab, string>>>({ cephe: 'colour' });
export const panelOpen = signal(true);
/** asks the panel to bring a group into view, and in it the card somebody is looking for */
export const reveal = signal<{ group: string; card?: string } | null>(null);
/** a card shows as chosen before its house is built */
export const pending = signal<{ group: string; id: string } | null>(null);
export type Selection = Pick<PickProxy, 'kind' | 'storey' | 'room' | 'side' | 'index'>;
export const selection = signal<Selection | null>(null);
/** counts dice throws, for the die's animation */
export const rolls = signal(0);
/** the houses a throw of the die brought; `at` = the one on the plot, busy = more are on their way */
export interface Guest {
  house: House;
  rare: boolean;
  picture?: string;
}
export const trio = signal<{ guests: Guest[]; at: number; busy: boolean } | null>(null);
/** the stage the build replay or the timeline stands at; null = finished house */
export const stageAt = signal<number | null>(null);

export type Shape = 'phone' | 'land' | 'desk';
/** the window measured in text sizes, so that large text gets the roomier layout; tight = little room for anything but the basics */
function read(): { shape: Shape; tight: boolean } {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const w = innerWidth / rem,
    h = innerHeight / rem;
  const shape: Shape =
    w >= 64 && h > 31.25 ? 'desk' : h <= 31.25 && innerWidth >= 500 && innerWidth > innerHeight ? 'land' : 'phone';
  return { shape, tight: shape === 'phone' ? h < 30 || w < 18 : shape === 'land' && h < 18 };
}
const first = read();
export const shape = signal<Shape>(first.shape);
export const tight = signal(first.tight);
export function measure(): void {
  const now = read();
  shape.value = now.shape;
  tight.value = now.tight;
}
addEventListener('resize', measure);
