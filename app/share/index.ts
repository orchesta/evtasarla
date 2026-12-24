// Publishing and sharing. The sheets and everything behind them load on first use.
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import type { ShareData } from './links.ts';

export type { ShareData };

const host = () =>
  import('./host.tsx').catch(e => {
    toast(t('state.loadError'));
    throw e;
  });

/** publishes the house of state/house.ts, or updates it when draft.published is set */
export function openPublish(): void {
  void host().then(
    h => h.publish(),
    () => {},
  );
}

/** the share row for any design or page; url may be a path */
export function openShare(d: ShareData): void {
  const url = new URL(d.url, location.href).href;
  void host().then(
    h => h.share({ ...d, url }),
    () => {},
  );
}
