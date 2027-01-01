import { describe, expect, it } from 'vitest'
import { toChatMessage, toConversation } from '@/features/messages/conversation-dto'
import type { ConversationResponseDto, MessageResponseDto } from '@/lib/api/generated/types.gen'
import type { Offer } from '@/types/api'

const cover = { url: 'https://r2.example/c.webp', alt: 'PS4', width: 2048, height: 1536 }
const person = (id: string, displayName: string) => ({
  id,
  displayName,
  emailConfirmed: true,
  reviewCount: 0,
  areaName: 'Central Aba',
})

/** An offer that went to a counter and was accepted, seen by the person who made it. */
const offer = {
  id: 'of1',
  listing: {
    id: 'l1',
    slug: 'ps4-l1',
    title: 'PS4 · 500GB',
    categoryId: 'consoles',
    condition: 'GOOD',
    acceptedModes: ['CASH'],
    askingKobo: 21_000_000,
    areaName: 'Central Aba',
    status: 'RESERVED',
    publishedAt: '2026-12-20T10:00:00.000Z',
    cover,
    promoted: false,
  },
  offerer: person('u-buyer', 'Ada'),
  owner: person('u-owner', 'Tolu'),
  viewerRole: 'offerer',
  status: 'ACCEPTED',
  versions: [
    {
      id: 'v1',
      number: 1,
      authorId: 'u-buyer',
      mode: 'CASH',
      offeredItemId: null,
      offeredItem: null,
      cashKobo: 17_000_000,
      cashDirection: 'OFFERER_PAYS_OWNER',
      note: '',
      createdAt: '2026-12-25T10:00:00.000Z',
    },
    {
      id: 'v2',
      number: 2,
      authorId: 'u-owner',
      mode: 'CASH',
      offeredItemId: null,
      offeredItem: null,
      cashKobo: 19_500_000,
      cashDirection: 'OFFERER_PAYS_OWNER',
      note: '',
      createdAt: '2026-12-25T12:00:00.000Z',
    },
  ],
  turnUserId: null,
  expiresAt: '2026-12-28T10:00:00.000Z',
  createdAt: '2026-12-25T10:00:00.000Z',
  updatedAt: '2026-12-26T09:00:00.000Z',
  transactionId: 't1',
  transactionStatus: 'AWAITING_HANDOVER',
  unread: false,
} as Offer

const message = (
  id: string,
  senderId: string,
  body: string,
  createdAt: string,
  extra: Partial<Record<string, unknown>> = {},
) => ({ id, senderId, body, createdAt, editedAt: null, deletedAt: null, ...extra }) as MessageResponseDto

/** `GET /conversations/:offerId` as the 2026-12-28 document describes it. */
const dto: ConversationResponseDto = {
  id: 'conv-9',
  offerId: 'of1',
  listingId: 'l1' as never,
  unreadCount: 1,
  messages: [
    message('m1', 'u-buyer', 'Is it still boxed?', '2026-12-25T11:00:00.000Z'),
    message('m2', 'u-owner', 'Yes, with both pads.', '2026-12-26T10:00:00.000Z'),
  ],
  updatedAt: '2026-12-26T10:00:00.000Z',
}

describe('conversations from the server, joined to their offer', () => {
  it('keys the conversation by its offer, and takes the listing, the other person and the offer’s state from it', () => {
    const conv = toConversation(dto, offer)

    expect(conv).toMatchObject({
      id: 'of1',
      offerId: 'of1',
      viewerRole: 'offerer',
      offerStatus: 'ACCEPTED',
      transactionId: 't1',
      transactionStatus: 'AWAITING_HANDOVER',
      blocked: 'none',
      unreadCount: 1,
      updatedAt: '2026-12-26T10:00:00.000Z',
    })
    expect(conv.listing.title).toBe('PS4 · 500GB')
    expect(conv.other).toMatchObject({ id: 'u-owner', displayName: 'Tolu' })
  })

  it('weaves the offer’s versions and the deal’s start into the messages, in time order', () => {
    const conv = toConversation(dto, offer)

    expect(conv.messages.map((m) => [m.kind, m.id])).toEqual([
      ['offer', 'card-v1'],
      ['text', 'm1'],
      ['offer', 'card-v2'],
      ['event', 'event-t1'],
      ['text', 'm2'],
    ])
    expect(conv.messages[2]!.offer).toMatchObject({ versionNumber: 2, current: true, offerStatus: 'ACCEPTED' })
    expect(conv.messages[0]!.offer?.current).toBe(false)
    expect(conv.messages[3]).toMatchObject({ link: '/transactions/t1', body: 'Offer accepted. The deal has started.' })
    expect(conv.lastMessage).toMatchObject({ body: 'Yes, with both pads.', senderId: 'u-owner', kind: 'text' })
  })

  it('shows a deleted message as moderated, with no text', () => {
    expect(
      toChatMessage(
        message('m3', 'u-owner', 'rude words', '2026-12-26T11:00:00.000Z', { deletedAt: '2026-12-26T12:00:00.000Z' }),
      ),
    ).toMatchObject({
      kind: 'text',
      body: '',
      moderated: true,
      clientId: 'm3',
    })
  })

  it('takes a block from the mock when it has one (blocks exist only there)', () => {
    expect(toConversation({ ...dto, blocked: 'by-them' }, offer).blocked).toBe('by-them')
  })
})
