import { useId } from 'react';

export interface HeroArtProps {
  className?: string;
}

/** Terraces of the stepped silhouette, from the base up: [x, y, width]. Every terrace is 48 high and 44 narrower per side. */
const TERRACES: ReadonlyArray<readonly [number, number, number]> = [
  [20, 312, 440],
  [64, 264, 352],
  [108, 216, 264],
  [152, 168, 176],
];

/** Network nodes on the outer corner of each terrace (left side, right side mirrored): a donation point each. */
const NODES: ReadonlyArray<readonly [number, number]> = [
  [20, 312],
  [64, 264],
  [108, 216],
  [152, 168],
];

const DROP = 'M16 2.5C16 2.5 5.5 13.6 5.5 20a10.5 10.5 0 0 0 21 0C26.5 13.6 16 2.5 16 2.5Z';

/**
 * Illustration of the home page: the Yawar drop crowning an Andean stepped silhouette (terraces, as in the chakana and
 * the stepped pyramids), with the pulse running along its base and a node on every step: the network that carries blood
 * from the donor to whoever needs it. Original work for Yawar; decorative, so hidden from assistive technology.
 *
 * Colours come from tokens (see home.css), so it follows the light and dark themes. It has explicit dimensions to avoid
 * layout shift; CSS scales it down.
 */
export function HeroArt({ className }: HeroArtProps) {
  const maskId = `yawar-art-pulse-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;

  return (
    <svg
      className={['home-art', className].filter(Boolean).join(' ')}
      viewBox="0 0 480 400"
      width="480"
      height="400"
      focusable="false"
      aria-hidden="true"
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
          <path fill="white" d={DROP} />
          <polyline
            points="9.5,20.5 13,20.5 15,15.5 18,25 20,20.5 22.5,20.5"
            fill="none"
            stroke="black"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </mask>
      </defs>

      {TERRACES.map(([x, y, width], index) => (
        <rect
          key={y}
          className={index % 2 === 0 ? 'home-art__terrace' : 'home-art__terrace home-art__terrace--alt'}
          x={x}
          y={y}
          width={width}
          height="48"
        />
      ))}

      {/* The pulse: it crosses the base terrace and runs off both edges. */}
      <polyline
        className="home-art__pulse"
        pathLength="1"
        points="0,336 150,336 176,336 196,298 222,372 246,320 262,336 480,336"
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {NODES.map(([x, y]) => (
        <g key={y}>
          <circle className="home-art__node" cx={x} cy={y} r="7" />
          <circle className="home-art__node" cx={480 - x} cy={y} r="7" />
        </g>
      ))}

      <g transform="translate(160 6) scale(5)">
        <path className="home-art__drop" mask={`url(#${maskId})`} d={DROP} />
      </g>
    </svg>
  );
}
