import { useQuery } from '@tanstack/react-query'
import { toFeedPost } from '@/features/feed/feed-dto'
import { savedKeys } from '@/features/saved/api'
import { apiClient } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type { FeedPostDto } from '@/lib/api/generated/types.gen'

/** The Posts tab. Apart from the Save toggles' module, so the feed mapper stays off first load. */
export function useSavedPosts() {
  return useQuery({
    queryKey: savedKeys.posts,
    queryFn: ({ signal }) =>
      apiClient.get<{ data: FeedPostDto[] }>('/saved/posts', { signal }).then((r) => unwrap(r).map(toFeedPost)),
  })
}
