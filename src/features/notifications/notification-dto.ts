import type { NotificationResponseDto } from '@/lib/api/generated/types.gen'
import type { AppNotification } from '@/types/api'

/** Nullable strings the generator types as objects. */
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

/** Where each kind of thing a notification is about opens. Conversations are keyed by their offer. */
const pages: Record<string, (id: string) => string> = {
  offer: (id) => `/offers/${id}`,
  transaction: (id) => `/transactions/${id}`,
  // A listing alert is about the member's own listing (approved, sent back, promoted): My listings shows every state
  listing: () => '/me/listings',
  conversation: (id) => `/messages/${id}`,
  // Feed posts exist only on the mock (a hidden area)
  post: (id) => `/feed?post=${encodeURIComponent(id)}`,
}

/**
 * A notification from `GET /notifications` (OpenAPI document, 2026-12-28). The words say what happened then; the
 * link opens where things stand now. One the app can't open stays on the notifications page.
 */
export function toNotification(dto: NotificationResponseDto): AppNotification {
  const entityType = text(dto.entityType)
  const entityId = text(dto.entityId)
  const page = entityType && entityId ? pages[entityType.toLowerCase()] : undefined
  return {
    id: dto.id,
    kind: dto.type,
    title: dto.title,
    ...(dto.body && { body: dto.body }),
    link: page ? page(entityId!) : '/notifications',
    read: Boolean(text(dto.readAt as unknown)),
    createdAt: dto.createdAt,
  }
}
