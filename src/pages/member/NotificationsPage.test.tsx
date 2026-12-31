import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { fetchNotificationCounts } from '@/features/notifications/api'
import { apiClient, idempotencyHeaders } from '@/lib/api/client'
import { copy } from '@/lib/copy/copy'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { listingReview } from '@/mocks/db/listing-review'
import { CHANGES_SAMPLE_ID } from '@/mocks/db/listings'
import { renderWithProviders } from '@/test/utils'

/** The server has no counts endpoint; the app counts from the list. */
const unreadCount = async () => (await fetchNotificationCounts()).notifications

async function open() {
  const utils = renderWithProviders(routes, { initialPath: '/notifications' })
  await screen.findByRole('heading', { level: 1, name: 'Notifications' })
  return utils
}

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))

describe('Notifications (FE-NTF-01, UX-26)', () => {
  it('shows unread counts in the header', async () => {
    await open()

    expect(await screen.findByRole('link', { name: 'Notifications, 2 unread' })).toHaveAttribute(
      'href',
      '/notifications',
    )
    expect(screen.getByRole('link', { name: 'Messages, 1 unread' })).toHaveAttribute('href', '/messages')
  })

  it('opens the notification’s page and marks it read', async () => {
    const user = userEvent.setup()
    const { router } = await open()

    const list = await screen.findByRole('list', { name: 'Notifications' })
    await user.click(within(list).getByRole('link', { name: /Ibrahim S\. countered your offer/ }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/offers/o-ps4-counter'))
    await waitFor(async () => expect(await unreadCount()).toBe(1))
  })

  it('shows where things stand now when an old “accepted” alert is opened (FE-NTF-01)', async () => {
    const user = userEvent.setup()
    // After the alert, the deal was cancelled
    await apiClient.post(
      '/transactions/t-o-xbox-accepted/cancel',
      { reason: 'CHANGED_MIND', expectedVersion: 1 },
      { headers: idempotencyHeaders('cancel') },
    )
    await open()

    await user.click(await screen.findByRole('link', { name: /Chidi O\. accepted your offer/ }))

    expect(await screen.findByText('The deal was cancelled')).toBeInTheDocument()
    expect(screen.queryByText(copy.offerAccepted)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Accept/ })).not.toBeInTheDocument()
  })

  it('marks everything read at once', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(await screen.findByRole('button', { name: 'Mark all as read' }))

    expect(await screen.findByText('You’re all caught up.')).toBeInTheDocument()
    expect(await unreadCount()).toBe(0)
    await waitFor(() => expect(screen.getByRole('link', { name: 'Notifications' })).toBeInTheDocument())
  })

  it('has an empty state', async () => {
    mockAuth.signInAs('u-amaka')
    await open()

    expect(await screen.findByRole('heading', { name: 'No notifications yet' })).toBeInTheDocument()
  })

  it('opens a "needs changes" alert on My listings, which leads to the listing', async () => {
    await apiClient.post(`/listings/${CHANGES_SAMPLE_ID}/publish`)
    listingReview.askForChanges(CHANGES_SAMPLE_ID, {
      reasonLabel: 'Wrong category',
      message: 'Please move it to Gaming.',
    })
    const { router } = await open()

    const item = await screen.findByRole('link', { name: /Nintendo Switch Lite · Coral needs a few changes/ })
    expect(item).toHaveTextContent('Wrong category. Please move it to Gaming.')
    await userEvent.click(item)

    // The server says only "a listing": My listings shows it in whatever state it's in
    await waitFor(() => expect(router.state.location.pathname).toBe('/me/listings'))
    expect(await screen.findByText('1 listing needs changes before it can go live.')).toBeInTheDocument()
  })
})
