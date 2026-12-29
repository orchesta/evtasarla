// The first screen's photographs, public/img/hero/phone|wide.webp|jpg: the live view of the home page itself, with
// everything else hidden, so that the change from picture to 3D cannot be seen. Run it after the hero house, its pose
// or the engine's look changed, with the pages running:  node tools/pictures/hero.ts [http://localhost:5180] [always|newyear]
// The house also has a New Year dress (app/core/newyear.ts), so there are two sets: the clock of the page says which.
// It also writes app/pages/home/hero-house.json, the one ready house the home page needs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { NEW_YEAR_PICTURE } from '../../app/core/newyear.ts';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  out = root + '/public/img/hero';
const base = process.argv[2] ?? 'http://localhost:5180';

const houses = JSON.parse(readFileSync(root + '/app/data/houses.json', 'utf8')) as { id: string; house: unknown }[];
writeFileSync(
  root + '/app/pages/home/hero-house.json',
  JSON.stringify(houses.find(h => h.id === 'safranbolu_konagi')!.house) + '\n',
);
mkdirSync(out, { recursive: true });

// width x height of the picture box in css pixels and the device scale: phone 4:5 as in first.css, wide the widest box (2:1)
const SHOTS = {
  phone: { view: { width: 390, height: 844 }, scale: 2, box: '' },
  wide: { view: { width: 1800, height: 900 }, scale: 1, box: 'width: 1800px' },
};

const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
// the date in the page and what the names of the files begin with
const SETS: Record<string, [date: string, prefix: string]> = {
  always: ['2026-06-15T12:00:00+03:00', ''],
  newyear: ['2026-12-31T12:00:00+03:00', NEW_YEAR_PICTURE],
};
const jobs = Object.entries(SETS)
  .filter(([set]) => !process.argv[3] || set === process.argv[3])
  .flatMap(([, [date, prefix]]) => Object.entries(SHOTS).map(([name, shot]) => ({ date, name: prefix + name, shot })));
for (const { date, name, shot } of jobs) {
  // reduced motion: no turntable and no building
  const page = await browser.newPage({ viewport: shot.view, deviceScaleFactor: shot.scale, reducedMotion: 'reduce' });
  await page.clock.setFixedTime(date);
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.addStyleTag({
    content: `.hm-first .hm-view { mask-image: none; ${shot.box} } .ui-header, .hm-copy, .hm-first::after, .sg-poster, .sg-message { display: none !important }`,
  });
  await page.waitForSelector('.sg-canvas.sg-on');
  // textures sharpen after the first frame
  await page.waitForTimeout(4000);
  const png = await page.locator('.hm-view').screenshot();
  const [webp, jpg] = await page.evaluate(async data => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return [c.toDataURL('image/webp', 0.8), c.toDataURL('image/jpeg', 0.8)];
  }, png.toString('base64'));
  for (const [ext, url] of [
    ['webp', webp],
    ['jpg', jpg],
  ]) {
    const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    writeFileSync(`${out}/${name}.${ext}`, bytes);
    console.log(`${name}.${ext} ${Math.round(bytes.length / 1024)} KB`);
  }
  await page.close();
}
await browser.close();
