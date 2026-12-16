import { http, HttpResponse, type RequestHandler } from 'msw'
import { apiBaseUrl } from '@/lib/env'
import { authDb } from '@/mocks/db/auth'
import { listingsDb } from '@/mocks/db/listings'
import { promotionsDb } from '@/mocks/db/promotions'
import { network } from '@/mocks/handlers/network'

const API = apiBaseUrl

const json = (status: number, code: string, message: string, extra: object = {}) =>
  HttpResponse.json({ code, message, ...extra }, { status })
const authRequired = () => json(401, 'AUTH_REQUIRED', 'Sign in to continue')

export const promotionsHandlers: RequestHandler[] = [
  http.post(`${API}/listings/:id/promotion`, async ({ params, request }) => {
    const failure = await network()
    if (failure) return failure
    const me = authDb.current()
    if (!me) return authRequired()
    if (me.restricted) return json(403, 'ACCOUNT_RESTRICTED', 'Your account can’t promote listings right now')

    const id = String(params.id)
    const owner = listingsDb.ownerOf(id)
    if (!owner) return json(404, 'NOT_FOUND', 'Listing not found')
    if (owner !== me.id) return json(403, 'FORBIDDEN', 'This action isn’t available.')

    const { packageId } = (await request.json()) as { packageId?: unknown }
    const result = promotionsDb.start(id, me.id, typeof packageId === 'string' ? packageId : '')
    if ('error' in result) {
      return result.error === 'package'
        ? json(422, 'VALIDATION_ERROR', 'Choose a promotion', { field_errors: { packageId: 'Choose a promotion.' } })
        : json(409, 'INVALID_STATE', 'This listing can’t be promoted right now')
    }
    return HttpResponse.json(result, { status: 201 })
  }),

  http.get(`${API}/promotions/:id`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    const me = authDb.current()
    if (!me) return authRequired()
    const promotion = promotionsDb.get(String(params.id), me.id)
    // Someone else's promotion reads as not found, like any private record (QA-16)
    return promotion ? HttpResponse.json(promotion) : json(404, 'NOT_FOUND', 'Promotion not found')
  }),

  /** Mock only: what the payment provider's confirmation would do. */
  http.post(`${API}/mock-checkout/:id/pay`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    return promotionsDb.pay(String(params.id))
      ? new HttpResponse(null, { status: 204 })
      : json(409, 'INVALID_STATE', 'This payment is no longer open')
  }),
]
