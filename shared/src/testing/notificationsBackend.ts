import type { Notification } from '../notifications';
export interface NotificationCall { method: string; path: string; query: URLSearchParams; body?: unknown; ifMatch?: string | null; idempotencyKey?: string | null }
export interface NotificationAnswer { status: number; body?: unknown; headers?: Record<string, string>; schema?: string }
export interface NotificationData { messages?: readonly Notification[]; settings?: object; reachability?: string }
export function createNotificationsService(data: NotificationData = {}) {
  return {
    handle: (call: NotificationCall, roles: readonly string[]): NotificationAnswer => ({ status: 500, body: [call.path, roles.length, Object.keys(data).length] }),
    push: (message: Notification) => void message,
    unread: () => -1,
    linkTelegram: () => {},
    touchSettings: () => {},
  };
}
export function createNotificationsBackend(options: NotificationData & { roles: readonly string[]; intercept?: (call: NotificationCall) => Response | undefined | Promise<Response | undefined>; next?: typeof fetch }) {
  const service = createNotificationsService(options);
  return { ...service, fetch: async (input: RequestInfo | URL) => new Response(String(input), { status: 500 }), log: (): string[] => [], calls: [] as NotificationCall[] };
}
