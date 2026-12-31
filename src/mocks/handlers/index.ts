import { http, HttpResponse, type RequestHandler } from 'msw'
import { mockCatalog } from '@/mocks/catalog'
import { categories, runtimeConfig } from '@/mocks/fixtures/config'
import { apiBaseUrl } from '@/lib/env'
import { apiMode } from '@/lib/env'
import { isAreaMocked } from '@/lib/features'
import { areaOf, assignArea } from '@/mocks/areas'
import { authDb } from '@/mocks/db/auth'
import { isPromoted, listingsDb, toSummary } from '@/mocks/db/listings'
import { promotionsDb } from '@/mocks/db/promotions'
import { authHandlers } from '@/mocks/handlers/auth'
import { communityHandlers } from '@/mocks/handlers/community'
import { network } from '@/mocks/handlers/network'
import { offersHandlers } from '@/mocks/handlers/offers'
import { transactionsHandlers } from '@/mocks/handlers/transactions'
import { trustHandlers } from '@/mocks/handlers/trust'
import { promotionsHandlers } from '@/mocks/handlers/promotions'
import { sellingHandlers } from '@/mocks/handlers/selling'
import type { ItemCondition, ListingDetail, ListingSuggestion, ListingSummary, Paginated } from '@/types/api'

const API = apiBaseUrl
const PAGE_SIZE = 12

/** Removed listings keep only what the page needs to say so (PRD FE-SEO-03: nothing indexable). */
/** Explore's search and filters, newest first; the promoted page uses the same ones. */
function filterListings(params: URLSearchParams): ListingDetail[] {
  const q = params.get('q')?.trim().toLowerCase()
  const categoryIds = list(params.get('category'))
  const areaNames = list(params.get('area')).map((id) => mockCatalog().areas.find((a) => a.id === id)?.name)
  const cityAreaNames = mockCatalog()
    .areas.filter((a) => list(params.get('city')).includes(a.cityId))
    .map((a) => a.name)
  const cities = list(params.get('city')).length > 0
  const sort = params.get('sort')
  const modes = list(params.get('mode'))
  const conditions = list(params.get('condition')) as ItemCondition[]
  const urgent = params.get('urgent') === 'true'
  const min = nairaParam(params.get('price_min'))
  const max = nairaParam(params.get('price_max'))

  return (
    listingsDb
      .details()
      // Public results only show listings that can take offers (PRD DSC-02).
      .filter((l) => l.status === 'ACTIVE')
      .filter((l) => !q || l.title.toLowerCase().includes(q))
      .filter((l) => categoryIds.length === 0 || categoryIds.includes(l.categoryId))
      .filter((l) => areaNames.length === 0 || areaNames.includes(l.areaName))
      .filter((l) => !cities || cityAreaNames.includes(l.areaName))
      // Modes widen each other: "For sale" or "Open to swap" or "Quick Sell"
      .filter(
        (l) =>
          modes.length === 0 ||
          modes.some((m) =>
            m === 'QUICK_SELL' ? Boolean(l.urgencyEndsAt) : l.acceptedModes.includes(m as 'CASH' | 'SWAP'),
          ),
      )
      .filter((l) => !urgent || Boolean(l.urgencyEndsAt))
      .filter((l) => conditions.length === 0 || conditions.includes(l.condition))
      .filter((l) => (min === null && max === null) || l.askingKobo !== null)
      .filter((l) => min === null || l.askingKobo! >= min)
      .filter((l) => max === null || l.askingKobo! <= max)
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
      // Price sorts keep newest first among equal prices; swap-only listings (no price) go last
      .sort((a, b) => {
        if (sort !== 'price_low' && sort !== 'price_high') return 0
        if (a.askingKobo === null || b.askingKobo === null)
          return a.askingKobo === null ? (b.askingKobo === null ? 0 : 1) : -1
        return sort === 'price_low' ? a.askingKobo - b.askingKobo : b.askingKobo - a.askingKobo
      })
  )
}

function page(matches: ListingDetail[], params: URLSearchParams): Paginated<ListingSummary> {
  const cursor = Number(params.get('cursor') || 0)
  const items = matches.slice(cursor, cursor + PAGE_SIZE).map(toSummary)
  const nextCursor = cursor + PAGE_SIZE < matches.length ? String(cursor + PAGE_SIZE) : null
  return { items, nextCursor, total: matches.length }
}

function toPublicDetail(listing: ListingDetail): ListingDetail {
  if (listing.status !== 'REMOVED') return listing
  return {
    ...listing,
    title: 'Listing removed',
    defectSummary: undefined,
    askingKobo: null,
    images: [],
    description: '',
    defects: [],
    repairs: undefined,
    accessories: undefined,
    desiredSwap: undefined,
    categoryFields: [],
    seller: { id: '', displayName: '', emailConfirmed: false, reviewCount: 0, areaName: listing.areaName },
  }
}

