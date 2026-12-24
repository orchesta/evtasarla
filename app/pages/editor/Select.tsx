// Tapping the house: highlight, the matching options, and for a single thing move, turn, copy and remove.
import { useEffect, useRef } from 'preact/hooks';
import { addItem, byHandAt, makeSite, PARTS, type Site } from '../../core/check.ts';
import type { PickProxy } from '../../core/contracts.ts';
import { changeBay, layoutOf, moveOpening, removeBay, removeOpening, roomOf } from '../../core/edit.ts';
import { addGate, gateAt, gateHalf, gateNear, gatesOf, removeGate, setGateAt } from '../../core/gates.ts';
import { addProp } from '../../core/generate.ts';
import { bayRect } from '../../core/geo/topology.ts';
import { setCm } from '../../core/ground.ts';
import type { House, Prop } from '../../core/model.ts';
import { LIMITS, PROP_UNIT, UNIT } from '../../core/model.ts';
import { OPTIONS } from '../../core/options.ts';
import { removeSet, setsOf } from '../../core/sets.ts';
import { type Key, t } from '../../i18n/index.ts';
import { stage } from '../../stage/Stage.tsx';
import { house } from '../../state/house.ts';
import { Button, IconButton } from '../../ui/Button.tsx';
import { toast } from '../../ui/toast.ts';
import { apply, buzz, say } from './act.ts';
import { baseOf, boxMark, chosen, gateMark, isBare, openBuild, openingIndex, paneMark, roomAt } from './building.ts';
import { hintDone } from './hints.ts';
import { openTab } from './Panel.tsx';
import { groups, reveal, type Selection, selection, shape, tab } from './ui.ts';

const same = (a: Selection, b: Selection) =>
  a.kind === b.kind &&
  (a.kind === 'prop' || a.kind === 'set'
    ? a.index === b.index
    : a.storey === b.storey && a.room === b.room && a.side === b.side && a.index === b.index);

export function nameOf(s: Selection, h: House): string {
  const p = s.kind === 'prop' ? h.props[s.index!] : null;
  return p ? t(`part.${p.k}` as Key) : t(`pick.${s.kind}`);
}

/** opens the group whose picks hold what was tapped */
function showOptions(s: Selection, h: House): void {
  const match = OPTIONS.filter(g => g.picks?.includes(s.kind) && (g.visible?.(h) ?? true));
  const g =
    s.kind === 'wall'
      ? match.find(x => x.id === (s.storey ? 'wallUpper' : 'wallLower'))
      : s.kind === 'prop'
        ? match.find(x => x.items(h).some(i => i.id === h.props[s.index!]?.k))
        : match[0];
  if (!g) return;
  groups.value = { ...groups.peek(), [g.tab]: g.id };
  openTab(g.tab);
  reveal.value = { group: g.id };
}

/** the house without one prop, ready to be asked whether that prop fits somewhere */
function around(h: House, index: number): Site {
  const site = makeSite(h);
  h.props.forEach((p, i) => {
    if (i !== index && PARTS[p.k]) addItem(site, p);
  });
  return site;
}
const levelsOf = (h: House) => [...new Set([0, ...setsOf(h).map(s => setCm(h, s) / 100)])].sort((a, b) => b - a);
const withProp = (h: House, index: number, p: Prop): House => ({
  ...h,
  props: h.props.map((q, i) => (i === index ? p : q)),
});

function selected(): { h: House; index: number; p: Prop } | null {
  const h = house.peek(),
    s = selection.peek(),
    p = s?.kind === 'prop' ? h?.props[s.index!] : undefined;
  return h && p ? { h, index: s!.index!, p } : null;
}

function shift(dx: number, dz: number, turn: number): void {
  const c = selected();
  if (!c) return;
  const next = byHandAt(around(c.h, c.index), { ...c.p, x: c.p.x + dx, z: c.p.z + dz, r: (c.p.r + turn + 24) % 24 });
  if (!next) return toast(t('build.no.offPlot'));
  apply(withProp(c.h, c.index, next), { key: 'move', stage: 7 });
  if (dx || dz) say(t('live.moved', { name: nameOf(selection.peek()!, c.h), x: dx * PROP_UNIT, z: dz * PROP_UNIT }));
}

