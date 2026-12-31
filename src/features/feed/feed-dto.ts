import { toListingSummary } from '@/features/listings/listing-dto'
import type { FeedAuthorDto, FeedCommentDto, FeedPostDto } from '@/lib/api/generated/types.gen'
import { warnShape } from '@/lib/api/shape-warning'
import type { FeedAuthor, FeedComment, FeedPost, Paginated } from '@/types/api'

/** The generator types the server's nullable strings as objects; on the wire they're strings or null. */
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** A photo isn't in `FeedAuthorDto`; one is read if the server adds it (as it did for sellers). */
function toFeedAuthor(dto: FeedAuthorDto & { avatarUrl?: unknown }): FeedAuthor {
  const avatarUrl = text(dto.avatarUrl)
  return {
    id: dto.id,
    displayName: text(dto.displayName) ?? 'Member',
    emailConfirmed: dto.emailConfirmed,
    areaName: text(dto.areaName),
    ...(avatarUrl && { avatarUrl }),
  }
}

export function toFeedPost(dto: FeedPostDto): FeedPost {
  return {
    id: dto.id,
    author: toFeedAuthor(dto.author),
    caption: dto.caption,
    listing: dto.listing ? toListingSummary(dto.listing) : null,
    commentCount: dto.commentCount,
    createdAt: dto.createdAt,
    removed: dto.removed ?? false,
  }
}

export function toFeedComment(dto: FeedCommentDto): FeedComment {
  return {
    id: dto.id,
    author: toFeedAuthor(dto.author),
    body: dto.body,
    removed: dto.removed,
    createdAt: dto.createdAt,
    parentId: text(dto.parentId),
  }
}

/**
 * `GET /feed`. Staging sends `{ items, nextCursor, total }`; the document says a bare list. A list is one page
 * with nothing more to load, and anything else an empty last page.
 */
export function toFeedPage(raw: unknown): Paginated<FeedPost> {
  if (Array.isArray(raw)) return { items: (raw as FeedPostDto[]).map(toFeedPost), nextCursor: null }
  if (typeof raw === 'object' && raw !== null && Array.isArray((raw as { items?: unknown }).items)) {
    const page = raw as { items: FeedPostDto[]; nextCursor?: unknown; total?: unknown }
    return {
      items: page.items.map(toFeedPost),
      nextCursor: text(page.nextCursor) || null,
      ...(typeof page.total === 'number' && { total: page.total }),
    }
  }
  warnShape('GET /feed', raw)
  return { items: [], nextCursor: null }
}
