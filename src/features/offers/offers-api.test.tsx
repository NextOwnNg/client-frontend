import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchOffers, useCreateItem, useMyItems, useOffer, useOfferDecision, useOffers } from '@/features/offers/api'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { server } from '@/test/msw/server'

function wrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)
}

/** Records the next POST's headers and body. */
function nextPost() {
  const seen: { headers?: Headers; body?: Record<string, unknown> } = {}
  server.events.on('request:start', ({ request }) => {
    if (request.method !== 'POST') return
    seen.headers = request.headers
    void request
      .clone()
      .json()
      .then((b: Record<string, unknown>) => (seen.body = b))
  })
  return seen
}

afterEach(() => server.events.removeAllListeners())

describe('offers on the live contract', () => {
  it('reads the inbox and one offer out of the envelope', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const list = renderHook(() => useOffers(), { wrapper: wrapper() })
    const one = renderHook(() => useOffer('o-ps4-counter'), { wrapper: wrapper() })

    await waitFor(() => expect(list.result.current.data).toBeDefined())
    await waitFor(() => expect(one.result.current.data).toBeDefined())
    expect(list.result.current.data!.some((o) => o.id === 'o-ps4-counter')).toBe(true)
    expect(one.result.current.data).toMatchObject({ id: 'o-ps4-counter', viewerRole: 'offerer' })
    expect((await fetchOffers()).length).toBe(list.result.current.data!.length)
  })

  it('reads the member’s swap items out of the envelope', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { result } = renderHook(() => useMyItems(), { wrapper: wrapper() })

    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(result.current.data!.find((i) => i.id === 'l1')).toMatchObject({ source: 'listing' })
  })

  it('creates an offer-only item with photos as id and alt', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const seen = nextPost()
    const { result } = renderHook(() => useCreateItem(), { wrapper: wrapper() })
    const photo = { id: 'm1', url: 'https://x/m1.webp', alt: 'Front', width: 2048, height: 1536 }

    const item = await act(() =>
      result.current.mutateAsync({
        title: 'PS5',
        condition: 'GOOD',
        defects: [],
        noDefects: true,
        repairs: '',
        photos: [photo],
        ownershipConfirmed: true,
      }),
    )

    expect(item).toMatchObject({ title: 'PS5', source: 'offer-only' })
    await waitFor(() => expect(seen.body?.photos).toEqual([{ id: 'm1', alt: 'Front' }]))
  })

  it('sends a decision with its idempotency key and the documented body', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const seen = nextPost()
    const { result } = renderHook(() => useOfferDecision('o-switch-waiting'), { wrapper: wrapper() })

    const offer = await act(() =>
      result.current.mutateAsync({ decision: { action: 'withdraw' }, idempotencyKey: 'withdraw-key-1' }),
    )

    expect(offer.status).toBe('WITHDRAWN')
    await waitFor(() => expect(seen.body).toEqual({}))
    expect(seen.headers?.get('Idempotency-Key')).toBe('withdraw-key-1')
  })
})
