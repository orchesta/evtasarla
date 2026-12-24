// Adds or changes interface texts in both languages at once. Safe when several people run it at the same time.
//   node tools/i18n/add.ts texts.json          texts.json = { "home.newKey": { "tr": "…", "en": "…" }, … }
//   node tools/i18n/add.ts --remove a.b c.d    takes keys out again
// A key that exists keeps its place; a new one goes behind the last key of its group (the part before the first dot).
import { closeSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = (l: string) => fileURLToPath(new URL(`../../app/i18n/${l}.json`, import.meta.url));
const lock = file('tr') + '.lock',
  args = process.argv.slice(2);
if (!args.length) {
  console.error('usage: node tools/i18n/add.ts texts.json | --remove key…');
  process.exit(1);
}
const removing = args[0] === '--remove';
const add: Record<string, { tr: string; en: string }> = removing ? {} : JSON.parse(readFileSync(args[0], 'utf8'));
const holes = (s: string) =>
  [...s.matchAll(/\{(\w+)\}/g)]
    .map(m => m[1])
    .sort()
    .join();
for (const [k, v] of Object.entries(add)) {
  if (!/^[a-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(k)) throw new Error(`bad key ${k}`);
  if (typeof v?.tr !== 'string' || typeof v?.en !== 'string' || !v.tr.trim() || !v.en.trim())
    throw new Error(`${k}: tr and en are both needed`);
  if (holes(v.tr) !== holes(v.en)) throw new Error(`${k}: different {placeholders} in tr and en`);
  if (/\{\w+\}['’]/.test(v.tr)) throw new Error(`${k}: no Turkish suffix directly after a placeholder`);
}
const wait = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
for (let n = 0; ; n++) {
  try {
    closeSync(openSync(lock, 'wx'));
    break;
  } catch {
    try {
      if (Date.now() - statSync(lock).mtimeMs > 10_000) unlinkSync(lock);
    } catch {
      /* already gone */
    }
    if (n > 400) throw new Error('the text files stay locked');
    wait(50);
  }
}
try {
  for (const l of ['tr', 'en'] as const) {
    const entries = Object.entries(JSON.parse(readFileSync(file(l), 'utf8')) as Record<string, string>);
    for (const [k, v] of Object.entries(add)) {
      const at = entries.findIndex(e => e[0] === k);
      if (at >= 0) {
        entries[at][1] = v[l];
        continue;
      }
      const group = k.slice(0, k.indexOf('.') + 1),
        last = entries.findLastIndex(e => e[0].startsWith(group));
      entries.splice(last < 0 ? entries.length : last + 1, 0, [k, v[l]]);
    }
    const out = removing ? entries.filter(e => !args.includes(e[0], 1)) : entries;
    writeFileSync(file(l) + '.new', JSON.stringify(Object.fromEntries(out), null, 1) + '\n');
    renameSync(file(l) + '.new', file(l));
  }
} finally {
  unlinkSync(lock);
}
console.log(removing ? `removed ${args.length - 1}` : `${Object.keys(add).length} keys written`);
