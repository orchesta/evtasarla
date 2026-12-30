// The "Kur" tab: storeys, sizes, rooms, openings and bays by hand. Cards can be dragged into the picture or tapped.

import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  addStorey,
  canFurnish,
  copyRoom,
  dropStorey,
  extent,
  fitOut,
  pullSide,
  ROOM_MIN,
  ROOM_SIZE,
  removeRoom,
  roomOf,
  setFace,
  setRoomFinish,
  setRoomKind,
  setStoreyHeight,
  setYard,
  stretch,
} from '../../core/edit.ts';
import { floorCm, setCm } from '../../core/ground.ts';
import type { FinishId, Ground, House, RoomKind, Side } from '../../core/model.ts';
import {
  BAY_KINDS,
  DOOR_IDS,
  FINISH_IDS,
  GATE_KINDS,
  GROUNDS,
  isOpen,
  LIMITS,
  ROOM_KINDS,
  WINDOW_IDS,
} from '../../core/model.ts';
import { FURNITURE } from '../../core/options.ts';
import {
  addSteps,
  dropSteps,
  pullSet,
  removeSet,
  roomToSet,
  SET_SIZE,
  setHeight,
  setsOf,
  setTop,
  slope,
  stepsSeen,
} from '../../core/sets.ts';
import { formatNumber, type Key, t } from '../../i18n/index.ts';
import { draft, house } from '../../state/house.ts';
import { Button, IconButton } from '../../ui/Button.tsx';
import { toast } from '../../ui/toast.ts';
import { apply, later, say } from './act.ts';
import {
  type Cargo,
  carry,
  chooseSet,
  chosen,
  chosenSet,
  isBlank,
  level,
  metres,
  pressCard,
  setLevel,
  tapCard,
  trial,
} from './building.ts';
import { startBlank } from './open.ts';
import { reveal, selection } from './ui.ts';

type Part = 'size' | 'room' | 'land' | 'wall' | 'bay' | 'yard' | 'inside' | 'mine' | 'set';
const part = signal<Part>('room');
const FENCES = ['crt_fence_wood_2m', 'crt_fence_wattle_2m'] as const;

// ------------------------------------------------------------------ cards that can be carried
const DOTTED = new Set<RoomKind>(['hayat', 'eyvan', 'teras']);
/** a room drawn as on a plan, all to one scale */
function PlanGlyph({ k }: { k: RoomKind }) {
  const [w, d] = ROOM_SIZE[k],
    s = 4.4,
    x = 32 - (w * s) / 2,
    y = 24 - (d * s) / 2,
    open = DOTTED.has(k);
  return (
    <svg viewBox="0 0 64 48" width="72" height="54" aria-hidden="true">
      <rect
        x={x}
        y={y}
        width={w * s}
        height={d * s}
        fill="currentColor"
        fill-opacity=".14"
        stroke="currentColor"
        stroke-width={open ? 1.6 : 3}
        stroke-dasharray={open ? '1.500 4' : undefined}
        stroke-linecap="round"
      />
      {!open && <path d={`M${32 - 3} ${y + d * s}h7`} stroke="var(--bg-2)" stroke-width="4" />}
    </svg>
  );
}
/** ground that steps up, seen from the side */
function SetGlyph({ n }: { n: number }) {
  const w = 52 / (n + 1),
    top = (k: number) => 40 - k * (n > 1 ? 9 : 14);
  let d = 'M6 40';
  for (let k = 1; k <= n; k++) d += `H${6 + k * w}V${top(k)}`;
  return (
    <svg viewBox="0 0 64 48" width="72" height="54" aria-hidden="true">
      <path d={`${d}H58V44H6Z`} fill="currentColor" fill-opacity=".14" />
      <path d={`${d}H58`} fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" />
    </svg>
  );
}
function CarryCard({
  cargo,
  label,
  note,
  thumb,
  wanted,
}: {
  cargo: Cargo;
  label: string;
  note?: string;
  thumb?: string;
  /** what the theme of the week asks for */
  wanted?: boolean;
}) {
  const src = thumb && `/img/opt/${thumb}.webp`,
    [bad, setBad] = useState(false);
  return (
    <button
      type="button"
      class={wanted ? 'ed-card ed-carry ed-wanted' : 'ed-card ed-carry'}
      onPointerDown={e => pressCard(e, cargo, label, bad ? undefined : src)}
      onDragStart={e => e.preventDefault()}
      onClick={() => tapCard(cargo, label)}
      aria-label={`${t('prop.add')}: ${label}${note ? `, ${note}` : ''}`}
    >
      <span class="ed-art">
        {src && !bad ? (
          <img
            src={src}
            alt=""
            draggable={false}
            width="72"
            height="72"
            loading="lazy"
            decoding="async"
            onError={() => setBad(true)}
          />
        ) : cargo.type === 'room' ? (
          <PlanGlyph k={cargo.id} />
        ) : cargo.type === 'set' ? (
          <SetGlyph n={1} />
        ) : null}
      </span>
      <span class="ed-name">{label}</span>
      {note && <span class="ed-dim num">{note}</span>}
    </button>
  );
}

