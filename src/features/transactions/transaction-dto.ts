import { z } from 'zod'
import type { TransactionDetailDto, TransactionReviewDto } from '@/lib/api/generated/types.gen'
import type {
  AgreementSnapshot,
  DealPerson,
  Offer,
  Review,
  SnapshotItem,
  SwapItem,
  Transaction,
  TransactionStatus,
} from '@/types/api'

/**
 * A deal from `GET /transactions/:id`: people, confirmations, offer and status come typed, and since 2026-12-31 the
 * meeting and dispute too. Every untyped or nested part is still read through a tolerant schema: what doesn't fit is
 * left out (and the terms come from the accepted offer instead). The agreement snapshot is still typed only as an
 * object (roadmap Phase 6, Task 8).
 */

const KNOWN: TransactionStatus[] = ['AWAITING_HANDOVER', 'COMPLETED', 'DISPUTED', 'CANCELLED', 'EXPIRED']

const endedReasons: Partial<Record<TransactionStatus, string>> = {
  CANCELLED: 'The deal was cancelled, and both items were released.',
  EXPIRED: 'The reservation ended before both people confirmed.',
}

/** Nullable strings the generator types as objects. */
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

const image = z.looseObject({ url: z.string(), alt: z.string(), width: z.number(), height: z.number() })
const item = z.object({
  title: z.string(),
  condition: z.enum(['LIKE_NEW', 'GOOD', 'FAIR', 'FOR_PARTS']),
  defects: z.array(z.string()),
  repairs: z.string().optional(),
  photos: z.array(image),
  listingSlug: z.string().optional(),
})
const agreementSchema = z.object({
  mode: z.enum(['CASH', 'SWAP', 'SWAP_PLUS_CASH']),
  listingItem: item,
  offeredItem: item.nullable(),
  cashKobo: z.number(),
  cashDirection: z.enum(['OFFERER_PAYS_OWNER', 'OWNER_PAYS_OFFERER', 'NONE']),
  versionNumber: z.number(),
  acceptedAt: z.string(),
})
/** `TransactionDisputeDto`. `caseRef` is null until support opens a case. */
const disputeSchema = z.looseObject({
  category: z.enum(['CONDITION', 'NO_SHOW', 'PAYMENT', 'UNSAFE', 'OTHER']),
  openedById: z.string(),
  caseRef: z.string().nullish(),
})
/** `TransactionMeetingStateDto`: one person proposes; the other agreeing sets `agreedById`. */
const meetingSchema = z.looseObject({
  place: z.string(),
  time: z.string(),
  note: z.string().nullish(),
  proposedById: z.string(),
  agreedById: z.string().nullish(),
})

/** The proposer counts as agreeing to their own proposal, so both ids mean it's agreed. */
function toMeeting(value: unknown): Transaction['meeting'] {
  const m = read(meetingSchema, value, 'meeting')
  if (!m) return null
  return {
    place: m.place,
    time: m.time,
    note: m.note ?? '',
    proposedBy: m.proposedById,
    agreedBy: m.agreedById ? [m.proposedById, m.agreedById] : [m.proposedById],
  }
}

function toDispute(value: unknown): Transaction['dispute'] {
  const d = read(disputeSchema, value, 'dispute')
  if (!d) return undefined
  return { ...(d.caseRef && { caseRef: d.caseRef }), openedBy: d.openedById, category: d.category }
}

const warned = new Set<string>()
/** Reads an untyped field; in development, says once when it isn't the shape expected. */
function read<T>(schema: z.ZodType<T>, value: unknown, field: string): T | undefined {
  if (value == null) return undefined
  const result = schema.safeParse(value)
  if (result.success) return result.data
  if (import.meta.env.DEV && import.meta.env.MODE !== 'test' && !warned.has(field)) {
    warned.add(field)
    console.warn(`[api] transaction.${field} isn't the shape the client expects; ignoring it`, value)
  }
  return undefined
}

/** Whether the deal's terms have to come from its accepted offer (no snapshot the client can read). */
export const needsOffer = (detail: TransactionDetailDto) =>
  read(agreementSchema, detail.agreementSnapshot, 'agreementSnapshot') === undefined

