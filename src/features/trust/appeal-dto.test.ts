import { describe, expect, it } from 'vitest'
import { toAppeal } from '@/features/trust/appeal-dto'
import type { AppealResponseDto } from '@/lib/api/generated/types.gen'

const dto = (status: string): AppealResponseDto => ({
  id: 'ap1',
  caseRef: 'NX-APL-000001',
  status: status as AppealResponseDto['status'],
  statement: 'The listing was flagged by mistake. It is my own phone.',
  createdAt: '2026-12-31T10:00:00.000Z',
  liftedAt: null,
})

describe('toAppeal', () => {
  it('maps the server’s six statuses onto received, in review and decided', () => {
    const status = (s: string) => toAppeal(dto(s))?.status
    expect(status('open')).toBe('RECEIVED')
    expect(status('assigned')).toBe('IN_REVIEW')
    expect(status('awaiting_info')).toBe('IN_REVIEW')
    expect(status('escalated')).toBe('IN_REVIEW')
    expect(status('resolved')).toBe('DECIDED')
    expect(status('closed')).toBe('DECIDED')
    expect(status('reopened')).toBe('RECEIVED')
  })

  it('keeps the case reference and date, and reads no appeal as none', () => {
    expect(toAppeal(dto('open'))).toEqual({
      caseRef: 'NX-APL-000001',
      status: 'RECEIVED',
      createdAt: '2026-12-31T10:00:00.000Z',
    })
    expect(toAppeal(null)).toBeNull()
  })
})
