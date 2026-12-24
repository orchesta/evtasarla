// Which part of the world a view shows: named directions, and the pose that fits the house into the free part of the canvas.
import type { Box3, BuiltModel, CameraPose, ViewId } from '../core/contracts.ts';
import { clamp } from '../core/model.ts';
import { fit } from './camera.ts';

export const VIEWS: Record<ViewId, { az: number; el: number }> = {
  hero: { az: -34, el: 21 },
  street: { az: 0, el: 7 },
  corner: { az: 40, el: 14 },
  yard: { az: 152, el: 26 },
  roof: { az: -36, el: 50 },
  hayat: { az: 20, el: 12 },
  top: { az: 0, el: 88 },
};
interface Frame {
  /** the free part of the canvas, px */
  w: number;
  h: number;
  /** the whole canvas */
  height: number;
}

function frameBox(model: BuiltModel | null, f: Frame): Box3 {
  if (!model) return { min: [-5, 0, -5], max: [5, 6, 5] };
  // the house matters more than its land; a wide canvas has room for both
  const h = model.bounds.house,
    p = model.bounds.plot,
    k = clamp(0.42 + (f.w / f.h - 0.6) * 0.5, 0.42, 0.82),
    m = (a: number, b: number) => a * (1 - k) + b * k;
  return {
    min: [m(h.min[0], p.min[0]), 0, m(h.min[2], p.min[2])],
    max: [m(h.max[0], p.max[0]), Math.max(h.max[1], 2.5), m(h.max[2], p.max[2])],
  };
}

/** `at`: keep this angle instead of the one that belongs to the view */
export function viewPose(model: BuiltModel | null, v: ViewId, f: Frame, at?: CameraPose): CameraPose {
  let { az, el } = at ?? VIEWS[v];
  if (v === 'hayat' && model && !at) {
    // look at the side the gallery opens to
    let x = 0,
      z = 0;
    for (const p of model.picks)
      if ((p.kind === 'post' || p.kind === 'rail') && p.side !== undefined) {
        x += [0, 1, 0, -1][p.side];
        z += [-1, 0, 1, 0][p.side];
      }
    if (x || z) az = (Math.atan2(x, z) * 180) / Math.PI + 18;
  }
  const box =
    model && (v === 'roof' || v === 'street' || v === 'hayat')
      ? model.bounds.house
      : model && v === 'top'
        ? model.bounds.plot
        : frameBox(model, f);
  return fit(box, az, el, f.w, f.h, f.height, v === 'top' || v === 'roof' ? 1.06 : 1.02);
}