function swapItem({ title, condition, defects, repairs, photos, listingSlug }: SwapItem): SnapshotItem {
  return { title, condition, defects, ...(repairs && { repairs }), photos, ...(listingSlug && { listingSlug }) }
}

/** The terms of the offer's last version, the one that was accepted. */
export function agreementFromOffer(offer: Offer, acceptedAt: string): AgreementSnapshot {
  const accepted = offer.versions.at(-1)!
  const { listing } = offer
  return {
    mode: accepted.mode,
    listingItem: {
      title: listing.title,
      condition: listing.condition,
      defects: listing.defectSummary ? [listing.defectSummary] : [],
      photos: [listing.cover],
      listingSlug: listing.slug,
    },
    offeredItem: accepted.offeredItem ? swapItem(accepted.offeredItem) : null,
    cashKobo: accepted.cashKobo,
    cashDirection: accepted.cashDirection,
    versionNumber: accepted.number,
    acceptedAt,
  }
}

/** Only the listing's title and address are known: the bare minimum when neither snapshot nor offer can be read. */
function agreementFromListing(detail: TransactionDetailDto): AgreementSnapshot {
  return {
    mode: 'CASH',
    listingItem: {
      title: detail.listing.title,
      condition: 'GOOD',
      defects: [],
      photos: [],
      listingSlug: detail.listing.slug,
    },
    offeredItem: null,
    cashKobo: 0,
    cashDirection: 'NONE',
    versionNumber: 0,
    acceptedAt: detail.createdAt,
  }
}

export function toReview(dto: TransactionReviewDto): Review {
  const note = text(dto.note)
  return {
    rating: dto.rating,
    ...(note && { note }),
    authorId: dto.reviewerId,
    subjectId: dto.reviewedUserId,
    createdAt: dto.createdAt,
  }
}

const person = (dto: TransactionDetailDto['offerer']): DealPerson => ({
  id: dto.id,
  displayName: text(dto.displayName) ?? 'NextOwn member',
})

/**
 * A deal as the app shows it, for the signed-in member `viewerId`. `offer` is needed only when the snapshot can't
 * be read; `reviews` (a completed deal's) decide whether the reader can still review.
 */
export function toTransaction(
  detail: TransactionDetailDto,
  { viewerId, offer, reviews }: { viewerId: string | null; offer?: Offer; reviews?: TransactionReviewDto[] },
): Transaction {
  const status = KNOWN.includes(detail.status as TransactionStatus) ? (detail.status as TransactionStatus) : 'UNKNOWN'
  const viewerRole = viewerId === detail.offerer.id ? 'offerer' : 'owner'
  const all = (reviews ?? []).map(toReview)
  const mine = all.find((r) => r.authorId === viewerId)
  const theirs = all.find((r) => r.subjectId === viewerId)
  const snapshot = read(agreementSchema, detail.agreementSnapshot, 'agreementSnapshot')
  const dispute = toDispute(detail.dispute)
  const endedReason = text(detail.endedReason) ?? (status === 'UNKNOWN' ? undefined : endedReasons[status])
  const completedAt = text(detail.completedAt)
  const endedAt = text(detail.endedAt)
  return {
    id: detail.id,
    offerId: detail.offerId,
    status,
    version: detail.version,
    viewerRole,
    offerer: person(detail.offerer),
    owner: person(detail.owner),
    agreement: snapshot ?? (offer ? agreementFromOffer(offer, detail.createdAt) : agreementFromListing(detail)),
    meeting: toMeeting(detail.meeting),
    confirmations: {
      offerer: text(detail.confirmations.offererConfirmedAt) ?? null,
      owner: text(detail.confirmations.ownerConfirmedAt) ?? null,
    },
    reservationExpiresAt: detail.reservationExpiresAt,
    ...(dispute && { dispute }),
    ...(endedReason && { endedReason }),
    ...(completedAt && { completedAt }),
    ...(endedAt && { endedAt }),
    review: {
      eligible: status === 'COMPLETED' && reviews !== undefined && !mine,
      ...(mine && { mine }),
      ...(theirs && { theirs }),
    },
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  }
}
