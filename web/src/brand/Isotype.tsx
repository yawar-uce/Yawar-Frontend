import { useId } from 'react';

export interface IsotypeProps {
  /** Rendered width and height in px. The mark is legible from 16 to 512. Defaults to 24. */
  size?: number;
  /** Accessible name. Without it the mark is decorative and hidden from assistive technology. */
  title?: string;
  className?: string;
}

/**
 * Yawar isotype: a blood drop with a pulse line cut out of its body ("yawar" is blood in Kichwa; the pulse is the
 * living network that carries it). The pulse is negative space, so the mark is a single shape in a single colour: it
 * takes the CSS `color` of its parent (currentColor) and works on light and dark backgrounds.
 *
 * Keep the geometry in sync with public/favicon.svg and public/icon-maskable.svg (32 x 32 grid).
 */
export function Isotype({ size = 24, title, className }: IsotypeProps) {
  // useId returns ":r1:" (or "«r1»" in React 19.1+); keep only characters that are safe inside url(#...) and in an id.
  const maskId = `yawar-pulse-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const labelled = title !== undefined && title !== '';

  return (
    <svg
      className={className}
      viewBox="0 0 32 32"
      width={size}
      height={size}
      focusable="false"
      {...(labelled ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
    >
      <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
        {/* Mask luminance, not a colour: white keeps the drop, black cuts the pulse out of it. */}
        <path fill="white" d="M16 2.5C16 2.5 5.5 13.6 5.5 20a10.5 10.5 0 0 0 21 0C26.5 13.6 16 2.5 16 2.5Z" />
        <polyline
          points="9.5,20.5 13,20.5 15,15.5 18,25 20,20.5 22.5,20.5"
          fill="none"
          stroke="black"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </mask>
      <path
        fill="currentColor"
        mask={`url(#${maskId})`}
        d="M16 2.5C16 2.5 5.5 13.6 5.5 20a10.5 10.5 0 0 0 21 0C26.5 13.6 16 2.5 16 2.5Z"
      />
    </svg>
  );
}
