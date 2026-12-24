// The clock of what lives in the garden (joints.ts) and of the wind in the leaves. It runs while somebody is there and
// falls asleep after a while, so that a forgotten tab costs no battery.
import type { UberUniforms } from './material.ts';

/** ms without a finger or a mouse until everything comes to rest */
const AWAKE = 50_000;
/** ms from rest to full movement and back */
const EASE = 1400;
/** ms between two pictures: film speed is enough for a tail, and half the work */
const BEAT = 30;
/** a device that needs longer than this for a picture (ms, on average over so many) is left in peace */
const SLOW = 70,
  TRIED = 24;

export class Life {
  private readonly u: UberUniforms;
  private until = 0;
  private since = 0;
  private sum = 0;
  private n = 0;
  private tired = false;
  constructor(u: UberUniforms) {
    this.u = u;
  }
  /** this device can do it */
  get able(): boolean {
    return !this.tired;
  }
  rouse(now: number) {
    this.until = now + AWAKE;
  }
  /** the camera moved or the house changed: animals go on, the leaves of the new picture begin at rest */
  redrawn(now: number, dt: number, alive = true) {
    this.rouse(now);
    this.since = now;
    this.sum = this.n = 0;
    // where nothing moves everybody stays at home
    this.u.uTime.value = alive ? this.u.uTime.value + dt / 1000 : 0;
    this.u.uSway.value = 0;
  }
  /** @returns draw = the next picture is due, more = this has to be asked again */
  step(now: number): { draw: boolean; more: boolean } {
    const { uLife, uSway, uTime } = this.u,
      gap = now - this.since,
      up = now < this.until && !this.tired;
    if (!up && !uLife.value && !uSway.value) return { draw: false, more: false };
    if (gap < BEAT) return { draw: false, more: true };
    this.since = now;
    const dt = Math.min(100, gap),
      by = (up ? dt : -dt) / EASE;
    uTime.value += dt / 1000;
    for (const v of [uLife, uSway]) v.value = Math.min(1, Math.max(0, v.value + by));
    this.sum += dt;
    if (++this.n >= TRIED) {
      if (this.sum / this.n > SLOW) this.tired = true;
      this.sum = this.n = 0;
    }
    return { draw: true, more: true };
  }
  /** nothing may move */
  halt() {
    this.u.uLife.value = this.u.uSway.value = 0;
  }
}
