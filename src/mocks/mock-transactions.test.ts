import { describe, expect, it } from 'vitest'
import { isApiError } from '@/lib/api/api-error'
import { apiClient, idempotencyHeaders } from '@/lib/api/client'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { mockTransactions } from '@/mocks/db/transactions'
import { listingsDb } from '@/mocks/db/listings'
import { ownToInput } from '@/features/selling/listing-input'
import type { TransactionDetailDto, TransactionReviewDto } from '@/lib/api/generated/types.gen'
import type { AgreementSnapshot, Transaction } from '@/types/api'
import type { ListingDetail, Offer, PublicProfile } from '@/types/api'
import { publicGet } from '@/test/public-api'

const fail = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('Expected the request to fail')
    },
    (e: unknown) => {
      if (!isApiError(e)) throw e
      return e
    },
  )

let keys = 0
/** What the mock answers: the server's summary plus what only the mock knows, wrapped like the server. */
type Summary = TransactionDetailDto
/** The untyped parts of the detail, in the shapes the mock sends. */
const terms = (tx: Summary) => tx.agreementSnapshot as unknown as AgreementSnapshot
/** The server's meeting shape (`TransactionMeetingStateDto`). */
const meetingOf = (tx: Summary) => tx.meeting as unknown as Record<string, unknown> | null
const disputeOf = (tx: Summary) => tx.dispute as unknown as Transaction['dispute'] | null
const post = async <T = Summary>(path: string, body: object = {}, key = `tx-key-${keys++}`) => {
  const res = await apiClient.post<{ success: true; data: T }>(path, body, { headers: idempotencyHeaders(key) })
  expect(res.data.success).toBe(true)
  return { ...res, data: res.data.data }
}
const get = async (id: string) => (await apiClient.get<{ data: Summary }>(`/transactions/${id}`)).data.data
const reviewsOf = async (id: string) =>
  (await apiClient.get<{ data: TransactionReviewDto[] }>(`/transactions/${id}/reviews`)).data.data
const listing = async (id: string) => await publicGet<ListingDetail>(`/listings/${id}`)
/** The body confirm takes on the live contract, at the deal's current version. */
const confirmBody = async (id: string) => ({
  inspectedItems: true,
  cashHandled: true,
  expectedVersion: (await get(id)).version,
})

const XBOX = 't-o-xbox-accepted'
const IPAD = 't-o-ipad-completed'

async function acceptMacbookOffer() {
  const offer = (await apiClient.get<{ data: Offer }>('/offers/o-macbook-for-iphone')).data.data
  return (
    await apiClient.post<{ data: Offer }>(
      `/offers/${offer.id}/accept`,
      { expectedVersionId: offer.versions.at(-1)!.id },
      { headers: idempotencyHeaders(`accept-${keys++}`) },
    )
  ).data.data
}

