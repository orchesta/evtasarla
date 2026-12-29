// The editor: the house fills the screen; options sit beside it, shaped to phone, landscape or desktop.
import './editor.css';
import { effect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n/index.ts';
import { Link, url } from '../../router.tsx';
import { Stage, stage } from '../../stage/Stage.tsx';
import { countOnce } from '../../state/api.ts';
import { canRedo, canUndo, draft, house, lastChange, redo, saveState, setPicture, undo } from '../../state/house.ts';
import { online } from '../../state/net.ts';
import { Button, btn, IconButton } from '../../ui/Button.tsx';
import { Notice } from '../../ui/controls.tsx';
import { Header, LangSwitch } from '../../ui/Header.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { toast } from '../../ui/toast.ts';
import { Wordmark } from '../../ui/Wordmark.tsx';
import { live, playPending, say } from './act.ts';
import { Carried } from './Build.tsx';
import { isBlank, level, shownHouse, trial, wholeHouse } from './building.ts';
import { Handles } from './Handles.tsx';
import { More } from './More.tsx';
import { sendHouse, useAsked, useFinds } from './moments.ts';
import { type OpenError, openFromAddress } from './open.ts';
import { OneGroup, openTab, TabBar } from './Panel.tsx';
import { Dice, NameField, placeLine, replay, Ticks, Timeline, Tip } from './Parts.tsx';
import { propKey, SelectionBar, useSelection } from './Select.tsx';
import { moveKey, stopKeys, ViewTools, WalkPad } from './Tour.tsx';
import { Usta } from './Usta.tsx';
import { ALL_TABS, measure, panelOpen, pending, selection, shape, tight } from './ui.ts';

function back(): void {
  if (!canUndo.peek()) return;
  undo();
  say(t('undo.done'));
}

function keys(e: KeyboardEvent): void {
  const at = e.target as HTMLElement;
  if (at.closest('input, textarea, select, dialog')) return;
  const mod = e.ctrlKey || e.metaKey,
    key = e.key.toLowerCase();
  let used = true;
  if (mod && key === 'z') {
    if (e.shiftKey) redo();
    else back();
  } else if (mod && key === 'y') redo();
  else if (!mod && !e.altKey && key >= '1' && key <= '8' && key.length === 1) openTab(ALL_TABS[Number(key) - 1]);
  else if (!mod && moveKey(e)) {
    /* handled */
  }
  // arrows belong to the thing only when the picture has the keyboard
  else used = (at === document.body || !!at.closest('canvas, .ed-sel') || e.key === 'Escape') && propKey(e);
  if (used) {
    e.preventDefault();
    e.stopPropagation();
  }
}

/** a small picture of the house for the list of drafts, taken when the house has rested a while */
function useDraftPicture(): void {
  const h = house.value,
    shown = stage.shown.value,
    part = level.value;
  useEffect(() => {
    if (!h || !shown || part !== null) return;
    const timer = setTimeout(async () => {
      const v = stage.viewer.peek();
      if (!v || document.hidden || house.peek() !== h) return;
      try {
        const blob = await v.picture({ width: 240, height: 300, type: 'image/jpeg', quality: 0.8, view: 'hero' });
        const data = new FileReader();
        data.onload = () => {
          if (house.peek() === h) setPicture(data.result as string);
        };
        data.readAsDataURL(blob);
      } catch {
        /* the list shows a blank card */
      }
    }, 4000);
    return () => clearTimeout(timer);
  }, [h, shown, part]);
}

/** how much of the screen the panels cover, so that the house is framed in the rest */
function useCovered(): [(el: HTMLElement | null) => void, { w: number; h: number; top: number }] {
  const [size, setSize] = useState({ w: 0, h: 0, top: 0 }),
    watch = useRef<ResizeObserver | null>(null);
  const [ref] = useState(() => (el: HTMLElement | null) => {
    watch.current?.disconnect();
    if (!el) return;
    watch.current = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight, top: el.offsetTop }));
    watch.current.observe(el);
  });
  return [ref, size];
}

