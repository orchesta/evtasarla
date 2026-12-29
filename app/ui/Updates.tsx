// The bell in the top bar: what came to the visitor's own houses and what is new on the site. A dot stays until it is read.
import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import updates from '../data/updates.json';
import { lang, t, tx } from '../i18n/index.ts';
import { Link, url } from '../router.tsx';
import { lookForNews, type News, news, newsRead, newsText } from '../state/news.ts';
import { IconButton } from './Button.tsx';
import { Sheet } from './Sheet.tsx';
import { dismissToast } from './toast.ts';

const SEEN = 'evtasarla.updates-seen',
  newest = updates[0].version;
let kept: string | null = null;
try {
  kept = localStorage.getItem(SEEN);
} catch {
  /* storage blocked */
}
const seen = signal(kept);

export function Updates() {
  const [open, setOpen] = useState(false),
    /** stays on screen while the sheet is open, although it counts as read */
    [mine, setMine] = useState<News[]>([]),
    fresh = seen.value !== newest || news.value.length > 0,
    day = new Intl.DateTimeFormat(lang.value === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'long' });
  useEffect(() => {
    // the page itself comes first
    const timer = setTimeout(() => void lookForNews(), 2500);
    return () => clearTimeout(timer);
  }, []);
  const show = () => {
    setMine(news.peek());
    // the list says the same as the message about it
    if (news.peek().length) dismissToast();
    newsRead();
    setOpen(true);
    seen.value = newest;
    try {
      localStorage.setItem(SEEN, newest);
    } catch {
      /* the dot comes back next time */
    }
  };
  return (
    <>
      <IconButton
        class={fresh ? 'ui-bell ui-bell-new' : 'ui-bell'}
        icon="bell"
        label={t(fresh ? 'updates.unread' : 'updates.title')}
        title={t('updates.title')}
        variant="quiet"
        aria-haspopup="dialog"
        onClick={show}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={t('updates.title')}>
        {mine.length > 0 && (
          <section class="ui-update ui-news" aria-labelledby="update-news">
            <h3 id="update-news">{t('news.title')}</h3>
            <ul>
              {mine.map(n => (
                <li key={n.id}>
                  <Link href={url('design', { id: n.id })}>{n.name}</Link>
                  <span>{newsText(n)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {updates.map(u => (
          <section key={u.version} class="ui-update" aria-labelledby={`update-${u.version}`}>
            <h3 id={`update-${u.version}`}>
              {u.version} <time dateTime={u.date}>{day.format(new Date(`${u.date}T12:00:00`))}</time>
            </h3>
            <ul>
              {u.items.map(i => (
                <li key={i.tr}>{tx(i)}</li>
              ))}
            </ul>
          </section>
        ))}
      </Sheet>
    </>
  );
}
