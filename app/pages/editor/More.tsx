// The "more" menu of the editor and the sheet of ready-made houses.
import { useEffect, useState } from 'preact/hooks';
import type { ReadyHouse } from '../../core/model.ts';
import { t, tx } from '../../i18n/index.ts';
import { Link, url } from '../../router.tsx';
import { draft } from '../../state/house.ts';
import { IconButton } from '../../ui/Button.tsx';
import { LangSwitch } from '../../ui/Header.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Settings } from '../../ui/Settings.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { toast } from '../../ui/toast.ts';
import { beginReady, readyHouses, startBlank } from './open.ts';

function Picture({ id }: { id: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span class="ed-ready-art">
      {failed ? (
        <Icon name="ev" size={40} />
      ) : (
        <img src={`/img/ev/${id}.webp`} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      )}
    </span>
  );
}

function Ready({ open, onClose }: { open: boolean; onClose(): void }) {
  const [list, setList] = useState<ReadyHouse[]>([]);
  useEffect(() => {
    if (open && !list.length)
      void readyHouses().then(setList, () => {
        onClose();
        toast(t('state.loadError'));
      });
  }, [open]);
  const start = (r: ReadyHouse) => {
    const kept = draft.peek()?.changes;
    onClose();
    beginReady(r);
    if (kept) toast(t('editor.keptDraft'));
  };
  return (
    <Sheet open={open} onClose={onClose} title={t('editor.fromReady')} wide>
      <ul class="ed-ready">
        {list.map(r => (
          <li key={r.id}>
            <button type="button" onClick={() => start(r)}>
              <Picture id={r.id} />
              <span class="ed-ready-title">{tx(r.title)}</span>
              <span class="ed-ready-story">{tx(r.story)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

export function More({ onReplay }: { onReplay(): void }) {
  const [open, setOpen] = useState<'menu' | 'ready' | null>(null);
  return (
    <>
      <IconButton
        icon="more"
        label={t('nav.menu')}
        variant="quiet"
        aria-haspopup="dialog"
        onClick={() => setOpen('menu')}
      />
      <Sheet
        open={open === 'menu'}
        onClose={() => setOpen(o => (o === 'menu' ? null : o))}
        title={t('nav.menu')}
        class="ed-menu"
      >
        <ul>
          <li>
            <Link href={url('my')}>{t('my.title')}</Link>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                const kept = draft.peek()?.changes;
                setOpen(null);
                startBlank();
                if (kept) toast(t('editor.keptDraft'));
              }}
            >
              {t('build.blank')}
            </button>
          </li>
          <li>
            <button type="button" onClick={() => setOpen('ready')}>
              {t('editor.fromReady')}
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                setOpen(null);
                onReplay();
              }}
            >
              {t('editor.replay')}
            </button>
          </li>
          <li>
            <Link href={url('home')}>{t('nav.home')}</Link>
          </li>
        </ul>
        <div class="ed-menu-lang">
          <LangSwitch />
        </div>
        <Settings />
      </Sheet>
      <Ready open={open === 'ready'} onClose={() => setOpen(null)} />
    </>
  );
}
