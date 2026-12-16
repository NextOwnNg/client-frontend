import { describe, expect, it } from 'vitest'
import { promotionLine } from '@/features/promotion/promotion-line'
import type { OwnPromotion } from '@/types/api'

const DAY = 86_400
const promotion = (status: OwnPromotion['status'], remainingSeconds: number): OwnPromotion => ({
  id: 'pr1',
  status,
  days: 7,
  priceKobo: 300_000,
  remainingSeconds,
  endsAt: status === 'running' ? '2026-12-23T09:00:00Z' : null,
})

describe('promotionLine', () => {
  it('counts the days left on a running promotion, rounding up', () => {
    expect(promotionLine(promotion('running', 6.2 * DAY))).toEqual({ text: 'Promoted · 7 days left' })
    expect(promotionLine(promotion('running', DAY))).toEqual({ text: 'Promoted · 1 day left' })
  })

  it('says a promotion ends today when less than a day is left', () => {
    expect(promotionLine(promotion('running', 2 * 3600))).toEqual({ text: 'Promoted · ends today' })
  })

  it('explains a paused promotion', () => {
    expect(promotionLine(promotion('waiting', 3 * DAY))).toEqual({
      text: 'Promotion paused · 3 days left',
      hint: 'It restarts when the listing is live.',
    })
  })

  it('says nothing for an unpaid, ended or missing promotion', () => {
    expect(promotionLine(promotion('awaiting_payment', 7 * DAY))).toBeNull()
    expect(promotionLine(promotion('ended', 0))).toBeNull()
    expect(promotionLine(null)).toBeNull()
  })
})
