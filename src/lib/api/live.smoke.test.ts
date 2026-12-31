import { http, passthrough } from 'msw'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { sessionStartResponseSchema } from '@/lib/api/contract-gaps'
import { isApiError } from '@/lib/api/api-error'
import { getCsrf } from '@/lib/api/csrf'
import { parseGap, unwrap, unwrapUnknown } from '@/lib/api/envelope'
import {
  authControllerCreateSession,
  authControllerGetAppeal,
  authControllerGetMe,
  configApiControllerGet,
  memberReviewsControllerListMemberReviews,
  transactionsControllerList,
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
  offersControllerAccept,
  offersControllerCounter,
  offersControllerCreate,
  offersControllerGetMine,
  offersControllerWithdraw,
  reportReasonCodesControllerList,
  reportsControllerCreate,
  transactionsControllerConfirm,
  transactionsControllerCreateReview,
  transactionsControllerGet,
  transactionsControllerListReviews,
} from '@/lib/api/sdk'
import { toServerSettings } from '@/features/config/config-dto'
import { toMyReviews } from '@/features/transactions/my-reviews-dto'
import { toTransaction } from '@/features/transactions/transaction-dto'
import { toAppeal } from '@/features/trust/appeal-dto'
import { reasonOptions } from '@/features/trust/copy'
import { toReceipt } from '@/features/trust/report-contract'
import { toOffer } from '@/features/offers/offer-dto'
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

/**
 * Node's HTTP adapter keeps no cookie jar, so the signed-in blocks carry session cookies by hand. One jar, set
 * up once, so blocks don't stack interceptors; signing in empties it, so each sign-in is its own session.
 */
let cookies = new Map<string, string>()
let jarReady = false
function useCookieJar() {
  client.setConfig({ baseURL: STAGING, adapter: 'http', timeout: 90_000 })
  if (jarReady) return
  jarReady = true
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
}

async function signIn(email: string, password: string) {
  cookies = new Map()
  await authControllerCreateSession({ body: { email, password } })
}

