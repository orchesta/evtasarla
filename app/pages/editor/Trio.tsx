// The three houses of a throw, in the place of the options.
import { t } from '../../i18n/index.ts';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { keep, pick } from './deal.ts';
import { trio } from './ui.ts';

export function Trio() {
  const { guests, at, busy } = trio.value!;
  return (
    <div class="ed-one ed-trio" id="ed-options" role="group" aria-label={t('trio.title')} aria-busy={busy}>
      <div class="ed-trio-head">
        <p>{t(busy ? 'trio.drawing' : 'trio.title')}</p>
        <Button onClick={keep} disabled={busy}>
          {t('trio.keep')}
        </Button>
      </div>
      <div class="ed-trio-cards">
        {[0, 1, 2].map(i => {
          const g = guests[i];
          return (
            <button
              type="button"
              key={i}
              class="ed-guest"
              aria-pressed={i === at}
              aria-disabled={busy || undefined}
              aria-label={t('trio.pick', { n: i + 1 }) + (g?.rare ? `. ${t('trio.rare')}` : '')}
              onClick={() => pick(i)}
            >
              {g?.picture ? (
                <img src={g.picture} alt="" width="288" height="264" />
              ) : (
                <span class="ed-guest-wait">
                  <Icon name="ev" size={32} />
                </span>
              )}
              {g?.rare && <span class="ed-guest-rare">{t('trio.rare')}</span>}
              {i === at && !busy && (
                <span class="ed-tick">
                  <Icon name="check" size={14} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
