// Prints the resolved spec of one house.
//   node tools/content/spec.ts house.json            a saved House (or a ReadyHouse with a "house" field)
//   node tools/content/spec.ts safranbolu [seed]     a sample house of that style
import { readFileSync } from 'node:fs';
import type { StyleId } from '../../app/core/model.ts';
import { STYLE_IDS } from '../../app/core/model.ts';
import { paletteOf, resolveSpec } from '../../app/core/spec.ts';
import { sampleHouse } from './sample.ts';

const [arg = 'ege', seed = '1'] = process.argv.slice(2);
const file = STYLE_IDS.includes(arg as StyleId) ? null : JSON.parse(readFileSync(arg, 'utf8'));
const house = file ? (file.house ?? file) : sampleHouse(arg as StyleId, Number(seed));
console.log('palette', paletteOf(house).id);
console.log(JSON.stringify(resolveSpec(house), null, 1));
