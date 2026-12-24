import './ui.css';
import { useId } from 'preact/hooks';

// the slim waisted glass: wide lip, waist a third of the way down, round belly, small foot
const GLASS =
  'M7.500 4H24.500C24.500 9 21 12 21 16.500C21 20.500 24 23 24 28C24 32.500 22 35 20 36H12C10 35 8 32.500 8 28C8 23 11 20.500 11 16.500C11 12 7.500 9 7.500 4Z';
/** top and bottom of the tea when the glass is full */
const FULL = 8,
  BOTTOM = 35;

/** The rating symbol: fill 0..1, the level moves when it changes. Decoration: name the control around it. */
export function TeaGlass({ fill, size = 40 }: { fill: number; size?: number }) {
  const id = useId(),
    level = BOTTOM - (BOTTOM - FULL) * Math.min(1, Math.max(0, fill));
  return (
    <svg
      class={fill > 0 ? 'ui-tea ui-tea-full' : 'ui-tea'}
      viewBox="0 0 32 44"
      width={(size * 32) / 44}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <clipPath id={id}>
        <path d={GLASS} />
      </clipPath>
      <g clip-path={`url(#${id})`}>
        <g class="ui-tea-pour" style={{ transform: `translateY(${level}px)` }}>
          <rect class="ui-tea-liquid" x="4" y="0" width="24" height="36" />
          <rect class="ui-tea-surface" x="4" y="0" width="24" height="1.200" />
        </g>
      </g>
      <path class="ui-tea-glass" d={GLASS} />
      <path class="ui-tea-glint" d="M11.500 25.500c-.6 2.500 0 5 1.500 6.800" />
      <path class="ui-tea-saucer" d="M2 38.500h28c-2 2.800-6.500 4-14 4S4 41.300 2 38.500Z" />
    </svg>
  );
}