function Screen() {
  const h = house.value!,
    form = shape.value,
    desk = form === 'desk';
  const [cover, size] = useCovered();
  // the house is framed below the score and whatever tip is up
  const [head, info] = useCovered();
  useSelection();
  useDraftPicture();
  useFinds(h);
  useAsked();
  // while something is dragged, or one storey is worked on, the picture shows that instead of the finished house
  const view = shownHouse(trial.value ?? h, level.value);
  useEffect(() => {
    const last = lastChange.peek();
    void stage.show(
      view,
      !trial.peek() && last?.kind === 'change' && last.stage !== undefined ? { animate: 'pop', stage: last.stage } : {},
    );
  }, [view]);
  useEffect(() => wholeHouse, []);
  useEffect(
    () =>
      effect(() => {
        if (stage.model.value) playPending();
      }),
    [],
  );
  useEffect(() => {
    if (saveState.value === 'failed') toast(t('editor.saveFailed'), { ms: 9000 });
  }, [saveState.value]);

  const under = info.h ? info.top + info.h : form === 'land' ? 100 : 108;
  const insets = desk
    ? { left: size.w, top: 104, bottom: 64 }
    : form === 'land'
      ? { right: size.w, top: under, bottom: 16 }
      : { top: under, bottom: size.h + 16 };
  const place = placeLine(h);
  // messages and the walking pad keep clear of the panels
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--ed-under', `${form === 'phone' ? size.h + 72 : form === 'land' ? 72 : 112}px`);
    // in the place of a tip, which steps aside meanwhile
    const tip = document.querySelector<HTMLElement>('.ed-info .ed-tip');
    root.setProperty('--ed-over', `${tip ? info.top + tip.offsetTop : under + 8}px`);
    root.setProperty('--ed-left', desk ? `${size.w}px` : '0px');
    root.setProperty('--ed-right', form === 'land' ? `${size.w}px` : '0px');
    return () => {
      for (const v of ['--ed-under', '--ed-over', '--ed-left', '--ed-right']) root.removeProperty(v);
    };
  }, [form, size.w, size.h, under]);
  const history = (
    <>
      <IconButton icon="undo" label={t('editor.undo')} disabled={!canUndo.value} onClick={back} />
      <IconButton icon="redo" label={t('editor.redo')} disabled={!canRedo.value} onClick={redo} />
    </>
  );
  const publish = (
    <Button variant="primary" class="ed-publish" onClick={sendHouse}>
      {/* on a phone the long words would push the name of the site out of the bar */}
      {t(!draft.value?.published ? 'editor.publish' : desk ? 'editor.publishChanges' : 'publish.update')}
    </Button>
  );
  const canvas = (
    <Stage input="orbit" label={t('editor.canvasLabel')} insets={insets} quiet class="ed-stage">
      <Handles />
      <WalkPad />
    </Stage>
  );
  const about = (
    <div class="ed-about">
      <p class="ed-place">{place.main}</p>
      {place.note && <p class="ed-note">{place.note}</p>}
      {!online.value && (
        <p class="ed-offline" role="status">
          {t('state.offline')}
        </p>
      )}
    </div>
  );

  if (desk) {
    return (
      <>
        <header class="ed-top">
          <div class="ed-title-block">
            <NameField h={h} />
            {about}
            <Tip />
          </div>
          <div class="ed-actions">
            {history}
            <Dice />
            <LangSwitch />
            <More onReplay={replay} />
            {publish}
          </div>
        </header>
        {canvas}
        <aside class="ed-side" ref={cover}>
          <Link class="brand" href={url('home')} aria-label={'evtasarla, ' + t('nav.home')}>
            <Wordmark />
          </Link>
          <TabBar />
          <OneGroup h={h} />
        </aside>
        <Carried />
        <div class="ed-view">
          <div class="ed-right">
            <SelectionBar h={h} />
          </div>
          <div class="ed-bottom">
            {!isBlank(h) && <Usta h={h} />}
            <div class="ed-zoom">
              <ViewTools />
              <IconButton
                icon="minus"
                label={t('editor.zoomOut')}
                variant="quiet"
                onClick={() => stage.viewer.peek()?.zoom(1.2)}
              />
              <IconButton
                icon="plus"
                label={t('editor.zoomIn')}
                variant="quiet"
                onClick={() => stage.viewer.peek()?.zoom(0.83)}
              />
              <IconButton
                icon="home-view"
                label={t('editor.resetView')}
                variant="quiet"
                onClick={() => stage.viewer.peek()?.view('hero')}
              />
            </div>
          </div>
          <Timeline />
        </div>
      </>
    );
  }
  const open = form === 'land' || panelOpen.value;
  return (
    <>
      <header class="ed-top">
        <Link class={btn('quiet', false, 'btn-icon')} href={url('home')} aria-label={t('nav.home')}>
          <Icon name="back" />
        </Link>
        <span class="ed-brand">
          <Wordmark />
        </span>
        <More onReplay={replay} />
        {publish}
      </header>
      {canvas}
      <div class="ed-info" ref={head}>
        <Ticks />
        {!isBlank(h) && <Usta h={h} />}
        {about}
        <Tip />
      </div>
      <div class="ed-dock" ref={form === 'phone' ? cover : undefined}>
        <SelectionBar h={h} />
        <div class="ed-tools">
          <div class="ed-history">
            {history}
            <ViewTools small />
          </div>
          <Dice />
        </div>
        <div class={open ? 'ed-panel' : 'ed-panel ed-shut'} ref={form === 'land' ? cover : undefined}>
          {form === 'land' && <TabBar />}
          {open && <OneGroup h={h} />}
          {form === 'phone' && <TabBar />}
        </div>
      </div>
      <Carried />
    </>
  );
}