const list = (value: string | null) => (value ? value.split(',').filter(Boolean) : [])
const nairaParam = (value: string | null) => {
  const n = value === null ? NaN : Number(value)
  return Number.isFinite(n) && n >= 0 ? n * 100 : null
}

/** A success on the live contract: `{ success, data, request_id }`. */
const enveloped = (data: unknown) => HttpResponse.json({ success: true, data, request_id: crypto.randomUUID() })

/** The live server's 404s for public reads (checked on staging, 2026-12-26). */
const listingNotFound = () =>
  HttpResponse.json({ code: 'LISTING_NOT_FOUND', message: 'We couldn’t find that listing.' }, { status: 404 })
const userNotFound = () =>
  HttpResponse.json({ code: 'USER_NOT_FOUND', message: "We couldn't find that person." }, { status: 404 })

const invalid = (field: string, message: string) =>
  HttpResponse.json(
    { code: 'VALIDATION_ERROR', message: 'Check the submitted fields.', field_errors: { [field]: message } },
    { status: 422 },
  )

const LISTING_PARAMS = [
  'cursor',
  'q',
  'category',
  'city',
  'area',
  'mode',
  'condition',
  'price_min',
  'price_max',
  'sort',
]
const MODES = ['CASH', 'SWAP', 'QUICK_SELL']
const CONDITIONS = ['LIKE_NEW', 'GOOD', 'FAIR', 'FOR_PARTS']

/** A cursor the mock handed out: an offset into the results. */
const badCursor = (params: URLSearchParams) => {
  const cursor = params.get('cursor')
  return cursor !== null && cursor !== '' && !/^\d+$/.test(cursor)
}

/**
 * The live server rejects what it doesn't know (staging, 2026-12-26): any other parameter, lower-case or
 * unknown modes and conditions, prices that aren't whole naira, a minimum above the maximum, a bad cursor.
 */
function refuseListingQuery(params: URLSearchParams) {
  for (const key of params.keys()) {
    if (!LISTING_PARAMS.includes(key)) return invalid(key, `property ${key} should not exist`)
  }
  if (list(params.get('mode')).some((m) => !MODES.includes(m))) {
    return invalid('mode', `each value in mode must be one of the following values: ${MODES.join(', ')}`)
  }
  if (list(params.get('condition')).some((c) => !CONDITIONS.includes(c))) {
    return invalid('condition', `each value in condition must be one of the following values: ${CONDITIONS.join(', ')}`)
  }
  for (const key of ['price_min', 'price_max']) {
    const value = params.get(key)
    if (value !== null && !/^\d+$/.test(value)) return invalid(key, `${key} must be a whole number of naira`)
  }
  const min = params.get('price_min')
  const max = params.get('price_max')
  if (min !== null && max !== null && Number(min) > Number(max)) {
    return invalid('price_min', 'Enter a minimum no greater than the maximum.')
  }
  if (badCursor(params)) return invalid('cursor', 'Use a valid listing page cursor.')
  return null
}

