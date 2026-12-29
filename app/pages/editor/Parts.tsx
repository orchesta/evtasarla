// The smaller pieces of the screen: the die, the house's name and place, the build stages and the tips.
import { useEffect, useState } from 'preact/hooks';
import type { House } from '../../core/model.ts';
import { LIMITS, STAGES } from '../../core/model.ts';
import { cleanText } from '../../core/validate.ts';
import { t } from '../../i18n/index.ts';
import { stage } from '../../stage/Stage.tsx';
import { change, house } from '../../state/house.ts';
import { provinceOf } from '../../state/place.ts';
import { lessMotion } from '../../state/settings.ts';
import { leaveTheme } from '../../state/week.ts';
import { IconButton } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { play } from '../../ui/sound.ts';
import { toast, toastUp } from '../../ui/toast.ts';
import { carry } from './building.ts';
import { dice } from './deal.ts';
import { hint, hintDone } from './hints.ts';
import { goToTheme, missing } from './moments.ts';
import { rolls, shape, stageAt, tab } from './ui.ts';

const PIPS = [
  [[12, 12]],
  [
    [8, 8],
    [16, 16],
  ],
  [
    [8, 8],
    [12, 12],
    [16, 16],
  ],
  [
    [8, 8],
    [16, 8],
    [8, 16],
    [16, 16],
  ],
  [
    [8, 8],
    [16, 8],
    [12, 12],
    [8, 16],
    [16, 16],
  ],
  [
    [8, 8],
    [16, 8],
    [8, 12],
    [16, 12],
    [8, 16],
    [16, 16],
  ],
];

export function Dice() {
  const n = rolls.value,
    face = PIPS[n ? (n * 7 + 3) % 6 : 4];
  return (
    <button
      type="button"
      class="btn ed-dice"
      aria-label={t('editor.dice')}
      title={t('editor.diceTooltip')}
      onClick={dice}
    >
      <svg
        key={n}
        class={n ? 'ed-die ed-die-roll' : 'ed-die'}
        viewBox="0 0 24 24"
        width="30"
        height="30"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="4.500" fill="none" stroke="currentColor" stroke-width="1.750" />
        {face.map(([x, y]) => (
          <circle key={`${x}.${y}`} cx={x} cy={y} r="1.600" fill="currentColor" />
        ))}
      </svg>
      <span>{t('editor.dice')}</span>
    </button>
  );
}

export function placeLine(h: House): { main: string; note: string | null } {
  const p = provinceOf(h.province),
    style = t(`style.${h.style}`);
  return {
    main: p ? `${p.name} · ${style}` : style,
    note: p?.evidence === 'assigned' && p.style === h.style ? t('province.assigned') : null,
  };
}

export function NameField({ h }: { h: House }) {
  const commit = (input: HTMLInputElement) => {
    const name = input.value.trim().slice(0, LIMITS.name),
      now = house.peek()!;
    if (name.length < LIMITS.nameMin) input.value = now.name;
    else if (cleanText(name, LIMITS.name).code) {
      input.value = now.name;
      toast(t('publish.errPersonal'));
    } else if (name !== now.name) change({ ...now, name }, { key: 'name' });
  };
  return (
    <label class="ed-title">
      <span class="visually-hidden">{t('editor.nameLabel')}</span>
      <input
        value={h.name}
        maxLength={LIMITS.name}
        autocomplete="off"
        spellcheck={false}
        size={Math.max(8, h.name.length)}
        onBlur={e => commit(e.currentTarget)}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.currentTarget.value = house.peek()!.name;
            e.currentTarget.blur();
          }
        }}
      />
      <Icon name="edit" size={18} />
    </label>
  );
}

// ------------------------------------------------------------------ build stages
let runs = 0;
export function replay(): void {
  const v = stage.viewer.peek();
  if (!v) return;
  if (lessMotion.peek()) {
    stageAt.value = null;
    v.showStage(null);
    return;
  }
  v.showStage(null);
  const run = ++runs;
  void v
    .playBuild({
      onStage: s => {
        stageAt.value = s;
        play('build', s);
      },
    })
    .then(() => {
      if (run === runs) stageAt.value = null;
    });
}
const showStage = (s: number) => {
  runs++;
  const to = s >= STAGES - 1 ? null : s;
  stageAt.value = to;
  stage.viewer.peek()?.showStage(to);
};

export function Timeline() {
  const at = stageAt.value;
  useEffect(
    () => () => {
      stageAt.value = null;
      stage.viewer.peek()?.showStage(null);
    },
    [],
  );
  return (
    <div class="ed-timeline" role="group" aria-label={t('editor.timeline')}>
      <IconButton icon="play" label={t('editor.replay')} variant="quiet" onClick={replay} />
      <ol>
        {Array.from({ length: STAGES }, (_, i) => (
          <li key={i} class={at === null || i <= at ? 'ed-built' : ''}>
            <button
              type="button"
              aria-pressed={at === i}
              onClick={() => showStage(at === i ? STAGES : i)}
              onPointerEnter={e => {
                if (e.buttons === 1 && !carry.value) showStage(i);
              }}
              onPointerDown={e => e.currentTarget.releasePointerCapture(e.pointerId)}
            >
              <span class="num" aria-hidden="true">
                {i + 1}
              </span>
              {t(`stage.${i}` as 'stage.0')}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** phones: eight ticks, only while the house builds itself */
export function Ticks() {
  const at = stageAt.value;
  if (at === null) return null;
  return (
    <div class="ed-ticks" aria-hidden="true">
      {Array.from({ length: STAGES }, (_, i) => (
        <span key={i} class={i <= at ? 'ed-built' : ''} />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ tips
export function Tip() {
  const h = house.value,
    theme = h && missing(h),
    id = hint(),
    [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 1600);
    return () => clearTimeout(timer);
  }, []);
  // a message takes the place of the tip, and the house stays where it is
  const away = toastUp.value ? ' ed-tip-away' : '';
  if (theme)
    return (
      <div class={'ed-tip ed-tip-week' + away}>
        <button type="button" onClick={goToTheme}>
          <b>{t(`hafta.${theme}`)}</b> <span>{t(`hafta.${theme}.nasil`)}</span>
        </button>
        <IconButton icon="close" label={t('hafta.leave')} variant="quiet" onClick={leaveTheme} />
      </div>
    );
  if (!ready || !id || !stage.shown.value) return null;
  const text =
    id === 'pickCard' && tab.value === 'kur'
      ? t('build.hintDrag')
      : id === 'rotate' && shape.value === 'desk'
        ? t('hint.rotateMouse')
        : t(`hint.${id}`);
  return (
    <div class={'ed-tip' + away} role="status">
      <p>{text}</p>
      <IconButton icon="close" label={t('hint.gotIt')} variant="quiet" onClick={() => hintDone(id)} />
    </div>
  );
}
