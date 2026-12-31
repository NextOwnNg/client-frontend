import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toChatMessage, toConversation } from '@/features/messages/conversation-dto'
import { fetchOffer, fetchOffers } from '@/features/offers/api'
import { apiClient } from '@/lib/api/client'
import { unwrap } from '@/lib/api/envelope'
import type {
  MessagingControllerGetConversationResponse,
  MessagingControllerListConversationsResponse,
  MessagingControllerSendMessageResponse,
} from '@/lib/api/generated/types.gen'
import type { ChatMessage, Conversation, ConversationDetail } from '@/types/api'

/** Member data: signing out removes these with everything else that isn't public. */
export const conversationKeys = {
  all: ['conversations'] as const,
  list: ['conversations', 'list'] as const,
  /** Conversations are keyed by their offer's ID, on the server and here. */
  one: (offerId: string) => ['conversations', 'one', offerId] as const,
}

/** FE-MSG-05: the inbox every 30 s and an open thread every 5 s; both pause while the tab is hidden. */
export const INBOX_POLL_MS = 30_000
export const THREAD_POLL_MS = 5_000

const path = (offerId: string) => `/conversations/${encodeURIComponent(offerId)}`

/** Every conversation, each joined to its offer (one the member can no longer see is left out). */
export async function fetchConversations(signal?: AbortSignal): Promise<Conversation[]> {
  const [list, offers] = await Promise.all([
    apiClient.get<MessagingControllerListConversationsResponse>('/conversations', { signal }).then(unwrap),
    fetchOffers(signal),
  ])
  return list
    .flatMap((dto) => {
      const offer = offers.find((o) => o.id === dto.offerId)
      if (!offer) return []
      const { messages: _messages, ...summary } = toConversation(dto, offer)
      return [summary]
    })
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

export function useConversations() {
  return useQuery({
    queryKey: conversationKeys.list,
    queryFn: ({ signal }) => fetchConversations(signal),
    refetchInterval: INBOX_POLL_MS,
  })
}

/** The conversation about one offer, with the offer's versions woven in. */
export async function fetchConversation(offerId: string, signal?: AbortSignal): Promise<ConversationDetail> {
  const [dto, offer] = await Promise.all([
    apiClient.get<MessagingControllerGetConversationResponse>(path(offerId), { signal }).then(unwrap),
    fetchOffer(offerId, signal),
  ])
  return toConversation(dto, offer)
}

export function useConversation(offerId: string) {
  return useQuery({
    queryKey: conversationKeys.one(offerId),
    queryFn: ({ signal }) => fetchConversation(offerId, signal),
    refetchInterval: THREAD_POLL_MS,
    refetchOnWindowFocus: 'always',
    // A failed poll keeps the thread on screen and shows "Reconnecting…" (ruling R6-7)
    retry: false,
  })
}

export function useMarkConversationRead(offerId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => apiClient.post(`${path(offerId)}/read`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: conversationKeys.list })
      void queryClient.invalidateQueries({ queryKey: ['notifications', 'counts'] })
    },
  })
}

/** `POST /conversations/:offerId/messages { body }`: the server takes the text only. */
export const postMessage = (offerId: string, body: string): Promise<ChatMessage> =>
  apiClient
    .post<MessagingControllerSendMessageResponse>(`${path(offerId)}/messages`, { body })
    .then((r) => toChatMessage(unwrap(r)))
