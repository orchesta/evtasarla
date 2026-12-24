import { useEffect, useRef, useState } from 'preact/hooks';
import { ApiError } from '../../api/client.ts';
import type { Rating as Average } from '../../api/types.ts';
import { type Key, t } from '../../i18n/index.ts';
import { Link, url } from '../../router.tsx';
import { api, errorText } from '../../state/api.ts';
import { knownFromHouse } from '../../state/me.ts';
import { myVote, pour } from '../../state/votes.ts';
import { TeaGlass } from '../../ui/TeaGlass.tsx';
import { NameForm } from './NameForm.tsx';
import { Teas } from './Teas.tsx';

const STARS = [1, 2, 3, 4, 5];
const word = (n: number) => t(`rate.value.${n}` as Key);

export function averageText(r: Average): string {
  if (r.avg !== null && r.count >= 3) return t('rate.average', { avg: r.avg, n: r.count });
  return r.count ? t('rate.few', { n: r.count }) : t('rate.fresh');
}

/** five glasses, one tap; own = the visitor's house, which shows the average instead */
export function Rating({ id, initial, own }: { id: string; initial: Average; own: boolean }) {
  const [rating, setRating] = useState(initial),
    [stars, setStars] = useState(() => myVote(id)),
    [over, setOver] = useState(0);
  const [state, setState] = useState<'idle' | 'sent' | 'queued' | 'failed'>('idle'),
    [why, setWhy] = useState(''),
    [turn, setTurn] = useState(0),
    [sending, setSending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    waiting = useRef(0);

  const send = async () => {
    const n = waiting.current;
    waiting.current = 0;
    try {
      const next = await pour(id, n);
      if (next) {
        setRating(next);
        setTurn(n => n + 1);
      }
      setState(next ? 'sent' : 'queued');
      api.event('rate');
    } catch (e) {
      setState('failed');
      setWhy(e instanceof ApiError ? errorText(e.code) : '');
    }
    setSending(false);
  };
  // arrow keys move through a radio group and choose on the way: only the last one is sent
  const choose = (n: number) => {
    setStars(n);
    setState('idle');
    setSending(true);
    waiting.current = n;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send(), 450);
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (waiting.current) void pour(id, waiting.current).catch(() => {});
    },
    [id],
  );

  if (own) {
    return (
      <section class="ds-rate">
        <p class="ds-average">
          <TeaGlass fill={(rating.avg ?? 0) / 5} size={44} />
          <span class="num">{averageText(rating)}</span>
        </p>
        <p class="dim">{t('rate.own')}</p>
        <Teas id={id} turn={turn} />
      </section>
    );
  }
  const shown = over || stars;
  return (
    <section class="ds-rate">
      <fieldset onPointerLeave={() => setOver(0)}>
        <legend class="head">{t('rate.question')}</legend>
        <div class="ds-glasses">
          {STARS.map(n => (
            <label
              key={n}
              onPointerEnter={e => {
                if (e.pointerType === 'mouse') setOver(n);
              }}
            >
              <input
                type="radio"
                name={'tea-' + id}
                value={n}
                checked={stars === n}
                onChange={() => choose(n)}
                aria-label={word(n)}
              />
              <TeaGlass fill={n <= shown ? 0.82 : 0} size={52} />
            </label>
          ))}
        </div>
      </fieldset>
      <p class="ds-word" aria-hidden="true">
        {shown ? word(shown) : ''}
      </p>
      <p class="num dim">{averageText(rating)}</p>
      <div role="status">
        {state === 'sent' && (
          <p>
            {t('rate.thanks')} <span class="dim">{t('rate.change')}</span>
          </p>
        )}
        {state === 'queued' && <p>{t('rate.offline')}</p>}
        {state === 'failed' && (
          <p class="field-error">
            {t('rate.error')} {why}
          </p>
        )}
      </div>
      {/* a name known from a published house is on its way with the tea: no question in between */}
      {stars > 0 && !(sending && knownFromHouse()) && <NameForm onChange={() => setTurn(n => n + 1)} />}
      <Teas id={id} turn={turn} />
      {stars > 0 && (
        <p>
          <Link class="ds-yours head" href={url('editor')}>
            {t('design.yoursHowMany')}
          </Link>
        </p>
      )}
    </section>
  );
}
