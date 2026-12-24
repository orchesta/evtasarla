// What the visitor is called: the nickname typed last, and the name that stands next to their teas.
import { signal } from '@preact/signals';
import type { Region, TeaName } from '../api/types.ts';
import { REGIONS } from '../api/types.ts';
import { t } from '../i18n/index.ts';
import { api } from './api.ts';
import { place as ownProvince, provinceName } from './place.ts';

const NICK = 'evtasarla.nick',
  SHOWN = 'evtasarla.teaName';

export function savedNick(): string {
  try {
    return localStorage.getItem(NICK) ?? '';
  } catch {
    return '';
  }
}
export function saveNick(nick: string): void {
  try {
    localStorage.setItem(NICK, nick);
  } catch {
    /* storage blocked */
  }
}

/** as the server has it; null = not told yet, 'off' = taken away, by the visitor or by an admin */
type Shown = TeaName | 'off' | null;
function load(): Shown {
  try {
    const v = JSON.parse(localStorage.getItem(SHOWN) ?? 'null');
    if (v === 'off') return v;
    return typeof v?.nick === 'string' && v.nick ? { nick: v.nick, place: v.place ?? null } : null;
  } catch {
    return null;
  }
}
export const teaName = signal<Shown>(load());
export const shownName = (): TeaName | null => (teaName.value === 'off' ? null : teaName.value);
export function setTeaName(name: Shown): void {
  teaName.value = name;
  try {
    if (name) localStorage.setItem(SHOWN, JSON.stringify(name));
    else localStorage.removeItem(SHOWN);
  } catch {
    /* storage blocked */
  }
}
/** Throws the ApiError when the server refuses. */
export async function showTeaName(name: TeaName): Promise<void> {
  setTeaName((await api.showName(name)) ?? 'off');
  if (name.nick) saveNick(name.nick);
}
export const hideTeaName = () => showTeaName({ nick: '', place: null });

/** Whoever has published a house has told their name there: it is used without asking again. */
export const knownFromHouse = () => teaName.value === null && !!savedNick() && api.myHouses().length > 0;
/** After publishing. The place told first stays: the next house may stand somewhere else. */
export async function nameFromHouse(nick: string, province: number | null): Promise<void> {
  const now = teaName.peek();
  if (!nick || now === 'off' || now?.nick === nick) return;
  try {
    await showTeaName({ nick, place: now?.place ?? province?.toString() ?? null });
  } catch {
    /* the next tea tries again */
  }
}
/** After a tea; me = the name the server showed it with. */
export async function nameAfterTea(me: TeaName | null): Promise<void> {
  if (me) setTeaName(me);
  else if (knownFromHouse()) await nameFromHouse(savedNick(), ownProvince.peek());
  else if (shownName()) setTeaName('off'); // an admin took it away: not put back by itself
}

const isRegion = (v: string): v is Region => (REGIONS as readonly string[]).includes(v);
/** "Trabzon", "Karadeniz" or '' */
export const placeName = (place: string | null): string =>
  !place ? '' : isRegion(place) ? t(`region.${place}`) : provinceName(Number(place));
/** "Ayşe (Trabzon)" */
export const withPlace = ({ nick, place }: TeaName): string => {
  const where = placeName(place);
  return where ? `${nick} (${where})` : nick;
};
