// Arrows on the chosen room or set: pull a side to make it larger, drag the middle to move it. The house follows while the pointer moves.
import { useEffect, useRef, useState } from 'preact/hooks';
import { moveRoom, pullSide, refuses, roomOf } from '../../core/edit.ts';
import { setCm } from '../../core/ground.ts';
import type { House, Rect, Side } from '../../core/model.ts';
import { UNIT } from '../../core/model.ts';
import { placeSet, pullSet, setRefuses, setsOf } from '../../core/sets.ts';
import { t } from '../../i18n/index.ts';
import { stage } from '../../stage/Stage.tsx';
import { house } from '../../state/house.ts';
import { Icon } from '../../ui/Icon.tsx';
import { toast } from '../../ui/toast.ts';
import { apply, buzz, say } from './act.ts';
import { baseOf, boxMark, carry, chosen, chosenSet, metres, refusal, trial, walking } from './building.ts';
import { reveal, selection, tab } from './ui.ts';

const OUT = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;
type Grip = Side | 'move';
const ARROWS: Record<string, readonly [number, number]> = {
  ArrowUp: [0, -1],
  ArrowRight: [1, 0],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
};
const GRIPS: Grip[] = [0, 1, 2, 3, 'move'];

/** what the arrows hold: where it is, and what becomes of it when it is moved or pulled */
interface Hold {
  rect: Rect;
  /** foot and height, m */
  y: number;
  H: number;
  /** height at which the arrows of the sides stand */
  grip: number;
  name: string;
  stage: number;
  move(to: Rect): { house: House | null; no: string };
  pull(side: Side, by: number): { house: House | null; no: string };
}
function holdRoom(h: House, storey: number, id: number): Hold | null {
  const r = roomOf(h, storey, id);
  if (!r) return null;
  const y = baseOf(h, storey);
  return {
    rect: r,
    y,
    H: h.floors[storey].h / 100,
    grip: y + 0.5,
    name: t(`room.${r.k}`),
    stage: 1,
    move(to) {
      const no = refuses(h, storey, r.k, to, [r.id]),
        house = no ? null : moveRoom(h, storey, id, to.x, to.z);
      return { house, no: no ? refusal(no) : t('build.no.room') };
    },
    pull(side, by) {
      const q = pullSide(h, storey, id, side, by);
      return { house: q.house, no: q.no ? refusal(q.no) : '' };
    },
  };
}
function holdSet(h: House, index: number): Hold | null {
  const s = setsOf(h)[index];
  if (!s) return null;
  const H = setCm(h, s) / 100,
    why = (r: Rect) => t(`build.no.${setRefuses(h, r) ?? 'offPlot'}`);
  return {
    rect: s,
    y: 0,
    H,
    grip: H + 0.1,
    name: t('pick.set'),
    stage: 0,
    move: to => ({ house: placeSet(h, index, { x: to.x, z: to.z, w: s.w, d: s.d }), no: why(to) }),
    pull(side, by) {
      const X = side % 2 === 1,
        to = { ...s, w: s.w + (X ? by : 0), d: s.d + (X ? 0 : by) };
      return {
        house: pullSet(h, index, side, by),
        no: t(to.w < 2 || to.d < 2 ? 'build.no.tooSmall' : 'build.no.offPlot'),
      };
    },
  };
}

