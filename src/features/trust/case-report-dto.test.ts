import { describe, expect, it } from 'vitest'
import { toCaseReports } from '@/features/trust/case-report-dto'
import type { MemberReportResponseDto } from '@/lib/api/generated/types.gen'

const dto = (fields: Partial<Record<keyof MemberReportResponseDto, unknown>> = {}) =>
  ({
    id: 'rep-1',
    caseRef: 'NX-000301',
    targetType: 'listing',
    targetId: 'l3',
    reasonCode: 'SCAM_OR_FRAUD',
    status: 'IN_REVIEW',
    createdAt: '2026-12-30T10:00:00.000Z',
    ...fields,
  }) as MemberReportResponseDto

describe('toCaseReports', () => {
  it('reads a report as a case, status only', () => {
    expect(toCaseReports([dto()])).toEqual([
      {
        id: 'rep-1',
        caseRef: 'NX-000301',
        targetType: 'listing',
        reason: 'SCAM_OR_FRAUD',
        status: 'IN_REVIEW',
        createdAt: '2026-12-30T10:00:00.000Z',
      },
    ])
  })

  it('uses the report ID while no case is open', () => {
    expect(toCaseReports([dto({ caseRef: null })])[0]?.caseRef).toBe('rep-1')
  })

  it('reads the server’s feed target as a post, and drops a target or status it doesn’t know', () => {
    expect(toCaseReports([dto({ targetType: 'feed' })])[0]?.targetType).toBe('post')
    expect(toCaseReports([dto({ targetType: 'transaction' })])[0]?.targetType).toBe('transaction')
    expect(toCaseReports([dto({ targetType: 'meetup' }), dto({ status: 'ARCHIVED' })])).toEqual([])
  })
})
