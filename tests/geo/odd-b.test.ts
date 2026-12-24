// Property test over odd houses, half of the seeds (two files run in parallel).
import { test } from 'vitest';
import { checkOdd } from './odd.ts';

test(
  'odd houses 1001 to 2000: no throw, no NaN, watertight roofs, sound openings, nothing silently cut off',
  () => checkOdd(1001, 2000),
  60000,
);
