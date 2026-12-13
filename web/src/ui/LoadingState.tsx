import type { CSSProperties, ReactNode } from 'react';

export interface LoadingStateProps {
  /** Visible label, announced politely. Defaults to "Cargando…". */
  label?: ReactNode;
  className?: string;
}

export function LoadingState({ label = 'Cargando…', className }: LoadingStateProps) {
  return (
    <div className={['ui-state', 'ui-loading', className].filter(Boolean).join(' ')} role="status">
      <span className="ui-loading__spinner" aria-hidden="true" />
      <span className="ui-loading__label">{label}</span>
    </div>
  );
}

export interface SkeletonProps {
  /** CSS width, e.g. "60%" or "8rem". Defaults to full width. */
  width?: string;
  /** CSS height. Defaults to one line of text. */
  height?: string;
  className?: string;
}

/** Placeholder block for content that is loading. Hidden from assistive technology. */
export function Skeleton({ width, height, className }: SkeletonProps) {
  const style: CSSProperties = { width, height };
  return <span className={['ui-skeleton', className].filter(Boolean).join(' ')} style={style} aria-hidden="true" />;
}
