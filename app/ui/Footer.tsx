import './ui.css';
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
    </footer>
  );
}
