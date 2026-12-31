import { http, HttpResponse, type RequestHandler } from 'msw'
import { CAPTION_MAX, COMMENT_MAX } from '@/features/feed/feed-limits'
import { MESSAGE_MAX } from '@/features/messages/message-limits'
import { apiBaseUrl } from '@/lib/env'
import { feedDb } from '@/mocks/db/feed'
import { listingsDb, toSummary } from '@/mocks/db/listings'
import { messagesDb } from '@/mocks/db/messages'
import { notificationsDb } from '@/mocks/db/notifications'
import { offersDb } from '@/mocks/db/offers'
import { isAreaMocked } from '@/lib/features'
import { savedDb } from '@/mocks/db/saved'
import { trustDb } from '@/mocks/db/trust'
import { network } from '@/mocks/handlers/network'
import type { NotificationKind, NotificationPreference, NotificationType, SavedKind } from '@/types/api'
import { mockViewer } from '@/mocks/viewer'

const API = apiBaseUrl
/** Messaging and notifications are wrapped like the server's (roadmap fact 2). */
const ok = (data: unknown, status = 200) => HttpResponse.json({ success: true, data, request_id: 'mock' }, { status })
const FEED_PAGE = 5

const json = (status: number, code: string, message: string, extra: object = {}) =>
  HttpResponse.json({ code, message, ...extra }, { status })
const notFound = (message: string) => json(404, 'NOT_FOUND', message)
const invalid = (field_errors: Record<string, string>) =>
  json(422, 'VALIDATION_ERROR', 'Check the highlighted details', { field_errors })

async function readMe() {
  const failure = await network()
  if (failure) return { response: failure }
  const me = mockViewer()
  return me ? { me } : { response: json(401, 'AUTH_REQUIRED', 'Sign in to continue') }
}

const body = async (request: Request) => ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

const feedHandlers: RequestHandler[] = [
  http.get(`${API}/feed`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure
    const cursor = Number(new URL(request.url).searchParams.get('cursor') ?? 0)
    const hidden = trustDb.hiddenFor(mockViewer()?.id)
    // A page as staging sends it (2026-12-29), not the bare list the document describes
    return ok(feedDb.page(Number.isFinite(cursor) ? cursor : 0, FEED_PAGE, hidden))
  }),

  http.get(`${API}/feed/:id`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    const post = feedDb.get(String(params.id))
    return post ? ok(feedDb.view(post)) : notFound('Post not found')
  }),

  http.post(`${API}/feed`, async ({ request }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    if (auth.me.restricted) return json(403, 'ACCOUNT_RESTRICTED', 'Your account can’t post right now')
    const input = await body(request)
    const listingId = text(input.listingId)
    const caption = text(input.caption)
    const record = listingsDb.byIdOrSlug(listingId)
    // Only the owner's own active listing can be shared (FE-FED-06)
    if (!record || record.ownerId !== auth.me.id || record.detail.status !== 'ACTIVE') {
      return invalid({ listingId: 'Choose one of your active listings.' })
    }
    if (!caption) return invalid({ caption: 'Add a short caption.' })
    if (caption.length > CAPTION_MAX) return invalid({ caption: `Keep it under ${CAPTION_MAX} characters.` })
    if (feedDb.postFor(record.detail.id))
      return json(409, 'ALREADY_SHARED', 'You’ve already shared this listing', {
        field_errors: { listingId: 'You’ve already shared this listing. Choose another.' },
      })
    return ok(feedDb.create(auth.me.id, record.detail.id, caption), 201)
  }),

  http.get(`${API}/feed/:id/comments`, async ({ params }) => {
    const failure = await network()
    if (failure) return failure
    if (!feedDb.get(String(params.id))) return notFound('Post not found')
    const hidden = trustDb.hiddenFor(mockViewer()?.id)
    const visible = feedDb.comments(String(params.id)).filter((c) => !hidden.has(c.author.id))
    // A hidden comment takes its replies with it, so no thread hangs off a missing comment
    const ids = new Set(visible.map((c) => c.id))
    return ok(visible.filter((c) => c.parentId === null || ids.has(c.parentId)))
  }),

  http.post(`${API}/feed/:id/comments`, async ({ params, request }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    if (auth.me.restricted) return json(403, 'ACCOUNT_RESTRICTED', 'Your account can’t comment right now')
    const post = feedDb.get(String(params.id))
    if (!post || feedDb.view(post).removed) return notFound('Post not found')
    if (feedDb.takeRateLimit()) {
      return json(429, 'RATE_LIMITED', 'Too many comments', { retry_after_seconds: 60 })
    }
    const input = await body(request)
    const comment = text(input.body)
    if (!comment) return invalid({ body: 'Write a comment first.' })
    if (comment.length > COMMENT_MAX) return invalid({ body: `Keep it under ${COMMENT_MAX} characters.` })
    const parentId = text(input.parentId)
    const replyTo = parentId ? feedDb.comment(parentId) : undefined
    if (parentId && (!replyTo || !feedDb.canReplyTo(post.id, parentId))) {
      return invalid({ parentId: 'That comment is no longer available to reply to.' })
    }
    return ok(feedDb.addComment(post, auth.me.id, comment, replyTo), 201)
  }),
]

