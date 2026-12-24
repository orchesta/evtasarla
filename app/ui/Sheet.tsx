import './ui.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { overlay } from '../router.tsx';
import { IconButton } from './Button.tsx';
import { placeToast } from './toast.ts';

export interface SheetProps {
  open: boolean;
  /** Escape, backdrop, close button and "back" all end here: set open to false */
  onClose(): void;
  title: string;
  wide?: boolean;
  class?: string;
  children?: ComponentChildren;
}

/** A native modal dialog: bottom sheet on phones, centred on desktop. Contents may carry autofocus; else the title gets focus. */
export function Sheet({ open, onClose, title, wide, class: cls, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    id = useId();
  const close = useRef(onClose),
    [used, setUsed] = useState(open);
  useEffect(() => {
    close.current = onClose;
  });
  if (open && !used) setUsed(true);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const opener = document.activeElement as HTMLElement | null;
    dialog.showModal();
    if (!dialog.querySelector('[autofocus]')) heading.current?.focus();
    // a message that was already up moves above the new dialog
    placeToast();
    const off = overlay(() => close.current());
    return () => {
      off();
      dialog.close();
      placeToast();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  let pressed: EventTarget | null = null;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the click only closes from the backdrop, Escape does it on the keyboard
    <dialog
      ref={ref}
      class={['sheet', wide && 'wide', cls].filter(Boolean).join(' ')}
      aria-labelledby={id}
      onCancel={e => {
        e.preventDefault();
        close.current();
      }}
      // the browser may close on its own (a second Escape)
      onClose={() => {
        if (open && !ref.current?.open) close.current();
      }}
      onPointerDown={e => {
        pressed = e.target;
      }}
      onClick={e => {
        if (e.target === ref.current && pressed === ref.current) close.current();
      }}
    >
      {used && (
        <>
          <div class="sheet-head">
            <h2 id={id} ref={heading} tabIndex={-1} class="ui-sheet-title">
              {title}
            </h2>
            <IconButton icon="close" label={t('nav.close')} variant="quiet" onClick={() => close.current()} />
          </div>
          <div class="sheet-body">{children}</div>
        </>
      )}
    </dialog>
  );
}
