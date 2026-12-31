import { requiredChecks } from '@/features/transactions/transaction-view'
import { authDb } from '@/mocks/db/auth'
import { listingsDb } from '@/mocks/db/listings'
import { notificationsDb } from '@/mocks/db/notifications'
import { offersDb } from '@/mocks/db/offers'
import { trustDb } from '@/mocks/db/trust'
import { runtimeConfig } from '@/mocks/fixtures/config'
import { seedTransactions } from '@/mocks/fixtures/transactions'
import type { TransactionDetailDto, TransactionReviewDto } from '@/lib/api/generated/types.gen'
import type {
  AgreementSnapshot,
  CancelReason,
  ConfirmCheck,
  DisputeCategory,
  Meeting,
  NotificationKind,
  Review,
  TransactionStatus,
} from '@/types/api'
import { mockViewer } from '@/mocks/viewer'

/**
 * The mock API's deals: one per accepted offer. FICTIONAL. The agreement is a copy made at acceptance;
 * items are reserved while the deal is open, completed when both people confirm, and released if it is
 * cancelled or its reservation ends unconfirmed.
 */

export type StoredTransaction = {
  id: string
  offerId: string
  offererId: string
  ownerId: string
  listingId: string
  offeredItemId: string | null
  status: TransactionStatus
  /** Goes up on every change; writes must send it back as `expectedVersion`. */
  version: number
  agreement: AgreementSnapshot
  meeting: Meeting | null
  confirmations: { offerer: string | null; owner: string | null }
  reservationExpiresAt: string
  dispute?: { caseRef: string; openedBy: string; category: DisputeCategory; statement: string }
  endedReason?: string
  completedAt?: string
  endedAt?: string
  reviews: Review[]
  createdAt: string
  updatedAt: string
}

type Replay = { userId: string; transactionId: string; status: number }

const STORAGE_KEY = 'nextown-mock-transactions'
const persistent = import.meta.env.MODE !== 'test'
const DAY = 86_400_000

let transactions = new Map<string, StoredTransaction>()
let replays = new Map<string, Replay>()
let failAfterSave = false
let caseNumber = 104_200

function save() {
  if (!persistent) return
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ transactions: [...transactions.values()], replays: [...replays], caseNumber }),
    )
  } catch {
    // Storage full or unavailable: changes last until reload
  }
}

/** Deals saved before versions existed start at 1. */
const withVersion = (t: Omit<StoredTransaction, 'version'> & { version?: number }): StoredTransaction => ({
  ...t,
  version: t.version ?? 1,
})

function seed() {
  transactions = new Map(seedTransactions().map((t) => [t.id, withVersion(t)]))
  replays = new Map()
  caseNumber = 104_200
}

function load() {
  seed()
  if (!persistent) return
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const saved = JSON.parse(raw) as {
      transactions: StoredTransaction[]
      replays: [string, Replay][]
      caseNumber: number
    }
    transactions = new Map(saved.transactions.map((t) => [t.id, withVersion(t)]))
    replays = new Map(saved.replays)
    caseNumber = saved.caseNumber
  } catch {
    // Corrupted entry: start from the seeded deals
  }
}
load()

export const roleOf = (tx: StoredTransaction, userId: string) => (userId === tx.offererId ? 'offerer' : 'owner')
const otherOf = (tx: StoredTransaction, userId: string) => (userId === tx.offererId ? tx.ownerId : tx.offererId)

/** Tells the other person what `actorId` just did (MSG-03). Never the meeting place or time. */
function notifyOther(tx: StoredTransaction, actorId: string, kind: NotificationKind, verb: string) {
  notificationsDb.notify(
    otherOf(tx, actorId),
    kind,
    `${authDb.seller(actorId).displayName} ${verb}`,
    `/transactions/${tx.id}`,
    tx.agreement.listingItem.title,
  )
}

function touch(tx: StoredTransaction) {
  tx.updatedAt = new Date().toISOString()
  tx.version += 1
}

