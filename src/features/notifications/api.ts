import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { toNotification } from '@/features/notifications/notification-dto'
import { ownListingKeys } from '@/features/selling/api'
import { apiClient } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type {
  MessagingControllerListConversationsResponse,
  MessagingControllerListNotificationsResponse,
} from '@/lib/api/generated/types.gen'
import { useSessionStore } from '@/stores/session'
import type { AppNotification, NotificationCounts } from '@/types/api'

/** Member data: signing out removes these with everything else that isn't public. */
export const notificationKeys = {
  all: ['notifications'] as const,
  list: ['notifications', 'list'] as const,
  counts: ['notifications', 'counts'] as const,
}

const POLL_MS = 30_000

export const fetchNotifications = (signal?: AbortSignal): Promise<AppNotification[]> =>
  apiClient
    .get<MessagingControllerListNotificationsResponse>('/notifications', { signal })
    .then((r) => unwrap(r).map(toNotification))

/**
 * Unread alerts and unread messages for the header badges. The server has no counts endpoint, so they come from
 * the two lists (the conversations without their offers: only the unread counts are needed).
 */
export async function fetchNotificationCounts(signal?: AbortSignal): Promise<NotificationCounts> {
  const [notifications, conversations] = await Promise.all([
    fetchNotifications(signal),
    apiClient.get<MessagingControllerListConversationsResponse>('/conversations', { signal }).then(unwrap),
  ])
  return {
    notifications: notifications.filter((n) => !n.read).length,
    messages: conversations.reduce((sum, c) => sum + c.unreadCount, 0),
  }
}

/** Polled while the tab is visible (FE-NTF-01). */
export function useNotificationCounts() {
  const member = useSessionStore((s) => s.status === 'member')
  return useQuery({
    queryKey: notificationKeys.counts,
    queryFn: ({ signal }) => fetchNotificationCounts(signal),
    enabled: member,
    refetchInterval: POLL_MS,
  })
}

export function useNotifications() {
  return useQuery({
    queryKey: notificationKeys.list,
    queryFn: ({ signal }) => fetchNotifications(signal),
    refetchInterval: POLL_MS,
  })
}

const markRead = (id: string) => apiClient.post(`/notifications/${encodeURIComponent(id)}/read`)

/** The cached data a notification's page shows, so opening it always reads where things stand now. */
const targets: [prefix: string, keys: QueryKey[]][] = [
  ['/offers', [['offers']]],
  ['/transactions', [['transactions']]],
  ['/feed', [['feed']]],
  // A listing alert may be about the seller's own listing (review outcomes), which has its own cache
  ['/listings', [['listings'], ownListingKeys.all]],
  ['/me/listings', [ownListingKeys.all]],
  ['/messages', [['conversations']]],
]

/** Marks it read and drops its target's cache before the link is followed (FE-NTF-01, ruling R6-8). */
export function openNotification(queryClient: QueryClient, notification: AppNotification) {
  const target = targets.find(([prefix]) => notification.link.startsWith(prefix))
  for (const queryKey of target?.[1] ?? []) void queryClient.invalidateQueries({ queryKey })
  if (notification.read) return
  queryClient.setQueryData<AppNotification[]>(notificationKeys.list, (list) =>
    list?.map((n) => (n.id === notification.id ? { ...n, read: true } : n)),
  )
  void markRead(notification.id).finally(() => void queryClient.invalidateQueries({ queryKey: notificationKeys.all }))
}

/** There's no "mark all read" on the server: each unread alert is marked in turn. */
export async function markAllRead(signal?: AbortSignal) {
  const unread = (await fetchNotifications(signal)).filter((n) => !n.read)
  await Promise.all(unread.map((n) => markRead(n.id)))
}

export function useMarkAllRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => markAllRead(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  })
}