export const handlers: RequestHandler[] = [
  ...authHandlers,
  ...sellingHandlers,
  ...offersHandlers,
  ...transactionsHandlers,
  ...communityHandlers,
  ...trustHandlers,
  ...promotionsHandlers,

  // The catalog on the live contract: wrapped, cities with their areas, categories with their fields
  http.get(`${API}/cities`, async () => {
    const failure = await network()
    if (failure) return failure
    return enveloped(
      runtimeConfig.cities.map((c) => ({
        ...c,
        slug: c.id,
        areas: runtimeConfig.areas.filter((a) => a.cityId === c.id).map(({ id, name }) => ({ id, name, slug: id })),
      })),
    )
  }),
  http.get(`${API}/categories`, async () => {
    const failure = await network()
    if (failure) return failure
    return enveloped(
      categories.map((c) => ({ ...c, slug: c.id, isActive: true, createdAt: '2026-10-01T00:00:00.000Z' })),
    )
  }),
  // Staging's shape (2026-12-31): no support contacts or social links set yet
  http.get(`${API}/config`, async () => {
    const failure = await network()
    if (failure) return failure
    return enveloped({
      termsVersion: authDb.termsVersion(),
      offerLifetimeHours: runtimeConfig.offerLifetimeHours,
      quickSellOptionsHours: runtimeConfig.quickSellOptionsHours,
      reservationLengthDays: runtimeConfig.reservationDays,
      photoLimits: runtimeConfig.photoLimits,
      support: { email: null, phone: null, whatsapp: null },
      socialLinks: [],
    })
  }),

  http.get(`${API}/listings/suggest`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const q = new URL(request.url).searchParams.get('q')?.trim().toLowerCase() ?? ''
    if (q.length < 2) return enveloped([])

    const titles = [
      ...new Set(
        listingsDb
          .details()
          .filter((l) => l.status === 'ACTIVE' && l.title.toLowerCase().includes(q))
          .map((l) => l.title),
      ),
    ]
    const suggestions: ListingSuggestion[] = [
      ...categories
        .filter((c) => c.name.toLowerCase().includes(q))
        .map((c) => ({ kind: 'category' as const, label: c.name, categoryId: c.id })),
      ...titles.map((label) => ({ kind: 'query' as const, label })),
    ]
    return enveloped(suggestions.slice(0, 6))
  }),

  // Before `/listings/:slug`, which would otherwise take "promoted" as a slug
  http.get(`${API}/listings/promoted`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const params = new URL(request.url).searchParams
    const order = promotionsDb.promotedIds()
    const matches = filterListings(params)
      .filter((l) => order.includes(l.id))
      .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    return HttpResponse.json(page(matches, params))
  }),

  http.get(`${API}/listings`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const params = new URL(request.url).searchParams
    return refuseListingQuery(params) ?? enveloped(page(filterListings(params), params))
  }),

  http.get(`${API}/listings/:slug`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    return listingResponse(listingsDb.byIdOrSlug(String(params.slug))?.detail)
  }),

  http.get(`${API}/users/:id`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    return profileResponse(String(params.id))
  }),

  http.get(`${API}/users/:id/listings`, async ({ params, request }) => {
    const failure = await network()
    if (failure) return failure
    return userListingsResponse(String(params.id), new URL(request.url).searchParams)
  }),
]

/** GET /listings/:slugOrId as the live server answers it. */
function listingResponse(listing: ListingDetail | undefined) {
  // Drafts and listings under review aren't public yet
  if (!listing || listing.status === 'DRAFT' || listing.status === 'PENDING_REVIEW') return listingNotFound()
  if (listing.status === 'REMOVED') return enveloped(toPublicDetail(listing))
  const { avatarUrl } = authDb.seller(listing.seller.id)
  return enveloped({
    ...listing,
    promoted: isPromoted(listing),
    // Like the server, nothing says whether the viewer blocked the seller: the app reads its own blocks
    seller: { ...listing.seller, ...(avatarUrl && { avatarUrl }) },
  })
}

function profileResponse(id: string) {
  const profile = authDb.publicProfile(id)
  return profile ? enveloped(profile) : userNotFound()
}

function userListingsResponse(id: string, query: URLSearchParams) {
  if (!authDb.publicProfile(id)) return userNotFound()
  if (badCursor(query)) return invalid('cursor', 'Use a valid listing page cursor.')
  const items = listingsDb
    .details()
    .filter((l) => l.seller.id === id && l.status === 'ACTIVE')
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  return enveloped(page(items, query))
}

/**
 * Hybrid only. Mock areas (offers, feed posts, promotions) still point at the mock's own listings and members, which the real API has never heard of. These
 * answer for those ids only; anything else falls through to the real API. They belong to the feed area, which
 * stays on the mock for good (feed posts, promotions and offers point at mock listings), and production never
 * registers it (the feed is hidden there).
 */
export const discoveryBridge: RequestHandler[] = [
  assignArea(
    http.get(`${API}/listings/:slug`, ({ params }) => {
      if (isAreaMocked('discovery')) return undefined
      const listing = listingsDb.byIdOrSlug(String(params.slug))?.detail
      return listing ? listingResponse(listing) : undefined
    }),
    'feed',
  ),
  assignArea(
    http.get(`${API}/users/:id/listings`, ({ params, request }) => {
      const id = String(params.id)
      if (isAreaMocked('discovery') || !authDb.publicProfile(id)) return undefined
      return userListingsResponse(id, new URL(request.url).searchParams)
    }),
    'feed',
  ),
  assignArea(
    http.get(`${API}/users/:id`, ({ params }) => {
      const id = String(params.id)
      if (isAreaMocked('discovery') || !authDb.publicProfile(id)) return undefined
      return profileResponse(id)
    }),
    'feed',
  ),
]

handlers.push(...discoveryBridge)

export function mockHandlers(): RequestHandler[] {
  return handlers.filter((handler) => {
    const area = areaOf(handler)
    return area ? isAreaMocked(area) : apiMode === 'mock'
  })
}