/** Put both items into a state: reserved, completed, or back on offer. */
function setItems(tx: StoredTransaction, state: 'RESERVED' | 'COMPLETED' | 'ACTIVE') {
  listingsDb.setStatus(tx.listingId, state)
  if (!tx.offeredItemId) return
  if (!offersDb.setItemReserved(tx.offeredItemId, state !== 'ACTIVE')) listingsDb.setStatus(tx.offeredItemId, state)
}

function end(tx: StoredTransaction, status: 'CANCELLED' | 'EXPIRED', reason: string, release: boolean) {
  tx.status = status
  tx.endedReason = reason
  tx.endedAt = new Date().toISOString()
  touch(tx)
  if (release) setItems(tx, 'ACTIVE')
}

/** The reservation's end is checked whenever a deal is read (ruling R5-4). */
function refresh(tx: StoredTransaction) {
  if (tx.status !== 'AWAITING_HANDOVER' || Date.parse(tx.reservationExpiresAt) > Date.now()) return
  const confirmed = Boolean(tx.confirmations.offerer || tx.confirmations.owner)
  if (confirmed) {
    // Never release items one person says they've exchanged: support looks at it first (UX-23)
    end(tx, 'EXPIRED', 'Only one person confirmed before the reservation ended. Support will review the deal.', false)
  } else {
    end(tx, 'EXPIRED', 'Neither person confirmed before the reservation ended, so both items were released.', true)
  }
  save()
}

/** Nullable strings the generator types as objects. */
const maybe = (value: string | undefined) => (value ?? null) as unknown as { [key: string]: unknown } | null

/**
 * What `GET /transactions` and `GET /transactions/:id` answer, shaped like the server's detail (OpenAPI document,
 * 2026-12-31): the meeting and dispute in their typed shapes. The agreement snapshot is still untyped there; the
 * mock sends it in the shape the client reads.
 */
function view(tx: StoredTransaction): TransactionDetailDto {
  const listing = listingsDb.byIdOrSlug(tx.listingId)?.detail
  return {
    id: tx.id,
    status: tx.status,
    version: tx.version,
    createdAt: tx.createdAt,
    reservationExpiresAt: tx.reservationExpiresAt,
    offerId: tx.offerId,
    listing: { id: tx.listingId, title: tx.agreement.listingItem.title, slug: listing?.slug ?? tx.listingId },
    offerer: { id: tx.offererId, displayName: authDb.seller(tx.offererId).displayName as never },
    owner: { id: tx.ownerId, displayName: authDb.seller(tx.ownerId).displayName as never },
    confirmations: {
      offererConfirmedAt: maybe(tx.confirmations.offerer ?? undefined),
      ownerConfirmedAt: maybe(tx.confirmations.owner ?? undefined),
    },
    payment: null,
    agreementSnapshot: tx.agreement,
    statusValues: ['AWAITING_HANDOVER', 'COMPLETED', 'DISPUTED', 'CANCELLED', 'EXPIRED'],
    meeting: tx.meeting && {
      place: tx.meeting.place,
      time: tx.meeting.time,
      note: (tx.meeting.note || null) as never,
      proposedById: tx.meeting.proposedBy,
      agreedById: (tx.meeting.agreedBy.find((id) => id !== tx.meeting?.proposedBy) ?? null) as never,
      agreedAt: null,
    },
    cancellation: null,
    dispute: tx.dispute
      ? {
          category: tx.dispute.category,
          statement: tx.dispute.statement,
          openedById: tx.dispute.openedBy,
          caseRef: tx.dispute.caseRef as never,
        }
      : null,
    completedAt: maybe(tx.completedAt),
    endedAt: maybe(tx.endedAt),
    endedReason: maybe(tx.endedReason),
    updatedAt: tx.updatedAt,
  }
}

