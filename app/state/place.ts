// The province the visitor chose, the house the first screen shows for it, and the list of the 81.
import { signal } from '@preact/signals';
import type { StyleId } from '../core/model.ts';
import provinces from '../data/provinces.json';

export interface Province {
  plate: number;
  name: string;
  style: StyleId;
  evidence: 'studied' | 'thin' | 'assigned';
}
export const PROVINCES = provinces as Province[];
export const provinceOf = (plate: number | null): Province | null => PROVINCES.find(p => p.plate === plate) ?? null;
export const provinceName = (plate: number | null): string => provinceOf(plate)?.name ?? '';

/** lower case without Turkish marks: "Şanlıurfa" and "SANLIURFA" both give "sanliurfa" */
export const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '');
const turkish = new Intl.Collator('tr');
const sorted = [...PROVINCES].sort((a, b) => turkish.compare(a.name, b.name)).map(p => ({ p, key: fold(p.name) }));

export function findProvinces(text: string): Province[] {
  const wanted = fold(text.trim());
  return sorted.filter(x => x.key.includes(wanted)).map(x => x.p);
}

const STORE = 'evtasarla.province';
function load(): number | null {
  try {
    return provinceOf(Number(localStorage.getItem(STORE)))?.plate ?? null;
  } catch {
    return null;
  }
}
export const place = signal<number | null>(load());
export function setPlace(plate: number | null): void {
  place.value = plate;
  try {
    if (plate === null) localStorage.removeItem(STORE);
    else localStorage.setItem(STORE, String(plate));
  } catch {
    /* storage blocked */
  }
}

const SEED = 'evtasarla.home-seed';
/** for a browser that blocks storage: this visit keeps it */
let seed = 0;
function keptSeed(): number {
  try {
    return Number(localStorage.getItem(SEED)) || 0;
  } catch {
    return seed;
  }
}
/** the first screen shows the same house until a province is chosen anew or a house is published */
export function homeSeed(anew = false): number {
  seed = (!anew && keptSeed()) || Math.floor(Math.random() * 2 ** 31) || 1;
  try {
    localStorage.setItem(SEED, String(seed));
  } catch {
    /* storage blocked */
  }
  return seed;
}
