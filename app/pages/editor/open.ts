// What the editor opens with, decided by the address; afterwards the address is plain, so a reload keeps the draft.

import { ApiError } from '../../api/client.ts';
import { blankHouse } from '../../core/edit.ts';
import { generateHouse } from '../../core/generate.ts';
import type { ReadyHouse, StyleId } from '../../core/model.ts';
import { STYLE_IDS } from '../../core/model.ts';
import { decodeHouse } from '../../core/share.ts';
import { t, tx } from '../../i18n/index.ts';
import { go, route, url } from '../../router.tsx';
import { api, countOnce, errorText } from '../../state/api.ts';
import { begin, drafts, house, resume } from '../../state/house.ts';
import { suggestName } from '../../state/names.ts';
import { place, provinceOf } from '../../state/place.ts';
import { buildNext } from './act.ts';
import { chosen, openBuild, setLevel } from './building.ts';

export interface OpenError {
  text: string;
  retry: boolean;
}

function fresh(o: { province?: number | null; style?: StyleId }): void {
  const h = generateHouse({ seed: Math.floor(Math.random() * 1e9), ...o });
  buildNext(2200);
  begin(h);
}

/** an empty plot in the tradition of the house on screen */
export function startBlank(): void {
  const from = house.peek() ?? generateHouse({ seed: Math.floor(Math.random() * 1e9), province: place.peek() });
  begin({ ...blankHouse(from), name: suggestName(from), seed: Math.floor(Math.random() * 1e9) });
  chosen.value = null;
  setLevel(null);
  openBuild();
}

export async function readyHouses(): Promise<ReadyHouse[]> {
  return (await import('../../data/houses.json')).default as unknown as ReadyHouse[];
}

export function beginReady(r: ReadyHouse): void {
  buildNext(2200);
  begin({ ...structuredClone(r.house), name: tx(r.title).slice(0, 40) });
}

/** signal: the visitor left the editor, so what arrives late must not replace the house of another page */
export async function openFromAddress(signal: AbortSignal): Promise<OpenError | null> {
  const { query: q, hash } = route.peek();
  const remix = q.get('remix'),
    ready = q.get('ev'),
    kept = q.get('taslak'),
    plate = provinceOf(Number(q.get('il')))?.plate,
    style = STYLE_IDS.find(s => s === q.get('yore'));
  if (hash.startsWith('#d=')) {
    const h = decodeHouse(hash);
    if (!h) return { text: t('state.badLink'), retry: false };
    buildNext(2200);
    begin(h);
  } else if (q.has('bos')) startBlank();
  else if (kept) {
    if (!resume(kept)) return { text: t('state.badLink'), retry: false };
  } else if (remix) {
    try {
      const d = await api.get(remix, { signal });
      if (signal.aborted) return null;
      buildNext(2200);
      begin(d.house, { remixOf: { id: d.id, name: d.name, author: d.author } });
      countOnce('remix_start');
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'server_error';
      return { text: errorText(code), retry: e instanceof ApiError && e.fallback };
    }
  } else if (ready) {
    const list = await readyHouses().catch(() => null);
    if (signal.aborted) return null;
    if (!list) return { text: t('state.loadError'), retry: true };
    const r = list.find(x => x.id === ready);
    if (r) beginReady(r);
    else return { text: t('state.badLink'), retry: false };
  } else if (plate) fresh({ province: plate });
  else if (style) fresh({ style });
  else if (!house.peek() && !drafts.peek().some(d => resume(d.id))) fresh({ province: place.peek() });
  if (location.search.replace(/[?&]lang=\w+/, '') || location.hash) go(url('editor'), { replace: true });
  return null;
}
