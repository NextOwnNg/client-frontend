import { describe, expect, it } from 'vitest'
import { agreementFromOffer, toTransaction } from '@/features/transactions/transaction-dto'
import type { TransactionDetailDto, TransactionReviewDto } from '@/lib/api/generated/types.gen'
import type { AgreementSnapshot, Offer } from '@/types/api'

const cover = { url: 'https://r2.example/c.webp', alt: 'PS4', width: 2048, height: 1536 }
const person = (id: string, displayName: string) => ({
  id,
  displayName,
  emailConfirmed: true,
  reviewCount: 0,
  areaName: 'Central Aba',
})

/** An accepted swap-plus-cash offer, the fallback for the terms. */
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
    areaName: 'Central Aba',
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

const snapshot: AgreementSnapshot = agreementFromOffer(offer, '2026-12-26T12:00:00.000Z')

/** `GET /transactions/:id` as the 2026-12-28 document describes it. Nullable strings are typed as objects. */
const detail = (fields: Partial<Record<keyof TransactionDetailDto, unknown>> = {}) =>
  ({
    id: 't1',
    status: 'AWAITING_HANDOVER',
    version: 3,
    createdAt: '2026-12-26T12:00:00.000Z',
    reservationExpiresAt: '2027-01-02T12:00:00.000Z',
    offerId: 'of1',
    listing: { id: 'l1', title: 'PS4 · 500GB', slug: 'ps4-l1' },
    offerer: { id: 'u-buyer', displayName: 'Ada' },
    owner: { id: 'u-owner', displayName: 'Tolu' },
    confirmations: { offererConfirmedAt: '2026-12-27T09:00:00.000Z', ownerConfirmedAt: null },
    payment: null,
    agreementSnapshot: snapshot,
    statusValues: ['AWAITING_HANDOVER', 'COMPLETED', 'DISPUTED', 'CANCELLED', 'EXPIRED'],
    meeting: null,
    cancellation: null,
    dispute: null,
    completedAt: null,
    endedAt: null,
    endedReason: null,
    updatedAt: '2026-12-27T09:00:00.000Z',
    ...fields,
  }) as TransactionDetailDto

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

