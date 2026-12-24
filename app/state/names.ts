// Names the site proposes for a house: "Asmalı Muğla Evi" or "Dutlu Konak".
import { type House, LIMITS } from '../core/model.ts';
import { type Key, t } from '../i18n/index.ts';

const PREFIXES = 14;

/** place = the town or region to put into the name; not = the name it must not be again */
export function suggestName(h: House, o: { place?: string; not?: string } = {}): string {
  const size = h.gen?.size ?? (h.floors.length > 2 ? 'l' : 'm');
  let name: string;
  do {
    const prefix = t(`name.prefix.${Math.floor(Math.random() * PREFIXES) + 1}` as Key);
    name = o.place ? t(`name.place.${size}`, { prefix, place: o.place }) : t(`name.kind.${size}`, { prefix });
  } while (name === o.not || name.length > LIMITS.name);
  return name;
}
