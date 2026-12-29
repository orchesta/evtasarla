// Interface texts. Only the language in use is downloaded: call initI18n() and wait for it before the first render.
import { signal } from '@preact/signals';
import type { Text2 } from '../core/model.ts';
import type tr from './tr.json';

export type Lang = 'tr' | 'en';
type FileKey = keyof typeof tr & string;
type PluralBase<K> = K extends `${infer B}.other` ? B : never;
/** every key of tr.json, plus the base name of each .one/.other pair */
export type Key = FileKey | PluralBase<FileKey>;
export type Vars = Record<string, string | number>;

const STORE = 'evtasarla.lang';
const FILES: Record<Lang, () => Promise<{ default: Record<string, string> }>> = {
  tr: () => import('./tr.json'),
  en: () => import('./en.json'),
};
const dicts: Partial<Record<Lang, Record<string, string>>> = {};

/** reading lang.value inside a component re-renders it on a language change */
export const lang = signal<Lang>('tr');
/** false until the first texts are there: before that t() can only answer with the key */
export const texts = signal(false);

export async function loadLang(l: Lang): Promise<void> {
  dicts[l] ??= (await FILES[l]()).default;
}

/** remember = false for a detected language, so that only a real choice is saved */
export async function setLang(l: Lang, remember = true): Promise<void> {
  await loadLang(l);
  lang.value = l;
  texts.value = true;
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  if (remember)
    try {
      localStorage.setItem(STORE, l);
    } catch {
      /* storage blocked */
    }
}

const known = (v: unknown): v is Lang => v === 'tr' || v === 'en';

/** ?lang=, then the saved choice, then the browser's language */
export function detectLang(search: string = globalThis.location?.search ?? ''): Lang {
  const asked = new URLSearchParams(search).get('lang');
  if (known(asked)) return asked;
  try {
    const saved = localStorage.getItem(STORE);
    if (known(saved)) return saved;
  } catch {
    /* storage blocked */
  }
  const nav = globalThis.navigator?.language;
  return !nav || nav.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

export async function initI18n(): Promise<Lang> {
  const l = detectLang();
  await setLang(l, false);
  return l;
}

const numbers = new Map<string, Intl.NumberFormat>();
const plurals: Partial<Record<Lang, Intl.PluralRules>> = {};
/** digits = decimals that are written also when they are zero, for a column of numbers */
export function formatNumber(n: number, l: Lang = lang.value, digits = 0): string {
  const kind = l + digits;
  let f = numbers.get(kind);
  if (!f) {
    f = new Intl.NumberFormat(l === 'tr' ? 'tr-TR' : 'en-GB', {
      minimumFractionDigits: digits,
      maximumFractionDigits: 2,
    });
    numbers.set(kind, f);
  }
  return f.format(n);
}

/**
 * Text of a key with {name} placeholders filled; numbers are written the way the language writes them.
 * With a numeric vars.n and a key that has .one/.other forms the right form is chosen.
 */
export function t(key: Key, vars?: Vars): string {
  const l = lang.value,
    dict = dicts[l] ?? dicts.tr ?? dicts.en ?? {};
  let text: string | undefined = dict[key];
  if (text === undefined && typeof vars?.n === 'number') {
    const form = (plurals[l] ??= new Intl.PluralRules(l)).select(vars.n);
    text = dict[`${key}.${form}`] ?? dict[`${key}.other`];
  }
  if (text === undefined) return key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = vars[name];
    return v === undefined ? whole : typeof v === 'number' ? formatNumber(v, l) : v;
  });
}

/** text of a {tr, en} object stored in data */
export const tx = (text: Text2): string => text[lang.value] ?? text.tr;
