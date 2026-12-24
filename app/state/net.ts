import { signal } from '@preact/signals';

export const online = signal(globalThis.navigator?.onLine !== false);
globalThis.addEventListener?.('online', () => {
  online.value = true;
});
globalThis.addEventListener?.('offline', () => {
  online.value = false;
});
