import { isAreaMocked } from '@/lib/features'
import type {
  PublicListingDetailDto,
  PublicListingPageResponseDto,
  PublicListingSuggestionDto,
  PublicListingSummaryDto,
  PublicSellerResponseDto,
  PublicUserProfileResponseDto,
} from '@/lib/api/generated/types.gen'
import type {
  ListingDetail,
  ListingSuggestion,
  ListingSummary,
  Paginated,
  PublicProfile,
  PublicSeller,
} from '@/types/api'

/**
 * What mock areas add to public listings and people; the server sends none of it. A promotion, a profile
 * photo or a block only exist on the mock (hidden areas), and `sample` marks fictional mock data.
 */
type ListingExtras = { sample?: boolean; promoted?: boolean }
type PersonExtras = { avatarUrl?: string; rating?: number }

/** Rating totals are hidden on the real API (roadmap Phase 2); the mock's ratings show while they're mocked. */
function person<T extends PublicSellerResponseDto | PublicUserProfileResponseDto>(dto: T & PersonExtras) {
  const { rating, avatarUrl, ...rest } = dto
  return {
    ...rest,
    ...(avatarUrl && { avatarUrl }),
    ...(rating !== undefined && isAreaMocked('ratings') && { rating }),
  }
}

/** A public listing card. Not promoted unless the mock's promotion area says so. */
export function toListingSummary(dto: PublicListingSummaryDto & ListingExtras): ListingSummary {
  const { sample, promoted, ...rest } = dto
  return { ...rest, ...(sample && { sample }), promoted: promoted ?? false }
}

/** The public listing page. `viewer` (did I block this seller) only comes from the mock's blocks area. */
export function toListingDetail(
  dto: PublicListingDetailDto & ListingExtras & { viewer?: ListingDetail['viewer'] },
): ListingDetail {
  const { seller, viewer, ...rest } = dto
  return {
    ...toListingSummary(rest),
    images: rest.images,
    description: rest.description,
    defects: rest.defects,
    categoryFields: rest.categoryFields,
    ...(rest.repairs && { repairs: rest.repairs }),
    ...(rest.accessories && { accessories: rest.accessories }),
    ...(rest.desiredSwap && { desiredSwap: rest.desiredSwap }),
    seller: person(seller),
    ...(viewer && { viewer }),
  }
}

export function toListingPage(dto: PublicListingPageResponseDto): Paginated<ListingSummary> {
  return { items: dto.items.map(toListingSummary), nextCursor: dto.nextCursor, total: dto.total }
}

/** A person on a listing or an offer. */
export function toPublicSeller(dto: PublicSellerResponseDto & PersonExtras): PublicSeller {
  return person(dto)
}

export function toPublicProfile(dto: PublicUserProfileResponseDto & PersonExtras): PublicProfile {
  return person(dto)
}

/** A search suggestion; a category suggestion without a category id can't be used, so it's dropped. */
export function toSuggestion(dto: PublicListingSuggestionDto): ListingSuggestion | null {
  if (dto.kind === 'query') return { kind: 'query', label: dto.label }
  return dto.categoryId ? { kind: 'category', label: dto.label, categoryId: dto.categoryId } : null
}
