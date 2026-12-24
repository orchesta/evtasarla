// Lowers the resolution while the picture moves too slowly; a sharp frame follows when it rests.

/** frames that are averaged before anything changes */
const FRAMES = 16;

export class Speed {
  /** share of the full resolution, each way */
  scale = 1;
  private sum = 0;
  private n = 0;
  private told = false;
  private readonly tooSlow: () => void;
  /** @param tooSlow called once, when even the lowest resolution does not help */
  constructor(tooSlow: () => void) {
    this.tooSlow = tooSlow;
  }
  moved(dt: number) {
    this.sum += dt;
    if (++this.n < FRAMES) return;
    const avg = this.sum / this.n;
    if (avg > 24 && this.scale > 0.5) this.scale = Math.max(0.5, this.scale - 0.15);
    else if (avg < 17.6 && this.scale < 1) this.scale = Math.min(1, this.scale + 0.08);
    if (avg > 60 && this.scale <= 0.5 && !this.told) {
      this.told = true;
      this.tooSlow();
    }
    this.sum = this.n = 0;
  }
  rested() {
    this.sum = this.n = 0;
    this.scale = 1;
  }
}
