import { useEffect, useState } from 'preact/hooks';
import type { UstaResult } from '../../core/contracts.ts';
import type { House } from '../../core/model.ts';
import { type Key, t, tx } from '../../i18n/index.ts';
import { Link, url } from '../../router.tsx';
import { Icon } from '../../ui/Icon.tsx';

const bandOf = (score: number) => (score < 50 ? 'low' : score < 70 ? 'mid' : score < 90 ? 'high' : 'top');

/** how traditional the house is, by rules: the score, the master's sentence and, on demand, every reason */
export function Usta({ house, score }: { house: House; score: number | null }) {
  const [result, setResult] = useState<UstaResult | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void import('../../core/usta.ts')
        .then(m => {
          if (alive) setResult(m.judge(house));
        })
        .catch(() => {});
    // judging takes a moment: after the house is on screen
    const timer = setTimeout(load, 900);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [house]);
  const n = score ?? result?.score;
  return (
    <section class="ds-usta" aria-labelledby="ds-usta-h">
      <h2 id="ds-usta-h">{t('usta.title')}</h2>
      <p class="ds-score">
        <span class="num">{n ?? '–'}</span>
        <span class="dim">/100</span>
      </p>
      {n !== undefined && <p class="ds-band">{t(`usta.band.${bandOf(n)}` as Key)}</p>}
      <details>
        <summary>
          {t('usta.why')}
          <Icon name="chevron-down" size={20} />
        </summary>
        <p class="dim">{t('usta.what')}</p>
        <ul>
          {result?.findings.map(f => (
            <li key={f.id} class={f.ok ? 'ds-ok' : 'ds-miss'}>
              <Icon name={f.ok ? 'check' : 'minus'} size={20} />
              <div>
                <p>{tx(f.text)}</p>
                <p class="dim">{tx(f.why)}</p>
                <Link href={url('sources') + '#' + f.source}>{t('usta.source')}</Link>
              </div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
