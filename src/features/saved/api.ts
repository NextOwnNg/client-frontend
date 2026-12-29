import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toListingSummary } from '@/features/listings/listing-dto'
import { apiClient } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type { PublicListingSummaryDto, SavedIdsDto } from '@/lib/api/generated/types.gen'
import { useSessionStore } from '@/stores/session'
import type { ListingSummary, SavedIds, SavedKind } from '@/types/api'

/** Member data: signing out removes these with everything else that isn't public. */
export const savedKeys = {
  all: ['saved'] as const,
  ids: ['saved', 'ids'] as const,
  listings: ['saved', 'listings'] as const,
  posts: ['saved', 'posts'] as const,
}

const bucket = (kind: SavedKind) => (kind === 'listing' ? 'listings' : 'posts')

const fetchSavedIds = (signal?: AbortSignal): Promise<SavedIds> =>
  apiClient.get<{ data: SavedIdsDto }>('/saved/ids', { signal }).then(unwrap)

/** What the member has saved, for every Save toggle on screen. Guests have nothing saved. */
export function useSavedIds() {
  const member = useSessionStore((s) => s.status === 'member')
  return useQuery({
    queryKey: savedKeys.ids,
    queryFn: ({ signal }) => fetchSavedIds(signal),
    enabled: member,
  })
}

export function useIsSaved(kind: SavedKind, id: string) {
  return useSavedIds().data?.[bucket(kind)].includes(id) ?? false
}

type Toggle = { kind: SavedKind; id: string; on: boolean }

/**
 * Save or unsave at once, then confirm with the server (FE-SAV-01). If the server says no, the toggle goes
 * back to what it was and the member is told. The server answers with no body, so the ids are read again.
 */
export function useToggleSave() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ kind, id, on }: Toggle) => {
      const path = `/saved/${kind}/${encodeURIComponent(id)}`
      await (on ? apiClient.put(path) : apiClient.delete(path))
    },
    onMutate: async ({ kind, id, on }) => {
      await queryClient.cancelQueries({ queryKey: savedKeys.ids })
      const before = queryClient.getQueryData<SavedIds>(savedKeys.ids)
      const current = before ?? { listings: [], posts: [] }
      const rest = current[bucket(kind)].filter((x) => x !== id)
      queryClient.setQueryData<SavedIds>(savedKeys.ids, { ...current, [bucket(kind)]: on ? [id, ...rest] : rest })
      return { before }
    },
    onError: (_error, { on }, context) => {
      queryClient.setQueryData(savedKeys.ids, context?.before)
      // Loaded on demand, so the listing page doesn't pay for the toast up front
      void import('@heroui/react').then(({ toast }) =>
        toast(on ? 'We couldn’t save that. Try again.' : 'We couldn’t remove that. Try again.'),
      )
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: savedKeys.ids })
      void queryClient.invalidateQueries({ queryKey: savedKeys.listings })
      void queryClient.invalidateQueries({ queryKey: savedKeys.posts })
    },
  })
}

/** A saved listing as it is now; `listing` is null when the server no longer returns it (it's gone). */
export type SavedListing = { id: string; listing: ListingSummary | null }

/**
 * The Listings tab (FE-SAV-01), in saved order from one request (`GET /saved/listings`). A saved id the server
 * doesn't return is shown as unavailable, so it can still be removed.
 */
export function useSavedListings() {
  return useQuery({
    queryKey: savedKeys.listings,
    queryFn: async ({ signal }): Promise<SavedListing[]> => {
      const [ids, listings] = await Promise.all([
        fetchSavedIds(signal),
        apiClient
          .get<{ data: PublicListingSummaryDto[] }>('/saved/listings', { signal })
          .then((r) => unwrap(r).map(toListingSummary)),
      ])
      const byId = new Map(listings.map((l) => [l.id, l]))
      const known = ids.listings.map((id): SavedListing => ({ id, listing: byId.get(id) ?? null }))
      // One saved since the ids were read still shows
      const extra = listings.filter((l) => !ids.listings.includes(l.id)).map((l) => ({ id: l.id, listing: l }))
      return [...known, ...extra]
    },
  })
}