export default function Editor() {
  const [error, setError] = useState<OpenError | null>(null),
    [ready, setReady] = useState(false);
  const [left] = useState(() => new AbortController());
  const load = () => {
    setError(null);
    void openFromAddress(left.signal).then(e => {
      if (left.signal.aborted) return;
      setError(e);
      setReady(true);
    });
  };
  useEffect(() => {
    countOnce('editor_open');
    measure();
    selection.value = null;
    pending.value = null;
    load();
    addEventListener('keydown', keys, true);
    addEventListener('keyup', stopKeys, true);
    addEventListener('blur', stopKeys);
    return () => {
      left.abort();
      removeEventListener('keydown', keys, true);
      removeEventListener('keyup', stopKeys, true);
      removeEventListener('blur', stopKeys);
    };
  }, []);
  const noWebgl = stage.status.value === 'no-webgl';
  const plain = noWebgl || !!error;
  return (
    <main id="main" tabIndex={-1} class={plain ? 'ed-plain' : `ed ed-${shape.value}${tight.value ? ' ed-tight' : ''}`}>
      <h1 class="visually-hidden">{t('nav.design')}</h1>
      {plain ? (
        <>
          <Header />
          <div class="ed-sorry">
            <p class="head">{noWebgl ? t('state.noWebgl') : error!.text}</p>
            {noWebgl && /Android|iPhone|iPad/.test(navigator.userAgent) && (
              <p class="muted">{t(/iPhone|iPad/.test(navigator.userAgent) ? 'inapp.howIos' : 'inapp.howAndroid')}</p>
            )}
            <div>
              {!noWebgl && error!.retry && <Button onClick={load}>{t('common.retry')}</Button>}
              {!noWebgl && (
                <Button
                  variant="primary"
                  onClick={() => {
                    history.replaceState(history.state, '', url('editor'));
                    location.reload();
                  }}
                >
                  {t('home.start')}
                </Button>
              )}
              <Link class={btn(noWebgl ? 'primary' : undefined)} href={url('gallery')}>
                {t('nav.gallery')}
              </Link>
            </div>
          </div>
        </>
      ) : ready && house.value ? (
        <Screen />
      ) : (
        <>
          <Stage input="none" label={t('editor.canvasLabel')} quiet class="ed-stage" />
          {!online.value && <Notice>{t('state.offline')}</Notice>}
        </>
      )}
      <p class="visually-hidden" aria-live="polite">
        {live.value}
      </p>
    </main>
  );
}
