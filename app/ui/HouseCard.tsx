import './ui.css';
import { useState } from 'preact/hooks';
import type { Card } from '../api/types.ts';
import { t } from '../i18n/index.ts';
import { Link, url } from '../router.tsx';
import { provinceName } from '../state/place.ts';
import { isStarter, posterOf } from './starters.ts';
import { TeaGlass } from './TeaGlass.tsx';

/** A house in a grid: the poster and three short lines. The whole card is one link. */
export function HouseCard({ card }: { card: Card }) {
  const { rating } = card,
    rated = rating.avg !== null && rating.count >= 3;
  const by = [
    isStarter(card.id) ? t('gallery.starter') : card.author || t('publish.nicknameDefault'),
    provinceName(card.province),
  ]
    .filter(Boolean)
    .join(' · ');
  const [broken, setBroken] = useState<string | null>(null),
    poster = posterOf(card),
    thumb = poster !== broken ? poster : null;
  return (
    <Link class="house-card" href={url('design', { id: card.id })}>
      <span class="poster">
        {thumb ? (
          <img
            src={thumb}
            alt=""
            width="768"
            height="960"
            loading="lazy"
            decoding="async"
            onError={() => setBroken(thumb)}
          />
        ) : (
          <span class="ui-card-blank head" aria-hidden="true">
            {card.name}
          </span>
        )}
      </span>
      <span class={thumb ? 'name' : 'visually-hidden'}>{card.name}</span>
      <span class="ui-card-by">{by}</span>
      <span class="ui-card-tea">
        <TeaGlass fill={rated ? rating.avg! / 5 : 0} size={22} />
        <span class="num">
          {rated ? t('rate.average', { avg: Math.round(rating.avg! * 10) / 10, n: rating.count }) : t('rate.fresh')}
        </span>
      </span>
    </Link>
  );
}