/** The interceptor sends the token too; the generated types want it named on each write. */
const csrf = () => ({ 'X-CSRF-Token': getCsrf().session ?? '' })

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

  it('reads the pilot settings and terms version from /config', async () => {
    const settings = toServerSettings(unwrapUnknown(await configApiControllerGet()))

    expect(settings.termsVersion).toEqual(expect.any(String))
    expect(settings.offerLifetimeHours).toBeGreaterThan(0)
    expect(settings.photoLimits.min).toBeLessThanOrEqual(settings.photoLimits.max)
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
    // Documented since 2026-12-28 as PasswordResetChallengeResponseDto
    expect(unwrap(res)).toMatchObject({ challengeToken: null, next_step: 'check_email' })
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

  it('lists the report reason codes the report form offers', async () => {
    // The document doesn't describe this response; staging sends { success, data: [{ code, label }] }
    const codes = unwrapUnknown(await reportReasonCodesControllerList()) as { code: string; label: string }[]
    expect(codes.map((c) => c.code)).toEqual(expect.arrayContaining(['SCAM_OR_FRAUD', 'NO_SHOW', 'OTHER']))
    // Every code becomes an option somewhere, with "Something else" last
    expect(reasonOptions(codes, 'listing').at(-1)?.value).toBe('OTHER')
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
    beforeAll(useCookieJar)
    beforeEach(() => server.use(http.all('*', () => passthrough())))

    it('reads the member’s terms version, reviews and appeal through the app’s readers', async () => {
      await signIn(process.env.LIVE_API_EMAIL!, process.env.LIVE_API_PASSWORD!)

      expect(unwrap(await authControllerGetMe()).termsVersion).toEqual(expect.any(String))
      const reviews = toMyReviews(
        unwrapUnknown(await memberReviewsControllerListMemberReviews()),
        unwrap(await transactionsControllerList()),
      )
      expect(reviews).toEqual({ given: expect.any(Array) as unknown, received: expect.any(Array) as unknown })
      const appeal = toAppeal(unwrap(await authControllerGetAppeal()))
      expect(appeal === null || typeof appeal.caseRef === 'string').toBe(true)
    }, 180_000)

    it('makes a draft, adds a photo, saves, reads it back and deletes it, through the app’s mappers', async () => {
      await signIn(process.env.LIVE_API_EMAIL!, process.env.LIVE_API_PASSWORD!)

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

/**
 * Phase 4 offers against staging, between two verified accounts: the owner (LIVE_API_EMAIL, with at least one
 * ACTIVE listing) and a buyer (LIVE_API_EMAIL_2):
 *   LIVE_API=1 LIVE_API_EMAIL=… LIVE_API_PASSWORD=… LIVE_API_EMAIL_2=… LIVE_API_PASSWORD_2=… npx vitest run …
 * The buyer makes a cash offer, replays it, the owner tries a stale counter, and the buyer withdraws. It never
 * accepts, so nothing is reserved. Four sign-ins, well inside the limit of 10 a minute.
 */
const owner = { email: process.env.LIVE_API_EMAIL, password: process.env.LIVE_API_PASSWORD }
const buyer = { email: process.env.LIVE_API_EMAIL_2, password: process.env.LIVE_API_PASSWORD_2 }
describe.skipIf(!process.env.LIVE_API || !owner.email || !owner.password || !buyer.email || !buyer.password)(
  'staging offers (two verified accounts)',
  () => {
    beforeAll(useCookieJar)
    beforeEach(() => server.use(http.all('*', () => passthrough())))

    it('makes an offer, replays it, refuses a stale counter, and withdraws, through the app’s mapper', async () => {
      await signIn(owner.email!, owner.password!)
      const listing = unwrap(await listingsControllerListMine())
        .map(toOwnListing)
        .find((l) => l.status === 'ACTIVE')
      expect(listing, 'the owner account needs an ACTIVE listing').toBeDefined()

      await signIn(buyer.email!, buyer.password!)
      const key = `smoke-offer-${Date.now()}`
      const body = {
        listingId: listing!.id,
        mode: 'CASH' as const,
        offeredItemId: null,
        cashKobo: listing!.askingKobo ?? 1_000_000,
        cashDirection: 'OFFERER_PAYS_OWNER' as const,
        note: 'Smoke test, withdrawn straight away',
      }
      const made = toOffer(
        unwrap(await offersControllerCreate({ headers: { ...csrf(), 'Idempotency-Key': key }, body })),
      )
      expect(made).toMatchObject({ status: 'PENDING', viewerRole: 'offerer' })
      expect(made.turnUserId).toBe(made.owner.id)
      const replayed = toOffer(
        unwrap(await offersControllerCreate({ headers: { ...csrf(), 'Idempotency-Key': key }, body })),
      )
      expect(replayed.id).toBe(made.id)

      await signIn(owner.email!, owner.password!)
      const stale = await offersControllerCounter({
        headers: { ...csrf(), 'Idempotency-Key': `${key}-counter` },
        path: { id: made.id },
        body: { ...body, cashKobo: body.cashKobo - 100_00, expectedVersionId: 'not-the-latest-version' },
      }).then(
        () => null,
        (e: unknown) => (isApiError(e) ? e : null),
      )
      expect(stale?.status).toBe(409)

      await signIn(buyer.email!, buyer.password!)
      const withdrawn = toOffer(
        unwrap(
          await offersControllerWithdraw({
            headers: { ...csrf(), 'Idempotency-Key': `${key}-withdraw` },
            path: { id: made.id },
          }),
        ),
      )
      expect(withdrawn.status).toBe('WITHDRAWN')
    }, 300_000)
  },
)

/**
 * Phase 5: one whole deal on staging, between the same two accounts. It CHANGES staging data: accepting reserves
 * the owner's listing, and completing marks it sold. So it runs only when asked for explicitly:
 *   LIVE_API=1 LIVE_API_DEAL=1 LIVE_API_EMAIL=… LIVE_API_PASSWORD=… LIVE_API_EMAIL_2=… LIVE_API_PASSWORD_2=… npx vitest run …
 * Offer → accept → both confirm → completed → both review → a second review is a 409 → a report, then a repeat.
 */
describe.skipIf(
  !process.env.LIVE_API ||
    !process.env.LIVE_API_DEAL ||
    !owner.email ||
    !owner.password ||
    !buyer.email ||
    !buyer.password,
)('staging deal round (changes staging data)', () => {
  beforeAll(useCookieJar)
  beforeEach(() => server.use(http.all('*', () => passthrough())))

  it('completes a deal, takes one review each, and reports once with a repeat marked duplicated', async () => {
    const key = `smoke-deal-${Date.now()}`
    const idem = (step: string) => ({ ...csrf(), 'Idempotency-Key': `${key}-${step}` })

    await signIn(owner.email!, owner.password!)
    const listing = unwrap(await listingsControllerListMine())
      .map(toOwnListing)
      .find((l) => l.status === 'ACTIVE')
    expect(listing, 'the owner account needs an ACTIVE listing').toBeDefined()

    await signIn(buyer.email!, buyer.password!)
    const made = toOffer(
      unwrap(
        await offersControllerCreate({
          headers: idem('offer'),
          body: {
            listingId: listing!.id,
            mode: 'CASH',
            offeredItemId: null,
            cashKobo: listing!.askingKobo ?? 1_000_000,
            cashDirection: 'OFFERER_PAYS_OWNER',
            note: 'Smoke test deal',
          },
        }),
      ),
    )

    await signIn(owner.email!, owner.password!)
    const accepted = toOffer(
      unwrap(
        await offersControllerAccept({
          headers: idem('accept'),
          path: { id: made.id },
          body: { expectedVersionId: made.versions.at(-1)!.id },
        }),
      ),
    )
    expect(accepted.status).toBe('ACCEPTED')
    const txId = accepted.transactionId!
    expect(txId).toBeTruthy()

    // The detail, through the deal page's mapper (the offer is the fallback for the terms)
    const firstDetail = unwrap(await transactionsControllerGet({ path: { id: txId } }))
    const first = toTransaction(firstDetail, { viewerId: accepted.owner.id, offer: accepted })
    // Record the untyped parts, so their schemas can be tightened (Phase 6, Task 8)
    console.info('[smoke] transaction detail', JSON.stringify(firstDetail))
    expect(first).toMatchObject({ status: 'AWAITING_HANDOVER', viewerRole: 'owner' })
    expect(first.agreement.listingItem.title).toBe(listing!.title)

    await transactionsControllerConfirm({
      headers: idem('confirm-owner'),
      path: { id: txId },
      body: { inspectedItems: true, cashHandled: true, expectedVersion: first.version },
    })

    await signIn(buyer.email!, buyer.password!)
    const mid = unwrap(await transactionsControllerGet({ path: { id: txId } }))
    await transactionsControllerConfirm({
      headers: idem('confirm-buyer'),
      path: { id: txId },
      body: { inspectedItems: true, cashHandled: true, expectedVersion: mid.version },
    })
    const done = unwrap(await transactionsControllerGet({ path: { id: txId } }))
    expect(done.status).toBe('COMPLETED')

    await transactionsControllerCreateReview({
      headers: csrf(),
      path: { id: txId },
      body: { rating: 5, note: 'Smoke test review', expectedVersion: done.version },
    })
    const twice = await transactionsControllerCreateReview({
      headers: csrf(),
      path: { id: txId },
      body: { rating: 4, expectedVersion: done.version },
    }).then(
      () => null,
      (e: unknown) => (isApiError(e) ? e : null),
    )
    expect(twice?.status).toBe(409)

    await signIn(owner.email!, owner.password!)
    const latest = unwrap(await transactionsControllerGet({ path: { id: txId } }))
    await transactionsControllerCreateReview({
      headers: csrf(),
      path: { id: txId },
      body: { rating: 5, expectedVersion: latest.version },
    })
    const offer = toOffer(unwrap(await offersControllerGetMine({ path: { id: made.id } })))
    const reviews = unwrap(await transactionsControllerListReviews({ path: { id: txId } }))
    const tx = toTransaction(unwrap(await transactionsControllerGet({ path: { id: txId } })), {
      viewerId: offer.owner.id,
      offer,
      reviews,
    })
    expect(tx.review.mine?.rating).toBe(5)
    expect(tx.review.theirs?.rating).toBe(5)

    await signIn(buyer.email!, buyer.password!)
    const body = {
      targetType: 'listing' as const,
      targetId: listing!.id,
      reasonCode: 'OTHER',
      description: 'Smoke test report, please ignore',
    }
    const report = toReceipt(unwrap(await reportsControllerCreate({ headers: csrf(), body })))
    const repeat = toReceipt(unwrap(await reportsControllerCreate({ headers: csrf(), body })))
    expect(repeat).toMatchObject({ duplicate: true, reportId: report.reportId })
  }, 600_000)
})
