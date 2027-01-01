import { notificationsDb } from '@/mocks/db/notifications'
import { mockViewer } from '@/mocks/viewer'
import { beforeEach, describe, expect, it } from 'vitest'
import { isApiError } from '@/lib/api/api-error'
import { fetchRuntimeConfig } from '@/features/config/api'
import { apiClient } from '@/lib/api/client'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { listingReview } from '@/mocks/db/listing-review'
import { listingsDb, mockListings } from '@/mocks/db/listings'
import { mockPromotions } from '@/mocks/db/promotions'
import type { ListingDetail, ListingSummary, MediaRef, OwnListing, OwnPromotion, Paginated } from '@/types/api'
import { publicGet } from '@/test/public-api'

const DAY = 86_400_000
const WEEK_SECONDS = 7 * 86_400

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

/** A complete listing published by the sample member: live, or under review when `live` is false. */
async function publishedListing({ live = true, title = 'Galaxy S21 · 128GB' } = {}) {
  mockListings.publishLive(live)
  const form = new FormData()
  form.append('file', new File([new Uint8Array(2_000)], 'photo', { type: 'image/jpeg' }))
  form.append('width', '1600')
  form.append('height', '1200')
  form.append('alt', 'Front of the item')
  const photo = (await apiClient.post<{ data: MediaRef }>('/media', form)).data.data
  const {
    data: { data: draft },
  } = await apiClient.post<{ data: OwnListing }>('/listings', { title })
  await apiClient.patch(`/listings/${draft.id}`, {
    categoryId: 'phones',
    categoryFields: { storage: '128GB', battery: '88' },
    photos: [photo],
    condition: 'GOOD',
    noDefects: true,
    repairs: 'None',
    accessories: 'Box and cable',
    ownershipConfirmed: true,
    modes: ['CASH'],
    askingKobo: 25_000_000,
    areaId: 'aba-central',
  })
  return (await apiClient.post<{ data: OwnListing }>(`/listings/${draft.id}/publish`)).data.data
}

const start = (listingId: string, packageId = 'p7') =>
  apiClient.post<{ promotionId: string; checkoutUrl: string }>(`/listings/${listingId}/promotion`, { packageId })
const pay = (promotionId: string) => apiClient.post(`/mock-checkout/${promotionId}/pay`)
const own = async (id: string) => (await apiClient.get<{ data: OwnListing }>(`/me/listings/${id}`)).data.data
const promotion = async (id: string) => (await own(id)).promotion as OwnPromotion
const publicListing = async (slug: string) => await publicGet<ListingDetail>(`/listings/${slug}`)
const promotedIds = async (query = '') =>
  (await apiClient.get<Paginated<ListingSummary>>(`/listings/promoted${query}`)).data.items.map((l) => l.id)
/** The mock's own alert kinds (the API groups them into the server's types). */
const alerts = async () => Promise.resolve(notificationsDb.forUser(mockViewer()!.id))

async function promoted(options?: { live?: boolean }) {
  const listing = await publishedListing(options)
  const { promotionId } = (await start(listing.id)).data
  await pay(promotionId)
  return { listing, promotionId }
}

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))

