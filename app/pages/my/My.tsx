// The houses of this device: drafts, published ones with their state on the server, and a backup of the edit keys.
import './my.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { MineItem } from '../../api/types.ts';
import { lang, t } from '../../i18n/index.ts';
import { go, Link, url } from '../../router.tsx';
import { api } from '../../state/api.ts';
import { begin, type DraftMeta, drafts, takeDraft, unpublished } from '../../state/house.ts';
import { online } from '../../state/net.ts';
import { place, provinceName, provinceOf } from '../../state/place.ts';
import { Button, btn, IconButton } from '../../ui/Button.tsx';
import { Notice, Spinner } from '../../ui/controls.tsx';
import { Footer } from '../../ui/Footer.tsx';
import { Header } from '../../ui/Header.tsx';
import { HouseCard } from '../../ui/HouseCard.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { toast } from '../../ui/toast.ts';

const when = (ms: number) =>
  new Intl.DateTimeFormat(lang.value === 'tr' ? 'tr-TR' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ms);
const nameOf = (name: string) => name || t('my.unnamed');

function Draft({ d }: { d: DraftMeta }) {
  const name = nameOf(d.name);
  const remove = () => {
    const restore = takeDraft(d.id);
    toast(t('undo.delete', { name }), { action: { label: t('editor.undo'), run: restore } });
    document.getElementById('my-drafts')?.focus();
  };
  return (
    <li class="my-draft">
      <Link class="my-open" href={url('editor', {}, { taslak: d.id })}>
        <span class="my-picture">{d.picture ? <img src={d.picture} alt="" /> : <Icon name="ev" size={32} />}</span>
        <span class="my-text">
          <span class="head my-name">{name}</span>
          <span class="my-meta">
            {[...new Set([t(`style.${d.style}`), provinceName(d.province)])].filter(Boolean).join(' · ')}
          </span>
          <span class="my-meta">{when(d.saved)}</span>
        </span>
      </Link>
      <IconButton icon="trash" variant="quiet" label={`${t('my.deleteDraft')}: ${name}`} onClick={remove} />
    </li>
  );
}

function Published() {
  const [mine, setMine] = useState(() => api.myHouses()),
    [items, setItems] = useState<MineItem[] | 'failed' | null>(null),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setMine(api.myHouses());
    if (!api.myHouses().length) return setItems([]);
    const stop = new AbortController();
    setItems(null);
    api.mine({ signal: stop.signal }).then(setItems, () => {
      if (!stop.signal.aborted) setItems('failed');
    });
    return () => stop.abort();
  }, [attempt, online.value]);
  if (!mine.length) return null;
  const forget = (id: string) => {
    api.forget(id);
    unpublished(id);
    setMine(api.myHouses());
  };
  const list = Array.isArray(items) ? items : [];
  const stateOf = (id: string) => list.find(x => x.id === id);
  return (
    <section aria-labelledby="my-published">
      <h2 id="my-published">{t('my.published')}</h2>
      {items === null && (
        <p class="my-wait">
          <Spinner />
        </p>
      )}
      {items === 'failed' && (
        <Notice action={{ label: t('common.retry'), run: () => setAttempt(attempt + 1) }}>
          {t(online.value ? 'my.checkFailed' : 'gallery.offline')}
        </Notice>
      )}
      <ul class="my-published">
        {mine.map(h => {
          const item = stateOf(h.id),
            name = item?.design?.name || nameOf(h.name);
          if (item && !item.ok)
            return (
              <li key={h.id} class="my-gone">
                <p>
                  <strong class="head">{name}</strong>
                  <br />
                  {t('design.notFound')}
                </p>
                <Button onClick={() => forget(h.id)}>{t('my.forget')}</Button>
              </li>
            );
          return (
            <li key={h.id}>
              {item?.design ? (
                <HouseCard card={item.design} />
              ) : (
                <Link class="my-link head" href={url('design', { id: h.id })}>
                  {name}
                </Link>
              )}
              {item?.hidden && <p class="my-flag">{t('design.hidden')}</p>}
              {item?.ok && item.listed === false && <p class="my-flag">{t('my.unlisted')}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Backup({ onRestore }: { onRestore(): void }) {
  const [open, setOpen] = useState(false),
    [text, setText] = useState(''),
    field = useRef<HTMLTextAreaElement>(null);
  const has = api.myHouses().length > 0;
  async function copy() {
    const el = field.current!;
    el.select();
    try {
      await navigator.clipboard.writeText(el.value);
      toast(t('common.copied'));
    } catch {
      if (document.execCommand('copy')) toast(t('common.copied'));
    }
  }
  function restore() {
    const added = api.importMine(text.trim());
    toast(added ? t('my.restored', { n: added }) : t('my.restoreNone'));
    if (added) {
      setText('');
      onRestore();
    }
  }
  return (
    <details class="my-backup" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>
        <Icon name="chevron-right" size={20} />
        {t('my.backupTitle')}
      </summary>
      <p>{t('my.backupLead')}</p>
      {open && has && (
        <div class="field">
          <label for="my-export">{t('my.backupText')}</label>
          <textarea id="my-export" ref={field} class="input" rows={3} readOnly value={api.exportMine()} />
          <p>
            <Button onClick={() => void copy()}>{t('common.copy')}</Button>
          </p>
        </div>
      )}
      <div class="field">
        <label for="my-import">{t('my.restoreLabel')}</label>
        <textarea
          id="my-import"
          class="input"
          rows={3}
          value={text}
          onInput={e => setText(e.currentTarget.value)}
          spellcheck={false}
          autocomplete="off"
        />
        <p>
          <Button disabled={!text.trim()} onClick={restore}>
            {t('my.restore')}
          </Button>
        </p>
      </div>
    </details>
  );
}

/** the editor alone would reopen the last draft */
async function newHouse() {
  const code = await import('../../core/generate.ts').catch(() => null);
  if (!code) return toast(t('state.loadError'));
  begin(
    code.generateHouse({
      seed: Math.floor(Math.random() * 2 ** 31),
      province: place.peek(),
      style: provinceOf(place.peek())?.style,
    }),
  );
  go(url('editor'));
}

export default function My() {
  const [restored, setRestored] = useState(0);
  // a draft that was published lives on in the second list
  const open = drafts.value.filter(d => !d.published);
  const empty = !drafts.value.length && !api.myHouses().length;
  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} class="my-page">
        <h1>{t('my.title')}</h1>
        <p class="my-only">{t('my.deviceOnly')}</p>
        {empty && (
          <div class="my-empty">
            <img src="/img/empty.webp" alt="" width="640" height="400" />
            <p class="head">{t('my.empty')}</p>
            <Link class={btn('primary', true)} href={url('editor')}>
              {t('home.start')}
            </Link>
          </div>
        )}
        {open.length > 0 && (
          <section aria-labelledby="my-drafts">
            <h2 id="my-drafts" tabIndex={-1}>
              {t('my.drafts')}
            </h2>
            <ul class="my-drafts">
              {open.map(d => (
                <Draft key={d.id} d={d} />
              ))}
            </ul>
          </section>
        )}
        <Published key={restored} />
        {!empty && (
          <p>
            <Button variant={open.length ? undefined : 'primary'} onClick={() => void newHouse()}>
              {t('my.newHouse')}
            </Button>
          </p>
        )}
        <Backup onRestore={() => setRestored(restored + 1)} />
      </main>
      <Footer />
    </>
  );
}
