import './info.css';
import { useState } from 'preact/hooks';
import { t } from '../../i18n/index.ts';
import { api } from '../../state/api.ts';
import { drafts, removeDraft } from '../../state/house.ts';
import { hideTeaName, setTeaName, shownName } from '../../state/me.ts';
import { forgetNews } from '../../state/news.ts';
import { setPlace } from '../../state/place.ts';
import { haptics, motion, quality, sound } from '../../state/settings.ts';
import { leaveTheme } from '../../state/week.ts';
import { Button } from '../../ui/Button.tsx';
import { Footer } from '../../ui/Footer.tsx';
import { Header } from '../../ui/Header.tsx';
import { Sheet } from '../../ui/Sheet.tsx';

// ================= OWNER: who runs this site, and the address people write to (removal requests, questions).
// Running your own copy? Put your own here. An empty address hides the section.
const OWNER = { name: 'Ayhan Yavuz Orchesta Teknoloji', page: 'https://orchesta.io/about' };
const CONTACT: string = 'hello@orchesta.io';
// =================

/** drafts, the device id with the edit keys, and everything else this site has put into the browser */
async function wipe(): Promise<void> {
  // the name next to the teas goes first: without the device id nobody could take it away later
  if (shownName()) await hideTeaName();
  setTeaName(null);
  for (const d of drafts.peek()) removeDraft(d.id);
  api.wipe();
  setPlace(null);
  motion.value = 'system';
  haptics.value = true;
  sound.value = true;
  leaveTheme();
  forgetNews();
  quality.value = 'auto';
  // the settings write themselves back with their default values
  for (const store of ['localStorage', 'sessionStorage'] as const) {
    try {
      for (const key of Object.keys(window[store]))
        if (key.startsWith('evtasarla.') && key !== 'evtasarla.settings') window[store].removeItem(key);
    } catch {
      /* storage blocked: nothing was saved */
    }
  }
}

export default function Privacy() {
  const [asking, setAsking] = useState(false),
    [done, setDone] = useState(false),
    [failed, setFailed] = useState(false);
  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} class="in-page">
        <h1>{t('privacy.title')}</h1>
        <p class="in-lead">{t('privacy.noAccount')}</p>
        <p>{t('privacy.device')}</p>
        <p>{t('privacy.server')}</p>
        <p>{t('privacy.names')}</p>
        <p>{t('privacy.teas')}</p>
        <p>{t('privacy.photos')}</p>
        <p>{t('privacy.person')}</p>
        <p>{t('privacy.stats')}</p>
        {CONTACT && (
          <>
            <h2>{t('privacy.contactTitle')}</h2>
            <p>
              {t('privacy.owner')}{' '}
              <a href={OWNER.page} rel="noopener">
                {OWNER.name}
              </a>
            </p>
            <p>
              {t('privacy.contact')} <a href={'mailto:' + CONTACT}>{CONTACT}</a>
            </p>
          </>
        )}
        <h2>{t('privacy.wipeTitle')}</h2>
        <p>{t('privacy.wipeNote')}</p>
        <p class="in-actions">
          <Button variant="danger" icon="trash" onClick={() => setAsking(true)}>
            {t('privacy.wipe')}
          </Button>
        </p>
        <p role="status">{done && t('privacy.wiped')}</p>
        <Sheet open={asking} onClose={() => setAsking(false)} title={t('privacy.wipe')}>
          <p>{t('privacy.wipeConfirm')}</p>
          <p class="in-note">{t('privacy.wipeNote')}</p>
          {failed && (
            <p class="field-error" role="alert">
              {t('privacy.wipeFailed')}
            </p>
          )}
          <p class="in-actions">
            <Button
              variant="danger"
              onClick={() => {
                setFailed(false);
                wipe().then(
                  () => {
                    setDone(true);
                    setAsking(false);
                  },
                  () => setFailed(true),
                );
              }}
            >
              {t('common.delete')}
            </Button>
            <Button onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
          </p>
        </Sheet>
      </main>
      <Footer />
    </>
  );
}
