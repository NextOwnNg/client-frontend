import { SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { listingsDb, setPromotionLookups } from '@/mocks/db/listings'
import { notificationsDb } from '@/mocks/db/notifications'
import { runtimeConfig } from '@/mocks/fixtures/config'
import type { ListingStatus, OwnPromotion, PromotionReceipt, PromotionStatus } from '@/types/api'

/**
 * Paid promotions, as the server would run them (FICTIONAL). Time counts down only while the listing is live:
 * any other state pauses it, and closing, selling or removing the listing ends it. The clock runs on every read.
 */

type StoredPromotion = {
  id: string
  listingId: string
  ownerId: string
  days: number
  priceKobo: number
  status: PromotionStatus
  remainingMs: number
  /** When the clock was last brought up to date. */
  lastTickAt: number
  createdAt: number
  /** First time it ran; promoted listings are shown most recently started first. */
  startedAt: number | null
  endedNotified: boolean
}

const DAY = 86_400_000
const CHECKOUT_LIFETIME = 60 * 60_000
const STORAGE_KEY = 'nextown-mock-promotions'
const persistent = import.meta.env.MODE !== 'test'
const FINISHED: ListingStatus[] = ['CLOSED', 'COMPLETED', 'REMOVED']

let promotions = new Map<string, StoredPromotion>()
/** Added to the real time, so tests and the DevToolbar can move promotions forward. */
let offset = 0
let counter = 0

const now = () => Date.now() + offset

function save() {
  if (!persistent) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...promotions.values()]))
  } catch {
    // Storage unavailable: promotions last until reload
  }
}

/** Three running promotions on other sellers' listings, in different categories. */
function seed() {
  promotions = new Map()
  const live = listingsDb.details().filter((d) => d.status === 'ACTIVE' && d.seller.id !== SAMPLE_MEMBER_ID)
  ;['phones', 'gaming', 'home'].forEach((category, i) => {
    const listing = live.find((d) => d.categoryId === category)
    if (!listing) return
    const daysAgo = i + 1
    const id = `pr-seed-${i + 1}`
    promotions.set(id, {
      id,
      listingId: listing.id,
      ownerId: listing.seller.id,
      days: 7,
      priceKobo: 300_000,
      status: 'running',
      remainingMs: (7 - daysAgo) * DAY,
      lastTickAt: now(),
      createdAt: now() - daysAgo * DAY,
      startedAt: now() - daysAgo * DAY,
      endedNotified: false,
    })
  })
}

function load() {
  seed()
  if (!persistent) return
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) promotions = new Map((JSON.parse(raw) as StoredPromotion[]).map((p) => [p.id, p]))
  } catch {
    // Corrupted entry: start from the seed
  }
}

function titleOf(listingId: string) {
  return listingsDb.byIdOrSlug(listingId)?.detail.title ?? 'Your listing'
}

/** Brings one promotion up to date with the clock and its listing's state. */
function tick(p: StoredPromotion, at: number) {
  if (p.status === 'awaiting_payment' || p.status === 'ended') return
  if (p.status === 'running') p.remainingMs -= at - p.lastTickAt
  p.lastTickAt = at

  const status = listingsDb.byIdOrSlug(p.listingId)?.detail.status
  if (p.remainingMs <= 0) {
    p.remainingMs = 0
    p.status = 'ended'
    if (!p.endedNotified) {
      p.endedNotified = true
      notificationsDb.notify(
        p.ownerId,
        'PROMOTION_ENDED',
        'Your promotion has ended',
        '/me/listings?tab=active',
        `${titleOf(p.listingId)} is back to an ordinary listing. You can promote it again.`,
      )
    }
  } else if (!status || FINISHED.includes(status)) {
    p.status = 'ended'
  } else if (status === 'ACTIVE') {
    if (p.startedAt === null) {
      p.startedAt = at
      notificationsDb.notify(
        p.ownerId,
        'PROMOTION_STARTED',
        `${titleOf(p.listingId)} is now promoted`,
        '/me/listings?tab=active',
        `It shows as Promoted for ${p.days} days.`,
      )
    }
    p.status = 'running'
  } else {
    p.status = 'waiting'
  }
}