export function Handles() {
  const at = chosen.value,
    h = trial.value ?? house.value,
    viewer = stage.viewer.value,
    box = useRef<HTMLDivElement>(null);
  const set = chosenSet.value,
    holdOf = (x: House) => (at ? holdRoom(x, at.storey, at.id) : set === null ? null : holdSet(x, set)),
    hold = h && holdOf(h),
    r = hold?.rect;
  // furniture is seen without the arrows of its room over it
  const furnishing = !!at && (selection.value?.kind === 'prop' || reveal.value?.group === 'inside');
  const active = tab.value === 'kur' && !!r && !walking.value && !carry.value && !furnishing;
  const [busy, setBusy] = useState<{ note: string; ok: boolean } | null>(null);

  // the arrows stand in the page, over the picture, and follow the camera without a render
  useEffect(() => {
    if (!active || !viewer || !r || !hold) return;
    const { y, H, grip } = hold,
      cx = (r.x + r.w / 2) * UNIT,
      cz = (r.z + r.d / 2) * UNIT;
    const put = () => {
      for (const el of box.current?.querySelectorAll<HTMLElement>('[data-grip]') ?? []) {
        const g = el.dataset.grip!,
          o = g === 'move' ? null : OUT[Number(g)];
        const p: [number, number, number] = o
          ? [cx + o[0] * ((r.w * UNIT) / 2 + 0.55), grip, cz + o[1] * ((r.d * UNIT) / 2 + 0.55)]
          : [cx, y + H + 0.15, cz];
        const s = viewer.project(p),
          q = o && viewer.project([p[0] + o[0], p[1], p[2] + o[1]]);
        el.style.visibility = s.visible ? '' : 'hidden';
        el.style.translate = `${s.x}px ${s.y}px`;
        if (q) el.style.setProperty('--turn', `${Math.atan2(q.y - s.y, q.x - s.x)}rad`);
      }
      const n = box.current?.querySelector<HTMLElement>('.ed-size'),
        s = viewer.project([cx, set === null ? y + 0.1 : y + H, cz + (r.d * UNIT) / 2 + 0.2]);
      if (n) n.style.translate = `${s.x}px ${s.y}px`;
    };
    put();
    const off = viewer.on('camera', put),
      watch = new ResizeObserver(put);
    if (box.current) watch.observe(box.current);
    return () => {
      off();
      watch.disconnect();
    };
  }, [active, viewer, h, r, at?.storey]);

  if (!active || !r || !hold || !h) return null;
  const size = (q: Rect) => `${metres(q.w)} × ${metres(q.d)} m`;

  const start = (e: PointerEvent & { currentTarget: HTMLElement }, grip: Grip) => {
    const from: House = house.peek()!,
      v = viewer!,
      me = holdOf(from)!,
      y = me.grip,
      p0 = v.ground(e.clientX, e.clientY, y);
    if (!p0 || e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget,
      stop = new AbortController(),
      on = { signal: stop.signal };
    el.setPointerCapture(e.pointerId);
    let last = '',
      good: House | null = null;
    const move = (m: PointerEvent) => {
      const p = v.ground(m.clientX, m.clientY, y);
      if (!p) return;
      const dx = Math.round((p.x - p0.x) / UNIT),
        dz = Math.round((p.z - p0.z) / UNIT),
        key = grip === 'move' ? `${dx},${dz}` : String(dx * OUT[grip][0] + dz * OUT[grip][1]);
      if (key === last) return;
      last = key;
      buzz();
      if (grip === 'move') {
        const to = { ...me.rect, x: me.rect.x + dx, z: me.rect.z + dz },
          q = me.move(to);
        good = q.house ?? good;
        v.highlight(boxMark(to, me.y, me.H), [], !!q.house);
        setBusy({ note: q.house ? size(to) : q.no, ok: !!q.house });
      } else {
        const q = me.pull(grip, Number(key));
        good = q.house ?? good;
        setBusy({ note: q.house ? size(holdOf(q.house)!.rect) : q.no, ok: !!q.house });
      }
      if (good) trial.value = good;
    };
    const end = (keep: boolean) => {
      stop.abort();
      setBusy(null);
      v.highlight(null);
      trial.value = null;
      if (keep && good && good !== from) {
        apply(good, { stage: me.stage });
        say(`${me.name}: ${size(holdOf(good)!.rect)}`);
      }
    };
    el.addEventListener('pointermove', move, on);
    el.addEventListener('pointerup', () => end(true), on);
    el.addEventListener('pointercancel', () => end(false), on);
    addEventListener(
      'keydown',
      k => {
        if (k.key === 'Escape') {
          k.stopImmediatePropagation();
          end(false);
        }
      },
      { ...on, capture: true },
    );
  };
  /** the same with the arrow keys, one step at a time */
  const nudge = (e: KeyboardEvent, grip: Grip) => {
    const by = ARROWS[e.key],
      from = house.peek()!;
    if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const me = holdOf(from)!,
      out = grip === 'move' ? 1 : by[0] * OUT[grip][0] + by[1] * OUT[grip][1];
    if (!out) return;
    const q =
      grip === 'move' ? me.move({ ...me.rect, x: me.rect.x + by[0], z: me.rect.z + by[1] }) : me.pull(grip, out);
    if (!q.house) return toast(q.no);
    apply(q.house, { key: `grip${grip}`, stage: me.stage });
    say(`${me.name}: ${size(holdOf(q.house)!.rect)}`);
  };
  const tips = set === null ? (['build.move', 'build.pull'] as const) : (['build.moveSet', 'build.pullSet'] as const);
  return (
    <div class="ed-grips" ref={box}>
      {GRIPS.map(g => (
        <button
          type="button"
          key={g}
          data-grip={g}
          class={g === 'move' ? 'ed-grip ed-grip-move' : 'ed-grip'}
          aria-label={t(tips[g === 'move' ? 0 : 1])}
          title={t(tips[g === 'move' ? 0 : 1])}
          onPointerDown={e => start(e, g)}
          onKeyDown={e => nudge(e, g)}
        >
          <span>
            <Icon name={g === 'move' ? 'move' : 'pull'} size={20} />
          </span>
        </button>
      ))}
      <output class={busy && !busy.ok ? 'ed-size ed-size-no' : 'ed-size'}>{busy?.note ?? size(r)}</output>
    </div>
  );
}
