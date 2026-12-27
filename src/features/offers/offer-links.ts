import { isAreaMocked, isAreaVisible, type Area } from '@/lib/features'

/**
 * An offer links into messages and the deal page. In `hybrid`, while one side is live and the other still mocked,
 * the mock wouldn't know a live offer (or the reverse), so the link would only lead to "not found".
 */
const sameSide = (area: Area) => isAreaMocked(area) === isAreaMocked('offers')

/** "Message …" from an offer: messages are hidden in production, and must know the offer. */
export const canMessageAboutOffers = () => isAreaVisible('messages') && sameSide('messages')

/** "View the deal" and going on to the deal after accepting. */
export const canOpenDeals = () => isAreaVisible('transactions') && sameSide('transactions')
