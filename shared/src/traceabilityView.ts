import type { MissingLink, UnitChain } from './traceability';

/**
 * How the screens WRITE the traceability: the events and the missing links in Spanish, and the chain of a unit as a timeline.
 * What the chain is, and what is missing, the service says. Staff code: import it from `@yawar/shared/traceabilityView`.
 */
const EVENT_TEXT: Readonly<Record<string, string>> = {
  'donors.donor.registered': 'Donante registrado',
  'donors.profile.completed': 'Perfil completado',
  'donors.consent.granted': 'Consentimiento otorgado',
  'donors.consent.revoked': 'Consentimiento retirado',
  'donors.eligibility.changed': 'Elegibilidad actualizada',
  'appointments.appointment.booked': 'Cita reservada',
  'appointments.appointment.cancelled': 'Cita cancelada',
  'appointments.donation.recorded': 'Donación registrada',
  'inventory.unit.registered': 'Unidad ingresada al inventario',
  'inventory.unit.available': 'Unidad liberada y disponible',
  'inventory.unit.blocked': 'Unidad puesta en cuarentena',
  'inventory.unit.discarded': 'Unidad descartada',
  'inventory.unit.expired': 'Unidad caducada',
  'inventory.units.reserved': 'Unidad reservada para una solicitud',
  'inventory.reservation.released': 'Reserva liberada',
  'inventory.dispatch.confirmed': 'Unidad despachada',
  'inventory.units.delivered': 'Unidad entregada al hospital',
  'inventory.reservation.rejected': 'Reserva rechazada',
  'inventory.command.rejected': 'Orden de inventario rechazada',
  'inventory.stock.critical': 'Existencias bajo el mínimo',
  'coldchain.excursion.started': 'Empezó una excursión de temperatura',
  'coldchain.excursion.detected': 'Excursión de temperatura detectada',
  'coldchain.excursion.closed': 'Terminó la excursión de temperatura',
  'distribution.request.created': 'Solicitud del hospital registrada',
  'distribution.request.reserved': 'Solicitud con unidades reservadas',
  'distribution.request.dispatched': 'Solicitud despachada',
  'distribution.request.delivered': 'Solicitud entregada',
  'distribution.request.rejected': 'Solicitud rechazada',
  'distribution.request.cancelled': 'Solicitud cancelada',
  'distribution.request.failed': 'Solicitud fallida',
  'notifications.notification.sent': 'Notificación enviada',
  'notifications.notification.failed': 'Notificación fallida',
};

const LINK_TEXT: Readonly<Record<MissingLink, string>> = {
  DONATION: 'Falta el registro de la donación',
  REGISTRATION: 'Falta el ingreso de la unidad al inventario',
  RESERVATION: 'Falta el momento de la reserva',
  REQUEST: 'Falta la solicitud del hospital',
  DISPATCH: 'Falta el despacho',
  EXCURSION: 'Falta la excursión de temperatura',
};

const RESERVATION_TEXT: Readonly<Record<string, string>> = {
  RESERVED: 'Reservada',
  DISPATCHED: 'Despachada',
  DELIVERED: 'Entregada',
  RELEASED: 'Liberada',
  UNKNOWN: 'Sin datos',
};

/** The types of event the services publish today, by service: the options of the filter of the ledger. */
export const EVENT_TYPES: readonly string[] = Object.keys(EVENT_TEXT);

const lookup = (table: Readonly<Record<string, string>>, key: string): string | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/** What happened, in words; a type this client does not know (a newer service) is shown as it came. */
export const eventTypeText = (type: string): string => lookup(EVENT_TEXT, type) ?? type;

export const missingLinkText = (link: MissingLink): string => lookup(LINK_TEXT, link) ?? `Falta un dato (${link})`;

export const reservationStatusText = (status: string): string => lookup(RESERVATION_TEXT, status) ?? status;

export interface TimelineEntry {
  key: string;
  /** `missing`: a link of the chain nobody recorded, in the place where it belongs. */
  kind: 'event' | 'missing';
  title: string;
  /** UTC instant; a missing link has none. */
  at?: string;
  producer?: string;
}

/** The events that can only come after each link: the link goes before the first of them, or at the end when there is none. */
const FOLLOWS: Readonly<Record<MissingLink, RegExp>> = {
  DONATION: /./,
  REGISTRATION: /^(?!appointments\.)/,
  EXCURSION: /unit\.(blocked|discarded)$/,
  RESERVATION: /(dispatch\.confirmed|released|dispatched|delivered)$/,
  REQUEST: /(dispatch\.confirmed|released|dispatched|delivered)$/,
  DISPATCH: /delivered$/,
};

/** The chain of a unit as a timeline: its events in the order of the service, and what is missing where it belongs. */
export function timelineOf({ timeline, missingLinks }: Pick<UnitChain, 'timeline' | 'missingLinks'>): TimelineEntry[] {
  const missingBefore = (index: number) =>
    missingLinks
      .filter((link) => {
        const next = timeline.findIndex(({ eventType }) => FOLLOWS[link]?.test(eventType));
        return (next < 0 ? timeline.length : next) === index;
      })
      .map((link): TimelineEntry => ({ key: link, kind: 'missing', title: missingLinkText(link) }));
  return [
    ...timeline.flatMap(({ eventId, eventType, occurredAt, producer }, index): TimelineEntry[] => [
      ...missingBefore(index),
      { key: eventId, kind: 'event', title: eventTypeText(eventType), at: occurredAt, producer },
    ]),
    ...missingBefore(timeline.length),
  ];
}

/** The longest range of an export, both dates included. */
export const EXPORT_MAX_DAYS = 31;

/** Why the ledger cannot be exported for these local dates (yyyy-mm-dd, '' when not chosen); undefined when it can. */
export function exportRangeError(from: string, to: string): string | undefined {
  if (from === '' || to === '') return 'Elige las dos fechas para exportar.';
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1) return 'La fecha final no puede ser anterior a la inicial.';
  return days > EXPORT_MAX_DAYS ? `El rango no puede superar ${EXPORT_MAX_DAYS} días.` : undefined;
}
