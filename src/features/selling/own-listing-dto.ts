import { emptyListingInput } from '@/features/selling/listing-input'
import type { ListingDraftResponseDto, ListingInputDto } from '@/lib/api/generated/types.gen'
import type { ListingInput, ListingReviewOutcome, OwnListing, OwnPromotion } from '@/types/api'

/** The generator types the server's nullable ids, labels and numbers as objects; on the wire they're plain. */
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)
const count = (value: unknown): number | null => (typeof value === 'number' ? value : null)

/** A paid promotion exists only on the mock (a hidden area); the server never sends one. */
type MockExtras = { promotion?: OwnPromotion | null }

function toReview(review: ListingDraftResponseDto['review']): ListingReviewOutcome | null {
  if (!review) return null
  return {
    outcome: review.outcome,
    reasonLabel: text(review.reasonLabel),
    message: text(review.message),
    decidedAt: review.decidedAt,
  }
}

/** One of the member's own listings (`GET /me/listings`, and every selling write) as the app's `OwnListing`. */
export function toOwnListing(dto: ListingDraftResponseDto & MockExtras): OwnListing {
  return {
    id: dto.id,
    slug: dto.slug,
    title: dto.title,
    categoryId: text(dto.categoryId),
    categoryFields: dto.categoryFields,
    description: dto.description,
    photos: dto.photos,
    condition: dto.condition,
    defects: dto.defects,
    noDefects: dto.noDefects,
    repairs: dto.repairs,
    accessories: dto.accessories,
    ownershipConfirmed: dto.ownershipConfirmed,
    ownershipDeclaration: dto.ownershipDeclaration ?? null,
    modes: dto.modes,
    askingKobo: count(dto.askingKobo),
    desiredSwap: dto.desiredSwap,
    openToOffers: dto.openToOffers,
    areaId: text(dto.areaId),
    quickSell: dto.quickSell,
    quickSellHours: count(dto.quickSellHours),
    status: dto.status,
    updatedAt: dto.updatedAt,
    ...(dto.publishedAt && { publishedAt: dto.publishedAt }),
    ...(dto.urgencyEndsAt && { urgencyEndsAt: dto.urgencyEndsAt }),
    review: toReview(dto.review),
    promotion: dto.promotion ?? null,
  }
}

const inputKeys = Object.keys(emptyListingInput) as (keyof ListingInput)[]

/**
 * The body for `POST /listings` and `PATCH /listings/:id`: only the wizard's own fields (the server rejects
 * others), with photos as `{ id, alt }`, since it reads nothing else from them.
 */
export function toListingBody(input: Partial<ListingInput>): ListingInputDto {
  const body: Record<string, unknown> = {}
  for (const key of inputKeys) {
    if (input[key] === undefined || key === 'ownershipDeclaration') continue
    body[key] = key === 'photos' ? (input.photos ?? []).map(({ id, alt }) => ({ id, alt })) : input[key]
  }
  // The declaration, and the disclosure it implies. A draft confirmed with the old checkbox is the seller's own
  const declaration = input.ownershipDeclaration ?? (input.ownershipConfirmed ? 'OWNS_ITEM' : undefined)
  if (declaration) {
    body.ownershipDeclaration = declaration
    body.listedOnBehalfOfOwner = declaration === 'AUTHORISED_TO_SELL'
    body.ownershipConfirmed = true
  }
  return body
}
