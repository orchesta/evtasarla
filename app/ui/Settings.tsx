import './ui.css';
import { useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { chooseLevel } from '../render/quality.ts';
import { drawn, haptics, motion, quality, sound } from '../state/settings.ts';
import { Segment } from './controls.tsx';

/** the settings of this device; used in the menu */
export function Settings() {
  const [guess] = useState(() => (drawn.peek() ? null : chooseLevel())),
    now = quality.value === 'auto' ? (drawn.value ?? guess ?? 'mid') : quality.value;
  return (
    <div class="ui-settings">
      <label class="ui-check">
        <input
          type="checkbox"
          checked={motion.value === 'less'}
          onChange={e => {
            motion.value = e.currentTarget.checked ? 'less' : 'system';
          }}
        />
        <span>{t('settings.motion')}</span>
      </label>
      <label class="ui-check">
        <input
          type="checkbox"
          checked={sound.value}
          onChange={e => {
            sound.value = e.currentTarget.checked;
          }}
        />
        <span>{t('settings.sound')}</span>
      </label>
      {'vibrate' in navigator && (
        <label class="ui-check">
          <input
            type="checkbox"
            checked={haptics.value}
            onChange={e => {
              haptics.value = e.currentTarget.checked;
            }}
          />
          <span>{t('settings.haptics')}</span>
        </label>
      )}
      <p class="ui-settings-name" aria-hidden="true">
        {t('settings.quality')}
      </p>
      <Segment
        again
        label={t('settings.quality')}
        value={now}
        onChange={v => {
          quality.value = v;
        }}
        options={[
          { id: 'low', label: t('settings.quality.low') },
          { id: 'mid', label: t('settings.quality.mid') },
          { id: 'high', label: t('settings.quality.high') },
        ]}
      />
      <p class="ui-hint">{t(`settings.quality.about.${now}`)}</p>
      <label class="ui-check">
        <input
          type="checkbox"
          checked={quality.value === 'auto'}
          onChange={e => {
            quality.value = e.currentTarget.checked ? 'auto' : now;
          }}
        />
        <span>{t('settings.quality.auto')}</span>
      </label>
    </div>
  );
}
