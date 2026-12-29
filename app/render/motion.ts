// What moves without a finger on the canvas: the turntable, the arrows of the walk, the bounce of a changed part and the
// house that builds itself. Each step says whether another frame is needed.
import type { ViewId } from '../core/contracts.ts';
import { clamp, STAGES } from '../core/model.ts';
import type { Rig } from './camera.ts';
import type { UberUniforms } from './material.ts';

/** the turntable: degrees per ms, and how long it takes to come to rest, ms */
const TURN = 0.006,
  SETTLE = 1500;

interface Build {
  t: number;
  ms: number;
  onStage?: (s: number) => void;
  done: () => void;
  last: number;
}

export class Motion {
  /** what the camera is framed on; null once the user has zoomed */
  framed: ViewId | null = 'hero';
  turning = false;
  /** nothing but the turntable moved in the last step */
  onlyTurned = false;
  reduced: boolean;
  /** the stage somebody looks at on its own; null = all of them */
  shown: number | null = null;
  /** where the keys or the arrows on screen push, -1..1 each */
  private pushed = { right: 0, ahead: 0, up: 0 };
  /** ms until the turntable stops */
  private left = Infinity;
  private bounce: { stage: number; t: number } | null = null;
  private build: Build | null = null;
  private readonly u: UberUniforms;
  private readonly shadowsChanged: () => void;
  constructor(u: UberUniforms, reduced: boolean, shadowsChanged: () => void) {
    this.u = u;
    this.reduced = reduced;
    this.shadowsChanged = shadowsChanged;
  }

  /** true while something moves */
  step(dt: number, rig: Rig): boolean {
    let moving = rig.step(dt);
    const { right, ahead, up } = this.pushed;
    if (right || ahead || up) {
      const v = (dt / 1000) * (rig.walk ? 3.4 : clamp(rig.pose.radius * 1.1, 2, 16));
      rig.slide(right * v, ahead * v, up * v * 0.7);
      this.framed = null;
      moving = true;
    }
    this.onlyTurned = this.turning && !moving && !this.bounce && !this.build;
    if (this.turning) {
      rig.pose = { ...rig.pose, az: rig.pose.az + dt * TURN * Math.min(1, this.left / SETTLE) };
      this.left -= dt;
      this.turning = this.left > 0;
      moving = true;
    }
    if (this.bounce) {
      this.bounce.t += dt / 420;
      const k = Math.min(1, this.bounce.t);
      this.u.uPop.value.set(this.bounce.stage, k >= 1 ? 0 : 0.2 * Math.exp(-4.5 * k) * Math.cos(k * 11));
      this.shadowsChanged();
      moving = true;
      if (k >= 1) this.bounce = null;
    }
    if (this.build) {
      const b = this.build;
      b.t += dt / b.ms;
      const v = clamp(b.t, 0, 1) * STAGES,
        s = Math.min(STAGES - 1, Math.floor(v));
      this.u.uStage.value = v;
      this.shadowsChanged();
      moving = true;
      if (s !== b.last) {
        b.last = s;
        b.onStage?.(s);
      }
      if (b.t >= 1) this.finish();
    }
    return moving;
  }

  turn(on: boolean, ms = Infinity) {
    this.turning = on && !this.reduced;
    this.left = ms;
  }
  push(right: number, ahead: number, up = 0) {
    this.pushed = { right, ahead, up };
    if (right || ahead || up) this.turning = false;
  }
  pop(stage: number) {
    if (!this.reduced) this.bounce = { stage, t: 0 };
  }
  /** resolves when the house stands, or at once when nothing may move */
  play(ms: number, onStage?: (s: number) => void): Promise<void> {
    this.build?.done();
    if (this.reduced) {
      this.u.uStage.value = STAGES;
      return Promise.resolve();
    }
    return new Promise(done => {
      this.build = { t: 0, ms, onStage, done, last: -1 };
    });
  }
  show(stage: number | null) {
    this.build?.done();
    this.build = null;
    this.shown = stage;
    this.settle();
  }
  calm(reduced: boolean) {
    this.reduced = reduced;
    if (!reduced) return;
    this.turning = false;
    this.bounce = null;
    this.build?.done();
    this.build = null;
    this.u.uPop.value.y = 0;
    this.settle();
  }
  /** the stages that have to be seen when nothing plays; a build or a bounce under way sets its own with the next frame */
  settle() {
    this.u.uStage.value = this.shown === null ? STAGES : this.shown + 1;
  }
  private finish() {
    const { done } = this.build!;
    this.build = null;
    this.u.uStage.value = STAGES;
    done();
  }
}
