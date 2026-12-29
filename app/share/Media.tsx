// The story picture and the building film. The picture is made as soon as the buttons show, so that the tap that
// shares it still counts as the user's; the film takes long and is made when somebody asks for it.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { House } from '../core/model.ts';
import { t } from '../i18n/index.ts';
import { filmScale } from '../render/quality.ts';
import { stage } from '../stage/control.ts';
import { api } from '../state/api.ts';
import { lessMotion } from '../state/settings.ts';
import { Button } from '../ui/Button.tsx';
import { Spinner } from '../ui/controls.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { Give, type Made, made } from './Give.tsx';
import { type ShareData, sourced } from './links.ts';
import { Photo } from './Photo.tsx';
import { type Caption, filmWords, pair, story, viewerWith } from './pictures.ts';
import { Copy } from './Row.tsx';

function Film({ data, caption, onFile }: { data: ShareData; caption: Caption; onFile(f: Made): void }) {
  const [progress, setProgress] = useState(0),
    [film, setFilm] = useState<Made | null>(null);
  const [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    let lock = null as WakeLockSentinel | null;
    const awake = async () => {
      if (document.hidden || stop.signal.aborted) return;
      try {
        lock = (await navigator.wakeLock?.request('screen')) ?? null;
      } catch {
        /* the screen may go dark */
      }
      if (stop.signal.aborted) void lock?.release();
    };
    setFailed(false);
    setProgress(0);
    void awake();
    document.addEventListener('visibilitychange', awake);
    void (async () => {
      try {
        const v = await viewerWith(data.house!);
        if (!v) throw new Error('no-viewer');
        const overlay = await filmWords(data.house!, caption);
        const { blob } = await v.film({
          width: 1080,
          height: 1920,
          seconds: 6,
          fps: 30,
          safe: { x: 0.02, y: 0.22, w: 0.96, h: 0.4 },
          overlay,
          signal: stop.signal,
          onProgress: p => setProgress(p),
        });
        const file = made(blob, 'evtasarla-video.mp4');
        setFilm(file);
        onFile(file);
        api.event('video_ok');
      } catch (e) {
        if (!stop.signal.aborted) {
          console.warn('film', e);
          setFailed(true);
        }
      } finally {
        void lock?.release();
      }
    })();
    return () => {
      stop.abort();
      document.removeEventListener('visibilitychange', awake);
    };
  }, [attempt]);

  if (failed)
    return (
      <>
        <p role="alert">{t('success.videoError')}</p>
        <Button onClick={() => setAttempt(attempt + 1)}>{t('common.retry')}</Button>
      </>
    );
  if (!film)
    return (
      <div class="sh-making">
        <p role="status">{t('success.videoMaking')}</p>
        <progress max={1} value={progress} aria-label={t('success.video')} />
      </div>
    );
  return (
    <>
      <video
        class="sh-tall"
        src={film.url}
        aria-label={t('success.videoAlt', { name: data.name })}
        controls
        loop
        muted
        playsInline
        autoplay={!lessMotion.value}
      />
      <Give items={[film]} />
      <Copy
        class="sh-caption"
        value={t('share.videoCaption', { url: sourced(data.url, 'sh') })}
        label={t('success.copyCaption')}
      />
    </>
  );
}

/** made when somebody asks: the stage has to show the first house for a moment */
function Pair({ data, caption, onFile }: { data: ShareData; caption: Caption; onFile(f: Made): void }) {
  const [picture, setPicture] = useState<Made | null>(null),
    [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false;
    setFailed(false);
    pair(data.house!, data.first!, caption).then(
      blob => {
        const file = made(blob, 'evtasarla-once-sonra.jpg');
        onFile(file);
        if (gone) return;
        setPicture(file);
        api.event('pair_ok');
      },
      e => {
        console.warn('pair', e);
        if (!gone) setFailed(true);
      },
    );
    return () => {
      gone = true;
    };
  }, [attempt]);
  if (failed)
    return (
      <>
        <p role="alert">{t('success.storyFail')}</p>
        <Button onClick={() => setAttempt(attempt + 1)}>{t('common.retry')}</Button>
      </>
    );
  return picture ? (
    <PairView data={data} picture={picture} />
  ) : (
    <p class="sh-wait">
      <Spinner /> {t('success.preparing')}
    </p>
  );
}
const PairView = ({ data, picture }: { data: ShareData; picture: Made }) => (
  <>
    <img class="sh-tall" src={picture.url} width="1080" height="1920" alt={t('pair.alt', { name: data.name })} />
    <Give items={[picture]} hint={matchMedia('(pointer: coarse)').matches ? t('success.saveImageHint') : undefined} />
  </>
);

