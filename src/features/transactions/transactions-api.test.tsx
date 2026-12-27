import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchTransaction, useTransactionMutation, useTransactions } from '@/features/transactions/api'
import { rememberConfirmed, withOwnConfirmation } from '@/features/transactions/confirmed-here'
import { isNotFound } from '@/lib/api/error-checks'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { server } from '@/test/msw/server'
import type { Transaction } from '@/types/api'

const API = import.meta.env.VITE_API_BASE_URL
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

describe('deals joined from the summary, the offer and the reviews', () => {
  it('reads a deal with its terms and people from the accepted offer, and its version', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const tx = await fetchTransaction(XBOX)

    expect(tx).toMatchObject({ id: XBOX, status: 'AWAITING_HANDOVER', version: 1, viewerRole: 'offerer' })
    expect(tx.agreement.listingItem.title).toBeTruthy()
    expect(tx.owner.displayName).toBeTruthy()
  })

  it('reads a completed deal’s reviews, so the reader can review once', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const tx = await fetchTransaction(IPAD)

    expect(tx.status).toBe('COMPLETED')
    expect(tx.review.eligible).toBe(true)
    expect(tx.review.mine).toBeUndefined()
  })

  it('treats a deal whose offer can’t be found as not found', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    server.use(http.get(`${API}/offers`, () => HttpResponse.json({ success: true, data: [], request_id: 'r' })))

    const error = await fetchTransaction(XBOX).catch((e: unknown) => e)
    expect(isNotFound(error)).toBe(true)
  })

  it('lists deals joined to their offers, leaving out any without one', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { result } = renderHook(() => useTransactions(), { wrapper: wrapper() })

    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(result.current.data!.map((t) => t.id)).toEqual(expect.arrayContaining([XBOX, IPAD]))
    expect(result.current.data!.every((t) => t.agreement.listingItem.title)).toBe(true)
  })

  it('confirms with the live body and the deal’s version, then reads the deal again', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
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
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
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

describe('the member’s own confirmation, remembered on this device', () => {
  const live = {
    id: 't-live',
    status: 'AWAITING_HANDOVER',
    viewerRole: 'owner',
    confirmations: { offerer: null, owner: null },
  } as Transaction

  it('shows the member’s confirmation made here while the server doesn’t report it', () => {
    expect(withOwnConfirmation(live).confirmations.owner).toBeNull()
    rememberConfirmed(live, '2026-12-27T10:00:00.000Z')
    expect(withOwnConfirmation(live).confirmations).toEqual({ offerer: null, owner: '2026-12-27T10:00:00.000Z' })
  })

  it('never overrides a confirmation the response carries', () => {
    const other = { ...live, id: 't-live-2' }
    rememberConfirmed(other, '2026-12-27T10:00:00.000Z')
    const reported = { ...other, confirmations: { offerer: null, owner: '2026-12-26T09:00:00.000Z' } }
    expect(withOwnConfirmation(reported).confirmations.owner).toBe('2026-12-26T09:00:00.000Z')
  })
})
