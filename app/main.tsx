import './ui/base.css';
import { signal } from '@preact/signals';
import { Component, type ComponentChildren, render } from 'preact';
import { initI18n, t } from './i18n/index.ts';
import { loadFailed, loadPage, pages, route, title } from './router.tsx';
import { arrive } from './state/api.ts';
import { online } from './state/net.ts';
import { Notice } from './ui/controls.tsx';

/** a file of an older release is gone (Vite reports it for its own chunks) */
const outdated = signal(false);
addEventListener('vite:preloadError', () => {
  if (online.value) outdated.value = true;
});

class Boundary extends Component<{ children: ComponentChildren }, { failed: boolean }> {
  override state = { failed: false };
  static override getDerivedStateFromError = () => ({ failed: true });
  override componentDidCatch(error: unknown) {
    console.error(error);
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main id="main" tabIndex={-1} style={{ padding: 'var(--s7) var(--s4)', maxWidth: '32rem', margin: '0 auto' }}>
        <Notice tone="error" action={{ label: t('common.retry'), run: () => location.reload() }}>
          {t('state.loadError')}
        </Notice>
      </main>
    );
  }
}

function App() {
  const r = route.value,
    Page = pages[r.page];
  const stale = outdated.value || (loadFailed.value && online.value),
    broken = loadFailed.value || outdated.value;
  return (
    <>
      {/* biome-ignore lint/a11y/useValidAnchor: the router owns the address, so the skip link moves the focus itself */}
      <a
        class="skip-link"
        href="#main"
        onClick={e => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {t('ui.skip')}
      </a>
      {broken && (
        <div class="app-failed">
          <Notice action={{ label: t(stale ? 'state.reload' : 'common.retry'), run: () => location.reload() }}>
            {t(stale ? 'state.newVersion' : 'state.loadError')}
          </Notice>
        </div>
      )}
      {/* a new key drops a page that broke, and keeps one page from reusing another's state */}
      <Boundary key={r.path}>{Page && <Page />}</Boundary>
    </>
  );
}

const root = document.getElementById('app')!;
async function start() {
  arrive(location.search);
  const page = loadPage(route.value.page).catch(() => {
    loadFailed.value = true;
  });
  await initI18n();
  await page;
  document.title = title(route.value.page);
  root.replaceChildren();
  render(<App />, root);
}
start().catch(error => {
  // not even the texts arrived: the static page stays
  console.error(error);
});
