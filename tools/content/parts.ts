// The sizes of the kit parts for scripts and tests.
//   node tools/content/parts.ts        after a change of tools/kit/parts.json: refreshes "parts" in app/data/styles.json
// The styles themselves (heights, windows, doors, roofs, colours of each region) are edited in styles.json by hand.
import { readFileSync, writeFileSync } from 'node:fs';

const at = (p: string) => new URL(p, import.meta.url);
const read = (p: string) => JSON.parse(readFileSync(at(p), 'utf8'));

interface Part {
  id: string;
  size: [number, number, number];
  stretch: { axis: string; mode: string; min?: number; max?: number } | null;
  tint_default: string | null;
}
export const PARTS: ReadonlyMap<string, Part> = new Map(
  (read('../kit/parts.json').parts as Part[]).map(p => [p.id, p]),
);

/** [w cm, h cm, stretch axes, min, max, default tint] of the parts the resolver may size by itself */
export const partSizes = () =>
  Object.fromEntries(
    [...PARTS.values()]
      .filter(p => /^(opn_window|opn_door_(?!knocker)|crt_gate|roof_chimney)/.test(p.id))
      .map(p => [
        p.id,
        [
          Math.round(p.size[0] * 100),
          Math.round(p.size[1] * 100),
          p.stretch?.axis ?? '',
          p.stretch?.min ?? 1,
          p.stretch?.max ?? 1,
          p.tint_default ?? '#ffffff',
        ],
      ]),
  );

if (import.meta.filename === process.argv[1]) {
  const file = '../../app/data/styles.json';
  const text = JSON.stringify({ ...read(file), parts: partSizes() });
  // one line per style keeps the differences readable
  writeFileSync(at(file), text.replace(/},"(\w+)":\{"name"/g, '},\n"$1":{"name"') + '\n');
}
