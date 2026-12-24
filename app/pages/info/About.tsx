import './info.css';
import { t } from '../../i18n/index.ts';
import { Link, url } from '../../router.tsx';
import { btn } from '../../ui/Button.tsx';
import { Footer } from '../../ui/Footer.tsx';
import { Header } from '../../ui/Header.tsx';

export default function About() {
  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} class="in-page">
        <h1>{t('about.title')}</h1>
        <p class="in-lead">{t('about.body')}</p>
        <p class="in-lead">{t('about.play')}</p>
        <h2>{t('about.scoresTitle')}</h2>
        <p>{t('about.usta')}</p>
        <p>{t('about.tea')}</p>
        <h2>{t('about.limitsTitle')}</h2>
        <p>{t('about.limits')}</p>
        <p class="in-note">{t('about.disclaimer')}</p>
        <p class="in-actions">
          <Link class={btn('primary')} href={url('editor')}>
            {t('home.start')}
          </Link>
          <Link class={btn()} href={url('sources')}>
            {t('nav.sources')}
          </Link>
        </p>
      </main>
      <Footer />
    </>
  );
}
