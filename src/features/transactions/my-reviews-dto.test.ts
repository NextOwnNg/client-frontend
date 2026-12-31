import { describe, expect, it } from 'vitest'
import { toMyReviews } from '@/features/transactions/my-reviews-dto'
import type { TransactionDetailDto } from '@/lib/api/generated/types.gen'

const deal = {
  id: 't1',
  listing: { id: 'l1', title: 'PS4 · 500GB', slug: 'ps4-l1' },
  offerer: { id: 'u-buyer', displayName: 'Ada' },
  owner: { id: 'u-owner', displayName: 'Tolu' },
} as unknown as TransactionDetailDto

const review = (fields: Record<string, unknown> = {}) => ({
  id: 'r1',
  transactionId: 't1',
  reviewerId: 'u-buyer',
  reviewedUserId: 'u-owner',
  rating: 5,
  note: 'Smooth exchange.',
  status: 'PUBLISHED',
  createdAt: '2026-12-30T10:00:00.000Z',
  ...fields,
})

describe('toMyReviews', () => {
  it('names the people and the item from the deal each review is about', () => {
    expect(toMyReviews({ given: [], received: [review()] }, [deal])).toEqual({
      given: [],
      received: [
        {
          rating: 5,
          note: 'Smooth exchange.',
          authorId: 'u-buyer',
          subjectId: 'u-owner',
          createdAt: '2026-12-30T10:00:00.000Z',
          transactionId: 't1',
          authorName: 'Ada',
          subjectName: 'Tolu',
          itemTitle: 'PS4 · 500GB',
        },
      ],
    })
  })

  it('keeps a review whose deal isn’t listed, without names or the item', () => {
    const [kept] = toMyReviews({ given: [review({ transactionId: 't-old', note: null })], received: [] }, [deal]).given

    expect(kept).toEqual({
      rating: 5,
      authorId: 'u-buyer',
      subjectId: 'u-owner',
      createdAt: '2026-12-30T10:00:00.000Z',
      transactionId: 't-old',
    })
  })

  it('skips items it can’t read, and reads anything else as no reviews', () => {
    expect(toMyReviews({ given: [{ id: 1 }, review({ rating: 'five' })], received: [] }, [deal]).given).toEqual([])
    expect(toMyReviews([review()], [deal])).toEqual({ given: [], received: [] })
    expect(toMyReviews(null, [])).toEqual({ given: [], received: [] })
  })
})
