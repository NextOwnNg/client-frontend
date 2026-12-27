import type { TransactionReviewDto, TransactionSummaryDto } from '@/lib/api/generated/types.gen'
import type {
  AgreementSnapshot,
  Offer,
  Review,
  SnapshotItem,
  SwapItem,
  Transaction,
  TransactionStatus,
} from '@/types/api'

/**
 * The server sends a deal as a summary only (roadmap fact 12). The rest comes from the accepted offer, which
 * carries the agreed terms and both people, and from the deal's reviews. The mock adds what only it knows
 * (both confirmations, a meeting, a dispute's case, the terms frozen at acceptance); these win when present.
 */
export type TransactionExtras = Partial<
  Pick<
    Transaction,
    'agreement' | 'meeting' | 'confirmations' | 'dispute' | 'endedReason' | 'completedAt' | 'endedAt' | 'updatedAt'
  >
>

const KNOWN: TransactionStatus[] = ['AWAITING_HANDOVER', 'COMPLETED', 'DISPUTED', 'CANCELLED', 'EXPIRED']

const endedReasons: Partial<Record<TransactionStatus, string>> = {
  CANCELLED: 'The deal was cancelled, and both items were released.',
  EXPIRED: 'The reservation ended before both people confirmed.',
}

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

export function toReview(dto: TransactionReviewDto): Review {
  // Typed as an object by the generator; on the wire it's a string or null
  const raw: unknown = dto.note
  const note = typeof raw === 'string' && raw ? raw : undefined
  return {
    rating: dto.rating,
    ...(note && { note }),
    authorId: dto.reviewerId,
    subjectId: dto.reviewedUserId,
    createdAt: dto.createdAt,
  }
}

/**
 * A deal as the app shows it. `reviews` is the deal's published reviews, read only for a completed deal; without
 * them nobody is asked to review (the transactions list doesn't read them).
 */
export function toTransaction(
  summary: TransactionSummaryDto & TransactionExtras,
  offer: Offer,
  reviews?: TransactionReviewDto[],
): Transaction {
  const status = KNOWN.includes(summary.status as TransactionStatus) ? (summary.status as TransactionStatus) : 'UNKNOWN'
  const viewerId = offer.viewerRole === 'offerer' ? offer.offerer.id : offer.owner.id
  const all = (reviews ?? []).map(toReview)
  const mine = all.find((r) => r.authorId === viewerId)
  const theirs = all.find((r) => r.subjectId === viewerId)
  const endedReason = summary.endedReason ?? (status === 'UNKNOWN' ? undefined : endedReasons[status])
  return {
    id: summary.id,
    offerId: offer.id,
    status,
    version: summary.version,
    viewerRole: offer.viewerRole,
    offerer: offer.offerer,
    owner: offer.owner,
    agreement: summary.agreement ?? agreementFromOffer(offer, summary.createdAt),
    meeting: summary.meeting ?? null,
    confirmations: summary.confirmations ?? { offerer: null, owner: null },
    reservationExpiresAt: summary.reservationExpiresAt,
    ...(summary.dispute && { dispute: summary.dispute }),
    ...(endedReason && { endedReason }),
    ...(summary.completedAt && { completedAt: summary.completedAt }),
    ...(summary.endedAt && { endedAt: summary.endedAt }),
    review: {
      eligible: status === 'COMPLETED' && reviews !== undefined && !mine,
      ...(mine && { mine }),
      ...(theirs && { theirs }),
    },
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt ?? summary.createdAt,
  }
}
