import { isAvailable } from '@/lib/copy/status'
import type { ListingDetail, Offer, SwapItem } from '@/types/api'

/**
 * The server answers a refused offer write with a generic 409 (or 403), and the document names no codes for
 * why. So the app rereads and explains from what it finds, which also works for the codes the mock sends.
 */

export type DecisionRefusal = 'stale' | 'unavailable' | 'expired' | 'refused'

/** Why an accept, counter, decline or withdraw was refused, from the offer before and as it is now. */
export function decisionRefusal(before: Offer, fresh: Offer, now: number): DecisionRefusal {
  const pending = fresh.status === 'PENDING'
  if (fresh.status === 'EXPIRED' || (pending && Date.parse(fresh.expiresAt) <= now)) return 'expired'
  if (fresh.status === 'CLOSED_UNAVAILABLE') return 'unavailable'
  if (!pending) return 'refused'
  const latest = fresh.versions.at(-1)
  if (latest?.id !== before.versions.at(-1)?.id) return 'stale'
  if (latest?.offeredItem?.available === false || !isAvailable(fresh.listing.status)) return 'unavailable'
  return 'refused'
}

export type SendRefusal =
  | { kind: 'exists'; offerId: string }
  | { kind: 'unavailable' }
  | { kind: 'item-unavailable'; message: string }
  | { kind: 'refused' }

/**
 * Why a new offer was refused. `listing` is null when it's gone and undefined when it couldn't be read; `item`
 * is the member's chosen swap item as it is now.
 */
export function sendRefusal({
  offers,
  listingId,
  listing,
  item,
}: {
  offers: Offer[]
  listingId: string
  listing?: ListingDetail | null
  item?: SwapItem
}): SendRefusal {
  const open = offers.find((o) => o.listing.id === listingId && o.viewerRole === 'offerer' && o.status === 'PENDING')
  if (open) return { kind: 'exists', offerId: open.id }
  if (listing === null || (listing && !isAvailable(listing.status))) return { kind: 'unavailable' }
  if (item && !item.available) {
    const reason = item.unavailableReason?.trim()
    return {
      kind: 'item-unavailable',
      message: reason ? `${item.title} is ${reason.toLowerCase()}.` : `${item.title} isn’t available any more.`,
    }
  }
  return { kind: 'refused' }
}
