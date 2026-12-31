import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { listingKeys } from '@/features/listings/api'
import { fetchOffers, offerKeys } from '@/features/offers/api'
import { ownListingKeys } from '@/features/selling/api'
import { toMyReviews } from '@/features/transactions/my-reviews-dto'
import { needsOffer, toTransaction } from '@/features/transactions/transaction-dto'
import { apiClient, idempotencyHeaders } from '@/lib/api/client'
import { unwrap, unwrapUnknown } from '@/lib/api/envelope'
import type { TransactionDetailDto, TransactionReviewDto } from '@/lib/api/generated/types.gen'
import { useSessionStore } from '@/stores/session'
import type { CancelReason, DisputeCategory, Offer, Transaction } from '@/types/api'

/** Member data: signing out removes these with everything else that isn't public. */
export const transactionKeys = {
  all: ['transactions'] as const,
  list: () => ['transactions', 'list'] as const,
  one: (id: string) => ['transactions', 'one', id] as const,
  reviews: ['my-reviews'] as const,
}

/** The other person can confirm, propose or report at any time, so open screens poll (PRD §7.3). */
export const TRANSACTION_POLL_MS = 30_000

type Wrapped<T> = { success: boolean; data: T; request_id: string }

/** The detail doesn't say which side the reader is on; the signed-in member does. */
const viewerId = () => useSessionStore.getState().userId

/** The member's offers, read only when a deal's terms can't come from its own snapshot. */
async function offersIfNeeded(details: TransactionDetailDto[], signal?: AbortSignal): Promise<Offer[]> {
  return details.some(needsOffer) ? fetchOffers(signal).catch(() => []) : []
}

const offerOf = (offers: Offer[], detail: TransactionDetailDto) =>
  offers.find((o) => o.id === detail.offerId || o.transactionId === detail.id)

/** Deals the member is part of, newest change first. */
export async function fetchTransactions(signal?: AbortSignal): Promise<Transaction[]> {
  const details = await apiClient.get<Wrapped<TransactionDetailDto[]>>('/transactions', { signal }).then(unwrap)
  const offers = await offersIfNeeded(details, signal)
  return details.map((detail) => toTransaction(detail, { viewerId: viewerId(), offer: offerOf(offers, detail) }))
}

export function useTransactions() {
  return useQuery({
    queryKey: transactionKeys.list(),
    queryFn: ({ signal }) => fetchTransactions(signal),
    refetchInterval: TRANSACTION_POLL_MS,
  })
}

/** One deal and, once it's completed, its reviews. */
export async function fetchTransaction(id: string, signal?: AbortSignal): Promise<Transaction> {
  const path = `/transactions/${encodeURIComponent(id)}`
  const detail = await apiClient.get<Wrapped<TransactionDetailDto>>(path, { signal }).then(unwrap)
  const [offers, reviews] = await Promise.all([
    offersIfNeeded([detail], signal),
    detail.status === 'COMPLETED'
      ? apiClient.get<Wrapped<TransactionReviewDto[]>>(`${path}/reviews`, { signal }).then(unwrap)
      : undefined,
  ])
  return toTransaction(detail, { viewerId: viewerId(), offer: offerOf(offers, detail), reviews })
}

export function useTransaction(id: string) {
  return useQuery({
    queryKey: transactionKeys.one(id),
    queryFn: ({ signal }) => fetchTransaction(id, signal),
    refetchInterval: TRANSACTION_POLL_MS,
    refetchOnWindowFocus: 'always',
  })
}

/** Reviews given and received (`GET /me/reviews`), named from the member's deals (`GET /transactions`). */
export function useMyReviews() {
  return useQuery({
    queryKey: transactionKeys.reviews,
    queryFn: async ({ signal }) => {
      const [reviews, deals] = await Promise.all([
        apiClient.get<unknown>('/me/reviews', { signal }).then(unwrapUnknown),
        apiClient.get<Wrapped<TransactionDetailDto[]>>('/transactions', { signal }).then(unwrap),
      ])
      return toMyReviews(reviews, deals)
    },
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
 * refused (409) instead of overwriting a newer state.
 */
function send(tx: Transaction, action: TransactionAction, idempotencyKey: string) {
  const base = `/transactions/${encodeURIComponent(tx.id)}`
  const config = { headers: idempotencyHeaders(idempotencyKey) }
  const expectedVersion = tx.version
  switch (action.kind) {
    case 'meeting':
      return apiClient.post(
        `${base}/meeting`,
        { place: action.place, time: action.time, ...noteOf(action.note), expectedVersion },
        config,
      )
    case 'agree-meeting':
      return apiClient.post(`${base}/meeting/agree`, { expectedVersion }, config)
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
