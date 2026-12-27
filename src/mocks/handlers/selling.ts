import { http, HttpResponse, type RequestHandler } from 'msw'
import { emptyListingInput, ownToInput, validateListing } from '@/features/selling/listing-input'
import { apiBaseUrl } from '@/lib/env'
import { listingsDb } from '@/mocks/db/listings'
import { mediaDb, photoRefs } from '@/mocks/db/media'
import { mockCatalog } from '@/mocks/catalog'
import { network } from '@/mocks/handlers/network'
import type { ListingInput, MediaRef, OwnListing } from '@/types/api'
import { mockViewer } from '@/mocks/viewer'

const API = apiBaseUrl
const HOUR = 3_600_000
/** The live limit for `POST /media` (OpenAPI document, 2026-12-26). */
const MAX_BYTES = 5 * 1024 * 1024
const MAX_ALT = 500
const FORMATS = ['image/jpeg', 'image/png', 'image/webp']
/** Listings that hold the item's one active public slot (LST-10). */
const LIVE = ['ACTIVE', 'PENDING_REVIEW', 'RESERVED']

const json = (status: number, code: string, message: string, extra: object = {}) =>
  HttpResponse.json({ code, message, ...extra }, { status })
const authRequired = () => json(401, 'AUTH_REQUIRED', 'Sign in to continue')
const notFound = () => json(404, 'LISTING_NOT_FOUND', 'We couldn’t find that listing.')
const invalid = (field: string, message: string) =>
  json(422, 'VALIDATION_ERROR', 'Check the submitted fields.', { field_errors: { [field]: message } })

/** A success on the live contract: `{ success, data, request_id }`. */
const ok = (data: unknown, status = 200) =>
  HttpResponse.json({ success: true, data, request_id: crypto.randomUUID() }, { status })

/** Only the wizard's own fields are accepted from the client; status, slug and dates are the server's. */
/** Only the wizard's fields, with photos read by id like the server does (see `photoRefs`). */
function pickInput(body: Partial<ListingInput>, known: MediaRef[] = []): Partial<ListingInput> {
  const input: Partial<ListingInput> = Object.fromEntries(
    Object.entries(body).filter(([key]) => key in emptyListingInput),
  )
  if (Array.isArray(input.photos)) input.photos = photoRefs(input.photos, known)
  return input
}

const deadline = (hours: number | null | undefined) =>
  hours ? new Date(Date.now() + hours * HOUR).toISOString() : null

/** The signed-in owner's listing, or the response to send instead. Someone else's is "not found" (QA-16). */
function ownListing(id: string): { listing: OwnListing } | { response: Response } {
  const me = mockViewer()
  if (!me) return { response: authRequired() }
  if (listingsDb.ownerOf(id) !== me.id) return { response: notFound() }
  return { listing: listingsDb.own(id)! }
}

type Refusal = { status: number; code: string; message: string; extra?: object }

/**
 * What `POST /media` refuses (OpenAPI document, 2026-12-26): a missing file or alt text, alt over 500
 * characters, or a type other than JPEG, PNG or WebP is a 422; a file over 5 MB is a 413.
 */
export function refuseUpload(file: FormDataEntryValue | null, alt: FormDataEntryValue | null): Refusal | null {
  const invalidField = (field: string, message: string): Refusal => ({
    status: 422,
    code: 'VALIDATION_ERROR',
    message: 'Check the submitted fields.',
    extra: { field_errors: { [field]: message } },
  })
  // Checked by shape: in tests the file comes from another realm, so `instanceof Blob` can't be trusted
  if (!file || typeof file === 'string') return invalidField('file', 'Attach a photo.')
  if (typeof alt !== 'string' || !alt.trim() || alt.length > MAX_ALT) {
    return invalidField('alt', 'Describe the photo in up to 500 characters.')
  }
  if (!FORMATS.includes(file.type)) return invalidField('file', 'Use a JPEG, PNG or WebP photo.')
  if (file.size > MAX_BYTES) return { status: 413, code: 'FILE_TOO_LARGE', message: 'Photos can be up to 5 MB.' }
  return null
}

const notDraft = () => json(409, 'INVALID_STATE', 'Only draft listings can be changed in this workflow.')

