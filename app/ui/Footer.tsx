import './ui.css';
import { version } from '../../package.json';
import { t } from '../i18n/index.ts';
import { Link, url } from '../router.tsx';
import { SOURCE } from '../source.ts';
import { LangSwitch } from './Header.tsx';
import { Wordmark } from './Wordmark.tsx';

export function Footer() {
  return (
    <footer class="ui-footer">
      <div class="ui-footer-name">
        <p class="brand">
          <Wordmark />
        </p>
        <p class="dim">{t('app.tagline')}</p>
        <p class="dim">{t('app.version', { version })}</p>
      </div>
      <nav aria-label={t('ui.siteLinks')}>
        <ul>
          {(
            [
              ['gallery', 'nav.gallery'],
              ['league', 'nav.league'],
              ['my', 'nav.myHouses'],
              ['photos', 'nav.photos'],
              ['about', 'nav.about'],
              ['sources', 'nav.sources'],
              ['privacy', 'nav.privacy'],
            ] as const
          ).map(([page, key]) => (
            <li key={page}>
              <Link href={url(page)}>{t(key)}</Link>
            </li>
          ))}
          <li>
            <a href={SOURCE} rel="noopener">
              {t('nav.code')}
            </a>
          </li>
        </ul>
      </nav>
      <LangSwitch />
      <p class="ui-footer-by">
        <a href="https://orchesta.io" rel="noopener">
          <img src="/img/orchesta.webp" alt="Orchesta" width="146" height="22" loading="lazy" decoding="async" />
        </a>
      </p>
    </footer>
  );
}
