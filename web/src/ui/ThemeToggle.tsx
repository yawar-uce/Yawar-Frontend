import { useEffect, useId, useState } from 'react';
import { getThemePreference, setThemePreference } from '../theme';

type Mode = 'light' | 'dark';

const DARK_QUERY = '(prefers-color-scheme: dark)';

const systemMode = (): Mode =>
  typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';

/** The theme on screen: the stored choice, or the one of the operating system while nothing is stored. */
const currentMode = (): Mode => {
  const preference = getThemePreference();
  return preference === 'system' ? systemMode() : preference;
};

export interface ThemeToggleProps {
  className?: string;
}

/**
 * Icon button that switches between the light and the dark theme: a sun that turns into a moon. It is a toggle named
 * "Tema oscuro" (aria-pressed says whether it is on); the choice is applied and persisted by ../theme. Until the first
 * click nothing is stored and the theme, and this icon, follow the operating system.
 */
export function ThemeToggle({ className }: ThemeToggleProps) {
  // useId() may contain characters that are not safe inside url(#...).
  const maskId = `theme-toggle-moon-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [mode, setMode] = useState<Mode>(currentMode);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia(DARK_QUERY);
    const onChange = () => setMode(currentMode());
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const onClick = () => {
    const next: Mode = mode === 'dark' ? 'light' : 'dark';
    setThemePreference(next);
    setMode(next);
  };

  return (
    <button
      type="button"
      className={['ui-theme-toggle', className].filter(Boolean).join(' ')}
      data-mode={mode}
      aria-label="Tema oscuro"
      aria-pressed={mode === 'dark'}
      title={mode === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
      onClick={onClick}
    >
      <svg className="ui-theme-toggle__icon" aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
        <mask id={maskId} className="ui-theme-toggle__moon">
          <rect x="0" y="0" width="100%" height="100%" fill="white" />
          <circle cx="24" cy="10" r="6" fill="black" />
        </mask>
        <circle className="ui-theme-toggle__sun" cx="12" cy="12" r="6" mask={`url(#${maskId})`} fill="currentColor" />
        <g className="ui-theme-toggle__beams" stroke="currentColor">
          <line x1="12" y1="1" x2="12" y2="3" />
          <line x1="12" y1="21" x2="12" y2="23" />
          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
          <line x1="1" y1="12" x2="3" y2="12" />
          <line x1="21" y1="12" x2="23" y2="12" />
          <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
        </g>
      </svg>
    </button>
  );
}
