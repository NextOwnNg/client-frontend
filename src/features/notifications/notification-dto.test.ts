import { describe, expect, it } from 'vitest'
import { toNotification } from '@/features/notifications/notification-dto'
import type { NotificationResponseDto } from '@/lib/api/generated/types.gen'

const dto = (fields: Partial<Record<keyof NotificationResponseDto, unknown>>) =>
  ({
    id: 'n1',
    type: 'OFFER',
    title: 'Ada made an offer',
    body: 'PS4 · 500GB',
    entityType: 'offer',
    entityId: 'of1',
    readAt: null,
    createdAt: '2026-12-28T10:00:00.000Z',
    ...fields,
  }) as NotificationResponseDto

describe('notifications from the server', () => {
  it('links to what it’s about, and is unread until read', () => {
    expect(toNotification(dto({}))).toEqual({
      id: 'n1',
      kind: 'OFFER',
      title: 'Ada made an offer',
      body: 'PS4 · 500GB',
      link: '/offers/of1',
      read: false,
      createdAt: '2026-12-28T10:00:00.000Z',
    })
    expect(toNotification(dto({ readAt: '2026-12-28T11:00:00.000Z' })).read).toBe(true)
  })

  it('links deals, listings and conversations, which are keyed by offer', () => {
    expect(toNotification(dto({ type: 'TRANSACTION', entityType: 'transaction', entityId: 't1' })).link).toBe(
      '/transactions/t1',
    )
    // Listing alerts are about the member's own listings (review outcomes), whatever state they're in
    expect(toNotification(dto({ type: 'LISTING', entityType: 'listing', entityId: 'l1' })).link).toBe('/me/listings')
    expect(toNotification(dto({ type: 'MESSAGE', entityType: 'conversation', entityId: 'of1' })).link).toBe(
      '/messages/of1',
    )
  })

  it('stays on the notifications page when it isn’t about anything it can open', () => {
    expect(toNotification(dto({ type: 'SYSTEM', entityType: null, entityId: null })).link).toBe('/notifications')
    expect(toNotification(dto({ entityType: 'something-new', entityId: 'x' })).link).toBe('/notifications')
  })

  it('leaves out an empty body', () => {
    expect(toNotification(dto({ body: '' }))).not.toHaveProperty('body')
  })
})
