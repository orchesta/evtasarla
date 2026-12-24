// A plain photo of the house, without words on it, to keep as JPG or PNG.
import { useEffect, useState } from 'preact/hooks';
import type { House } from '../core/model.ts';
import { t } from '../i18n/index.ts';
import { api } from '../state/api.ts';
import { fold } from '../state/place.ts';
import { Button } from '../ui/Button.tsx';
import { Segment, Spinner } from '../ui/controls.tsx';
import { Give, type Made, made } from './Give.tsx';
import { type PhotoShape, photo, viewerWith } from './pictures.ts';

const SHAPES: PhotoShape[] = ['wide', 'tall'];

export function Photo({ house, name }: { house: House; name: string }) {
  const [shape, setShape] = useState<PhotoShape>('wide'),
    [files, setFiles] = useState<Made[] | null>(null);
  const [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false,
      mine: Made[] = [];
    setFiles(null);
    setFailed(false);
    void (async () => {
      try {
        const v = await viewerWith(house);
        if (!v) throw new Error('no-viewer');
        if (gone) return;
        const { jpg, png } = await photo(v, house, shape);
        if (gone) return;
        const file = `evtasarla-${
          fold(name)
            .match(/[a-z0-9]+/g)
            ?.join('-') ?? 'ev'
        }`;
        mine = [made(jpg, file + '.jpg'), made(png, file + '.png')];
        setFiles(mine);
        api.event('photo_ok');
      } catch (e) {
        console.warn('photo', e);
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      for (const m of mine) URL.revokeObjectURL(m.url);
    };
  }, [shape, attempt]);
  return (
    <>
      <Segment
        label={t('photo.shape')}
        value={shape}
        options={SHAPES.map(id => ({ id, label: t(`photo.${id}`) }))}
        onChange={s => setShape(s)}
      />
      <div class={`sh-photo sh-photo-${shape}`}>
        {files ? (
          <img src={files[0].url} alt={t('photo.alt', { name })} />
        ) : failed ? (
          <div role="alert">
            <p>{t('success.storyFail')}</p>
            <Button onClick={() => setAttempt(attempt + 1)}>{t('common.retry')}</Button>
          </div>
        ) : (
          <p class="sh-wait">
            <Spinner /> {t('success.preparing')}
          </p>
        )}
      </div>
      {files && (
        <Give
          items={[
            { ...files[0], label: t('photo.jpg') },
            { ...files[1], label: t('photo.png') },
          ]}
          hint={t(matchMedia('(pointer: coarse)').matches ? 'success.saveImageHint' : 'photo.hint')}
        />
      )}
    </>
  );
}
