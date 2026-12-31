import { describe, expect, it } from 'vitest'
import { reasonLabel, reasonOptions } from '@/features/trust/copy'
import { toReceipt, toReportBody } from '@/features/trust/report-contract'

/** `GET /reports/reason-codes` on staging, 2026-12-27. */
const live = [
  { code: 'SCAM_OR_FRAUD', label: 'Scam or fraud' },
  { code: 'PROHIBITED_ITEM', label: 'prohibited item' },
  { code: 'MISLEADING_LISTING', label: 'misleading listing' },
  { code: 'FAKE_PROFILE', label: 'fake profile' },
  { code: 'HARASSMENT', label: 'harassment' },
  { code: 'UNSAFE_BEHAVIOR', label: 'unsafe behavior' },
  { code: 'NO_SHOW', label: 'no show' },
  { code: 'PAYMENT_ISSUE', label: 'payment issue' },
  { code: 'SPAM', label: 'spam' },
  { code: 'OTHER', label: 'other' },
]

describe('report reasons from the server', () => {
  it('offers the reasons that fit the target, in the app’s own words, with “Something else” last', () => {
    const listing = reasonOptions(live, 'listing')

    expect(listing.map((o) => o.value)).toEqual([
      'SCAM_OR_FRAUD',
      'MISLEADING_LISTING',
      'PROHIBITED_ITEM',
      'HARASSMENT',
      'UNSAFE_BEHAVIOR',
      'SPAM',
      'OTHER',
    ])
    expect(listing[0]).toMatchObject({ title: 'Scam or fraud' })
    expect(listing.at(-1)).toMatchObject({ title: 'Something else' })
    expect(reasonOptions(live, 'user').map((o) => o.value)).toEqual(
      expect.arrayContaining(['FAKE_PROFILE', 'NO_SHOW', 'PAYMENT_ISSUE']),
    )
  })

  it('shows a reason the app doesn’t know yet with the server’s label, capitalised', () => {
    const options = reasonOptions([...live, { code: 'COUNTERFEIT', label: 'counterfeit goods' }], 'listing')

    expect(options.find((o) => o.value === 'COUNTERFEIT')).toMatchObject({ title: 'Counterfeit goods' })
    expect(options.at(-1)!.value).toBe('OTHER')
  })

  it('names a case’s reason for My reports, deal problems included', () => {
    expect(reasonLabel('SCAM_OR_FRAUD')).toBe('Scam or fraud')
    expect(reasonLabel('NO_SHOW')).toBe('They didn’t show up')
    expect(reasonLabel('CONDITION')).toBe('Item not as described')
    expect(reasonLabel('SOMETHING_NEW')).toBe('Something new')
  })
})

describe('the report request and receipt', () => {
  const report = {
    targetType: 'listing' as const,
    targetId: 'l3',
    reasonCode: 'SPAM',
    description: '  ',
    blockUserId: 'u-amaka',
  }

  it('sends only the fields the server takes', () => {
    expect(toReportBody(report)).toEqual({
      targetType: 'listing',
      targetId: 'l3',
      reasonCode: 'SPAM',
    })
    expect(toReportBody({ ...report, description: ' Repeated ads ' })).toEqual({
      targetType: 'listing',
      targetId: 'l3',
      reasonCode: 'SPAM',
      description: 'Repeated ads',
    })
  })

  it('sends a post as the server’s feed target, and a comment as its post with the comment’s ID', () => {
    const post = {
      ...report,
      targetType: 'post' as const,
      targetId: 'p-1',
      sendAs: { targetType: 'feed' as const, targetId: 'p-1' },
    }
    expect(toReportBody(post)).toEqual({ targetType: 'feed', targetId: 'p-1', reasonCode: 'SPAM' })

    const comment = {
      ...report,
      targetType: 'comment' as const,
      targetId: 'c-1',
      description: 'Rude to everyone',
      sendAs: { targetType: 'feed' as const, targetId: 'p-1', commentId: 'c-1' },
    }
    expect(toReportBody(comment)).toEqual({
      targetType: 'feed',
      targetId: 'p-1',
      commentId: 'c-1',
      reasonCode: 'SPAM',
      description: 'Rude to everyone',
    })
    // Nothing written: no description at all
    expect(toReportBody({ ...comment, description: '  ' })).toEqual({
      targetType: 'feed',
      targetId: 'p-1',
      commentId: 'c-1',
      reasonCode: 'SPAM',
    })
  })

  it('never asks the report to block: blocking is its own request', () => {
    expect(toReportBody(report)).not.toHaveProperty('alsoBlock')
    expect(toReportBody(report)).not.toHaveProperty('blockUserId')
  })

  it('reads the receipt, using the report ID when there’s no case yet', () => {
    expect(toReceipt({ reportId: 'rep_1', caseId: 'NX-000123' as never, duplicated: false })).toEqual({
      reportId: 'rep_1',
      caseRef: 'NX-000123',
      duplicate: false,
    })
    expect(toReceipt({ reportId: 'rep_2', caseId: null, duplicated: true })).toEqual({
      reportId: 'rep_2',
      caseRef: 'rep_2',
      duplicate: true,
    })
  })
})
