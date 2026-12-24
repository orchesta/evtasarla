import './gallery.css';
import type { Card } from '../../api/types.ts';
import { HouseCard } from '../../ui/HouseCard.tsx';

/** posters in columns; count = how many empty places to hold while loading */
export function Grid({ cards, loading = 0 }: { cards: Card[]; loading?: number }) {
  return (
    <ul class="gl-grid" aria-busy={loading > 0 || undefined}>
      {cards.map(c => (
        <li key={c.id}>
          <HouseCard card={c} />
        </li>
      ))}
      {Array.from({ length: loading }, (_, i) => (
        <li key={i} class="gl-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </li>
      ))}
    </ul>
  );
}
