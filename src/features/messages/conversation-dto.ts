import { counterpartOf } from '@/features/offers/offer-terms'
import type { ConversationResponseDto, MessageResponseDto } from '@/lib/api/generated/types.gen'
import type { ChatMessage, ConversationBlock, ConversationDetail, Offer } from '@/types/api'

/**
 * Conversations on the live API (OpenAPI document, 2026-12-28): one per offer, keyed by the offer's ID, with text
 * messages only. The listing, the other person and the offer's state come from the offer, whose versions also
 * become the offer cards in the thread (ruling R6-6). Blocks exist only on the mock, which adds `blocked`.
 */
type MockExtras = { blocked?: ConversationBlock }

/** Nullable dates the generator types as objects. */
const isSet = (value: unknown) => typeof value === 'string' && value.length > 0

export function toChatMessage(dto: MessageResponseDto): ChatMessage {
  const moderated = isSet(dto.deletedAt)
  return {
    id: dto.id,
    // The server has no client message ID; the message's own ID stands in, so a sent message is matched once
    clientId: dto.id,
    senderId: dto.senderId,
    kind: 'text',
    body: moderated ? '' : dto.body,
    ...(moderated && { moderated: true }),
    createdAt: dto.createdAt,
  }
}

/** The offer's versions as cards, and the deal's start once it was accepted. */
function offerLines(offer: Offer): ChatMessage[] {
  const latest = offer.versions.at(-1)?.id
  const cards: ChatMessage[] = offer.versions.map(({ id, number, authorId, createdAt, offeredItem, ...terms }) => ({
    id: `card-${id}`,
    clientId: `card-${id}`,
    senderId: authorId,
    kind: 'offer',
    body: '',
    offer: {
      offerId: offer.id,
      versionNumber: number,
      authorId,
      terms: {
        mode: terms.mode,
        offeredItemId: terms.offeredItemId,
        cashKobo: terms.cashKobo,
        cashDirection: terms.cashDirection,
        note: terms.note,
      },
      listingTitle: offer.listing.title,
      itemTitle: offeredItem?.title ?? null,
      offerStatus: offer.status,
      current: id === latest,
    },
    createdAt,
  }))
  if (offer.transactionId) {
    cards.push({
      id: `event-${offer.transactionId}`,
      clientId: `event-${offer.transactionId}`,
      senderId: '',
      kind: 'event',
      body: 'Offer accepted. The deal has started.',
      link: `/transactions/${offer.transactionId}`,
      // The offer last changed when it was accepted
      createdAt: offer.updatedAt,
    })
  }
  return cards
}

const byTime = (a: ChatMessage, b: ChatMessage) => Date.parse(a.createdAt) - Date.parse(b.createdAt)

export function toConversation(dto: ConversationResponseDto & MockExtras, offer: Offer): ConversationDetail {
  const messages = [...offerLines(offer), ...dto.messages.map(toChatMessage)].sort(byTime)
  const last = messages.at(-1)
  return {
    id: dto.offerId,
    listing: offer.listing,
    other: counterpartOf(offer),
    viewerRole: offer.viewerRole,
    offerId: offer.id,
    offerStatus: offer.status,
    ...(offer.transactionId && { transactionId: offer.transactionId }),
    ...(offer.transactionStatus && { transactionStatus: offer.transactionStatus }),
    blocked: dto.blocked ?? 'none',
    ...(last && {
      lastMessage: {
        body: last.kind === 'offer' ? `Offer · version ${last.offer!.versionNumber}` : last.body,
        senderId: last.senderId,
        createdAt: last.createdAt,
        kind: last.kind,
      },
    }),
    unreadCount: dto.unreadCount,
    updatedAt: dto.updatedAt,
    messages,
  }
}
