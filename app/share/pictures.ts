// The pictures of a published house (poster, link picture, story) and the words drawn on them and on the film.
import type { Box3, Viewer } from '../core/contracts.ts';
import type { House } from '../core/model.ts';
import { newYear } from '../core/newyear.ts';
import { fitsTheme } from '../core/theme.ts';
import { lang, t } from '../i18n/index.ts';
import { fit } from '../render/camera.ts';
import { stage } from '../stage/control.ts';
import { provinceName } from '../state/place.ts';

export interface Caption {
  name: string;
  author: string;
  province: number | null;
  address: string;
}

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const HEAD = 'Sansita, system-ui, sans-serif',
  SANS = 'Asap, system-ui, sans-serif';

function fonts(text: string): Promise<unknown> {
  return Promise.all(
    [`700 100px ${HEAD}`, `400 40px ${SANS}`, `600 40px ${SANS}`].map(f =>
      document.fonts.load(f, text).catch(() => []),
    ),
  );
}

/** the viewer showing this house with its textures, or null when this device cannot draw it */
export async function viewerWith(house: House): Promise<Viewer | null> {
  // the page underneath may ask the view for its own house in the same moment: then ask again
  for (let i = 0; !(await stage.show(house)) && !stage.shown.peek(); i++) {
    if (i > 40 || stage.status.peek() === 'no-webgl' || stage.status.peek() === 'failed') return null;
    await new Promise(r => setTimeout(r, 250));
  }
  const v = stage.viewer.peek();
  if (!v) return null;
  // a picture taken while textures are still on the way would be flat
  const tex = (v as { debug?: { tex?: { complete: boolean } } }).debug?.tex;
  for (let i = 0; tex && !tex.complete && i < 80; i++) await new Promise(r => setTimeout(r, 100));
  return v;
}

/** lower quality until the file fits the limit of the server */
async function fitted(canvas: HTMLCanvasElement, limit: number): Promise<Blob> {
  let blob: Blob | null = null;
  for (const q of [0.9, 0.84, 0.76, 0.68, 0.58, 0.46]) {
    blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', q));
    if (blob && blob.size <= limit) break;
  }
  if (!blob) throw new Error('picture-failed');
  return blob;
}

type Safe = { x: number; y: number; w: number; h: number };
/**
 * The viewer's own hero framing follows the shape of the screen; a picture must come out the same on every device.
 * `land` 0 = only the house has to fit into `safe`, 1 = the whole plot.
 */
function frame(
  width: number,
  height: number,
  safe: Safe,
  land: number,
  el: number,
  az = -34,
  { house: h, plot: p } = stage.model.peek()!.bounds,
) {
  const m = (a: number, b: number) => a + (b - a) * land;
  const box: Box3 = {
    min: [m(h.min[0], p.min[0]), 0, m(h.min[2], p.min[2])],
    max: [m(h.max[0], p.max[0]), h.max[1], m(h.max[2], p.max[2])],
  };
  return fit(box, az, el, safe.w * width, safe.h * height, height, 1.02);
}

async function take(
  v: Viewer,
  house: House,
  width: number,
  height: number,
  limit: number,
  safe: Safe,
  land: number,
  draw?: (c: CanvasRenderingContext2D) => void,
  el = 21,
): Promise<Blob> {
  let canvas: HTMLCanvasElement | null = null;
  const view = frame(width, height, safe, land, el);
  const first = await v.picture({
    width,
    height,
    view,
    env: house.env,
    safe,
    quality: 0.9,
    overlay: c => {
      canvas = c.canvas;
      draw?.(c);
    },
  });
  return first.size <= limit || !canvas ? first : fitted(canvas, limit);
}

/** the small picture of the publish sheet */
export const preview = (v: Viewer, house: House) =>
  take(v, house, 480, 300, 1e6, { x: 0.02, y: 0.03, w: 0.96, h: 0.94 }, 0.85);

/** framed like the shipped posters of the ready houses (tools/pictures/posters.ts), which it stands beside in every list */
export const poster = (v: Viewer, house: House) =>
  take(v, house, 768, 960, 150_000, { x: 0.01, y: 0.06, w: 0.98, h: 0.88 }, 0.15, brighten, 26);

/** a card is small and the light of the golden hour is low; a browser without canvas filters leaves it as it is */
function brighten(c: CanvasRenderingContext2D) {
  c.filter = 'brightness(1.07) contrast(1.05) saturate(1.06)';
  c.drawImage(c.canvas, 0, 0);
  c.filter = 'none';
}

