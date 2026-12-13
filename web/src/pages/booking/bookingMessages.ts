import { formatEcuadorDay, formatEcuadorHour, formatLocalDate, type FreeSlot } from '@yawar/shared';
import { seatsLabel } from '../pointsView';

// The texts the points page itself needs (the slot buttons, the notices). The texts of the failures live in bookingFailures.ts,
// which only the lazy booking dialog imports.

/** "el lunes 14 de diciembre a las 08:00": the Ecuador day and hour of a slot, whatever the zone of the device. */
export function slotWhen(startsAt: string): string {
  return `el ${formatEcuadorDay(startsAt)} a las ${formatEcuadorHour(startsAt)}`;
}

/** The accessible name of a slot button: "Reservar el lunes 14 de diciembre a las 08:00, 3 cupos". */
export function slotButtonName(action: string, slot: Pick<FreeSlot, 'startsAt' | 'free'>): string {
  return `${action} ${slotWhen(slot.startsAt)}, ${seatsLabel(slot.free)}`;
}

/** The notice «Puedes donar desde el 4 de marzo de 2027.»: the date is a local date and is never moved by a time zone. */
export function eligibleFromText(date: string): string {
  return `Puedes donar desde el ${formatLocalDate(date)}.`;
}

/** The success text, announced and shown: where and when the appointment is. */
export function bookedText(pointName: string, startsAt: string): string {
  return `Tu cita quedó reservada en ${pointName} ${slotWhen(startsAt)} (hora de Ecuador).`;
}
