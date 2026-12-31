import { QueryClient } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import {
  fetchNotificationCounts,
  fetchNotifications,
  markAllRead,
  openNotification,
} from '@/features/notifications/api'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { ownListingKeys } from '@/features/selling/api'
import { server } from '@/test/msw/server'
import type { AppNotification } from '@/types/api'

const API = import.meta.env.VITE_API_BASE_URL
const counts = (data: unknown) =>
  server.use(http.get(`${API}/notifications/counts`, () => HttpResponse.json({ success: true, data, request_id: 'r' })))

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

  it('reads the header counts from the server', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    counts({ notifications: 3, messages: 2 })

    expect(await fetchNotificationCounts()).toEqual({ notifications: 3, messages: 2 })
  })

  it('accepts the counts under their longer names', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    counts({ unreadNotifications: 4, unreadMessages: 1 })

    expect(await fetchNotificationCounts()).toEqual({ notifications: 4, messages: 1 })
  })

  it('counts from the two lists when the counts come back in a shape it doesn’t know', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    counts({ total: 7 })
    const unread = (await fetchNotifications()).filter((n) => !n.read).length

    expect((await fetchNotificationCounts()).notifications).toBe(unread)
  })

  it('marks every alert read with one request', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const perAlert = vi.fn()
    server.events.on('request:start', ({ request }) => {
      if (/\/notifications\/[^/]+\/read$/.test(new URL(request.url).pathname)) perAlert()
    })
    await markAllRead()
    server.events.removeAllListeners()

    expect(perAlert).not.toHaveBeenCalled()
    expect((await fetchNotifications()).some((n) => !n.read)).toBe(false)
    expect((await fetchNotificationCounts()).notifications).toBe(0)
  })
})