export const sellingHandlers: RequestHandler[] = [
  http.post(`${API}/media`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure
    if (!mockViewer()) return authRequired()

    const form = await request.formData()
    const file = form.get('file')
    const alt = form.get('alt')
    const refused = refuseUpload(file, alt)
    if (refused) return json(refused.status, refused.code, refused.message, refused.extra)
    // refuseUpload checked both; this narrows the types
    if (!file || typeof file === 'string' || typeof alt !== 'string') return invalid('file', 'Attach a photo.')

    const id = `m-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    await mediaDb.put(id, file)
    // The server re-encodes to WebP and measures the result; the mock can't decode, so it reports a typical size
    const media: MediaRef = { id, url: `${API}/media/${id}`, alt: alt.trim(), width: 2048, height: 1536 }
    return ok(media, 201)
  }),

  http.get(`${API}/media/:id`, async ({ params }) => {
    const blob = await mediaDb.get(String(params.id))
    if (!blob) return new HttpResponse(null, { status: 404 })
    return new HttpResponse(blob, { headers: { 'Content-Type': blob.type, 'Cache-Control': 'private, max-age=3600' } })
  }),

  http.get(`${API}/me/listings`, async () => {
    const failure = await network()
    if (failure) return failure
    const me = mockViewer()
    return me ? ok(listingsDb.ownedBy(me.id)) : authRequired()
  }),

  http.get(`${API}/me/listings/:id`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    const result = ownListing(String(params.id))
    if ('response' in result) return result.response
    return ok(result.listing)
  }),

  http.post(`${API}/listings`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure
    const me = mockViewer()
    if (!me) return authRequired()

    const body = pickInput((await request.json()) as Partial<ListingInput>)
    const listing = listingsDb.create(me.id, { ...emptyListingInput, areaId: me.areaId, ...body })
    return ok(listing, 201)
  }),

  http.patch(`${API}/listings/:id`, async ({ params, request }) => {
    const failure = await network()
    if (failure) return failure
    const result = ownListing(String(params.id))
    if ('response' in result) return result.response
    const { listing } = result
    // The live API changes drafts only; a published listing's details are fixed (OpenAPI document)
    if (listing.status !== 'DRAFT') return notDraft()
    const body = pickInput((await request.json()) as Partial<ListingInput>, listing.photos)
    const input = { ...ownToInput(listing), ...body }
    return ok(listingsDb.update(listing.id, input))
  }),

  http.delete(`${API}/listings/:id`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    const result = ownListing(String(params.id))
    if ('response' in result) return result.response
    if (result.listing.status !== 'DRAFT') return json(409, 'INVALID_STATE', 'Only draft listings can be discarded.')
    listingsDb.remove(result.listing.id)
    return new HttpResponse(null, { status: 204 })
  }),

  http.post(`${API}/listings/:id/publish`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    const result = ownListing(String(params.id))
    if ('response' in result) return result.response
    const { listing } = result
    // Submitting again is harmless: a listing already under review or live comes back as it is
    if (listing.status === 'PENDING_REVIEW' || listing.status === 'ACTIVE') return ok(listing)
    if (listing.status !== 'DRAFT') return notDraft()

    const input = ownToInput(listing)
    const errors = validateListing(input, mockCatalog())
    if (Object.keys(errors).length) {
      return json(422, 'VALIDATION_ERROR', 'The listing is incomplete.', { field_errors: errors })
    }

    const key = (l: Pick<OwnListing, 'title' | 'categoryId'>) => `${l.categoryId}:${l.title.trim().toLowerCase()}`
    const duplicate = listingsDb
      .ownedBy(mockViewer()!.id)
      .find((l) => l.id !== listing.id && LIVE.includes(l.status) && key(l) === key(listing))
    if (duplicate) {
      return json(409, 'DUPLICATE_ITEM', 'You already have this item listed', {
        details: { existingSlug: duplicate.slug, existingId: duplicate.id },
      })
    }

    const published = listingsDb.update(listing.id, input, {
      // A listing sent back for changes is always checked again, whatever the "go live" setting says
      status: listingsDb.goesLive() && listing.review?.outcome !== 'changes_needed' ? 'ACTIVE' : 'PENDING_REVIEW',
      publishedAt: new Date().toISOString(),
      slug: listingsDb.newSlug(input.title, listing.id),
      urgencyEndsAt: input.quickSell ? deadline(input.quickSellHours) : null,
    })
    return ok(published)
  }),

  http.post(`${API}/listings/:id/close`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    const result = ownListing(String(params.id))
    if ('response' in result) return result.response
    const { listing } = result
    if (!['ACTIVE', 'PENDING_REVIEW', 'EXPIRED'].includes(listing.status)) {
      return json(409, 'INVALID_STATE', 'This listing can’t be closed now')
    }
    return ok(listingsDb.update(listing.id, ownToInput(listing), { status: 'CLOSED' }))
  }),

  http.post(`${API}/listings/:id/renew`, async ({ params, request }) => {
    const failure = await network()
    if (failure) return failure
    const result = ownListing(String(params.id))
    if ('response' in result) return result.response
    const { listing } = result
    if (listing.status !== 'EXPIRED') return json(409, 'INVALID_STATE', 'Only expired listings can be renewed')

    // Required on the live API: a renewed listing always runs as Quick Sell (RenewListingDto)
    const { quickSellHours } = ((await request.json().catch(() => ({}))) ?? {}) as { quickSellHours?: unknown }
    if (typeof quickSellHours !== 'number' || !mockCatalog().quickSellOptionsHours.includes(quickSellHours)) {
      return invalid('quickSellHours', 'quickSellHours must be one of the following values: 24, 48, 72, 168')
    }
    const input = { ...ownToInput(listing), quickSell: true, quickSellHours }
    return ok(listingsDb.update(listing.id, input, { status: 'ACTIVE', urgencyEndsAt: deadline(quickSellHours) }))
  }),
]