describe('mock transactions API', () => {
  it('creates a transaction on acceptance, with terms frozen against later listing edits (QA-08)', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const offer = await acceptMacbookOffer()
    expect(offer.transactionId).toBe('t-o-macbook-for-iphone')

    // The API changes drafts only, so the listing is changed straight in the mock database: terms must hold anyway
    const l1 = listingsDb.own('l1')!
    listingsDb.update('l1', { ...ownToInput(l1), title: 'iPhone 12 Pro (renamed)', askingKobo: 50_000_000 })
    const tx = await get('t-o-macbook-for-iphone')

    expect(tx).toMatchObject({ status: 'AWAITING_HANDOVER', version: 1 })
    expect(terms(tx)).toMatchObject({
      mode: 'SWAP_PLUS_CASH',
      cashKobo: 20_000_000,
      cashDirection: 'OWNER_PAYS_OFFERER',
      versionNumber: 1,
    })
    expect(terms(tx).listingItem.title).toBe('iPhone 12 Pro · 128GB')
    expect(terms(tx).offeredItem?.title).toBe('MacBook Air M1, 2020')
    const days = (Date.parse(tx.reservationExpiresAt) - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(6.9)
    expect(days).toBeLessThanOrEqual(7)
  })

  it('answers with the server’s summary, its version and the mock’s extras', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const list = (await apiClient.get<{ success: true; data: Summary[] }>('/transactions')).data

    expect(list.success).toBe(true)
    expect(list.data.find((t) => t.id === XBOX)).toMatchObject({ status: 'AWAITING_HANDOVER', version: 1 })
    expect(Object.keys(await get(XBOX))).toEqual(
      expect.arrayContaining(['id', 'status', 'version', 'createdAt', 'reservationExpiresAt', 'confirmations']),
    )
  })

  it('needs both statements before recording a confirmation, and moves the version on', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)

    const error = await fail(
      post(`/transactions/${XBOX}/confirm`, { ...(await confirmBody(XBOX)), cashHandled: false }),
    )
    expect(error.code).toBe('VALIDATION_ERROR')

    const { data } = await post(`/transactions/${XBOX}/confirm`, await confirmBody(XBOX))
    expect(data).toMatchObject({ status: 'AWAITING_HANDOVER', version: 2 })
    expect(data.confirmations.offererConfirmedAt).toBeTruthy()
    expect(data.confirmations.ownerConfirmedAt).toBeNull()
  })

  it('refuses a change made against an old version (the live optimistic lock)', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const stale = { inspectedItems: true, cashHandled: true, expectedVersion: 0 }

    const error = await fail(post(`/transactions/${XBOX}/confirm`, stale))
    expect(error.status).toBe(409)
  })

  it('completes only when both people have confirmed, and marks both items completed', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    await post(`/transactions/${XBOX}/confirm`, await confirmBody(XBOX))
    mockTransactions.otherPartyConfirms(XBOX)

    const tx = await get(XBOX)
    expect(tx.status).toBe('COMPLETED')
    expect(tx.completedAt).toBeTruthy()
    expect((await listing('l10')).status).toBe('COMPLETED')
  })

  it('returns the first answer when a confirmation is retried with the same key', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const body = await confirmBody(XBOX)
    const first = await post(`/transactions/${XBOX}/confirm`, body, 'confirm-once')
    const again = await post(`/transactions/${XBOX}/confirm`, body, 'confirm-once')

    expect(again.data.confirmations.offererConfirmedAt).toBe(first.data.confirmations.offererConfirmedAt)
  })

  it('agrees a meeting only when both people say yes to the same proposal, at the deal’s version', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const time = new Date(Date.now() + 86_400_000).toISOString()
    const proposed = (
      await post(`/transactions/${XBOX}/meeting`, {
        place: 'Central mall, main entrance',
        time,
        expectedVersion: (await get(XBOX)).version,
      })
    ).data
    expect(meetingOf(proposed)).toMatchObject({ proposedById: SAMPLE_MEMBER_ID, agreedById: null, note: null })

    mockAuth.signInAs('u-chidi')
    const stale = await apiClient
      .post(`/transactions/${XBOX}/meeting/agree`, { expectedVersion: 1 }, { headers: idempotencyHeaders('stale') })
      .catch((e: unknown) => e as { status: number })
    expect(stale).toMatchObject({ status: 409 })
    const agreed = (await post(`/transactions/${XBOX}/meeting/agree`, { expectedVersion: proposed.version })).data
    expect(meetingOf(agreed)).toMatchObject({ proposedById: SAMPLE_MEMBER_ID, agreedById: 'u-chidi' })
  })

  it('cancels at once, as the live API does, and releases the items', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { version } = await get(XBOX)

    const { data } = await post(`/transactions/${XBOX}/cancel`, {
      reason: 'CANT_MEET',
      note: 'Travelling',
      expectedVersion: version,
    })

    expect(data.status).toBe('CANCELLED')
    expect(data.endedReason).toMatch(/cancelled the deal/)
    expect((await listing('l10')).status).toBe('ACTIVE')
  })

  it('refuses to cancel once someone has confirmed (ruling R5-3)', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    await post(`/transactions/${XBOX}/confirm`, await confirmBody(XBOX))
    const { version } = await get(XBOX)

    const error = await fail(post(`/transactions/${XBOX}/cancel`, { reason: 'CHANGED_MIND', expectedVersion: version }))
    expect(error.code).toBe('INVALID_STATE')
  })

  it('freezes a disputed deal with a case reference (QA-13)', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { version } = await get(XBOX)
    const { data } = await post(`/transactions/${XBOX}/dispute`, {
      category: 'NO_SHOW',
      statement: 'They did not come to the meeting.',
      expectedVersion: version,
    })

    expect(data.status).toBe('DISPUTED')
    expect(disputeOf(data)?.caseRef).toMatch(/^NX-\d{6}$/)
    expect((await fail(post(`/transactions/${XBOX}/confirm`, await confirmBody(XBOX)))).code).toBe('INVALID_STATE')
  })

  it('takes one review per person after completion, shaped like the server’s, and counts it on the profile', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const before = (await publicGet<PublicProfile>('/users/u-ibrahim')).reviewCount
    const { version } = await get(IPAD)

    const { data } = await post<TransactionReviewDto>(`/transactions/${IPAD}/reviews`, {
      rating: 5,
      note: 'Smooth and on time.',
      expectedVersion: version,
    })
    expect(data).toMatchObject({
      transactionId: IPAD,
      reviewerId: SAMPLE_MEMBER_ID,
      rating: 5,
      note: 'Smooth and on time.',
    })
    expect((await reviewsOf(IPAD)).filter((r) => r.reviewerId === SAMPLE_MEMBER_ID)).toHaveLength(1)
    const again = await fail(
      post(`/transactions/${IPAD}/reviews`, { rating: 4, expectedVersion: (await get(IPAD)).version }),
    )
    expect(again.status).toBe(409)
    expect((await publicGet<PublicProfile>('/users/u-ibrahim')).reviewCount).toBe(before + 1)

    // The server's shape: review DTOs; the client names them from the deals
    const reviews = (await apiClient.get<{ data: { given: TransactionReviewDto[] } }>('/me/reviews')).data.data
    expect(reviews.given[0]).toMatchObject({ rating: 5, reviewedUserId: 'u-ibrahim', transactionId: IPAD })
  })

  it('refuses a review before both people have confirmed, with a 409 (QA-20)', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)

    const error = await fail(
      post(`/transactions/${XBOX}/reviews`, { rating: 5, expectedVersion: (await get(XBOX)).version }),
    )
    expect(error.status).toBe(409)
  })

  it('hides a transaction from anyone outside it (QA-16)', async () => {
    mockAuth.signInAs('u-zainab')

    expect((await fail(get(XBOX))).status).toBe(404)
  })

  it('ends an unconfirmed reservation and releases the items (QA-14)', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    mockTransactions.endReservation(XBOX)

    const tx = await get(XBOX)
    expect(tx.status).toBe('EXPIRED')
    expect((await listing('l10')).status).toBe('ACTIVE')
  })

  it('ends a half-confirmed reservation for support review, keeping the items held (QA-15)', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    await post(`/transactions/${XBOX}/confirm`, await confirmBody(XBOX))
    mockTransactions.endReservation(XBOX)

    const tx = await get(XBOX)
    expect(tx.status).toBe('EXPIRED')
    expect(tx.endedReason).toMatch(/support/i)
    expect((await listing('l10')).status).toBe('RESERVED')
  })

  it('tells each offer where its deal stands', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const offers = (await apiClient.get<{ data: Offer[] }>('/offers')).data.data

    expect(offers.find((o) => o.id === 'o-xbox-accepted')!.transactionStatus).toBe('AWAITING_HANDOVER')
    expect(offers.find((o) => o.id === 'o-ipad-completed')!.transactionStatus).toBe('COMPLETED')
  })
})
