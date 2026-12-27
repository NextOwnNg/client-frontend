import { describe, expect, it } from 'vitest'
import { agreementFromOffer, toTransaction } from '@/features/transactions/transaction-dto'
import type { TransactionReviewDto, TransactionSummaryDto } from '@/lib/api/generated/types.gen'
import type { Offer } from '@/types/api'

const cover = { url: 'https://r2.example/c.webp', alt: 'PS4', width: 2048, height: 1536 }
const person = (id: string, displayName: string) => ({
  id,
  displayName,
  emailConfirmed: true,
  reviewCount: 0,
  areaName: 'Garki',
})

/** An accepted swap-plus-cash offer, seen by its owner. */
const offer = {
  id: 'of1',
  listing: {
    id: 'l1',
    slug: 'ps4-l1',
    title: 'PS4 · 500GB',
    categoryId: 'consoles',
    condition: 'GOOD',
    defectSummary: 'One controller',
    acceptedModes: ['CASH', 'SWAP'],
    askingKobo: 21_000_000,
    areaName: 'Garki',
    status: 'RESERVED',
    publishedAt: '2026-12-20T10:00:00.000Z',
    cover,
    promoted: false,
  },
  offerer: person('u-buyer', 'Ada'),
  owner: person('u-owner', 'Tolu'),
  viewerRole: 'owner',
  status: 'ACCEPTED',
  versions: [
    {
      id: 'v1',
      number: 1,
      authorId: 'u-buyer',
      mode: 'CASH',
      offeredItemId: null,
      offeredItem: null,
      cashKobo: 1,
      cashDirection: 'OFFERER_PAYS_OWNER',
      note: '',
      createdAt: '2026-12-25T10:00:00.000Z',
    },
    {
      id: 'v2',
      number: 2,
      authorId: 'u-owner',
      mode: 'SWAP_PLUS_CASH',
      offeredItemId: 'it1',
      offeredItem: {
        id: 'it1',
        title: 'Xbox One',
        condition: 'FAIR',
        defects: ['Scuffed lid'],
        repairs: 'New fan',
        photos: [{ id: 'm1', ...cover }],
        source: 'offer-only',
        available: false,
      },
      cashKobo: 5_000_000,
      cashDirection: 'OFFERER_PAYS_OWNER',
      note: '',
      createdAt: '2026-12-26T10:00:00.000Z',
    },
  ],
  turnUserId: null,
  expiresAt: '2026-12-29T10:00:00.000Z',
  createdAt: '2026-12-25T10:00:00.000Z',
  updatedAt: '2026-12-26T12:00:00.000Z',
  transactionId: 't1',
  unread: false,
} as Offer

const summary: TransactionSummaryDto = {
  id: 't1',
  status: 'AWAITING_HANDOVER',
  version: 3,
  createdAt: '2026-12-26T12:00:00.000Z',
  reservationExpiresAt: '2027-01-02T12:00:00.000Z',
}

const review = (reviewerId: string, reviewedUserId: string, rating: number): TransactionReviewDto => ({
  id: `r-${reviewerId}`,
  transactionId: 't1',
  reviewerId,
  reviewedUserId,
  rating,
  note: rating > 3 ? ('Smooth' as unknown as TransactionReviewDto['note']) : null,
  status: 'PUBLISHED',
  createdAt: '2026-12-27T10:00:00.000Z',
})

describe('transactions from the summary and its accepted offer', () => {
  it('takes the terms from the offer’s last version and the listing it was for', () => {
    expect(agreementFromOffer(offer, summary.createdAt)).toEqual({
      mode: 'SWAP_PLUS_CASH',
      listingItem: {
        title: 'PS4 · 500GB',
        condition: 'GOOD',
        defects: ['One controller'],
        photos: [cover],
        listingSlug: 'ps4-l1',
      },
      offeredItem: {
        title: 'Xbox One',
        condition: 'FAIR',
        defects: ['Scuffed lid'],
        repairs: 'New fan',
        photos: [{ id: 'm1', ...cover }],
      },
      cashKobo: 5_000_000,
      cashDirection: 'OFFERER_PAYS_OWNER',
      versionNumber: 2,
      acceptedAt: summary.createdAt,
    })
  })

  it('takes the people and the reader’s role from the offer, and keeps the version', () => {
    const tx = toTransaction(summary, offer)

    expect(tx).toMatchObject({
      id: 't1',
      offerId: 'of1',
      status: 'AWAITING_HANDOVER',
      version: 3,
      viewerRole: 'owner',
      reservationExpiresAt: summary.reservationExpiresAt,
      meeting: null,
      confirmations: { offerer: null, owner: null },
      review: { eligible: false },
    })
    expect(tx.offerer.id).toBe('u-buyer')
    expect(tx.owner.id).toBe('u-owner')
  })

  it('shows a status it doesn’t know as unknown', () => {
    expect(toTransaction({ ...summary, status: 'PAUSED_BY_SUPPORT' }, offer).status).toBe('UNKNOWN')
  })

  it('says why an ended deal ended when the server doesn’t', () => {
    expect(toTransaction({ ...summary, status: 'CANCELLED' }, offer).endedReason).toBeTruthy()
    expect(toTransaction({ ...summary, status: 'EXPIRED' }, offer).endedReason).toBeTruthy()
  })

  it('splits a completed deal’s reviews into the reader’s and the other person’s', () => {
    const done = { ...summary, status: 'COMPLETED' }

    expect(toTransaction(done, offer, []).review).toEqual({ eligible: true })
    const tx = toTransaction(done, offer, [review('u-owner', 'u-buyer', 5), review('u-buyer', 'u-owner', 3)])
    expect(tx.review.eligible).toBe(false)
    expect(tx.review.mine).toMatchObject({ rating: 5, note: 'Smooth', authorId: 'u-owner', subjectId: 'u-buyer' })
    expect(tx.review.theirs).toEqual({
      rating: 3,
      authorId: 'u-buyer',
      subjectId: 'u-owner',
      createdAt: '2026-12-27T10:00:00.000Z',
    })
  })

  it('uses what the mock adds when it’s there', () => {
    const tx = toTransaction(
      {
        ...summary,
        confirmations: { offerer: '2026-12-27T09:00:00.000Z', owner: null },
        dispute: { caseRef: 'NX-1', openedBy: 'u-buyer', openedAt: summary.createdAt, category: 'CONDITION' },
      },
      offer,
    )

    expect(tx.confirmations.offerer).toBe('2026-12-27T09:00:00.000Z')
    expect(tx.dispute?.caseRef).toBe('NX-1')
  })
})
