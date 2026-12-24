import { generateHouse } from '../../app/core/generate.ts';
import { planLayout } from '../../app/core/layout.ts';
import type { House, ReadyHouse } from '../../app/core/model.ts';
import { resolveSpec } from '../../app/core/spec.ts';
import ready from '../../app/data/houses.json' with { type: 'json' };
import en from '../../app/i18n/en.json' with { type: 'json' };
import tr from '../../app/i18n/tr.json' with { type: 'json' };

export const READY = ready as unknown as ReadyHouse[];
export const generated = (n: number): House[] => Array.from({ length: n }, (_, i) => generateHouse({ seed: i + 1 }));
export const layoutOf = (h: House) => planLayout(h, resolveSpec(h));
export const hasText = (key: string) => !!(tr as Record<string, string>)[key] && !!(en as Record<string, string>)[key];
