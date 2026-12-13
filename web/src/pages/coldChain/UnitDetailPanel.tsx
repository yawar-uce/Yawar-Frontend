import type { FridgeDashboardItem } from '@yawar/shared/coldChain';
import type { DetailHours } from './coldChainText';
import { UnitDetail } from './UnitDetail';
import { useFridgeDetail } from './useFridgeDetail';

interface Props {
  /** The unit that is open. The caller keys the panel by it, so each unit starts from nothing and its title takes the focus. */
  id: string;
  /** The item of the list or of the open excursions for this unit, shown while `GET /fridges/{id}` is on its way. */
  listed: FridgeDashboardItem | undefined;
  /** The server's now (`generatedAt` of the counts) the window is counted from; undefined until the counts are in. */
  serverNow: string | undefined;
  /** The server's now, or the clock of the device before the counts arrive, for the words «hoy» and «ayer». */
  asOf: string;
  hours: DetailHours;
  onHours: (hours: DetailHours) => void;
  onClose: () => void;
  onAnnounce: (text: string) => void;
}

/**
 * The detail of one unit with the three reads it needs (the fridge, its readings and its excursions). The screen loads this file
 * only when a unit is opened (`React.lazy`), together with the chart, `detailModel` and `collectReadings`, so the route of the
 * list does not carry any of them.
 */
export function UnitDetailPanel({ id, listed, serverNow, asOf, hours, onHours, onClose, onAnnounce }: Props) {
  const detail = useFridgeDetail(id, hours, serverNow);
  return <UnitDetail fridge={detail.fridge ?? listed} detail={detail} serverNow={asOf} hours={hours} onHours={onHours} onClose={onClose} onAnnounce={onAnnounce} />;
}
