import type { Role } from '@yawar/shared';
import {
  Bell,
  Boxes,
  Building2,
  CalendarCheck,
  ChartLine,
  ClipboardCheck,
  ClipboardList,
  Download,
  History,
  MapPin,
  Network,
  Megaphone,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Trash2,
  Truck,
  UserRound,
  UserSearch,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';

/** One task of a role's dashboard. */
export interface DashboardCard {
  /** Stable key, unique within a role. */
  id: string;
  title: string;
  /** One line, in Spanish. */
  description: string;
  icon: LucideIcon;
  /**
   * The route that opens the task. Only routes registered in App.tsx are allowed (a test renders each one). A card
   * without `to` is shown as "Próximamente": its screen is not built yet, so it is not a link or a button.
   */
  to?: string;
}

/** The h1 of each role's dashboard. The donor keeps "Portal del donante": the tests of every client rely on it. */
export const DASHBOARD_TITLES: Readonly<Record<Role, string>> = {
  donor: 'Portal del donante',
  recruitment: 'Panel de reclutamiento',
  logistics: 'Panel de logística',
  hospital: 'Panel del hospital',
  administrator: 'Panel de administración',
  auditor: 'Panel de auditoría',
};

/**
 * Role -> tasks, taken from the user stories (HU-xx in the comments). A task becomes a link when its screen exists;
 * until then it stays a "Próximamente" card. Nothing here is data: no counts, no statistics.
 */
export const DASHBOARD_CARDS: Readonly<Record<Role, readonly DashboardCard[]>> = {
  donor: [
    // HU-03, HU-04
    {
      id: 'profile',
      title: 'Mi perfil',
      description: 'Revisa y completa tus datos cuando quieras.',
      icon: UserRound,
      to: '/donor/profile',
    },
    // HU-05
    {
      id: 'consents',
      title: 'Mis consentimientos',
      description: 'Consulta qué aceptaste y decide si quieres recibir campañas.',
      icon: ShieldCheck,
      to: '/donor/consents',
    },
    // HU-05
    {
      id: 'export',
      title: 'Descargar mis datos',
      description: 'Obtén una copia de tus datos en un archivo.',
      icon: Download,
      to: '/donor/export',
    },
    // HU-05
    {
      id: 'delete-account',
      title: 'Eliminar mi cuenta',
      description: 'Borra tu cuenta y tus datos personales de forma definitiva.',
      icon: Trash2,
      to: '/donor/delete-account',
    },
    // HU-06
    {
      id: 'points',
      title: 'Puntos de donación',
      description: 'Mira los puntos fijos y temporales con sus horarios y cupos.',
      icon: MapPin,
      to: '/donor/points',
    },
    // HU-07, HU-08
    {
      id: 'appointments',
      title: 'Mis citas',
      description: 'Consulta, reprograma o cancela tus citas.',
      icon: CalendarCheck,
      to: '/donor/appointments',
    },
  ],
  recruitment: [
    // HU-10
    {
      id: 'points',
      title: 'Puntos de donación',
      description: 'Crea y gestiona puntos fijos y jornadas temporales.',
      icon: MapPin,
      to: '/staff/points',
    },
    // HU-11
    {
      id: 'record-donation',
      title: 'Registrar donación',
      description: 'Confirma la donación real de quien acudió a su cita.',
      icon: ClipboardCheck,
      to: '/staff/intake',
    },
    // YAW-431: a donor cannot change a confirmed blood type; recruitment reviews the requests to correct it.
    {
      id: 'blood-type-corrections',
      title: 'Correcciones de tipo de sangre',
      description: 'Revisa las solicitudes de quienes piden corregir su tipo de sangre confirmado.',
      icon: UserSearch,
      to: '/staff/blood-type-corrections',
    },
    // HU-23, ms-campaigns: a draft is born from an actual or forecast shortage, or by hand; a person always launches it.
    {
      id: 'campaigns',
      title: 'Campañas',
      description: 'Crea campañas y sigue las que nacen de una escasez real o prevista.',
      icon: Megaphone,
      to: '/staff/campaigns',
    },
    // ms-analytics: the indicators of a period, read by four roles.
    {
      id: 'analytics',
      title: 'Indicadores',
      description: 'Consulta las donaciones, la demanda, la caducidad y las alertas de un período.',
      icon: ChartLine,
      to: '/staff/analytics',
    },
  ],
  logistics: [
    // HU-13, HU-14, HU-15
    {
      id: 'cold-chain',
      title: 'Cadena de frío',
      description: 'Vigila la temperatura de cada refrigerador y sus excursiones.',
      icon: Snowflake,
      to: '/staff/cold-chain',
    },
    // HU-18
    {
      id: 'record-units',
      title: 'Registrar unidades',
      description: 'Registra las unidades obtenidas de una donación.',
      icon: ClipboardList,
    },
    // HU-19, HU-20
    {
      id: 'inventory',
      title: 'Inventario',
      description: 'Consulta las existencias y cambia el estado de una unidad.',
      icon: Boxes,
      to: '/staff/inventory',
    },
    // HU-38 (a logistics story: "As logistics staff, I want to see the complete history of a unit")
    {
      id: 'unit-history',
      title: 'Historial de una unidad',
      description: 'Sigue una unidad de sangre desde la donación hasta su destino.',
      icon: History,
      to: '/staff/traceability',
    },
    // HU-21
    {
      id: 'dispatch',
      title: 'Despacho de solicitudes',
      description: 'Atiende las solicitudes de los hospitales y despacha primero las unidades que vencen antes.',
      icon: Truck,
      to: '/staff/requests',
    },
    // ms-analytics: the indicators of a period, read by four roles.
    {
      id: 'analytics',
      title: 'Indicadores',
      description: 'Consulta las donaciones, la demanda, la caducidad y las alertas de un período.',
      icon: ChartLine,
      to: '/staff/analytics',
    },
  ],
  hospital: [
    // ms-inventory lets a hospital read the aggregated stock (never a unit); no user story covers it yet.
    {
      id: 'stock',
      title: 'Disponibilidad de sangre',
      description: 'Consulta las unidades disponibles por tipo de sangre y componente.',
      icon: Boxes,
      to: '/staff/stock',
    },
    // HU-40
    {
      id: 'requests',
      title: 'Solicitudes de sangre',
      description: 'Pide unidades y sigue el estado de cada despacho.',
      icon: ClipboardList,
      to: '/staff/requests',
    },
  ],
  administrator: [
    // HU-32
    {
      id: 'staff-accounts',
      title: 'Cuentas del personal',
      description: 'Crea y desactiva cuentas con su rol y su sede.',
      icon: UsersRound,
    },
    // HU-33
    {
      id: 'sites',
      title: 'Bancos de sangre y sedes',
      description: 'Mantén al día la red de bancos de sangre y sedes.',
      icon: Building2,
    },
    // HU-22
    {
      id: 'thresholds',
      title: 'Umbrales de existencias',
      description: 'Define el mínimo de unidades por tipo de sangre y sede.',
      icon: SlidersHorizontal,
      to: '/staff/inventory/thresholds',
    },
    // ms-inventory: the administrator reads the summary and the units; only logistics changes a unit.
    {
      id: 'inventory',
      title: 'Inventario',
      description: 'Consulta las existencias y las unidades de cada banco.',
      icon: Boxes,
      to: '/staff/inventory',
    },
    // HU-38, ms-traceability: the administrator and the auditor follow a unit as logistics does.
    {
      id: 'traceability',
      title: 'Trazabilidad',
      description: 'Sigue una unidad de sangre desde la donación hasta su destino.',
      icon: History,
      to: '/staff/traceability',
    },
    // ms-traceability: the ledger of events, its check and its export.
    {
      id: 'ledger',
      title: 'Registro de eventos',
      description: 'Revisa cada evento de la red, verifica su integridad y expórtalo.',
      icon: Network,
      to: '/staff/traceability/events',
    },
    // ms-distribution: the administrator reads every request and changes nothing.
    {
      id: 'requests',
      title: 'Solicitudes de sangre',
      description: 'Consulta las solicitudes de los hospitales y su estado.',
      icon: ClipboardList,
      to: '/staff/requests',
    },
    // HU-10: the API lets the administrator create, edit and close the donation points too.
    {
      id: 'points',
      title: 'Puntos de donación',
      description: 'Crea y gestiona puntos fijos y jornadas temporales.',
      icon: MapPin,
      to: '/staff/points',
    },
    // ms-notifications: the log of what was sent, never an address.
    {
      id: 'deliveries',
      title: 'Envíos de mensajes',
      description: 'Revisa qué mensajes salieron, por qué canal y cuáles fallaron.',
      icon: Bell,
      to: '/staff/notifications/deliveries',
    },
    // ms-campaigns: the administrator manages the campaigns as recruitment does.
    {
      id: 'campaigns',
      title: 'Campañas',
      description: 'Crea campañas y sigue las que nacen de una escasez real o prevista.',
      icon: Megaphone,
      to: '/staff/campaigns',
    },
    // ms-analytics: the indicators of a period, read by four roles.
    {
      id: 'analytics',
      title: 'Indicadores',
      description: 'Consulta las donaciones, la demanda, la caducidad y las alertas de un período.',
      icon: ChartLine,
      to: '/staff/analytics',
    },
  ],
  auditor: [
    // HU-34
    {
      id: 'audit-log',
      title: 'Registro de auditoría',
      description: 'Revisa las acciones del personal y del asistente de IA.',
      icon: ScrollText,
    },
    // HU-39
    {
      id: 'data-access',
      title: 'Accesos a datos personales',
      description: 'Consulta quién vio los datos de un donante y cuándo.',
      icon: UserSearch,
    },
    // ms-inventory: the auditor reads everything of the inventory and changes nothing.
    {
      id: 'inventory',
      title: 'Inventario',
      description: 'Consulta las existencias, las unidades y los umbrales.',
      icon: Boxes,
      to: '/staff/inventory',
    },
    // HU-38, ms-traceability: the administrator and the auditor follow a unit as logistics does.
    {
      id: 'traceability',
      title: 'Trazabilidad',
      description: 'Sigue una unidad de sangre desde la donación hasta su destino.',
      icon: History,
      to: '/staff/traceability',
    },
    // ms-traceability: the ledger of events, its check and its export.
    {
      id: 'ledger',
      title: 'Registro de eventos',
      description: 'Revisa cada evento de la red, verifica su integridad y expórtalo.',
      icon: Network,
      to: '/staff/traceability/events',
    },
    // ms-distribution: the auditor reads every request and changes nothing.
    {
      id: 'requests',
      title: 'Solicitudes de sangre',
      description: 'Consulta las solicitudes de los hospitales y su estado.',
      icon: ClipboardList,
      to: '/staff/requests',
    },
    // ms-notifications: the log of what was sent, never an address.
    {
      id: 'deliveries',
      title: 'Envíos de mensajes',
      description: 'Revisa qué mensajes salieron, por qué canal y cuáles fallaron.',
      icon: Bell,
      to: '/staff/notifications/deliveries',
    },
    // ms-campaigns: the auditor reads the campaigns and their totals, never who was invited.
    {
      id: 'campaigns',
      title: 'Campañas',
      description: 'Consulta las campañas de donación y sus resultados.',
      icon: Megaphone,
      to: '/staff/campaigns',
    },
    // ms-analytics: the indicators of a period, read by four roles.
    {
      id: 'analytics',
      title: 'Indicadores',
      description: 'Consulta las donaciones, la demanda, la caducidad y las alertas de un período.',
      icon: ChartLine,
      to: '/staff/analytics',
    },
  ],
};
