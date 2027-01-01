import { describe, expect, it } from 'vitest'
import { isApiError } from '@/lib/api/api-error'
import { apiClient } from '@/lib/api/client'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { CHANGES_SAMPLE_ID, mockListings } from '@/mocks/db/listings'
import type { ListingDetail, ListingSummary, MediaRef, OwnListing, Paginated } from '@/types/api'
import { publicGet } from '@/test/public-api'

/** Selling reads and writes on the live contract: the `data` inside `{ success, data, request_id }`. */
const send = {
  async get<T>(url: string) {
    const res = await apiClient.get<{ data: T }>(url)
    return { ...res, data: res.data.data }
  },
  async post<T>(url: string, body?: unknown) {
    const res = await apiClient.post<{ data: T }>(url, body)
    return { ...res, data: res.data.data }
  },
  async patch<T>(url: string, body?: unknown) {
    const res = await apiClient.patch<{ data: T }>(url, body)
    return { ...res, data: res.data.data }
  },
}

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

async function upload(type = 'image/jpeg', bytes = 2_000, alt: string | null = 'Front of the item') {
  const form = new FormData()
  form.append('file', new File([new Uint8Array(bytes)], 'photo', { type }))
  if (alt !== null) form.append('alt', alt)
  return send.post<MediaRef>('/media', form)
}

