// Makes the still pictures of the site from the real engine, into public/.
// hero is made by hero.ts, which photographs the home page itself.
//   node tools/pictures/make.ts [cards] [houses] [styles] [hero] [og] [--only <id,…>] [--base http://localhost:5182]
// No kind = all. An id is a card ("window/kemerli"), a ready house or a tradition; --only takes whole ids or their beginnings.
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { open } from '../lab/browser.ts';
import type { Out } from './studio.ts';

const KINDS = ['cards', 'houses', 'styles', 'hero', 'og'];
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const only = flag('--only')?.split(','),
  base = flag('--base');
const unknown = args.filter(a => !KINDS.includes(a));
if (unknown.length) throw new Error(`unknown: ${unknown.join(' ')} (kinds: ${KINDS.join(' ')})`);
const out = join(import.meta.dirname, '..', '..', 'public');

type Studio = { list(kind: string): string[]; make(kind: string, id: string): Promise<Out[]> };
const s = await open({ device: 'laptop', base });
/** a texture or part that did not load leaves a plain grey surface: such a picture is taken again */
let missing = 0;
s.page.on('console', m => {
  if (/texture missing|kit part .* is missing/.test(m.text())) missing++;
});
const start = async () => {
  await s.goto('/tools/pictures/studio.html');
  await s.page.waitForFunction(() => 'studio' in window, null, { timeout: 120_000 });
};
let failed = 0,
  files = 0,
  bytes = 0;
try {
  await start();
  for (const kind of (args.length ? args : KINDS).filter(k => k !== 'hero')) {
    const ids = (await s.page.evaluate(k => (window as unknown as { studio: Studio }).studio.list(k), kind)).filter(
      id => !only || only.some(o => id === o || id.startsWith(o)),
    );
    for (const [n, id] of ids.entries()) {
      try {
        let made: Out[] = [];
        for (let attempt = 1; ; attempt++) {
          const before = missing;
          made = await s.page.evaluate(
            ([k, i]) => (window as unknown as { studio: Studio }).studio.make(k, i),
            [kind, id],
          );
          if (missing === before) break;
          if (attempt === 3) throw new Error('a texture or kit part does not load');
          await start();
        }
        for (const f of made) {
          const path = join(out, f.path);
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, Buffer.from(f.data, 'base64'));
          files++;
          bytes += statSync(path).size;
        }
        console.log(`${kind} ${n + 1}/${ids.length} ${id}`);
      } catch (e) {
        failed++;
        console.error(`FAILED ${kind} ${id}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  }
} finally {
  for (const p of s.problems()) console.log(p);
  await s.close();
}
if (!only && (!args.length || args.includes('hero'))) {
  const run = spawnSync(
    process.execPath,
    [join(import.meta.dirname, 'hero.ts'), base ?? process.env.APP_URL ?? 'http://localhost:5182'],
    { stdio: 'inherit' },
  );
  if (run.status) failed++;
}
console.log(`${files} files, ${Math.round(bytes / 1024)} KB, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
