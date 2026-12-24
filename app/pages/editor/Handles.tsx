// Arrows on the chosen room: pull a wall to make the room larger, drag the middle to move it. The house follows while the pointer moves.
import { useEffect, useRef, useState } from 'preact/hooks';
import { moveRoom, pullSide, refuses, roomOf } from '../../core/edit.ts';
import type { House, Side } from '../../core/model.ts';
import { UNIT } from '../../core/model.ts';
import { t } from '../../i18n/index.ts';
import { stage } from '../../stage/Stage.tsx';
import { house } from '../../state/house.ts';
import { Icon } from '../../ui/Icon.tsx';
import { toast } from '../../ui/toast.ts';
import { apply, buzz, say } from './act.ts';
import { baseOf, boxMark, carry, chosen, metres, refusal, trial, walking } from './building.ts';
import { tab } from './ui.ts';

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

export function Handles() {
  const at = chosen.value,
    h = trial.value ?? house.value,
    viewer = stage.viewer.value,
    box = useRef<HTMLDivElement>(null);
  const r = h && at ? roomOf(h, at.storey, at.id) : undefined;
  const active = tab.value === 'kur' && !!r && !walking.value && !carry.value;
  const [busy, setBusy] = useState<{ note: string; ok: boolean } | null>(null);

  // the arrows stand in the page, over the picture, and follow the camera without a render
  useEffect(() => {
    if (!active || !viewer || !r || !at || !h) return;
    const y = baseOf(h, at.storey),
      H = h.floors[at.storey].h / 100,
      cx = (r.x + r.w / 2) * UNIT,
      cz = (r.z + r.d / 2) * UNIT;
    const put = () => {
      for (const el of box.current?.querySelectorAll<HTMLElement>('[data-grip]') ?? []) {
        const g = el.dataset.grip!,
          o = g === 'move' ? null : OUT[Number(g)];
        const p: [number, number, number] = o
          ? [cx + o[0] * ((r.w * UNIT) / 2 + 0.55), y + 0.5, cz + o[1] * ((r.d * UNIT) / 2 + 0.55)]
          : [cx, y + H + 0.15, cz];
        const s = viewer.project(p),
          q = o && viewer.project([p[0] + o[0], p[1], p[2] + o[1]]);
        el.style.visibility = s.visible ? '' : 'hidden';
        el.style.translate = `${s.x}px ${s.y}px`;
        if (q) el.style.setProperty('--turn', `${Math.atan2(q.y - s.y, q.x - s.x)}rad`);
      }
      const n = box.current?.querySelector<HTMLElement>('.ed-size'),
        s = viewer.project([cx, y + 0.1, cz + (r.d * UNIT) / 2 + 0.2]);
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

  if (!active || !r || !at || !h) return null;

  const start = (e: PointerEvent & { currentTarget: HTMLElement }, grip: Grip) => {
    const from: House = house.peek()!,
      v = viewer!,
      y = baseOf(from, at.storey) + 0.5,
      p0 = v.ground(e.clientX, e.clientY, y),
      me = roomOf(from, at.storey, at.id)!;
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
        const to = { ...me, x: me.x + dx, z: me.z + dz },
          no = refuses(from, at.storey, me.k, to, [me.id]);
        good = no ? good : moveRoom(from, at.storey, at.id, to.x, to.z);
        v.highlight(boxMark(to, baseOf(from, at.storey), from.floors[at.storey].h / 100), [], !no);
        setBusy({ note: no ? refusal(no) : `${metres(me.w)} × ${metres(me.d)} m`, ok: !no });
      } else {
        const q = pullSide(from, at.storey, at.id, grip, Number(key));
        if (q.house) {
          good = q.house;
          const n = roomOf(q.house, at.storey, at.id)!;
          setBusy({ note: `${metres(n.w)} × ${metres(n.d)} m`, ok: true });
        } else setBusy({ note: refusal(q.no), ok: false });
      }
      if (good) trial.value = good;
    };
    const end = (keep: boolean) => {
      stop.abort();
      setBusy(null);
      v.highlight(null);
      trial.value = null;
      if (keep && good && good !== from) {
        apply(good, { stage: 1 });
        const n = roomOf(good, at.storey, at.id)!;
        say(`${t(`room.${n.k}`)}: ${metres(n.w)} × ${metres(n.d)} m`);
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
    let next: House | null | undefined, no: ReturnType<typeof refuses>;
    if (grip === 'move') {
      const to = { ...r, x: r.x + by[0], z: r.z + by[1] };
      no = refuses(from, at.storey, r.k, to, [r.id]);
      if (!no) next = moveRoom(from, at.storey, at.id, to.x, to.z);
    } else {
      const out = by[0] * OUT[grip][0] + by[1] * OUT[grip][1];
      if (!out) return;
      const q = pullSide(from, at.storey, at.id, grip, out);
      next = q.house;
      no = q.no;
    }
    if (!next) return toast(no ? refusal(no) : t('build.no.room'));
    apply(next, { key: `grip${grip}`, stage: 1 });
    const n = roomOf(next, at.storey, at.id)!;
    say(`${t(`room.${n.k}`)}: ${metres(n.w)} × ${metres(n.d)} m`);
  };
  return (
    <div class="ed-grips" ref={box}>
      {GRIPS.map(g => (
        <button
          type="button"
          key={g}
          data-grip={g}
          class={g === 'move' ? 'ed-grip ed-grip-move' : 'ed-grip'}
          aria-label={t(g === 'move' ? 'build.move' : 'build.pull')}
          title={t(g === 'move' ? 'build.move' : 'build.pull')}
          onPointerDown={e => start(e, g)}
          onKeyDown={e => nudge(e, g)}
        >
          <span>
            <Icon name={g === 'move' ? 'move' : 'pull'} size={20} />
          </span>
        </button>
      ))}
      <output class={busy && !busy.ok ? 'ed-size ed-size-no' : 'ed-size'}>
        {busy?.note ?? `${metres(r.w)} × ${metres(r.d)} m`}
      </output>
    </div>
  );
}
