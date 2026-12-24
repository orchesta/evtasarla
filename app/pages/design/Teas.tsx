// Who poured how many teas for a house.
import { useEffect, useState } from 'preact/hooks';
import type { Teas as Page } from '../../api/types.ts';
import { t } from '../../i18n/index.ts';
import { api } from '../../state/api.ts';
import { withPlace } from '../../state/me.ts';
import { Button } from '../../ui/Button.tsx';
import { TeaGlass } from '../../ui/TeaGlass.tsx';

/** turn rises when the visitor has poured or changed their name: then the list is asked for anew */
export function Teas({ id, turn }: { id: string; turn: number }) {
  const [page, setPage] = useState<Page | null>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    // without the list the page is still whole, so a failure stays silent
    api.teas(id, { fresh: turn > 0 }, { signal: ctrl.signal }).then(setPage, () => {});
    return () => ctrl.abort();
  }, [id, turn]);

  if (!page?.items.length) return null;
  const more = async () => {
    setBusy(true);
    try {
      const older = await api.teas(id, { before: page.next! });
      // the visitor may have poured meanwhile, then the list has started over
      setPage(now => (now === page ? { ...older, items: [...page.items, ...older.items] } : now));
    } catch {
      /* the button stays */
    }
    setBusy(false);
  };
  return (
    <section class="ds-teas" aria-labelledby="ds-teas-h">
      <h2 id="ds-teas-h">{t('teas.title')}</h2>
      <ul>
        {page.items.map((tea, i) => (
          <li key={i}>
            <span class="ds-who">{withPlace(tea)}</span>
            <span class="ds-poured">
              {Array.from({ length: tea.stars }, (_, n) => (
                <TeaGlass key={n} fill={0.82} size={22} />
              ))}
              <span class="visually-hidden">{t('teas.count', { n: tea.stars })}</span>
            </span>
          </li>
        ))}
      </ul>
      {page.next !== null && (
        <Button disabled={busy} onClick={() => void more()}>
          {t('common.more')}
        </Button>
      )}
      {page.guests > 0 && <p class="dim num">{t('teas.guests', { n: page.guests })}</p>}
    </section>
  );
}