export const transactionsDb = {
  create(
    fields: Pick<
      StoredTransaction,
      'id' | 'offerId' | 'offererId' | 'ownerId' | 'listingId' | 'offeredItemId' | 'agreement'
    >,
  ) {
    const now = new Date().toISOString()
    transactions.set(fields.id, {
      ...fields,
      status: 'AWAITING_HANDOVER',
      version: 1,
      meeting: null,
      confirmations: { offerer: null, owner: null },
      reservationExpiresAt: new Date(Date.now() + runtimeConfig.reservationDays * DAY).toISOString(),
      reviews: [],
      createdAt: now,
      updatedAt: now,
    })
    save()
  },

  statusOf(id: string): TransactionStatus | undefined {
    const tx = transactions.get(id)
    if (tx) refresh(tx)
    return tx?.status
  },

  forUser(userId: string): TransactionDetailDto[] {
    return [...transactions.values()]
      .filter((t) => t.offererId === userId || t.ownerId === userId)
      .map((t) => {
        refresh(t)
        return t
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map(view)
  },

  get(id: string, userId: string): StoredTransaction | undefined {
    const tx = transactions.get(id)
    if (!tx || (tx.offererId !== userId && tx.ownerId !== userId)) return undefined
    refresh(tx)
    return tx
  },

  view,

  proposeMeeting(tx: StoredTransaction, userId: string, meeting: Pick<Meeting, 'place' | 'time' | 'note'>) {
    tx.meeting = { ...meeting, proposedBy: userId, agreedBy: [userId] }
    notifyOther(tx, userId, 'MEETING_UPDATED', 'suggested where and when to meet')
    touch(tx)
    save()
  },

  agreeMeeting(tx: StoredTransaction, userId: string) {
    if (tx.meeting && !tx.meeting.agreedBy.includes(userId)) tx.meeting.agreedBy.push(userId)
    touch(tx)
    save()
  },

  /** Records one person's confirmation; the second one completes the deal (FE-TRX-07). */
  confirm(tx: StoredTransaction, userId: string) {
    tx.confirmations[roleOf(tx, userId)] = new Date().toISOString()
    notifyOther(tx, userId, 'CONFIRMED', 'confirmed the exchange')
    if (tx.confirmations.offerer && tx.confirmations.owner) {
      tx.status = 'COMPLETED'
      tx.completedAt = new Date().toISOString()
      setItems(tx, 'COMPLETED')
    }
    touch(tx)
    save()
  },

  requiredChecks: (tx: StoredTransaction, userId: string): ConfirmCheck[] =>
    requiredChecks(tx.agreement, roleOf(tx, userId)),

  /** Cancels at once, before anyone confirms, and releases both items (the live rule: no request to accept). */
  cancel(tx: StoredTransaction, userId: string, reason: CancelReason) {
    const name = authDb.seller(userId).displayName
    end(tx, 'CANCELLED', `${name} cancelled the deal (${reasonWords[reason]}). Both items were released.`, true)
    notifyOther(tx, userId, 'CANCEL_REQUESTED', 'cancelled the deal')
    save()
  },

  dispute(tx: StoredTransaction, userId: string, category: DisputeCategory, statement = '') {
    tx.status = 'DISPUTED'
    const dispute = { caseRef: `NX-${String(++caseNumber).padStart(6, '0')}`, openedBy: userId, category, statement }
    tx.dispute = dispute
    // Disputes are cases too, so they appear in the reporter's My reports (ruling R7-1)
    trustDb.report({
      reporterId: userId,
      targetType: 'transaction',
      targetId: tx.id,
      targetLabel: `Deal for “${tx.agreement.listingItem.title}”`,
      reason: category,
      description: '',
      evidenceIds: [],
      caseRef: dispute.caseRef,
    })
    notifyOther(tx, userId, 'DISPUTE_OPENED', 'reported a problem with the deal')
    touch(tx)
    save()
  },

  review(tx: StoredTransaction, userId: string, rating: number, note?: string) {
    const subjectId = otherOf(tx, userId)
    tx.reviews.push({
      rating,
      note: note?.trim() || undefined,
      authorId: userId,
      subjectId,
      createdAt: new Date().toISOString(),
    })
    authDb.addReview(subjectId, rating)
    touch(tx)
    save()
  },

  /** `GET /transactions/:id/reviews`, shaped like the server's. */
  reviewsFor(tx: StoredTransaction): TransactionReviewDto[] {
    return tx.reviews.map((r) => ({
      id: `r-${tx.id}-${r.authorId}`,
      transactionId: tx.id,
      reviewerId: r.authorId,
      reviewedUserId: r.subjectId,
      rating: r.rating,
      note: (r.note ?? null) as TransactionReviewDto['note'],
      status: 'PUBLISHED',
      createdAt: r.createdAt,
    }))
  },

  /** `GET /me/reviews`: `{ given, received }`, each item a `TransactionReviewDto`, newest first. */
  reviewsOf(userId: string): { received: TransactionReviewDto[]; given: TransactionReviewDto[] } {
    const all = [...transactions.values()].flatMap((tx) => transactionsDb.reviewsFor(tx))
    const newest = (a: TransactionReviewDto, b: TransactionReviewDto) =>
      Date.parse(b.createdAt) - Date.parse(a.createdAt)
    return {
      received: all.filter((r) => r.reviewedUserId === userId).sort(newest),
      given: all.filter((r) => r.reviewerId === userId).sort(newest),
    }
  },

  replay(key: string | null, userId: string) {
    const found = key ? replays.get(key) : undefined
    return found?.userId === userId ? found : undefined
  },

  remember(key: string | null, replay: Replay) {
    if (!key) return
    replays.set(key, replay)
    save()
  },

  takeFailAfterSave() {
    const fail = failAfterSave
    failAfterSave = false
    return fail
  },
}

/** The dev toolbar's target: the given deal, or the newest open one the member is part of. */
function target(id?: string) {
  const me = mockViewer()?.id
  if (!me) return undefined
  if (id) return transactionsDb.get(id, me)
  return [...transactions.values()]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .find((t) => (t.offererId === me || t.ownerId === me) && (refresh(t), t.status === 'AWAITING_HANDOVER'))
}

const other = (tx: StoredTransaction) => otherOf(tx, mockViewer()!.id)

const reasonWords: Record<CancelReason, string> = {
  CANT_MEET: 'they can’t meet',
  CHANGED_MIND: 'they changed their mind',
  ITEM_PROBLEM: 'a problem with an item',
  OTHER: 'another reason',
}

/** Controls for the dev toolbar and tests. Each one acts as the other person in the deal. */
export const mockTransactions = {
  otherPartyConfirms(id?: string) {
    const tx = target(id)
    if (!tx || tx.confirmations[roleOf(tx, other(tx))]) return false
    transactionsDb.confirm(tx, other(tx))
    return true
  },
  otherPartyProposesMeeting(id?: string) {
    const tx = target(id)
    if (!tx) return false
    const time = new Date(Date.now() + 2 * DAY)
    time.setUTCHours(15, 0, 0, 0)
    transactionsDb.proposeMeeting(tx, other(tx), {
      place: 'Pilot Mall, by the main entrance',
      time: time.toISOString(),
      note: 'I’ll be in a blue shirt. Call through the app if you’re running late.',
    })
    return true
  },
  otherPartyDisputes(id?: string) {
    const tx = target(id)
    if (!tx) return false
    transactionsDb.dispute(tx, other(tx), 'CONDITION')
    return true
  },
  /** The reservation has 20 hours left (shows the warning). */
  nearlyEnd(id?: string) {
    const tx = target(id)
    if (!tx) return false
    tx.reservationExpiresAt = new Date(Date.now() + 20 * 3_600_000).toISOString()
    save()
    return true
  },
  endReservation(id?: string) {
    const tx = target(id)
    if (!tx) return false
    tx.reservationExpiresAt = new Date(Date.now() - 60_000).toISOString()
    refresh(tx)
    return true
  },
  saveThenFailNext() {
    failAfterSave = true
  },
  reset() {
    seed()
    failAfterSave = false
  },
}
