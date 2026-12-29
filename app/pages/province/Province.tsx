import '../design/design.css';
import './province.css';
import { useEffect, useState } from 'preact/hooks';
import type { Card, LeagueRow } from '../../api/types.ts';
import type { House } from '../../core/model.ts';
import { lang, t } from '../../i18n/index.ts';
import { Link, route, url } from '../../router.tsx';
import { openShare } from '../../share/index.ts';
import { api } from '../../state/api.ts';
import { online } from '../../state/net.ts';
import { provinceOf } from '../../state/place.ts';
import { Button, btn } from '../../ui/Button.tsx';
import { Notice } from '../../ui/controls.tsx';
import { Footer } from '../../ui/Footer.tsx';
import { Header } from '../../ui/Header.tsx';
import { pointsOf } from '../../ui/points.ts';
import { posterOf } from '../../ui/starters.ts';
import { FRAME_CSS } from '../design/frame.ts';
import { View } from '../design/View.tsx';
import { Grid } from '../gallery/Grid.tsx';

/** the picture the server put into the first page, read before the app clears it away */
const SERVED = {
  path: location.pathname,
  src: document.querySelector('.pv-page .ds-view > img')?.getAttribute('src') ?? null,
};

interface Found {
  best: Card[];
  newest: Card[];
  row: LeagueRow | undefined;
  rank: number;
  points: number;
}

export default function Province() {
  const province = provinceOf(Number(route.value.params.plate))!,
    plate = province.plate;
  const [found, setFound] = useState<Found | null>(null),
    [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  const [shown, setShown] = useState<{ house: House; id: string | null; name: string; poster: string | null } | null>(
    null,
  );
  // it stays up until the house is here
  const served = SERVED.path === route.value.path ? SERVED.src : null;

  useEffect(() => {
    document.title = `${t('province.heading', { province: province.name })} · evtasarla`;
  }, [lang.value]);

  useEffect(() => {
    setFailed(false);
    let alive = true;
    const sample = () =>
      import('../../core/generate.ts').then(g => {
        if (alive)
          setShown(
            have =>
              have ?? {
                house: g.generateHouse({ seed: plate * 7919, province: plate }),
                id: null,
                name: '',
                poster: null,
              },
          );
      });
    Promise.all([
      api.list({ province: plate, sort: 'top', limit: 10 }),
      api.list({ province: plate, sort: 'new', limit: 30 }),
      api.league().catch(() => null),
    ])
      .then(async ([top, fresh, league]) => {
        if (!alive) return;
        const at = league?.rows.findIndex(r => r.province === plate) ?? -1;
        setFound({
          best: top.items,
          newest: fresh.items.filter(c => !top.items.some(x => x.id === c.id)),
          row: league?.rows[at],
          rank: at + 1,
          points: league && at >= 0 ? pointsOf(league.rows[at], league.rows) : 0,
        });
        const card = top.items[0] ?? fresh.items[0];
        if (!card) return void sample();
        const design = await api.get(card.id);
        if (alive) setShown({ house: design.house, id: design.id, name: design.name, poster: posterOf(design) });
      })
      .catch(() => {
        if (alive) {
          setFailed(true);
          void sample();
        }
      });
    return () => {
      alive = false;
    };
  }, [attempt, online.value]);

  const count = found ? found.best.length + found.newest.length : 0;
  return (
    <>
      <style>{FRAME_CSS}</style>
      <Header float />
      <main id="main" tabIndex={-1}>
        <div class="ds-page pv-page">
          <View
            id={shown?.id ?? null}
            house={shown?.house ?? null}
            poster={shown ? shown.poster : served}
            label={shown?.name || t('home.heroLabel', { style: t(`style.${province.style}`) })}
          />
          <div class="ds-col">
            <div class="ds-head">
              <h1 class="ds-name">{t('province.heading', { province: province.name })}</h1>
              <p class="ds-by">
                <span>{t('design.style', { style: t(`style.${province.style}`) })}</span>
              </p>
              <p class="dim pv-evidence">{t(`province.${province.evidence}`)}</p>
            </div>
            <div class="ds-actions">
              <Link class={btn('primary', true, 'ds-remix')} href={url('editor', {}, { il: plate })}>
                {t('league.buildFor', { province: province.name })}
              </Link>
            </div>
            <p class="pv-caption dim">
              {shown &&
                (shown.id ? (
                  <Link href={url('design', { id: shown.id })}>{t('province.favourite', { name: shown.name })}</Link>
                ) : (
                  t('province.sample')
                ))}
            </p>
            <div class="pv-links">
              <Button
                icon="share"
                onClick={() =>
                  openShare({
                    url: url('province', { plate }),
                    name: t('province.heading', { province: province.name }),
                    text: t('province.shareText', { province: province.name }),
                  })
                }
              >
                {t('design.share')}
              </Button>
              <Link class={btn('quiet')} href={url('league')}>
                {t('province.toLeague')}
              </Link>
            </div>
            {found?.row && (
              <p class="num pv-standing">
                <strong>{t('league.position', { n: found.rank })}</strong> · {t('league.points', { n: found.points })} ·{' '}
                {t('league.houses', { n: found.row.designs })}
              </p>
            )}
          </div>
        </div>
        <div class="pv-houses">
          {failed && (
            <Notice tone="error" action={{ label: t('common.retry'), run: () => setAttempt(attempt + 1) }}>
              {t(online.value ? 'gallery.error' : 'gallery.offline')}
            </Notice>
          )}
          {!found && !failed && <Grid cards={[]} loading={5} />}
          {found && count === 0 && <p class="pv-none head">{t('province.none', { province: province.name })}</p>}
          {found && found.best.length > 0 && (
            <section>
              <h2>{t('province.best')}</h2>
              <Grid cards={found.best} />
            </section>
          )}
          {found && found.newest.length > 0 && (
            <section>
              <h2>{t('province.newest')}</h2>
              <Grid cards={found.newest} />
            </section>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
