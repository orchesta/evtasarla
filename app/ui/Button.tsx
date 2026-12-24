import './ui.css';
import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';
import { Icon, type IconName } from './Icon.tsx';

type Native = Omit<ButtonHTMLAttributes, 'icon' | 'disabled' | 'class'>;
export interface ButtonProps extends Native {
  /** primary = the one main action of a view */
  variant?: 'primary' | 'quiet' | 'danger';
  big?: boolean;
  icon?: IconName;
  /** keeps focus, ignores clicks */
  disabled?: boolean;
  class?: string;
  children?: ComponentChildren;
}
/** for links that look like buttons: <Link class={btn('primary', true)}> */
export const btn = (variant?: ButtonProps['variant'], big?: boolean, extra?: string) =>
  ['btn', variant && 'btn-' + variant, big && 'btn-big', extra].filter(Boolean).join(' ');

export function Button({ variant, big, icon, disabled, class: cls, onClick, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      class={btn(variant, big, cls)}
      aria-disabled={disabled || undefined}
      onClick={e => {
        if (disabled) e.preventDefault();
        else onClick?.(e);
      }}
    >
      {icon && <Icon name={icon} size={20} />}
      {children}
    </button>
  );
}

/** a square button with only an icon; label is its name for screen readers and the tooltip */
export function IconButton({
  icon,
  label,
  class: cls,
  ...rest
}: Omit<ButtonProps, 'icon' | 'big' | 'children'> & { icon: IconName; label: string }) {
  return (
    <Button {...rest} class={'btn-icon' + (cls ? ' ' + cls : '')} aria-label={label} title={label}>
      <Icon name={icon} />
    </Button>
  );
}
