import { it } from 'vitest';
import { generated, odd } from './many.ts';

it('generated houses 0, 50 build', () => generated(0, 50), 60_000);
it('odd houses 0, 50 build', () => odd(0, 50), 60_000);
