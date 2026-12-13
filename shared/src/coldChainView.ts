import type { FridgeComponent, FridgeDashboardItem, FridgeStatus } from './coldChain';
import { ecuadorDayKey, formatEcuadorDay, formatEcuadorHour } from './guayaquilTime';

/**
 * How the screens WRITE the cold chain (YAW-249): names, numbers, durations and instants in Spanish and in Ecuador time,
 * whatever the zone of the device. Presentation only: the status, the last reading, the open excursion and the silence are
 * decided by the server (see coldChain.ts) and nothing here computes them. Staff code: import it from
 * `@yawar/shared/coldChainView`.
 */

/** The text of each status the server gives. */
export const FRIDGE_STATUS_TEXT: Readonly<Record<FridgeStatus, string>> = {
  IN_RANGE: 'En rango',
  EXCURSION: 'En excursión',
  NO_DATA: 'Sin datos',
};

/** The status as a word; a status this client does not know (a newer server) is shown as it came. */
export function statusText(status: string): string {
  return (FRIDGE_STATUS_TEXT as Readonly<Record<string, string>>)[status] ?? status;
}

const COMPONENT_NAMES: Readonly<Record<FridgeComponent, string>> = {
  RED_CELLS: 'Glóbulos rojos',
  WHOLE_BLOOD: 'Sangre total',
  PLATELETS: 'Plaquetas',
  PLASMA: 'Plasma',
};

/** Spanish name of a component; a code this client does not know is shown as it came. */
export function componentName(component: string): string {
  return (COMPONENT_NAMES as Readonly<Record<string, string>>)[component] ?? component;
}

const numberFormat = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 1, useGrouping: false });

/** "2 a 6 °C": the allowed range as the screens write it. */
export function rangeText(fridge: Pick<FridgeDashboardItem, 'tempMin' | 'tempMax'>): string {
  return `${numberFormat.format(fridge.tempMin)} a ${numberFormat.format(fridge.tempMax)} °C`;
}

/** True when the temperature is below the lowest or above the highest limit (a limit itself is in range). Marks a point; it never decides a status. */
export function isOutOfRange(temperature: number, range: Pick<FridgeDashboardItem, 'tempMin' | 'tempMax'>): boolean {
  return temperature < range.tempMin || temperature > range.tempMax;
}

const temperatureFormat = new Intl.NumberFormat('es-EC', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });

/** "4,5 °C": one decimal, a comma, and a no-break space before the unit so the number and °C never split across lines. */
export function formatTemperature(value: number): string {
  return `${temperatureFormat.format(value)}\u00a0°C`;
}

/** The temperature without the unit, "4,5": for axes and tables whose header says °C. */
export function formatDegrees(value: number): string {
  return temperatureFormat.format(value);
}

/** "2 h 15 min", "45 min", "30 s": a duration in seconds, rounded down to the shown unit. */
export function formatDuration(totalSeconds: number): string {
  const whole = Math.max(0, Math.floor(totalSeconds));
  if (whole < 60) return `${whole} s`;
  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/**
 * "hoy 08:25", "ayer 22:10" or "domingo 13 de diciembre 22:10": an instant in Ecuador time, whatever the zone of the device,
 * written relative to the Ecuador day of `now` (the server's now when the screen has it).
 */
export function formatSince(instant: string, now: string | Date): string {
  const day = ecuadorDayKey(instant);
  const today = ecuadorDayKey(now);
  const yesterday = ecuadorDayKey(new Date(new Date(now).getTime() - 86_400_000));
  const hour = formatEcuadorHour(instant);
  if (day === today) return `hoy ${hour}`;
  if (day === yesterday) return `ayer ${hour}`;
  return `${formatEcuadorDay(instant)} ${hour}`;
}

/** "Actualizado hace 12 s", "hace 3 min" or "hace 1 h": how old the data on screen is. */
export function updatedText(ageSeconds: number): string {
  const age = Math.max(0, Math.floor(ageSeconds));
  if (age < 60) return `Actualizado hace ${age} s`;
  if (age < 3600) return `Actualizado hace ${Math.floor(age / 60)} min`;
  return `Actualizado hace ${Math.floor(age / 3600)} h`;
}

/**
 * The note that goes WITH the status when the server says the sensor is silent: "sin lecturas desde hoy 09:02", or
 * "sin lecturas" when the fridge never reported. An open excursion wins over silence, so «En excursión» keeps its place and this
 * is a separate line. Undefined when the sensor is not silent.
 */
export function silenceNote(fridge: Pick<FridgeDashboardItem, 'silent' | 'lastReading'>, now: string | Date): string | undefined {
  if (!fridge.silent) return undefined;
  const last = fridge.lastReading?.measuredAt;
  return last ? `sin lecturas desde ${formatSince(last, now)}` : 'sin lecturas';
}

/** "12 de 12": how many of the filtered list are on screen, so a partial list says it is partial. */
export function countText(shown: number, total: number): string {
  return shown >= total ? `${total}` : `${shown} de ${total}`;
}
