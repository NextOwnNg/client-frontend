import { describe, expect, it } from 'vitest'
import {
  toListingDetail,
  toListingPage,
  toListingSummary,
  toPublicProfile,
  toSuggestion,
} from '@/features/listings/listing-dto'
import { setApiModeOverride, setAreaOverrides } from '@/lib/features'
import type { PublicListingDetailDto, PublicUserProfileResponseDto } from '@/lib/api/generated/types.gen'

/** The staging seed listing, as GET /listings/seed-iphone-12-lekki returned it on 2026-12-26. */
const seed: PublicListingDetailDto = {
  id: 'cmxz2c4q5000jsbbf6y0vyoqn',
  slug: 'seed-iphone-12-lekki',
  title: 'iPhone 12',
  categoryId: 'cmxz2bpq80000sbbfjgd9wwhx',
  condition: 'GOOD',
  defectSummary: 'Small marks on the frame',
  acceptedModes: ['CASH', 'SWAP'],
  askingKobo: 32000000,
  areaName: 'Lekki',
  status: 'ACTIVE',
  publishedAt: '2026-12-23T23:39:11.331Z',
  listedOnBehalfOfOwner: false,
  cover: { url: 'https://r2.example/iphone-12.webp?X-Amz-Signature=abc', alt: 'iPhone 12', width: 1200, height: 1600 },
  images: [
    { url: 'https://r2.example/iphone-12.webp?X-Amz-Signature=abc', alt: 'iPhone 12', width: 1200, height: 1600 },
  ],
  description: 'Used iPhone 12 in good condition.',
  defects: ['Small marks on the frame'],
  categoryFields: [{ label: 'Brand', value: 'Apple' }],
  seller: {
    id: 'cmxz2c2xn000hsbbfwqpp8ppr',
    displayName: 'Seed Member',
    emailConfirmed: true,
    reviewCount: 0,
    areaName: 'Lekki',
    memberSince: '2026-12-22T18:54:26.267Z',
  },
}

const profile: PublicUserProfileResponseDto = {
  id: 'u1',
  displayName: 'Ada',
  emailConfirmed: true,
  reviewCount: 3,
  rating: 4.7,
  areaName: 'Garki',
  memberSince: '2026-01-01T00:00:00.000Z',
}

/** Ratings and every other area on the real API, as in hybrid once they flip. */
function ratingsLive() {
  setApiModeOverride('hybrid')
  setAreaOverrides({ ratings: 'live' })
}

describe('listing DTOs', () => {
  it('maps the staging seed listing, not promoted and with no viewer facts', () => {
    const detail = toListingDetail(seed)

    expect(detail).toMatchObject({ slug: 'seed-iphone-12-lekki', askingKobo: 32000000, promoted: false })
    expect(detail.seller).toMatchObject({ displayName: 'Seed Member', reviewCount: 0, areaName: 'Lekki' })
    expect(detail).not.toHaveProperty('viewer')
    expect(detail).not.toHaveProperty('sample')
    // Signed image URLs are kept exactly as given
    expect(detail.cover.url).toBe(seed.cover.url)
  })

  it('maps a summary without detail-only fields', () => {
    const { images: _i, description: _d, defects: _f, categoryFields: _c, seller: _s, ...summary } = seed
    const mapped = toListingSummary(summary)

    expect(mapped).toEqual({ ...summary, promoted: false })
  })

  it('drops seller ratings while rating totals are hidden', () => {
    ratingsLive()

    expect(toPublicProfile(profile)).not.toHaveProperty('rating')
    expect(toListingDetail({ ...seed, seller: { ...seed.seller, rating: 4 } }).seller).not.toHaveProperty('rating')
  })

  it('keeps the mock’s rating, photo, sample, promoted and viewer facts while those areas are mocked', () => {
    const mock = {
      ...seed,
      sample: true,
      promoted: true,
      viewer: { blockedSeller: true },
      // The avatar URL is a string on the wire; the generator types it as an object
      seller: {
        ...seed.seller,
        rating: 4.5,
        avatarUrl: '/a.webp' as unknown as PublicListingDetailDto['seller']['avatarUrl'],
      },
    }

    expect(toListingDetail(mock)).toMatchObject({
      sample: true,
      promoted: true,
      viewer: { blockedSeller: true },
      seller: { rating: 4.5, avatarUrl: '/a.webp' },
    })
    expect(toPublicProfile(profile)).toMatchObject({ rating: 4.7 })
  })

  it('maps a page and keeps the cursor', () => {
    const { images: _i, description: _d, defects: _f, categoryFields: _c, seller: _s, ...summary } = seed

    expect(toListingPage({ items: [summary], nextCursor: 'c2', total: 9 })).toEqual({
      items: [{ ...summary, promoted: false }],
      nextCursor: 'c2',
      total: 9,
    })
  })

  it('maps both kinds of suggestion and drops a category without an id', () => {
    expect(toSuggestion({ kind: 'query', label: 'iPhone 12' })).toEqual({ kind: 'query', label: 'iPhone 12' })
    expect(toSuggestion({ kind: 'category', label: 'Phones', categoryId: 'c1' })).toEqual({
      kind: 'category',
      label: 'Phones',
      categoryId: 'c1',
    })
    expect(toSuggestion({ kind: 'category', label: 'Phones' })).toBeNull()
  })
})

describe('the server’s stand-in photo', () => {
  it('counts the server’s fallback cover as no photo, so the card says “Photo unavailable”', () => {
    const fallback = { url: '/brand/og-default.png', alt: 'iPhone 12', width: 1200, height: 630 }
    const detail = toListingDetail({ ...seed, cover: fallback, images: [fallback] })

    expect(detail.cover.url).toBe('')
    expect(detail.images[0]!.url).toBe('')
    expect(toListingSummary({ ...seed, cover: fallback }).cover.url).toBe('')
  })
})
