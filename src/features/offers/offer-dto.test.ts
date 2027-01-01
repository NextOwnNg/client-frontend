import { describe, expect, it } from 'vitest'
import { toItemBody, toOffer } from '@/features/offers/offer-dto'
import type { OfferResponseDto } from '@/lib/api/generated/types.gen'
import type { OfferItemInput } from '@/types/api'

const person = (id: string, displayName: string) => ({
  id,
  displayName,
  emailConfirmed: true,
  reviewCount: 3,
  rating: 4.5,
  areaName: 'Central Aba',
  memberSince: '2026-01-01T00:00:00.000Z',
})

const photo = { id: 'm1', url: 'https://r2.example/m1.webp?sig=1', alt: 'PS5: photo 1', width: 2048, height: 1536 }

/** A swap-plus-cash offer as the document describes it: nullable ids are typed as objects by the generator. */
const dto = {
  id: 'of1',
  listing: {
    id: 'l1',
    slug: 'iphone-12-l1',
    title: 'iPhone 12',
    categoryId: 'phones',
    condition: 'GOOD',
    defectSummary: 'No defects',
    cover: photo,
    askingKobo: 32_000_000,
    acceptedModes: ['CASH', 'SWAP'],
    quickSell: false,
    areaName: 'Central Aba',
    status: 'ACTIVE',
    publishedAt: '2026-12-20T10:00:00.000Z',
  },
  offerer: person('u-buyer', 'Ada'),
  owner: person('u-owner', 'Tolu'),
  viewerRole: 'owner',
  status: 'PENDING',
  versions: [
    {
      id: 'v1',
      number: 1,
      authorId: 'u-buyer',
      mode: 'SWAP_PLUS_CASH',
      offeredItemId: 'it1',
      offeredItem: {
        id: 'it1',
        title: 'PS5',
        condition: 'GOOD',
        defects: [],
        photos: [photo],
        source: 'offer-only',
        available: true,
      },
      cashKobo: 5_000_000,
      cashDirection: 'OFFERER_PAYS_OWNER',
      note: 'Can meet in Wuse',
      createdAt: '2026-12-26T10:00:00.000Z',
    },
  ],
  turnUserId: 'u-owner',
  expiresAt: '2026-12-29T10:00:00.000Z',
  createdAt: '2026-12-26T10:00:00.000Z',
  updatedAt: '2026-12-26T10:00:00.000Z',
  unread: true,
} as unknown as OfferResponseDto

describe('offer DTOs', () => {
  it('maps an offer, keeping whose turn it is and the offered item', () => {
    const offer = toOffer(dto)

    expect(offer).toMatchObject({ id: 'of1', viewerRole: 'owner', status: 'PENDING', turnUserId: 'u-owner' })
    expect(offer.listing).toMatchObject({ id: 'l1', slug: 'iphone-12-l1', promoted: false })
    expect(offer.owner).toMatchObject({ id: 'u-owner', displayName: 'Tolu' })
    expect(offer.versions[0]).toMatchObject({ offeredItemId: 'it1', cashKobo: 5_000_000 })
    expect(offer.versions[0]!.offeredItem).toMatchObject({ id: 'it1', title: 'PS5', source: 'offer-only' })
  })

  it('keeps a closed offer’s empty turn and a cash offer’s empty item as null', () => {
    const closed = {
      ...dto,
      status: 'WITHDRAWN',
      turnUserId: null,
      versions: [{ ...dto.versions[0]!, mode: 'CASH', offeredItemId: null, offeredItem: null }],
      closedReason: 'Withdrawn by the offerer',
    } as OfferResponseDto

    const offer = toOffer(closed)

    expect(offer.turnUserId).toBeNull()
    expect(offer.versions[0]).toMatchObject({ offeredItemId: null, offeredItem: null })
    expect(offer.closedReason).toBe('Withdrawn by the offerer')
  })

  it('treats an id the generator typed as an object, but sent as something else, as no id', () => {
    const odd = { ...dto, turnUserId: {} } as OfferResponseDto
    expect(toOffer(odd).turnUserId).toBeNull()
  })

  it('sends an offer-only item with photos as id and alt only', () => {
    const input: OfferItemInput = {
      title: 'PS5',
      condition: 'GOOD',
      defects: [''],
      noDefects: true,
      repairs: '',
      photos: [photo],
      ownershipConfirmed: true,
    }

    expect(toItemBody(input)).toEqual({
      title: 'PS5',
      condition: 'GOOD',
      defects: [],
      noDefects: true,
      photos: [{ id: 'm1', alt: 'PS5: photo 1' }],
      ownershipConfirmed: true,
    })
  })

  it('keeps defects and repairs when there are some', () => {
    const body = toItemBody({
      title: 'PS5',
      condition: 'FAIR',
      defects: ['Scratched lid', ' '],
      noDefects: false,
      repairs: 'New fan',
      photos: [photo],
      ownershipConfirmed: true,
    })

    expect(body).toMatchObject({ defects: ['Scratched lid'], noDefects: false, repairs: 'New fan' })
  })
})
