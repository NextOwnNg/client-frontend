import { describe, expect, it } from 'vitest'
import { toFeedComment, toFeedPage, toFeedPost } from '@/features/feed/feed-dto'
import type { FeedCommentDto, FeedPostDto, PublicListingSummaryDto } from '@/lib/api/generated/types.gen'

/** The generator types nullable strings as objects; on the wire they're strings or null. */
const str = (value: string | null) => value as unknown as { [key: string]: unknown }

const listing: PublicListingSummaryDto = {
  id: 'l-1',
  slug: 'iphone-12',
  title: 'iPhone 12',
  categoryId: 'phones',
  condition: 'GOOD',
  defectSummary: 'Small marks',
  acceptedModes: ['CASH'],
  askingKobo: 32_000_000,
  areaName: 'Central Umuahia',
  status: 'ACTIVE',
  publishedAt: '2026-12-28T12:00:00.000Z',
  listedOnBehalfOfOwner: false,
  cover: { url: '/brand/og-default.png', alt: 'iPhone 12', width: 1200, height: 630 },
}

const author = { id: 'member-1', displayName: str('Ada'), emailConfirmed: true, areaName: str('Central Aba') }

const post: FeedPostDto = {
  id: 'post-1',
  author,
  caption: 'Still in great condition.',
  listing,
  commentCount: 3,
  createdAt: '2026-12-28T12:00:00.000Z',
  removed: false,
}

describe('feed posts from the server', () => {
  it('reads the author, caption and listing as they are now', () => {
    expect(toFeedPost(post)).toEqual({
      id: 'post-1',
      author: { id: 'member-1', displayName: 'Ada', emailConfirmed: true, areaName: 'Central Aba' },
      caption: 'Still in great condition.',
      listing: expect.objectContaining({
        id: 'l-1',
        title: 'iPhone 12',
        cover: expect.objectContaining({ url: '' }) as unknown,
      }) as unknown,
      commentCount: 3,
      createdAt: '2026-12-28T12:00:00.000Z',
      removed: false,
    })
  })

  it('keeps a removed post’s place without its listing', () => {
    expect(toFeedPost({ ...post, caption: '', listing: null, removed: true })).toMatchObject({
      listing: null,
      removed: true,
    })
    const { removed: _removed, listing: _listing, ...bare } = post
    expect(toFeedPost(bare)).toMatchObject({ listing: null, removed: false })
  })

  it('reads an author without an area, and a photo if one is sent', () => {
    const noArea = { ...post, author: { ...author, areaName: null, avatarUrl: 'https://media.example/a.webp' } }

    expect(toFeedPost(noArea).author).toEqual({
      id: 'member-1',
      displayName: 'Ada',
      emailConfirmed: true,
      areaName: null,
      avatarUrl: 'https://media.example/a.webp',
    })
  })
})

describe('feed comments from the server', () => {
  const comment: FeedCommentDto = {
    id: 'comment-2',
    author,
    body: 'Is this still available?',
    removed: false,
    createdAt: '2026-12-28T12:00:00.000Z',
    parentId: str('comment-1'),
  }

  it('marks a reply with the comment it answers', () => {
    expect(toFeedComment(comment)).toMatchObject({
      id: 'comment-2',
      parentId: 'comment-1',
      body: 'Is this still available?',
    })
    expect(toFeedComment({ ...comment, parentId: null }).parentId).toBeNull()
    const { parentId: _parentId, ...top } = comment
    expect(toFeedComment(top).parentId).toBeNull()
  })
})

describe('feed pages', () => {
  it('reads a page with its next cursor, as staging sends it', () => {
    expect(toFeedPage({ items: [post], nextCursor: 'c2', total: 9 })).toEqual({
      items: [toFeedPost(post)],
      nextCursor: 'c2',
      total: 9,
    })
  })

  it('reads a bare list, as the document describes it, as one page with no more to load', () => {
    expect(toFeedPage([post])).toEqual({ items: [toFeedPost(post)], nextCursor: null })
  })

  it('reads anything else as an empty last page', () => {
    expect(toFeedPage({ posts: [] })).toEqual({ items: [], nextCursor: null })
  })
})