function copy(): void {
  const c = selected(),
    g = gate();
  if (g) {
    const pos = gateNear(g.h, g.g.kind, g.g.side, g.g.pos + 2 * gateHalf(g.g.kind)),
      next = pos === null ? null : addGate(g.h, { ...g.g, pos });
    if (!next) return toast(t('build.no.gate'));
    apply(next, { stage: 7 });
    selection.value = { kind: 'gate', storey: 0, side: g.g.side, index: next.yard.more!.length };
    return;
  }
  if (!c) return;
  if (c.h.props.length >= LIMITS.easyProps) return toast(t('option.off.yardFull'));
  // right beside the first one, so that fences, rows and benches can be lined up
  const site = makeSite(c.h),
    a = (c.p.r * Math.PI) / 12,
    [w, , d] = PARTS[c.p.k].size,
    x = Math.cos(a),
    z = -Math.sin(a);
  for (const p of c.h.props) if (PARTS[p.k]) addItem(site, p);
  const beside = [
    [w, 0],
    [-w, 0],
    [0, d],
    [0, -d],
  ].map(([u, v]) =>
    byHandAt(site, {
      ...c.p,
      x: Math.round(c.p.x + (u * x - v * z) / PROP_UNIT),
      z: Math.round(c.p.z + (u * z + v * x) / PROP_UNIT),
    }),
  );
  const one = beside.find(p => p && !p.f) ?? beside.find(p => p),
    next = one ? { ...c.h, props: [...c.h.props, one] } : addProp(c.h, c.p.k);
  if (!next) return toast(t('prop.blocked'));
  apply(next, { stage: 7 });
  selection.value = { kind: 'prop', storey: next.props.at(-1)!.y ?? 0, index: next.props.length - 1 };
}

/** the gate that is selected */
function gate() {
  const h = house.peek(),
    s = selection.peek(),
    g = s?.kind === 'gate' ? h && gatesOf(h)[s.index ?? 0] : null;
  return h && g && g.kind !== 'none' ? { h, g, index: s!.index ?? 0 } : null;
}
const onWall = (s: Selection | null) =>
  s?.kind === 'gate' || s?.kind === 'window' || s?.kind === 'door' || s?.kind === 'cumba';
const canDrop = (s: Selection | null) => onWall(s) || s?.kind === 'set';
/** takes a door, a window or a bay off its wall, or a set off the plot */
function dropOpening(): void {
  const h = house.peek(),
    s = selection.peek();
  if (!h || !s || !canDrop(s)) return;
  const next =
    s.kind === 'set'
      ? removeSet(h, s.index!)
      : s.kind === 'gate'
        ? removeGate(h, s.index ?? 0)
        : s.kind === 'cumba'
          ? removeBay(h, s.storey, s.room!, s.index!)
          : removeOpening(h, openingIndex(h, s.index));
  if (!next) return toast(t('build.no.remove'));
  selection.value = null;
  apply(next, { toast: t('undo.delete', { name: nameOf(s, h) }) });
}

function drop(): void {
  const c = selected();
  if (!c) return dropOpening();
  const name = nameOf(selection.peek()!, c.h);
  selection.value = null;
  apply({ ...c.h, props: c.h.props.filter((_, i) => i !== c.index) }, { toast: t('undo.delete', { name }) });
}

/** arrows move the selected thing as seen on screen, R turns it, Delete removes it */
export function propKey(e: KeyboardEvent): boolean {
  if (e.key === 'Escape' && selection.peek()) {
    selection.value = null;
    return true;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && canDrop(selection.peek())) {
    dropOpening();
    return true;
  }
  if (!selected() || e.ctrlKey || e.metaKey || e.altKey) return false;
  const a = (Math.round((stage.viewer.peek()?.pose.az ?? 0) / 90) * Math.PI) / 2,
    c = Math.round(Math.cos(a)),
    s = Math.round(Math.sin(a));
  const move: Record<string, [number, number]> = {
    ArrowRight: [c, -s],
    ArrowLeft: [-c, s],
    ArrowUp: [-s, -c],
    ArrowDown: [s, c],
  };
  if (move[e.key]) shift(...move[e.key], 0);
  else if (e.key === 'r' || e.key === 'R') shift(0, 0, e.shiftKey ? -1 : 1);
  else if (e.key === 'Delete' || e.key === 'Backspace') drop();
  else return false;
  return true;
}

