import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { listingKeys } from '@/features/listings/api'
import { toListingBody, toOwnListing } from '@/features/selling/own-listing-dto'
import { apiClient } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type {
  ListingsControllerCreateDraftResponse,
  ListingsControllerGetMineResponse,
  ListingsControllerListMineResponse,
  ListingsControllerPublishDraftResponse,
  MediaControllerUploadResponse,
} from '@/lib/api/generated/types.gen'
import type { ListingInput, MediaRef, OwnListing } from '@/types/api'

/** Every selling write answers with the listing as it is now. */
type OwnListingResponse = ListingsControllerPublishDraftResponse

/** The member's own listings. Not under `me`, so signing out clears them with the rest of the member's data. */
export const ownListingKeys = {
  all: ['own-listings'] as const,
  one: (id: string) => ['own-listings', id] as const,
}

export function useMyListings() {
  return useQuery({
    queryKey: ownListingKeys.all,
    queryFn: ({ signal }) =>
      apiClient
        .get<ListingsControllerListMineResponse>('/me/listings', { signal })
        .then((r) => unwrap(r).map(toOwnListing)),
  })
}

export function useOwnListing(id: string | undefined) {
  return useQuery({
    queryKey: ownListingKeys.one(id ?? 'new'),
    queryFn: ({ signal }) =>
      apiClient
        .get<ListingsControllerGetMineResponse>(`/me/listings/${encodeURIComponent(id ?? '')}`, { signal })
        .then((r) => toOwnListing(unwrap(r))),
    enabled: Boolean(id),
    // The wizard owns the form while it's open; don't overwrite it from a background refetch
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

/** After any change, the owner's lists and the public listing pages are out of date. */
function useSettle() {
  const queryClient = useQueryClient()
  return (listing?: OwnListing) => {
    if (listing) queryClient.setQueryData(ownListingKeys.one(listing.id), listing)
    void queryClient.invalidateQueries({ queryKey: ownListingKeys.all, exact: true })
    void queryClient.invalidateQueries({ queryKey: listingKeys.all })
  }
}

export function useCreateListing() {
  const settle = useSettle()
  return useMutation({
    mutationFn: (input: Partial<ListingInput>) =>
      apiClient
        .post<ListingsControllerCreateDraftResponse>('/listings', toListingBody(input))
        .then((r) => toOwnListing(unwrap(r))),
    onSuccess: settle,
  })
}

export function useSaveListing() {
  const settle = useSettle()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: Partial<ListingInput> }) =>
      apiClient
        .patch<OwnListingResponse>(`/listings/${encodeURIComponent(id)}`, toListingBody(input))
        .then((r) => toOwnListing(unwrap(r))),
    onSuccess: settle,
  })
}

export function useListingAction() {
  const settle = useSettle()
  return useMutation({
    mutationFn: (
      request: { id: string; action: 'publish' | 'close' } | { id: string; action: 'renew'; quickSellHours: number },
    ) =>
      apiClient
        .post<OwnListingResponse>(
          `/listings/${encodeURIComponent(request.id)}/${request.action}`,
          // Renewing needs a Quick Sell length on the live API (RenewListingDto)
          request.action === 'renew' ? { quickSellHours: request.quickSellHours } : undefined,
        )
        .then((r) => toOwnListing(unwrap(r))),
    onSuccess: settle,
  })
}

export function useDiscardDraft() {
  const settle = useSettle()
  return useMutation({
    mutationFn: (id: string) => apiClient.delete(`/listings/${encodeURIComponent(id)}`),
    onSuccess: () => settle(),
  })
}

type PreparedUpload = { blob: Blob; width?: number; height?: number; alt: string }

/** `POST /media` takes the file and its alt text, nothing else (MediaUploadRequestDto). */
export function photoForm(photo: PreparedUpload): FormData {
  const form = new FormData()
  const extension = photo.blob.type === 'image/webp' ? 'webp' : photo.blob.type === 'image/png' ? 'png' : 'jpg'
  form.append('file', photo.blob, `photo.${extension}`)
  form.append('alt', photo.alt)
  return form
}

/** Uploads one prepared photo with progress (PRD §4.4). The server re-encodes it and measures it. */
export function uploadPhoto(
  photo: PreparedUpload,
  { onProgress, signal }: { onProgress: (fraction: number) => void; signal: AbortSignal },
): Promise<MediaRef> {
  return apiClient
    .post<MediaControllerUploadResponse>('/media', photoForm(photo), {
      signal,
      timeout: 60_000,
      onUploadProgress: (e) => e.total && onProgress(e.loaded / e.total),
    })
    .then((r) => unwrap(r))
}
