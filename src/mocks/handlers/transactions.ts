import { http, HttpResponse, type RequestHandler } from 'msw'
import { apiBaseUrl } from '@/lib/env'
import { transactionsDb, type StoredTransaction } from '@/mocks/db/transactions'
import { network } from '@/mocks/handlers/network'
import type { CancelReason, DisputeCategory, Me } from '@/types/api'
import { mockViewer } from '@/mocks/viewer'

const API = apiBaseUrl
const json = (status: number, code: string, message: string, extra: object = {}) =>
  HttpResponse.json({ code, message, ...extra }, { status })
/** Success is wrapped like the server's (roadmap fact 2). */
const ok = (data: unknown, status = 200) => HttpResponse.json({ success: true, data, request_id: 'mock' }, { status })
const invalidState = (message: string) => json(409, 'INVALID_STATE', message)
const invalid = (field_errors: Record<string, string>) =>
  json(422, 'VALIDATION_ERROR', 'Check the highlighted details', { field_errors })
const notFound = () => json(404, 'NOT_FOUND', 'Transaction not found')

const reasons: CancelReason[] = ['CHANGED_MIND', 'CANT_MEET', 'ITEM_PROBLEM', 'OTHER']
const categories: DisputeCategory[] = ['CONDITION', 'NO_SHOW', 'PAYMENT', 'UNSAFE', 'OTHER']

async function readMe() {
  const failure = await network()
  if (failure) return { response: failure }
  const me = mockViewer()
  return me ? { me } : { response: json(401, 'AUTH_REQUIRED', 'Sign in to continue') }
}

/** Once per idempotency key, as in the offers mock; "saves then fails" loses the answer after saving. */
function once(request: Request, me: Me, id: string, write: (tx: StoredTransaction) => Response | void): Response {
  const key = request.headers.get('Idempotency-Key')
  const replay = transactionsDb.replay(key, me.id)
  const tx = transactionsDb.get(id, me.id)
  // Someone else's deal is "not found", so its existence isn't revealed (QA-16)
  if (!tx) return notFound()
  if (replay) return ok(transactionsDb.view(tx), replay.status)
  const result = write(tx)
  if (result instanceof Response) return result
  transactionsDb.remember(key, { userId: me.id, transactionId: tx.id, status: 200 })
  if (transactionsDb.takeFailAfterSave()) return json(503, 'SERVER_ERROR', 'Simulated failure after saving')
  return ok(transactionsDb.view(tx))
}

const awaiting = (tx: StoredTransaction) =>
  tx.status === 'AWAITING_HANDOVER' ? null : invalidState('This deal is no longer open')

/** The live API's optimistic lock: a write must name the version it was made against. */
const stale = (tx: StoredTransaction, body: Record<string, unknown>) =>
  body.expectedVersion === tx.version
    ? null
    : json(409, 'CONFLICT', 'The resource changed. Review the latest state and try again.')

/** A write on a deal, by one of its two people. */
function action(
  method: 'post',
  path: string,
  write: (tx: StoredTransaction, me: Me, body: Record<string, unknown>) => Response | void,
) {
  return http[method](`${API}/transactions/:id${path}`, async ({ params, request }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
    return once(request, auth.me, String(params.id), (tx) => write(tx, auth.me, body))
  })
}

