import './missing.css';
import { t } from '../i18n/index.ts';
import { Link, url } from '../router.tsx';
import { btn } from '../ui/Button.tsx';
import { Header } from '../ui/Header.tsx';

export default function Missing() {
  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} class="ms-page">
        {/* a walled plot with no house on it, drawn by the engine (tools/pictures) */}
        <img class="ms-plot" src="/img/empty.webp" alt="" width="640" height="400" />
        <h1>{t('state.notFound')}</h1>
        <p>{t('state.notFoundHint')}</p>
        <p class="ms-actions">
          <Link class={btn('primary', true)} href={url('editor')}>
            {t('home.start')}
          </Link>
          <Link class={btn(undefined, true)} href={url('gallery')}>
            {t('home.galleryAll')}
          </Link>
        </p>
      </main>
    </>
  );
}
