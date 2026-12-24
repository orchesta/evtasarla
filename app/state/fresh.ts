// New houses made by chance. It remembers what was on screen, so that two houses in a row are never alike.

import type { GenerateOptions } from '../core/contracts.ts';
import { generateOther } from '../core/generate.ts';
import type { House } from '../core/model.ts';
import { type Traits, traits } from '../core/variety.ts';

const KEEP = 4;
let seen: Traits[] = [];
const remember = (h: House) => {
  seen = [...seen, traits(h)].slice(-KEEP);
};

/** `now` = the house on screen, which may have been changed by hand since */
export function newHouse(o: Omit<GenerateOptions, 'seed'> = {}, now?: House | null): House {
  if (now) remember(now);
  const h = generateOther({ ...o, seed: Math.floor(Math.random() * 1e9) }, seen);
  if (!now) remember(h);
  return h;
}
