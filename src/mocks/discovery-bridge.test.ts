import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { setApiModeOverride, setAreaOverrides } from '@/lib/features'
import { areaOf } from '@/mocks/areas'
import { discoveryBridge } from '@/mocks/handlers'
import { server } from '@/test/msw/server'
import { publicGet } from '@/test/public-api'
import type { ListingDetail, Paginated, ListingSummary, PublicProfile } from '@/types/api'

const API = import.meta.env.VITE_API_BASE_URL

/** Stands in for staging: answers any listing or person the bridge leaves alone. */
const staging = [
  http.get(`${API}/listings/:slug`, ({ params }) =>
    HttpResponse.json({ success: true, data: { slug: String(params.slug), from: 'staging' }, request_id: 'r' }),
  ),
  http.get(`${API}/users/:id/listings`, () =>
    HttpResponse.json({
      success: true,
      data: { items: [], nextCursor: null, total: 0, from: 'staging' },
      request_id: 'r',
    }),
  ),
  http.get(`${API}/users/:id`, ({ params }) =>
    HttpResponse.json({ success: true, data: { id: String(params.id), from: 'staging' }, request_id: 'r' }),
  ),
]

/** Hybrid with listings on the real API, and selling (and its mock listings) still on the mock. */
function hybrid() {
  setApiModeOverride('hybrid')
  setAreaOverrides({ discovery: 'live', auth: 'mock' })
  server.use(...discoveryBridge, ...staging)
}

type Tagged = { from?: string }

describe('hybrid bridge for listings the mock areas made', () => {
  it('belongs to the feed area, which stays on the mock, so it never runs in production', () => {
    // The feed, promotions and offers on the mock all point at the mock's own listings and members
    expect(discoveryBridge.map(areaOf)).toEqual(['feed', 'feed', 'feed'])
  })

  it('serves a listing the mock knows, so links from My listings or the feed still open', async () => {
    hybrid()

    const listing = await publicGet<ListingDetail & Tagged>('/listings/iphone-12-pro-128gb')

    expect(listing.from).toBeUndefined()
    expect(listing.title).toBeTruthy()
    expect(listing.seller.displayName).toBeTruthy()
  })

  it('sends any other listing to the real API', async () => {
    hybrid()

    expect(await publicGet<Tagged>('/listings/seed-iphone-12-lekki')).toMatchObject({ from: 'staging' })
  })

  it('serves a mock member and their listings, and sends anyone else to the real API', async () => {
    hybrid()

    expect((await publicGet<PublicProfile & Tagged>('/users/u-tolu')).from).toBeUndefined()
    expect((await publicGet<Paginated<ListingSummary> & Tagged>('/users/u-tolu/listings')).from).toBeUndefined()
    expect(await publicGet<Tagged>('/users/cmxz2c2xn000hsbbfwqpp8ppr')).toMatchObject({ from: 'staging' })
    expect(await publicGet<Tagged>('/users/cmxz2c2xn000hsbbfwqpp8ppr/listings')).toMatchObject({ from: 'staging' })
  })

  it('steps aside while listings are mocked, leaving them to the discovery mock', async () => {
    server.use(...discoveryBridge, ...staging)

    expect(await publicGet<Tagged>('/listings/iphone-12-pro-128gb')).toMatchObject({ from: 'staging' })
  })
})
