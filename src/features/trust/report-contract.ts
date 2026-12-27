import { isAreaMocked } from '@/lib/features'
import type { ReportResponseDto } from '@/lib/api/generated/types.gen'
import type { NewReport, ReportReceipt, ReportTargetType } from '@/types/api'

/** Report targets that exist only in mock areas (the feed and messages): the server can't resolve them. */
export const MOCK_ONLY_TARGETS: ReportTargetType[] = ['post', 'comment', 'conversation']

/** Whether the mock answers this report: everything while reports are mocked, and always the mock-only targets. */
export const reportGoesToMock = (type: ReportTargetType) => MOCK_ONLY_TARGETS.includes(type) || isAreaMocked('reports')

/**
 * The body for `POST /reports`: only the fields the server takes (it rejects others), with an empty description
 * left out. `alsoBlock` goes only to the mock, the one side that can block.
 */
export function toReportBody(report: NewReport, { toMock }: { toMock: boolean }) {
  const description = report.description.trim()
  return {
    targetType: report.targetType,
    targetId: report.targetId,
    reasonCode: report.reasonCode,
    ...(description && { description }),
    ...(toMock && report.alsoBlock && { alsoBlock: true }),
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
