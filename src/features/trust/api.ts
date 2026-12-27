import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { fetchPublicProfile, meKey } from '@/features/account/api'
import { fetchListing } from '@/features/listings/api'
import { fetchOffer } from '@/features/offers/api'
import { fetchTransaction } from '@/features/transactions/api'
import { reportGoesToMock, toReceipt, toReportBody } from '@/features/trust/report-contract'
import { ApiError } from '@/lib/api/api-error'
import { apiClient } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type { ReportResponseDto } from '@/lib/api/generated/types.gen'
import { useSessionStore } from '@/stores/session'
import type {
  Appeal,
  BlockedPerson,
  Me,
  CaseReport,
  NewReport,
  ReportReasonCode,
  ReportTarget,
  ReportTargetType,
} from '@/types/api'

/** Member data: signing out removes these with everything else that isn't public. */
export const trustKeys = {
  all: ['trust'] as const,
  target: (type: string, id: string) => ['trust', 'target', type, id] as const,
  reports: ['trust', 'reports'] as const,
  reasons: ['trust', 'reasons'] as const,
  blocks: ['trust', 'blocks'] as const,
}

/** Why someone can report, from the server (`GET /reports/reason-codes`, public). Rarely changes. */
export function useReportReasons() {
  return useQuery({
    queryKey: trustKeys.reasons,
    queryFn: ({ signal }) =>
      apiClient.get<{ data: ReportReasonCode[] }>('/reports/reason-codes', { signal }).then(unwrap),
    staleTime: 60 * 60_000,
  })
}

const KNOWN_TARGETS: ReportTargetType[] = ['listing', 'post', 'comment', 'conversation', 'offer', 'user', 'transaction']

/**
 * What a report is about, and who'd be blocked with it. The server has no endpoint for this, so each target is
 * read from its own API; feed posts, comments and conversations exist only on the mock, which names them.
 */
async function fetchReportTarget(
  queryClient: QueryClient,
  type: ReportTargetType,
  id: string,
  signal?: AbortSignal,
): Promise<ReportTarget> {
  switch (type) {
    case 'listing': {
      const listing = await fetchListing(queryClient, id, signal)
      const { id: sellerId, displayName } = listing.seller
      return { type, id: listing.id, label: listing.title, author: { id: sellerId, displayName } }
    }
    case 'user': {
      const person = await fetchPublicProfile(id, signal)
      return {
        type,
        id: person.id,
        label: person.displayName,
        author: { id: person.id, displayName: person.displayName },
      }
    }
    case 'offer': {
      const offer = await fetchOffer(id, signal)
      const { id: otherId, displayName } = offer.viewerRole === 'offerer' ? offer.owner : offer.offerer
      return { type, id: offer.id, label: `An offer on “${offer.listing.title}”`, author: { id: otherId, displayName } }
    }
    case 'transaction': {
      const tx = await fetchTransaction(id, signal)
      const { id: otherId, displayName } = tx.viewerRole === 'offerer' ? tx.owner : tx.offerer
      return {
        type,
        id: tx.id,
        label: `Deal for “${tx.agreement.listingItem.title}”`,
        author: { id: otherId, displayName },
      }
    }
    default:
      return apiClient
        .get<ReportTarget>(`/reports/target/${type}/${encodeURIComponent(id)}`, { signal })
        .then((r) => r.data)
  }
}

/** What a report page is about (FE-TRU-01). A removed, private or unknown target comes back as 404. */
export function useReportTarget(type: string, id: string) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: trustKeys.target(type, id),
    queryFn: ({ signal }) => {
      if (!KNOWN_TARGETS.includes(type as ReportTargetType)) {
        return Promise.reject(
          new ApiError({ kind: 'http', status: 404, code: 'NOT_FOUND', message: 'Nothing to report' }),
        )
      }
      return fetchReportTarget(queryClient, type as ReportTargetType, id, signal)
    },
    retry: false,
  })
}

export function useSendReport() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (report: NewReport) =>
      apiClient
        .post<{ data: ReportResponseDto }>(
          '/reports',
          toReportBody(report, { toMock: reportGoesToMock(report.targetType) }),
        )
        .then((r) => toReceipt(unwrap(r))),
    onSuccess: (_receipt, report) => {
      void queryClient.invalidateQueries({ queryKey: trustKeys.reports })
      if (report.alsoBlock) invalidateBlocked(queryClient)
    },
  })
}

/** FE-TRU-03: the member's own cases, status only. */
export function useMyReports() {
  return useQuery({
    queryKey: trustKeys.reports,
    queryFn: ({ signal }) => apiClient.get<CaseReport[]>('/me/reports', { signal }).then((r) => r.data),
  })
}

export function useBlockedPeople() {
  const member = useSessionStore((s) => s.status === 'member')
  return useQuery({
    queryKey: trustKeys.blocks,
    queryFn: ({ signal }) => apiClient.get<BlockedPerson[]>('/me/blocks', { signal }).then((r) => r.data),
    enabled: member,
  })
}

export function useIsBlocked(userId: string) {
  return useBlockedPeople().data?.some((p) => p.id === userId) ?? false
}

/** Blocking changes chats, offers, the feed and listing pages, so each refetches (ruling R7-4). */
function invalidateBlocked(queryClient: ReturnType<typeof useQueryClient>) {
  for (const key of [trustKeys.blocks, ['conversations'], ['feed'], ['listings'], ['offers']]) {
    void queryClient.invalidateQueries({ queryKey: key })
  }
}

export function useSetBlocked() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, blocked }: { userId: string; blocked: boolean }) =>
      blocked ? apiClient.put(`/me/blocks/${userId}`) : apiClient.delete(`/me/blocks/${userId}`),
    onSuccess: () => invalidateBlocked(queryClient),
  })
}

/** Ruling R7-5: a restricted member asks for a review; `/me` then carries the appeal. */
export function useSendAppeal() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (message: string) => apiClient.post<Appeal>('/me/appeal', { message }).then((r) => r.data),
    // Shown at once; the refetch confirms it (and picks up an appeal made elsewhere after a 409)
    onSuccess: (appeal) => queryClient.setQueryData<Me | null>(meKey, (me) => me && { ...me, appeal }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: meKey }),
  })
}
