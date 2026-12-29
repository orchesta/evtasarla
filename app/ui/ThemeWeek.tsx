// The theme of the week: what it asks for, how long it stays, the way in, and the favourite of the week before.
import './ui.css';
import { useEffect, useState } from 'preact/hooks';
import type { Card } from '../api/types.ts';
import { daysLeft, THEME_PICTURE, themeNow, themeOf, weekAt } from '../core/theme.ts';
import { t } from '../i18n/index.ts';
import { Link, url } from '../router.tsx';
import { api } from '../state/api.ts';
import { btn } from './Button.tsx';
import { Icon } from './Icon.tsx';
import { posterOf } from './starters.ts';

/** asked for once a visit: it does not change any more */
let favourite: Promise<Card | null> | null = null;
const lastBest = () =>
  (favourite ??= api.list({ sort: 'theme', week: 'prev', limit: 1 }).then(
    page => page.items[0] ?? null,
    () => {
      favourite = null;
      return null;
    },
  ));

export function ThemeWeek() {
  const id = themeNow(),
    [best, setBest] = useState<Card | null>(null);
  useEffect(() => {
    let gone = false;
    void lastBest().then(card => !gone && setBest(card));
    return () => {
      gone = true;
    };
  }, []);
  const poster = best && posterOf(best);
  return (
    <section class="ui-week" aria-labelledby="ui-week">
      <img
        class="ui-week-picture"
        src={`/img/opt/${THEME_PICTURE[id]}.webp`}
        alt=""
        width="288"
        height="216"
        loading="lazy"
        decoding="async"
      />
      <div class="ui-week-what">
        <p class="ui-week-when">
          {t('hafta.title')} <span>{t('hafta.left', { n: daysLeft() })}</span>
        </p>
        <h2 id="ui-week">{t(`hafta.${id}`)}</h2>
        <p>{t(`hafta.${id}.nasil`)}</p>
        <Link class={btn('primary')} href={url('editor', {}, { tema: '1' })}>
          {t('hafta.join')}
        </Link>
      </div>
      {best && (
        <Link class="ui-week-last" href={url('design', { id: best.id })}>
          {poster && <img src={poster} alt="" width="480" height="600" loading="lazy" decoding="async" />}
          <span>
            <span>{t('hafta.last', { name: t(`hafta.${themeOf(weekAt(Date.now() / 1000) - 1)}`) })}</span>
            <b>{best.name}</b>
            <span>{best.author || t('publish.nicknameDefault')}</span>
          </span>
          <Icon name="chevron-right" size={18} />
        </Link>
      )}
    </section>
  );
}
