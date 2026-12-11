import type { LucideIcon } from 'lucide-react';

/** The only sizes in px. 16 inline with small text, 20 next to body text and in buttons, 24 as a standalone glyph. */
export type IconSize = 16 | 20 | 24;

export interface IconProps {
  /**
   * A Lucide icon, imported one by one so the bundler keeps only what is used:
   * `import { CalendarDays } from 'lucide-react'`. Never import the whole library or load icons from a CDN.
   */
  icon: LucideIcon;
  /** Defaults to 20. */
  size?: IconSize;
  /** Accessible name. Without it (or when empty) the icon is decorative and hidden from assistive technology. */
  label?: string;
  className?: string;
}

/** Same stroke on every icon so the set looks like one family; it follows the CSS `color` of its parent. */
const STROKE_WIDTH = 2;

/** Thin wrapper over a Lucide icon that fixes size, stroke and the accessibility contract. */
export function Icon({ icon: Glyph, size = 20, label, className }: IconProps) {
  const classes = ['ui-icon', className].filter(Boolean).join(' ');

  if (label) {
    return <Glyph className={classes} size={size} strokeWidth={STROKE_WIDTH} role="img" aria-label={label} />;
  }
  return <Glyph className={classes} size={size} strokeWidth={STROKE_WIDTH} aria-hidden="true" />;
}
