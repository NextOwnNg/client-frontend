import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { mockPromotions } from '@/mocks/db/promotions'
import { useUiStore } from '@/stores/ui'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'

const API = import.meta.env.VITE_API_BASE_URL

afterEach(() => useUiStore.getState().setAreaIds([]))

const openPromoted = async (path = '/promoted') => {
  const utils = renderWithProviders(routes, { initialPath: path })
  await screen.findByRole('heading', { level: 1, name: 'Promoted listings' })
  return utils
}
const cards = async () => within(await screen.findByRole('list', { name: 'Results' })).getAllByRole('listitem')

describe('Promoted listings page', () => {
  it('lists every promoted listing, each marked Promoted', async () => {
    await openPromoted()

    const items = await cards()
    expect(items).toHaveLength(3)
    items.forEach((item) => expect(within(item).getByText('Promoted')).toBeInTheDocument())
  })

  it('filters through the URL like Explore', async () => {
    await openPromoted('/promoted?category=gaming')

    expect(await cards()).toHaveLength(1)
  })

  it('says when nothing is promoted, with a way to Explore', async () => {
    mockPromotions.advance(8 * 86_400_000)
    await openPromoted()

    expect(await screen.findByRole('heading', { name: 'No promoted listings right now.' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to Explore' })).toHaveAttribute('href', '/explore')
  })

  it('offers to clear filters when nothing promoted matches', async () => {
    const user = userEvent.setup()
    const { router } = await openPromoted('/promoted?q=zzzz')

    expect(await screen.findByRole('heading', { name: 'No promoted listings match your search' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))

    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(await cards()).toHaveLength(3)
  })

  it('shows a retry when it fails to load', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${API}/listings/promoted`, () => HttpResponse.json({ code: 'SERVER_ERROR' }, { status: 503 }), {
        once: true,
      }),
    )
    await openPromoted()

    expect(await screen.findByRole('heading', { name: "We couldn't load promoted listings" })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await cards()).toHaveLength(3)
  })
})
