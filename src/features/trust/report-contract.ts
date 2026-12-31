import { isAreaMocked } from '@/lib/features'
import type { ReportResponseDto } from '@/lib/api/generated/types.gen'
import type { NewReport, ReportReceipt, ReportTargetType } from '@/types/api'

/**
 * Report targets the server can't resolve. Posts go as `feed` and comments as their post with `commentId` (`sendAs`);
 * conversations are reported as their offer (Phase 6), so only an old conversation link reaches the mock.
 */
export const MOCK_ONLY_TARGETS: ReportTargetType[] = ['conversation']

/** Whether the mock answers this report: everything while reports are mocked, and always the mock-only targets. */
export const reportGoesToMock = (type: ReportTargetType) => MOCK_ONLY_TARGETS.includes(type) || isAreaMocked('reports')

/**
 * The body for `POST /reports`: only the fields the server takes (it rejects others), with an empty description
 * left out. A comment goes as its post plus `commentId`. Blocking alongside is a separate request.
 */
export function toReportBody(report: NewReport) {
  const description = report.description.trim()
  const commentId = report.sendAs?.commentId
  return {
    targetType: report.sendAs?.targetType ?? report.targetType,
    targetId: report.sendAs?.targetId ?? report.targetId,
    ...(commentId && { commentId }),
    reasonCode: report.reasonCode,
    ...(description && { description }),
  }
}

export function toReceipt(dto: ReportResponseDto): ReportReceipt {
  // Typed as an object by the generator; on the wire it's a string or null
  const caseId: unknown = dto.caseId
  return {
    reportId: dto.reportId,
    caseRef: typeof caseId === 'string' && caseId ? caseId : dto.reportId,
    duplicate: dto.duplicated,
  }
}
