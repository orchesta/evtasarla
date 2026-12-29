import './league.css';
import { useEffect, useState } from 'preact/hooks';
import type { League as Data, LeagueRow } from '../../api/types.ts';
import { formatNumber, lang, t } from '../../i18n/index.ts';
import { Link, url } from '../../router.tsx';
import { openShare } from '../../share/index.ts';
import { api } from '../../state/api.ts';
import { online } from '../../state/net.ts';
import { place, provinceName, setPlace } from '../../state/place.ts';
import { Button, btn } from '../../ui/Button.tsx';
import { Notice, Spinner } from '../../ui/controls.tsx';
import { Footer } from '../../ui/Footer.tsx';
import { Header } from '../../ui/Header.tsx';
import { ProvincePicker } from '../../ui/ProvincePicker.tsx';
import { housesToPass, pointDigits, pointsOf } from '../../ui/points.ts';
import { posterOf } from '../../ui/starters.ts';

/** "2026-12" -> "Aralık 2026" */
const monthName = (month: string) =>
  new Intl.DateTimeFormat(lang.value === 'tr' ? 'tr-TR' : 'en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(month + '-15T00:00:00Z'));
/** where a province stands in a table */
function Standing({ rows, at }: { rows: LeagueRow[]; at: number }) {
  return (
    <>
      <strong>{t('league.position', { n: at + 1 })}</strong> · {t('league.points', { n: pointsOf(rows[at], rows) })} ·{' '}
      {t('league.houses', { n: rows[at].designs })}
    </>
  );
}

export default function League() {
  const [data, setData] = useState<Data | null>(null),
    [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0),
    [picking, setPicking] = useState(false);
  useEffect(() => {
    setFailed(false);
    api.league().then(setData, () => setFailed(true));
  }, [attempt, online.value]);
  const mine = place.value,
    rows = data?.rows ?? [];
  // a month with few houses: the result of the last one stands above it, so that the page is never empty
  const last = data?.previous?.rows.length ? data.previous : null;
  const at = rows.findIndex(r => r.province === mine),
    lastAt = last?.rows.findIndex(r => r.province === mine) ?? -1;
  const missing = at > 0 ? housesToPass(rows[at], rows[at - 1]) : 0;

  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} class="lg-page">
        <div class="lg-head">
          <h1>{t('league.title')}</h1>
          <p class="lg-sub">{t('league.subtitle')}</p>
          {data && <p class="dim">{monthName(data.month)}</p>}
        </div>

        <section class="lg-mine" aria-label={t('league.yourProvince')}>
          {mine === null ? (
            <>
              <p>{t('league.choose')}</p>
              <Button variant="primary" big aria-haspopup="dialog" onClick={() => setPicking(true)}>
                {t('home.provinceButton')}
              </Button>
            </>
          ) : (
            <>
              <div class="lg-mine-name">
                <h2>
                  <Link href={url('province', { plate: mine })}>{provinceName(mine)}</Link>
                </h2>
                <button type="button" class="btn btn-quiet" aria-haspopup="dialog" onClick={() => setPicking(true)}>
                  {t('home.provinceButton')}
                </button>
              </div>
              {data &&
                (at >= 0 ? (
                  <p class="num">
                    <Standing rows={rows} at={at} />
                  </p>
                ) : (
                  <p>{t(lastAt >= 0 ? 'league.emptyMonth' : 'league.empty', { province: provinceName(mine) })}</p>
                ))}
              {last && lastAt >= 0 && (
                <p class="num dim">
                  {t('league.lastTime')} <Standing rows={last.rows} at={lastAt} />
                </p>
              )}
              {missing > 0 && <p>{t('league.gap', { province: provinceName(mine), n: missing })}</p>}
              <Link class={btn('primary', true)} href={url('editor', {}, { il: mine })}>
                {t('league.buildFor', { province: provinceName(mine) })}
              </Link>
            </>
          )}
        </section>

        {failed && (
          <Notice tone="error" action={{ label: t('common.retry'), run: () => setAttempt(attempt + 1) }}>
            {t(online.value ? 'league.error' : 'state.offline')}
          </Notice>
        )}
        {!data && !failed && (
          <p class="lg-wait">
            <Spinner />
          </p>
        )}
        {data && last && (
          <>
            <p class="lg-new">{t('league.newRace', { month: monthName(data.month) })}</p>
            <section class="lg-month">
              <h2>{t('league.lastMonth', { month: monthName(last.month) })}</h2>
              <Table rows={last.rows} mine={mine} label={monthName(last.month)} />
            </section>
            {rows.length > 0 && (
              <section class="lg-month">
                <h2>{t('league.soFar', { month: monthName(data.month) })}</h2>
                <Table rows={rows} mine={mine} label={monthName(data.month)} />
              </section>
            )}
          </>
        )}
        {data &&
          !last &&
          (rows.length ? (
            <Table rows={rows} mine={mine} label={monthName(data.month)} />
          ) : (
            <p class="lg-none head">{t('league.noneYet')}</p>
          ))}

        <p class="lg-how dim">{t('league.how')}</p>
        {(rows.length > 0 || last) && (
          <Button
            icon="share"
            onClick={() => openShare({ url: url('league'), name: t('league.title'), text: t('league.shareText') })}
          >
            {t('league.share')}
          </Button>
        )}
      </main>
      <Footer />
      <ProvincePicker
        open={picking}
        value={mine}
        onClose={() => setPicking(false)}
        onPick={p => {
          setPlace(p);
          setPicking(false);
        }}
      />
    </>
  );
}

function Table({ rows, mine, label }: { rows: LeagueRow[]; mine: number | null; label: string }) {
  const digits = pointDigits(rows);
  return (
    <table class="lg-table">
      <caption class="visually-hidden">
        {t('league.title')}, {label}
      </caption>
      <thead>
        <tr>
          <th scope="col">{t('league.rank')}</th>
          <th scope="col">{t('league.province')}</th>
          <th scope="col">{t('league.housesCol')}</th>
          <th scope="col">{t('league.pointsCol')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const poster = r.best && posterOf(r.best);
          return (
            <tr
              key={r.province}
              class={[i < 3 && 'lg-top', r.province === mine && 'lg-own'].filter(Boolean).join(' ') || undefined}
            >
              <td class="lg-rank num">{i + 1}</td>
              <th scope="row">
                <div class="lg-cell">
                  {r.best && (
                    <Link class="lg-best" href={url('design', { id: r.best.id })} aria-label={r.best.name}>
                      {poster && (
                        <img
                          src={poster}
                          alt=""
                          width="40"
                          height="50"
                          loading="lazy"
                          onError={e => {
                            e.currentTarget.hidden = true;
                          }}
                        />
                      )}
                    </Link>
                  )}
                  <span>
                    <Link class="lg-name" href={url('province', { plate: r.province })}>
                      {provinceName(r.province)}
                    </Link>
                    {r.best && <span class="lg-best-name dim">{r.best.name}</span>}
                  </span>
                </div>
              </th>
              <td class="num">{formatNumber(r.designs)}</td>
              <td class="lg-points num">{formatNumber(pointsOf(r, rows), lang.value, digits)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
