// How traditional the house is, by rules: the button with the number and the sheet with what the master says.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { UstaFinding, UstaResult } from '../../core/contracts.ts';
import type { House } from '../../core/model.ts';
import { t, tx } from '../../i18n/index.ts';
import { draft, house } from '../../state/house.ts';
import { Icon } from '../../ui/Icon.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { apply, say } from './act.ts';

type Judge = (h: House) => UstaResult;
interface Source {
  id: string;
  title: string;
  authors?: string[];
  year?: number;
  link?: string;
}
let judge: Judge | null = null;

/** recomputed when the main thread is free */
function useScore(h: House): UstaResult | null {
  const [result, setResult] = useState<UstaResult | null>(null);
  useEffect(() => {
    let off = false;
    const run = async () => {
      try {
        judge ??= (await import('../../core/usta.ts')).judge;
      } catch {
        return; // the next change asks again
      }
      if (!off) setResult(judge(h));
    };
    const timer = setTimeout(() => {
      if ('requestIdleCallback' in window) requestIdleCallback(() => void run(), { timeout: 1500 });
      else void run();
    }, 600);
    return () => {
      off = true;
      clearTimeout(timer);
    };
  }, [h]);
  return result;
}

export function Usta({ h }: { h: House }) {
  const result = useScore(h),
    [open, setOpen] = useState(false),
    [rise, setRise] = useState(0);
  const last = useRef<{ id: string; score: number } | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  useEffect(() => {
    if (!result) return;
    const id = draft.peek()?.id ?? '',
      before = last.current;
    last.current = { id, score: result.score };
    setRise(before?.id === id && result.score > before.score ? result.score - before.score : 0);
  }, [result]);
  useEffect(() => {
    if (open && !sources.length)
      void import('../../data/sources.json').then(
        m => setSources(m.default as Source[]),
        () => {},
      );
  }, [open]);

  const fix = (f: UstaFinding) => {
    const now = house.peek();
    if (!now || !f.fix || !result || !judge) return;
    const next = f.fix.apply(now),
      to = judge(next).score;
    setOpen(false);
    const text = t('editor.scoreNow', { from: result.score, to });
    apply(next, { toast: text });
    say(text);
  };
  const missed = result?.findings.filter(f => !f.ok) ?? [],
    met = result?.findings.filter(f => f.ok) ?? [];
  return (
    <>
      <button
        type="button"
        class={rise ? 'ed-usta ed-usta-up' : 'ed-usta'}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        aria-label={result ? `${t('usta.title')}: ${t('usta.outOf', { score: result.score })}` : t('usta.title')}
      >
        <span>{t('usta.title')}</span>
        <b class="num" key={result?.score}>
          {result?.score ?? '··'}
        </b>
        {rise > 0 && (
          <i class="num" key={`r${result?.score}`} aria-hidden="true">
            +{rise}
          </i>
        )}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('usta.title')} class="ed-usta-sheet">
        {!result ? (
          <p>{t('editor.judging')}</p>
        ) : (
          <>
            <p class="ed-score">
              <b class="num">{result.score}</b>
              <span aria-hidden="true">/100</span>
            </p>
            <p class="ed-band">{t(`usta.band.${result.band}`)}</p>
            <p class="ed-what">{t('usta.what')}</p>
            <ul class="ed-findings">
              {missed.map(f => {
                const source = sources.find(s => s.id === f.source);
                return (
                  <li key={f.id}>
                    <p class="ed-finding">{tx(f.text)}</p>
                    <p class="ed-why">{tx(f.why)}</p>
                    {source && (
                      <p class="ed-source">
                        {source.link ? (
                          <a href={source.link} target="_blank" rel="noopener">
                            {source.title}
                          </a>
                        ) : (
                          source.title
                        )}
                        {source.authors && <span>, {source.authors.join(', ')}</span>}
                      </p>
                    )}
                    {f.fix && (
                      <button type="button" class="btn" onClick={() => fix(f)}>
                        {t('editor.apply')}
                        <span class="visually-hidden">: {tx(f.fix.label)}</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {met.length > 0 && (
              <details class="ed-met" open={!missed.length}>
                <summary>
                  <Icon name="chevron-right" size={18} />
                  {t('editor.met')} <span class="num">({met.length})</span>
                </summary>
                <ul>
                  {met.map(f => (
                    <li key={f.id}>
                      <Icon name="check" size={18} />
                      {tx(f.text)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </Sheet>
    </>
  );
}
