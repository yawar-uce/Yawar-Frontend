import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@yawar/shared';
import { getUnreadCount } from '@yawar/shared/notifications';
import { badgeText, unreadText } from '@yawar/shared/notificationsView';
import { Bell as BellIcon } from 'lucide-react';
import { useCallback, useRef } from 'react';
import { Link } from 'react-router';
import { useApi } from '../../api/context';
import { Icon } from '../../ui';
import { DONOR_INBOX_PATH, NOTIFICATIONS_QUERY_KEY, STAFF_INBOX_PATH } from './notificationsText';
import { useLiveMessages } from './useLiveMessages';
import './bell.css';

/** Nothing polls: the count arrives by the WebSocket, and is read on opening, when the window gets the focus and after the inbox changes. */
const STALE_TIME_MS = 30_000;
const UNREAD_KEY = [...NOTIFICATIONS_QUERY_KEY, 'unread'];

/**
 * The bell of the header (GET /notifications/unread-count) for every role. A chunk of its own, loaded after the page: it is never
 * part of the first load. While the count is on its way it keeps the room of the bell; when the service does not answer it is not
 * there at all, because the person did not ask for it. A count that changes is announced; the first one is not.
 */
export default function Bell({ staff }: { staff: boolean }) {
  const api = useApi();
  const client = useQueryClient();
  const first = useRef<number>(undefined);
  // A count is news once it is not the one the page opened with.
  const count = useCallback((unread: number) => {
    first.current ??= unread;
    return { unread, changed: unread !== first.current };
  }, []);
  const { data, isPending } = useQuery({
    queryKey: UNREAD_KEY,
    queryFn: async ({ signal }) => count((await getUnreadCount(api, signal)).data.unread),
    staleTime: STALE_TIME_MS,
    // Once, and only when nobody answered: a refusal will not change by itself.
    retry: (failures, error) => failures < 1 && error instanceof ApiError && error.status === 0,
  });

  const setCount = useCallback(
    (unread: number) => {
      // A read that started before this message would bring an older number.
      void client.cancelQueries({ queryKey: UNREAD_KEY });
      client.setQueryData(UNREAD_KEY, count(unread));
    },
    [client, count],
  );
  // Without a count there is no service to listen to.
  useLiveMessages(data !== undefined, setCount);

  if (isPending) return <span className="header-placeholder header-placeholder--icon" aria-hidden="true" />;
  if (!data) return null;
  const { unread, changed } = data;
  return (
    <>
      <Link className="bell" to={staff ? STAFF_INBOX_PATH : DONOR_INBOX_PATH} aria-label={`Notificaciones: ${unreadText(unread)}`}>
        <Icon icon={BellIcon} size={24} />
        {unread > 0 && (
          <span className="bell__count" aria-hidden="true">
            {badgeText(unread)}
          </span>
        )}
      </Link>
      {/* Not role="status": the status of a page is the one of its screen, and there is one per page. */}
      <span aria-live="polite" className="visually-hidden">
        {changed ? unreadText(unread) : ''}
      </span>
    </>
  );
}
