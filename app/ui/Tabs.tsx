import './ui.css';
import { Icon, type IconName } from './Icon.tsx';

export interface Tab<T extends string> {
  id: T;
  label: string;
  icon?: IconName;
}

/** A tab list with one tab stop: arrows, Home and End move and choose. The panel gets id `panel` and aria-labelledby `${panel}-${tab}`. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  panel,
  class: cls,
}: {
  tabs: readonly Tab<T>[];
  value: T;
  onChange(id: T): void;
  label: string;
  panel?: string;
  class?: string;
}) {
  const key = (e: KeyboardEvent & { currentTarget: HTMLElement }) => {
    const at = tabs.findIndex(x => x.id === value),
      n = tabs.length;
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: n - 1 }[
      e.key
    ];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + n) % n;
    onChange(tabs[next].id);
    (e.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    <div class={'ui-tabs' + (cls ? ' ' + cls : '')} role="tablist" aria-label={label} onKeyDown={key}>
      {tabs.map(x => (
        <button
          type="button"
          role="tab"
          key={x.id}
          id={panel && `${panel}-${x.id}`}
          aria-controls={panel}
          aria-selected={x.id === value}
          tabIndex={x.id === value ? 0 : -1}
          class="ui-tab"
          onClick={() => onChange(x.id)}
        >
          {x.icon && <Icon name={x.icon} />}
          <span>{x.label}</span>
        </button>
      ))}
    </div>
  );
}
