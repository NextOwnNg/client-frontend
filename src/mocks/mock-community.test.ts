import { beforeEach, describe, expect, it } from 'vitest'
import { isApiError } from '@/lib/api/api-error'
import { fetchConversation, fetchConversations } from '@/features/messages/api'
import { fetchNotificationCounts, fetchNotifications, markAllRead } from '@/features/notifications/api'
import { apiClient, idempotencyHeaders } from '@/lib/api/client'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { mockFeed } from '@/mocks/db/feed'
import { mockListings } from '@/mocks/db/listings'
import { mockMessages } from '@/mocks/db/messages'
import { mockOffers } from '@/mocks/db/offers'
import { savedDb } from '@/mocks/db/saved'
import { setApiModeOverride, setAreaOverrides } from '@/lib/features'
import type { FeedComment, FeedPost, Paginated, SavedIds } from '@/types/api'

const fail = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('Expected the request to fail')
    },
    (e: unknown) => {
      if (!isApiError(e)) throw e
      return e
    },
  )

/** The payload, from the envelope the server (and the mock) wraps successes in. */
const get = async <T>(path: string) => (await apiClient.get<{ data: T }>(path)).data.data
const feedPage = (cursor?: string) => get<Paginated<FeedPost>>(`/feed${cursor ? `?cursor=${cursor}` : ''}`)

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))

describe('mock feed API', () => {
  it('pages newest first without repeating a post', async () => {
    const first = await feedPage()
    const second = await feedPage(first.nextCursor!)
    const ids = [...first.items, ...second.items].map((p) => p.id)

    expect(first.items[0]!.id).toBe('p-switch')
    expect(new Set(ids).size).toBe(ids.length)
    expect(second.nextCursor).not.toBeNull()
  })

  it('joins each post with its listing as it is now (FE-FED-01)', async () => {
    mockListings.expire('l2')
    const posts = (await feedPage()).items

    expect(posts.find((p) => p.id === 'p-macbook')!.listing!.status).toBe('EXPIRED')
    expect(posts.find((p) => p.id === 'p-xbox')!.listing!.status).toBe('RESERVED')
  })

  it('removes the post with its listing, and keeps no caption (ruling R6-2)', async () => {
    const all = [...(await feedPage()).items, ...(await feedPage('5')).items, ...(await feedPage('10')).items]
    const gone = all.filter((p) => p.removed)

    expect(gone.map((p) => p.id).sort()).toEqual(['p-ipad-removed', 'p-removed-listing'])
    expect(gone.every((p) => p.listing === null && p.caption === '')).toBe(true)
  })

  it('shares only the member’s own active listing, once (FE-FED-06)', async () => {
    const theirs = await fail(apiClient.post('/feed', { listingId: 'l2', caption: 'Not mine' }))
    expect(theirs.status).toBe(422)

    const twice = await fail(apiClient.post('/feed', { listingId: 'l1', caption: 'Again' }))
    expect(twice.code).toBe('ALREADY_SHARED')

    const created = (
      await apiClient.post<{ data: FeedPost }>('/feed', { listingId: 'l6', caption: 'Space Grey, like new' })
    ).data.data
    expect(created.listing!.id).toBe('l6')
    expect((await feedPage()).items[0]!.id).toBe(created.id)
  })

  it('lists comments newest first, without the text of removed ones', async () => {
    const comments = await get<FeedComment[]>('/feed/p-switch/comments')

    expect(comments.map((c) => c.id)).toEqual(['c-3', 'c-2', 'c-1'])
    expect(comments[0]).toMatchObject({ removed: true, body: '' })
  })

  it('marks a reply with the comment it answers', async () => {
    const comments = await get<FeedComment[]>('/feed/p-switch/comments')

    expect(comments.find((c) => c.id === 'c-2')).toMatchObject({ parentId: 'c-1' })
    expect(comments.find((c) => c.id === 'c-1')).toMatchObject({ parentId: null })
  })

  it('adds a reply to a comment and tells the person replied to', async () => {
    const reply = (
      await apiClient.post<{ data: FeedComment }>('/feed/p-switch/comments', {
        body: 'Is the dock included too?',
        parentId: 'c-1',
      })
    ).data.data
    expect(reply.parentId).toBe('c-1')

    mockAuth.signInAs('u-amaka')
    // Feed alerts are the mock's own; in the server's grouping they're SYSTEM, opening the post
    expect((await fetchNotifications())[0]).toMatchObject({
      kind: 'SYSTEM',
      title: 'Tolu A. replied to your comment',
      link: '/feed?post=p-switch',
    })
  })

  it('keeps threads one level deep: a reply to a reply joins the same thread', async () => {
    const reply = (
      await apiClient.post<{ data: FeedComment }>('/feed/p-switch/comments', { body: 'Thanks!', parentId: 'c-2' })
    ).data.data

    expect(reply.parentId).toBe('c-1')
  })

  it('refuses a reply to a comment that isn’t on the post or was removed', async () => {
    const elsewhere = await fail(apiClient.post('/feed/p-switch/comments', { body: 'Hi', parentId: 'c-4' }))
    const removed = await fail(apiClient.post('/feed/p-switch/comments', { body: 'Hi', parentId: 'c-3' }))

    expect(elsewhere.status).toBe(422)
    expect(removed.status).toBe(422)
  })

  it('adds a comment, notifies the author, and throttles bursts', async () => {
    const comment = (
      await apiClient.post<{ data: FeedComment }>('/feed/p-switch/comments', { body: 'Still available?' })
    ).data.data
    expect((await get<FeedComment[]>('/feed/p-switch/comments'))[0]!.id).toBe(comment.id)

    mockAuth.signInAs('u-zainab')
    expect((await fetchNotifications())[0]).toMatchObject({ kind: 'SYSTEM', title: 'Tolu A. commented on your post' })

    mockFeed.rateLimitNextComment()
    const limited = await fail(apiClient.post('/feed/p-switch/comments', { body: 'Hello' }))
    expect(limited.status).toBe(429)
  })

  it('asks guests to sign in before commenting', async () => {
    mockAuth.reset()
    const error = await fail(apiClient.post('/feed/p-switch/comments', { body: 'Hi' }))
    expect(error.status).toBe(401)
  })
})

