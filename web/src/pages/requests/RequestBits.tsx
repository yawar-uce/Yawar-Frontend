import { priorityText, requestStatusText, requestStatusTone } from '@yawar/shared/distributionView';

/** The status of a request: always its words, with the colour family of the status around them (never colour alone). */
export function RequestBadge({ status }: { status: string }) {
  return <span className={`inv-badge inv-badge--${requestStatusTone(status)}`}>{requestStatusText(status)}</span>;
}

const PRIORITY_TONE: Readonly<Record<string, string>> = { EMERGENCY: 'danger', URGENT: 'warning' };

export function PriorityBadge({ priority }: { priority: string }) {
  return <span className={`inv-badge inv-badge--${PRIORITY_TONE[priority] ?? 'neutral'}`}>{priorityText(priority)}</span>;
}
