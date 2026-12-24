// The house of a design or province page: poster first, the live house over it, one slow turn, and the build replay.
import { useEffect, useRef, useState } from 'preact/hooks';
import { type House, STAGES } from '../../core/model.ts';
import { t } from '../../i18n/index.ts';
import { Stage, stage } from '../../stage/Stage.tsx';
import { lessMotion } from '../../state/settings.ts';
import { Icon } from '../../ui/Icon.tsx';
import { type Look, starterLook } from '../../ui/starters.ts';

const HINTED = 'evtasarla.hint.rotate';
function firstTime(): boolean {
  try {
    if (localStorage.getItem(HINTED)) return false;
    localStorage.setItem(HINTED, '1');
  } catch {
    /* storage blocked */
  }
  return true;
}

/**
 * Puts the camera where the poster was taken from (app/share/pictures.ts, tools/pictures/posters.ts), the 4:5 picture
 * covering the box as object-fit does, so that the live house takes its place without a jump. A box that cuts the
 * picture badly (a wide screen) gets back a step that shows the whole house, to be taken once the picture is gone.
 */
async function asPictured(box: HTMLElement, look: Look | null): Promise<(() => void) | null> {
  const { fit } = await import('../../render/camera.ts');
  const { house: h, plot: p } = stage.model.peek()!.bounds;
  const around = (k: number) => {
    const m = (a: number, b: number) => a + (b - a) * k;
    return {
      min: [m(h.min[0], p.min[0]), 0, m(h.min[2], p.min[2])],
      max: [m(h.max[0], p.max[0]), h.max[1], m(h.max[2], p.max[2])],
    } as Parameters<typeof fit>[0];
  };
  const bounds = around(look?.k ?? 0.75);
  const sw = look ? 768 : 0.96 * 768,
    sh = look ? 960 : 0.88 * 960,
    pose = fit(bounds, look?.az ?? -34, look?.el ?? 21, sw, sh, 960, look ? 1.03 : 1.02);
  const W = box.clientWidth,
    H = box.clientHeight,
    covered = 960 * Math.max(W / 768, H / 960);
  stage.viewer
    .peek()!
    .view({ ...pose, radius: pose.radius * (960 / covered) * (Math.min(W, H) / Math.min(sw, sh)) }, { ms: 0 });
  if (covered < H * 1.08) return null;
  return () => stage.viewer.peek()?.view(fit(around(0.6), pose.az, pose.el, W, H, H, 1.08), { ms: 900 });
}

export function View({
  id,
  house,
  poster,
  label,
}: {
  id: string | null;
  house: House | null;
  poster: string | null;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null),
    [ready, setReady] = useState(false),
    back = useRef<(() => void) | null>(null);
  const [hint, setHint] = useState(false),
    [built, setBuilt] = useState<number | null>(null),
    [broken, setBroken] = useState(false);
  const turn = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!house) return;
    let alive = true;
    const look = id ? starterLook(id) : null;
    setReady(false);
    back.current = null;
    // a shipped picture has its own hour and season
    void stage.show(look ? { ...house, env: { time: look.time, season: look.season } } : house).then(async ok => {
      if (!ok || !alive) return;
      if (poster) back.current = await asPictured(box.current!, look);
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
      setReady(false);
    };
  }, [house]);
  // the turn starts when the picture has given way to the model, never under it
  const uncovered = ready && stage.sharp.value;
  useEffect(() => {
    if (!uncovered) return;
    const viewer = stage.viewer.peek()!;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const step = setTimeout(() => back.current?.(), 250);
    const start = setTimeout(() => {
      viewer.turn(true);
      turn.current = setTimeout(() => viewer.turn(false), 5000);
      if (firstTime()) {
        setHint(true);
        hide = setTimeout(() => setHint(false), 6000);
      }
    }, 1200);
    return () => {
      clearTimeout(step);
      clearTimeout(start);
      clearTimeout(hide);
      clearTimeout(turn.current);
      stage.viewer.peek()?.turn(false);
    };
  }, [uncovered]);

  const replay = async () => {
    clearTimeout(turn.current);
    const viewer = stage.viewer.peek()!;
    viewer.turn(false);
    setBuilt(0);
    await viewer.playBuild({ onStage: s => setBuilt(s + 1) });
    setBuilt(null);
  };
  const live = stage.shown.value && stage.sharp.value && stage.status.value === 'ready';
  return (
    <div class="ds-view" ref={box}>
      <Stage
        input="orbit-x"
        label={label}
        insets={poster && !broken ? undefined : { top: 56 }}
        poster={poster && !broken ? { src: poster, alt: label } : null}
      >
        {/* a picture that is not there must not leave its alt text over the loading line */}
        {poster && !broken && <img hidden src={poster} alt="" onError={() => setBroken(true)} />}
        {hint && live && (
          <p class="ds-hint">{t(matchMedia('(pointer: fine)').matches ? 'hint.rotateMouse' : 'hint.rotate')}</p>
        )}
        {built !== null && (
          <p class="ds-ticks" aria-hidden="true">
            {Array.from({ length: STAGES }, (_, i) => (
              <span key={i} class={i < built ? 'ds-on' : undefined} />
            ))}
          </p>
        )}
        {live && !lessMotion.value && (
          <button
            type="button"
            class="btn ds-replay"
            aria-label={t('editor.replay')}
            title={t('editor.replay')}
            onClick={() => void replay()}
          >
            <Icon name="play" size={20} />
            <span>{t('editor.replay')}</span>
          </button>
        )}
      </Stage>
      {stage.status.value === 'no-webgl' && <p class="ds-no3d">{t('design.no3d')}</p>}
    </div>
  );
}
