// "Sizin köy eviniz burada yok mu?": photos of real village houses, the models for new parts. Nothing here is published.
import '../info/info.css';
import './photos.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ApiError, type MyPhotoSet } from '../../api/client.ts';
import { PHOTO_RULES } from '../../api/types.ts';
import { type Key, lang, t } from '../../i18n/index.ts';
import { api, errorText } from '../../state/api.ts';
import { online } from '../../state/net.ts';
import { provinceName } from '../../state/place.ts';
import { Button, IconButton } from '../../ui/Button.tsx';
import { Field, Notice } from '../../ui/controls.tsx';
import { Footer } from '../../ui/Footer.tsx';
import { Header } from '../../ui/Header.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ProvincePicker } from '../../ui/ProvincePicker.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { toast } from '../../ui/toast.ts';
import { PhotoError, shrink } from './shrink.ts';

interface Photo {
  id: number;
  blob: Blob;
  src: string;
}
let lastId = 0;
const day = (s: number) =>
  new Intl.DateTimeFormat(lang.value === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'long' }).format(s * 1000);

/** the chosen photos, ready to send; object URLs live as long as the photo is in the list */
function usePhotos() {
  const [photos, setPhotos] = useState<Photo[]>([]),
    [preparing, setPreparing] = useState(false),
    [problem, setProblem] = useState('');
  const now = useRef(photos);
  now.current = photos;
  useEffect(() => () => now.current.forEach(p => URL.revokeObjectURL(p.src)), []);

  /** one after the other: a phone cannot hold six opened camera pictures */
  const add = async (files: File[]) => {
    const max = PHOTO_RULES.photos,
      room = max - now.current.length;
    // every kind of problem once, however many photos have it
    const said = new Set(files.length > room ? [t('photos.errMany', { n: max })] : []);
    setPreparing(true);
    setProblem('');
    for (const file of files.slice(0, room)) {
      try {
        const blob = await shrink(file);
        const photo = { id: ++lastId, blob, src: URL.createObjectURL(blob) };
        setPhotos(list => [...list, photo]); // others may have been taken out meanwhile
      } catch (e) {
        said.add(t(e instanceof PhotoError && e.reason === 'small' ? 'photos.errSmall' : 'photos.errOpen'));
      }
    }
    setPreparing(false);
    setProblem([...said].join(' '));
  };
  const remove = (p: Photo) => {
    URL.revokeObjectURL(p.src);
    setPhotos(list => list.filter(x => x !== p));
    setProblem('');
  };
  const clear = () => {
    for (const p of now.current) URL.revokeObjectURL(p.src);
    setPhotos([]);
  };
  return { photos, preparing, problem, add, remove, clear };
}

