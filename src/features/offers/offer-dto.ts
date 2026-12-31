import { toListingSummary, toPublicSeller } from '@/features/listings/listing-dto'
import type {
  CreateOfferItemDto,
  OfferResponseDto,
  OfferVersionResponseDto,
  SwapItemResponseDto,
} from '@/lib/api/generated/types.gen'
import type { Offer, OfferItemInput, OfferVersion, SwapItem } from '@/types/api'

/** The generator types the server's nullable ids as objects; on the wire they're strings or null. */
const id = (value: unknown): string | null => (typeof value === 'string' ? value : null)

export function toSwapItem(dto: SwapItemResponseDto): SwapItem {
  return dto
}

function toVersion(dto: OfferVersionResponseDto): OfferVersion {
  return {
    ...dto,
    offeredItemId: id(dto.offeredItemId),
    offeredItem: dto.offeredItem ? toSwapItem(dto.offeredItem) : null,
  }
}

/** An offer the member made or received (`GET /offers`, `GET /offers/:id` and every offer write). */
export function toOffer(dto: OfferResponseDto): Offer {
  return {
    ...dto,
    listing: toListingSummary(dto.listing),
    offerer: toPublicSeller(dto.offerer),
    owner: toPublicSeller(dto.owner),
    versions: dto.versions.map(toVersion),
    turnUserId: id(dto.turnUserId),
  }
}

/**
 * The body for `POST /me/items`: only the fields the server takes, with photos as `{ id, alt }` (it signs the
 * URLs itself) and blank defect lines dropped.
 */
export function toItemBody(input: OfferItemInput): CreateOfferItemDto {
  const repairs = input.repairs.trim()
  return {
    title: input.title,
    condition: input.condition!,
    defects: input.defects.map((d) => d.trim()).filter(Boolean),
    noDefects: input.noDefects,
    ...(repairs && { repairs }),
    photos: input.photos.map(({ id: photoId, alt }) => ({ id: photoId, alt })),
    ownershipConfirmed: true,
  }
}