describe('deals from the full transaction detail', () => {
  it('takes the people, the reader’s side, the confirmations and the version from the detail', () => {
    const tx = toTransaction(detail(), { viewerId: 'u-owner' })

    expect(tx).toMatchObject({
      id: 't1',
      offerId: 'of1',
      status: 'AWAITING_HANDOVER',
      version: 3,
      viewerRole: 'owner',
      confirmations: { offerer: '2026-12-27T09:00:00.000Z', owner: null },
      offerer: { id: 'u-buyer', displayName: 'Ada' },
      owner: { id: 'u-owner', displayName: 'Tolu' },
      meeting: null,
      updatedAt: '2026-12-27T09:00:00.000Z',
    })
    expect(toTransaction(detail(), { viewerId: 'u-buyer' }).viewerRole).toBe('offerer')
  })

  it('uses the agreement snapshot when it reads as terms', () => {
    expect(toTransaction(detail(), { viewerId: 'u-owner' }).agreement).toEqual(snapshot)
  })

  it('falls back to the accepted offer when there’s no snapshot, or one it can’t read', () => {
    const fromOffer = agreementFromOffer(offer, '2026-12-26T12:00:00.000Z')

    expect(toTransaction(detail({ agreementSnapshot: null }), { viewerId: 'u-owner', offer }).agreement).toEqual(
      fromOffer,
    )
    expect(
      toTransaction(detail({ agreementSnapshot: { surprise: true } }), { viewerId: 'u-owner', offer }).agreement,
    ).toEqual(fromOffer)
  })

  it('says whether it needs the offer for the terms', async () => {
    const { needsOffer } = await import('@/features/transactions/transaction-dto')
    expect(needsOffer(detail())).toBe(false)
    expect(needsOffer(detail({ agreementSnapshot: null }))).toBe(true)
  })

  it('reads the dispute’s case reference, the end dates and the reason when the server sends them', () => {
    const tx = toTransaction(
      detail({
        status: 'DISPUTED',
        dispute: {
          category: 'NO_SHOW',
          statement: 'They didn’t come to the meeting point.',
          openedById: 'u-buyer',
          caseRef: 'NX-000301',
        },
      }),
      { viewerId: 'u-owner' },
    )
    expect(tx.dispute).toEqual({ caseRef: 'NX-000301', openedBy: 'u-buyer', category: 'NO_SHOW' })

    const ended = toTransaction(
      detail({ status: 'CANCELLED', endedAt: '2026-12-27T11:00:00.000Z', endedReason: 'Tolu cancelled the deal.' }),
      { viewerId: 'u-owner' },
    )
    expect(ended).toMatchObject({ endedAt: '2026-12-27T11:00:00.000Z', endedReason: 'Tolu cancelled the deal.' })
  })

  it('leaves a dispute it can’t read out, and says why an ended deal ended when the server doesn’t', () => {
    expect(
      toTransaction(detail({ status: 'DISPUTED', dispute: { odd: 1 } }), { viewerId: 'u-owner' }).dispute,
    ).toBeUndefined()
    expect(toTransaction(detail({ status: 'EXPIRED' }), { viewerId: 'u-owner' }).endedReason).toBeTruthy()
  })

  it('reads a dispute with no case reference yet without one', () => {
    const tx = toTransaction(
      detail({
        status: 'DISPUTED',
        dispute: { category: 'PAYMENT', statement: 'Short by ₦5,000.', openedById: 'u-owner', caseRef: null },
      }),
      { viewerId: 'u-owner' },
    )
    expect(tx.dispute).toEqual({ openedBy: 'u-owner', category: 'PAYMENT' })
  })

  it('reads a proposed meeting as agreed only by the person who proposed it', () => {
    const proposed = {
      place: 'Ariaria Market, Aba',
      time: '2027-01-03T14:00:00.000Z',
      note: null,
      proposedById: 'u-owner',
      agreedById: null,
      agreedAt: null,
    }
    expect(toTransaction(detail({ meeting: proposed }), { viewerId: 'u-buyer' }).meeting).toEqual({
      place: 'Ariaria Market, Aba',
      time: '2027-01-03T14:00:00.000Z',
      note: '',
      proposedBy: 'u-owner',
      agreedBy: ['u-owner'],
    })

    const agreed = { ...proposed, note: 'By the fountain', agreedById: 'u-buyer', agreedAt: '2027-01-02T09:00:00.000Z' }
    expect(toTransaction(detail({ meeting: agreed }), { viewerId: 'u-buyer' }).meeting).toEqual({
      place: 'Ariaria Market, Aba',
      time: '2027-01-03T14:00:00.000Z',
      note: 'By the fountain',
      proposedBy: 'u-owner',
      agreedBy: ['u-owner', 'u-buyer'],
    })
  })

  it('leaves out a meeting it can’t read', () => {
    expect(toTransaction(detail({ meeting: { place: 'Somewhere' } }), { viewerId: 'u-buyer' }).meeting).toBeNull()
  })

  it('shows a status it doesn’t know as unknown', () => {
    expect(toTransaction(detail({ status: 'PAUSED_BY_SUPPORT' }), { viewerId: 'u-owner' }).status).toBe('UNKNOWN')
  })

  it('splits a completed deal’s reviews into the reader’s and the other person’s', () => {
    const done = detail({ status: 'COMPLETED' })

    expect(toTransaction(done, { viewerId: 'u-owner', reviews: [] }).review).toEqual({ eligible: true })
    const tx = toTransaction(done, {
      viewerId: 'u-owner',
      reviews: [review('u-owner', 'u-buyer', 5), review('u-buyer', 'u-owner', 3)],
    })
    expect(tx.review.eligible).toBe(false)
    expect(tx.review.mine).toMatchObject({ rating: 5, note: 'Smooth' })
    expect(tx.review.theirs).toMatchObject({ rating: 3, authorId: 'u-buyer' })
  })
})
