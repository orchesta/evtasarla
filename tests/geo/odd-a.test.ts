// Property test over odd houses, half of the seeds (two files run in parallel).
import { test } from 'vitest';
import { checkOdd } from './odd.ts';

test(
  'odd houses 1 to 1000: no throw, no NaN, watertight roofs, sound openings, nothing silently cut off',
  () => checkOdd(1, 1000),
  60000,
);
