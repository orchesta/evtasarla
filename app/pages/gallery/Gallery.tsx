import './gallery.css';
import { useEffect, useState } from 'preact/hooks';
import { ApiError } from '../../api/client.ts';
import type { Card, Sort } from '../../api/types.ts';
import { STYLE_IDS, type StyleId } from '../../core/model.ts';
import { t } from '../../i18n/index.ts';
import { Link, route, setQuery, url } from '../../router.tsx';
import { api } from '../../state/api.ts';
import { online } from '../../state/net.ts';
import { provinceName, provinceOf } from '../../state/place.ts';
import { Button, btn } from '../../ui/Button.tsx';
import { Notice } from '../../ui/controls.tsx';
import { Footer } from '../../ui/Footer.tsx';
import { Header } from '../../ui/Header.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ProvincePicker } from '../../ui/ProvincePicker.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { Tabs } from '../../ui/Tabs.tsx';
import { ThemeWeek } from '../../ui/ThemeWeek.tsx';
import '../../state/votes.ts';
import { Grid } from './Grid.tsx';

interface Shelf {
  cards: Card[];
  next: string | null;
  at: number;
}
/** kept while the app is open, so that "back" finds the same houses at the same height */
const shelves = new Map<string, Shelf>();
const FRESH_MS = 5 * 60_000,
  PAGE = 20;

export default function Gallery() {
  const q = route.value.query;
  const province = provinceOf(Number(q.get('il')))?.plate ?? null;
  const style = province === null ? (STYLE_IDS.find(s => s === q.get('yore')) ?? null) : null;
  const filtered = province !== null || style !== null;
  // the server orders a filtered list by date or by tea only
  const sorts: Sort[] = filtered ? ['new', 'top'] : ['trend', 'theme', 'new', 'top'];
  const sort = sorts.find(s => s === q.get('sirala')) ?? sorts[0];
  const key = `${sort}|${province ?? ''}|${style ?? ''}`;

  const [, redraw] = useState(0),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState<string | null>(null);
  const [picking, setPicking] = useState<'province' | 'style' | null>(null);
  const shelf = shelves.get(key);

  const load = async (cursor?: string) => {
    setBusy(true);
    setFailed(null);
    try {
      const page = await api.list({
        sort,
        limit: PAGE,
        cursor,
        province: province ?? undefined,
        style: style ?? undefined,
      });
      const have = cursor ? (shelves.get(key)?.cards ?? []) : [];
      shelves.set(key, {
        cards: [...have, ...page.items.filter(c => !have.some(x => x.id === c.id))],
        next: page.next,
        at: Date.now(),
      });
    } catch (e) {
      if (e instanceof ApiError) setFailed(key);
      else throw e;
    }
    setBusy(false);
    redraw(n => n + 1);
  };
  useEffect(() => {
    setFailed(null);
    const have = shelves.get(key);
    if (!have || (Date.now() - have.at > FRESH_MS && online.value)) void load();
  }, [key, online.value]);

  const names: Record<Sort, string> = {
    trend: t('gallery.trend'),
    new: t('gallery.new'),
    top: t('gallery.top'),
    week: '',
    theme: t('gallery.theme'),
  };
  const filter = (change: { il?: number | null; yore?: StyleId | null }) => {
    setPicking(null);
    setQuery({
      il: change.il ? String(change.il) : null,
      yore: change.yore ?? null,
      sirala: sort === 'trend' ? null : sort,
    });
  };
  const loadingFirst = !shelf && failed !== key;

  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} class="gl-page">
        <div class="gl-head">
          <h1>{t('gallery.title')}</h1>
          <p class="muted">{t('gallery.lead')}</p>
        </div>
        <div class="gl-bar">
          <Tabs
            class="gl-tabs"
            label={t('gallery.sort')}
            panel="gl-list"
            value={sort}
            tabs={sorts.map(id => ({ id, label: names[id] }))}
            onChange={id => setQuery({ sirala: id === sorts[0] ? null : id })}
          />
          <div class="gl-filters">
            <button
              type="button"
              class="chip"
              aria-haspopup="dialog"
              aria-current={province !== null || undefined}
              onClick={() => setPicking('province')}
            >
              {province === null ? t('gallery.filterProvince') : provinceName(province)}
              <Icon name="chevron-down" size={18} />
            </button>
            <button
              type="button"
              class="chip"
              aria-haspopup="dialog"
              aria-current={style !== null || undefined}
              onClick={() => setPicking('style')}
            >
              {style === null ? t('gallery.filterStyle') : t(`style.${style}`)}
              <Icon name="chevron-down" size={18} />
            </button>
            {filtered && (
              <button
                type="button"
                class="chip gl-clear"
                aria-label={t('gallery.filterClear')}
                title={t('gallery.filterClear')}
                onClick={() => filter({})}
              >
                <Icon name="close" size={18} />
              </button>
            )}
          </div>
        </div>
        <div id="gl-list" role="tabpanel" aria-labelledby={`gl-list-${sort}`}>
          {failed === key && (
            <Notice tone="error" action={{ label: t('common.retry'), run: () => void load(shelf?.next ?? undefined) }}>
              {t(online.value ? 'gallery.error' : 'gallery.offline')}
            </Notice>
          )}
          {sort === 'theme' && <ThemeWeek />}
          {shelf && shelf.cards.length === 0 && (
            <div class="gl-empty">
              <p class="head">
                {t(sort === 'top' ? 'gallery.emptyTop' : sort === 'theme' ? 'hafta.empty' : 'gallery.empty')}
              </p>
              <Link class={btn('primary', true)} href={url('editor', {}, province === null ? {} : { il: province })}>
                {t('design.own')}
              </Link>
            </div>
          )}
          <Grid cards={shelf?.cards ?? []} loading={loadingFirst ? 10 : busy && shelf?.next ? 5 : 0} />
          {shelf && shelf.cards.length > 0 && (
            <div class="gl-end">
              {shelf.next ? (
                <Button big disabled={busy} onClick={() => void load(shelf.next!)}>
                  {t('common.more')}
                </Button>
              ) : (
                <>
                  <p class="head">{t('gallery.end')}</p>
                  <Link
                    class={btn('primary', true)}
                    href={url('editor', {}, province === null ? {} : { il: province })}
                  >
                    {t('design.own')}
                  </Link>
                </>
              )}
            </div>
          )}
        </div>
      </main>
      <Footer />
      <ProvincePicker
        open={picking === 'province'}
        value={province}
        skip={t('common.all')}
        onClose={() => setPicking(null)}
        onPick={il => filter({ il })}
      />
      <Sheet open={picking === 'style'} onClose={() => setPicking(null)} title={t('gallery.filterStyle')}>
        <ul>
          {[null, ...STYLE_IDS].map(s => (
            <li key={s ?? 'all'}>
              <button
                type="button"
                class="ui-province"
                aria-current={s === style || undefined}
                onClick={() => filter({ yore: s })}
              >
                <span>{s ? t(`style.${s}`) : t('common.all')}</span>
                {s === style && <Icon name="check" size={20} />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
