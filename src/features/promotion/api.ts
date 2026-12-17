import { useInfiniteQuery, useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { NavigateFunction } from 'react-router'
import { listingKeys } from '@/features/listings/api'
import { defaultFilters, toApiParams, type ListingFilters } from '@/features/listings/filters'
import { ownListingKeys } from '@/features/selling/api'
import { apiClient } from '@/lib/api/client'
import type { ListingSummary, Paginated, PromotionReceipt } from '@/types/api'

export const promotionKeys = {
  one: (id: string) => ['promotions', id] as const,
}

/** The provider may confirm payment a little after the seller comes back: keep checking this long. */
export const PAYMENT_CHECK_MS = 30_000
const PAYMENT_POLL_MS = 2_000

export function useStartPromotion() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ listingId, packageId }: { listingId: string; packageId: string }) =>
      apiClient
        .post<{ promotionId: string; checkoutUrl: string }>(`/listings/${listingId}/promotion`, { packageId })
        .then((r) => r.data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ownListingKeys.all }),
  })
}

/** Our own pages go through the router; a provider's hosted checkout is a full page load. */
export function goToCheckout(url: string, navigate: NavigateFunction) {
  if (url.startsWith('/') && !url.startsWith('//')) void navigate(url)
  else window.location.assign(url)
}

/**
 * The seller's promotion, checked every 2 s while payment is unconfirmed, for up to 30 s from opening.
 * `checking` stays true until then, so the page never calls an unconfirmed payment unfinished too early.
 */
export function usePromotion(id: string) {
  const [windowOpen, setWindowOpen] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setWindowOpen(false), PAYMENT_CHECK_MS)
    return () => clearTimeout(timer)
  }, [id])

  const query = useQuery({
    queryKey: promotionKeys.one(id),
    queryFn: ({ signal }) => apiClient.get<PromotionReceipt>(`/promotions/${id}`, { signal }).then((r) => r.data),
    refetchInterval: (q) => (windowOpen && q.state.data?.status === 'awaiting_payment' ? PAYMENT_POLL_MS : false),
  })
  const checking = query.isPending || (windowOpen && query.data?.status === 'awaiting_payment')
  return { ...query, checking }
}

/**
 * The first page of promoted listings, for the Feed's sponsored cards and Explore's Promoted row, trimmed to
 * `limit` here (the contract has no limit parameter). Extra, never blocking: callers show nothing while it
 * loads or if it fails.
 */
export function usePromotedListings(filters: ListingFilters = defaultFilters, { limit }: { limit?: number } = {}) {
  return useQuery({
    queryKey: [...listingKeys.all, 'promoted', filters] as const,
    queryFn: ({ signal }) =>
      apiClient
        .get<Paginated<ListingSummary>>('/listings/promoted', { params: toApiParams(filters), signal })
        .then((r) => r.data.items),
    select: (items) => (limit === undefined ? items : items.slice(0, limit)),
  })
}

/** Every promoted listing matching the filters, page by page, for `/promoted`. */
export function usePromotedListingsPaged(filters: ListingFilters) {
  return useInfiniteQuery({
    queryKey: [...listingKeys.all, 'promoted', 'paged', filters] as const,
    queryFn: ({ pageParam, signal }) =>
      apiClient
        .get<Paginated<ListingSummary>>('/listings/promoted', {
          params: { ...toApiParams(filters), cursor: pageParam ?? undefined },
          signal,
        })
        .then((r) => r.data),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  })
}
