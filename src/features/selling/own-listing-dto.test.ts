import { describe, expect, it } from 'vitest'
import { toListingBody, toOwnListing } from '@/features/selling/own-listing-dto'
import { emptyListingInput } from '@/features/selling/listing-input'
import type { ListingDraftResponseDto } from '@/lib/api/generated/types.gen'

/** A draft as the document describes it: the generator types nullable ids and numbers as objects. */
const dto = {
  id: 'cl1',
  slug: 'iphone-12-cl1',
  title: 'iPhone 12',
  categoryId: 'phones',
  categoryFields: { brand: 'Apple' },
  description: 'Works well',
  photos: [{ id: 'm1', url: 'https://r2.example/m1.webp?sig=1', alt: 'iPhone 12: photo 1', width: 2048, height: 1536 }],
  condition: 'GOOD',
  defects: [],
  noDefects: true,
  repairs: 'None',
  accessories: 'Charger',
  ownershipConfirmed: true,
  modes: ['CASH'],
  askingKobo: 32_000_000,
  desiredSwap: '',
  openToOffers: true,
  areaId: 'aba-central',
  quickSell: true,
  quickSellHours: 48,
  status: 'DRAFT',
  updatedAt: '2026-12-26T10:00:00.000Z',
  review: null,
} as unknown as ListingDraftResponseDto

describe('own listing DTOs', () => {
  it('maps a draft, with no promotion when the server sends none', () => {
    const own = toOwnListing(dto)

    expect(own).toMatchObject({
      id: 'cl1',
      categoryId: 'phones',
      areaId: 'aba-central',
      quickSellHours: 48,
      status: 'DRAFT',
      review: null,
      promotion: null,
    })
    expect(own.photos[0]).toEqual(dto.photos[0])
  })

  it('reads cleared ids and hours as null', () => {
    const own = toOwnListing({ ...dto, categoryId: null, areaId: null, quickSellHours: null, askingKobo: null })

    expect(own).toMatchObject({ categoryId: null, areaId: null, quickSellHours: null, askingKobo: null })
  })

  it('keeps the review outcome in plain words, and the mock’s promotion', () => {
    const review = { outcome: 'changes_needed', reasonLabel: 'Photos unclear', message: null, decidedAt: 'x' }
    const promotion = { id: 'pr1', status: 'running' }

    const own = toOwnListing({ ...dto, review, promotion } as unknown as ListingDraftResponseDto)

    expect(own.review).toEqual(review)
    expect(own.promotion).toEqual(promotion)
  })

  it('sends only the fields the server reads, with photos as id and alt', () => {
    const body = toListingBody({ ...emptyListingInput, photos: dto.photos, title: 'iPhone 12' })

    expect(body.photos).toEqual([{ id: 'm1', alt: 'iPhone 12: photo 1' }])
    // The declaration (and the disclosure it implies) goes only once the seller has answered
    expect(Object.keys(body).sort()).toEqual(
      Object.keys(emptyListingInput)
        .filter((k) => k !== 'ownershipDeclaration')
        .sort(),
    )
  })

  it('leaves out fields that aren’t part of the wizard’s input, such as review or status', () => {
    const body = toListingBody({ title: 'x', review: null, status: 'DRAFT' } as never)

    expect(body).toEqual({ title: 'x' })
  })
})
