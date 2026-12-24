import './ui.css';

/** the mark: a house with wide eaves and a cumba over a narrower ground floor */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg viewBox="2 5 28 24" width={(size * 28) / 24} height={size} aria-hidden="true" focusable="false">
      <path fill="var(--accent)" d="M2.500 13.500 10 6h12l7.500 7.500z" />
      <path fill="var(--ink)" fill-rule="evenodd" d="M7 15h18v7.500H7zM9.500 16.500v4h4v-4zm9 0v4h4v-4z" />
      <path fill="var(--ink-3)" fill-rule="evenodd" d="M9.500 23.500h13V28h-13zM14 24.500V28h4v-3.500z" />
    </svg>
  );
}
export function Wordmark() {
  return (
    <>
      <Mark />
      <span>evtasarla</span>
    </>
  );
}
