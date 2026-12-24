// The first screen: the living miniature and the way in. What lies below it is in Below.tsx.
import './first.css';
import { effect } from '@preact/signals';
import type { ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { House } from '../../core/model.ts';
import { type Key, t } from '../../i18n/index.ts';
import { go, Link, url } from '../../router.tsx';
import { Stage, stage } from '../../stage/Stage.tsx';
import { countOnce } from '../../state/api.ts';
import { begin, drafts } from '../../state/house.ts';
import { place, provinceName, provinceOf, setPlace } from '../../state/place.ts';
import { lessMotion } from '../../state/settings.ts';
import { btn } from '../../ui/Button.tsx';
import { Footer } from '../../ui/Footer.tsx';
import { Header } from '../../ui/Header.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { ProvincePicker } from '../../ui/ProvincePicker.tsx';
import { HERO, HERO_POSE, WIDE } from './hero.ts';

const SEED = 'evtasarla.home-seed';
const newSeed = () => Math.floor(Math.random() * 2 ** 31);
/** the same province shows the same house again until it is chosen anew */
function seedFor(fresh: boolean): number {
  try {
    const kept = Number(localStorage.getItem(SEED));
    if (!fresh && kept) return kept;
    const seed = newSeed() || 1;
    localStorage.setItem(SEED, String(seed));
    return seed;
  } catch {
    return 1;
  }
}
const generator = () => import('../../core/generate.ts');
const warmUp = () => void generator().catch(() => {});
/** the house of a province, in the light of the first screen */
async function houseFor(plate: number, seed: number): Promise<House> {
  const { generateHouse } = await generator();
  return { ...generateHouse({ seed, province: plate, style: provinceOf(plate)!.style }), env: HERO.env };
}
/** what lies below the first screen brings its data with it, so it comes after the first paint */
let below: ComponentType | null = null;
function useBelow(): ComponentType | null {
  const [, setReady] = useState(below !== null);
  // after the 3D code, so that it does not compete with the house; sooner for somebody who already scrolls
  const settled = !['off', 'loading'].includes(stage.status.value);
  useEffect(() => {
    if (below) return;
    const load = () =>
      void import('./Below.tsx').then(
        m => {
          below = m.Below;
          setReady(true);
        },
        () => {},
      );
    if (settled) return load();
    const late = setTimeout(load, 4000);
    addEventListener('scroll', load, { once: true, passive: true });
    return () => {
      clearTimeout(late);
      removeEventListener('scroll', load);
    };
  }, [settled]);
  return below;
}
const painted = () => new Promise<void>(r => requestAnimationFrame(() => setTimeout(r)));

function useWide(): boolean {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => {
    const media = matchMedia(WIDE),
      changed = () => setWide(media.matches);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  return wide;
}

export default function Home() {
  const wide = useWide(),
    Below = useBelow(),
    plate = place.value,
    chosen = provinceOf(plate);
  const [picking, setPicking] = useState(false),
    [busy, setBusy] = useState(false);
  /** the live view has shown a house: the photograph is not needed again */
  const [live, setLive] = useState(false);
  /** what the view was last asked to show; the house of a province arrives a moment later */
  const wanted = useRef<Promise<House>>(Promise.resolve(HERO)),
    current = useRef<House>(HERO),
    turn = useRef(0);
  const framing = useRef(wide);
  framing.current = wide;
  const pose = () => HERO_POSE[framing.current ? 'wide' : 'phone'];

  async function show(house: Promise<House>, build: boolean): Promise<void> {
    const mine = ++turn.current;
    wanted.current = house;
    setBusy(build);
    try {
      await painted();
      const h = await house;
      if (mine !== turn.current) return;
      current.current = h;
      const view = stage.viewer.peek();
      // the camera starts moving at once, the building follows
      if (h !== HERO) view?.view('hero', { ms: 400 });
      const shown = await stage.show(h, { animate: build ? 'build' : 'none' });
      if (shown && mine === turn.current && h === HERO) stage.viewer.peek()?.view(pose(), { ms: view ? 500 : 0 });
    } catch (e) {
      console.warn('home house', e);
    }
    if (mine === turn.current) setBusy(false);
  }

  useEffect(() => {
    countOnce('land_home');
    // the viewer frames a new model by itself and builds slowly by default; both are set right in the same task
    const before = stage.model.peek();
    const stop = effect(() => {
      const model = stage.model.value;
      if (!model || model === before) return;
      queueMicrotask(() => {
        if (current.current === HERO) stage.viewer.peek()?.view(pose(), { ms: 0 });
        else void stage.viewer.peek()?.playBuild({ ms: 1200 });
      });
    });
    const saved = place.peek();
    // coming back from another page the house stands already; only an empty view builds it up
    void show(
      saved === null ? Promise.resolve(HERO) : houseFor(saved, seedFor(false)),
      saved !== null && before === null,
    );
    return () => {
      stop();
      turn.current++;
      const view = stage.viewer.peek();
      view?.turn(false);
      view?.view('hero', { ms: 0 });
    };
  }, []);

  useEffect(() => {
    if (current.current === HERO) stage.viewer.peek()?.view(pose(), { ms: 0 });
  }, [wide]);

  const shown = stage.shown.value && stage.sharp.value,
    view = stage.viewer.value,
    less = lessMotion.value;
  useEffect(() => {
    if (shown) setLive(true);
  }, [shown]);
  // the slow turntable starts once the picture has turned into the model
  useEffect(() => {
    if (!live || !view || less) return;
    const id = setTimeout(() => view.turn(true), 1400);
    return () => clearTimeout(id);
  }, [live, view, less]);

  function pick(next: number | null): void {
    setPicking(false);
    setPlace(next);
    if (next === null) {
      if (current.current !== HERO) void show(Promise.resolve(HERO), true);
      return;
    }
    void show(houseFor(next, seedFor(true)), true);
  }

  const draft = drafts.value.find(d => !d.published);
  const plain = (e: MouseEvent) => !(e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
  async function start(e: MouseEvent) {
    // without a province and without a draft the editor makes a new house itself
    if (!plain(e) || (plate === null && !draft)) return;
    e.preventDefault();
    try {
      begin(plate === null ? (await generator()).generateHouse({ seed: newSeed() }) : await wanted.current);
    } catch {
      // the editor asks for it once more, and says so when that fails too
      return go(url('editor', {}, { il: plate }));
    }
    go(url('editor'));
  }

  const style = chosen ? t(`style.${chosen.style}`) : t('style.safranbolu');
  const name = wide ? 'wide' : 'phone';
  return (
    <>
      <main id="main" tabIndex={-1}>
        <section class="hm-first" aria-labelledby="hm-title" onPointerEnter={warmUp}>
          <Header float />
          <Stage
            input="orbit-x"
            label={t('home.heroLabel', { style })}
            class="hm-view"
            poster={
              live || plate !== null ? null : { src: `/img/hero/${name}.webp`, alt: t('home.heroLabel', { style }) }
            }
          />
          <div class="hm-copy">
            <h1 id="hm-title">{t('home.title')}</h1>
            <p class="hm-lead" aria-live="polite">
              {chosen ? (
                <>
                  <strong>{t('home.provinceChosen', { province: chosen.name, style })}</strong>
                  <br />
                  {busy ? t('home.building') : t(`province.${chosen.evidence}` as Key)}
                </>
              ) : (
                t('home.subtitle')
              )}
            </p>
            {draft && (
              <Link class={btn('primary', true, 'hm-draft')} href={url('editor', {}, { taslak: draft.id })}>
                {draft.picture ? <img src={draft.picture} alt="" width="36" height="36" /> : <Icon name="ev" />}
                {t('home.continue')}
              </Link>
            )}
            <button
              type="button"
              class="btn btn-big hm-province"
              aria-haspopup="dialog"
              onPointerDown={warmUp}
              onClick={() => setPicking(true)}
            >
              <span>{plate === null ? t('home.provinceButton') : provinceName(plate)}</span>
              <Icon name="chevron-down" size={20} />
            </button>
            <Link
              class={btn(draft ? undefined : 'primary', true, 'hm-start')}
              href={url('editor')}
              onClick={e => void start(e as unknown as MouseEvent)}
            >
              {t('home.start')}
            </Link>
            <p class="hm-hint">
              {t('home.startHint')} <Link href={url('editor', {}, { bos: 1 })}>{t('build.blank')}</Link>
            </p>
          </div>
        </section>
        {Below && <Below />}
      </main>
      <Footer />
      <ProvincePicker open={picking} value={plate} onPick={pick} onClose={() => setPicking(false)} />
    </>
  );
}
