import type { OwnPromotion } from '@/types/api'

const DAY = 86_400

const daysLeft = (seconds: number) => {
  const days = Math.ceil(seconds / DAY)
  return `${days} ${days === 1 ? 'day' : 'days'} left`
}

/** The seller's one-line view of their promotion; null when there's nothing to say. */
export function promotionLine(promotion: OwnPromotion | null): { text: string; hint?: string } | null {
  if (!promotion) return null
  if (promotion.status === 'running') {
    return {
      text:
        promotion.remainingSeconds < DAY
          ? 'Promoted · ends today'
          : `Promoted · ${daysLeft(promotion.remainingSeconds)}`,
    }
  }
  if (promotion.status === 'waiting') {
    return {
      text: `Promotion paused · ${daysLeft(promotion.remainingSeconds)}`,
      hint: 'It restarts when the listing is live.',
    }
  }
  return null
}
