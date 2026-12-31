import type { AppealResponseDto } from '@/lib/api/generated/types.gen'
import type { Appeal } from '@/types/api'

/** The server's six appeal statuses, as the three the app shows (anything new counts as received). */
const statuses: Record<string, Appeal['status']> = {
  open: 'RECEIVED',
  assigned: 'IN_REVIEW',
  awaiting_info: 'IN_REVIEW',
  escalated: 'IN_REVIEW',
  resolved: 'DECIDED',
  closed: 'DECIDED',
}

/** `GET`/`POST /me/appeal` as the app's appeal; `null` when there's none. */
export function toAppeal(dto: AppealResponseDto | null): Appeal | null {
  if (!dto) return null
  return { caseRef: dto.caseRef, status: statuses[dto.status] ?? 'RECEIVED', createdAt: dto.createdAt }
}
