import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { listingKeys } from '@/features/listings/api'
import { ownListingKeys } from '@/features/selling/api'
import { toItemBody, toOffer, toSwapItem } from '@/features/offers/offer-dto'
import { apiClient, idempotencyHeaders } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type {
  OffersControllerCreateMyItemResponse,
  OffersControllerGetMineResponse,
  OffersControllerListMineResponse,
  OffersControllerListMyItemsResponse,
} from '@/lib/api/generated/types.gen'
import type { NewOffer, Offer, OfferItemInput, OfferTerms, SwapItem } from '@/types/api'

/** Every offer write answers with the offer as it is now. */
type OfferResponse = OffersControllerGetMineResponse

/** Member data: signing out removes these with everything else that isn't public. */
export const offerKeys = {
  all: ['offers'] as const,
  list: () => ['offers', 'list'] as const,
  one: (id: string) => ['offers', 'one', id] as const,
}
export const myItemsKey = ['my-items'] as const

/** Offers change when the other person acts, so open screens poll (PRD §7.3, FE-OFF-06). */
export const OFFER_POLL_MS = 30_000

/** Every offer the member made or received, most recently changed first. */
export const fetchOffers = (signal?: AbortSignal) =>
  apiClient.get<OffersControllerListMineResponse>('/offers', { signal }).then((r) => unwrap(r).map(toOffer))

export function useOffers() {
  return useQuery({
    queryKey: offerKeys.list(),
    queryFn: ({ signal }) => fetchOffers(signal),
    refetchInterval: OFFER_POLL_MS,
  })
}

export const fetchOffer = (id: string, signal?: AbortSignal) =>
  apiClient.get<OfferResponse>(`/offers/${encodeURIComponent(id)}`, { signal }).then((r) => toOffer(unwrap(r)))

export function useOffer(id: string) {
  return useQuery({
    queryKey: offerKeys.one(id),
    queryFn: ({ signal }) => fetchOffer(id, signal),
    refetchInterval: OFFER_POLL_MS,
    // Every actionable screen rereads on focus (PRD §7.3), even if it was fetched moments ago
    refetchOnWindowFocus: 'always',
  })
}

export function useMyItems() {
  return useQuery({
    queryKey: myItemsKey,
    queryFn: ({ signal }) =>
      apiClient
        .get<OffersControllerListMyItemsResponse>('/me/items', { signal })
        .then((r) => unwrap(r).map(toSwapItem)),
  })
}

export function useCreateItem() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: OfferItemInput) =>
      apiClient
        .post<OffersControllerCreateMyItemResponse>('/me/items', toItemBody(input))
        .then((r) => toSwapItem(unwrap(r))),
    onSuccess: (item) => {
      queryClient.setQueryData<SwapItem[]>(myItemsKey, (items) => (items ? [item, ...items] : [item]))
    },
  })
}

/** After a decision, the offer, the inbox and both listings may have changed. */
/**
 * Puts an offer the server just returned into the cached inbox (replacing its old copy, or first if it's new), so
 * the inbox shows it at once instead of after its next refresh. The refresh still follows and has the last word.
 */
export function upsertOffer(queryClient: QueryClient, offer: Offer) {
  queryClient.setQueryData<Offer[]>(offerKeys.list(), (list) => {
    if (!list) return list
    return list.some((o) => o.id === offer.id) ? list.map((o) => (o.id === offer.id ? offer : o)) : [offer, ...list]
  })
}

/** After any change to an offer: show what the server returned straight away, then refresh everything it touches. */
export function settleOffer(queryClient: QueryClient, offer?: Offer, { inInbox = true } = {}) {
  if (offer) queryClient.setQueryData(offerKeys.one(offer.id), offer)
  if (offer && inInbox) upsertOffer(queryClient, offer)
  void queryClient.invalidateQueries({ queryKey: offerKeys.list() })
  void queryClient.invalidateQueries({ queryKey: myItemsKey })
  void queryClient.invalidateQueries({ queryKey: listingKeys.all })
  void queryClient.invalidateQueries({ queryKey: ownListingKeys.all })
}

/** Sends an offer. The caller makes `idempotencyKey` once per intent and reuses it on retries (PRD §7.4). */
export function useSendOffer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ offer, idempotencyKey }: { offer: NewOffer; idempotencyKey: string }) =>
      apiClient
        .post<OfferResponse>('/offers', offer, { headers: idempotencyHeaders(idempotencyKey) })
        .then((r) => toOffer(unwrap(r))),
    // The composer adds a new offer to the inbox itself, once it knows not to read it as "you already have one"
    onSuccess: (offer) => settleOffer(queryClient, offer, { inInbox: false }),
  })
}

export type OfferDecision =
  | { action: 'accept'; expectedVersionId: string }
  | { action: 'counter'; expectedVersionId: string; terms: OfferTerms }
  | { action: 'decline' | 'withdraw' }

export function useOfferDecision(offerId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ decision, idempotencyKey }: { decision: OfferDecision; idempotencyKey: string }) => {
      const body =
        decision.action === 'counter'
          ? { expectedVersionId: decision.expectedVersionId, ...decision.terms }
          : decision.action === 'accept'
            ? { expectedVersionId: decision.expectedVersionId }
            : {}
      return apiClient
        .post<OfferResponse>(`/offers/${encodeURIComponent(offerId)}/${decision.action}`, body, {
          headers: idempotencyHeaders(idempotencyKey),
        })
        .then((r) => toOffer(unwrap(r)))
    },
    onSuccess: (offer) => settleOffer(queryClient, offer),
  })
}
