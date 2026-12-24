import './info.css';
import { useEffect } from 'preact/hooks';
import sources from '../../data/sources.json';
import { t } from '../../i18n/index.ts';
import { Footer } from '../../ui/Footer.tsx';
import { Header } from '../../ui/Header.tsx';
import { Software } from './Software.tsx';

function List({ type }: { type: string }) {
  return (
    <ul class="in-list">
      {sources
        .filter(s => s.type === type)
        .sort((a, b) => a.title.localeCompare(b.title, 'tr'))
        .map(s => (
          <li key={s.id} id={s.id}>
            <a href={s.link} rel="noopener" lang="tr">
              {s.title}
            </a>
            <span>{[s.authors.join(', '), s.venue, s.year].filter(Boolean).join(' · ')}</span>
          </li>
        ))}
    </ul>
  );
}

export default function Sources() {
  // the master's reasons link to one entry; the router puts a new page at its top, so this comes after it
  useEffect(() => {
    const entry = location.hash && document.getElementById(location.hash.slice(1));
    if (!entry) return;
    const timer = setTimeout(() => {
      entry.scrollIntoView({ block: 'center' });
      entry.classList.add('in-asked');
    }, 100);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} class="in-page">
        <h1>{t('sources.title')}</h1>
        <p class="in-lead">{t('sources.intro')}</p>
        <h2>{t('sources.videos')}</h2>
        <List type="video" />
        <h2>{t('sources.articles')}</h2>
        <List type="article" />
        <Software />
      </main>
      <Footer />
    </>
  );
}
