// The publish sheet, and after it the moment the house is out: "hayırlı olsun" and where to send it.
import { useEffect, useRef, useState } from 'preact/hooks';
import { ApiError } from '../api/client.ts';
import type { House } from '../core/model.ts';
import { LIMITS } from '../core/model.ts';
import { encodeHouse } from '../core/share.ts';
import { fitsTheme, themeNow } from '../core/theme.ts';
import { checkAuthor, checkName, type NameCode } from '../core/validate.ts';
import { type Key, lang, t } from '../i18n/index.ts';
import { go, Link, url } from '../router.tsx';
import { api, countOnce, errorText } from '../state/api.ts';
import { newHouse } from '../state/fresh.ts';
import { begin, draft, house, published, startOf } from '../state/house.ts';
import { nameFromHouse, savedNick, saveNick } from '../state/me.ts';
import { suggestName } from '../state/names.ts';
import { online } from '../state/net.ts';
import { homeSeed, place, provinceName } from '../state/place.ts';
import { joinTheme } from '../state/week.ts';
import { Button, btn } from '../ui/Button.tsx';
import { Field } from '../ui/controls.tsx';
import { Icon } from '../ui/Icon.tsx';
import { ProvincePicker } from '../ui/ProvincePicker.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { play } from '../ui/sound.ts';
import { dismissToast, toast } from '../ui/toast.ts';
import { type Sent, type Step, send } from './job.ts';
import { shortAddress } from './links.ts';
import { Media } from './Media.tsx';
import { preview, viewerWith } from './pictures.ts';
import { Copy, external, Row, systemShare } from './Row.tsx';

const placeOf = (h: House, province: number | null) => provinceName(province) || t(`style.${h.style}`);

const PERSONAL: Partial<Record<NameCode, Key>> = {
  rude_text: 'publish.errWords',
  link_not_allowed: 'publish.errPersonal',
};
const nameError = (code: NameCode | null) => code && t(PERSONAL[code] ?? 'publish.errName');
const nickError = (code: NameCode | null) => code && t(PERSONAL[code] ?? 'publish.errNick');

const SERVER: Record<string, Key> = {
  network: 'publish.errNetwork',
  timeout: 'publish.errNetwork',
  server_error: 'publish.errServer',
  house_too_large: 'publish.errTooBig',
  too_large: 'publish.errTooBig',
  rude_text: 'publish.errWords',
  link_not_allowed: 'publish.errPersonal',
};
interface Failure {
  code: string;
  field?: string;
  /** offer the link that carries the house */
  link: boolean;
}

type Part = 'name' | 'author' | 'listed' | 'province';

const STEPS: Record<Step, Key> = { draw: 'publish.stepDraw', send: 'publish.sending', upload: 'publish.stepUpload' };