const OUT = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
/** the top of a set, its walls and its steps light up together */
function wholeSet(picks: readonly PickProxy[], s: Selection): PickProxy | undefined {
  const parts = picks.filter(p => same(p, s));
  if (parts.length < 2) return parts[0];
  const tris = new Float32Array(parts.reduce((n, p) => n + p.tris.length, 0));
  let at = 0;
  for (const p of parts) {
    tris.set(p.tris, at);
    at += p.tris.length;
  }
  const edge = (end: 'min' | 'max', of: (...v: number[]) => number) =>
    [0, 1, 2].map(i => of(...parts.map(p => p.box[end][i]))) as [number, number, number];
  return { ...parts[0], tris, box: { min: edge('min', Math.min), max: edge('max', Math.max) } };
}
/** an opening's pick lies flat on the wall, behind its joinery: the mark is drawn a little in front of both */
function proud(p: PickProxy): PickProxy {
  if ((p.kind !== 'window' && p.kind !== 'door') || p.side === undefined) return p;
  const [x, z] = OUT[p.side];
  return { ...p, tris: p.tris.map((v, i) => v + (i % 3 === 0 ? x : i % 3 === 2 ? z : 0) * 0.14) };
}

interface Slide {
  step(along: number, dx: number, dz: number): PickProxy | null;
  next(): House | null;
}
/** moving a door, a window or a bay along its wall */
function slideOf(h: House, s: Selection): Slide | null {
  const y = baseOf(h, s.storey),
    out = s.side === 1 || s.side === 2 ? 0.18 : -0.18;
  let found: House | null = null;
  if (s.kind === 'gate') {
    // a gate may go round the corner to another side of the plot
    const i = s.index ?? 0,
      g = gatesOf(h)[i],
      Y = h.yard;
    if (!g || g.kind === 'none') return null;
    const x = (g.side % 2 ? (g.side === 1 ? Y.x + Y.w : Y.x) : Y.x + g.pos) * UNIT,
      z = (g.side % 2 ? Y.z + g.pos : g.side ? Y.z + Y.d : Y.z) * UNIT;
    return {
      next: () => found,
      step(_, dx, dz) {
        const to = gateAt(h, g.kind, x + dx, z + dz, i).gate;
        found = to && setGateAt(h, i, to);
        return to && gateMark(h, to);
      },
    };
  }
  if (s.kind === 'cumba') {
    const b = roomOf(h, s.storey, s.room!)?.bays?.[s.index!];
    if (!b) return null;
    return {
      next: () => found,
      step(along) {
        found = changeBay(h, s.storey, s.room!, s.index!, { pos: b.pos + Math.round(along / UNIT) });
        const r = roomOf(found ?? h, s.storey, s.room!)!;
        return boxMark(bayRect(r, r.bays![s.index!]), y, h.floors[s.storey].h / 100);
      },
    };
  }
  const at = openingIndex(h, s.index),
    o = layoutOf(h).openings[at];
  if (!o) return null;
  return {
    next: () => found,
    step(along) {
      const u = o.c + Math.round(along / PROP_UNIT) * PROP_UNIT;
      found = moveOpening(h, at, u);
      return paneMark(o.axis, o.line, out, u - o.w / 2, u + o.w / 2, y + o.sill, y + o.top);
    },
  };
}

