import { useId, useState, type ChangeEvent } from 'react';
import { getThemePreference, setThemePreference, type ThemePreference } from '../theme';

const OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
  { value: 'system', label: 'Sistema' },
];

export interface ThemeToggleProps {
  className?: string;
}

/** Native select labelled "Tema"; the choice is applied and persisted by ../theme. */
export function ThemeToggle({ className }: ThemeToggleProps) {
  const id = useId();
  const [preference, setPreference] = useState<ThemePreference>(getThemePreference);

  const onChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value as ThemePreference;
    setThemePreference(next);
    setPreference(next);
  };

  return (
    <span className={['ui-theme-toggle', className].filter(Boolean).join(' ')}>
      <label htmlFor={id}>Tema</label>
      <select id={id} value={preference} onChange={onChange}>
        {OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  );
}
