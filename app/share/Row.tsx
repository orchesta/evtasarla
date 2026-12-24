// Where a link can go: the messaging apps as real links, the clipboard and the system's own share sheet.
import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { inAppBrowser } from '../render/quality.ts';
import { countOnce } from '../state/api.ts';
import { Button, btn } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { toast } from '../ui/toast.ts';
import { type ShareData, sourced, targets } from './links.ts';

/** in-app browsers do not open a second tab */
export const external = () => (inAppBrowser() ? {} : { target: '_blank', rel: 'noopener' });

/** a button that puts `value` on the clipboard; where that is refused, the text appears selected */
export function Copy({ value, label, class: cls }: { value: string; label: string; class?: string }) {
  const [byHand, setByHand] = useState(false),
    field = useRef<HTMLInputElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setByHand(false);
      toast(t('common.copied'));
    } catch {
      setByHand(true);
      requestAnimationFrame(() => field.current?.select());
    }
  };
  return (
    <>
      <Button class={cls} icon="link" onClick={() => void copy()}>
        {label}
      </Button>
      {byHand && (
        <div class="field sh-byhand">
          <p class="ui-hint" role="status">
            {t('success.copyFailed')}
          </p>
          <input
            ref={field}
            class="input"
            readOnly
            value={value}
            aria-label={t('success.linkLabel')}
            onFocus={e => e.currentTarget.select()}
          />
        </div>
      )}
    </>
  );
}

/** the system's share sheet; a cancelled one is not an error */
export function systemShare(data: Parameters<Navigator['share']>[0]): void {
  void navigator.share(data).catch(() => {});
}

export function Row({ data, rev, copyLabel }: { data: ShareData; rev?: number; copyLabel?: string }) {
  const to = targets(data, rev);
  const tapped = () => countOnce('share_tap');
  return (
    <div class="sh-row">
      <a class={btn('primary', true, 'sh-wide')} href={to.wa} {...external()} onClick={tapped}>
        <Icon name="whatsapp" size={22} />
        {t('success.whatsapp')}
      </a>
      <a class={btn()} href={to.x} {...external()} onClick={tapped}>
        <Icon name="x" size={20} />
        {t('success.x')}
      </a>
      <a class={btn()} href={to.tg} {...external()} onClick={tapped}>
        <Icon name="telegram" size={20} />
        {t('success.telegram')}
      </a>
      <Copy value={sourced(data.url, 'cp', rev)} label={copyLabel ?? t('success.copyLink')} />
      {'share' in navigator && (
        <Button
          icon="share"
          onClick={() => {
            tapped();
            systemShare(to.sheet);
          }}
        >
          {t('success.share')}
        </Button>
      )}
    </div>
  );
}