/** ties the viewer to the selection: taps, the highlight and dragging */
export function useSelection(): void {
  const viewer = stage.viewer.value,
    model = stage.model.value,
    s = selection.value,
    building = tab.value === 'kur';
  const seen = useRef(model);

  useEffect(() => {
    if (!viewer) return;
    let drag: {
        site: Site;
        h: House;
        index: number;
        p: Prop;
        x: number;
        z: number;
        ok: boolean;
        to: Prop | null;
        /** heights of the ground, m, highest first; empty = all of it is level */
        levels: number[];
      } | null = null,
      slide: (Slide & { side: number; last: string }) | null = null;
    const tap = viewer.on('tap', ({ pick, x, y }) => {
      const h = house.peek();
      if (h && tab.peek() === 'kur' && pick?.kind !== 'prop' && pick?.kind !== 'gate' && pick?.kind !== 'set') {
        // building: a tap means the room, on its floor as well as on its walls
        const inside = isBare() && (!pick || pick.kind === 'ground') ? roomAt(h, x, y) : null,
          r = pick?.room ? { storey: pick.storey, id: pick.room } : inside;
        chosen.value = r;
        selection.value =
          pick?.room && r
            ? { kind: pick.kind, storey: pick.storey, room: pick.room, side: pick.side, index: pick.index }
            : null;
        hintDone('tapHouse');
        buzz();
        if (r) say(t('live.selected', { name: t(`room.${roomOf(h, r.storey, r.id)!.k}`) }));
        return;
      }
      if (!pick || !h) {
        selection.value = null;
        return;
      }
      const { kind, storey, room, side, index } = pick;
      if (kind === 'set') chosen.value = null;
      selection.value = { kind, storey, room, side, index };
      buzz();
      hintDone('tapHouse');
      showOptions(selection.value, h);
      say(t('live.selected', { name: nameOf(selection.value, h) }));
    });
    const grab = viewer.on('grab', ({ phase, dx, dz, over }) => {
      const s = selection.peek(),
        whole = house.peek();
      if (phase === 'start' && whole && onWall(s)) {
        const q = slideOf(whole, s!);
        slide = q && { ...q, side: s!.side ?? 0, last: '' };
        return;
      }
      if (slide) {
        const q = slide;
        if (phase === 'move') {
          const along = q.side % 2 ? dz : dx,
            key = `${dx.toFixed(1)},${dz.toFixed(1)}`;
          if (key === q.last) return;
          q.last = key;
          const mark = q.step(along, dx, dz);
          if (mark) viewer.highlight(mark, [], !!q.next());
          return;
        }
        slide = null;
        const next = q.next();
        if (phase === 'end' && next) {
          selection.value = null;
          apply(next, { stage: s?.kind === 'gate' ? 7 : s?.kind === 'cumba' ? 6 : 2 });
        } else {
          selection.value = s && { ...s };
          if (phase === 'end') toast(t('build.no.wall'));
        }
        return;
      }
      if (phase === 'start') {
        const c = selected();
        drag = c && {
          site: around(c.h, c.index),
          ...c,
          x: 0,
          z: 0,
          ok: true,
          to: null,
          levels: c.p.y || !setsOf(c.h).length ? [] : levelsOf(c.h),
        };
      } else if (!drag) return;
      else if (phase === 'move') {
        const { p, site, levels } = drag,
          at = (u: number, v: number) => (p.y ? 0 : site.land.at(u * PROP_UNIT, v * PROP_UNIT)),
          foot = at(p.x, p.z);
        let x = Math.round(dx / PROP_UNIT),
          z = Math.round(dz / PROP_UNIT);
        // on raised ground: the highest level the pointer lies on, so that the thing stays under it
        for (const y of levels) {
          const q = over?.(y - foot);
          if (!q) continue;
          const u = Math.round(q.dx / PROP_UNIT),
            v = Math.round(q.dz / PROP_UNIT);
          if (Math.abs(at(p.x + u, p.z + v) - y) > 0.01) continue;
          x = u;
          z = v;
          break;
        }
        if (x !== drag.x || z !== drag.z) {
          drag.x = x;
          drag.z = z;
          drag.to = byHandAt(drag.site, { ...drag.p, x: drag.p.x + x, z: drag.p.z + z });
          drag.ok = !!drag.to;
          buzz();
        }
        viewer.shiftGrab(x * PROP_UNIT, z * PROP_UNIT, 0, drag.ok, at(p.x + x, p.z + z) - foot);
      } else {
        const d = drag;
        drag = null;
        if (phase === 'end' && d.to && (d.x || d.z)) apply(withProp(d.h, d.index, d.to), { stage: 7 });
        else {
          viewer.shiftGrab(0, 0);
          if (phase === 'end' && !d.ok) toast(t('build.no.offPlot'));
        }
      }
    });
    const moved = viewer.on(
      'camera',
      (() => {
        let from: number | null = null;
        return ({ az }) => {
          from ??= az;
          if (Math.abs(az - from) > 25) hintDone('rotate');
        };
      })(),
    );
    return () => {
      tap();
      grab();
      moved();
      viewer.highlight(null);
      viewer.setGrab(null);
    };
  }, [viewer]);

  useEffect(() => {
    const rebuilt = seen.current !== model;
    seen.current = model;
    if (!viewer || !model) return;
    const main: PickProxy | undefined =
      s?.kind === 'set' ? wholeSet(model.picks, s) : s ? model.picks.find(p => same(p, s)) : undefined;
    if (!main) {
      viewer.highlight(null);
      viewer.setGrab(null);
      if (s && rebuilt) selection.value = null;
      return;
    }
    const others =
      s!.kind === 'prop' || s!.kind === 'ground' || s!.kind === 'set'
        ? []
        : model.picks.filter(
            p => p !== main && !p.inside && p.kind === s!.kind && (s!.kind !== 'wall' || !p.storey === !s!.storey),
          );
    // under Build the arrows show which set it is; the stones stay in view
    if (s!.kind === 'set' && building) viewer.highlight(null);
    else viewer.highlight(proud(main), others.map(proud));
    viewer.setGrab(s!.kind === 'prop' || onWall(s) ? main : null);
  }, [viewer, model, s, building]);
}

