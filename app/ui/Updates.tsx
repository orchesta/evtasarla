// What is new on the site: a bell in the top bar, with a dot until the newest version has been read.
import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import updates from '../data/updates.json';
import { lang, t, tx } from '../i18n/index.ts';
import { IconButton } from './Button.tsx';
import { Sheet } from './Sheet.tsx';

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
    fresh = seen.value !== newest,
    day = new Intl.DateTimeFormat(lang.value === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'long' });
  const show = () => {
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