// ------------------------------------------------------------------ sizes
/** a slider that changes the house while it moves and counts as one step to undo */
function Size({
  label,
  value,
  min,
  max,
  step = 1,
  show,
  make,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  show(v: number): string;
  make(h: House, v: number): House | null;
}) {
  const from = useRef<House | null>(null),
    good = useRef<House | null>(null),
    [draw, setDraw] = useState<number | null>(null);
  const move = (v: number) => {
    const h = (from.current ??= house.peek()!),
      next = make(h, v);
    setDraw(v);
    if (next) {
      good.current = next;
      trial.value = next;
    }
  };
  const done = () => {
    const h = from.current,
      next = good.current;
    from.current = good.current = null;
    const v = draw ?? value;
    setDraw(null);
    trial.value = null;
    if (h && next && next !== h) {
      apply(next, { stage: 1 });
      say(`${label}: ${show(v)}`);
    }
  };
  return (
    <label class="ed-range">
      <span>{label}</span>
      <output class="num">{show(draw ?? value)}</output>
      <input
        type="range"
        min={min}
        max={Math.max(max, value)}
        step={step}
        value={draw ?? value}
        onInput={e => move(Number(e.currentTarget.value))}
        onChange={done}
      />
    </label>
  );
}
function Sizes({ h }: { h: House }) {
  const e = extent(h),
    floors = h.floors.map((_, i) => i).filter(i => level.value === null || i === level.value);
  const cut = (axis: 'x' | 'z') => (x: House, v: number) => {
    // the nearest size at which every room still has a use
    for (let k = v; k <= v + 12; k++) {
      const n = stretch(x, axis, k);
      if (n) return n;
    }
    return null;
  };
  return (
    <div class="ed-form">
      {!e && <p class="ed-say">{t('build.emptySize')}</p>}
      {e && (
        <Size label={t('build.houseW')} value={e.w} min={6} max={48} show={v => `${metres(v)} m`} make={cut('x')} />
      )}
      {e && (
        <Size label={t('build.houseD')} value={e.d} min={6} max={48} show={v => `${metres(v)} m`} make={cut('z')} />
      )}
      {floors.map(i => (
        <Size
          key={i}
          label={t('build.height', { storey: storeyName(i) })}
          value={h.floors[i].h}
          min={200}
          max={450}
          step={10}
          show={v => `${formatNumber(v / 100)} m`}
          make={(x, v) => setStoreyHeight(x, i, v)}
        />
      ))}
      <Size
        label={t('build.plotW')}
        value={h.yard.w}
        min={LIMITS.yardSize[0]}
        max={LIMITS.yardSize[1]}
        show={v => `${metres(v)} m`}
        make={(x, v) => setYard(x, 'x', v)}
      />
      <Size
        label={t('build.plotD')}
        value={h.yard.d}
        min={LIMITS.yardSize[0]}
        max={LIMITS.yardSize[1]}
        show={v => `${metres(v)} m`}
        make={(x, v) => setYard(x, 'z', v)}
      />
    </div>
  );
}

