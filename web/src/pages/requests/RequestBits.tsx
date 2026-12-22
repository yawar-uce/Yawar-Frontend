import { priorityText, requestStatusText, requestStatusTone } from '@yawar/shared/distributionView';
import { TriangleAlert } from 'lucide-react';
import { Icon } from '../../ui';

/** The status of a request: always its words, with the colour family of the status around them (never colour alone). */
export function RequestBadge({ status }: { status: string }) {
  return <span className={`inv-badge inv-badge--${requestStatusTone(status)}`}>{requestStatusText(status)}</span>;
}

const PRIORITY_TONE: Readonly<Record<string, string>> = { EMERGENCY: 'danger', URGENT: 'warning' };

export function PriorityBadge({ priority }: { priority: string }) {
  return <span className={`inv-badge inv-badge--${PRIORITY_TONE[priority] ?? 'neutral'}`}>{priorityText(priority)}</span>;
}

export const EXPIRING_SOON = 'La reserva vence pronto';

/** A reservation that is about to run out (the server says so): an icon AND the words, never colour alone. */
export function ExpiringMark() {
  return (
    <span className="inv-critical">
      <Icon icon={TriangleAlert} size={16} />
      {EXPIRING_SOON}
    </span>
  );
}
