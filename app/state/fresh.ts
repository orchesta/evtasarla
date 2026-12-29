// New houses made by chance. It remembers what was on screen, so that two houses in a row are never alike.

import type { GenerateOptions } from '../core/contracts.ts';
import { addProp, generateOther } from '../core/generate.ts';
import type { House } from '../core/model.ts';
import { newYear } from '../core/newyear.ts';
import { type Traits, traits } from '../core/variety.ts';

const KEEP = 4;
let seen: Traits[] = [];
const remember = (h: House) => {
  seen = [...seen, traits(h)].slice(-KEEP);
};

/** one house in so many comes with something that no other has */
const RARE = 1 / 20;
/** storks are here in spring and summer */
export const isRare = (h: House) => h.props.some(p => p.k === 'roof_stork_nest');
function withLuck(h: House): House {
  const warm = h.env.season === 'spring' || h.env.season === 'summer';
  return warm && Math.random() < RARE * 1.5 ? (addProp(h, 'roof_stork_nest') ?? h) : h;
}

/** around New Year every other house begins in the snow */
const inSnow = (h: House): House =>
  newYear() && Math.random() < 0.5 ? { ...h, env: { ...h.env, season: 'winter' } } : h;

/** `now` = the house on screen, which may have been changed by hand since; keep = what the new one takes over */
export function newHouse(
  o: Omit<GenerateOptions, 'seed'> = {},
  now?: House | null,
  keep?: Pick<House, 'name' | 'env'>,
): House {
  if (now) remember(now);
  const h = withLuck({ ...inSnow(generateOther({ ...o, seed: Math.floor(Math.random() * 1e9) }, seen)), ...keep });
  if (!now) remember(h);
  return h;
}
