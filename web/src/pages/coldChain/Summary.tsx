import type { FridgeOverview } from '@yawar/shared/coldChain';
import { Snowflake, type LucideIcon } from 'lucide-react';
import { Icon } from '../../ui';
import { STATUS_ICON, STATUS_LABEL } from './coldChainText';
import { ExceededChip } from './UnitsList';

interface Tile {
  key: string;
  label: string;
  value: number;
  icon: LucideIcon;
  /** The tone of the tile: only an excursion draws attention, and always with its icon and words. */
  tone: 'plain' | 'ok' | 'alert' | 'quiet';
}

/**
 * The numbers the screen leads with, the whole fleet as the server counted it at one instant (so they add up whatever page of
 * units is loaded): units, in range, in excursion and without data. A tile is a label, an icon and a number: the state is never
 * the colour alone. Proportional figures (not tabular) for the big numbers.
 */
export function Summary({ overview }: { overview: FridgeOverview }) {
  const { byStatus } = overview;
  const tiles: Tile[] = [
    { key: 'total', label: 'Unidades', value: overview.fridges, icon: Snowflake, tone: 'plain' },
    { key: 'ok', label: STATUS_LABEL.IN_RANGE, value: byStatus.inRange, icon: STATUS_ICON.IN_RANGE, tone: 'ok' },
    { key: 'excursion', label: STATUS_LABEL.EXCURSION, value: byStatus.excursion, icon: STATUS_ICON.EXCURSION, tone: byStatus.excursion > 0 ? 'alert' : 'quiet' },
    { key: 'noData', label: STATUS_LABEL.NO_DATA, value: byStatus.noData, icon: STATUS_ICON.NO_DATA, tone: 'quiet' },
  ];
  return (
    <section aria-labelledby="cold-summary-title">
      <h2 id="cold-summary-title" className="visually-hidden">
        Resumen
      </h2>
      <dl className="cold-summary">
        {tiles.map((tile) => (
          <div key={tile.key} className={`cold-tile cold-tile--${tile.tone}`}>
            <dt>
              <Icon icon={tile.icon} size={20} />
              {tile.label}
            </dt>
            <dd>{tile.value}</dd>
          </div>
        ))}
      </dl>
      {overview.openExceededAllowedTime > 0 && (
        <p className="cold-exceeded">
          <ExceededChip />{' '}
          {overview.openExceededAllowedTime === 1
            ? '1 excursión abierta superó el tiempo permitido: sus unidades están en cuarentena.'
            : `${overview.openExceededAllowedTime} excursiones abiertas superaron el tiempo permitido: sus unidades están en cuarentena.`}
        </p>
      )}
    </section>
  );
}
