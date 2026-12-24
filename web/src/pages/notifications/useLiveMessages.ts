import { useQueryClient } from '@tanstack/react-query';
import { connectNotifications } from '@yawar/shared/notificationsSocket';
import { useEffect } from 'react';
import { useAuth } from '../../auth/context';
import { apiUrl, wsUrl } from '../../config';
import { NOTIFICATIONS_QUERY_KEY } from './notificationsText';

/**
 * Keeps the bell and the inbox up to date by the WebSocket of ms-notifications while `on`. It only writes the count and marks
 * the lists as old, so a list is read again if it is on screen; without a connection the screens read on focus, as always.
 */
export function useLiveMessages(on: boolean, onUnread: (unread: number) => void) {
  const { getToken } = useAuth();
  const client = useQueryClient();
  useEffect(() => {
    if (!on) return;
    const readAgain = (list: string) => void client.invalidateQueries({ queryKey: [...NOTIFICATIONS_QUERY_KEY, list] });
    const readListAgain = () => readAgain('inbox');
    return connectNotifications({
      apiUrl,
      wsUrl,
      getToken,
      // Only what the connection brings: a form on screen (the channel) keeps its version, so a 412 still tells of a change.
      onReady: () => {
        readAgain('unread');
        readListAgain();
      },
      onUnread: (unread) => {
        onUnread(unread);
        readListAgain();
      },
      onNotification: readListAgain,
    });
  }, [on, getToken, client, onUnread]);
}