export type PhotoShape = 'wide' | 'tall';
/** the whole house with its yard, from the side the visitor has turned it to; no words on it */
export async function photo(v: Viewer, house: House, shape: PhotoShape): Promise<{ jpg: Blob; png: Blob }> {
  const long = v.level === 'low' ? 1500 : 2400,
    [width, height] = shape === 'wide' ? [long, (long / 3) * 2] : [(long / 5) * 4, long],
    safe = { x: 0.03, y: 0.05, w: 0.94, h: 0.9 },
    { az, el } = v.pose;
  let png: Promise<Blob | null> | undefined;
  const jpg = await v.picture({
    width,
    height,
    // from straight above only the roof would be left
    view: frame(width, height, safe, 0.85, Math.min(50, Math.max(8, el)), az),
    env: house.env,
    safe,
    quality: 0.93,
    overlay: c => {
      png = new Promise(done => c.canvas.toBlob(done, 'image/png'));
    },
  });
  const lossless = await png;
  if (!lossless) throw new Error('picture-failed');
  return { jpg, png: lossless };
}

/** the house mark of ui/Wordmark.tsx, `w` wide with its top left corner at x, y */
function mark(c: CanvasRenderingContext2D, x: number, y: number, w: number) {
  c.save();
  c.translate(x, y);
  c.scale(w / 28, w / 28);
  c.translate(-2, -5);
  for (const [colour, path] of [
    ['--accent', 'M2.500 13.500 10 6h12l7.500 7.500z'],
    ['--ink', 'M7 15h18v7.500H7zM9.500 16.500v4h4v-4zm9 0v4h4v-4z'],
    ['--ink-3', 'M9.500 23.500h13V28h-13zM14 24.500V28h4v-3.500z'],
  ]) {
    c.fillStyle = token(colour);
    c.fill(new Path2D(path), 'evenodd');
  }
  c.restore();
}

function text(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  font: string,
  colour: string,
  align: CanvasTextAlign = 'center',
) {
  c.font = font;
  c.fillStyle = token(colour);
  c.textAlign = align;
  c.textBaseline = 'alphabetic';
  c.fillText(value, x, y);
}

/** words on as few lines as they need */
function wrap(c: CanvasRenderingContext2D, value: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of value.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && c.measureText(`${last} ${word}`).width <= width)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** the name in the heading type, at most two lines, as large as fits; returns the baseline of the last line */
function title(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  top: number,
  width: number,
  size: number,
): number {
  let lines: string[];
  for (; ; size -= 6) {
    c.font = `700 ${size}px ${HEAD}`;
    lines = wrap(c, value, width);
    if ((lines.length <= 2 && lines.every(l => c.measureText(l).width <= width)) || size <= 56) break;
  }
  // one long word, or too many words even at the smallest size: cut by letters
  if (lines.length > 2 || lines.some(l => c.measureText(l).width > width)) {
    lines = [''];
    for (const ch of value) {
      if (c.measureText(lines.at(-1)! + ch).width > width) lines.push('');
      lines[lines.length - 1] += ch;
    }
  }
  lines.forEach((l, i) => text(c, l.trim(), x, top + size * (0.8 + i), `700 ${size}px ${HEAD}`, '--ink'));
  return top + size * (0.8 + lines.length - 1);
}

/** "Muğla · Ege", or the tradition alone */
const origin = (house: House, province: number | null) =>
  [...new Set([provinceName(province), t(`style.${house.style}`)].filter(Boolean))].join(' · ');

/** brand and call to action only: no words of a user on the link picture */
export async function linkPicture(v: Viewer, house: House): Promise<Blob> {
  const cta = t('og.picture.cta');
  await fonts('evtasarla' + cta);
  // the whole house inside the central 560 px, so that a square crop keeps it
  return take(
    v,
    house,
    1200,
    630,
    300_000,
    { x: 320 / 1200, y: 0.05, w: 560 / 1200, h: 0.86 },
    0.45,
    c => {
      mark(c, 46, 50, 76);
      text(c, 'evtasarla', 44, 168, `700 58px ${HEAD}`, '--ink', 'left');
      // the top corners are always sky; the bottom ones can have the plot under them
      text(c, cta, 1156, 168, `700 50px ${HEAD}`, '--accent-bright', 'right');
    },
    24,
  );
}

function pill(c: CanvasRenderingContext2D, value: string, cx: number, cy: number) {
  c.font = `600 46px ${SANS}`;
  const w = c.measureText(value).width + 96,
    h = 104;
  c.fillStyle = token('--accent');
  c.beginPath();
  c.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
  c.fill();
  text(c, value, cx, cy + 16, `600 46px ${SANS}`, '--on-accent');
}

