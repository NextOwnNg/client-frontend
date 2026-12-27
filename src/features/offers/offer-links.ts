import { isAreaMocked, isAreaVisible, type Area } from '@/lib/features'

/**
 * An offer links into messages and the deal page. In `hybrid`, while one side is live and the other still mocked,
 * the mock wouldn't know a live offer (or the reverse), so the link would only lead to "not found".
 */
const sameSide = (area: Area) => isAreaMocked(area) === isAreaMocked('offers')

/** "Message …" from an offer: messages are hidden in production, and must know the offer. */
export const canMessageAboutOffers = () => isAreaVisible('messages') && sameSide('messages')

/** Meeting tools on a deal: a hidden area that exists only on the mock, so it must know the deal. */
export const canArrangeMeetings = () =>
  isAreaVisible('meetings') && isAreaMocked('meetings') === isAreaMocked('transactions')

/** "View the deal" and going on to the deal after accepting. */
export const canOpenDeals = () => isAreaVisible('transactions') && sameSide('transactions')
