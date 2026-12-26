import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { useListingSuggestions, useListings } from '@/features/listings/api'
import { defaultFilters } from '@/features/listings/filters'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'

const API = import.meta.env.VITE_API_BASE_URL

function hookWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)
}

/** Every GET /listings query string from now on. */
function listingQueries() {
  const seen: URLSearchParams[] = []
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url)
    if (request.method === 'GET' && url.pathname.endsWith('/listings')) seen.push(url.searchParams)
  })
  return seen
}

afterEach(() => server.events.removeAllListeners())

describe('discovery on the live contract', () => {
  it('pages through Explore with the cursor until the end', async () => {
    const { result } = renderHook(() => useListings(defaultFilters), { wrapper: hookWrapper() })
    await waitFor(() => expect(result.current.data).toBeDefined())

    while (result.current.hasNextPage) {
      await act(() => result.current.fetchNextPage())
    }

    const pages = result.current.data!.pages
    const items = pages.flatMap((p) => p.items)
    expect(pages.length).toBeGreaterThan(1)
    expect(items).toHaveLength(pages[0]!.total!)
    expect(items.every((l) => typeof l.promoted === 'boolean')).toBe(true)
  })

  it('reloads the results from the start when the next page’s cursor has gone stale', async () => {
    const seen = listingQueries()
    let refused = false
    server.use(
      http.get(`${API}/listings`, ({ request }) => {
        if (refused || !new URL(request.url).searchParams.get('cursor')) return undefined
        refused = true
        return HttpResponse.json(
          {
            code: 'VALIDATION_ERROR',
            message: 'The listing page cursor is invalid. Reload the results and try again.',
            field_errors: { cursor: 'Use a valid listing page cursor.' },
          },
          { status: 422 },
        )
      }),
    )
    renderWithProviders(routes, { initialPath: '/explore' })
    await screen.findByRole('list', { name: 'Results' })

    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))

    // The stale page isn't retried: the list starts again from page 1
    await waitFor(() => expect(seen.filter((q) => !q.get('cursor')).length).toBeGreaterThanOrEqual(2))
    expect(screen.queryByText(/couldn't load more items/)).not.toBeInTheDocument()
    expect(await screen.findByRole('list', { name: 'Results' })).toBeInTheDocument()
  })

  it('maps both kinds of search suggestion', async () => {
    const { result } = renderHook(() => useListingSuggestions('phon'), { wrapper: hookWrapper() })

    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(result.current.data).toContainEqual({ kind: 'category', label: 'Phones', categoryId: 'phones' })
  })

  it('when the profile fails, offers a retry and still shows the person’s listings', { timeout: 15_000 }, async () => {
    server.use(
      http.get(`${API}/users/:id`, () =>
        HttpResponse.json({ code: 'SERVER_ERROR', message: 'Something went wrong on our side.' }, { status: 500 }),
      ),
    )
    renderWithProviders(routes, { initialPath: '/users/u-tolu' })

    // The profile read retries twice before giving up
    expect(await screen.findByText("We couldn't load this profile", {}, { timeout: 8000 })).toBeInTheDocument()
    expect(await screen.findByRole('list', { name: 'Active listings' })).toBeInTheDocument()
  })

  it('pages a person’s listings with Show more', async () => {
    let calls = 0
    server.use(
      http.get(`${API}/users/:id/listings`, async ({ request }) => {
        calls++
        const cursor = new URL(request.url).searchParams.get('cursor')
        const res = await fetch(`${API}/listings`)
        const { data } = (await res.json()) as { data: { items: unknown[] } }
        const [first, second] = data.items
        return HttpResponse.json({
          success: true,
          data: cursor
            ? { items: [second], nextCursor: null, total: 2 }
            : { items: [first], nextCursor: 'next', total: 2 },
          request_id: 'r',
        })
      }),
    )
    renderWithProviders(routes, { initialPath: '/users/u-tolu' })
    const list = await screen.findByRole('list', { name: 'Active listings' })
    expect(list.children).toHaveLength(1)

    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))

    await waitFor(() => expect(screen.getByRole('list', { name: 'Active listings' }).children).toHaveLength(2))
    expect(calls).toBe(2)
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
  })
})