async function completeDraft() {
  const photo = (await upload()).data
  const { data: draft } = await send.post<OwnListing>('/listings', { title: 'Galaxy S21 · 128GB' })
  const { data } = await send.patch<OwnListing>(`/listings/${draft.id}`, {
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
  return data
}

describe('mock selling API', () => {
  it('stores an uploaded photo and serves it back', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { data, status } = await upload()

    expect(status).toBe(201)
    expect(data).toMatchObject({ alt: 'Front of the item' })
    expect(data.width).toBeGreaterThan(0)
    expect((await apiClient.get(data.url.replace(/^.*\/api/, ''), { responseType: 'arraybuffer' })).status).toBe(200)
  })

  it('refuses an unsupported or oversized photo', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)

    // The live API: a wrong type or missing alt text is a 422, over 5 MB a 413
    expect((await fail(upload('image/gif'))).status).toBe(422)
    expect((await fail(upload('image/jpeg', 2_000, null))).fieldErrors?.alt).toBeTruthy()
    expect((await fail(upload('image/jpeg', 5 * 1024 * 1024 + 1))).status).toBe(413)
  })

  it('keeps an incomplete draft and lists it as the owner’s', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { data: draft } = await send.post<OwnListing>('/listings', { title: 'Headphones' })

    expect(draft.status).toBe('DRAFT')
    const { data: mine } = await send.get<OwnListing[]>('/me/listings')
    expect(mine.find((l) => l.id === draft.id)?.title).toBe('Headphones')
    expect((await fail(send.get(`/listings/${draft.slug}`))).status).toBe(404)
  })

  it('refuses to publish an incomplete draft, naming each missing field', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { data: draft } = await send.post<OwnListing>('/listings', { title: 'Headphones' })
    const error = await fail(send.post(`/listings/${draft.id}/publish`))

    expect(error.code).toBe('VALIDATION_ERROR')
    expect(Object.keys(error.fieldErrors ?? {})).toEqual(
      expect.arrayContaining(['photos', 'condition', 'defects', 'ownershipConfirmed', 'modes']),
    )
  })

  it('publishes for review, then shows the listing publicly once approved', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const draft = await completeDraft()

    const { data: published } = await send.post<OwnListing>(`/listings/${draft.id}/publish`)
    expect(published.status).toBe('PENDING_REVIEW')
    expect(published.slug).toMatch(/^galaxy-s21-128gb/)

    mockListings.approvePending()
    const results = await publicGet<Paginated<ListingSummary>>('/listings?q=galaxy%20s21')
    expect(results.items.map((l) => l.id)).toContain(draft.id)
    const detail = await publicGet<ListingDetail>(`/listings/${published.slug}`)
    expect(detail.seller.displayName).toBe('Tolu A.')
    expect(detail.defects).toEqual([])
  })

  it('refuses a second active listing of the same item, pointing at the first', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const first = await completeDraft()
    const { data: live } = await send.post<OwnListing>(`/listings/${first.id}/publish`)
    const second = await completeDraft()

    const error = await fail(send.post(`/listings/${second.id}/publish`))
    expect(error.status).toBe(409)
    expect(error.code).toBe('DUPLICATE_ITEM')
    expect(error.details?.existingSlug).toBe(live.slug)
  })

  it('starts a Quick Sell deadline on publish and renews an expired listing', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    mockListings.publishLive(true)
    const draft = await completeDraft()
    await send.patch(`/listings/${draft.id}`, { quickSell: true, quickSellHours: 48 })

    const { data: live } = await send.post<OwnListing>(`/listings/${draft.id}/publish`)
    expect(live.status).toBe('ACTIVE')
    const hours = (Date.parse(live.urgencyEndsAt!) - Date.now()) / 3_600_000
    expect(Math.round(hours)).toBe(48)

    mockListings.expire(draft.id)
    const { data: renewed } = await send.post<OwnListing>(`/listings/${draft.id}/renew`, { quickSellHours: 24 })
    expect(renewed.status).toBe('ACTIVE')
    expect(Math.round((Date.parse(renewed.urgencyEndsAt!) - Date.now()) / 3_600_000)).toBe(24)
  })

  it('closes a listing and discards a draft', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { data: mine } = await send.get<OwnListing[]>('/me/listings')
    const active = mine.find((l) => l.status === 'ACTIVE')!

    expect((await send.post<OwnListing>(`/listings/${active.id}/close`)).data.status).toBe('CLOSED')

    const { data: draft } = await send.post<OwnListing>('/listings', { title: 'To discard' })
    await apiClient.delete(`/listings/${draft.id}`)
    expect((await fail(send.get(`/me/listings/${draft.id}`))).status).toBe(404)
  })

  it('reads a published listing in the wizard shape, but changes drafts only, as the live API does', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { data: own } = await send.get<OwnListing>('/me/listings/l1')

    expect(own).toMatchObject({ title: 'iPhone 12 Pro · 128GB', categoryId: 'phones', ownershipConfirmed: true })
    const error = await fail(send.patch(`/listings/${own.id}`, { askingKobo: 36_000_000 }))
    expect(error.status).toBe(409)
    expect((await publicGet<ListingDetail>(`/listings/${own.slug}`)).askingKobo).toBe(own.askingKobo)
  })

  it('returns a listing already live when it is submitted again', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { data: own } = await send.get<OwnListing>('/me/listings/l1')

    const { data: again } = await send.post<OwnListing>(`/listings/${own.id}/publish`)

    expect(again).toMatchObject({ id: own.id, status: 'ACTIVE', slug: own.slug })
  })

  it('renews only with a Quick Sell length, which the live API requires', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { data: mine } = await send.get<OwnListing[]>('/me/listings')
    const active = mine.find((l) => l.status === 'ACTIVE')!
    mockListings.expire(active.id)

    expect((await fail(send.post(`/listings/${active.id}/renew`, {}))).fieldErrors?.quickSellHours).toBeTruthy()
    expect((await send.post<OwnListing>(`/listings/${active.id}/renew`, { quickSellHours: 72 })).data).toMatchObject({
      status: 'ACTIVE',
      quickSell: true,
      quickSellHours: 72,
    })
  })

  it("never lets someone edit another member's listing", async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const mine = await send.get<OwnListing[]>('/me/listings')
    expect(mine.data.every((l) => l.id !== 'l3')).toBe(true)

    // Someone else's listing is "not found", so its existence isn't revealed (QA-16)
    expect(await fail(send.patch('/listings/l3', { title: 'Mine now' }))).toMatchObject({
      status: 404,
      code: 'LISTING_NOT_FOUND',
    })
  })

  it('gives the sample member a listing sent back for changes', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { data: mine } = await send.get<OwnListing[]>('/me/listings')
    const sentBack = mine.find((l) => l.id === CHANGES_SAMPLE_ID)

    expect(sentBack).toMatchObject({
      status: 'DRAFT',
      review: {
        outcome: 'changes_needed',
        reasonLabel: 'Photos missing or unclear',
        message:
          'The photos are too dark to see the condition of the buttons. Please add two clear photos taken in daylight.',
      },
    })
    expect(mine.filter((l) => l.id !== CHANGES_SAMPLE_ID).every((l) => l.review === null)).toBe(true)
  })

  it('keeps the review when the seller edits the draft', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const before = (await send.get<OwnListing>(`/me/listings/${CHANGES_SAMPLE_ID}`)).data.review

    await send.patch(`/listings/${CHANGES_SAMPLE_ID}`, { title: 'Nintendo Switch Lite · Coral, boxed' })

    const { data } = await send.get<OwnListing>(`/me/listings/${CHANGES_SAMPLE_ID}`)
    expect(data.title).toBe('Nintendo Switch Lite · Coral, boxed')
    expect(data.review).toEqual(before)
  })

  it('reads photos by id, as the server does, and answers with their addresses', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const before = (await send.get<OwnListing>(`/me/listings/${CHANGES_SAMPLE_ID}`)).data.photos[0]!

    const { data } = await send.patch<OwnListing>(`/listings/${CHANGES_SAMPLE_ID}`, {
      photos: [
        { id: before.id, alt: 'Front, in daylight' },
        { id: 'm-new', alt: 'Back' },
      ],
    })

    expect(data.photos[0]).toEqual({ ...before, alt: 'Front, in daylight' })
    expect(data.photos[1]).toMatchObject({ id: 'm-new', alt: 'Back' })
    expect(data.photos[1]!.url).toMatch(/\/media\/m-new$/)
  })

  it('always sends a resubmission back for review', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    mockListings.publishLive(true)

    const { data } = await send.post<OwnListing>(`/listings/${CHANGES_SAMPLE_ID}/publish`)

    expect(data.status).toBe('PENDING_REVIEW')
    expect(data.review?.outcome).toBe('changes_needed')
  })

  it('never shows review data on public reads', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    await send.post(`/listings/${CHANGES_SAMPLE_ID}/publish`)
    mockListings.approvePending()
    const { data: mine } = await send.get<OwnListing>(`/me/listings/${CHANGES_SAMPLE_ID}`)

    const pages = [
      await publicGet('/listings'),
      await publicGet(`/listings/${mine.slug}`),
      await publicGet('/users/u-tolu/listings'),
    ]
    // `reviewCount` (the seller's ratings) is public; the listing's own review is not
    expect(JSON.stringify(pages)).not.toMatch(/"review"|reasonLabel|changes_needed/)
  })

  it('needs a session for every selling request', async () => {
    expect((await fail(send.get('/me/listings'))).status).toBe(401)
    expect((await fail(send.post('/listings', { title: 'x' }))).status).toBe(401)
  })
})
