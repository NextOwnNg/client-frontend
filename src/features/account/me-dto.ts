import type { MeResponseDto } from '@/lib/api/generated/types.gen'
import type { Me } from '@/types/api'

/** The generator types the server's nullable strings as objects; they are strings or null on the wire. */
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** What mock areas add to `/me` while sign-in is mocked. `avatarUrl` is read if the server ever adds it to `/me`. */
type MockExtras = Pick<Me, 'avatarUrl' | 'rating'>

/** The server's member (`GET /me`, `PATCH /me`, a new session) as the app's `Me`. */
export function toMe(dto: MeResponseDto): Me {
  const { avatarUrl, rating } = dto as MeResponseDto & MockExtras
  return {
    id: dto.id,
    email: text(dto.email),
    displayName: text(dto.displayName),
    areaId: text(dto.areaId),
    interests: dto.interests,
    phoneLast4: text(dto.phoneLast4),
    onboarded: dto.onboarded,
    restricted: dto.restricted,
    ...(dto.restriction && { restriction: { reason: dto.restriction.reason } }),
    marketingOptIn: dto.marketingOptIn,
    reviewCount: dto.reviewCount,
    memberSince: dto.memberSince,
    deletionRequestedAt: text(dto.deletionRequestedAt),
    ...(text(dto.termsVersion) && { termsVersion: text(dto.termsVersion)! }),
    ...(avatarUrl && { avatarUrl }),
    ...(rating !== undefined && { rating }),
  }
}
