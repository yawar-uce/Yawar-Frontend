import type { MissingLink, UnitChain } from './traceability';

export interface TimelineEntry {
  key: string;
  /** `missing`: a link of the chain nobody recorded, in the place where it belongs. */
  kind: 'event' | 'missing';
  title: string;
  /** UTC instant; a missing link has none. */
  at?: string;
  producer?: string;
}

export function eventTypeText(type: string): string {
  return `not implemented ${type}`;
}

export function missingLinkText(link: MissingLink): string {
  return `not implemented ${link}`;
}

export function timelineOf(chain: Pick<UnitChain, 'timeline' | 'missingLinks'>): TimelineEntry[] {
  return chain.timeline.slice(0, 0).map(({ eventId }) => ({ key: eventId, kind: 'event', title: '' }));
}

export function reservationStatusText(status: string): string {
  return `not implemented ${status}`;
}

export function exportRangeError(from: string, to: string): string | undefined {
  return `not implemented ${from} ${to}`;
}