export function PublishSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const h = house.value!,
    meta = draft.value!;
  const [province, setProvince] = useState(h.province ?? place.peek());
  // a remix that still carries the first house's name would stand next to it in every list
  const [name, setName] = useState(() =>
    h.name && h.name !== meta.remixOf?.name
      ? h.name
      : suggestName(h, { place: placeOf(h, h.province ?? place.peek()), not: h.name }),
  );
  const [author, setAuthor] = useState(savedNick);
  /** null: the house is out already and its setting has not arrived; the server then keeps what it has */
  const [listed, setListed] = useState(meta.published ? null : true);
  const [picking, setPicking] = useState(false);
  const [tried, setTried] = useState(false);
  const [step, setStep] = useState<Step | null>(null),
    [failure, setFailure] = useState<Failure | null>(null);
  const [sent, setSent] = useState<(Sent & { src: string }) | null>(null);
  const [picture, setPicture] = useState('');
  const form = useRef<HTMLFormElement>(null),
    top = useRef<HTMLDivElement>(null);
  /** what the visitor changed here; the answer of the server does not overwrite it */
  const touched = useRef(new Set<Part>()),
    stillOpen = useRef(open);
  stillOpen.current = open;

  useEffect(() => {
    countOnce('publish_open');
    // what the house is called on the server, when it is there already
    if (meta.published)
      api.get(meta.published, { fresh: true }).then(
        d => {
          const mine = touched.current;
          if (!mine.has('name')) setName(d.name);
          if (!mine.has('author')) setAuthor(d.author);
          if (!mine.has('listed')) setListed(d.listed);
          if (!mine.has('province')) setProvince(d.province);
        },
        () => {},
      );
  }, []);

  useEffect(() => {
    if (sent || !open || step) return;
    let gone = false,
      src = '';
    void (async () => {
      try {
        const v = await viewerWith(h);
        if (!v || gone) return;
        const blob = await preview(v, h);
        if (!gone) setPicture((src = URL.createObjectURL(blob)));
      } catch (e) {
        console.warn('preview', e);
      }
    })();
    return () => {
      gone = true;
      if (src) URL.revokeObjectURL(src);
    };
  }, [h, !sent, open]);
  useEffect(
    () => () => {
      if (sent?.src) URL.revokeObjectURL(sent.src);
    },
    [sent],
  );

  // a new view starts at its top, and its heading is read out
  useEffect(() => {
    if (!sent) return;
    const dialog = top.current?.closest('dialog');
    dialog?.querySelector('.sheet-body')?.scrollTo(0, 0);
    dialog?.querySelector<HTMLElement>('h2')?.focus();
  }, [sent]);

  // it appears below what the sticky button leaves in sight, with the link to send right under it
  useEffect(() => {
    if (failure && !failure.field) form.current?.querySelector('.sh-failed')?.scrollIntoView({ block: 'start' });
  }, [failure]);

  // without the key of this device (the house was deleted) it is published anew
  const known = !!meta.published && !!api.editKey(meta.published),
    before = useRef(known);
  // the draft gets its id in the middle of sending; the words on the sheet stay
  if (!step) before.current = known;
  const updating = before.current;
  // an untouched copy of a house that others can open too would stand in the gallery over and over
  const needsChange = !meta.published && !meta.changes && !meta.random;
  const badName = checkName(name),
    badNick = checkAuthor(author);
  const nameText =
    failure?.field === 'house.name'
      ? t(SERVER[failure.code] ?? 'publish.errName')
      : tried
        ? nameError(badName.code)
        : null;
  const noNick = !badNick.code && !badNick.name;
  const nickText =
    failure?.field === 'author'
      ? SERVER[failure.code]
        ? t(SERVER[failure.code])
        : errorText(failure.code)
      : tried
        ? noNick
          ? t('publish.errNoNick')
          : nickError(badNick.code)
        : null;
  const general =
    failure && !failure.field ? (SERVER[failure.code] ? t(SERVER[failure.code]) : errorText(failure.code)) : null;

  const edit = (part: Part, set: () => void) => {
    touched.current.add(part);
    setFailure(null);
    set();
  };

  /** back to the house as it is; the sheet asks for the nickname anew when it opens again */
  const goChange = () => {
    if (!badNick.code && badNick.name) saveNick(badNick.name);
    onClose();
  };

  const submit = async (e: Event) => {
    e.preventDefault();
    if (step) return;
    // said since the sheet opened; before the fields, so that nobody fills them in for nothing
    if (needsChange) {
      form.current?.querySelector<HTMLElement>('.sh-need button')?.focus();
      return;
    }
    setTried(true);
    setFailure(null);
    if (badName.code || badNick.code || noNick) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus());
      return;
    }
    if (!online.peek()) {
      setFailure({ code: 'network', link: true });
      return;
    }
    saveNick(badNick.name);
    setStep('draw');
    try {
      const result = await send(
        meta.id,
        {
          house: { ...h, name: badName.name, province },
          author: badNick.name,
          province,
          listed: listed ?? undefined,
          lang: lang.peek(),
          remixOf: meta.remixOf?.id ?? null,
        },
        meta.published,
        setStep,
        // at once, not after the pictures: whoever leaves now must not publish a second one later
        d => {
          published(meta.id, d.id, d.name);
          // the first screen would offer the house that is out now once more
          homeSeed(true);
        },
      );
      api.event('publish_ok');
      const { id } = result.design;
      void nameFromHouse(badNick.name, province);
      dismissToast();
      play('done');
      setSent({ ...result, src: result.poster ? URL.createObjectURL(result.poster) : '' });
      if (!stillOpen.current)
        toast(t(result.updated ? 'success.updated' : 'success.title'), {
          action: { label: t('success.view'), run: () => go(url('design', { id })) },
        });
    } catch (err) {
      api.event('publish_err');
      const x = err instanceof ApiError ? err : new ApiError('server_error', 0, true);
      if (!(err instanceof ApiError)) console.warn('publish', err);
      setFailure({
        code: x.code,
        field: x.field,
        link: x.fallback || x.code === 'challenge_required' || x.code === 'banned',
      });
      if (!stillOpen.current) toast(t(SERVER[x.code] ?? 'publish.errServer'));
    } finally {
      setStep(null);
    }
  };

  const title = sent
    ? t(sent.updated ? 'success.updated' : 'success.title')
    : t(updating ? 'publish.updateTitle' : 'publish.title');
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      class={sent ? 'sh-sheet sh-done' : 'sh-sheet sh-two'}
      wide={!!sent}
    >
      <div ref={top}>
        {sent ? (
          <Done sent={sent} onClose={onClose} />
        ) : (
          <form ref={form} class="sh-form" noValidate onSubmit={submit}>
            <div class="sh-preview">
              {picture && <img src={picture} width="480" height="300" alt={t('publish.preview')} />}
            </div>
            {needsChange && (
              <div class="sh-need">
                <p id="sh-need">{t('publish.needChange')}</p>
                <Button icon="back" aria-describedby="sh-need" onClick={goChange}>
                  {t('publish.goChange')}
                </Button>
              </div>
            )}
            <div class="sh-name">
              <Field
                label={t('publish.name')}
                value={name}
                error={nameText ?? undefined}
                maxLength={LIMITS.name}
                autocomplete="off"
                enterkeyhint="done"
                onInput={e => {
                  const v = e.currentTarget.value;
                  edit('name', () => setName(v));
                }}
              />
              <button
                type="button"
                class="btn btn-icon sh-again"
                aria-label={t('publish.nameNew')}
                title={t('publish.nameNew')}
                onClick={() =>
                  edit('name', () =>
                    setName(suggestName(h, { place: Math.random() < 0.5 ? placeOf(h, province) : '', not: name })),
                  )
                }
              >
                <Icon name="dice" />
              </button>
            </div>
            <Field
              label={t('publish.nickname')}
              hint={t('publish.nicknameHint')}
              value={author}
              error={nickText ?? undefined}
              maxLength={LIMITS.author}
              autocomplete="nickname"
              onInput={e => {
                const v = e.currentTarget.value;
                edit('author', () => setAuthor(v));
              }}
            />
            <div class="field">
              <span class="label" id="sh-province">
                {t('publish.province')}
              </span>
              <button
                type="button"
                class="input ui-pick"
                aria-haspopup="dialog"
                aria-labelledby="sh-province sh-province-now"
                onClick={() => setPicking(true)}
              >
                <span id="sh-province-now">{provinceName(province) || t('publish.provinceNone')}</span>
                <Icon name="chevron-down" size={20} />
              </button>
              {listed !== false && (
                <p class="ui-hint">
                  {province === null
                    ? t('publish.provinceWhy')
                    : t('publish.provinceScores', { province: provinceName(province) })}
                </p>
              )}
            </div>
            {!known && <Week h={h} onGo={goChange} />}
            <label class="ui-check sh-listed">
              <input
                type="checkbox"
                checked={listed ?? false}
                indeterminate={listed === null}
                onChange={e => {
                  const v = e.currentTarget.checked;
                  edit('listed', () => setListed(v));
                }}
              />
              <span>
                {t('publish.listed')}
                <small>{t('publish.listedHint')}</small>
              </span>
            </label>
            {general && (
              <p class="field-error sh-failed" role="alert">
                {general}
              </p>
            )}
            {failure?.link && <Carried house={{ ...h, name: badName.name, province }} />}

            <div class="sh-submit">
              <p class="ui-hint">{t(listed === false ? 'publish.rulesLink' : 'publish.rules')}</p>
              {step ? (
                <div class="sh-making">
                  <p role="status">{t(step === 'send' && updating ? 'publish.updating' : STEPS[step])}</p>
                  <progress aria-label={title} />
                </div>
              ) : (
                <button type="submit" class={`btn btn-big sh-wide${failure?.link ? '' : ' btn-primary'}`}>
                  {t(updating ? 'publish.update' : 'publish.submit')}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
      <ProvincePicker
        open={picking}
        value={province}
        onClose={() => setPicking(false)}
        onPick={p => {
          edit('province', () => setProvince(p));
          setPicking(false);
        }}
      />
    </Sheet>
  );
}

/** the theme of the week: the house belongs to it, or this is what it still needs */
function Week({ h, onGo }: { h: House; onGo(): void }) {
  const id = themeNow(),
    fits = fitsTheme(h, id);
  return (
    <div class={fits ? 'sh-week sh-week-in' : 'sh-week'}>
      <p>
        <b>{t('hafta.this', { name: t(`hafta.${id}`) })}</b>
        <span>{fits ? t('hafta.in') : t(`hafta.${id}.nasil`)}</span>
      </p>
      {!fits && (
        <Button
          onClick={() => {
            onGo();
            joinTheme();
          }}
        >
          {t('hafta.adapt')}
        </Button>
      )}
    </div>
  );
}

/** publishing does not work right now: the house travels inside the link instead */
function Carried({ house: h }: { house: House }) {
  const link = `${location.origin}/tasarla#d=${encodeHouse(h)}`;
  return (
    <div class="sh-carried">
      <p>{t('publish.offlineLink')}</p>
      <Row data={{ url: link, name: h.name, province: h.province }} copyLabel={t('publish.copyDraftLink')} />
    </div>
  );
}

function Done({ sent, onClose }: { sent: Sent & { src: string }; onClose(): void }) {
  const { design: d, src } = sent;
  const link = new URL(url('design', { id: d.id }), location.href);
  link.search = '';
  // the editor's own copy of the house: the view has it built already, the server's copy would be built again
  const local = draft.peek()?.published === d.id ? house.peek()! : d.house;
  const data = {
    url: link.href,
    name: d.name,
    house: local,
    first: startOf(local),
    author: d.author,
    province: d.province,
  };
  const owner = api.ownerLink(d.id);
  const mail = owner ? t('share.owner', { url: owner }) : '';
  const again = () => {
    begin(newHouse({ province: place.peek() }, local), { random: true });
    onClose();
    go(url('editor'));
  };
  return (
    <div class="sh-success">
      <figure class="sh-poster">
        {src && <img src={src} width="768" height="960" alt={t('publish.preview')} />}
        <figcaption>
          <strong class="head">{d.name}</strong>
          <span>
            {[d.author || t('publish.nicknameDefault'), provinceName(d.province)].filter(Boolean).join(' · ')}
          </span>
        </figcaption>
      </figure>
      <div class="sh-send">
        <p class="muted">{t('success.subtitle')}</p>
        <Row data={data} rev={d.updated} />
        <Media
          data={data}
          caption={{ name: d.name, author: d.author, province: d.province, address: shortAddress(link.href) }}
        />
        {owner && (
          <section class="sh-owner" aria-labelledby="sh-owner">
            <h3 id="sh-owner">{t('success.ownerTitle')}</h3>
            <p class="ui-hint">{t('success.ownerBody')}</p>
            <div class="sh-give">
              <Copy value={owner} label={t('common.copy')} />
              {'share' in navigator ? (
                <Button icon="share" onClick={() => systemShare({ text: mail })}>
                  {t('success.ownerSend')}
                </Button>
              ) : (
                <a class={btn()} href={`https://wa.me/?text=${encodeURIComponent(mail)}`} {...external()}>
                  <Icon name="whatsapp" size={20} />
                  {t('success.ownerSend')}
                </a>
              )}
            </div>
          </section>
        )}
        <div class="sh-next">
          <Link class={btn()} href={url('design', { id: d.id })}>
            {t('success.view')}
          </Link>
          <Button variant="quiet" icon="plus" onClick={again}>
            {t('success.again')}
          </Button>
        </div>
      </div>
    </div>
  );
}
