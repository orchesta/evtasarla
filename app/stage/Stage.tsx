import './stage.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { blank, canvas, type StageInsets, shows, stage, takeCanvas } from './control.ts';

export type { ShowOptions, StageStatus } from './control.ts';
export { stage };

export interface StageProps {
  input: 'orbit' | 'orbit-x' | 'none';
  /** name of the picture for screen readers */
  label: string;
  insets?: StageInsets;
  /** nothing moves by itself */
  quiet?: boolean;
  class?: string;
  /** picture shown until the first frame, same framing as the live view */
  poster?: { src: string; alt: string; srcset?: string; sizes?: string } | null;
  children?: ComponentChildren;
}

/** A box that shows the 3D view; the page gives it its size. Only one may be on the page at a time. */
export function Stage({ input, label, insets, quiet = false, class: cls, poster, children }: StageProps) {
  const host = useRef<HTMLDivElement>(null),
    [seen, setSeen] = useState(true);
  // a canvas that still shows another house stays behind the poster until this page has called show()
  const since = useRef(shows.peek());
  takeCanvas();
  const element = canvas.value!,
    view = stage.viewer.value,
    status = stage.status.value;

  useLayoutEffect(() => {
    const box = host.current!;
    box.prepend(element);
    const watch = new IntersectionObserver(([e]) => setSeen(e.isIntersecting));
    watch.observe(box);
    return () => {
      watch.disconnect();
      if (element.parentNode === box) {
        element.remove();
        stage.viewer.peek()?.pause();
      }
    };
  }, [element]);

  useEffect(() => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = requestIdleCallback(() => stage.warm(), { timeout: 2000 });
      return () => cancelIdleCallback(id);
    }
    const id = setTimeout(() => stage.warm(), 300);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', label);
    if (input === 'none') element.removeAttribute('tabindex');
    else element.tabIndex = 0;
    view?.setInput(input);
  }, [element, view, input, label]);
  useEffect(() => {
    view?.setInsets({ top: 0, right: 0, bottom: 0, left: 0, ...insets });
  }, [view, insets?.top, insets?.right, insets?.bottom, insets?.left]);
  useEffect(() => view?.setQuiet(quiet), [view, quiet]);
  useEffect(() => {
    if (seen) view?.resume();
    else view?.pause();
  }, [view, seen]);

  const live = stage.shown.value && (!poster || (shows.value > since.current && stage.sharp.value));
  const broken = status === 'no-webgl' || status === 'failed';
  const message = broken
    ? poster
      ? null
      : t(status === 'no-webgl' ? 'state.noWebgl' : 'state.loadError')
    : stage.slow.value
      ? t('state.slow')
      : !poster && blank.value
        ? t('state.loading')
        : null;
  return (
    <div ref={host} class={cls ? 'sg-stage ' + cls : 'sg-stage'}>
      {poster && (
        <img
          class={live && !broken ? 'sg-poster sg-gone' : 'sg-poster'}
          src={poster.src}
          srcset={poster.srcset}
          sizes={poster.sizes}
          alt={live ? '' : poster.alt}
          aria-hidden={live || undefined}
          decoding="async"
        />
      )}
      {message && (
        <div class="sg-message" role="status">
          <p>{message}</p>
          {status === 'failed' && (
            <button type="button" class="btn" onClick={stage.retry}>
              {t('common.retry')}
            </button>
          )}
        </div>
      )}
      {status === 'lost' && (
        <div class="sg-lost" role="alert">
          <p>{t('state.contextLost')}</p>
          <button type="button" class="btn" onClick={stage.retry}>
            {t('common.retry')}
          </button>
        </div>
      )}
      {children}
    </div>
  );
}
