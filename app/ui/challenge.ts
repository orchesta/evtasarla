// "Is a person there?" (Cloudflare Turnstile). Most visitors never see it: the check runs unseen and a box appears only
// when the service wants a tap. The script is loaded the first time the server asks.
import { ApiError } from '../api/client.ts';
import { lang } from '../i18n/index.ts';

interface Turnstile {
  render(
    at: HTMLElement,
    options: {
      sitekey: string;
      theme: 'dark';
      language: string;
      appearance: 'interaction-only';
      callback(token: string): void;
      'error-callback'(): boolean;
      'timeout-callback'(): void;
    },
  ): string;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const unavailable = () => new ApiError('challenge_unavailable', 0, true);

let loading: Promise<Turnstile> | undefined;
function load(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((done, failed) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => (window.turnstile ? done(window.turnstile) : failed(unavailable()));
    script.onerror = () => {
      script.remove();
      failed(unavailable());
    };
    document.head.append(script);
  }).catch(e => {
    loading = undefined; // offline or blocked: the next try loads it again
    throw e;
  });
  return loading;
}

/** a token for the header X-Turnstile; it works once */
export async function askPerson(siteKey: string): Promise<string> {
  const service = await load();
  const box = document.createElement('div');
  box.className = 'ui-challenge';
  // everything outside an open modal dialog is covered and cannot be tapped
  const dialogs = document.querySelectorAll('dialog:modal');
  (dialogs[dialogs.length - 1] ?? document.body).append(box);
  let id = '';
  try {
    return await new Promise<string>((done, failed) => {
      id = service.render(box, {
        sitekey: siteKey,
        theme: 'dark',
        language: lang.peek(),
        appearance: 'interaction-only',
        callback: done,
        'error-callback': () => {
          failed(unavailable());
          return true;
        },
        'timeout-callback': () => failed(new ApiError('challenge_required', 403, true)),
      });
    });
  } finally {
    if (id) service.remove(id);
    box.remove();
  }
}
