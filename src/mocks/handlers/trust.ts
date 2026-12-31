import { http, HttpResponse, passthrough, type RequestHandler } from 'msw'
import { apiBaseUrl } from '@/lib/env'
import { isAreaLive } from '@/lib/features'
import { assignArea } from '@/mocks/areas'
import { authDb } from '@/mocks/db/auth'
import { feedDb } from '@/mocks/db/feed'
import { listingsDb } from '@/mocks/db/listings'
import { messagesDb } from '@/mocks/db/messages'
import { offersDb } from '@/mocks/db/offers'
import { transactionsDb } from '@/mocks/db/transactions'
import { MOCK_ONLY_TARGETS } from '@/features/trust/report-contract'
import { toCase, trustDb } from '@/mocks/db/trust'
import { network } from '@/mocks/handlers/network'
import type { ReportResponseDto } from '@/lib/api/generated/types.gen'
import type { BlockedPerson, Me, ReportReasonCode, ReportTarget, ReportTargetType } from '@/types/api'
import { mockViewer } from '@/mocks/viewer'

const API = apiBaseUrl
const DESCRIPTION_MAX = 2000
const APPEAL_MIN = 20

const json = (status: number, code: string, message: string, extra: object = {}) =>
  HttpResponse.json({ code, message, ...extra }, { status })
const notFound = (message: string) => json(404, 'NOT_FOUND', message)
const invalid = (field_errors: Record<string, string>) =>
  json(422, 'VALIDATION_ERROR', 'Check the highlighted details', { field_errors })

async function readMe(): Promise<{ me: Me } | { response: Response }> {
  const failure = await network()
  if (failure) return { response: failure }
  const me = mockViewer()
  return me ? { me } : { response: json(401, 'AUTH_REQUIRED', 'Sign in to continue') }
}

const body = async (request: Request) => ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** `GET /reports/reason-codes` exactly as staging answered on 2026-12-27. */
export const REASON_CODES: ReportReasonCode[] = [
  { code: 'SCAM_OR_FRAUD', label: 'Scam or fraud' },
  { code: 'PROHIBITED_ITEM', label: 'prohibited item' },
  { code: 'MISLEADING_LISTING', label: 'misleading listing' },
  { code: 'FAKE_PROFILE', label: 'fake profile' },
  { code: 'HARASSMENT', label: 'harassment' },
  { code: 'UNSAFE_BEHAVIOR', label: 'unsafe behavior' },
  { code: 'NO_SHOW', label: 'no show' },
  { code: 'PAYMENT_ISSUE', label: 'payment issue' },
  { code: 'SPAM', label: 'spam' },
  { code: 'OTHER', label: 'other' },
]
const reportable: ReportTargetType[] = ['listing', 'post', 'comment', 'conversation', 'offer', 'user', 'transaction']
/** Success is wrapped like the server's (roadmap fact 2). */
const ok = (data: unknown, status = 200) => HttpResponse.json({ success: true, data, request_id: 'mock' }, { status })

const person = (id: string) => ({ id, displayName: authDb.seller(id).displayName })
const titleOf = (listingId: string) => listingsDb.byIdOrSlug(listingId)?.detail.title ?? 'a listing'

/**
 * What the reporter is pointing at, as they're allowed to see it. Removed things and other people's private
 * threads are "not found", so a report page never reveals more than the reporter already had.
 */
function resolveTarget(type: ReportTargetType, id: string, viewerId: string): ReportTarget | null {
  switch (type) {
    case 'listing': {
      const record = listingsDb.byIdOrSlug(id)
      if (!record || ['DRAFT', 'PENDING_REVIEW', 'REMOVED'].includes(record.detail.status)) return null
      return { type, id: record.detail.id, label: record.detail.title, author: person(record.ownerId) }
    }
    case 'post': {
      const post = feedDb.get(id)
      if (!post || feedDb.view(post).removed) return null
      return { type, id, label: `A post about “${titleOf(post.listingId)}”`, author: person(post.authorId) }
    }
    case 'comment': {
      const comment = feedDb.comment(id)
      const post = comment && feedDb.get(comment.postId)
      if (!comment || comment.removed || !post) return null
      return { type, id, label: `A comment on “${titleOf(post.listingId)}”`, author: person(comment.authorId) }
    }
    case 'conversation': {
      const conv = messagesDb.get(id, viewerId)
      if (!conv) return null
      const other = conv.userIds.find((u) => u !== viewerId)!
      return { type, id, label: `Messages about “${titleOf(conv.listingId)}”`, author: person(other) }
    }
    case 'offer': {
      const offer = offersDb.get(id, viewerId)
      if (!offer) return null
      const other = offer.offererId === viewerId ? offer.ownerId : offer.offererId
      return { type, id, label: `An offer on “${titleOf(offer.listingId)}”`, author: person(other) }
    }
    case 'transaction': {
      const tx = transactionsDb.get(id, viewerId)
      if (!tx) return null
      const other = tx.offererId === viewerId ? tx.ownerId : tx.offererId
      return { type, id, label: `Deal for “${tx.agreement.listingItem.title}”`, author: person(other) }
    }
    case 'user': {
      const profile = authDb.publicProfile(id)
      if (!profile) return null
      return { type, id, label: profile.displayName, author: { id, displayName: profile.displayName } }
    }
    default:
      return null
  }
}

