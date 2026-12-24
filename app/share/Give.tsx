// Share and save for finished files.
import { t } from '../i18n/index.ts';
import { inAppBrowser } from '../render/quality.ts';
import { countOnce } from '../state/api.ts';
import { Button, btn } from '../ui/Button.tsx';
import { systemShare } from './Row.tsx';

export interface Made {
  file: File;
  url: string;
}
export const made = (blob: Blob, name: string): Made => ({
  file: new File([blob], name, { type: blob.type }),
  url: URL.createObjectURL(blob),
});

/** the same thing in one or more file types: the first is what gets shared, each can be saved */
export function Give({ items, hint }: { items: (Made & { label?: string })[]; hint?: string }) {
  const [{ file }] = items,
    app = inAppBrowser(),
    shares = !!navigator.canShare?.({ files: [file] });
  return (
    <>
      <div class="sh-give">
        {shares && (
          <Button
            variant="primary"
            icon="share"
            onClick={() => {
              countOnce('share_tap');
              systemShare({ files: [file] });
            }}
          >
            {t('success.share')}
          </Button>
        )}
        {!app &&
          items.map((m, i) => (
            <a key={m.url} class={btn(shares || i ? undefined : 'primary')} href={m.url} download={m.file.name}>
              {m.label ?? t('success.download')}
            </a>
          ))}
      </div>
      {hint && <p class="ui-hint">{hint}</p>}
      {app && !shares && (
        <p class="ui-hint">
          {t('inapp.banner')} {t(/iPhone|iPad/.test(navigator.userAgent) ? 'inapp.howIos' : 'inapp.howAndroid')}
        </p>
      )}
    </>
  );
}
