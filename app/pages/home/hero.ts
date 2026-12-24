// The house of the first screen and the camera on it. index.html shows photographs of exactly this (tools/pictures/hero.ts),
// so a change here needs new photographs. A fixed pose frames the same on every screen size, which keeps the change to 3D unseen.
import type { CameraPose } from '../../core/contracts.ts';
import type { House } from '../../core/model.ts';
import data from './hero-house.json';

export const HERO = data as unknown as House;
/** the same query as in first.css and in the <picture> of index.html */
export const WIDE = '(orientation: landscape) and (min-width: 560px)';
export const HERO_POSE: Record<'phone' | 'wide', CameraPose> = {
  phone: { az: -34, el: 21, radius: 15.3, target: [10.3, 3.4, 12.3] },
  wide: { az: -34, el: 21, radius: 14.6, target: [10.6, 2.9, 13.2] },
};
