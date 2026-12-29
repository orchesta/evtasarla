// The one client of the community server.
import { createApi, type EventName, errorText as textIn } from '../api/client.ts';
import { SOURCES, type Source } from '../api/types.ts';
import { lang } from '../i18n/index.ts';

const SOURCE = 'evtasarla.source',
  COUNTED = 'evtasarla.counted.';
let source: Source | null = null;

export const api = createApi({
  challenge: siteKey => import('../ui/challenge.ts').then(m => m.askPerson(siteKey)),
  source: () => source,
});
/** the sentence for an ApiError code, in the current language */
export const errorText = (code: string): string => textIn(code, lang.value);

const counted = new Set<EventName>();
/** funnel counter: once per visit (tab session) */
export function countOnce(event: EventName): void {
  if (counted.has(event)) return;
  counted.add(event);
  try {
    if (sessionStorage.getItem(COUNTED + event)) return;
    sessionStorage.setItem(COUNTED + event, '1');
  } catch {
    /* storage blocked */
  }
  api.event(event);
}

const sourceOf = (name: string): Source => SOURCES.find(s => s === name.trim().toLowerCase()) ?? 'other';
/**
 * Once at the start, before a page tidies the address: counts the visit and keeps for this tab where it came from.
 * Coming back from another source is a visit of its own, so that its three numbers belong together.
 */
export function arrive(query: string): void {
  const name = new URLSearchParams(query).get('utm_source');
  source = name ? sourceOf(name) : null;
  try {
    const kept = SOURCES.find(s => s === sessionStorage.getItem(SOURCE)) ?? null;
    if (source && source !== kept) {
      for (const k of Object.keys(sessionStorage)) if (k.startsWith(COUNTED)) sessionStorage.removeItem(k);
      sessionStorage.setItem(SOURCE, source);
    }
    source ??= kept;
  } catch {
    /* storage blocked: known until the page is loaded again */
  }
  countOnce('land');
}
