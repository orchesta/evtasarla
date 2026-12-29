// Tabs, group chips and option cards. Which options exist comes only from core/options.ts.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { OptionGroup, OptionItem } from '../../core/contracts.ts';
import { gatesOf } from '../../core/gates.ts';
import type { GateKind, House } from '../../core/model.ts';
import { OPTIONS } from '../../core/options.ts';
import { type Key, t } from '../../i18n/index.ts';
import { house } from '../../state/house.ts';
import { Icon } from '../../ui/Icon.tsx';
import { Tabs } from '../../ui/Tabs.tsx';
import { add, choose, explain, frameFor, remove } from './act.ts';
import { BuildPanel } from './Build.tsx';
import { leaveBuild, pressCard } from './building.ts';
import { threeHere } from './deal.ts';
import { Trio } from './Trio.tsx';
import { ALL_TABS, type EdTab, groups, panelOpen, pending, reveal, selection, shape, tab, trio } from './ui.ts';

const shown = (id: EdTab, h: House) => OPTIONS.filter(g => g.tab === id && (g.visible?.(h) ?? true));

export function openTab(id: EdTab): void {
  trio.value = null;
  if (id !== 'kur') leaveBuild();
  tab.value = id;
  panelOpen.value = true;
  const h = house.peek();
  if (!h) return;
  const list = shown(id, h);
  frameFor((list.find(g => g.id === groups.peek()[id]) ?? list[0])?.view);
}

export function TabBar() {
  return (
    <Tabs
      class="ed-tabs"
      label={t('editor.sections')}
      panel="ed-options"
      value={tab.value}
      tabs={ALL_TABS.map(id => ({ id, label: t(`cat.${id}`), icon: id }))}
      onChange={id => {
        if (id === tab.peek() && shape.peek() === 'phone' && !trio.peek()) panelOpen.value = !panelOpen.value;
        else {
          selection.value = null;
          openTab(id);
        }
      }}
    />
  );
}

