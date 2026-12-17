import { formatNaira } from '@/lib/money/money'

/** Paid promotion. It buys visibility only: never promise sales, buyers or a number of views. */
export const promotionCopy = {
  getMoreViews: 'Get more views',
  explainer: 'Promoted listings appear in the Feed, at the top of Explore and on the Promoted page, marked Promoted.',
  noThanks: 'No thanks',
  packageLabel: (days: number, priceKobo: number) => `${days} days · ${formatNaira(priceKobo)}`,
  paymentNote: 'Payment is taken by our payment partner. Promotion doesn’t change your listing’s price or terms.',
  publishAndPay: (priceKobo: number) => `Publish and pay ${formatNaira(priceKobo)}`,
  pay: (priceKobo: number) => `Pay ${formatNaira(priceKobo)}`,
  whyTitle: 'Why am I seeing this?',
  whyBody: 'The seller paid to promote this listing. It hasn’t been checked or endorsed by NextOwn.',
  startFailed: 'We couldn’t start payment. You can promote it from My listings.',
} as const