describe('mock promotions', () => {
  it('serves the promotion packages in config while promotion is mocked', async () => {
    const data = await fetchRuntimeConfig()

    expect(data.promotionPackages.map((p) => [p.id, p.days, p.priceKobo])).toEqual([
      ['p3', 3, 150_000],
      ['p7', 7, 300_000],
      ['p14', 14, 500_000],
    ])
  })

  it('starts a promotion and returns a checkout link', async () => {
    const listing = await publishedListing()
    const { data, status } = await start(listing.id)

    expect(status).toBe(201)
    expect(data.checkoutUrl).toBe(`/mock-checkout/${data.promotionId}`)
    // While unpaid, the checkout can be reopened
    expect((await apiClient.get(`/promotions/${data.promotionId}`)).data).toMatchObject({
      checkoutUrl: data.checkoutUrl,
    })
    expect((await promotion(listing.id)).status).toBe('awaiting_payment')
    expect((await publicListing(listing.slug)).promoted).toBe(false)
  })

  it('runs a paid promotion on a live listing and labels it', async () => {
    const { listing } = await promoted()
    const running = await promotion(listing.id)

    expect(running).toMatchObject({ status: 'running', days: 7, priceKobo: 300_000 })
    expect(Date.parse(running.endsAt!) - Date.now()).toBeGreaterThan(6.9 * DAY)
    expect((await publicListing(listing.slug)).promoted).toBe(true)
    expect(await promotedIds()).toContain(listing.id)
    expect((await alerts()).find((a) => a.kind === 'PROMOTION_STARTED')).toMatchObject({
      title: 'Galaxy S21 · 128GB is now promoted',
      body: 'It shows as Promoted for 7 days.',
      link: '/me/listings?tab=active',
    })
  })

  it('waits while the listing is under review, then runs once approved', async () => {
    const { listing } = await promoted({ live: false })

    expect(await promotion(listing.id)).toMatchObject({ status: 'waiting', endsAt: null })
    expect(await promotedIds()).not.toContain(listing.id)

    listingReview.approve(listing.id)
    const running = await promotion(listing.id)
    expect(running.status).toBe('running')
    expect(running.remainingSeconds).toBeGreaterThan(WEEK_SECONDS - 60)
  })

  it('pauses when reserved and resumes when live again', async () => {
    const { listing } = await promoted()
    mockPromotions.advance(DAY)
    listingsDb.setStatus(listing.id, 'RESERVED')

    const paused = await promotion(listing.id)
    expect(paused.status).toBe('waiting')
    expect(await promotedIds()).not.toContain(listing.id)
    mockPromotions.advance(DAY)
    expect((await promotion(listing.id)).remainingSeconds).toBe(paused.remainingSeconds)

    listingsDb.setStatus(listing.id, 'ACTIVE')
    const resumed = await promotion(listing.id)
    expect(resumed.status).toBe('running')
    expect(Math.round(resumed.remainingSeconds / 86_400)).toBe(6)
  })

  it('ends when the time is used, and says so once', async () => {
    const { listing } = await promoted()
    mockPromotions.advance(8 * DAY)

    expect((await promotion(listing.id)).status).toBe('ended')
    expect((await publicListing(listing.slug)).promoted).toBe(false)
    await promotion(listing.id)
    const ended = (await alerts()).filter((a) => a.kind === 'PROMOTION_ENDED')
    expect(ended).toHaveLength(1)
    expect(ended[0]).toMatchObject({
      title: 'Your promotion has ended',
      body: 'Galaxy S21 · 128GB is back to an ordinary listing. You can promote it again.',
    })
  })

  it('ends when the listing is closed', async () => {
    const { listing } = await promoted()
    await apiClient.post(`/listings/${listing.id}/close`)

    expect((await promotion(listing.id)).status).toBe('ended')
  })

  it('refuses a second promotion while one is pending, waiting or running', async () => {
    const listing = await publishedListing()
    const { promotionId } = (await start(listing.id)).data
    expect((await fail(start(listing.id))).code).toBe('INVALID_STATE')

    await pay(promotionId)
    expect((await fail(start(listing.id))).code).toBe('INVALID_STATE')
  })

  it('allows promoting again once a promotion has ended', async () => {
    const { listing } = await promoted()
    mockPromotions.advance(8 * DAY)

    expect((await start(listing.id, 'p3')).status).toBe(201)
  })

  it('refuses an unknown package, a draft, someone else’s listing and a restricted account', async () => {
    const listing = await publishedListing()
    expect((await fail(start(listing.id, 'p99'))).fieldErrors?.packageId).toBeTruthy()

    expect((await fail(start('l-draft-sample'))).code).toBe('INVALID_STATE')
    const theirs = listingsDb.details().find((l) => l.status === 'ACTIVE' && l.seller.id !== SAMPLE_MEMBER_ID)!
    expect((await fail(start(theirs.id))).status).toBe(403)

    mockAuth.setRestricted(true)
    expect((await fail(start(listing.id))).code).toBe('ACCOUNT_RESTRICTED')
  })

  it('leaves the listing alone when checkout is cancelled, and drops the checkout after an hour', async () => {
    const listing = await publishedListing()
    await start(listing.id)

    expect((await own(listing.id)).status).toBe('ACTIVE')
    mockPromotions.advance(61 * 60_000)
    expect((await own(listing.id)).promotion).toBeNull()
    expect((await start(listing.id)).status).toBe(201)
  })

  it('filters promoted listings like Explore', async () => {
    const all = await promotedIds()
    expect(all).toHaveLength(3)

    const gaming = await promotedIds('?category=gaming')
    expect(gaming).toHaveLength(1)
    expect(listingsDb.byIdOrSlug(gaming[0]!)?.detail.categoryId).toBe('gaming')
  })

  it('never shows promotion details to anyone but the owner', async () => {
    const { listing, promotionId } = await promoted()
    expect((await apiClient.get(`/promotions/${promotionId}`)).data).toMatchObject({
      listingId: listing.id,
      checkoutUrl: null,
    })

    mockAuth.signInAs('u-chidi')
    expect((await fail(apiClient.get(`/promotions/${promotionId}`))).status).toBe(404)
    const seen = JSON.stringify([await publicListing(listing.slug), await publicGet('/listings')])
    expect(seen).not.toMatch(/remainingSeconds|priceKobo|"promotion"/)
  })
})
