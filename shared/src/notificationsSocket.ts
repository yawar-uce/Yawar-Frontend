import type { Notification } from './notifications';

export interface NotificationsSocketOptions {
  apiUrl: string;
  getToken: () => Promise<string | undefined>;
  onReady: () => void;
  onUnread: (unread: number) => void;
  onNotification: (notification: Notification) => void;
}

export const socketUrl = (apiUrl: string): string => `not implemented ${apiUrl}`;

export function connectNotifications(options: NotificationsSocketOptions): () => void {
  void options;
  return () => {};
}