/** says what is selected; for a single thing also what can be done with it */
export function SelectionBar({ h }: { h: House }) {
  const s = selection.value;
  if (!s || (s.kind === 'prop' && !h.props[s.index!])) return null;
  const prop = s.kind === 'prop';
  return (
    <div class="ed-sel">
      <p class="ed-sel-name">{nameOf(s, h)}</p>
      {shape.value === 'desk' && (
        <p class="ed-sel-note">
          {t(
            prop
              ? 'editor.propHint'
              : s.kind === 'set'
                ? 'build.setHint'
                : s.kind === 'gate'
                  ? 'build.gateHint'
                  : onWall(s)
                    ? 'build.slideHint'
                    : 'editor.selHint',
          )}
        </p>
      )}
      <div class="ed-sel-actions">
        {prop && (
          <>
            <IconButton icon="rotate-right" label={t('prop.rotate')} variant="quiet" onClick={() => shift(0, 0, 1)} />
            <IconButton icon="copy" label={t('prop.duplicate')} variant="quiet" onClick={copy} />
            <IconButton icon="trash" label={t('prop.delete')} variant="quiet" onClick={drop} />
          </>
        )}
        {s.kind === 'gate' && <IconButton icon="copy" label={t('build.oneMore')} variant="quiet" onClick={copy} />}
        {canDrop(s) && <IconButton icon="trash" label={t('prop.delete')} variant="quiet" onClick={dropOpening} />}
        {s.kind === 'set' && tab.value !== 'kur' && (
          <Button variant="quiet" onClick={openBuild}>
            {t('build.editSet')}
          </Button>
        )}
        {s.room && tab.value !== 'kur' && (
          <Button
            variant="quiet"
            onClick={() => {
              chosen.value = { storey: s.storey, id: s.room! };
              openBuild();
            }}
          >
            {t('build.editRoom')}
          </Button>
        )}
        <IconButton
          class="ed-sel-close"
          icon="close"
          label={t('editor.clear')}
          variant="quiet"
          onClick={() => {
            selection.value = null;
          }}
        />
      </div>
    </div>
  );
}
