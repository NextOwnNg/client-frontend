import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { fetchPublicProfile, meKey } from '@/features/account/api'
import { fetchComments, fetchPost } from '@/features/feed/api'
import { fetchListing } from '@/features/listings/api'
import { fetchOffer } from '@/features/offers/api'
import { fetchTransaction } from '@/features/transactions/api'
import { toBlockedPeople } from '@/features/trust/block-dto'
import { toReceipt, toReportBody } from '@/features/trust/report-contract'
import { ApiError } from '@/lib/api/api-error'
import { apiClient } from '@/lib/api/client'
import { unwrap, unwrapUnknown } from '@/lib/api/envelope'
import type { ReportResponseDto } from '@/lib/api/generated/types.gen'
import { useSessionStore } from '@/stores/session'
import type {
  Appeal,
  Me,
  CaseReport,
  NewReport,
  ReportReceipt,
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

const nothingToReport = () =>
  new ApiError({ kind: 'http', status: 404, code: 'NOT_FOUND', message: 'Nothing to report' })

/**
 * What a report is about, and who'd be blocked with it. The server has no endpoint for this, so each target is
 * read from its own API. A comment is found among its post's comments (`postId`), and is sent as that post;
 * only old conversation links ask the mock.
 */
async function fetchReportTarget(
  queryClient: QueryClient,
  type: ReportTargetType,
  id: string,
  postId: string | null,
  signal?: AbortSignal,
): Promise<ReportTarget> {
  switch (type) {
    case 'post': {
      const post = await fetchPost(id, signal)
      if (post.removed || !post.listing) throw nothingToReport()
      const { id: authorId, displayName } = post.author
      return {
        type,
        id: post.id,
        label: `A post about “${post.listing.title}”`,
        author: { id: authorId, displayName },
        sendAs: { targetType: 'feed', targetId: post.id },
      }
    }
    case 'comment': {
      if (!postId) throw nothingToReport()
      const [post, comments] = await Promise.all([fetchPost(postId, signal), fetchComments(postId, signal)])
      const comment = comments.find((c) => c.id === id)
      if (!comment || comment.removed || post.removed || !post.listing) throw nothingToReport()
      const { id: authorId, displayName } = comment.author
      return {
        type,
        id: comment.id,
        label: `A comment on “${post.listing.title}”`,
        author: { id: authorId, displayName },
        sendAs: { targetType: 'feed', targetId: post.id, quote: comment.body },
      }
    }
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

/**
 * What a report page is about (FE-TRU-01). A removed, private or unknown target comes back as 404. A comment
 * needs its post (`/report/comment/:id?post=`).
 */
export function useReportTarget(type: string, id: string, postId: string | null = null) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: [...trustKeys.target(type, id), postId],
    queryFn: ({ signal }) => {
      if (!KNOWN_TARGETS.includes(type as ReportTargetType)) return Promise.reject(nothingToReport())
      return fetchReportTarget(queryClient, type as ReportTargetType, id, postId, signal)
    },
    retry: false,
  })
}

/**
 * Sends the report, then blocks if asked (its own request). A block that fails doesn't undo the report: the
 * result says whether the block went through.
 */
export function useSendReport() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (report: NewReport): Promise<{ receipt: ReportReceipt; blocked: boolean }> => {
      const receipt = toReceipt(
        unwrap(await apiClient.post<{ data: ReportResponseDto }>('/reports', toReportBody(report))),
      )
      if (!report.blockUserId) return { receipt, blocked: false }
      const blocked = await apiClient.put(`/me/blocks/${encodeURIComponent(report.blockUserId)}`).then(
        () => true,
        () => false,
      )
      return { receipt, blocked }
    },
    onSuccess: ({ blocked }) => {
      void queryClient.invalidateQueries({ queryKey: trustKeys.reports })
      if (blocked) invalidateBlocked(queryClient)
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
    queryFn: ({ signal }) =>
      apiClient.get<unknown>('/me/blocks', { signal }).then((r) => toBlockedPeople(unwrapUnknown(r))),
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
    // No response body either way: the list is reread
    mutationFn: ({ userId, blocked }: { userId: string; blocked: boolean }) => {
      const path = `/me/blocks/${encodeURIComponent(userId)}`
      return blocked ? apiClient.put(path) : apiClient.delete(path)
    },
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