// ------------------------------------------------------------------ the chosen room
export const storeyName = (i: number) => (i ? t('build.storeyN', { n: i }) : t('build.ground'));
function Step({ label, value, less, more }: { label: string; value: string; less(): void; more(): void }) {
  return (
    <div class="ed-step" role="group" aria-label={label}>
      <span>{label}</span>
      <IconButton icon="minus" label={`${t('ui.less')}: ${label}`} variant="quiet" onClick={less} />
      <output class="num">{value}</output>
      <IconButton icon="plus" label={`${t('ui.more')}: ${label}`} variant="quiet" onClick={more} />
    </div>
  );
}
/** fills the room and opens the roof, so that it can be seen */
function furnish(h: House, storey: number, id: number): void {
  const n = fitOut(h, storey, id);
  if (!n) return toast(t('build.no.fitOut'));
  if (level.peek() === null) setLevel(storey);
  apply(n, { stage: 7, toast: t('build.fitted') });
}
function Mine({ h, storey, id }: { h: House; storey: number; id: number }) {
  const r = roomOf(h, storey, id)!,
    s = selection.value,
    side = s?.kind === 'wall' && s.room === id && s.storey === storey ? (s.side as Side) : null;
  const pull = (by: number, a: Side, b: Side) => {
    for (const k of [a, b]) {
      const q = pullSide(h, storey, id, k, by);
      if (q.house) return void apply(q.house, { stage: 1 });
    }
    toast(t(by > 0 ? 'build.no.grow' : 'build.no.tooSmall'));
  };
  const mode = side === null ? null : (r.faces?.[side]?.mode ?? 'auto');
  return (
    <div class="ed-form">
      <label class="ed-pick">
        <span>{t('build.kind')}</span>
        <select
          class="input"
          value={r.k}
          onChange={e => apply(setRoomKind(h, storey, id, e.currentTarget.value as RoomKind), { stage: 1 })}
        >
          {ROOM_KINDS.map(k => (
            <option key={k} value={k}>
              {t(`room.${k}`)}
            </option>
          ))}
        </select>
      </label>
      <Step
        label={t('build.w')}
        value={`${metres(r.w)} m`}
        less={() => r.w > ROOM_MIN && pull(-1, 1, 3)}
        more={() => pull(1, 1, 3)}
      />
      <Step
        label={t('build.d')}
        value={`${metres(r.d)} m`}
        less={() => r.d > ROOM_MIN && pull(-1, 2, 0)}
        more={() => pull(1, 2, 0)}
      />
      {side !== null && !isOpen(r) && (
        <div class="ed-row">
          <Button
            onClick={() => apply(setFace(h, storey, id, side, mode === 'blind' ? 'auto' : 'blind'), { stage: 2 })}
          >
            {t(mode === 'blind' ? 'build.wallOpen' : 'build.wallBlind')}
          </Button>
          {mode === 'custom' && (
            <Button onClick={() => apply(setFace(h, storey, id, side, 'auto'), { stage: 2 })}>
              {t('build.wallAuto')}
            </Button>
          )}
        </div>
      )}
      <div class="ed-row">
        {canFurnish(r.k) && <Button onClick={() => furnish(h, storey, id)}>{t('build.fitOut')}</Button>}
        <Button
          onClick={() => {
            const n = copyRoom(h, storey, id);
            if (!n) return toast(t('build.no.room'));
            apply(n, { stage: 1 });
            chosen.value = { storey, id: n.floors[storey].rooms.at(-1)!.id };
          }}
        >
          {t('build.copy')}
        </Button>
        <Button
          onClick={() => {
            chosen.value = null;
            selection.value = null;
            const n = removeRoom(h, storey, id);
            if ((level.peek() ?? 0) >= n.floors.length) setLevel(null);
            apply(n, { toast: t('undo.delete', { name: t(`room.${r.k}`) }) });
          }}
        >
          {t('build.remove')}
        </Button>
      </div>
      {!storey && (
        <div class="ed-row">
          <Button
            onClick={() => {
              const n = roomToSet(h, id);
              if (!n) return toast(t('build.no.sets'));
              apply(n, { stage: 0, toast: t('build.toEarthDone') });
              chooseSet(setsOf(n).length - 1);
            }}
          >
            {t('build.toEarth')}
          </Button>
        </div>
      )}
      {!isOpen(r) && (
        <fieldset class="ed-mats">
          <legend>{t('build.roomWall')}</legend>
          <button
            type="button"
            class="ed-mat"
            aria-pressed={!r.finish}
            onClick={() => apply(setRoomFinish(h, storey, id, null), { stage: 1 })}
          >
            <span class="ed-mat-same" />
            <span>{t('build.asStorey')}</span>
          </button>
          {FINISH_IDS.filter(f => f !== 'goat_hair').map((f: FinishId) => (
            <button
              type="button"
              class="ed-mat"
              key={f}
              aria-pressed={r.finish === f}
              onClick={() => apply(setRoomFinish(h, storey, id, f), { stage: 1 })}
            >
              <img
                src={`/img/opt/${storey ? 'wallUpper' : 'wallLower'}/${f}.webp`}
                alt=""
                loading="lazy"
                decoding="async"
              />
              <span>{t(`opt.finish.${f}` as Key)}</span>
            </button>
          ))}
        </fieldset>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ the chosen set
function MySet({ h, index }: { h: House; index: number }) {
  const s = setsOf(h)[index],
    cm = setCm(h, s),
    name = t('pick.set');
  const pull = (by: number, a: Side, b: Side) => {
    const n = pullSet(h, index, a, by) ?? pullSet(h, index, b, by);
    if (!n) return toast(t(by > 0 ? 'build.no.grow' : 'build.no.tooSmall'));
    apply(n, { stage: 0 });
  };
  const levels = h.floors.map((_, i) => i + 1).filter(n => n < LIMITS.floors && s.on !== n);
  return (
    <div class="ed-form">
      <Size
        label={t('build.setH')}
        value={cm}
        min={30}
        max={800}
        step={10}
        show={v => `${formatNumber(v / 100)} m`}
        make={(x, v) => setHeight(x, index, v)}
      />
      {s.on ? <p class="ed-say">{t('build.setOn', { storey: storeyName(s.on) })}</p> : null}
      <div class="ed-row">
        {levels.slice(0, 2).map(n => (
          <Button key={n} onClick={() => apply(setHeight(h, index, floorCm(h, n)), { stage: 0 })}>
            {t('build.setTo', { storey: storeyName(n) })}
          </Button>
        ))}
      </div>
      <Step label={t('build.w')} value={`${metres(s.w)} m`} less={() => pull(-1, 1, 3)} more={() => pull(1, 1, 3)} />
      <Step label={t('build.d')} value={`${metres(s.d)} m`} less={() => pull(-1, 2, 0)} more={() => pull(1, 2, 0)} />
      <Step
        label={t('build.steps')}
        value={String(stepsSeen(h, index))}
        less={() => s.steps?.length && apply(dropSteps(h, index), { stage: 0 })}
        more={() => {
          const n = addSteps(h, index);
          if (!n) return toast(t('build.no.steps'));
          apply(n, { stage: 0 });
        }}
      />
      <label class="ed-pick">
        <span>{t('build.setTop')}</span>
        <select
          class="input"
          value={s.top ?? ''}
          onChange={e => apply(setTop(h, index, (e.currentTarget.value || null) as Ground | null), { stage: 0 })}
        >
          <option value="">{t('build.asYard')}</option>
          {GROUNDS.map(k => (
            <option key={k} value={k}>
              {t(`opt.ground.${k}`)}
            </option>
          ))}
        </select>
      </label>
      <div class="ed-row">
        <Button
          onClick={() => {
            selection.value = null;
            apply(removeSet(h, index), { stage: 0, toast: t('undo.delete', { name }) });
          }}
        >
          {t('build.removeSet')}
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the panel
function Level({ h }: { h: House }) {
  const n = h.floors.length,
    pick = (v: string) =>
      later(() => {
        if (v === 'add') {
          const next = addStorey(h);
          if (!next) return toast(t(isBlank(h) ? 'build.firstRoom' : 'build.no.storey'));
          apply(next, { stage: 3, toast: t('build.storeyAdded') });
          setLevel(null);
        } else if (v === 'drop') {
          const next = dropStorey(h);
          setLevel(null);
          if (next) apply(next, { stage: 3, toast: t('undo.delete', { name: storeyName(n - 1) }) });
        } else setLevel(v === 'all' ? null : Number(v));
      });
  return (
    <select
      class="chip ed-level"
      aria-label={t('build.level')}
      value={level.value === null ? 'all' : String(level.value)}
      onChange={e => {
        const v = e.currentTarget.value;
        e.currentTarget.value = level.peek() === null ? 'all' : String(level.peek());
        pick(v);
      }}
    >
      <option value="all">{t('build.whole')}</option>
      {h.floors.map((_, i) => (
        <option key={i} value={i}>
          {storeyName(i)}
        </option>
      ))}
      {n < LIMITS.floors && <option value="add">+ {t('build.addStorey')}</option>}
      {n > 1 && <option value="drop">− {t('build.dropStorey')}</option>}
    </select>
  );
}
export function BuildPanel({ h }: { h: House }) {
  const at = chosen.value,
    has = !!at && !!roomOf(h, at.storey, at.id),
    set = chosenSet.value,
    now = part.value === 'mine' && !has ? 'room' : part.value === 'set' && set === null ? 'land' : part.value;
  // choosing a room in the picture brings up what can be done with it
  useEffect(() => {
    if (has) part.value = 'mine';
  }, [at?.storey, at?.id, has]);
  useEffect(() => {
    if (set !== null) part.value = 'set';
  }, [set]);
  // the theme of the week asks for something to put in this room
  const wants = reveal.value?.group === 'inside' ? reveal.value.card : undefined,
    cards = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (wants) part.value = 'inside';
  }, [reveal.value]);
  useLayoutEffect(() => {
    if (wants && now === 'inside')
      cards.current?.querySelector('.ed-wanted')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [wants, now]);
  const chips: [Part, string][] = [
    ...(has ? [['mine', t(`room.${roomOf(h, at!.storey, at!.id)!.k}`)] as [Part, string]] : []),
    ...(set !== null ? [['set', t('pick.set')] as [Part, string]] : []),
    ['room', t('build.rooms')],
    ['land', t('build.land')],
    ['size', t('build.sizes')],
    ['wall', t('build.openings')],
    ['bay', t('cat.cumba')],
    ['yard', t('build.yard')],
    ['inside', t('build.inside')],
  ];
  return (
    <div class="ed-one ed-build" id="ed-options" role="tabpanel" aria-labelledby="ed-options-kur">
      <div class="ed-chips row-scroll" role="group" aria-label={t('editor.groups')}>
        <Level h={h} />
        {chips.map(([id, label]) => (
          <button
            type="button"
            class="chip"
            key={id}
            aria-pressed={now === id}
            onClick={() => {
              part.value = id;
              if (wants) reveal.value = null;
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div class="ed-group">
        {now === 'size' ? (
          <Sizes h={h} />
        ) : now === 'mine' ? (
          <Mine h={h} storey={at!.storey} id={at!.id} />
        ) : now === 'set' ? (
          <MySet h={h} index={set!} />
        ) : (
          <>
            <p class="ed-say">
              {t(
                now === 'room'
                  ? 'build.sayRoom'
                  : now === 'land'
                    ? 'build.sayLand'
                    : now === 'yard'
                      ? 'build.sayYard'
                      : now === 'inside'
                        ? 'build.sayInside'
                        : 'build.sayWall',
              )}
              {now === 'room' && <span class="ed-keys"> {t('build.sayTurn')}</span>}
            </p>
            <div class="ed-cards" ref={cards}>
              {now === 'room' &&
                ROOM_KINDS.map(k => (
                  <CarryCard
                    key={k}
                    cargo={{ type: 'room', id: k }}
                    label={t(`room.${k}`)}
                    note={`${metres(ROOM_SIZE[k][0])}×${metres(ROOM_SIZE[k][1])}`}
                  />
                ))}
              {now === 'land' && (
                <CarryCard
                  cargo={{ type: 'set', id: 'set' }}
                  label={t('pick.set')}
                  note={`${metres(SET_SIZE[0])}×${metres(SET_SIZE[1])}`}
                />
              )}
              {now === 'land' &&
                ([2, 3] as const).map(n => (
                  <button
                    type="button"
                    class="ed-card"
                    key={n}
                    onClick={() => {
                      const next = slope(h, n);
                      if (!next) return toast(t('build.no.slope'));
                      selection.value = null;
                      apply(next, { stage: 0, toast: t('build.sloped') });
                    }}
                  >
                    <span class="ed-art">
                      <SetGlyph n={n} />
                    </span>
                    <span class="ed-name">{t('build.slope', { n })}</span>
                  </button>
                ))}
              {now === 'wall' &&
                WINDOW_IDS.map(k => (
                  <CarryCard key={k} cargo={{ type: 'w', id: k }} label={t(`opt.window.${k}`)} thumb={`window/${k}`} />
                ))}
              {now === 'wall' &&
                DOOR_IDS.map(k => (
                  <CarryCard key={k} cargo={{ type: 'd', id: k }} label={t(`opt.door.${k}`)} thumb={`door/${k}`} />
                ))}
              {now === 'yard' &&
                GATE_KINDS.map(
                  k =>
                    k !== 'none' && (
                      <CarryCard
                        key={k}
                        cargo={{ type: 'gate', id: k }}
                        label={t(`opt.gate.${k}`)}
                        thumb={`gate/${k}`}
                      />
                    ),
                )}
              {now === 'yard' &&
                FENCES.map(k => (
                  <CarryCard key={k} cargo={{ type: 'prop', id: k }} label={t(`part.${k}`)} thumb={`items/${k}`} />
                ))}
              {now === 'inside' &&
                FURNITURE.map(k => (
                  <CarryCard
                    key={k}
                    cargo={{ type: 'prop', id: k }}
                    label={t(`part.${k}` as Key)}
                    thumb={`inside/${k}`}
                    wanted={k === wants}
                  />
                ))}
              {now === 'bay' &&
                BAY_KINDS.map(k => (
                  <CarryCard key={k} cargo={{ type: 'bay', id: k }} label={t(`opt.bay.${k}`)} thumb={`bay/${k}`} />
                ))}
            </div>
          </>
        )}
        {now === 'inside' && has && canFurnish(roomOf(h, at!.storey, at!.id)!.k) && (
          <div class="ed-form">
            <Button onClick={() => furnish(h, at!.storey, at!.id)}>{t('build.fitOut')}</Button>
          </div>
        )}
        {!isBlank(h) && now === 'room' && (
          <div class="ed-form">
            <Button
              onClick={() => {
                const kept = draft.peek()?.changes;
                startBlank();
                if (kept) toast(t('editor.keptDraft'));
              }}
            >
              {t('build.blank')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
/** what is being carried, under the pointer */
export function Carried() {
  const c = carry.value;
  if (!c) return null;
  return (
    <div
      class={`ed-carried${c.over ? (c.ok ? ' ed-fits' : ' ed-misfits') : ''}`}
      style={{ translate: `${c.x}px ${c.y}px` }}
      role="status"
    >
      {!c.over && c.picture && <img src={c.picture} alt="" width="72" height="54" />}
      <span>{c.name}</span>
      {c.note && <small>{c.note}</small>}
    </div>
  );
}