/** did anything about it change that can be seen? */
const looks = (h: House) => JSON.stringify({ ...h, name: '', province: null });

export function Media({ data, caption }: { data: ShareData; caption: Caption }) {
  const [picture, setPicture] = useState<Made | null>(null),
    [lost, setLost] = useState(false);
  const [canFilm, setCanFilm] = useState(false),
    [open, setOpen] = useState<'photo' | 'story' | 'pair' | 'film' | null>(null);
  const [changed] = useState(() => !!data.first && looks(data.first) !== looks(data.house!));
  const film = useRef<Made | null>(null),
    both = useRef<Made | null>(null),
    shown = useRef<Made | null>(null);
  useEffect(() => {
    let gone = false;
    void filmScale(1080, 1920, 30).then(k => {
      if (!gone) setCanFilm(k > 0);
    });
    void (async () => {
      try {
        const v = await viewerWith(data.house!);
        if (!v) {
          if (!gone) setLost(true);
          return;
        }
        const blob = await story(v, data.house!, caption);
        if (gone) return;
        shown.current = made(blob, 'evtasarla-hikaye.jpg');
        setPicture(shown.current);
        api.event('story_ok');
      } catch (e) {
        console.warn('story', e);
        if (!gone) setLost(true);
      }
    })();
    return () => {
      gone = true;
      for (const m of [shown.current, film.current, both.current]) if (m) URL.revokeObjectURL(m.url);
    };
  }, []);

  // no 3D, no pictures: then there is nothing to offer
  if (stage.status.value === 'no-webgl') return null;
  return (
    <div class="sh-media">
      {!lost && (
        <Button icon="download" onClick={() => setOpen('photo')}>
          {t('photo.title')}
        </Button>
      )}
      <Button icon="picture" onClick={() => setOpen('story')}>
        {t('success.story')}
      </Button>
      {changed && !lost && (
        <Button icon="pair" onClick={() => setOpen('pair')}>
          {t('pair.title')}
        </Button>
      )}
      {canFilm && !lost && (
        <Button icon="film" onClick={() => setOpen('film')}>
          {t('success.video')}
        </Button>
      )}
      <Sheet open={open === 'photo'} onClose={() => setOpen(null)} title={t('photo.title')} class="sh-view">
        {open === 'photo' && <Photo house={data.house!} name={data.name} />}
      </Sheet>
      <Sheet open={open === 'story'} onClose={() => setOpen(null)} title={t('success.story')} class="sh-view">
        {picture ? (
          <>
            <img
              class="sh-tall"
              src={picture.url}
              width="1080"
              height="1920"
              alt={t('success.storyAlt', { name: data.name })}
            />
            <Give
              items={[picture]}
              hint={matchMedia('(pointer: coarse)').matches ? t('success.saveImageHint') : undefined}
            />
          </>
        ) : lost ? (
          <p role="alert">{t('success.storyFail')}</p>
        ) : (
          <p class="sh-wait">
            <Spinner /> {t('success.preparing')}
          </p>
        )}
      </Sheet>
      <Sheet open={open === 'pair'} onClose={() => setOpen(null)} title={t('pair.title')} class="sh-view">
        {open === 'pair' &&
          (both.current ? (
            <PairView data={data} picture={both.current} />
          ) : (
            <Pair
              data={data}
              caption={caption}
              onFile={f => {
                both.current = f;
              }}
            />
          ))}
      </Sheet>
      <Sheet open={open === 'film'} onClose={() => setOpen(null)} title={t('success.video')} class="sh-view">
        {open === 'film' &&
          (film.current ? (
            <>
              <video
                class="sh-tall"
                src={film.current.url}
                aria-label={t('success.videoAlt', { name: data.name })}
                controls
                loop
                muted
                playsInline
              />
              <Give items={[film.current]} />
            </>
          ) : (
            <Film
              data={data}
              caption={caption}
              onFile={f => {
                film.current = f;
              }}
            />
          ))}
      </Sheet>
    </div>
  );
}
