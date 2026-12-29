// One polite region for short messages. Plain DOM, so that state code can call it; it stays on top of open dialogs.
import { signal } from '@preact/signals';
import { t } from '../i18n/index.ts';
import { iconSvg } from './icons.ts';

export interface ToastOptions {
  action?: { label: string; run(): void };
  /** default 4000, with an action 6000 */
  ms?: number;
}

/** a message is up: whatever else wants to say something there waits */
export const toastUp = signal(false);

let box: HTMLElement | null = null,
  timer: ReturnType<typeof setTimeout> | undefined,
  rest = 0;

/** inside a modal dialog the rest of the page cannot be used, so the region moves there */
export function placeToast(): void {
  if (!box) return;
  const host = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  if (box.parentNode === host) return;
  const open = box.childElementCount > 0;
  host.append(box);
  if (open) box.showPopover?.();
}

function hide(): void {
  clearTimeout(timer);
  if (!box) return;
  if (box.matches(':popover-open')) box.hidePopover();
  box.replaceChildren();
  toastUp.value = false;
}

export { hide as dismissToast };

const arm = () => {
  clearTimeout(timer);
  timer = setTimeout(hide, rest);
};

function setUp(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ui-toast';
  el.setAttribute('role', 'status');
  el.popover = 'manual';
  el.addEventListener('pointerenter', () => clearTimeout(timer));
  el.addEventListener('pointerleave', arm);
  el.addEventListener('focusin', () => clearTimeout(timer));
  el.addEventListener('focusout', arm);
  document.body.append(el);
  return el;
}

export function toast(text: string, o: ToastOptions = {}): void {
  if (typeof document === 'undefined') return;
  box ??= setUp();
  hide();
  placeToast();
  // to the top of the top layer, above a dialog that opened after the last message
  box.showPopover?.();
  const message = document.createElement('p'),
    close = document.createElement('button');
  message.textContent = text;
  close.type = 'button';
  close.className = 'btn btn-quiet btn-icon';
  close.innerHTML = iconSvg('close');
  close.setAttribute('aria-label', t('nav.close'));
  close.onclick = hide;
  box.append(message);
  if (o.action) {
    const { label, run } = o.action,
      button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn ui-toast-action';
    button.textContent = label;
    button.onclick = () => {
      hide();
      run();
    };
    box.append(button);
  }
  box.append(close);
  rest = o.ms ?? (o.action ? 6000 : 4000);
  toastUp.value = true;
  arm();
}
