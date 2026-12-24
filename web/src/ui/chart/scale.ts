/**
 * The linear scale the charts share. It lives apart from chartMath.ts so the week chart does not download the geometry of the
 * temperature chart with it.
 */
export interface LinearScale {
  (value: number): number;
  invert(position: number): number;
}

/** A linear scale from `domain` to `range`; a flat domain maps everything to the middle of the range. */
export function linearScale(domain: readonly [number, number], range: readonly [number, number]): LinearScale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  const scale = ((value: number) => (span === 0 ? (r0 + r1) / 2 : r0 + ((value - d0) / span) * (r1 - r0))) as LinearScale;
  scale.invert = (position: number) => (r1 === r0 ? d0 : d0 + ((position - r0) / (r1 - r0)) * span);
  return scale;
}
