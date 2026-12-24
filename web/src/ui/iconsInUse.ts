import {
  Bell,
  Boxes,
  Building2,
  CalendarCheck,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleX,
  ClipboardCheck,
  ClipboardList,
  Download,
  History,
  Inbox,
  Info,
  MapPin,
  Megaphone,
  ChartLine,
  Network,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Star,
  Tent,
  Trash2,
  TriangleAlert,
  Truck,
  UserPlus,
  UserRound,
  UserSearch,
  UsersRound,
  X,
  type LucideIcon,
} from 'lucide-react';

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
  { name: 'Network', icon: Network, usage: 'Inicio: una red de donación; paneles de administración y auditoría: registro de eventos' },
  { name: 'CalendarCheck', icon: CalendarCheck, usage: 'Inicio y panel del donante: citas' },
  { name: 'Snowflake', icon: Snowflake, usage: 'Inicio y panel de logística: cadena de frío' },
  { name: 'UserPlus', icon: UserPlus, usage: 'Inicio: crear cuenta' },
  { name: 'MapPin', icon: MapPin, usage: 'Inicio y paneles: puntos de donación' },
  { name: 'Tent', icon: Tent, usage: 'Inicio: puntos temporales' },
  { name: 'UserRound', icon: UserRound, usage: 'Panel del donante: mi perfil' },
  { name: 'ShieldCheck', icon: ShieldCheck, usage: 'Panel del donante: mis consentimientos' },
  { name: 'Download', icon: Download, usage: 'Panel del donante: descargar mis datos' },
  { name: 'Trash2', icon: Trash2, usage: 'Panel del donante: eliminar mi cuenta' },
  { name: 'ClipboardCheck', icon: ClipboardCheck, usage: 'Panel de reclutamiento: registrar donación' },
  { name: 'Megaphone', icon: Megaphone, usage: 'Panel de reclutamiento: campañas' },
  { name: 'ChartLine', icon: ChartLine, usage: 'Paneles del personal: indicadores' },
  { name: 'Boxes', icon: Boxes, usage: 'Panel de logística: inventario' },
  { name: 'Truck', icon: Truck, usage: 'Panel de logística: despacho' },
  { name: 'ClipboardList', icon: ClipboardList, usage: 'Paneles del hospital y de logística: solicitudes de sangre y registrar unidades' },
  { name: 'UsersRound', icon: UsersRound, usage: 'Panel de administración: cuentas del personal' },
  { name: 'Building2', icon: Building2, usage: 'Panel de administración: bancos de sangre y sedes' },
  { name: 'SlidersHorizontal', icon: SlidersHorizontal, usage: 'Panel de administración: umbrales de existencias' },
  { name: 'ScrollText', icon: ScrollText, usage: 'Panel de auditoría: registro de auditoría' },
  { name: 'UserSearch', icon: UserSearch, usage: 'Panel de auditoría: accesos a datos personales' },
  { name: 'History', icon: History, usage: 'Paneles de logística, administración y auditoría: trazabilidad de una unidad' },
  { name: 'Bell', icon: Bell, usage: 'Cabecera: notificaciones' },
  { name: 'Star', icon: Star, usage: 'Puntos de donación: «Tu punto preferido»' },
  { name: 'CircleHelp', icon: CircleHelp, usage: 'Cadena de frío: unidad sin datos' },
];
