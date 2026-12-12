import { Isotype } from './Isotype';
import './brand.css';

export type LogoSize = 'sm' | 'md' | 'lg';

export interface LogoProps {
  /** sm for dense bars, md for the header, lg for landing and sign-in. Defaults to md. */
  size?: LogoSize;
  className?: string;
}

/** Isotype size in px per logo size; the wordmark scales with CSS (brand.css). */
const MARK_SIZE: Record<LogoSize, number> = { sm: 20, md: 28, lg: 48 };

/**
 * Isotype plus the "Yawar" wordmark in the display font. Both are drawn with currentColor-based tokens, so the logo
 * follows the theme. The wordmark is real text; put the accessible name on the surrounding link if it needs one.
 */
export function Logo({ size = 'md', className }: LogoProps) {
  return (
    <span className={['ui-logo', `ui-logo--${size}`, className].filter(Boolean).join(' ')}>
      <Isotype className="ui-logo__mark" size={MARK_SIZE[size]} />
      <span className="ui-logo__word">Yawar</span>
    </span>
  );
}