describe('mock saved API', () => {
  it('saves idempotently and unsaves', async () => {
    await apiClient.put('/saved/listing/l2')
    await apiClient.put('/saved/listing/l2')
    expect((await get<SavedIds>('/saved/ids')).listings.filter((id) => id === 'l2')).toHaveLength(1)

    await apiClient.delete('/saved/listing/l2')
    expect((await get<SavedIds>('/saved/ids')).listings).not.toContain('l2')
  })

  it('saves a listing it doesn’t know once listings come from the real API (hybrid)', async () => {
    setApiModeOverride('hybrid')
    // Mock sign-in stays on for the test; only listings move to the real API
    setAreaOverrides({ discovery: 'live', auth: 'mock' })

    await apiClient.put('/saved/listing/cmxz2c4q5000jsbbf6y0vyoqn')

    expect((await get<SavedIds>('/saved/ids')).listings).toContain('cmxz2c4q5000jsbbf6y0vyoqn')
  })

  it('still refuses an unknown listing while listings are mocked', async () => {
    const error = await apiClient.put('/saved/listing/nope').catch((e: unknown) => e)

    expect(error).toMatchObject({ status: 404 })
  })

  it('answers a save with no body, as the server documents', async () => {
    const res = await apiClient.put('/saved/listing/l2')

    expect(res.status).toBe(200)
    expect(res.data).toBeFalsy()
  })

  it('returns saved listings as summaries, without ones that are gone', async () => {
    savedDb.set(SAMPLE_MEMBER_ID, 'listing', 'l-gone', true)
    const listings = await get<{ id: string; title: string }[]>('/saved/listings')
    const ids = (await get<SavedIds>('/saved/ids')).listings

    expect(listings.map((l) => l.id)).toEqual(ids.filter((id) => id !== 'l-gone'))
    expect(listings[0]).toHaveProperty('title')
  })

  it('returns saved posts with their live listing', async () => {
    const posts = await get<FeedPost[]>('/saved/posts')
    expect(posts.map((p) => p.id)).toEqual(['p-macbook', 'p-xbox'])
    expect(posts[1]!.listing!.status).toBe('RESERVED')
  })
})

