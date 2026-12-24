import { lazy, type ComponentType } from 'react';

/** A part of the page loaded on demand that the person did not ask for: when its chunk cannot be downloaded there is nothing in its place. */
export const quietLazy = <Props extends object>(load: () => Promise<{ default: ComponentType<Props> }>): ComponentType<Props> =>
  lazy<ComponentType<Props>>(() => load().catch(() => ({ default: () => null })));
