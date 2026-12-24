import { it } from 'vitest';
import { generated, odd } from './many.ts';

it('generated houses 50, 100 build', () => generated(50, 100), 60_000);
it('odd houses 50, 100 build', () => odd(50, 100), 60_000);
