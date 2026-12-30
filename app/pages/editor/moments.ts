// The small moments worth a word: things that found each other, a house without a fault, and sending it out.
import { useEffect, useRef } from 'preact/hooks';
import { livingRoom, roomOf } from '../../core/edit.ts';
import { newFinds } from '../../core/finds.ts';
import type { House } from '../../core/model.ts';
import { fitsTheme, placeOfTheme, STOVE_ROOM, stoveRoom } from '../../core/theme.ts';
import { t } from '../../i18n/index.ts';
import { openPublish } from '../../share/index.ts';
import { stage } from '../../stage/control.ts';
import { countOnce } from '../../state/api.ts';
import { draft, house, lastChange, startOf } from '../../state/house.ts';
import { asked, joined } from '../../state/week.ts';
import { play } from '../../ui/sound.ts';
import { dismissToast, toast } from '../../ui/toast.ts';
import { say } from './act.ts';
import { chosen, isBare, isBlank, lookInto, wholeHouse } from './building.ts';
import { hintDone } from './hints.ts';
import { openTab } from './Panel.tsx';
import { groups, reveal, selection, tab } from './ui.ts';

export function sendHouse(): void {
  const h = house.peek();
  if (!h) return;
  if (isBlank(h)) return toast(t('build.firstRoom'));
  hintDone('publish');
  wholeHouse();
  dismissToast();
  openPublish();
}

/** each of them is told once a visit for one house */
const told = new Set<string>();
const once = (what: string) => !told.has(what) && !!told.add(what);

/** the theme this house still misses; null = none was joined, or it fits */
export function missing(h: House) {
  const id = joined();
  return id && !isBlank(h) && !fitsTheme(h, id) ? id : null;
}
/** the room that a theme furnishes: the one with the stove, the chosen one, or where the family sits; the roof comes off */
function openRoom(h: House): void {
  const now = chosen.peek(),
    mine = now && roomOf(h, now.storey, now.id) ? now : null,
    at = stoveRoom(h) ?? mine ?? livingRoom(h, STOVE_ROOM);
  if (at && !(isBare() && mine?.storey === at.storey && mine.id === at.id)) lookInto(h, at);
}
/** opens the card that the theme asks for next */
export function goToTheme(): void {
  const h = house.peek(),
    id = h && missing(h);
  if (!h || !id) return;
  const to = placeOfTheme(h, id);
  selection.value = null;
  groups.value = { ...groups.peek(), [to.tab]: to.group };
  openTab(to.tab);
  if (to.tab === 'kur') openRoom(h);
  reveal.value = to;
}
let answered = 0;
/** somebody wants to take part, here or on the page they came from */
export function useAsked(): void {
  useEffect(() => {
    if (asked.value === answered) return;
    answered = asked.value;
    goToTheme();
  }, [asked.value]);
}

/** says it when a change made by hand brought things together that belong together, or finished the theme */
export function useFinds(h: House): void {
  const last = useRef(h),
    word = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(word.current), []);
  useEffect(() => {
    const before = last.current;
    last.current = h;
    if (lastChange.peek()?.kind !== 'change' || startOf(h) !== startOf(before)) return;
    const id = newFinds(before, h).find(f => once(`${draft.peek()?.id} ${f}`)),
      theme = missing(before) !== null && missing(h) === null && once(`${draft.peek()?.id} theme`);
    if (theme) {
      reveal.value = null;
      countOnce('theme_ok');
    }
    // one step done, the next one opens; not when the visitor has gone elsewhere meanwhile
    else if (
      missing(before) &&
      missing(h) &&
      reveal.peek()?.card &&
      groups.peek()[tab.peek()] === reveal.peek()?.group
    ) {
      if (placeOfTheme(h, missing(h)!).card !== reveal.peek()?.card) goToTheme();
    }
    if (!id && !theme) return;
    // first the thing itself, then the word about it
    word.current = setTimeout(() => {
      const text = [id && t(`find.${id}.oldu`), theme && t('hafta.done')].filter(Boolean).join(' ');
      play('find');
      // the garden is at rest while somebody designs; a find is worth a look
      if (id) stage.viewer.peek()?.glimpse();
      toast(text, theme ? { ms: 8000, action: { label: t('usta.show'), run: sendHouse } } : {});
      say(text);
    }, 700);
  }, [h]);
}

export function hundred(draftId: string): void {
  if (!once(`${draftId} 100`)) return;
  play('tea', 2);
  toast(t('usta.hundred'), { ms: 9000, action: { label: t('usta.show'), run: sendHouse } });
}
