import './design.css';
import { useEffect, useState } from 'preact/hooks';
import { ApiError } from '../../api/client.ts';
import type { Card, Design as House } from '../../api/types.ts';
import { lang, t } from '../../i18n/index.ts';
import { go, Link, route, url } from '../../router.tsx';
import { openShare } from '../../share/index.ts';
import { api, countOnce, errorText } from '../../state/api.ts';
import { begin, drafts, resume, unpublished } from '../../state/house.ts';
import { provinceName } from '../../state/place.ts';
import { Button, btn } from '../../ui/Button.tsx';
import { Header } from '../../ui/Header.tsx';
import { HouseCard } from '../../ui/HouseCard.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { isStarter, posterOf } from '../../ui/starters.ts';
import { toast } from '../../ui/toast.ts';
import { FRAME_CSS } from './frame.ts';
import { Rating } from './Rating.tsx';
import { Report } from './Report.tsx';
import { Usta } from './Usta.tsx';
import { View } from './View.tsx';

type Load = { design: House } | { problem: 'loading' | 'notFound' | 'hidden' | 'error' };
/** counted and sampled once per house and visit */
const viewed = new Set<string>();

function useDesign(id: string, owner: boolean): [Load, () => void] {
  const first = (): Load => {
    const d = api.embedded();
    return d?.id === id ? { design: d } : { problem: 'loading' };
  };
  const [load, setLoad] = useState(first),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if ('design' in load) return;
    const ctrl = new AbortController();
    api.get(id, { signal: ctrl.signal, fresh: owner }).then(
      design => setLoad({ design }),
      e => {
        const code = e instanceof ApiError ? e.code : '';
        if (code === 'aborted') return;
        setLoad({ problem: code === 'not_found' ? 'notFound' : code === 'hidden' ? 'hidden' : 'error' });
      },
    );
    return () => ctrl.abort();
  }, [id, attempt]);
  return [
    load,
    () => {
      setLoad({ problem: 'loading' });
      setAttempt(attempt + 1);
    },
  ];
}

