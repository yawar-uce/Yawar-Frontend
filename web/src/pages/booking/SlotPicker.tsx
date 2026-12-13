import { formatEcuadorHour, groupSlotsByDay, type FreeSlot, type PointResponse } from '@yawar/shared';
import { Button } from '../../ui';
import { capitalizeFirst, seatsLabel } from '../pointsView';
import { slotButtonName } from './bookingMessages';
import './booking.css';

export interface SlotPickerProps {
  point: PointResponse;
  /**
   * The verb of each button ("Reservar" gives "Reservar el lunes 14 de diciembre a las 08:00, 3 cupos"). Without it the
   * slots are plain rows of text, for the roles that cannot book.
   */
  action?: string;
  onPick?: (slot: FreeSlot) => void;
}

/**
 * The free slots of a point by Ecuador day. A donor presses a slot (step 1 of booking); everybody else reads them. The
 * buttons carry the point and the day, so the page can put the focus on the alternatives after a 409 slot-full.
 */
export function SlotPicker({ point, action, onPick }: SlotPickerProps) {
  const days = groupSlotsByDay(point.freeSlots.filter((slot) => slot.free > 0));
  if (days.length === 0) return <p>{seatsLabel(0)} en los próximos días.</p>;

  return (
    <ul className="point__days">
      {days.map((day) => (
        <li key={day.key}>
          <span className="point__day">{capitalizeFirst(day.label)}</span>
          <ul className="point__slots">
            {day.slots.map((slot) => (
              <li key={slot.id}>
                {action && onPick ? (
                  <Button
                    variant="secondary"
                    className="slot"
                    aria-label={slotButtonName(action, slot)}
                    data-slot-point={point.id}
                    data-slot-day={day.key}
                    onClick={() => onPick(slot)}
                  >
                    <span className="slot__time">{formatEcuadorHour(slot.startsAt)}</span>{' '}
                    <span className="slot__seats">{seatsLabel(slot.free)}</span>
                  </Button>
                ) : (
                  <>
                    <span className="point__time">{formatEcuadorHour(slot.startsAt)}</span>
                    <span className="visually-hidden">: </span>
                    <span className="point__seats">{seatsLabel(slot.free)}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
