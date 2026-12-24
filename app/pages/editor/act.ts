// What a tap does: one change, said aloud, undoable, and the camera only where it has to move.
import { signal } from '@preact/signals';
import type { OptionGroup, OptionItem, ViewId } from '../../core/contracts.ts';
import { gatesOf, removeGate, setGateAt } from '../../core/gates.ts';
import { generateHouse } from '../../core/generate.ts';
import type { GateKind, House } from '../../core/model.ts';
import { type Key, t } from '../../i18n/index.ts';
import { stage } from '../../stage/Stage.tsx';
import { countOnce } from '../../state/api.ts';
import { type Change, change, house } from '../../state/house.ts';
import { haptics } from '../../state/settings.ts';
import { toast } from '../../ui/toast.ts';
import { hintDone } from './hints.ts';
import { pending, rolls, selection, stageAt } from './ui.ts';

export const live = signal('');
export const say = (text: string) => {
  live.value = live.value === text ? text + '\u00a0' : text;
};
/** after the next paint, so that the tap is answered before any work starts */
export const later = (fn: () => void) => {
  requestAnimationFrame(() => setTimeout(fn));
};
export const buzz = () => {
  if (haptics.value) navigator.vibrate?.(8);
};

export function apply(next: House, c: Change = {}): boolean {
  const h = house.peek();
  if (!h || next === h) return false;
  if (stageAt.peek() !== null) {
    stageAt.value = null;
    stage.viewer.peek()?.showStage(null);
  }
  change(next, c);
  countOnce('first_change');
  hintDone('pickCard');
  return true;
}

/** the next house that arrives builds itself up */
let buildMs = 0;
export const buildNext = (ms: number) => {
  buildMs = ms;
};
export function playPending(): void {
  if (!buildMs || !stage.model.peek()) return;
  void stage.viewer.peek()?.playBuild({ ms: buildMs });
  buildMs = 0;
}

const AZ: Partial<Record<ViewId, number>> = { street: 0, corner: 40, hayat: 20 };
/** moves the camera only when what the group changes would be hard to see from here */
export function frameFor(view: ViewId | undefined): void {
  const v = stage.viewer.peek(),
    model = stage.model.peek();
  if (!v || !model || !view) return;
  const { az, el } = v.pose;
  let to = AZ[view];
  if (view === 'hayat') {
    let x = 0,
      z = 0;
    for (const p of model.picks)
      if ((p.kind === 'post' || p.kind === 'rail') && p.side !== undefined) {
        x += [0, 1, 0, -1][p.side];
        z += [-1, 0, 1, 0][p.side];
      }
    if (x || z) to = (Math.atan2(x, z) * 180) / Math.PI + 18;
  }
  const away = to === undefined ? 0 : Math.abs(((((az - to) % 360) + 540) % 360) - 180);
  // looking straight down (the floor plan leaves the camera there) hides every wall
  const steep = view !== 'top' && view !== 'roof' && el > 55;
  if (steep || away > 80 || (view === 'top' && el < 30) || (view === 'roof' && el < 10) || (view === 'yard' && el < 15))
    v.view(view === 'yard' ? 'hero' : view);
}

const UNDOABLE: Record<string, () => Key> = {
  plan: () => 'editor.rebuilt',
  planMore: () => 'editor.rebuilt',
  size: () => 'editor.rebuilt',
  storeys: () => 'editor.rebuilt',
};

export function choose(g: OptionGroup, item: OptionItem): void {
  pending.value = { group: g.id, id: item.id };
  say(t('live.changed', { group: t(g.title as Key), option: t(item.label as Key) }));
  buzz();
  later(() => {
    const h = house.peek();
    if (!h) return;
    const note =
      g.id === 'style'
        ? t('undo.style', { style: t(item.label as Key) })
        : UNDOABLE[g.id]
          ? t(h.gen?.edited ? 'undo.plan' : UNDOABLE[g.id]())
          : undefined;
    // a further gate that is selected is the one that is meant
    const s = selection.peek(),
      other = g.id === 'gate' && s?.kind === 'gate' && s.index ? gatesOf(h)[s.index] : null;
    apply(
      other
        ? item.id === 'none'
          ? removeGate(h, s!.index!)
          : setGateAt(h, s!.index!, { ...other, kind: item.id as GateKind })
        : g.choose!(h, item.id),
      { key: g.id, stage: g.stage, toast: note },
    );
    pending.value = null;
    frameFor(g.view);
  });
}

export function explain(g: OptionGroup, item: OptionItem): void {
  const fix = item.fix;
  toast(t(item.off as Key), {
    ms: 8000,
    action: fix && {
      label: t(fix.label as Key),
      run: () => {
        const h = house.peek();
        if (h) apply(fix.apply(h), { stage: g.stage });
      },
    },
  });
}

export function add(g: OptionGroup, item: OptionItem): void {
  buzz();
  later(() => {
    const h = house.peek();
    if (!h) return;
    const next = g.add!(h, item.id);
    if (next === h) return toast(t(item.off ? (item.off as Key) : 'prop.blocked'));
    apply(next, { stage: g.stage });
    say(t('editor.count', { name: t(item.label as Key), n: g.count!(next, item.id) }));
    // the ring shows where it landed, and it can be moved right away
    selection.value = { kind: 'prop', storey: next.props.at(-1)!.y ?? 0, index: next.props.length - 1 };
    frameFor(g.view);
  });
}

export function remove(g: OptionGroup, item: OptionItem): void {
  buzz();
  selection.value = null;
  later(() => {
    const h = house.peek();
    if (h && apply(g.remove!(h, item.id), { stage: g.stage }))
      say(t('editor.count', { name: t(item.label as Key), n: g.count!(house.peek()!, item.id) }));
  });
}

export function dice(): void {
  if (!house.peek()) return;
  rolls.value++;
  selection.value = null;
  buzz();
  hintDone('dice');
  later(() => {
    const h = house.peek()!;
    const next = generateHouse({ seed: Math.floor(Math.random() * 1e9), style: h.style, province: h.province });
    buildNext(1200);
    frameFor('hero');
    apply({ ...next, name: h.name, env: h.env }, { toast: t('undo.dice') });
    say(t('undo.dice'));
  });
}