export const transactionsHandlers: RequestHandler[] = [
  http.get(`${API}/transactions`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok(transactionsDb.forUser(auth.me.id))
  }),

  http.get(`${API}/transactions/:id`, async ({ params }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const tx = transactionsDb.get(String(params.id), auth.me.id)
    return tx ? ok(transactionsDb.view(tx)) : notFound()
  }),

  http.get(`${API}/me/reviews`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok(transactionsDb.reviewsOf(auth.me.id))
  }),

  /** The live body: place, time, an optional note, and the version. */
  action('post', '/meeting', (tx, me, body) => {
    const problem = awaiting(tx) ?? stale(tx, body)
    if (problem) return problem
    const place = typeof body.place === 'string' ? body.place.trim() : ''
    const time = typeof body.time === 'string' ? body.time : ''
    const errors: Record<string, string> = {}
    if (!place) errors.place = 'Say where you’ll meet.'
    if (!time || Number.isNaN(Date.parse(time))) errors.time = 'Choose a date and time.'
    else if (Date.parse(time) < Date.now()) errors.time = 'Choose a time in the future.'
    if (Object.keys(errors).length) return invalid(errors)
    transactionsDb.proposeMeeting(tx, me.id, {
      place,
      time,
      note: typeof body.note === 'string' ? body.note.trim() : '',
    })
  }),

  action('post', '/meeting/agree', (tx, me, body) => {
    const problem = awaiting(tx) ?? stale(tx, body)
    if (problem) return problem
    if (!tx.meeting) return invalidState('There’s no meeting to agree to')
    transactionsDb.agreeMeeting(tx, me.id)
  }),

  /** The live body: both statements as booleans, and the version. Both must be true. */
  action('post', '/confirm', (tx, me, body) => {
    const problem = awaiting(tx) ?? stale(tx, body)
    if (problem) return problem
    const role = me.id === tx.offererId ? 'offerer' : 'owner'
    if (tx.confirmations[role]) return invalidState('You’ve already confirmed your side')
    const errors: Record<string, string> = {}
    if (body.inspectedItems !== true) errors.inspectedItems = 'Confirm you inspected and exchanged the items.'
    if (body.cashHandled !== true) errors.cashHandled = 'Confirm the cash was handled.'
    if (Object.keys(errors).length) return invalid(errors)
    transactionsDb.confirm(tx, me.id)
  }),

  /** Cancels at once, before anyone confirms (live rule). */
  action('post', '/cancel', (tx, me, body) => {
    const problem = awaiting(tx) ?? stale(tx, body)
    if (problem) return problem
    // Once someone says the exchange happened, only support can unwind it (ruling R5-3)
    if (tx.confirmations.offerer || tx.confirmations.owner) {
      return invalidState('Someone has already confirmed. Report a problem instead.')
    }
    if (!reasons.includes(body.reason as CancelReason)) return invalid({ reason: 'Choose a reason.' })
    transactionsDb.cancel(tx, me.id, body.reason as CancelReason)
  }),

  action('post', '/dispute', (tx, me, body) => {
    const outdated = stale(tx, body)
    if (outdated) return outdated
    if (!['AWAITING_HANDOVER', 'COMPLETED', 'EXPIRED'].includes(tx.status)) {
      return invalidState(
        tx.status === 'DISPUTED' ? 'This deal is already under review' : 'This deal can’t be reported',
      )
    }
    const errors: Record<string, string> = {}
    if (!categories.includes(body.category as DisputeCategory)) errors.category = 'Choose what went wrong.'
    if (typeof body.statement !== 'string' || body.statement.trim().length < 10) {
      errors.statement = 'Describe what happened in a sentence or two.'
    }
    if (Object.keys(errors).length) return invalid(errors)
    transactionsDb.dispute(tx, me.id, body.category as DisputeCategory, String(body.statement).trim())
  }),

  http.get(`${API}/transactions/:id/reviews`, async ({ params }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const tx = transactionsDb.get(String(params.id), auth.me.id)
    return tx ? ok(transactionsDb.reviewsFor(tx)) : notFound()
  }),

  /** The live rules: a 409 when the deal isn't completed or the member already reviewed (roadmap fact 14). */
  http.post(`${API}/transactions/:id/reviews`, async ({ params, request }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const { me } = auth
    const tx = transactionsDb.get(String(params.id), me.id)
    if (!tx) return notFound()
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
    if (tx.status !== 'COMPLETED') return invalidState('Reviews open once both people confirm the exchange.')
    if (tx.reviews.some((r) => r.authorId === me.id)) return invalidState('You’ve already reviewed this exchange.')
    const outdated = stale(tx, body)
    if (outdated) return outdated
    const rating = Number(body.rating)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return invalid({ rating: 'Choose from 1 to 5 stars.' })
    const note = typeof body.note === 'string' ? body.note : ''
    if (note.length > 500) return invalid({ note: 'Keep the note under 500 characters.' })
    transactionsDb.review(tx, me.id, rating, note)
    return ok(transactionsDb.reviewsFor(tx).find((r) => r.reviewerId === me.id))
  }),
]
