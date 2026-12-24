// Fingers, mouse, wheel and keys on the canvas: turning, moving, zooming, tapping, and dragging one chosen thing.
import type { Vector3 } from 'three';
import type { PickProxy, ViewerEvents, ViewerOptions } from '../core/contracts.ts';
import { clamp } from '../core/model.ts';
import type { Rig } from './camera.ts';
import type { Motion } from './motion.ts';

export type InputMode = NonNullable<ViewerOptions['input']>;
/** px a finger may tremble before it is a drag */
const TREMBLE = 6;
/** px around the middle of a small thing that count as touching it: a finger is not a needle */
const FINGER = 34;
const TAP_MS = 500;

export interface InputHost {
  canvas: HTMLCanvasElement;
  signal: AbortSignal;
  rig: Rig;
  motion: Motion;
  pick(x: number, y: number): PickProxy | null;
  project(p: [number, number, number]): { x: number; y: number; visible: boolean };
  /** the point under the pointer on a level above the yard */
  level(x: number, y: number, level: number): { x: number; z: number } | null;
  /** the point of the house or the ground under the pointer */
  point(x: number, y: number): Vector3 | null;
  emit<K extends 'tap' | 'grab'>(k: K, e: ViewerEvents[K]): void;
  /** the keys: the same steps as the buttons on screen */
  keys: Record<string, () => void>;
  changed(): void;
}

export function createInput(o: InputHost) {
  const { canvas, rig, motion } = o,
    on = { signal: o.signal } as const;
  let mode: InputMode = 'none';
  const points = new Map<number, { x: number; y: number }>();
  let downAt = { x: 0, y: 0, t: 0 },
    far = false,
    pinch = 0,
    lastMove = 0,
    panning = false,
    middle = { x: 0, y: 0 };
  let grabbed: PickProxy | null = null,
    dragging: { x: number; z: number; y: number } | null = null;

  const cursor = (c: string) => {
    canvas.style.cursor = c;
  };
  function touches(e: PointerEvent): boolean {
    if (!grabbed) return false;
    if (o.pick(e.clientX, e.clientY) === grabbed) return true;
    if (e.pointerType === 'mouse') return false;
    const { min, max } = grabbed.box,
      c = o.project([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]),
      r = canvas.getBoundingClientRect();
    return c.visible && Math.hypot(e.clientX - r.left - c.x, e.clientY - r.top - c.y) < FINGER;
  }
  const dragged = (e: PointerEvent, up = 0) => {
    const p = o.level(e.clientX, e.clientY, dragging!.y + up);
    return p && { dx: p.x - dragging!.x, dz: p.z - dragging!.z };
  };
  function cancel() {
    if (dragging && far) o.emit('grab', { phase: 'cancel', dx: 0, dz: 0 });
    dragging = null;
  }

  function down(e: PointerEvent) {
    if (mode === 'none') return;
    canvas.setPointerCapture(e.pointerId);
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    panning = mode === 'orbit' && (e.button === 1 || e.button === 2 || e.shiftKey);
    if (e.button === 1) e.preventDefault();
    if (panning) cursor('move');
    if (points.size === 1) {
      downAt = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      far = false;
      rig.hold();
      motion.turning = false;
      const y = !panning && touches(e) ? grabbed!.box.min[1] : null,
        at = y === null ? null : o.level(e.clientX, e.clientY, y);
      dragging = at && { ...at, y: y! };
    } else cancel();
    pinch = 0;
    lastMove = e.timeStamp;
  }

  function move(e: PointerEvent) {
    const p = points.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    const began = !far && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > TREMBLE;
    if (began) far = true;
    if (dragging) {
      const by = far && dragged(e);
      if (by) {
        if (began) o.emit('grab', { phase: 'start', dx: 0, dz: 0 });
        o.emit('grab', { phase: 'move', ...by, over: up => dragged(e, up) });
      }
    } else if (points.size === 2) twoFingers();
    else if (points.size === 1 && far) {
      if (panning) {
        motion.framed = null;
        rig.pan(dx, dy);
      } else {
        cursor('grabbing');
        rig.drag(dx, mode === 'orbit-x' && e.pointerType === 'touch' ? 0 : dy, e.timeStamp - lastMove);
      }
      o.changed();
    }
    lastMove = e.timeStamp;
  }
  function twoFingers() {
    const [a, b] = [...points.values()],
      d = Math.hypot(a.x - b.x, a.y - b.y),
      m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (pinch && mode === 'orbit') {
      motion.framed = null;
      rig.pan(m.x - middle.x, m.y - middle.y);
    }
    if (pinch && d) {
      motion.framed = null;
      rig.zoomBy(pinch / d, d > pinch ? o.point(m.x, m.y) : null);
      o.changed();
    }
    middle = m;
    pinch = d;
    far = true;
  }

  function up(e: PointerEvent) {
    if (!points.delete(e.pointerId)) return;
    pinch = 0;
    if (points.size) return;
    cursor('');
    if (dragging && far) {
      const by = e.type === 'pointerup' ? dragged(e) : null;
      dragging = null;
      o.emit('grab', by ? { phase: 'end', ...by } : { phase: 'cancel', dx: 0, dz: 0 });
      return;
    }
    dragging = null;
    rig.release(e.timeStamp - lastMove < 60 && !motion.reduced);
    if (e.type === 'pointerup' && !far && !panning && e.timeStamp - downAt.t < TAP_MS)
      o.emit('tap', { x: e.clientX, y: e.clientY, pick: o.pick(e.clientX, e.clientY) });
    o.changed();
  }

  function wheel(e: WheelEvent) {
    if (mode === 'none' || (mode === 'orbit-x' && !e.ctrlKey)) return;
    e.preventDefault();
    motion.turning = false;
    motion.framed = null;
    const f = Math.exp(clamp(e.deltaY * (e.deltaMode ? 24 : 1), -240, 240) * (e.ctrlKey ? 0.006 : 0.0016));
    rig.zoomBy(f, f < 1 ? o.point(e.clientX, e.clientY) : null);
    o.changed();
  }
  function key(e: KeyboardEvent) {
    if (mode === 'none' || e.ctrlKey || e.metaKey || e.altKey || !Object.hasOwn(o.keys, e.key)) return;
    e.preventDefault();
    o.keys[e.key]();
  }

  canvas.addEventListener('pointerdown', down, on);
  canvas.addEventListener('pointermove', move, on);
  canvas.addEventListener('pointerup', up, on);
  canvas.addEventListener('pointercancel', up, on);
  canvas.addEventListener('wheel', wheel, { ...on, passive: false });
  canvas.addEventListener('keydown', key, on);
  canvas.addEventListener('contextmenu', e => mode === 'orbit' && e.preventDefault(), on);

  return {
    set(m: InputMode) {
      mode = m;
      points.clear();
      canvas.style.touchAction = m === 'orbit' ? 'none' : m === 'orbit-x' ? 'pan-y' : 'auto';
      motion.push(0, 0);
    },
    get grabbed() {
      return grabbed;
    },
    /** a drag that starts on this thing moves it instead of turning the view */
    grab(p: PickProxy | null) {
      grabbed = p;
      cursor('');
    },
    /** the house has changed under the finger */
    drop() {
      cancel();
      grabbed = null;
    },
  };
}