/** The mock's answer to `POST /reports`, shared by the report handler and the split below. */
async function createReport(request: Request) {
  const auth = await readMe()
  if ('response' in auth) return auth.response
  const input = await body(request)
  // The server's `feed` target is a post
  const type = (input.targetType === 'feed' ? 'post' : String(input.targetType)) as ReportTargetType
  const target = reportable.includes(type) ? resolveTarget(type, text(input.targetId), auth.me.id) : null
  if (!target) return notFound('There’s nothing to report here')
  // A comment is reported with its post as the target (like the server); whose words they are is the comment's
  const commentId = text(input.commentId)
  const comment = commentId ? resolveTarget('comment', commentId, auth.me.id) : null
  if (commentId && !comment) return notFound('There’s nothing to report here')
  if ((comment ?? target).author?.id === auth.me.id) return invalid({ target: 'You can’t report your own content.' })

  const reason = String(input.reasonCode)
  const description = text(input.description)
  const errors: Record<string, string> = {}
  if (!REASON_CODES.some((r) => r.code === reason)) errors.reasonCode = 'Choose what’s wrong.'
  if (reason === 'OTHER' && description.length < 10) errors.description = 'Tell us what happened in a sentence or two.'
  if (description.length > DESCRIPTION_MAX) errors.description = `Keep it under ${DESCRIPTION_MAX} characters.`
  if (Object.keys(errors).length) return invalid(errors)

  // A repeat is a 201 with `duplicated: true`, not a 409 (roadmap fact 13)
  const existing = trustDb.openReport(auth.me.id, type, target.id)
  if (existing) return ok(receipt(existing.id, toCase(existing).caseRef, true), 201)

  const report = trustDb.report({
    reporterId: auth.me.id,
    targetType: type,
    targetId: target.id,
    targetLabel: target.label,
    reason,
    description,
    evidenceIds: [],
  })
  return ok(receipt(report.id, toCase(report).caseRef, false), 201)
}

const receipt = (reportId: string, caseId: string, duplicated: boolean): ReportResponseDto => ({
  reportId,
  caseId: caseId as unknown as ReportResponseDto['caseId'],
  duplicated,
})

/**
 * Once reports are live, reports on mock-only content (feed posts and old conversation links) are still answered
 * here; every other report goes through to the server. While reports are mocked it steps aside (returns
 * nothing) and the normal mock handler answers. Belongs to the feed area, so it runs whenever the feed is mocked.
 */
export const reportsSplitHandler = assignArea(
  http.post(`${API}/reports`, async ({ request }) => {
    const input = (await request
      .clone()
      .json()
      .catch(() => ({}))) as { targetType?: unknown }
    // A feed post belongs to the mock while the feed is mocked (this handler only runs then)
    const type = String(input.targetType)
    if (type === 'feed' || MOCK_ONLY_TARGETS.includes(type as ReportTargetType)) return createReport(request)
    if (isAreaLive('reports')) return passthrough()
    return undefined
  }),
  'feed',
)

/**
 * Names a report target. The server has no such endpoint: the app reads live targets from their own APIs and
 * asks here only for the mock-only ones (feed posts, comments, conversations), so it belongs to the feed area.
 */
export const reportTargetHandler = assignArea(
  http.get(`${API}/reports/target/:type/:id`, async ({ params }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const type = String(params.type) as ReportTargetType
    const target = reportable.includes(type) ? resolveTarget(type, String(params.id), auth.me.id) : null
    return target ? HttpResponse.json<ReportTarget>(target) : notFound('There’s nothing to report here')
  }),
  'feed',
)

export const trustHandlers: RequestHandler[] = [
  reportsSplitHandler,
  reportTargetHandler,
  http.get(`${API}/reports/reason-codes`, async () => {
    const failure = await network()
    return failure ?? ok(REASON_CODES)
  }),

  /** TRU-03: one case per reporter and target while it's open; a repeat returns the same case. */
  http.post(`${API}/reports`, ({ request }) => createReport(request)),

  http.get(`${API}/reports`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok(trustDb.memberReportsBy(auth.me.id))
  }),

  http.get(`${API}/me/blocks`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const people = trustDb.blockedBy(auth.me.id).map<BlockedPerson>((b) => {
      const { displayName, avatarUrl } = authDb.seller(b.blockedId)
      return { id: b.blockedId, displayName, ...(avatarUrl && { avatarUrl }), blockedAt: b.blockedAt }
    })
    return ok(people)
  }),

  ...(['put', 'delete'] as const).map((method) =>
    http[method](`${API}/me/blocks/:userId`, async ({ params }) => {
      const auth = await readMe()
      if ('response' in auth) return auth.response
      const userId = String(params.userId)
      if (userId === auth.me.id) return invalid({ userId: 'You can’t block yourself.' })
      if (method === 'put' && !authDb.publicProfile(userId)) return notFound('Person not found')
      trustDb.setBlocked(auth.me.id, userId, method === 'put')
      // "Member blocked; no response body" (OpenAPI document, 2026-12-29)
      return new HttpResponse(null, { status: 200 })
    }),
  ),

  /** Ruling R7-5: one open appeal at a time, only while restricted. */
  http.get(`${API}/me/appeal`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok(trustDb.appealOf(auth.me.id))
  }),

  /** The live body: `{ statement }`, answered in `AppealResponseDto` shape. */
  http.post(`${API}/me/appeal`, async ({ request }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    if (!auth.me.restricted) return json(409, 'NOT_RESTRICTED', 'Your account isn’t restricted')
    const existing = trustDb.appealOf(auth.me.id)
    if (existing && existing.status !== 'resolved' && existing.status !== 'closed') {
      return json(409, 'APPEAL_EXISTS', 'You already asked for a review')
    }
    const statement = text((await body(request)).statement)
    if (statement.length < APPEAL_MIN) return invalid({ statement: 'Tell us a little more, in a sentence or two.' })
    if (statement.length > DESCRIPTION_MAX)
      return invalid({ statement: `Keep it under ${DESCRIPTION_MAX} characters.` })
    return ok(trustDb.appeal(auth.me.id, statement))
  }),
]