function Form({ onSent }: { onSent(): void }) {
  const { photos, preparing, problem, add, remove, clear } = usePhotos();
  const [province, setProvince] = useState<number | null>(null),
    [picking, setPicking] = useState(false);
  const [place, setPlace] = useState(''),
    [story, setStory] = useState(''),
    [credit, setCredit] = useState('');
  const [may, setMay] = useState(false),
    [people, setPeople] = useState(false);
  const [tried, setTried] = useState(false),
    [sending, setSending] = useState(0),
    [error, setError] = useState(''),
    [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null),
    form = useRef<HTMLFormElement>(null);
  /** a set whose photos did not all arrive: the next try goes on where it stopped */
  const half = useRef<{ id: string; said: string; arrived: number[] } | null>(null);
  const full = photos.length >= PHOTO_RULES.photos,
    busy = sending > 0;

  const send = async (e: Event) => {
    e.preventDefault();
    if (busy || preparing) return;
    setTried(true);
    setError('');
    if (!photos.length || !may || !people) {
      const first = photos.length ? '.ph-consent input:not(:checked)' : '.ph-add';
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(first)?.focus());
      return;
    }
    if (!online.peek()) {
      setError(errorText('network'));
      return;
    }
    setSending(1);
    try {
      const input = { province, place, story, credit, lang: lang.peek(), consent: PHOTO_RULES.consent },
        said = JSON.stringify(input);
      // start over when the text was changed, or a photo that has arrived was taken out of the list
      const old = half.current;
      if (old && (old.said !== said || old.arrived.some(id => !photos.some(p => p.id === id)))) {
        await api.takeBackPhotos(old.id);
        half.current = null;
      }
      half.current ??= { id: await api.startPhotos(input), said, arrived: [] };
      const { id, arrived } = half.current;
      for (const p of photos) {
        if (arrived.includes(p.id)) continue;
        setSending(arrived.length + 1);
        await api.sendPhoto(id, arrived.length + 1, p.blob);
        arrived.push(p.id);
      }
      half.current = null;
      clear();
      onSent();
    } catch (x) {
      const code = x instanceof ApiError ? x.code : 'server_error';
      if (code === 'not_found' || code === 'photos_closed') half.current = null;
      setError(`${t('photos.errSend')} ${errorText(code)}`);
      setSending(0);
    }
  };

  const text = (
    label: Key,
    hint: Key | undefined,
    value: string,
    max: number,
    set: (v: string) => void,
    auto = 'off',
  ) => (
    <Field
      label={t(label)}
      hint={hint && t(hint)}
      value={value}
      maxLength={max}
      autocomplete={auto}
      onInput={e => set(e.currentTarget.value)}
    />
  );
  const box = (label: Key, value: boolean, set: (v: boolean) => void) => (
    <label class="ui-check">
      <input
        type="checkbox"
        checked={value}
        aria-invalid={(tried && !value) || undefined}
        aria-describedby={tried && !value ? 'ph-consent-error' : undefined}
        onChange={e => set(e.currentTarget.checked)}
      />
      <span>{t(label)}</span>
    </label>
  );

  return (
    <form ref={form} class="ph-form" noValidate onSubmit={send}>
      <section
        class={over ? 'ph-photos ph-over' : 'ph-photos'}
        aria-labelledby="ph-photos"
        onDragOver={e => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={e => {
          e.preventDefault();
          setOver(false);
          if (!busy && !preparing) void add([...(e.dataTransfer?.files ?? [])]);
        }}
      >
        <h2 id="ph-photos">{t('photos.pictures')}</h2>
        <p>{t('photos.what')}</p>
        {photos.length > 0 && (
          <ul class="ph-list">
            {photos.map((p, i) => (
              <li key={p.id}>
                <img src={p.src} alt={t('photos.one', { n: i + 1 })} />
                {!busy && (
                  <IconButton icon="close" label={t('photos.removeOne', { n: i + 1 })} onClick={() => remove(p)} />
                )}
              </li>
            ))}
          </ul>
        )}
        {/* JPEG by name: iPhones then convert their own format by themselves */}
        <input
          ref={file}
          type="file"
          hidden
          multiple
          accept="image/jpeg,image/png,image/webp"
          onChange={e => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = ''; // the same photo can be chosen again
            void add(files);
          }}
        />
        <p class="ph-choose">
          <Button
            class="ph-add"
            icon="picture"
            disabled={full || busy || preparing}
            aria-describedby="ph-most ph-problem"
            onClick={() => file.current?.click()}
          >
            {t(photos.length ? 'photos.addMore' : 'photos.add')}
          </Button>
          <span id="ph-most" class="in-note">
            {t('photos.most', { n: PHOTO_RULES.photos })}
          </span>
        </p>
        <p id="ph-problem" class={preparing ? 'in-note' : 'field-error'} role="status">
          {preparing ? t('photos.preparing') : problem || (tried && !photos.length ? t('photos.errNone') : '')}
        </p>
      </section>

      <div class="field">
        <span class="label" id="ph-province">
          {t('photos.province')}
        </span>
        <button
          type="button"
          class="input ph-province"
          aria-haspopup="dialog"
          aria-describedby="ph-province"
          onClick={() => setPicking(true)}
        >
          <span>{provinceName(province) || t('photos.provinceNone')}</span>
          <Icon name="chevron-down" size={20} />
        </button>
      </div>
      {text('photos.place', 'photos.placeHint', place, PHOTO_RULES.place, setPlace)}
      <div class="field">
        <label for="ph-story">{t('photos.story')}</label>
        <textarea
          id="ph-story"
          class="input"
          rows={4}
          maxLength={PHOTO_RULES.story}
          aria-describedby="ph-story-hint"
          value={story}
          onInput={e => setStory(e.currentTarget.value)}
        />
        <p id="ph-story-hint" class="ui-hint">
          {t('photos.storyHint')}
        </p>
      </div>
      {text('photos.credit', 'photos.creditHint', credit, PHOTO_RULES.credit, setCredit, 'nickname')}

      <fieldset class="ph-consent">
        <legend>{t('photos.consent')}</legend>
        {box('photos.may', may, setMay)}
        {box('photos.people', people, setPeople)}
        <p id="ph-consent-error" class="field-error" role="status">
          {tried && !(may && people) && t('photos.errConsent')}
        </p>
      </fieldset>

      {error && (
        <p class="field-error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" big disabled={busy || preparing}>
        {busy ? t('photos.sending', { n: sending, all: photos.length }) : t('photos.send')}
      </Button>
      <ProvincePicker
        open={picking}
        value={province}
        onClose={() => setPicking(false)}
        onPick={plate => {
          setProvince(plate);
          setPicking(false);
        }}
      />
    </form>
  );
}

function Mine({ sets, onChange }: { sets: MyPhotoSet[]; onChange(): void }) {
  const [asking, setAsking] = useState<MyPhotoSet | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const close = () => {
    setAsking(null);
    setError('');
  };
  const takeBack = async () => {
    if (!asking || busy) return;
    setBusy(true);
    try {
      await api.takeBackPhotos(asking.id);
      close();
      onChange();
      toast(t('photos.takenBack'));
    } catch (e) {
      setError(errorText(e instanceof ApiError ? e.code : 'server_error'));
    }
    setBusy(false);
  };
  return (
    <section aria-labelledby="ph-mine">
      <h2 id="ph-mine">{t('photos.mine')}</h2>
      <p>{t('photos.mineNote')}</p>
      <ul class="ph-sets">
        {sets.map(s => (
          <li key={s.id}>
            <span>
              {s.place && <b>{s.place}</b>}
              <span>{day(s.created)}</span>
              <span class="in-note">{t('photos.count', { n: s.count })}</span>
            </span>
            <Button icon="trash" onClick={() => setAsking(s)}>
              {t('photos.takeBack')}
            </Button>
          </li>
        ))}
      </ul>
      <Sheet open={!!asking} onClose={close} title={t('photos.takeBack')}>
        <p>{t('photos.takeBackAsk')}</p>
        {error && (
          <p class="field-error" role="alert">
            {error}
          </p>
        )}
        <p class="in-actions">
          <Button variant="danger" disabled={busy} onClick={takeBack}>
            {t('common.delete')}
          </Button>
          <Button onClick={close}>{t('common.cancel')}</Button>
        </p>
      </Sheet>
    </section>
  );
}

export default function Photos() {
  const [off, setOff] = useState(false),
    [sent, setSent] = useState(false),
    [sets, setSets] = useState(api.myPhotos);
  const thanks = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const stop = new AbortController();
    api.config({ signal: stop.signal }).then(
      c => setOff(!c.photos || c.readOnly),
      () => {}, // sending will say what is wrong
    );
    return () => stop.abort();
  }, []);
  useEffect(() => {
    if (!sent) return;
    thanks.current?.scrollIntoView({ block: 'center' });
    thanks.current?.focus({ preventScroll: true });
  }, [sent]);
  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} class="in-page ph-page">
        <h1>{t('photos.title')}</h1>
        <p class="in-lead">{t('photos.lead')}</p>
        <p class="ph-private">
          <Icon name="info" size={20} />
          <span>{t('photos.private')}</span>
        </p>
        {sent ? (
          <section class="ph-thanks" aria-labelledby="ph-thanks">
            <h2 id="ph-thanks" ref={thanks} tabIndex={-1}>
              {t('photos.thanks')}
            </h2>
            <p>{t('photos.thanksText')}</p>
            <Button onClick={() => setSent(false)}>{t('photos.again')}</Button>
          </section>
        ) : off ? (
          <Notice>{t('photos.off')}</Notice>
        ) : (
          <Form
            onSent={() => {
              setSets(api.myPhotos());
              setSent(true);
            }}
          />
        )}
        {sets.length > 0 && <Mine sets={sets} onChange={() => setSets(api.myPhotos())} />}
      </main>
      <Footer />
    </>
  );
}