function sync() {
  const at = now()
  for (const [id, p] of promotions) {
    // An unpaid checkout lapses after an hour, leaving nothing behind
    if (p.status === 'awaiting_payment' && at - p.createdAt > CHECKOUT_LIFETIME) promotions.delete(id)
    else tick(p, at)
  }
  save()
}

const latestFor = (listingId: string) =>
  [...promotions.values()].filter((p) => p.listingId === listingId).sort((a, b) => b.createdAt - a.createdAt)[0]

function toOwn(p: StoredPromotion): OwnPromotion {
  const remainingSeconds = Math.max(0, Math.round(p.remainingMs / 1000))
  return {
    id: p.id,
    status: p.status,
    days: p.days,
    priceKobo: p.priceKobo,
    remainingSeconds,
    endsAt: p.status === 'running' ? new Date(Date.now() + p.remainingMs).toISOString() : null,
  }
}

/** The pretend provider's page; a real provider returns its own hosted checkout. */
const checkoutUrlOf = (id: string) => `/mock-checkout/${id}`

const OPEN: PromotionStatus[] = ['awaiting_payment', 'waiting', 'running']

export const promotionsDb = {
  start(
    listingId: string,
    ownerId: string,
    packageId: string,
  ): { promotionId: string; checkoutUrl: string } | { error: 'state' | 'package' } {
    sync()
    const pack = runtimeConfig.promotionPackages.find((p) => p.id === packageId)
    if (!pack) return { error: 'package' }
    const status = listingsDb.byIdOrSlug(listingId)?.detail.status
    if (status !== 'ACTIVE' && status !== 'PENDING_REVIEW') return { error: 'state' }
    if (OPEN.includes(latestFor(listingId)?.status ?? 'ended')) return { error: 'state' }

    const id = `pr-${Date.now().toString(36)}${(counter++).toString(36)}`
    promotions.set(id, {
      id,
      listingId,
      ownerId,
      days: pack.days,
      priceKobo: pack.priceKobo,
      status: 'awaiting_payment',
      remainingMs: pack.days * DAY,
      lastTickAt: now(),
      createdAt: now(),
      startedAt: null,
      endedNotified: false,
    })
    save()
    return { promotionId: id, checkoutUrl: checkoutUrlOf(id) }
  },

  /** The provider confirmed payment: the clock starts if the listing is live, or waits until it is. */
  pay(promotionId: string): boolean {
    sync()
    const p = promotions.get(promotionId)
    if (p?.status !== 'awaiting_payment') return false
    p.status = 'waiting'
    p.lastTickAt = now()
    tick(p, now())
    save()
    return true
  },

  get(promotionId: string, userId: string): PromotionReceipt | undefined {
    sync()
    const p = promotions.get(promotionId)
    if (!p || p.ownerId !== userId) return undefined
    const checkoutUrl = p.status === 'awaiting_payment' ? checkoutUrlOf(p.id) : null
    return { ...toOwn(p), listingId: p.listingId, checkoutUrl }
  },

  ownOf(listingId: string): OwnPromotion | null {
    sync()
    const p = latestFor(listingId)
    return p ? toOwn(p) : null
  },

  promoted(listingId: string): boolean {
    sync()
    return latestFor(listingId)?.status === 'running'
  },

  /** Running promotions' listings, most recently started first. */
  promotedIds(): string[] {
    sync()
    return [...promotions.values()]
      .filter((p) => p.status === 'running')
      .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
      .map((p) => p.listingId)
  },
}

setPromotionLookups({ promoted: promotionsDb.promoted, own: promotionsDb.ownOf })
load()

/** Controls for the DevToolbar and tests. */
export const mockPromotions = {
  /** Moves every clock forward, as if `ms` had passed. */
  advance(ms: number) {
    sync()
    offset += ms
    sync()
  },
  /** Whether the member has a promotion counting down now. */
  hasRunning(userId: string): boolean {
    sync()
    return [...promotions.values()].some((p) => p.ownerId === userId && p.status === 'running')
  },
  /** Uses up the member's most recently started running promotion. */
  endNewest(userId: string): boolean {
    sync()
    const newest = [...promotions.values()]
      .filter((p) => p.ownerId === userId && p.status === 'running')
      .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))[0]
    if (!newest) return false
    newest.remainingMs = 0
    sync()
    return true
  },
  reset() {
    offset = 0
    seed()
  },
}
