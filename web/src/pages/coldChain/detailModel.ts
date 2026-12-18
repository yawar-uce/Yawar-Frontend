import { formatEcuadorHour } from '@yawar/shared';
import type { ExcursionItem, FridgeDashboardItem, ReadingResolution, SeriesPoint } from '@yawar/shared/coldChain';
import { formatDuration, formatSince } from '@yawar/shared/coldChainView';
import type { ChartExcursion } from '../../ui/chart/chartMath';

import { DEFAULT_DETAIL_HOURS, DETAIL_HOURS, type DetailHours } from './coldChainText';

// The periods are defined in coldChainText.ts, which the list loads; the detail re-exports them for the code that models it.
export { DEFAULT_DETAIL_HOURS, DETAIL_HOURS, type DetailHours };

const HOUR_MS = 3_600_000;

/**
 * Both periods are 5-minute buckets (`5min`): 72 of them for 6 hours (2 pages), 288 for 24 hours (6 pages). Raw readings are
 * not asked for: the API serves 50 per page, so 6 hours of a sensor that reports every 30 seconds were 15 pages, more than the
 * bound of the chart and enough to spend the request limit of the gateway on a few refreshes.
 */
export const DETAIL_RESOLUTION: ReadingResolution = '5min';

/**
 * The start of the window, from the SERVER's now (`generatedAt` of the counts), cut to the minute so the query key does not change
 * on every render. The window has no end of its own: the API ends it at its now, so the device clock is never sent.
 */
export function windowStartOf(serverNow: string, hours: DetailHours): string {
  const minute = Math.floor(Date.parse(serverNow) / 60_000) * 60_000;
  return new Date(minute - hours * HOUR_MS).toISOString();
}

export function hoursText(hours: DetailHours): string {
  return `las últimas ${hours} horas`;
}

export function chartTitle(fridge: Pick<FridgeDashboardItem, 'label'>, hours: DetailHours): string {
  return `Temperatura de ${fridge.label}, ${hoursText(hours)}`;
}

/** How a reading (or bucket) sits against the range of its fridge: a bucket can reach both sides. */
export type ReadingKind = 'in' | 'above' | 'below' | 'both';

export const READING_KIND_TEXT: Readonly<Record<ReadingKind, string>> = {
  in: 'En rango',
  above: 'Sobre el rango',
  below: 'Bajo el rango',
  both: 'Sobre y bajo el rango',
};

/** Marks a point of the table; the status of the unit is the server's, this only says where a number sits. */
export function readingKind(point: Pick<SeriesPoint, 'min' | 'max'>, range: Pick<FridgeDashboardItem, 'tempMin' | 'tempMax'>): ReadingKind {
  const above = point.max > range.tempMax;
  const below = point.min < range.tempMin;
  return above && below ? 'both' : above ? 'above' : below ? 'below' : 'in';
}

/** An excursion of the detail: the ones of the server's history plus the open one of the fridge, once each. */
export interface DetailExcursion {
  id: string;
  startedAt: string;
  endedAt?: string;
  open: boolean;
  durationSeconds: number;
  exceededAllowedTime: boolean;
}

/**
 * The excursions that touch the window, newest first. The history lists the ones that STARTED in the period it was asked for
 * (a day before the window, so one that began before it and ended inside is there); the open excursion of the fridge covers one
 * that began even earlier and is still open. Both can name the same excursion: it counts once. Nothing is derived from readings.
 */
export function excursionsOf(fridge: Pick<FridgeDashboardItem, 'openExcursion'>, history: readonly ExcursionItem[], windowStart: string, now: string): DetailExcursion[] {
  const byId = new Map<string, DetailExcursion>();
  for (const item of history) {
    const open = item.status === 'OPEN' || !item.endedAt;
    byId.set(item.id, {
      id: item.id,
      startedAt: item.startedAt,
      endedAt: open ? undefined : (item.endedAt ?? undefined),
      open,
      durationSeconds: item.durationSeconds,
      exceededAllowedTime: item.exceededAllowedTime,
    });
  }
  const current = fridge.openExcursion;
  if (current) {
    byId.set(current.id, {
      id: current.id,
      startedAt: current.startedAt,
      open: true,
      durationSeconds: current.durationSeconds,
      exceededAllowedTime: current.exceededAllowedTime,
    });
  }
  const start = Date.parse(windowStart);
  return [...byId.values()]
    .filter((excursion) => Date.parse(excursion.endedAt ?? now) >= start)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

export function chartExcursions(excursions: readonly DetailExcursion[]): ChartExcursion[] {
  return excursions.map((excursion) => ({ startedAt: excursion.startedAt, endedAt: excursion.endedAt, open: excursion.open }));
}

/**
 * «Desde hoy 09:02 hasta hoy 09:40 (38 min)» or «Desde antes de hoy 04:00 hasta ahora (abierta, 58 min)»: one excursion in
 * words, in Ecuador time. One that began before the window says «desde antes de» and the start of the window.
 */
export function excursionLine(excursion: DetailExcursion, windowStart: string, now: string): string {
  const before = Date.parse(excursion.startedAt) < Date.parse(windowStart);
  const from = before ? `Desde antes de ${formatSince(windowStart, now)}` : `Desde ${formatSince(excursion.startedAt, now)}`;
  const until = excursion.endedAt ? `hasta ${formatSince(excursion.endedAt, now)}` : 'hasta ahora';
  const duration = formatDuration(excursion.durationSeconds);
  const state = excursion.open ? `abierta, ${duration}` : duration;
  const allowed = excursion.exceededAllowedTime ? '. Superó el tiempo permitido' : '';
  return `${from} ${until} (${state})${allowed}`;
}

/** The hour of a point of the table; a bucket is named by the hour it starts. */
export const pointHour = (point: Pick<SeriesPoint, 'at'>) => formatEcuadorHour(point.at);
