import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { isNotFound, isSignedOut } from '@/lib/api/error-checks'
import { apiClient } from '@/lib/api/client'
import { clearCsrf } from '@/lib/api/csrf'
import { unwrap } from '@/lib/api/envelope'
import type {
  AuthControllerGetMeResponse,
  AuthControllerRequestDeletionResponse,
  AuthControllerUpdateMeResponse,
  PublicUsersControllerGetListingsResponse,
  PublicUsersControllerGetProfileResponse,
} from '@/lib/api/generated/types.gen'
import { useRestartOnStaleCursor } from '@/features/listings/api'
import { toListingPage, toPublicProfile } from '@/features/listings/listing-dto'
import { toMe } from '@/features/account/me-dto'
import { useChallengeStore } from '@/features/account/challenge'
import { applyMe } from '@/stores/session'
import type { Me, MeUpdate } from '@/types/api'

export const meKey = ['me'] as const

/**
 * Who is signed in. The session is an HttpOnly cookie (FE-D-03), so the API is the only source; a guest is
 * `null`. It also brings back the CSRF token after a reload (the interceptor reads its response header).
 * These account hooks load on every page, so they use `apiClient` and the generated types, not the SDK.
 */
export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: ({ signal }) =>
      apiClient
        .get<AuthControllerGetMeResponse>('/me', { signal })
        .then((r) => toMe(unwrap(r)))
        .catch((error: unknown) => {
          if (isSignedOut(error)) return null
          throw error
        }),
    staleTime: 5 * 60_000,
    retry: false,
  })
}

export const accountKeys = {
  profile: (id: string) => ['users', id] as const,
  listings: (id: string) => ['users', id, 'listings'] as const,
}

export function useUpdateMe() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (changes: MeUpdate) =>
      apiClient.patch<AuthControllerUpdateMeResponse>('/me', changes).then((r) => toMe(unwrap(r))),
    onSuccess: (me) => {
      queryClient.setQueryData(meKey, me)
      applyMe(me)
    },
  })
}

/** Signs out and goes home first, so a member-only page never flashes its sign-in redirect. */
export function useLogout() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: () => apiClient.post('/auth/logout'),
    onSuccess: () => {
      clearCsrf()
      void navigate('/', { replace: true })
      forgetMember(queryClient)
    },
  })
}

export function useDeleteRequest() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () =>
      apiClient.post<AuthControllerRequestDeletionResponse>('/me/delete-request').then((r) => unwrap(r)),
    onSuccess: ({ requestedAt }) =>
      queryClient.setQueryData<Me | null>(meKey, (me) => (me ? { ...me, deletionRequestedAt: requestedAt } : me)),
  })
}

export const fetchPublicProfile = (id: string, signal?: AbortSignal) =>
  apiClient
    .get<PublicUsersControllerGetProfileResponse>(`/users/${encodeURIComponent(id)}`, { signal })
    .then((r) => toPublicProfile(unwrap(r)))

export function usePublicProfile(id: string) {
  return useQuery({
    queryKey: accountKeys.profile(id),
    queryFn: ({ signal }) => fetchPublicProfile(id, signal),
    retry: (count, error) => !isNotFound(error) && count < 2,
  })
}

/** A person's active listings, a page at a time (cursor paging, like Explore). */
export function useUserListings(id: string) {
  const queryKey = accountKeys.listings(id)
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      apiClient
        .get<PublicUsersControllerGetListingsResponse>(`/users/${encodeURIComponent(id)}/listings`, {
          params: { cursor: pageParam ?? undefined },
          signal,
        })
        .then((r) => toListingPage(unwrap(r))),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  })
  useRestartOnStaleCursor(query, queryKey)
  return query
}

/** Signs the client out: the session store, and every cached query that belonged to the member. */
export function forgetMember(queryClient: QueryClient) {
  // Public data (listings, config, public profiles) stays cached
  queryClient.removeQueries({
    predicate: (q) => !['listings', 'config', 'users', 'me'].includes(q.queryKey[0] as string),
  })
  queryClient.setQueryData(meKey, null)
  applyMe(null)
  useChallengeStore.getState().clear()
}
