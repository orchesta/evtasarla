import './ui.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { REGIONS, type Region } from '../api/types.ts';
import { t } from '../i18n/index.ts';
import { findProvinces, fold } from '../state/place.ts';
import { Field } from './controls.tsx';
import { Icon } from './Icon.tsx';
import { Sheet } from './Sheet.tsx';

export interface ProvincePickerProps {
  open: boolean;
  /** a plate number, or null for "without a province" */
  onPick(plate: number | null): void;
  /** closed without choosing */
  onClose(): void;
  value?: number | null;
  /** text of the choice that picks nothing, when "without a province" reads wrong (a filter) */
  skip?: string;
  /** replaces the usual heading and the sentence under it */
  title?: string;
  /** also offers the seven regions, for a place that is not where a house stands */
  onRegion?(region: Region): void;
  region?: string | null;
}

export function ProvincePicker({ open, onPick, onClose, value, skip, title, onRegion, region }: ProvincePickerProps) {
  const [text, setText] = useState(''),
    search = useRef<HTMLInputElement>(null);
  const found = findProvinces(text),
    regions = onRegion ? REGIONS.filter(r => fold(t(`region.${r}`)).includes(fold(text.trim()))) : [];
  useEffect(() => {
    setText('');
    // on a touch screen the keyboard would cover the list
    if (open && matchMedia('(pointer: fine)').matches) search.current?.focus();
  }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title={title ?? t('province.title')} class="ui-provinces">
      {!title && <p class="ui-provinces-lead">{t('province.lead')}</p>}
      <div class="ui-provinces-search">
        <Field
          label={t('province.searchPlaceholder')}
          type="search"
          inputRef={search}
          value={text}
          autocomplete="off"
          enterkeyhint="search"
          onInput={e => setText(e.currentTarget.value)}
          // without preventDefault the same key press would go on to the button that gets the focus back, and reopen the sheet
          onKeyDown={e => {
            if (e.key === 'Enter' && text && found.length + regions.length) {
              e.preventDefault();
              if (found.length) onPick(found[0].plate);
              else onRegion?.(regions[0]);
            }
          }}
        />
      </div>
      <button type="button" class="ui-province ui-province-skip" onClick={() => onPick(null)}>
        {skip ?? t('province.skip')}
      </button>
      {regions.length > 0 && (
        <ul class="ui-regions" aria-label={t('province.regions')}>
          {regions.map(r => (
            <li key={r}>
              <button type="button" class="chip" aria-current={r === region || undefined} onClick={() => onRegion?.(r)}>
                {t(`region.${r}`)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {found.length + regions.length === 0 && (
        <p class="muted" role="status">
          {t('province.noMatch')}
        </p>
      )}
      <ul>
        {found.map(p => (
          <li key={p.plate}>
            <button
              type="button"
              class="ui-province"
              aria-current={p.plate === value || undefined}
              onClick={() => onPick(p.plate)}
            >
              <span class="ui-plate num" aria-hidden="true">
                {String(p.plate).padStart(2, '0')}
              </span>
              <span>{p.name}</span>
              {!title && p.evidence !== 'assigned' && <span class="ui-province-style">{t(`style.${p.style}`)}</span>}
              {p.plate === value && <Icon name="check" size={20} />}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