/** 1080 x 1920; the top 250 and the bottom 340 are left to the app that shows it */
export async function story(v: Viewer, house: House, cap: Caption): Promise<Blob> {
  const cta = t('og.picture.cta'),
    from = origin(house, cap.province);
  const by = cap.author && t('story.master', { author: cap.author }),
    year = fitsTheme(house, 'yilbasi') && newYear(),
    // the greeting takes the first line, what stood there goes down to the name
    first = year ? t('story.newyear', { year: String(year) }) : from,
    under = year ? [by, from].filter(Boolean).join(' · ') : by;
  await fonts(cap.name + first + under + cta + cap.address);
  return take(v, house, 1080, 1920, 900_000, { x: 0.04, y: 600 / 1920, w: 0.92, h: 710 / 1920 }, 0.85, c => {
    if (year) text(c, first, 540, 296, `700 64px ${HEAD}`, '--accent-bright');
    else text(c, first, 540, 300, `400 40px ${SANS}`, '--ink-2');
    const end = title(c, cap.name, 540, 346, 920, 128);
    text(c, under, 540, end + 82, `400 40px ${SANS}`, '--ink-2');
    pill(c, cta, 540, 1408);
    text(c, cap.address, 540, 1526, `500 36px ${SANS}`, '--ink');
  });
}

const PAIR = { width: 1080, high: [850, 1070], top: [270, 26], room: 560 } as const;
const around = (a: Box3, b: Box3): Box3 => ({
  min: a.min.map((v, i) => Math.min(v, b.min[i])) as Box3['min'],
  max: a.max.map((v, i) => Math.max(v, b.max[i])) as Box3['max'],
});
/** 1080 x 1920, one above the other and seen from the same place: what the house began as, and what became of it */
export async function pair(house: House, first: House, cap: Caption): Promise<Blob> {
  const cta = t('og.picture.cta'),
    words = [t('pair.before'), t('pair.after')];
  await fonts(cap.name + words.join('') + cta + cap.address);
  const sheet = document.createElement('canvas');
  sheet.width = PAIR.width;
  sheet.height = PAIR.high[0] + PAIR.high[1];
  const c = sheet.getContext('2d')!;
  try {
    const seen = async (h: House) => {
      const v = await viewerWith(h);
      if (!v) throw new Error('no-viewer');
      return { v, bounds: stage.model.peek()!.bounds };
    };
    const after = (await seen(house)).bounds,
      before = (await seen(first)).bounds,
      both = { house: around(before.house, after.house), plot: around(before.plot, after.plot) };
    for (const [i, h] of [first, house].entries()) {
      const { v } = await seen(h),
        height = PAIR.high[i],
        safe = { x: 0.03, y: PAIR.top[i] / height, w: 0.94, h: PAIR.room / height };
      await v.picture({
        width: PAIR.width,
        height,
        view: frame(PAIR.width, height, safe, 0.8, 21, -34, both),
        env: h.env,
        safe,
        overlay: one => c.drawImage(one.canvas, 0, i * PAIR.high[0]),
      });
    }
  } finally {
    // the page goes on with the house as it is now
    void stage.show(house);
  }
  c.fillStyle = token('--accent');
  c.fillRect(0, PAIR.high[0] - 2, PAIR.width, 4);
  words.forEach((word, i) => {
    text(c, word, 54, i ? PAIR.high[0] + 82 : 316, `700 60px ${HEAD}`, i ? '--accent-bright' : '--ink-2', 'left');
  });
  c.font = `700 60px ${HEAD}`;
  const left = 54 + c.measureText(words[1]).width + 40;
  let size = 60;
  do c.font = `700 ${size}px ${HEAD}`;
  while (c.measureText(cap.name).width > PAIR.width - left - 54 && (size -= 2) > 28);
  text(c, cap.name, PAIR.width - 54, PAIR.high[0] + 82, `700 ${size}px ${HEAD}`, '--ink', 'right');
  pill(c, cta, 540, 1494);
  text(c, cap.address, 540, 1596, `500 36px ${SANS}`, '--ink');
  return fitted(sheet, 1_400_000);
}

/** what is drawn over the film at second `s`: the name while it builds, the call when it is done */
export async function filmWords(house: House, cap: Caption): Promise<(c: CanvasRenderingContext2D, s: number) => void> {
  const cta = t('og.picture.cta'),
    from = origin(house, cap.province),
    l = lang.peek();
  await fonts(cap.name + from + cta + cap.address + l);
  const fade = (s: number, at: number) => Math.min(1, Math.max(0, (s - at) / 0.5));
  return (c, s) => {
    // the name is there from the first frame: it is what a chat shows before the film plays
    text(c, from, 540, 300, `400 40px ${SANS}`, '--ink-2');
    title(c, cap.name, 540, 346, 920, 128);
    c.globalAlpha = fade(s, 4.4);
    pill(c, cta, 540, 1480);
    text(c, cap.address, 540, 1572, `500 36px ${SANS}`, '--ink');
    c.globalAlpha = 1;
  };
}
