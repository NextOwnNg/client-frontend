import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchTransaction, useTransactionMutation, useTransactions } from '@/features/transactions/api'
import { isNotFound } from '@/lib/api/error-checks'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { server } from '@/test/msw/server'
import { useSessionStore } from '@/stores/session'

const XBOX = 't-o-xbox-accepted'
const IPAD = 't-o-ipad-completed'

function wrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)
}

/** Records every POST's path and body. */
function posts() {
  const seen: { path: string; body: Record<string, unknown> }[] = []
  server.events.on('request:start', ({ request }) => {
    if (request.method !== 'POST') return
    void request
      .clone()
      .json()
      .then((body: Record<string, unknown>) => seen.push({ path: new URL(request.url).pathname, body }))
  })
  return seen
}

afterEach(() => server.events.removeAllListeners())

/** Signs in on the mock and in the session, which tells a deal which side the reader is on. */
function signInAs(id: string) {
  mockAuth.signInAs(id)
  useSessionStore.setState({ status: 'member', userId: id })
}

describe('deals from the transaction detail and their reviews', () => {
  it('reads a deal with its terms and people from the accepted offer, and its version', async () => {
    signInAs(SAMPLE_MEMBER_ID)
    const tx = await fetchTransaction(XBOX)

    expect(tx).toMatchObject({ id: XBOX, status: 'AWAITING_HANDOVER', version: 1, viewerRole: 'offerer' })
    expect(tx.agreement.listingItem.title).toBeTruthy()
    expect(tx.owner.displayName).toBeTruthy()
  })

  it('reads a completed deal’s reviews, so the reader can review once', async () => {
    signInAs(SAMPLE_MEMBER_ID)
    const tx = await fetchTransaction(IPAD)

    expect(tx.status).toBe('COMPLETED')
    expect(tx.review.eligible).toBe(true)
    expect(tx.review.mine).toBeUndefined()
  })

  it('reads the terms from the deal itself, without reading the offers, when its snapshot is there', async () => {
    signInAs(SAMPLE_MEMBER_ID)
    let offersRead = 0
    server.events.on('request:start', ({ request }) => {
      if (new URL(request.url).pathname.endsWith('/offers')) offersRead += 1
    })

    const tx = await fetchTransaction(XBOX)
    expect(tx.agreement.listingItem.title).toBeTruthy()
    expect(offersRead).toBe(0)
  })

  it('reports a deal that isn’t the member’s as not found', async () => {
    signInAs('u-zainab')
    const error = await fetchTransaction(XBOX).catch((e: unknown) => e)
    expect(isNotFound(error)).toBe(true)
  })

  it('lists the member’s deals with their terms', async () => {
    signInAs(SAMPLE_MEMBER_ID)
    const { result } = renderHook(() => useTransactions(), { wrapper: wrapper() })

    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(result.current.data!.map((t) => t.id)).toEqual(expect.arrayContaining([XBOX, IPAD]))
    expect(result.current.data!.every((t) => t.agreement.listingItem.title)).toBe(true)
  })

  it('confirms with the live body and the deal’s version, then reads the deal again', async () => {
    signInAs(SAMPLE_MEMBER_ID)
    const seen = posts()
    const tx = await fetchTransaction(XBOX)
    const { result } = renderHook(() => useTransactionMutation(tx), { wrapper: wrapper() })

    const after = await act(() =>
      result.current.mutateAsync({ action: { kind: 'confirm' }, idempotencyKey: 'confirm-1' }),
    )

    expect(after.version).toBe(2)
    expect(after.confirmations.offerer).toBeTruthy()
    await waitFor(() => expect(seen).toHaveLength(1))
    expect(seen[0]!.path).toMatch(new RegExp(`/transactions/${XBOX}/confirm$`))
    expect(seen[0]!.body).toEqual({ inspectedItems: true, cashHandled: true, expectedVersion: 1 })
  })

  it('posts a review to the deal’s reviews with its version', async () => {
    signInAs(SAMPLE_MEMBER_ID)
    const seen = posts()
    const tx = await fetchTransaction(IPAD)
    const { result } = renderHook(() => useTransactionMutation(tx), { wrapper: wrapper() })

    const after = await act(() =>
      result.current.mutateAsync({ action: { kind: 'review', rating: 5, note: ' On time ' }, idempotencyKey: 'r-1' }),
    )

    expect(after.review.mine).toMatchObject({ rating: 5, note: 'On time' })
    await waitFor(() => expect(seen).toHaveLength(1))
    expect(seen[0]!.path).toMatch(new RegExp(`/transactions/${IPAD}/reviews$`))
    expect(seen[0]!.body).toEqual({ rating: 5, note: 'On time', expectedVersion: tx.version })
  })
})
