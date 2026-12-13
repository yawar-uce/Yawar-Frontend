import { Component, type ReactNode } from 'react';
import { ErrorState } from './ErrorState';

export interface RouteErrorBoundaryProps {
  children: ReactNode;
  /** Defaults to reloading the page: React.lazy caches a rejected import, so only a reload can retry it. */
  onRetry?: () => void;
}

interface State {
  failed: boolean;
}

/**
 * Catches render and lazy-chunk errors of a route so a failed download does not blank the whole app. Nothing about the
 * error is logged or shown: it could carry personal data.
 */
export class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <ErrorState
        headingLevel={2}
        title="No pudimos cargar esta página"
        detail="Revisa tu conexión e inténtalo de nuevo."
        onRetry={this.props.onRetry ?? (() => window.location.reload())}
      />
    );
  }
}
