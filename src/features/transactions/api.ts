import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { listingKeys } from '@/features/listings/api'
import { fetchOffers, offerKeys } from '@/features/offers/api'
import { ownListingKeys } from '@/features/selling/api'
import { rememberConfirmed, withOwnConfirmation } from '@/features/transactions/confirmed-here'
import { toTransaction, type TransactionExtras } from '@/features/transactions/transaction-dto'
import { ApiError } from '@/lib/api/api-error'
import { apiClient, idempotencyHeaders } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type { TransactionReviewDto, TransactionSummaryDto } from '@/lib/api/generated/types.gen'
import type { CancelReason, DisputeCategory, Offer, ReviewWithContext, Transaction } from '@/types/api'

/** Member data: signing out removes these with everything else that isn't public. */
export const transactionKeys = {
  all: ['transactions'] as const,
  list: () => ['transactions', 'list'] as const,
  one: (id: string) => ['transactions', 'one', id] as const,
  reviews: ['my-reviews'] as const,
}

/** The other person can confirm, propose or report at any time, so open screens poll (PRD §7.3). */
export const TRANSACTION_POLL_MS = 30_000

/** The summary as served: the server's fields, plus what only the mock adds. */
type Summary = TransactionSummaryDto & TransactionExtras
type Wrapped<T> = { success: boolean; data: T; request_id: string }

const offerFor = (offers: Offer[], id: string) => offers.find((o) => o.transactionId === id)

/** Deals the member is part of, each joined to its accepted offer; one without an offer can't be shown. */
export async function fetchTransactions(signal?: AbortSignal): Promise<Transaction[]> {
  const [summaries, offers] = await Promise.all([
    apiClient.get<Wrapped<Summary[]>>('/transactions', { signal }).then(unwrap),
    fetchOffers(signal),
  ])
  return summaries.flatMap((summary) => {
    const offer = offerFor(offers, summary.id)
    return offer ? [withOwnConfirmation(toTransaction(summary, offer))] : []
  })
}

export function useTransactions() {
  return useQuery({
    queryKey: transactionKeys.list(),
    queryFn: ({ signal }) => fetchTransactions(signal),
    refetchInterval: TRANSACTION_POLL_MS,
  })
}

/** One deal: its summary, its accepted offer, and once it's completed, its reviews. */
export async function fetchTransaction(id: string, signal?: AbortSignal): Promise<Transaction> {
  const path = `/transactions/${encodeURIComponent(id)}`
  const [summary, offers] = await Promise.all([
    apiClient.get<Wrapped<Summary>>(path, { signal }).then(unwrap),
    fetchOffers(signal),
  ])
  const offer = offerFor(offers, id)
  if (!offer) {
    throw new ApiError({ kind: 'http', status: 404, code: 'NOT_FOUND', message: 'This deal’s offer wasn’t found.' })
  }
  const reviews =
    summary.status === 'COMPLETED'
      ? await apiClient.get<Wrapped<TransactionReviewDto[]>>(`${path}/reviews`, { signal }).then(unwrap)
      : undefined
  return withOwnConfirmation(toTransaction(summary, offer, reviews))
}

export function useTransaction(id: string) {
  return useQuery({
    queryKey: transactionKeys.one(id),
    queryFn: ({ signal }) => fetchTransaction(id, signal),
    refetchInterval: TRANSACTION_POLL_MS,
    refetchOnWindowFocus: 'always',
  })
}

export function useMyReviews() {
  return useQuery({
    queryKey: transactionKeys.reviews,
    queryFn: ({ signal }) =>
      apiClient
        .get<{ received: ReviewWithContext[]; given: ReviewWithContext[] }>('/me/reviews', { signal })
        .then((r) => r.data),
  })
}

export type TransactionAction =
  | { kind: 'meeting'; place: string; time: string; note: string }
  | { kind: 'agree-meeting' }
  | { kind: 'confirm' }
  | { kind: 'cancel'; reason: CancelReason; note: string }
  | { kind: 'dispute'; category: DisputeCategory; description: string }
  | { kind: 'review'; rating: number; note: string }

/** An optional note: trimmed, and left out when empty. */
const noteOf = (note: string) => (note.trim() ? { note: note.trim() } : {})

/**
 * Sends one change. Everything with a version names it (`expectedVersion`), so a change made on a stale screen is
 * refused (409) instead of overwriting a newer state. Meetings exist only on the mock (a hidden area).
 */
function send(tx: Transaction, action: TransactionAction, idempotencyKey: string) {
  const base = `/transactions/${encodeURIComponent(tx.id)}`
  const config = { headers: idempotencyHeaders(idempotencyKey) }
  const expectedVersion = tx.version
  switch (action.kind) {
    case 'meeting': {
      const { kind: _kind, ...body } = action
      return apiClient.put(`${base}/meeting`, body, config)
    }
    case 'agree-meeting':
      return apiClient.post(`${base}/meeting/agree`, {}, config)
    case 'confirm':
      // The confirm sheet only sends once every statement that applies is ticked
      return apiClient.post(`${base}/confirm`, { inspectedItems: true, cashHandled: true, expectedVersion }, config)
    case 'cancel':
      return apiClient.post(
        `${base}/cancel`,
        { reason: action.reason, ...noteOf(action.note), expectedVersion },
        config,
      )
    case 'dispute':
      return apiClient.post(
        `${base}/dispute`,
        { category: action.category, statement: action.description.trim(), expectedVersion },
        config,
      )
    case 'review':
      return apiClient.post(
        `${base}/reviews`,
        { rating: action.rating, ...noteOf(action.note), expectedVersion },
        config,
      )
  }
}

/** Every change answers with a summary at most, so the whole deal is read again afterwards. */
export function useTransactionMutation(tx: Transaction) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ action, idempotencyKey }: { action: TransactionAction; idempotencyKey: string }) => {
      await send(tx, action, idempotencyKey)
      if (action.kind === 'confirm') rememberConfirmed(tx)
      return fetchTransaction(tx.id)
    },
    onSuccess: (fresh) => {
      queryClient.setQueryData(transactionKeys.one(fresh.id), fresh)
      void queryClient.invalidateQueries({ queryKey: transactionKeys.list() })
      void queryClient.invalidateQueries({ queryKey: transactionKeys.reviews })
      // A deal's end changes listings, offers and the profile's review count
      void queryClient.invalidateQueries({ queryKey: offerKeys.all })
      void queryClient.invalidateQueries({ queryKey: listingKeys.all })
      void queryClient.invalidateQueries({ queryKey: ownListingKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['users'] })
    },
  })
}
