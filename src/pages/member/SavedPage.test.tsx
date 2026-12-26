import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { apiClient } from '@/lib/api/client'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { listingsDb } from '@/mocks/db/listings'
import { savedDb } from '@/mocks/db/saved'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'
import type { SavedIds } from '@/types/api'

async function open(tab?: string) {
  const utils = renderWithProviders(routes, { initialPath: `/saved${tab ? `?tab=${tab}` : ''}` })
  await screen.findByRole('heading', { level: 1, name: 'Saved' })
  return utils
}

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))
afterEach(() => server.events.removeAllListeners())

describe('Saved (FE-SAV-01, UX-26)', () => {
  it('lists saved listings with their true state', async () => {
    listingsDb.setStatus('l5', 'RESERVED')
    await open()

    const list = await screen.findByRole('list', { name: 'Saved listings' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0]!).getByText('Reserved')).toBeInTheDocument()
    expect(within(items[2]!).getByText('Expired')).toBeInTheDocument()
  })

  it('loads each saved listing from the public listing endpoint, so real listings work too', async () => {
    const read: string[] = []
    server.events.on('request:start', ({ request }) => {
      const { pathname } = new URL(request.url)
      if (request.method === 'GET' && /\/(listings|saved)\//.test(pathname)) read.push(pathname.replace(/^.*\/v1/, ''))
    })
    await open()
    await screen.findByRole('list', { name: 'Saved listings' })

    const ids = (await apiClient.get<SavedIds>('/saved/ids')).data.listings
    expect(read).toEqual(expect.arrayContaining(ids.map((id) => `/listings/${id}`)))
    expect(read).not.toContain('/saved/listings')
  })

  it('shows a saved listing that no longer exists as unavailable, with Remove', async () => {
    const user = userEvent.setup()
    savedDb.set(SAMPLE_MEMBER_ID, 'listing', 'l-gone', true)
    await open()

    const list = await screen.findByRole('list', { name: 'Saved listings' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(4)
    expect(within(list).getByText('This listing is no longer available')).toBeInTheDocument()

    await user.click(within(list).getByRole('button', { name: 'Remove unavailable listing from saved' }))
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3))
  })

  it('removes a listing from saved at once', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(await screen.findByRole('button', { name: 'Remove IBM ThinkPad R51 from saved' }))

    await waitFor(() =>
      expect(within(screen.getByRole('list', { name: 'Saved listings' })).getAllByRole('listitem')).toHaveLength(2),
    )
    expect((await apiClient.get<SavedIds>('/saved/ids')).data.listings).not.toContain('l15')
  })

  it('shows saved posts with the listing as it is now', async () => {
    await open('posts')

    const list = await screen.findByRole('list', { name: 'Saved posts' })
    const xbox = within(list).getByRole('article', { name: 'Xbox Series X · 1TB' })
    expect(within(xbox).getByText('Reserved')).toBeInTheDocument()
    expect(within(xbox).queryByRole('link', { name: 'Make an offer' })).not.toBeInTheDocument()
    expect(within(xbox).getByRole('button', { name: 'Saved' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('has an empty state with a way forward', async () => {
    await apiClient.delete('/saved/post/p-macbook')
    await apiClient.delete('/saved/post/p-xbox')
    await open('posts')

    expect(await screen.findByRole('heading', { name: 'No saved posts' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to the feed' })).toHaveAttribute('href', '/feed')
  })
})
