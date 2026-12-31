import type { TransactionDetailDto } from '@/lib/api/generated/types.gen'
import type { ReviewWithContext } from '@/types/api'

/**
 * `GET /me/reviews`: `{ given, received }`. The document doesn't describe the items; they're read as
 * `TransactionReviewDto`, and each is named from the member's deal it belongs to (`GET /transactions`).
 */
export type MyReviews = { given: ReviewWithContext[]; received: ReviewWithContext[] }

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

function nameOf(deal: TransactionDetailDto, id: string): string | undefined {
  const person = [deal.offerer, deal.owner].find((p) => p.id === id)
  return person ? text(person.displayName) : undefined
}

function toReviews(value: unknown, deals: Map<string, TransactionDetailDto>): ReviewWithContext[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const raw = record(item)
    const transactionId = text(raw?.transactionId)
    const authorId = text(raw?.reviewerId)
    const subjectId = text(raw?.reviewedUserId)
    const createdAt = text(raw?.createdAt)
    const rating = raw?.rating
    if (!raw || !text(raw.id) || !transactionId || !authorId || !subjectId || !createdAt) return []
    if (typeof rating !== 'number') return []
    const note = text(raw.note)
    const deal = deals.get(transactionId)
    const authorName = deal && nameOf(deal, authorId)
    const subjectName = deal && nameOf(deal, subjectId)
    const itemTitle = deal && text(deal.listing.title)
    return [
      {
        rating,
        ...(note && { note }),
        authorId,
        subjectId,
        createdAt,
        transactionId,
        ...(authorName && { authorName }),
        ...(subjectName && { subjectName }),
        ...(itemTitle && { itemTitle }),
      },
    ]
  })
}

export function toMyReviews(raw: unknown, deals: TransactionDetailDto[]): MyReviews {
  const dto = record(raw)
  const byId = new Map(deals.map((d) => [d.id, d]))
  return { given: toReviews(dto?.given, byId), received: toReviews(dto?.received, byId) }
}
