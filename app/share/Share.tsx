// "Share" for a house or page that exists already.
import { t } from '../i18n/index.ts';
import { stage } from '../stage/control.ts';
import { Sheet } from '../ui/Sheet.tsx';
import { type ShareData, shortAddress } from './links.ts';
import { Media } from './Media.tsx';
import { Row } from './Row.tsx';

export function ShareSheet({ data, open, onClose }: { data: ShareData; open: boolean; onClose(): void }) {
  // pictures need the 3D view of the page underneath
  const drawable = !!data.house && !!document.querySelector('.sg-canvas') && stage.status.peek() !== 'no-webgl';
  return (
    <Sheet open={open} onClose={onClose} title={t('share.title')} class="sh-sheet">
      <div class="sh-send">
        <p class="sh-what head">{data.name}</p>
        <Row data={data} />
        {drawable && (
          <Media
            data={data}
            caption={{
              name: data.name,
              author: data.author ?? '',
              province: data.province ?? null,
              address: shortAddress(data.url),
            }}
          />
        )}
      </div>
    </Sheet>
  );
}
