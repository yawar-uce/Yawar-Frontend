import type { ComponentType } from 'react';

/** Not built yet. */
export function quietLazy<Props extends object>(load: () => Promise<{ default: ComponentType<Props> }>): ComponentType<Props> {
  void load;
  return () => 'not built';
}
