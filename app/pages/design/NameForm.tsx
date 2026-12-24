// After the first tea: the nickname and the province or region that stand next to it. Asked once, used for every house.
import { useState } from 'preact/hooks';
import { ApiError } from '../../api/client.ts';
import { LIMITS } from '../../core/model.ts';
import { checkAuthor } from '../../core/validate.ts';
import { t } from '../../i18n/index.ts';
import { errorText } from '../../state/api.ts';
import { hideTeaName, placeName, savedNick, shownName, showTeaName, teaName, withPlace } from '../../state/me.ts';
import { place as ownProvince } from '../../state/place.ts';
import { Button } from '../../ui/Button.tsx';
import { Field } from '../../ui/controls.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ProvincePicker } from '../../ui/ProvincePicker.tsx';

export function NameForm({ onChange }: { onChange(): void }) {
  const [editing, setEditing] = useState(false);
  const shown = shownName();
  if (shown && !editing)
    return (
      <p class="ds-named">
        <span>{t('rate.named', { name: withPlace(shown) })}</span>
        <Button variant="quiet" onClick={() => setEditing(true)}>
          {t('rate.nameChange')}
        </Button>
      </p>
    );
  if (teaName.value === 'off' && !editing)
    return (
      <p class="ds-named">
        <Button variant="quiet" onClick={() => setEditing(true)}>
          {t('rate.nameShow')}
        </Button>
      </p>
    );
  return (
    <Form
      onDone={() => {
        setEditing(false);
        onChange();
      }}
    />
  );
}

function Form({ onDone }: { onDone(): void }) {
  const shown = shownName();
  const [nick, setNick] = useState(() => shown?.nick ?? savedNick()),
    [place, setPlace] = useState(() => (shown ? shown.place : (ownProvince.peek()?.toString() ?? null)));
  const [picking, setPicking] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');

  const save = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
      onDone();
    } catch (e) {
      setError(errorText(e instanceof ApiError ? e.code : 'server_error'));
      setBusy(false);
    }
  };
  const submit = (e: Event) => {
    e.preventDefault();
    const { name, code } = checkAuthor(nick);
    if (code) setError(errorText(code));
    else if (!name) setError(t('rate.nameMissing'));
    else void save(() => showTeaName({ nick: name, place }));
  };
  return (
    <>
      <form class="ds-name-form" noValidate onSubmit={submit}>
        <h2>{t('rate.nameTitle')}</h2>
        <Field
          label={t('publish.nickname')}
          hint={t('rate.nameHint')}
          value={nick}
          error={error || undefined}
          maxLength={LIMITS.author}
          autocomplete="nickname"
          enterkeyhint="done"
          onInput={e => {
            setNick(e.currentTarget.value);
            setError('');
          }}
        />
        <div class="field">
          <span class="label" id="ds-place">
            {t('rate.nameFrom')}
          </span>
          <button
            type="button"
            class="input ui-pick"
            aria-haspopup="dialog"
            aria-describedby="ds-place"
            onClick={() => setPicking(true)}
          >
            <span>{placeName(place) || t('publish.provinceNone')}</span>
            <Icon name="chevron-down" size={20} />
          </button>
        </div>
        <div class="ds-name-actions">
          <button type="submit" class="btn" aria-disabled={busy || undefined}>
            {t('rate.nameShow')}
          </button>
          {shown && (
            <Button variant="quiet" disabled={busy} onClick={() => void save(hideTeaName)}>
              {t('rate.nameRemove')}
            </Button>
          )}
        </div>
      </form>
      <ProvincePicker
        open={picking}
        title={t('rate.nameFrom')}
        value={place && /^\d/.test(place) ? Number(place) : null}
        region={place}
        skip={t('publish.provinceNone')}
        onClose={() => setPicking(false)}
        onPick={plate => {
          setPlace(plate?.toString() ?? null);
          setPicking(false);
        }}
        onRegion={region => {
          setPlace(region);
          setPicking(false);
        }}
      />
    </>
  );
}
