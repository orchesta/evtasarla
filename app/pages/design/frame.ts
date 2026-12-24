// The frame of a page about one house: the house large, a calm column beside or under it. The server writes the same
// classes (server/pages.ts) and both carry these rules, so nothing moves when the app takes over its HTML.
export const FRAME_CSS = `
.ds-page { position: relative; padding-bottom: calc(6rem + var(--safe-b, 0px)); }
.ds-view { position: relative; height: max(260px, min(125vw, 488px, 100dvh - 340px)); background: linear-gradient(#151b21, #23282c 55%, #101316); }
.ds-view > .sg-stage, .ds-view > img { display: block; width: 100%; height: 100%; object-fit: cover; }
.ds-view::after { content: ''; position: absolute; inset: auto 0 0; height: 4rem; background: linear-gradient(transparent, var(--bg-0, #0c0d0e)); pointer-events: none; }
.ds-col { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; align-content: start; max-width: 36rem; margin: -.5rem auto 0; padding: 0 1rem; }
.ds-head { display: grid; gap: .25rem; }
.ds-name { margin: 0; font: 700 clamp(1.72rem, 1.204rem + 2.236vw, 2.795rem)/1.08 Sansita, 'Sansita Fallback', sans-serif; text-wrap: balance; overflow-wrap: anywhere; }
.ds-by { display: flex; flex-wrap: wrap; align-items: center; column-gap: .5rem; margin: 0; color: var(--ink-2, #c4bdaf); }
.ds-by a { display: inline-flex; align-items: center; min-height: 2.75rem; }
.ds-by > :not(:last-child)::after { content: '·'; margin-inline-start: .5rem; color: var(--ink-3, #999388); }
.ds-actions { position: fixed; z-index: 4; inset: auto 0 0; display: flex; justify-content: center; gap: .5rem; padding: .75rem max(1rem, var(--safe-r, 0px)) calc(.75rem + var(--safe-b, 0px)) max(1rem, var(--safe-l, 0px)); border-top: 1px solid var(--line, #26282c); background: var(--bg-0, #0c0d0e); }
.ds-actions > * { flex: 1 1 0; min-width: 0; max-width: 18rem; }
.ds-actions .btn-big { padding-inline: min(.75rem, 2vw); font-size: min(var(--fs-lg, 1.0625rem), 5vw); }
.ds-page.pv-page { padding-bottom: 0; }
.pv-page .ds-actions > * { max-width: 24rem; }
.pv-caption { min-height: 2.75rem; margin: 0; }
.pv-links { min-height: 2.75rem; }
@media (max-height: 480px) { .ds-actions { position: static; padding: 0; border: 0; justify-content: flex-start; } .ds-page { padding-bottom: 2rem; } }
@media (min-width: 900px), (orientation: landscape) and (min-width: 640px) {
  .ds-page { display: grid; grid-template-columns: minmax(0, 1fr) clamp(19rem, 34vw, 30rem); padding-bottom: 0; }
  .ds-view { position: sticky; top: 0; height: 100dvh; }
  .ds-view::after { display: none; }
  .ds-col { width: 100%; min-height: 100dvh; margin: 0; padding: 5.5rem clamp(1rem, 2.5vw, 2.5rem) 3rem; gap: 1.5rem; border-left: 1px solid var(--line, #26282c); background: var(--bg-0, #0c0d0e); }
  .ds-actions { position: static; justify-content: flex-start; padding: 0; border: 0; }
}
`;
