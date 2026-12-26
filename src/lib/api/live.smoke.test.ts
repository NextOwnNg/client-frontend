import { http, passthrough } from 'msw'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { passwordResetRequestedSchema, sessionStartResponseSchema } from '@/lib/api/contract-gaps'
import { isApiError } from '@/lib/api/api-error'
import { getCsrf } from '@/lib/api/csrf'
import { parseGap, unwrap, unwrapUnknown } from '@/lib/api/envelope'
import {
  authControllerCreateSession,
  authControllerRequestPasswordReset,
  citiesControllerListActive,
  client,
  publicCategoriesControllerList,
  publicListingsControllerGetBySlugOrId,
  publicListingsControllerList,
  publicListingsControllerSuggest,
  publicUsersControllerGetListings,
  listingsControllerCreateDraft,
  listingsControllerDeleteDraft,
  listingsControllerGetMine,
  listingsControllerListMine,
  listingsControllerUpdateDraft,
  mediaControllerUpload,
} from '@/lib/api/sdk'
import { toListingBody, toOwnListing } from '@/features/selling/own-listing-dto'
import { toListingDetail, toListingPage, toSuggestion } from '@/features/listings/listing-dto'
import { toApiParams, defaultFilters } from '@/features/listings/filters'
import { server } from '@/test/msw/server'

/**
 * Reads real data from the staging API through the generated SDK. Skipped unless LIVE_API=1:
 *   LIVE_API=1 npx vitest run src/lib/api/live.smoke.test.ts
 * Node's HTTP adapter is used because jsdom would enforce CORS, which the API doesn't allow for other
 * origins (the browser app goes through the same-origin proxy instead).
 */
const STAGING = process.env.LIVE_API_ORIGIN ?? 'https://nextown-server-60br.onrender.com'

describe.skipIf(!process.env.LIVE_API)('staging API', () => {
  beforeAll(() => client.setConfig({ baseURL: STAGING, adapter: 'http', timeout: 90_000 }))
  // The suite's afterEach resets MSW handlers, so let every test's requests through again
  beforeEach(() => server.use(http.all('*', () => passthrough())))

  it('reads the pilot cities and the categories', async () => {
    const cities = unwrap(await citiesControllerListActive())
    expect(cities.map((c) => c.name)).toEqual(expect.arrayContaining(['Aba', 'Umuahia', 'Port Harcourt']))

    const categories = unwrap(await publicCategoriesControllerList())
    expect(categories.length).toBeGreaterThan(0)
    expect(categories[0]).toHaveProperty('fields')
  }, 120_000)

  // Creates one unverified throwaway account per run (client-check-smoke-*@example.com); nothing is emailed to
  // a real person. Sign-in is limited to 10 a minute, so this runs three auth calls at most.
  it('answers sign-up with an email challenge, as our contract-gaps schema expects', async () => {
    const email = `client-check-smoke-${Date.now()}@example.com`
    const res = await authControllerCreateSession({
      body: { email, password: 'Sturdy-pass-2026', createAccount: true },
    })
    const outcome = parseGap(sessionStartResponseSchema, unwrapUnknown(res), 'POST /auth/session')
    expect(outcome).toMatchObject({ next_step: 'verify_email', resendAfterSeconds: 60 })
  }, 120_000)

  it('answers an unknown email with ACCOUNT_NOT_FOUND on sign-in and a null token on reset', async () => {
    const email = `nobody-${Date.now()}@example.com`
    await expect(authControllerCreateSession({ body: { email, password: 'Sturdy-pass-2026' } })).rejects.toMatchObject({
      status: 401,
      code: 'ACCOUNT_NOT_FOUND',
    })

    const res = await authControllerRequestPasswordReset({ body: { email } })
    const sent = parseGap(passwordResetRequestedSchema, unwrapUnknown(res), 'POST /auth/password/reset/request')
    expect(sent).toMatchObject({ challengeToken: null, next_step: 'check_email' })
  }, 120_000)

  // Read-only: Phase 2 discovery, through the same mappers and filter converter the app uses
  it('lists, filters, opens and suggests real listings, and pages a seller’s listings', async () => {
    const page = toListingPage(unwrap(await publicListingsControllerList()))
    expect(page.items.length).toBeGreaterThan(0)
    const first = page.items[0]!
    expect(first.promoted).toBe(false)

    // Every parameter the converter sends is one the server accepts (it rejects unknown ones)
    const filters = { ...defaultFilters, modes: ['CASH', 'SWAP'] as const, conditions: ['GOOD'] as const }
    const query = toApiParams({
      ...filters,
      modes: [...filters.modes],
      conditions: [...filters.conditions],
      priceMin: 1,
    })
    // Comma lists for mode and condition, whole-naira prices: a 422 here would fail the test
    const filtered = unwrap(await publicListingsControllerList({ query }))
    expect(Array.isArray(filtered.items)).toBe(true)

    const detail = toListingDetail(
      unwrap(await publicListingsControllerGetBySlugOrId({ path: { slugOrId: first.slug } })),
    )
    expect(detail.seller.displayName).toBeTruthy()
    expect(detail.seller).not.toHaveProperty('rating')

    const sellerListings = unwrap(await publicUsersControllerGetListings({ path: { id: detail.seller.id } }))
    expect(sellerListings.items.some((l) => l.id === detail.id)).toBe(true)

    const suggestions = unwrap(await publicListingsControllerSuggest({ query: { q: first.title.slice(0, 3) } }))
    expect(suggestions.map(toSuggestion).filter(Boolean).length).toBeGreaterThan(0)
  }, 120_000)

  it('answers an unknown listing with LISTING_NOT_FOUND and a bad cursor with a 422 on cursor', async () => {
    await expect(
      publicListingsControllerGetBySlugOrId({ path: { slugOrId: `nope-${Date.now()}` } }),
    ).rejects.toMatchObject({
      status: 404,
      code: 'LISTING_NOT_FOUND',
    })
    const stale = await publicListingsControllerList({ query: { cursor: 'bogus' } }).catch((e: unknown) => e)
    expect(stale).toMatchObject({ status: 422 })
    expect(isApiError(stale) && stale.fieldErrors?.cursor).toBeTruthy()
  }, 120_000)
})

