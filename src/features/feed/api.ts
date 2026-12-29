import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toFeedComment, toFeedPage, toFeedPost } from '@/features/feed/feed-dto'
import { apiClient } from '@/lib/api/client'
import { unwrap, unwrapUnknown } from '@/lib/api/envelope'
import type { FeedCommentDto, FeedPostDto } from '@/lib/api/generated/types.gen'
import type { FeedComment, FeedPost } from '@/types/api'

export const feedKeys = {
  all: ['feed'] as const,
  list: ['feed', 'list'] as const,
  post: (id: string) => ['feed', 'post', id] as const,
  comments: (id: string) => ['feed', 'comments', id] as const,
}

/**
 * The feed, a page at a time (FE-FED-05). Pages are joined here and a post that slipped into a later page
 * (because something new was posted meanwhile) is shown once.
 */
export function useFeed() {
  return useInfiniteQuery({
    queryKey: feedKeys.list,
    // `cursor` only when there is one (the document marks it required; the server doesn't need it)
    queryFn: ({ pageParam, signal }) =>
      apiClient
        .get<unknown>('/feed', { params: pageParam ? { cursor: pageParam } : {}, signal })
        .then((r) => toFeedPage(unwrapUnknown(r))),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    select: (data) => {
      const seen = new Set<string>()
      return data.pages.flatMap((page) =>
        page.items.filter((post) => (seen.has(post.id) ? false : (seen.add(post.id), true))),
      )
    },
  })
}

export const fetchPost = (id: string, signal?: AbortSignal): Promise<FeedPost> =>
  apiClient.get<{ data: FeedPostDto }>(`/feed/${encodeURIComponent(id)}`, { signal }).then((r) => toFeedPost(unwrap(r)))

export const fetchComments = (postId: string, signal?: AbortSignal): Promise<FeedComment[]> =>
  apiClient
    .get<{ data: FeedCommentDto[] }>(`/feed/${encodeURIComponent(postId)}/comments`, { signal })
    .then((r) => unwrap(r).map(toFeedComment))

/** One post, for a link from a notification (`/feed?post=`). */
export function usePost(id: string | null) {
  return useQuery({
    queryKey: feedKeys.post(id ?? ''),
    queryFn: ({ signal }) => fetchPost(id!, signal),
    enabled: Boolean(id),
  })
}

export function useComments(postId: string, enabled: boolean) {
  return useQuery({
    queryKey: feedKeys.comments(postId),
    queryFn: ({ signal }) => fetchComments(postId, signal),
    enabled,
  })
}

export function useAddComment(postId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    // `parentId` makes it a reply; the server files a reply to a reply under the same thread
    mutationFn: (input: { body: string; parentId?: string }) =>
      apiClient
        .post<{ data: FeedCommentDto }>(`/feed/${encodeURIComponent(postId)}/comments`, input)
        .then((r) => toFeedComment(unwrap(r))),
    onSuccess: (comment) => {
      queryClient.setQueryData<FeedComment[]>(feedKeys.comments(postId), (list) => [comment, ...(list ?? [])])
      // The card's comment count
      void queryClient.invalidateQueries({ queryKey: feedKeys.list })
    },
  })
}

export function useSharePost() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { listingId: string; caption: string }) =>
      apiClient.post<{ data: FeedPostDto }>('/feed', input).then((r) => toFeedPost(unwrap(r))),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: feedKeys.list }),
  })
}
