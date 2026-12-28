import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { conversationKeys, fetchConversation, postMessage } from '@/features/messages/api'
import { isRefused } from '@/lib/api/error-checks'
import type { ConversationDetail } from '@/types/api'

/** A message on screen before the server has it: "Sending…", or "Not sent" with Retry. */
export type PendingMessage = { clientId: string; body: string; status: 'sending' | 'failed'; createdAt: string }

/** How far apart the clocks may be when matching a resent message to one already stored. */
const SAME_MESSAGE_MS = 60_000

/**
 * Sends a message (FE-MSG-02). The live API takes no client message ID, so a retry first rereads the thread: if a
 * message with the same text from the member arrived since it was first sent, the answer was lost but the message
 * wasn't, and it isn't sent twice. `clientId` only tells pending messages apart on screen.
 */
export function useSendMessage(conversationId: string) {
  const queryClient = useQueryClient()
  const [pending, setPending] = useState<PendingMessage[]>([])

  const mark = (clientId: string, status: PendingMessage['status']) =>
    setPending((list) => list.map((m) => (m.clientId === clientId ? { ...m, status } : m)))

  /** The member's own message with this text, stored since it was first sent, if the server already has it. */
  async function alreadyStored(message: PendingMessage) {
    const thread = await fetchConversation(conversationId).catch(() => undefined)
    if (!thread) return false
    queryClient.setQueryData(conversationKeys.one(conversationId), thread)
    const since = Date.parse(message.createdAt) - SAME_MESSAGE_MS
    return thread.messages.some(
      (m) =>
        m.kind === 'text' &&
        m.body === message.body &&
        m.senderId !== thread.other.id &&
        Date.parse(m.createdAt) >= since,
    )
  }

  async function deliver(clientId: string, body: string) {
    mark(clientId, 'sending')
    try {
      const message = await postMessage(conversationId, body)
      queryClient.setQueryData<ConversationDetail>(conversationKeys.one(conversationId), (thread) =>
        thread && !thread.messages.some((m) => m.id === message.id)
          ? { ...thread, messages: [...thread.messages, message] }
          : thread,
      )
      setPending((list) => list.filter((m) => m.clientId !== clientId))
      void queryClient.invalidateQueries({ queryKey: conversationKeys.list })
    } catch (error) {
      mark(clientId, 'failed')
      // Blocked meanwhile: reload the thread so the composer gives way to the notice
      if (isRefused(error)) {
        void queryClient.invalidateQueries({ queryKey: conversationKeys.one(conversationId) })
      }
    }
  }

  return {
    pending,
    send: (body: string) => {
      const clientId = crypto.randomUUID()
      setPending((list) => [...list, { clientId, body, status: 'sending', createdAt: new Date().toISOString() }])
      void deliver(clientId, body)
    },
    retry: (clientId: string) => {
      const message = pending.find((m) => m.clientId === clientId)
      if (!message) return
      mark(clientId, 'sending')
      void alreadyStored(message).then((stored) => {
        if (stored) setPending((list) => list.filter((m) => m.clientId !== clientId))
        else void deliver(clientId, message.body)
      })
    },
    discard: (clientId: string) => setPending((list) => list.filter((m) => m.clientId !== clientId)),
  }
}