/** Conversations on the live contract: keyed by offer, text only; the client weaves in the offer's cards. */
describe('mock messages API', () => {
  const XBOX = 'o-xbox-accepted'
  const MACBOOK = 'o-macbook-for-iphone'
  const thread = (offerId: string) => fetchConversation(offerId)

  it('answers in the server’s shape: keyed by offer, with text messages only', async () => {
    const dto = (
      await apiClient.get<{ success: true; data: Record<string, unknown> & { messages: { body: string }[] } }>(
        `/conversations/${XBOX}`,
      )
    ).data

    expect(dto.success).toBe(true)
    expect(dto.data).toMatchObject({ offerId: XBOX, listingId: expect.any(String) as unknown })
    expect(Object.keys(dto.data.messages[0]!).sort()).toEqual([
      'body',
      'createdAt',
      'deletedAt',
      'editedAt',
      'id',
      'senderId',
    ])
  })

  it('opens the conversation for an offer the member is part of, the first time it’s asked for (ruling R6-5)', async () => {
    const fresh = await thread('o-ps4-counter')
    expect(fresh).toMatchObject({ id: 'o-ps4-counter', offerId: 'o-ps4-counter' })
    expect((await fetchConversations()).some((c) => c.id === 'o-ps4-counter')).toBe(true)
  })

  it('hides other people’s conversations', async () => {
    mockAuth.signInAs('u-zainab')
    expect((await fail(thread(XBOX))).status).toBe(404)
  })

  it('takes a message as its text only', async () => {
    const sent = (
      await apiClient.post<{ data: { id: string; body: string } }>(`/conversations/${XBOX}/messages`, {
        body: 'See you at 3',
      })
    ).data.data

    expect(sent.body).toBe('See you at 3')
    expect((await thread(XBOX)).messages.filter((m) => m.id === sent.id)).toHaveLength(1)
  })

  it('shows each offer version as a card with the offer’s current status (ruling R6-6)', async () => {
    const { messages } = await thread(XBOX)
    const cards = messages.filter((m) => m.kind === 'offer')

    expect(cards.map((c) => c.offer!.versionNumber)).toEqual([1, 2, 3])
    expect(cards.every((c) => c.offer!.offerStatus === 'ACCEPTED')).toBe(true)
    expect(cards.map((c) => c.offer!.current)).toEqual([false, false, true])
    expect(messages.find((m) => m.kind === 'event')!.link).toBe('/transactions/t-o-xbox-accepted')
  })

  it('adds a card when an offer is countered', async () => {
    expect((await thread(MACBOOK)).messages.filter((m) => m.kind === 'offer')).toHaveLength(1)

    // Acting as Chidi, the toolbar control has Tolu counter
    mockAuth.signInAs('u-chidi')
    mockOffers.otherPartyCounters(MACBOOK)
    mockAuth.signInAs(SAMPLE_MEMBER_ID)

    const cards = (await thread(MACBOOK)).messages.filter((m) => m.kind === 'offer')
    expect(cards).toHaveLength(2)
    expect(cards[1]!.offer).toMatchObject({ authorId: 'u-tolu', current: true, versionNumber: 2 })
    expect(cards[0]!.offer!.current).toBe(false)
  })

  it('hides moderated text and refuses sends once blocked (FE-MSG-06)', async () => {
    const moderated = (await thread(XBOX)).messages.find((m) => m.moderated)!
    expect(moderated.body).toBe('')

    mockMessages.toggleBlockedByOther(XBOX)
    expect((await thread(XBOX)).blocked).toBe('by-them')
    const refused = await fail(apiClient.post(`/conversations/${XBOX}/messages`, { body: 'Hello?' }))
    expect(refused.status).toBe(403)
  })

  it('counts unread messages until the thread is read', async () => {
    expect((await fetchNotificationCounts()).messages).toBe(1)
    await apiClient.post(`/conversations/${MACBOOK}/read`)
    expect((await fetchNotificationCounts()).messages).toBe(0)
  })
})

/** Notifications on the live contract: the server's five types, with what each is about. */
describe('mock notifications API', () => {
  it('tells the other person when someone acts on an offer (MSG-03)', async () => {
    mockAuth.signInAs('u-zainab')
    await apiClient.post('/offers/o-switch-waiting/decline', {}, { headers: idempotencyHeaders('decline-switch') })

    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    expect((await fetchNotifications())[0]).toMatchObject({
      kind: 'OFFER',
      title: 'Zainab M. declined your offer',
      link: '/offers/o-switch-waiting',
      read: false,
    })
  })

  it('marks one, then every one, as read', async () => {
    const unread = async () => (await fetchNotificationCounts()).notifications
    expect(await unread()).toBe(2)

    await apiClient.post('/notifications/n-ps4/read')
    expect(await unread()).toBe(1)

    await markAllRead()
    expect(await unread()).toBe(0)
  })
})
