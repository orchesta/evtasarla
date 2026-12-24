import './ui.css';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { type Key, lang, setLang, t } from '../i18n/index.ts';
import { Link, type PageName, route, setQuery, url } from '../router.tsx';
import { online } from '../state/net.ts';
import { IconButton } from './Button.tsx';
import { Notice } from './controls.tsx';
import { Settings } from './Settings.tsx';
import { Sheet } from './Sheet.tsx';
import { toast } from './toast.ts';
import { Updates } from './Updates.tsx';
import { Wordmark } from './Wordmark.tsx';

const MAIN: [PageName, Key][] = [
  ['editor', 'nav.design'],
  ['gallery', 'nav.gallery'],
  ['league', 'nav.league'],
  ['my', 'nav.myHouses'],
];
const REST: [PageName, Key][] = [
  ['about', 'nav.about'],
  ['sources', 'nav.sources'],
  ['privacy', 'nav.privacy'],
];

export function LangSwitch() {
  const other = lang.value === 'tr' ? 'en' : 'tr';
  const change = async () => {
    await setLang(other);
    if (route.value.query.has('lang')) setQuery({ lang: other });
  };
  return (
    <button
      type="button"
      class="btn btn-quiet ui-lang"
      lang={other}
      onClick={() => void change().catch(() => toast(t('state.loadError')))}
    >
      {t('lang.switch')}
    </button>
  );
}

/**
 * The top bar of every page but the editor. float = lies over the 3D view (position it at the top of a positioned box).
 * children are extra actions of the page, placed before the menu.
 */
export function Header({ float, children }: { float?: boolean; children?: ComponentChildren }) {
  const [menu, setMenu] = useState(false);
  const links = (list: [PageName, Key][]) =>
    list.map(([page, key]) => (
      <li key={page}>
        <Link href={url(page)}>{t(key)}</Link>
      </li>
    ));
  return (
    <header class={float ? 'ui-header ui-header-float' : 'ui-header'}>
      <div class="ui-header-row">
        <Link class="brand" href={url('home')} aria-label={'evtasarla, ' + t('nav.home')}>
          <Wordmark />
        </Link>
        <nav class="ui-header-nav" aria-label={t('nav.menu')}>
          <ul>{links(MAIN)}</ul>
        </nav>
        <div class="ui-header-actions">
          <LangSwitch />
          {children}
          <Updates />
          <IconButton
            class="ui-header-menu"
            icon="menu"
            label={t('nav.menu')}
            variant="quiet"
            aria-haspopup="dialog"
            onClick={() => setMenu(true)}
          />
        </div>
      </div>
      {!online.value && <Notice>{t('state.offline')}</Notice>}
      <Sheet open={menu} onClose={() => setMenu(false)} title={t('nav.menu')}>
        <nav aria-label={t('nav.menu')}>
          <ul class="ui-menu">{links([['home', 'nav.home'], ...MAIN])}</ul>
          <ul class="ui-menu ui-menu-small">{links(REST)}</ul>
        </nav>
        <Settings />
      </Sheet>
    </header>
  );
}