/**
 * Phase 3 selling against staging. Needs a verified, onboarded staging account, which can't be made without an
 * inbox, so it's skipped unless one is given:
 *   LIVE_API=1 LIVE_API_EMAIL=… LIVE_API_PASSWORD=… npx vitest run src/lib/api/live.smoke.test.ts
 * It makes one draft with one photo and deletes it again; it never publishes (that would reach staff review).
 */
describe.skipIf(!process.env.LIVE_API || !process.env.LIVE_API_EMAIL || !process.env.LIVE_API_PASSWORD)(
  'staging selling (verified account)',
  () => {
    // Node's HTTP adapter keeps no cookie jar: carry the session cookies by hand
    let cookies = new Map<string, string>()
    beforeAll(() => {
      client.setConfig({ baseURL: STAGING, adapter: 'http', timeout: 90_000 })
      client.instance.interceptors.response.use((res) => {
        for (const line of res.headers['set-cookie'] ?? []) {
          const [pair = ''] = line.split(';')
          const [name = '', ...value] = pair.split('=')
          cookies = new Map(cookies).set(name.trim(), value.join('='))
        }
        return res
      })
      client.instance.interceptors.request.use((config) => {
        if (cookies.size) config.headers.set('Cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '))
        return config
      })
    })
    beforeEach(() => server.use(http.all('*', () => passthrough())))

    it('makes a draft, adds a photo, saves, reads it back and deletes it, through the app’s mappers', async () => {
      await authControllerCreateSession({
        body: { email: process.env.LIVE_API_EMAIL!, password: process.env.LIVE_API_PASSWORD! },
      })

      // The interceptor sends the token too; the generated types want it named on each write
      const csrf = () => ({ 'X-CSRF-Token': getCsrf().session ?? '' })

      const draft = toOwnListing(
        unwrap(await listingsControllerCreateDraft({ headers: csrf(), body: toListingBody({ title: 'Smoke test' }) })),
      )
      expect(draft).toMatchObject({ status: 'DRAFT', title: 'Smoke test', promotion: null })

      // A 1×1 PNG: the server verifies the bytes, so it must be a real image
      const png = Uint8Array.from(
        atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
        (c) => c.charCodeAt(0),
      )
      const media = unwrap(
        await mediaControllerUpload({
          headers: csrf(),
          body: { file: new Blob([png], { type: 'image/png' }), alt: 'Smoke test photo' },
        }),
      )
      expect(media).toMatchObject({ alt: 'Smoke test photo' })

      const saved = toOwnListing(
        unwrap(
          await listingsControllerUpdateDraft({
            headers: csrf(),
            path: { id: draft.id },
            body: toListingBody({ photos: [media], condition: 'GOOD' }),
          }),
        ),
      )
      expect(saved.photos.map((p) => p.id)).toEqual([media.id])

      const mine = unwrap(await listingsControllerListMine()).map(toOwnListing)
      expect(mine.some((l) => l.id === draft.id)).toBe(true)

      await listingsControllerDeleteDraft({ headers: csrf(), path: { id: draft.id } })
      await expect(listingsControllerGetMine({ path: { id: draft.id } })).rejects.toMatchObject({ status: 404 })
    }, 180_000)
  },
)