const kinds: SavedKind[] = ['listing', 'post']

const savedHandlers: RequestHandler[] = [
  http.get(`${API}/saved/ids`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok(savedDb.ids(auth.me.id))
  }),

  /** Summaries in saved order; a listing that's gone (or unknown to the mock) is left out. */
  http.get(`${API}/saved/listings`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok(
      savedDb.ids(auth.me.id).listings.flatMap((id) => {
        const detail = listingsDb.byIdOrSlug(id)?.detail
        return detail && !['DRAFT', 'PENDING_REVIEW', 'REMOVED'].includes(detail.status) ? [toSummary(detail)] : []
      }),
    )
  }),

  http.get(`${API}/saved/posts`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok(feedDb.views(savedDb.ids(auth.me.id).posts))
  }),

  ...(['put', 'delete'] as const).map((method) =>
    http[method](`${API}/saved/:kind/:id`, async ({ params }) => {
      const auth = await readMe()
      if ('response' in auth) return auth.response
      const kind = String(params.kind) as SavedKind
      const id = String(params.id)
      if (!kinds.includes(kind)) return notFound('Nothing to save')
      // Once listings come from the real API, the mock can't check them: it keeps the id (the Saved tab shows a
      // listing it can't return as unavailable)
      const exists =
        kind === 'listing' ? !isAreaMocked('discovery') || Boolean(listingsDb.byIdOrSlug(id)) : Boolean(feedDb.get(id))
      if (method === 'put' && !exists) return notFound('Nothing to save')
      savedDb.set(auth.me.id, kind, id, method === 'put')
      // "The item is saved." with no body (OpenAPI document, 2026-12-29)
      return new HttpResponse(null, { status: 200 })
    }),
  ),
]

const messageHandlers: RequestHandler[] = [
  http.get(`${API}/conversations`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok(messagesDb.forUser(auth.me.id).map((c) => messagesDb.dto(messagesDb.get(c.id, auth.me.id)!, auth.me.id)))
  }),

  /** The conversation about an offer, keyed by the offer as on the live API; started on first use. */
  http.get(`${API}/conversations/:offerId`, async ({ params }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const conv = conversationFor(String(params.offerId), auth.me.id)
    // Someone else's conversation is "not found", so its existence isn't revealed
    return conv ? ok(messagesDb.dto(conv, auth.me.id, String(params.offerId))) : notFound('Conversation not found')
  }),

  /** `{ body }` only, as on the live API; the mock makes its own message key. */
  http.post(`${API}/conversations/:offerId/messages`, async ({ params, request }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const conv = conversationFor(String(params.offerId), auth.me.id)
    if (!conv) return notFound('Conversation not found')
    const otherId = conv.userIds.find((u) => u !== auth.me.id)!
    if (trustDb.between(auth.me.id, otherId))
      return json(403, 'BLOCKED', 'You can’t send messages in this conversation')
    const message = text((await body(request)).body)
    if (!message) return invalid({ body: 'Write a message first.' })
    if (message.length > MESSAGE_MAX) return invalid({ body: `Keep it under ${MESSAGE_MAX} characters.` })
    const stored = messagesDb.send(conv, auth.me.id, crypto.randomUUID(), message)
    return ok(messagesDb.messageDto(stored))
  }),

  http.post(`${API}/conversations/:offerId/read`, async ({ params }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const conv = conversationFor(String(params.offerId), auth.me.id)
    if (!conv) return notFound('Conversation not found')
    messagesDb.markRead(conv, auth.me.id)
    return new HttpResponse(null, { status: 201 })
  }),
]