export default function Design() {
  const { id } = route.value.params;
  const [owner] = useState(() => {
    const { hash } = location;
    if (hash.startsWith('#k=')) {
      api.adoptOwnerKey(id, hash);
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    return api.editKey(id) !== null;
  });
  const [load, retry] = useDesign(id, owner);
  const design = 'design' in load ? load.design : null;

  const problem = 'problem' in load ? load.problem : null;
  useEffect(() => {
    const name =
      design?.name ?? (problem === 'notFound' ? t('design.notFound') : problem === 'hidden' ? t('design.hidden') : '');
    if (name) document.title = `${name.replace(/\.$/, '')} · evtasarla`;
  }, [design, problem, lang.value]);
  useEffect(() => {
    if (!design || viewed.has(id)) return;
    viewed.add(id);
    countOnce('land_design');
    if (!owner) void api.view(id);
  }, [design]);

  return (
    <>
      <style>{FRAME_CSS}</style>
      <Header float />
      {design ? (
        <Found d={design} owner={owner} />
      ) : (
        <Missing id={id} owner={owner} problem={'problem' in load ? load.problem : 'loading'} retry={retry} />
      )}
    </>
  );
}

/** deletes a house of this visitor, after a question */
function Delete({ id, name }: { id: string; name: string }) {
  const [asking, setAsking] = useState(false),
    [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await api.remove(id);
      unpublished(id);
      toast(t('design.deleted'));
      go(url('gallery'), { replace: true });
    } catch (e) {
      toast(errorText(e instanceof ApiError ? e.code : 'server_error'));
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="danger" icon="trash" aria-haspopup="dialog" onClick={() => setAsking(true)}>
        {t('design.delete')}
      </Button>
      <Sheet open={asking} onClose={() => setAsking(false)} title={t('design.delete')}>
        <p>{t('design.deleteConfirm', { name })}</p>
        <div class="ds-confirm">
          <Button variant="danger" big disabled={busy} onClick={() => void remove()}>
            {t('common.delete')}
          </Button>
          <Button big onClick={() => setAsking(false)}>
            {t('common.cancel')}
          </Button>
        </div>
      </Sheet>
    </>
  );
}

function Missing({ id, owner, problem, retry }: { id: string; owner: boolean; problem: string; retry(): void }) {
  if (problem === 'loading') {
    return (
      <main id="main" tabIndex={-1} class="ds-page" aria-busy="true">
        <div class="ds-view" />
        <div class="ds-col">
          <h1 class="visually-hidden">{t('common.loading')}</h1>
          <span class="ds-skeleton ds-skeleton-name" />
          <span class="ds-skeleton" />
          <span class="ds-skeleton ds-skeleton-tea" />
        </div>
      </main>
    );
  }
  const gone = problem === 'notFound' || problem === 'hidden';
  return (
    <main id="main" tabIndex={-1} class="ds-gone">
      {gone && <img src="/img/empty.webp" alt="" width="640" height="400" />}
      <h1>
        {t(problem === 'notFound' ? 'design.notFound' : problem === 'hidden' ? 'design.hidden' : 'state.loadError')}
      </h1>
      <div>
        {!gone && (
          <Button variant="primary" big onClick={retry}>
            {t('common.retry')}
          </Button>
        )}
        <Link class={btn(gone ? 'primary' : undefined, true)} href={url('editor')}>
          {t('design.own')}
        </Link>
        <Link class={btn(undefined, true)} href={url('gallery')}>
          {t('nav.gallery')}
        </Link>
        {owner && problem === 'hidden' && (
          <Delete id={id} name={api.myHouses().find(h => h.id === id)?.name || t('my.unnamed')} />
        )}
      </div>
    </main>
  );
}

function Found({ d, owner }: { d: House; owner: boolean }) {
  const [similar, setSimilar] = useState<Card[]>([]);
  useEffect(() => {
    api.list({ style: d.style, sort: 'new', limit: 9 }).then(
      p => setSimilar(p.items.filter(c => c.id !== d.id).slice(0, 8)),
      () => {},
    );
  }, [d.id]);

  const author = isStarter(d.id)
    ? t('gallery.starter')
    : t('design.by', { author: d.author || t('publish.nicknameDefault') });
  const style = t('design.style', { style: t(`style.${d.style}`) });
  const [parent, ...older] = d.chain;
  const share = () =>
    openShare({
      url: url('design', { id: d.id }),
      name: d.name,
      house: d.house,
      author: isStarter(d.id) ? '' : d.author,
      province: d.province,
    });
  const edit = () => {
    const draft = drafts.peek().find(x => x.published === d.id);
    if (!draft || !resume(draft.id)) begin(d.house, { published: d.id });
    go(url('editor'));
  };
  const ancestor = (a: House['chain'][number]) =>
    a.id ? <Link href={url('design', { id: a.id })}>{a.name}</Link> : <span class="dim">{t('design.chainGone')}</span>;

  return (
    <main id="main" tabIndex={-1} class="ds-page">
      <View
        id={d.id}
        house={d.house}
        poster={posterOf(d)}
        label={t('design.posterAlt', { name: d.name, style: t(`style.${d.style}`), n: d.house.floors.length })}
      />
      <div class="ds-col">
        <div class="ds-head">
          <h1 class="ds-name">{d.name}</h1>
          <p class="ds-by">
            <span>{author}</span>
            {d.province !== null && (
              <span>
                <Link href={url('province', { plate: d.province })}>{provinceName(d.province)}</Link>
              </span>
            )}
            <span>{style}</span>
          </p>
          {owner && <p class="dim">{t('design.editNotice')}</p>}
        </div>
        <div class="ds-actions">
          {owner ? (
            <>
              <Button variant="primary" big icon="edit" onClick={edit}>
                {t('design.edit')}
              </Button>
              <Button big icon="share" onClick={share}>
                {t('design.share')}
              </Button>
            </>
          ) : (
            <>
              <Link
                class={btn('primary', true, 'ds-remix')}
                href={url('editor', {}, { remix: d.id })}
                onClick={() => countOnce('remix_start')}
              >
                {t('design.remix')}
              </Link>
              <Link class={btn(undefined, true)} href={url('editor')}>
                {t('design.own')}
              </Link>
            </>
          )}
        </div>
        <Rating id={d.id} initial={d.rating} own={owner} />
        <Usta house={d.house} score={d.usta} />
        <section class="ds-facts" aria-label={t('design.facts')}>
          {!owner && (
            <Button icon="share" onClick={share}>
              {t('design.share')}
            </Button>
          )}
          {parent && (
            <p>
              {t('design.chain', { name: '' })}
              {ancestor(parent)}
            </p>
          )}
          {older.length > 0 && (
            <details>
              <summary>{t('design.chainMore')}</summary>
              <ol>
                {[parent, ...older].map((a, i) => (
                  <li key={a.id ?? i}>
                    {ancestor(a)}
                    {a.author && <span class="dim"> · {a.author}</span>}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {d.remixes > 0 && <p class="num">{t('design.remixCount', { n: d.remixes })}</p>}
          {d.province !== null && (
            <p>
              <Link href={url('province', { plate: d.province })}>
                {t('province.heading', { province: provinceName(d.province) })}
              </Link>
            </p>
          )}
          {owner ? <Delete id={d.id} name={d.name} /> : <Report id={d.id} />}
        </section>
        {similar.length > 0 && (
          <section class="ds-similar" aria-labelledby="ds-similar-h">
            <h2 id="ds-similar-h">{t('design.similar')}</h2>
            <ul class="row-scroll">
              {similar.map(c => (
                <li key={c.id}>
                  <HouseCard card={c} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