// ------------------------------------------------------------------ the cards of one group
/** items() may try many layouts, so it runs after the change is on screen and only for what is looked at */
const cache = new WeakMap<House, Map<string, OptionItem[]>>();
function useItems(g: OptionGroup, h: House, wanted: boolean): OptionItem[] | null {
  const [, again] = useState(0),
    last = useRef<OptionItem[] | null>(null);
  const got = cache.get(h)?.get(g.id);
  if (got) last.current = got;
  useEffect(() => {
    if (!wanted || got) return;
    let frame = 0;
    const run = () => {
      const map = cache.get(h) ?? new Map<string, OptionItem[]>();
      cache.set(h, map);
      map.set(g.id, g.items(h));
      again(n => n + 1);
    };
    let timer = 0;
    if (last.current) timer = window.setTimeout(run, 280);
    else
      frame = requestAnimationFrame(() => {
        timer = window.setTimeout(run);
      });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [g, h, wanted]);
  return got ?? last.current;
}

const noPicture = new Set<string>();
function Art({ g, item }: { g: OptionGroup; item: OptionItem }) {
  const [failed, setFailed] = useState(false);
  if (item.swatch) return <span class="ed-swatch" style={{ background: item.swatch }} />;
  const src = item.thumb && `/img/opt/${item.thumb}.webp`;
  return (
    <span class="ed-art">
      {!src || failed || noPicture.has(src) ? (
        <Icon name={g.tab} size={32} />
      ) : (
        <img
          src={src}
          alt=""
          width="72"
          height="72"
          loading="lazy"
          decoding="async"
          onError={() => {
            noPicture.add(src);
            setFailed(true);
          }}
        />
      )}
    </span>
  );
}

interface Cards {
  g: OptionGroup;
  items: OptionItem[];
  /** the card somebody is looking for */
  wants?: string;
}
function ChoiceCards({ g, items, value, wants }: Cards & { value: string | null }) {
  const at = Math.max(
    0,
    items.findIndex(i => i.id === value),
  );
  const keys = (e: KeyboardEvent & { currentTarget: HTMLElement }) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]')];
    const from = all.indexOf(document.activeElement as HTMLButtonElement),
      n = all.length;
    const to = {
      ArrowRight: from + 1,
      ArrowDown: from + 1,
      ArrowLeft: from - 1,
      ArrowUp: from - 1,
      Home: 0,
      End: n - 1,
    }[e.key];
    if (to === undefined || from < 0) return;
    e.preventDefault();
    const next = (to + n) % n;
    all[next].focus();
    if (!items[next].off) choose(g, items[next]);
  };
  return (
    <div class="ed-cards" role="radiogroup" aria-label={t(g.title as Key)} onKeyDown={keys}>
      {items.map((item, i) => {
        const on = item.id === value;
        return (
          <button
            type="button"
            role="radio"
            key={item.id}
            class={'ed-card' + (item.swatch ? ' ed-card-colour' : '') + (item.id === wants ? ' ed-wanted' : '')}
            aria-checked={on}
            aria-disabled={item.off ? true : undefined}
            tabIndex={i === at ? 0 : -1}
            onDragStart={e => e.preventDefault()}
            onPointerDown={e => {
              if (g.id === 'gate' && item.id !== 'none')
                pressCard(
                  e,
                  { type: 'gate', id: item.id as Exclude<GateKind, 'none'> },
                  t(item.label as Key),
                  `/img/opt/${item.thumb}.webp`,
                );
            }}
            onClick={() => (item.off ? explain(g, item) : on ? frameFor(g.view) : choose(g, item))}
          >
            <Art g={g} item={item} />
            <span class="ed-name">{t(item.label as Key)}</span>
            {item.off && <span class="visually-hidden">. {t(item.off as Key)}</span>}
            {on && (
              <span class="ed-tick">
                <Icon name="check" size={14} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function CounterCards({ g, items, h, wants }: Cards & { h: House }) {
  return (
    <div class="ed-cards" role="group" aria-label={t(g.title as Key)}>
      {items.map(item => {
        const n = g.count!(h, item.id),
          name = t(item.label as Key);
        return (
          <div class="ed-count" key={item.id}>
            <button
              type="button"
              class={item.id === wants ? 'ed-card ed-carry ed-wanted' : 'ed-card ed-carry'}
              aria-disabled={item.off ? true : undefined}
              onDragStart={e => e.preventDefault()}
              onPointerDown={e => {
                if (!item.off)
                  pressCard(e, { type: 'prop', id: item.id }, name, item.thumb && `/img/opt/${item.thumb}.webp`);
              }}
              aria-label={`${t('prop.add')}: ${name}${n ? `. ${t('editor.count', { name, n })}` : ''}`}
              onClick={() => (item.off ? explain(g, item) : add(g, item))}
            >
              <Art g={g} item={item} />
              <span class="ed-name">{name}</span>
              {n > 0 && (
                <span class="ed-badge num" aria-hidden="true">
                  {n}
                </span>
              )}
            </button>
            {n > 0 && (
              <button
                type="button"
                class="ed-minus"
                aria-label={t('editor.removeOne', { name })}
                onClick={() => remove(g, item)}
              >
                <span>
                  <Icon name="minus" size={18} />
                </span>
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Group({ g, h, wanted }: { g: OptionGroup; h: House; wanted: boolean }) {
  const items = useItems(g, h, wanted),
    box = useRef<HTMLDivElement>(null);
  const wait = pending.value,
    s = selection.value,
    other = g.id === 'gate' && s?.kind === 'gate' && s.index ? gatesOf(h)[s.index]?.kind : undefined;
  const value = wait?.group === g.id ? wait.id : (other ?? g.value?.(h) ?? null);
  // the chosen card is in view when a group opens or the choice is made elsewhere
  const ready = !!items,
    wants = reveal.value?.group === g.id ? reveal.value.card : undefined;
  useLayoutEffect(() => {
    const row = box.current?.firstElementChild as HTMLElement | null;
    const on = row?.querySelector<HTMLElement>(wants ? '.ed-wanted' : '[aria-checked=true]');
    if (!row || !on) return;
    const r = row.getBoundingClientRect(),
      c = on.getBoundingClientRect();
    if (c.left < r.left || c.right > r.right) row.scrollLeft += c.left - r.left - (r.width - c.width) / 2;
  }, [ready, value, reveal.value]);
  return (
    <div ref={box} class={'ed-group' + (items?.[0]?.swatch ? ' ed-group-colour' : '')}>
      {!items ? (
        <div class="ed-cards ed-cards-wait" aria-busy="true">
          {[0, 1, 2, 3].map(i => (
            <span class="ed-card" key={i} />
          ))}
        </div>
      ) : g.kind === 'counter' ? (
        <CounterCards g={g} items={items} h={h} wants={wants} />
      ) : (
        <ChoiceCards g={g} items={items} value={value} wants={wants} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ one group at a time, all of them named above it
export function OneGroup({ h }: { h: House }) {
  if (threeHere(h)) return <Trio />;
  return tab.value === 'kur' ? <BuildPanel h={h} /> : <Choices h={h} />;
}
function Choices({ h }: { h: House }) {
  const id = tab.value,
    list = shown(id, h),
    g = list.find(x => x.id === groups.value[id]) ?? list[0];
  const chips = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = chips.current,
      on = row?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!row || !on) return;
    const r = row.getBoundingClientRect(),
      c = on.getBoundingClientRect();
    if (c.left < r.left || c.right > r.right) row.scrollLeft += c.left - r.left - 16;
  }, [id, g?.id, reveal.value]);
  return (
    <div class="ed-one" id="ed-options" role="tabpanel" aria-labelledby={`ed-options-${id}`}>
      <div class="ed-chips row-scroll" ref={chips} role="group" aria-label={t('editor.groups')}>
        {list.map(x => (
          <button
            type="button"
            class="chip"
            key={x.id}
            aria-pressed={x === g}
            onClick={() => {
              groups.value = { ...groups.peek(), [id]: x.id };
              selection.value = null;
              frameFor(x.view);
            }}
          >
            {t(x.title as Key)}
          </button>
        ))}
      </div>
      {g && <Group key={g.id} g={g} h={h} wanted />}
    </div>
  );
}
