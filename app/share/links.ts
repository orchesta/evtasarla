// Addresses and messages for sharing. Pure, so that it can be tested without a page.
import { lang, t } from '../i18n/index.ts';
import { whose } from '../i18n/whose.ts';

export interface ShareData {
  url: string;
  name: string;
  /** given: a story picture and a film can be made of it */
  house?: import('../core/model.ts').House;
  /** the house it began as: "before and after" can be shown */
  first?: import('../core/model.ts').House;
  /** nickname of the builder; empty for the ready houses */
  author?: string;
  province?: number | null;
  /** another message than the one the address suggests; {url} marks the place of the link */
  text?: string;
}
/** where a visit came from (ux.md 5.3); the server ignores query parts it does not know */
export type Source = 'wa' | 'x' | 'tg' | 'cp' | 'st' | 'sh';

const isDesign = (u: URL) => /^\/e\/[^/]+$/.test(u.pathname);

/** rev changes with every edit, because chat apps keep one preview per address */
export function sourced(url: string, s: Source, rev?: number): string {
  const u = new URL(url);
  if (isDesign(u)) {
    u.searchParams.set('s', s);
    if (rev) u.searchParams.set('v', String(rev));
  }
  return u.href;
}

/** the message with {url} still in it */
function template(d: ShareData): string {
  if (d.text) return d.text;
  const u = new URL(d.url),
    url = '{url}';
  if (u.hash.startsWith('#d=')) return t('share.draft', { url });
  if (!isDesign(u)) return t('share.site', { url });
  return d.author
    ? t('share.design.whose', { whose: whose(d.author, lang.value), url })
    : t('share.design.nameless', { name: d.name, url });
}

export const message = (d: ShareData, link: string) => template(d).replace('{url}', () => link);
/** for services that take the link apart from the words */
const words = (d: ShareData) =>
  template(d)
    .replace(/\s*:?\s*\{url\}\s*$/, '')
    .replace('{url}', '')
    .trim();

export function targets(d: ShareData, rev?: number) {
  const q = encodeURIComponent;
  return {
    wa: `https://wa.me/?text=${q(message(d, sourced(d.url, 'wa', rev)))}`,
    x: `https://x.com/intent/post?text=${q(words(d))}&url=${q(sourced(d.url, 'x', rev))}`,
    tg: `https://t.me/share/url?url=${q(sourced(d.url, 'tg', rev))}&text=${q(words(d))}`,
    /** for the system share sheet */
    sheet: { text: words(d), url: sourced(d.url, 'sh', rev) },
  };
}

/** what a person can read off a picture */
export const shortAddress = (url: string) => {
  const u = new URL(url);
  return u.host + (isDesign(u) ? u.pathname : '');
};
