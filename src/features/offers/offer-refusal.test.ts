import { describe, expect, it } from 'vitest'
import { decisionRefusal, sendRefusal } from '@/features/offers/offer-refusal'
import type { ListingDetail, Offer, OfferVersion, SwapItem } from '@/types/api'

const NOW = Date.parse('2026-12-27T12:00:00.000Z')
const LATER = '2026-12-28T12:00:00.000Z'
const EARLIER = '2026-12-27T11:00:00.000Z'

const item = (fields: Partial<SwapItem> = {}) =>
  ({ id: 'it1', title: 'PS5', source: 'offer-only', available: true, ...fields }) as SwapItem
const version = (id: string, fields: Partial<OfferVersion> = {}) =>
  ({ id, number: 1, authorId: 'them', offeredItemId: null, offeredItem: null, ...fields }) as OfferVersion
const offer = (fields: Partial<Offer> = {}) =>
  ({
    id: 'of1',
    status: 'PENDING',
    viewerRole: 'owner',
    listing: { id: 'l1', status: 'ACTIVE' },
    versions: [version('v1')],
    expiresAt: LATER,
    ...fields,
  }) as Offer

describe('why a decision was refused, read from the offer as it is now', () => {
  const before = offer()

  it('says expired once the offer expired, or its time ran out before it was marked', () => {
    expect(decisionRefusal(before, offer({ status: 'EXPIRED' }), NOW)).toBe('expired')
    expect(decisionRefusal(before, offer({ expiresAt: EARLIER }), NOW)).toBe('expired')
  })

  it('says unavailable when the offer closed for that reason, or an item in it is gone', () => {
    expect(decisionRefusal(before, offer({ status: 'CLOSED_UNAVAILABLE' }), NOW)).toBe('unavailable')
    const itemGone = offer({ versions: [version('v1', { offeredItem: item({ available: false }) })] })
    expect(decisionRefusal(before, itemGone, NOW)).toBe('unavailable')
    const listingGone = offer({ listing: { id: 'l1', status: 'RESERVED' } as Offer['listing'] })
    expect(decisionRefusal(before, listingGone, NOW)).toBe('unavailable')
  })

  it('says the terms changed when there is a newer version', () => {
    expect(decisionRefusal(before, offer({ versions: [version('v1'), version('v2')] }), NOW)).toBe('stale')
  })

  it('says refused when the other person closed it, or nothing explains it', () => {
    for (const status of ['ACCEPTED', 'REJECTED', 'WITHDRAWN'] as const) {
      expect(decisionRefusal(before, offer({ status }), NOW)).toBe('refused')
    }
    expect(decisionRefusal(before, offer(), NOW)).toBe('refused')
  })
})

describe('why a new offer was refused, read from the inbox, the listing and the item', () => {
  const listing = { id: 'l1', status: 'ACTIVE' } as ListingDetail

  it('points to the open offer the member already has on the listing', () => {
    const offers = [
      offer({ id: 'closed', viewerRole: 'offerer', status: 'WITHDRAWN' }),
      offer({ id: 'theirs', viewerRole: 'owner' }),
      offer({ id: 'mine', viewerRole: 'offerer' }),
    ]
    expect(sendRefusal({ offers, listingId: 'l1', listing })).toEqual({ kind: 'exists', offerId: 'mine' })
  })

  it('says unavailable when the listing is gone or no longer active', () => {
    expect(sendRefusal({ offers: [], listingId: 'l1', listing: null })).toEqual({ kind: 'unavailable' })
    const reserved = { ...listing, status: 'RESERVED' } as ListingDetail
    expect(sendRefusal({ offers: [], listingId: 'l1', listing: reserved })).toEqual({ kind: 'unavailable' })
  })

  it('names the chosen item when it can’t be traded any more', () => {
    const reserved = item({ available: false, unavailableReason: 'Reserved for another deal' })
    expect(sendRefusal({ offers: [], listingId: 'l1', listing, item: reserved })).toEqual({
      kind: 'item-unavailable',
      message: 'PS5 is reserved for another deal.',
    })
    expect(sendRefusal({ offers: [], listingId: 'l1', listing, item: item({ available: false }) })).toEqual({
      kind: 'item-unavailable',
      message: 'PS5 isn’t available any more.',
    })
  })

  it('says refused when nothing it can read explains it', () => {
    expect(sendRefusal({ offers: [], listingId: 'l1', listing, item: item() })).toEqual({ kind: 'refused' })
    expect(sendRefusal({ offers: [], listingId: 'l1' })).toEqual({ kind: 'refused' })
  })
})
