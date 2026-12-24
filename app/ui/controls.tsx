// Small form controls.
import './ui.css';
import type { ButtonHTMLAttributes, ComponentChildren, InputHTMLAttributes } from 'preact';
import { useId } from 'preact/hooks';
import { formatNumber, t } from '../i18n/index.ts';
import { IconButton } from './Button.tsx';

/** one of a few, as native radio buttons */
export function Segment<T extends string>({
  options,
  value,
  onChange,
  label,
  again,
  class: cls,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange(id: T): void;
  label: string;
  class?: string;
  /** also report a press on the option that is already on (a guess becomes a choice) */ again?: boolean;
}) {
  const name = useId();
  return (
    <fieldset class={'ui-segment' + (cls ? ' ' + cls : '')}>
      <legend class="visually-hidden">{label}</legend>
      {options.map(o => (
        <label key={o.id}>
          <input
            type="radio"
            name={name}
            value={o.id}
            checked={o.id === value}
            onChange={() => onChange(o.id)}
            onClick={again && o.id === value ? () => onChange(o.id) : undefined}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** a switch that is on or off */
export function Chip({
  pressed,
  onClick,
  children,
  ...rest
}: Omit<ButtonHTMLAttributes, 'class'> & { pressed?: boolean; children: ComponentChildren }) {
  return (
    <button type="button" {...rest} class="chip" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

export function Stepper({
  value,
  min = 0,
  max = 99,
  onChange,
  label,
}: {
  value: number;
  min?: number;
  max?: number;
  onChange(n: number): void;
  label: string;
}) {
  return (
    <div class="ui-stepper" role="group" aria-label={label}>
      <IconButton
        icon="minus"
        label={`${t('ui.less')}: ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      />
      <output class="num" aria-live="polite">
        {formatNumber(value)}
      </output>
      <IconButton
        icon="plus"
        label={`${t('ui.more')}: ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      />
    </div>
  );
}

/** a labelled text input; all input attributes pass through */
export function Field({
  label,
  hint,
  error,
  class: cls,
  ...input
}: Omit<InputHTMLAttributes, 'class' | 'label' | 'type'> & { type?: 'text' | 'search' | 'url' | 'email' | 'number' } & {
  label: string;
  hint?: string;
  error?: string;
  class?: string;
  inputRef?: { current: HTMLInputElement | null };
}) {
  const id = useId(),
    { inputRef, ...rest } = input;
  return (
    <div class={'field' + (cls ? ' ' + cls : '')}>
      <label for={id}>{label}</label>
      <input
        {...(rest as InputHTMLAttributes)}
        ref={inputRef}
        id={id}
        class="input"
        aria-invalid={error ? true : undefined}
        aria-describedby={[error && id + '-e', hint && id + '-h'].filter(Boolean).join(' ') || undefined}
      />
      {error && (
        <p class="field-error" id={id + '-e'}>
          {error}
        </p>
      )}
      {hint && (
        <p class="ui-hint" id={id + '-h'}>
          {hint}
        </p>
      )}
    </div>
  );
}

export function Spinner({ label = t('common.loading') }: { label?: string }) {
  return (
    <span class="ui-spinner" role="status">
      <span class="visually-hidden">{label}</span>
    </span>
  );
}

/** an inline message with at most one action */
export function Notice({
  children,
  action,
  tone,
}: {
  children: ComponentChildren;
  action?: { label: string; run(): void };
  tone?: 'error';
}) {
  return (
    <div class={tone ? 'ui-notice ui-notice-error' : 'ui-notice'} role={tone ? 'alert' : 'status'}>
      <p>{children}</p>
      {action && (
        <button type="button" class="btn" onClick={action.run}>
          {action.label}
        </button>
      )}
    </div>
  );
}
