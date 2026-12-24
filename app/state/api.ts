// The one client of the community server.
import { createApi, type EventName, errorText as textIn } from '../api/client.ts';
import { lang } from '../i18n/index.ts';

export const api = createApi({
  challenge: siteKey => import('../ui/challenge.ts').then(m => m.askPerson(siteKey)),
});
/** the sentence for an ApiError code, in the current language */
export const errorText = (code: string): string => textIn(code, lang.value);

const counted = new Set<EventName>();
/** funnel counter: once per visit (tab session) */
export function countOnce(event: EventName): void {
  if (counted.has(event)) return;
  counted.add(event);
  try {
    if (sessionStorage.getItem('evtasarla.counted.' + event)) return;
    sessionStorage.setItem('evtasarla.counted.' + event, '1');
  } catch {
    /* storage blocked */
  }
  api.event(event);
}
