import { useMutation, useQueryClient } from '@tanstack/react-query'
import { meKey } from '@/features/account/api'
import { useChallengeStore } from '@/features/account/challenge'
import { toMe } from '@/features/account/me-dto'
import { sessionStartResponseSchema } from '@/lib/api/contract-gaps'
import { parseGap, unwrap, unwrapUnknown } from '@/lib/api/envelope'
import {
  authControllerCompletePasswordReset,
  authControllerCreateSession,
  authControllerRequestEmailVerification,
  authControllerRequestPasswordReset,
  authControllerResendEmailVerification,
  authControllerResendPasswordReset,
  authControllerVerifyEmail,
  type CreateMemberSessionResponseDto,
} from '@/lib/api/sdk'
import { applyMe } from '@/stores/session'
import type { Me } from '@/types/api'

/**
 * The sign-in, sign-up, email code and password reset calls (roadmap Phase 1), on the responses the OpenAPI
 * document describes since 2026-12-28. Only the lazily loaded auth pages use this module, so the generated SDK
 * stays off first-load pages.
 */

/** Where `POST /auth/session` left the person: signed in, or waiting for an emailed code. */
export type SessionStart =
  | { kind: 'session'; me: Me; nextStep: CreateMemberSessionResponseDto['next_step'] }
  | { kind: 'verify'; token: string; resendAfterSeconds: number }

/** What a correct code led to: a session (verify), or a finished step the person signs in after (reset). */
export type CodeResult =
  { kind: 'session'; me: Me; nextStep: CreateMemberSessionResponseDto['next_step'] } | { kind: 'done' }

/** A code was emailed. `token` is null after a reset request for an email without an account. */
export type CodeSent = { token: string | null; resendAfterSeconds: number }

/** The reset token is typed as an object by the generator; on the wire it's a string or null. */
const tokenOf = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

/** A code step finished without a session: its token is spent, so forget it. */
function finished(): CodeResult {
  useChallengeStore.getState().clear()
  return { kind: 'done' }
}

/** Signed in: the member goes into the cache and the session store at once, so the next route sees them. */
function useSignedIn() {
  const queryClient = useQueryClient()
  return (session: CreateMemberSessionResponseDto) => {
    const me = toMe(session.user)
    queryClient.setQueryData(meKey, me)
    applyMe(me)
    useChallengeStore.getState().clear()
    return { kind: 'session' as const, me, nextStep: session.next_step }
  }
}

function useStartSession(createAccount: boolean) {
  const signedIn = useSignedIn()
  return useMutation({
    mutationFn: async (body: { email: string; password: string }): Promise<SessionStart> => {
      const res = await authControllerCreateSession({ body: { ...body, ...(createAccount && { createAccount }) } })
      // The document lists only the session reply; the "check your email" reply is still a contract gap
      const outcome = parseGap(sessionStartResponseSchema, unwrapUnknown(res), 'POST /auth/session')
      if ('user' in outcome) return signedIn(outcome as unknown as CreateMemberSessionResponseDto)
      return { kind: 'verify', token: outcome.challengeToken, resendAfterSeconds: outcome.resendAfterSeconds }
    },
  })
}

export const useSignIn = () => useStartSession(false)

/** Creates the account; the server emails a code (or signs in a verified account with the right password). */
export const useSignUp = () => useStartSession(true)

/** A fresh email code when the token is gone (a reload). */
export function useRequestEmailCode() {
  return useMutation({
    mutationFn: async (email: string): Promise<CodeSent> => {
      const res = await authControllerRequestEmailVerification({ body: { email } })
      const sent = unwrap(res)
      return { token: sent.challengeToken, resendAfterSeconds: sent.resendAfterSeconds }
    },
  })
}

/** Another email code under the same token. */
export function useResendEmailCode() {
  return useMutation({
    mutationFn: async (challengeToken: string): Promise<CodeSent> => {
      const res = await authControllerResendEmailVerification({ body: { challengeToken } })
      const sent = unwrap(res)
      return { token: sent.challengeToken, resendAfterSeconds: sent.resendAfterSeconds }
    },
  })
}

export function useVerifyEmail() {
  const signedIn = useSignedIn()
  return useMutation({
    mutationFn: async (body: { challengeToken: string; code: string }): Promise<CodeResult> => {
      // A correct code signs the person in: the session cookies come with this answer (backend question 1)
      const res = await authControllerVerifyEmail({ body })
      return signedIn(unwrap(res))
    },
  })
}

export function useRequestPasswordReset() {
  return useMutation({
    mutationFn: async (email: string): Promise<CodeSent> => {
      const res = await authControllerRequestPasswordReset({ body: { email } })
      const sent = unwrap(res)
      return { token: tokenOf(sent.challengeToken), resendAfterSeconds: sent.resendAfterSeconds }
    },
  })
}

/** Another reset code. The server hands out a new token; the old one stops working. */
export function useResendPasswordReset() {
  return useMutation({
    mutationFn: async (challengeToken: string): Promise<CodeSent> => {
      const res = await authControllerResendPasswordReset({ body: { challengeToken } })
      const sent = unwrap(res)
      return { token: tokenOf(sent.challengeToken) ?? challengeToken, resendAfterSeconds: sent.resendAfterSeconds }
    },
  })
}

export function useCompletePasswordReset() {
  return useMutation({
    mutationFn: async (body: { challengeToken: string; code: string; password: string }): Promise<CodeResult> => {
      // The password changes and every session ends; the person signs in with the new one (`next_step: sign_in`)
      unwrap(await authControllerCompletePasswordReset({ body }))
      return finished()
    },
  })
}
