// Getting about: roof off, the usual views, and walking through the yard and the rooms with keys, mouse or thumb.
import type { ViewId } from '../../core/contracts.ts';
import { t } from '../../i18n/index.ts';
import { stage } from '../../stage/Stage.tsx';
import { IconButton } from '../../ui/Button.tsx';
import { isBare, roofOff, setLevel, walk, walking } from './building.ts';
import { shape } from './ui.ts';

const held = new Set<string>();
const AXIS: Record<string, [number, number, number]> = {
  w: [0, 1, 0],
  s: [0, -1, 0],
  d: [1, 0, 0],
  a: [-1, 0, 0],
  e: [0, 0, 1],
  q: [0, 0, -1],
};
const ARROW: Record<string, string> = { ArrowUp: 'w', ArrowDown: 's', ArrowRight: 'd', ArrowLeft: 'a' };
function steer(): void {
  const sum = [0, 0, 0];
  for (const k of held)
    AXIS[k].forEach((v, i) => {
      sum[i] += v;
    });
  stage.viewer.peek()?.push(sum[0], sum[1], sum[2]);
}
/** W A S D move over the ground, Q and E down and up; while walking the arrows move too and Escape ends it */
export function moveKey(e: KeyboardEvent): boolean {
  if (e.altKey) return false;
  if (e.key === 'Escape' && walking.peek()) {
    walk(false);
    return true;
  }
  const k = (walking.peek() ? ARROW[e.key] : undefined) ?? e.key.toLowerCase();
  if (!AXIS[k]) return false;
  if (!held.has(k)) {
    held.add(k);
    steer();
  }
  return true;
}
export function stopKeys(e: Event): void {
  if (!held.size) return;
  if (e.type === 'blur') held.clear();
  else {
    const key = (e as KeyboardEvent).key;
    held.delete(ARROW[key] ?? key.toLowerCase());
    held.delete(key.toLowerCase());
  }
  steer();
}

export function ViewTools({ small }: { small?: boolean }) {
  const view = (v: ViewId) => {
    if (walking.peek()) walk(false);
    stage.viewer.peek()?.view(v);
  };
  const kind = small ? undefined : ('quiet' as const);
  return (
    <>
      <IconButton
        icon="roofless"
        label={t('view.roofless')}
        title={t('view.roofless')}
        variant={kind}
        aria-pressed={isBare()}
        onClick={() => {
          if (isBare()) {
            roofOff.value = false;
            setLevel(null);
          } else {
            roofOff.value = true;
          }
        }}
      />
      {!small && (
        <IconButton
          icon="view-top"
          label={t('view.top')}
          title={t('view.top')}
          variant="quiet"
          onClick={() => view('top')}
        />
      )}
      {!small && (
        <IconButton
          icon="view-front"
          label={t('view.front')}
          title={t('view.front')}
          variant="quiet"
          onClick={() => view('street')}
        />
      )}
      <IconButton
        icon="walk"
        label={t('view.walk')}
        title={t('view.walk')}
        variant={kind}
        aria-pressed={walking.value}
        onClick={() => walk(!walking.peek())}
      />
    </>
  );
}

/** in reading order: a row with down, ahead and up, below it the other three */
const PAD = [
  ['q', 'chevron-down', 'view.down'],
  ['w', 'pull', 'view.ahead'],
  ['e', 'chevron-down', 'view.up'],
  ['a', 'pull', 'view.left'],
  ['s', 'pull', 'view.backwards'],
  ['d', 'pull', 'view.right'],
] as const;
/** while walking: how it works, and arrows for thumbs */
export function WalkPad() {
  if (!walking.value) return null;
  const hold = (k: string) => ({
    onPointerDown: (e: PointerEvent & { currentTarget: HTMLElement }) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      held.add(k);
      steer();
    },
    onPointerUp: () => {
      held.delete(k);
      steer();
    },
    onPointerCancel: () => {
      held.delete(k);
      steer();
    },
    // the keyboard and screen readers press without a pointer: one step
    onClick: (e: MouseEvent) => {
      if (e.detail) return;
      held.add(k);
      steer();
      setTimeout(() => {
        held.delete(k);
        steer();
      }, 350);
    },
  });
  return (
    <div class="ed-walk">
      <p>{t(shape.value === 'desk' ? 'view.walkKeys' : 'view.walkTouch')}</p>
      <div class="ed-pad">
        {PAD.map(([k, icon, label]) => (
          <IconButton key={k} class={`ed-pad-${k}`} icon={icon} label={t(label)} title={t(label)} {...hold(k)} />
        ))}
      </div>
      <button type="button" class="btn" onClick={() => walk(false)}>
        {t('view.walkEnd')}
      </button>
    </div>
  );
}
