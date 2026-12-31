import type { MemberReportResponseDto } from '@/lib/api/generated/types.gen'
import type { CaseReport, ReportStatus, ReportTargetType } from '@/types/api'

/** The server's report targets, as the app names them (a post is the server's `feed`). */
const targets: Record<string, ReportTargetType> = {
  feed: 'post',
  user: 'user',
  listing: 'listing',
  offer: 'offer',
  transaction: 'transaction',
}
const STATUSES: readonly ReportStatus[] = ['RECEIVED', 'IN_REVIEW', 'ACTION_TAKEN', 'CLOSED']

/**
 * `GET /reports`: the member's own reports, status only. The server doesn't name what was reported, only its kind;
 * a report with a kind or status the app can't show is left out rather than shown wrongly.
 */
export function toCaseReports(dtos: MemberReportResponseDto[]): CaseReport[] {
  return dtos.flatMap((dto) => {
    const targetType = targets[dto.targetType]
    const status = STATUSES.find((s) => s === dto.status)
    if (!targetType || !status) return []
    // Typed as an object by the generator; on the wire it's a string or null
    const caseRef: unknown = dto.caseRef
    return [
      {
        id: dto.id,
        caseRef: typeof caseRef === 'string' && caseRef ? caseRef : dto.id,
        targetType,
        reason: dto.reasonCode,
        status,
        createdAt: dto.createdAt,
      },
    ]
  })
}
