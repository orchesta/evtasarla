// What a ready house resolves to: node tools/lab/spec.ts <house id>
import { readFileSync } from 'node:fs';
import { resolveSpec } from '../../app/core/spec.ts';

const list = JSON.parse(readFileSync(new URL('../../app/data/houses.json', import.meta.url), 'utf8')) as {
  id: string;
  house: never;
}[];
const h = list.find(x => x.id === process.argv[2]) ?? list[0];
console.log(h.id, JSON.stringify(h.house, null, 0).slice(0, 1800));
console.log(JSON.stringify(resolveSpec(h.house), null, 1).slice(0, 9000));
