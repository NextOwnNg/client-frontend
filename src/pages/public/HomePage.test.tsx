import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/router'
import { useUiStore } from '@/stores/ui'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'

const API = import.meta.env.VITE_API_BASE_URL

/** `/categories` fails (so the pilot settings do) until `recover()`, like a server that comes back. */
const failCategories = () => {
  let failing = true
  server.use(
    http.get(`${API}/categories`, () =>
      failing ? HttpResponse.json({ code: 'SERVER_ERROR' }, { status: 500 }) : undefined,
    ),
  )
  return { recover: () => (failing = false) }
}

afterEach(() => useUiStore.getState().setAreaIds([]))

describe('Home', () => {
  it('leads with the promise, a search and the two main actions', async () => {
    renderWithProviders(routes)

    expect(await screen.findByRole('heading', { level: 1, name: 'Find your next thing.' })).toBeInTheDocument()
    expect(
      screen.getByText(
        'Sell what you no longer need, swap for something better, or add cash to make the exchange work.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Explore items' })).toHaveAttribute('href', '/explore')
    expect(screen.getAllByRole('link', { name: 'List an item' })[0]).toHaveAttribute('href', '/listings/new')
  })

  it('sends a search to Explore', async () => {
    const user = userEvent.setup()
    const { router } = renderWithProviders(routes)

    await user.type(await screen.findByRole('searchbox', { name: 'Search items' }), 'ps5{Enter}')

    await waitFor(() => expect(router.state.location.pathname).toBe('/explore'))
    expect(router.state.location.search).toBe('?q=ps5')
  })

  it('links the Sell, Swap and Quick Sell routes to filtered Explore', async () => {
    renderWithProviders(routes)
    const routesNav = await screen.findByRole('navigation', { name: 'Ways to trade' })

    expect(within(routesNav).getByRole('link', { name: /For sale/ })).toHaveAttribute('href', '/explore?mode=cash')
    expect(within(routesNav).getByRole('link', { name: /Open to swap/ })).toHaveAttribute('href', '/explore?mode=swap')
    expect(within(routesNav).getByRole('link', { name: /Quick Sell/ })).toHaveAttribute(
      'href',
      '/explore?mode=quick-sell',
    )
  })

  it('shows categories from the pilot config', async () => {
    renderWithProviders(routes)
    const nav = await screen.findByRole('navigation', { name: 'Browse by category' })

    expect(await within(nav).findByRole('link', { name: /Gaming/ })).toHaveAttribute('href', '/explore?category=gaming')
  })

  it('says when the categories can’t load, and tries again', async () => {
    const server500 = failCategories()
    renderWithProviders(routes)

    const retry = await screen.findByRole('button', { name: 'Try again' })
    expect(screen.getByText('We couldn’t load the categories.')).toBeInTheDocument()
    server500.recover()
    await userEvent.click(retry)

    const nav = await screen.findByRole('navigation', { name: 'Browse by category' })
    expect(await within(nav).findByRole('link', { name: /Gaming/ })).toBeInTheDocument()
  })

  it('says in the area picker when the areas can’t load, and tries again', async () => {
    const server500 = failCategories()
    renderWithProviders(routes)
    await screen.findByText('We couldn’t load the categories.')

    await userEvent.click(screen.getByRole('button', { name: 'Choose your area' }))
    const sheet = await screen.findByRole('dialog')
    server500.recover()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Try again' }))

    expect(await within(sheet).findByRole('checkbox', { name: /Central Umuahia/ })).toBeInTheDocument()
  })

  it('shows a worked example of a swap with cash, labelled as an example', async () => {
    renderWithProviders(routes)

    const sum = await screen.findByRole('region', { name: 'Example: a swap with cash added' })
    expect(within(sum).getByText('You pay ₦120,000 directly at the exchange.')).toBeInTheDocument()
  })

  it('asks for an area without ever requesting location', async () => {
    const geolocation = { getCurrentPosition: vi.fn(), watchPosition: vi.fn() }
    Object.defineProperty(navigator, 'geolocation', { value: geolocation, configurable: true })
    renderWithProviders(routes)

    expect(await screen.findByRole('heading', { name: 'Recently listed in every area' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose your area' })).toBeInTheDocument()
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled()
    expect(geolocation.watchPosition).not.toHaveBeenCalled()
  })

  it('shows recent listings from the selected area', async () => {
    useUiStore.getState().setAreaIds(['umuahia-central'])
    renderWithProviders(routes)

    expect(await screen.findByRole('heading', { name: 'Recently listed in Central Umuahia' })).toBeInTheDocument()
    const list = await screen.findByRole('list', { name: 'Recent listings' })
    expect(within(list).getByText('MacBook Air M1, 2020')).toBeInTheDocument()
    expect(within(list).queryByText('iPhone 12 Pro · 128GB')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/explore?area=umuahia-central')
  })

  it('names how many areas are chosen when there are several', async () => {
    useUiStore.getState().setAreaIds(['umuahia-central', 'aba-central'])
    renderWithProviders(routes, { initialPath: '/' })

    expect(await screen.findByRole('heading', { name: 'Recently listed in 2 areas' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'See all' })).toHaveAttribute(
      'href',
      '/explore?area=umuahia-central%2Caba-central',
    )
  })

  it('offers next steps when the area has nothing listed yet', async () => {
    const user = userEvent.setup()
    useUiStore.getState().setAreaIds(['port-harcourt-central'])
    server.use(
      http.get(`${API}/listings`, () =>
        HttpResponse.json({ success: true, data: { items: [], nextCursor: null, total: 0 }, request_id: 'r' }),
      ),
    )
    renderWithProviders(routes)

    expect(
      await screen.findByRole('heading', { name: 'Nothing listed in Central Port Harcourt yet' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'See all areas' }))

    expect(useUiStore.getState().areaIds).toEqual([])
  })

  it('shows skeletons while recent listings load, then a retry if they fail', async () => {
    server.use(
      http.get(`${API}/listings`, () => HttpResponse.json({ code: 'SERVER_ERROR' }, { status: 500 }), { once: true }),
    )
    renderWithProviders(routes)

    expect(await screen.findByLabelText('Loading recent listings')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('explains how a trade works without invented numbers', async () => {
    const { container } = renderWithProviders(routes)

    expect(await screen.findByRole('heading', { name: 'How a trade works' })).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/\d[\d,]*\+? (users|members|trades|sellers|items sold)/i)
  })
})
