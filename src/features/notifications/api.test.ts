import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import {
  fetchNotificationCounts,
  fetchNotifications,
  markAllRead,
  openNotification,
} from '@/features/notifications/api'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { ownListingKeys } from '@/features/selling/api'
import type { AppNotification } from '@/types/api'

const alert = (link: string): AppNotification => ({
  id: 'n1',
  kind: 'LISTING',
  title: 'Xbox Series S needs a few changes',
  link,
  read: true,
  createdAt: '2026-11-26T09:00:00Z',
})

describe('openNotification', () => {
  it.each(['/listings/l1/edit', '/me/listings?tab=active'])(
    'refreshes the seller’s own listings before opening %s',
    (link) => {
      const queryClient = new QueryClient()
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

      openNotification(queryClient, alert(link))

      expect(invalidate).toHaveBeenCalledWith({ queryKey: ownListingKeys.all })
    },
  )
})

describe('notifications on the live contract', () => {
  it('reads the list in the server’s shape, with links to what each is about', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const list = await fetchNotifications()

    expect(list.length).toBeGreaterThan(0)
    expect(list.every((n) => ['OFFER', 'MESSAGE', 'TRANSACTION', 'LISTING', 'SYSTEM'].includes(n.kind))).toBe(true)
    expect(list.every((n) => n.link.startsWith('/'))).toBe(true)
  })

  it('counts unread alerts and unread messages from the two lists, as the server has no counts', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const counts = await fetchNotificationCounts()

    expect(counts.notifications).toBe((await fetchNotifications()).filter((n) => !n.read).length)
    expect(counts.messages).toBeGreaterThanOrEqual(0)
  })

  it('marks every unread alert read, one by one', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    await markAllRead()

    expect((await fetchNotifications()).some((n) => !n.read)).toBe(false)
    expect((await fetchNotificationCounts()).notifications).toBe(0)
  })
})
