// "Surprise me": three houses come to the plot one after another, and stay in the panel to choose from.
import { batch } from '@preact/signals';
import type { House } from '../../core/model.ts';
import { t } from '../../i18n/index.ts';
import { stage } from '../../stage/Stage.tsx';
import { countOnce } from '../../state/api.ts';
import { isRare, newHouse } from '../../state/fresh.ts';
import { house } from '../../state/house.ts';
import { play } from '../../ui/sound.ts';
import { toast } from '../../ui/toast.ts';
import { apply, buzz, frameFor, later, say } from './act.ts';
import { hintDone } from './hints.ts';
import { type Guest, panelOpen, rolls, selection, trio } from './ui.ts';

const HOW_MANY = 3;
/** the cards belong to the house on the plot; once that is another one, or was changed, they are over */
export const threeHere = (h: House) => {
  const now = trio.value;
  return !!now && now.guests[now.at]?.house === h;
};

/** the same shape as the cards; twice as many pixels as they are wide on a phone */
const CARD = { width: 288, height: 264, samples: 12, view: 'hero', type: 'image/jpeg', quality: 0.8 } as const;
async function picture(): Promise<string | undefined> {
  try {
    const blob = await stage.viewer.peek()?.picture(CARD);
    return blob && URL.createObjectURL(blob);
  } catch {
    return undefined; // the card shows a drawing instead
  }
}
/** the pictures of the last throw stay until the next one: a card may still be on screen */
let old: string[] = [];

/** puts a house on the plot; all of one throw together are one step to undo */
function place(guests: Guest[], at: number, busy: boolean, first: boolean): void {
  batch(() => {
    trio.value = { guests, at, busy };
    apply(guests[at].house, first ? { fresh: true } : { fresh: true, swap: true });
  });
}

let turn = 0;
export function dice(): void {
  if (!house.peek()) return;
  const mine = ++turn;
  rolls.value++;
  selection.value = null;
  panelOpen.value = true;
  buzz();
  play('dice');
  hintDone('dice');
  say(t('trio.drawing'));
  later(() => void deal(mine));
}

async function deal(mine: number): Promise<void> {
  const h = house.peek();
  if (!h || mine !== turn) return;
  for (const url of old) URL.revokeObjectURL(url);
  old = [];
  frameFor('hero');
  // a throw that was not finished: its houses go without a step of their own
  const again = !!trio.peek()?.busy;
  let guests: Guest[] = [],
    before = h;
  for (let i = 0; i < HOW_MANY; i++) {
    const next = newHouse({ style: h.style, province: h.province }, before, { name: h.name, env: h.env });
    before = next;
    guests = [...guests, { house: next, rare: isRare(next) }];
    place(guests, i, true, i === 0 && !again);
    const seen = await stage.show(next),
      image = seen && house.peek() === next ? await picture() : undefined;
    if (image) old.push(image);
    if (mine !== turn || house.peek() !== next) return;
    guests = guests.map((g, k) => (k === i ? { ...g, picture: image } : g));
    trio.value = { guests, at: i, busy: i < HOW_MANY - 1 };
  }
  void stage.viewer.peek()?.playBuild({ ms: 1200, onStage: s => play('build', s) });
  say(t('trio.title'));
  if (guests.some(g => g.rare)) {
    toast(t('trio.rareToast'));
    play('find');
  }
}

export function pick(at: number): void {
  const now = trio.peek();
  if (!now || now.busy) return;
  buzz();
  if (at === now.at) return keep();
  play('change', 3);
  place(now.guests, at, false, false);
  say(t('trio.pick', { n: at + 1 }));
}
export function keep(): void {
  trio.value = null;
  countOnce('trio_pick');
}
