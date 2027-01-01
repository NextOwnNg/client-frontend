import { describe, expect, it } from 'vitest'
import { isApiError } from '@/lib/api/api-error'
import { fetchRuntimeConfig } from '@/features/config/api'
import { apiClient } from '@/lib/api/client'
import type { ListingDetail, ListingSuggestion, ListingSummary, Paginated, PublicProfile } from '@/types/api'

/** A public read on the live contract: `{ success, data, request_id }`. */
async function get<T>(path: string, params?: Record<string, string | number>): Promise<T> {
  const { data } = await apiClient.get<{ success: boolean; data: T; request_id: string }>(path, { params })
  expect(data.success).toBe(true)
  expect(typeof data.request_id).toBe('string')
  return data.data
}

const failure = (promise: Promise<unknown>) => promise.then(() => null).catch((e: unknown) => e)

describe('mock API', () => {
  it('serves the mock catalog, from which the app builds runtime config with pilot defaults', async () => {
    const data = await fetchRuntimeConfig()

    expect(data.categories.map((c) => c.id)).toEqual(['phones', 'laptops', 'gaming', 'home'])
    expect(data.offerLifetimeHours).toBe(72)
    expect(data.quickSellOptionsHours).toEqual([24, 48, 72, 168])
    expect(data.photoLimits).toEqual({ min: 1, max: 8 })
  })

  it('filters listings by category and marks every one as sample data', async () => {
    const data = await get<Paginated<ListingSummary>>('/listings', { category: 'phones' })

    expect(data.items.length).toBeGreaterThan(0)
    expect(data.items.every((l) => l.categoryId === 'phones')).toBe(true)
    expect(data.items.every((l) => l.sample)).toBe(true)
  })

  it('filters listings by several categories at once', async () => {
    const data = await get<Paginated<ListingSummary>>('/listings', { category: 'phones,gaming' })

    expect(new Set(data.items.map((l) => l.categoryId))).toEqual(new Set(['phones', 'gaming']))
  })

  it('filters listings by several areas at once', async () => {
    const data = await get<Paginated<ListingSummary>>('/listings', { area: 'umuahia-central,port-harcourt-central' })

    expect(new Set(data.items.map((l) => l.areaName))).toEqual(new Set(['Central Umuahia', 'Central Port Harcourt']))
  })

  it('filters listings by trade mode', async () => {
    const swaps = await get<Paginated<ListingSummary>>('/listings', { mode: 'SWAP' })

    expect(swaps.items.length).toBeGreaterThan(0)
    expect(swaps.items.every((l) => l.acceptedModes.includes('SWAP'))).toBe(true)
  })

  it('pages with a cursor until there is none', async () => {
    const first = await get<Paginated<ListingSummary>>('/listings')
    expect(first.nextCursor).not.toBeNull()

    const seen = [...first.items]
    let cursor = first.nextCursor
    while (cursor) {
      const next = await get<Paginated<ListingSummary>>('/listings', { cursor })
      seen.push(...next.items)
      cursor = next.nextCursor
    }
    expect(seen).toHaveLength(first.total!)
    expect(new Set(seen.map((l) => l.id)).size).toBe(seen.length)
  })

  it('refuses what the server refuses: an unknown parameter, a bad cursor and a minimum above the maximum', async () => {
    const unknown = await failure(get('/listings', { limit: 1 }))
    const cursor = await failure(get('/listings', { cursor: 'bogus' }))
    const prices = await failure(get('/listings', { price_min: 5000, price_max: 100 }))

    expect(unknown).toMatchObject({ status: 422, code: 'VALIDATION_ERROR' })
    expect(cursor).toMatchObject({ status: 422 })
    expect(isApiError(cursor) && cursor.fieldErrors?.cursor).toBeTruthy()
    expect(prices).toMatchObject({ status: 422 })
    expect(isApiError(prices) && prices.fieldErrors?.price_min).toBeTruthy()
  })

  it('returns LISTING_NOT_FOUND for an unknown listing', async () => {
    const error = await failure(get('/listings/does-not-exist'))

    expect(isApiError(error) && error.status).toBe(404)
    expect(isApiError(error) && error.code).toBe('LISTING_NOT_FOUND')
  })

  it('combines several trade modes, conditions and a naira price range', async () => {
    const data = await get<Paginated<ListingSummary>>('/listings', {
      mode: 'CASH,SWAP',
      condition: 'GOOD,LIKE_NEW',
      price_min: 200000,
      price_max: 400000,
      sort: 'recent',
    })

    expect(data.items.length).toBeGreaterThan(0)
    for (const l of data.items) {
      expect(['GOOD', 'LIKE_NEW']).toContain(l.condition)
      // A price range only matches listings that have a price
      expect(l.askingKobo).not.toBeNull()
      expect(l.askingKobo!).toBeGreaterThanOrEqual(200_000_00)
      expect(l.askingKobo!).toBeLessThanOrEqual(400_000_00)
    }
    const times = data.items.map((l) => Date.parse(l.publishedAt))
    expect([...times].sort((a, b) => b - a)).toEqual(times)
  })

  it('treats Quick Sell as a mode alongside cash and swap', async () => {
    const data = await get<Paginated<ListingSummary>>('/listings', { mode: 'QUICK_SELL' })

    expect(data.items.length).toBeGreaterThan(0)
    expect(data.items.every((l) => l.urgencyEndsAt)).toBe(true)
  })

  it('serves full detail with several photos, defects and the public seller', async () => {
    const data = await get<ListingDetail>('/listings/iphone-12-pro-128gb')

    expect(data.images.length).toBeGreaterThanOrEqual(2)
    expect(data.images[0]?.url).toBe(data.cover.url)
    expect(data.defects.length).toBeGreaterThan(0)
    expect(data.seller.displayName).toBeTruthy()
    expect(data.description).toBeTruthy()
  })

  it('serves detail for unavailable listings so the page can say so', async () => {
    const reserved = await get<ListingDetail>('/listings/xbox-series-x')
    const closed = await get<ListingDetail>('/listings/ipad-32gb-older')

    expect(reserved.status).toBe('RESERVED')
    expect(closed.status).toBe('CLOSED')
  })

  it('strips a removed listing to a generic shell with no photos or seller', async () => {
    const data = await get<ListingDetail>('/listings/removed-sample-listing')

    expect(data.status).toBe('REMOVED')
    expect(data.images).toEqual([])
    expect(data.description).toBe('')
    expect(data.seller.displayName).toBe('')
  })

  it('never exposes a phone number or address in public detail', async () => {
    const data = await get<ListingDetail>('/listings/iphone-12-pro-128gb')
    const json = JSON.stringify(data).toLowerCase()

    expect(json).not.toMatch(/phone"\s*:\s*"|address|\+234|street/)
  })

  it('suggests matching titles and categories for a search, and nothing for one letter', async () => {
    const data = await get<ListingSuggestion[]>('/listings/suggest', { q: 'mac' })

    expect(data.length).toBeGreaterThan(0)
    expect(data.length).toBeLessThanOrEqual(6)
    expect(data.some((s) => s.kind === 'query' && s.label.toLowerCase().includes('mac'))).toBe(true)
    expect(await get('/listings/suggest', { q: 'm' })).toEqual([])
  })

  it('serves a person and their listings, and USER_NOT_FOUND for someone unknown', async () => {
    const person = await get<PublicProfile>('/users/u-tolu')
    const listings = await get<Paginated<ListingSummary>>('/users/u-tolu/listings')

    expect(person.displayName).toBeTruthy()
    expect(listings).toMatchObject({ nextCursor: null, total: listings.items.length })
    expect(await failure(get('/users/u-nobody'))).toMatchObject({ status: 404, code: 'USER_NOT_FOUND' })
    expect(await failure(get('/users/u-nobody/listings'))).toMatchObject({ status: 404, code: 'USER_NOT_FOUND' })
  })
})
