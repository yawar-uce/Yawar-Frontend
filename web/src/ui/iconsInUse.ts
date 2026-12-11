import { CircleAlert, CircleCheck, CircleX, Inbox, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';

export interface IconInUse {
  /** Lucide export name, as imported. */
  name: string;
  icon: LucideIcon;
  /** Where it appears, in Spanish: it is shown on the design system page. */
  usage: string;
}

/**
 * The single list of the Lucide icons the app uses. Add a row here and in ASSETS.md when a component starts using a new
 * one; iconsInUse.test.ts fails when this list and the `lucide-react` imports of the source differ.
 */
export const ICONS_IN_USE: ReadonlyArray<IconInUse> = [
  { name: 'Info', icon: Info, usage: 'Aviso informativo' },
  { name: 'CircleCheck', icon: CircleCheck, usage: 'Aviso de éxito' },
  { name: 'TriangleAlert', icon: TriangleAlert, usage: 'Aviso de advertencia' },
  { name: 'CircleX', icon: CircleX, usage: 'Aviso de peligro' },
  { name: 'X', icon: X, usage: 'Cerrar aviso y diálogo' },
  { name: 'CircleAlert', icon: CircleAlert, usage: 'Estado de error' },
  { name: 'Inbox', icon: Inbox, usage: 'Estado vacío' },
];
