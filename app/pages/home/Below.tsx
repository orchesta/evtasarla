// Under the first screen: the traditions, houses of the community, and side by side the province league and one fact.
// Every part has the same head: its name on the left, the one way further on the right.
import './home.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Card, LeagueRow } from '../../api/types.ts';
import { STYLE_IDS, type Text2 } from '../../core/model.ts';
import facts from '../../data/facts.json';
import sources from '../../data/sources.json';
import styles from '../../data/styles.json';
import { t, tx } from '../../i18n/index.ts';
import { Link, url } from '../../router.tsx';
import { api } from '../../state/api.ts';
import { online } from '../../state/net.ts';
import { provinceName } from '../../state/place.ts';
import { Notice, Segment } from '../../ui/controls.tsx';
import { HouseCard } from '../../ui/HouseCard.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { pointsOf } from '../../ui/points.ts';
import { ThemeWeek } from '../../ui/ThemeWeek.tsx';

const TRADITIONS = styles.styles as unknown as Record<string, { name: Text2; signals: Text2[] }>;

function Head({ id, title, children }: { id: string; title: string; children?: ComponentChildren }) {
  return (
    <div class="hm-head">
      <h2 id={id}>{title}</h2>
      {children}
    </div>
  );
}
function All({ href, label }: { href: string; label: string }) {
  return (
    <Link class="hm-all" href={href}>
      {label}
      <Icon name="chevron-right" size={18} />
    </Link>
  );
}

function Traditions() {
  return (
    <section class="hm-part" aria-labelledby="hm-yore">
      <Head id="hm-yore" title={t('home.yoreTitle')}>
        <p class="hm-aside">{t('home.yoreLead')}</p>
      </Head>
      <ul class="hm-tiles hm-yores">
        {STYLE_IDS.map(id => (
          <li key={id}>
            <Link class="hm-yore" href={url('editor', {}, { yore: id })}>
              <img
                src={`/img/yore/${id}.webp`}
                alt=""
                width="480"
                height="600"
                loading="lazy"
                decoding="async"
                onError={e => {
                  const img = e.currentTarget,
                    other = `/img/opt/style/${id}.webp`;
                  if (!img.src.endsWith(other)) {
                    img.src = other;
                    img.classList.add('hm-small');
                  } else img.style.visibility = 'hidden';
                }}
              />
              <span class="hm-yore-name head">{tx(TRADITIONS[id].name)}</span>
              <span class="hm-yore-line">{tx(TRADITIONS[id].signals[0])}</span>
            </Link>
          </li>
        ))}
        {/* the twelfth place belongs to the house that is not there */}
        <li>
          <Link class="hm-yore" href={url('photos')}>
            <span class="hm-yours">
              <Icon name="picture" size={32} />
              <span class="head">{t('photos.title')}</span>
            </span>
            <span class="hm-yore-name head">{t('photos.homeButton')}</span>
          </Link>
        </li>
      </ul>
    </section>
  );
}

interface Houses {
  top: Card[];
  new: Card[];
}
/** one full row on a large screen */
const SHOWN = 6;
function Community() {
  const [sort, setSort] = useState<keyof Houses>('top'),
    [houses, setHouses] = useState<Houses | 'failed' | null>(null),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    // what is on screen stays when the connection goes
    setHouses(h => (h === 'failed' ? null : h));
    Promise.all([
      api.list({ sort: 'top', limit: SHOWN }, { signal: stop.signal }),
      api.list({ sort: 'new', limit: SHOWN }, { signal: stop.signal }),
    ]).then(
      ([top, fresh]) => setHouses({ top: top.items, new: fresh.items }),
      () => {
        if (!stop.signal.aborted) setHouses('failed');
      },
    );
    return () => stop.abort();
  }, [attempt, online.value]);

  const got = houses === 'failed' ? null : houses,
    // on a young site hardly any house has had enough tea for the list of favourites
    favourites = (got?.top.length ?? 0) >= 3,
    cards = got?.[favourites ? sort : 'new'] ?? [];
  return (
    <section class="hm-part" aria-labelledby="hm-houses" aria-busy={houses === null}>
      <Head id="hm-houses" title={t('home.housesTitle')}>
        {favourites && (
          <Segment<keyof Houses>
            class="hm-sort"
            label={t('home.housesSort')}
            value={sort}
            onChange={id => setSort(id)}
            options={[
              { id: 'top', label: t('home.topTitle') },
              { id: 'new', label: t('home.newTitle') },
            ]}
          />
        )}
        <All href={url('gallery')} label={t('home.galleryAll')} />
      </Head>
      {houses === 'failed' ? (
        <Notice action={online.value ? { label: t('common.retry'), run: () => setAttempt(attempt + 1) } : undefined}>
          {t(online.value ? 'gallery.error' : 'gallery.offline')}
        </Notice>
      ) : houses && !cards.length ? (
        <p>{t('gallery.empty')}</p>
      ) : (
        <ul class="hm-tiles hm-houses">
          {houses
            ? cards.map(c => (
                <li key={c.id}>
                  <HouseCard card={c} />
                </li>
              ))
            : Array.from({ length: SHOWN }, (_, i) => <li key={i} class="hm-waiting" />)}
        </ul>
      )}
    </section>
  );
}

function Fact() {
  const [at, setAt] = useState(() => Math.floor(Math.random() * facts.facts.length));
  const fact = facts.facts[at],
    source = sources.find(s => s.id === fact.src);
  return (
    <section class="hm-fact" aria-labelledby="hm-fact">
      <Head id="hm-fact" title={t('home.factTitle')}>
        <button type="button" class="hm-all" onClick={() => setAt((at + 1) % facts.facts.length)}>
          {t('home.factNext')}
        </button>
      </Head>
      <div aria-live="polite">
        <p class="hm-fact-text">{tx(fact)}</p>
        {source && (
          <p class="hm-fact-source">
            {t('home.factSource')}:{' '}
            <a href={source.link} rel="noopener">
              {source.title}
            </a>
            , {source.authors.join(', ')} ({source.year})
          </p>
        )}
      </div>
    </section>
  );
}

function League() {
  const [rows, setRows] = useState<LeagueRow[]>([]);
  useEffect(() => {
    const stop = new AbortController();
    api.league(undefined, { signal: stop.signal }).then(
      // the same table the league page shows first
      l => setRows(l.previous?.rows.length ? l.previous.rows : l.rows),
      () => {},
    );
    return () => stop.abort();
  }, []);
  if (!rows.length) return null;
  return (
    <section class="hm-league" aria-labelledby="hm-league">
      <Head id="hm-league" title={t('league.title')}>
        <All href={url('league')} label={t('home.leagueAll')} />
      </Head>
      <ol>
        {rows.slice(0, 3).map((r, i) => (
          <li key={r.province}>
            <Link href={url('province', { plate: r.province })}>
              <span class="num">{i + 1}</span>
              <span class="head">{provinceName(r.province)}</span>
              <span class="num">{t('league.points', { n: pointsOf(r, rows) })}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Below() {
  return (
    <div class="hm-below">
      <div class="hm-part">
        <ThemeWeek />
      </div>
      <Traditions />
      <Community />
      <div class="hm-part hm-pair">
        <League />
        <Fact />
      </div>
    </div>
  );
}