/** The mock's finer alert kinds, grouped into the server's five types. */
const typeOf = (kind: NotificationKind): NotificationType => {
  if (kind.startsWith('OFFER_')) return 'OFFER'
  if (kind === 'MESSAGE') return 'MESSAGE'
  if (kind.startsWith('LISTING_') || kind.startsWith('PROMOTION_')) return 'LISTING'
  if (kind === 'COMMENT') return 'SYSTEM'
  return 'TRANSACTION'
}

/** What a mock alert's link points at, as the server's `entityType` and `entityId`. */
function entityOf(link: string): { entityType: string; entityId: string } | null {
  const url = new URL(link, 'http://mock')
  const [first, second] = url.pathname.split('/').filter(Boolean)
  if (first === 'offers' && second) return { entityType: 'offer', entityId: second }
  if (first === 'transactions' && second) return { entityType: 'transaction', entityId: second }
  if (first === 'listings' && second) return { entityType: 'listing', entityId: second }
  if (first === 'me' && second === 'listings') return { entityType: 'listing', entityId: 'mine' }
  if (first === 'messages' && second) return { entityType: 'conversation', entityId: second }
  const post = url.searchParams.get('post')
  if (first === 'feed' && post) return { entityType: 'post', entityId: post }
  return null
}

const notificationHandlers: RequestHandler[] = [
  /** In the server's shape (OpenAPI document, 2026-12-28). */
  http.get(`${API}/notifications`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok(
      notificationsDb.forUser(auth.me.id).map((n) => ({
        id: n.id,
        type: typeOf(n.kind),
        title: n.title,
        body: n.body ?? '',
        ...(entityOf(n.link) ?? { entityType: null, entityId: null }),
        readAt: n.read ? n.createdAt : null,
        createdAt: n.createdAt,
      })),
    )
  }),

  /** Undocumented on the server; the mock answers `{ notifications, messages }`. */
  http.get(`${API}/notifications/counts`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok({ notifications: notificationsDb.unread(auth.me.id), messages: messagesDb.unread(auth.me.id) })
  }),

  http.get(`${API}/notifications/preferences`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return ok({ preferences: notificationsDb.preferences(auth.me.id) })
  }),

  http.patch(`${API}/notifications/preferences`, async ({ request }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    const list = (await body(request)).preferences
    if (!Array.isArray(list)) return invalid({ preferences: 'Send the list of preferences.' })
    return ok({ preferences: notificationsDb.setPreferences(auth.me.id, list as NotificationPreference[]) })
  }),

  http.post(`${API}/notifications/read-all`, async () => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    notificationsDb.readAll(auth.me.id)
    return new HttpResponse(null, { status: 201 })
  }),

  http.post(`${API}/notifications/:id/read`, async ({ params }) => {
    const auth = await readMe()
    if ('response' in auth) return auth.response
    return notificationsDb.markRead(auth.me.id, String(params.id))
      ? new HttpResponse(null, { status: 201 })
      : notFound('Notification not found')
  }),
]

/** The conversation for an offer the member is part of, by offer (or, from older links, by conversation). */
function conversationFor(id: string, userId: string) {
  const existing = messagesDb.get(id, userId)
  if (existing) return existing
  const offer = offersDb.get(id, userId)
  return offer ? messagesDb.open(offer) : undefined
}

export const communityHandlers: RequestHandler[] = [
  ...feedHandlers,
  ...savedHandlers,
  ...messageHandlers,
  ...notificationHandlers,
]
