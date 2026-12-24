import { useMutation, useQueryClient } from '@tanstack/react-query'
import { meKey } from '@/features/account/api'
import { useChallengeStore } from '@/features/account/challenge'
import { toMe } from '@/features/account/me-dto'
import {
  emailCodeResentSchema,
  parseCodeOutcome,
  passwordResetRequestedSchema,
  passwordResetResentSchema,
  sessionStartResponseSchema,
  verifyEmailChallengeSchema,
  type MemberSession,
} from '@/lib/api/contract-gaps'
import { parseGap, unwrapUnknown } from '@/lib/api/envelope'
import {
  authControllerCompletePasswordReset,
  authControllerCreateSession,
  authControllerRequestEmailVerification,
  authControllerRequestPasswordReset,
  authControllerResendEmailVerification,
  authControllerResendPasswordReset,
  authControllerVerifyEmail,
  type MeResponseDto,
} from '@/lib/api/sdk'
import { applyMe } from '@/stores/session'
import type { Me } from '@/types/api'

/**
 * The sign-in, sign-up, email code and password reset calls (roadmap Phase 1). Only the lazily loaded auth
 * pages use this module, so the generated SDK stays off first-load pages.
 */

/** Where `POST /auth/session` left the person: signed in, or waiting for an emailed code. */
export type SessionStart =
  | { kind: 'session'; me: Me; nextStep: MemberSession['next_step'] }
  | { kind: 'verify'; token: string; resendAfterSeconds: number }

/** What a correct code led to: a session, or a finished step the person signs in after. */
export type CodeResult = { kind: 'session'; me: Me; nextStep: MemberSession['next_step'] } | { kind: 'done' }

/** A code was emailed. `token` is null after a reset request for an email without an account. */
export type CodeSent = { token: string | null; resendAfterSeconds: number }

/** A code step finished without a session: its token is spent, so forget it. */
function finished(): CodeResult {
  useChallengeStore.getState().clear()
  return { kind: 'done' }
}

/** Signed in: the member goes into the cache and the session store at once, so the next route sees them. */
function useSignedIn() {
  const queryClient = useQueryClient()
  return (session: MemberSession) => {
    const me = toMe(session.user as unknown as MeResponseDto)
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
      const outcome = parseGap(sessionStartResponseSchema, unwrapUnknown(res), 'POST /auth/session')
      if ('user' in outcome) return signedIn(outcome)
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
      const sent = parseGap(verifyEmailChallengeSchema, unwrapUnknown(res), 'POST /auth/email-verification/request')
      return { token: sent.challengeToken, resendAfterSeconds: sent.resendAfterSeconds }
    },
  })
}

/** Another email code under the same token. */
export function useResendEmailCode() {
  return useMutation({
    mutationFn: async (challengeToken: string): Promise<CodeSent> => {
      const res = await authControllerResendEmailVerification({ body: { challengeToken } })
      const sent = parseGap(emailCodeResentSchema, unwrapUnknown(res), 'POST /auth/email-verification/resend')
      return { token: challengeToken, resendAfterSeconds: sent.resendAfterSeconds }
    },
  })
}

export function useVerifyEmail() {
  const signedIn = useSignedIn()
  return useMutation({
    mutationFn: async (body: { challengeToken: string; code: string }): Promise<CodeResult> => {
      const res = await authControllerVerifyEmail({ body })
      const outcome = parseCodeOutcome(unwrapUnknown(res), 'POST /auth/email-verification/verify')
      return outcome.kind === 'session' ? signedIn(outcome.session) : finished()
    },
  })
}

export function useRequestPasswordReset() {
  return useMutation({
    mutationFn: async (email: string): Promise<CodeSent> => {
      const res = await authControllerRequestPasswordReset({ body: { email } })
      const sent = parseGap(passwordResetRequestedSchema, unwrapUnknown(res), 'POST /auth/password/reset/request')
      return { token: sent.challengeToken, resendAfterSeconds: sent.resendAfterSeconds }
    },
  })
}

/** Another reset code. The server hands out a new token; the old one stops working. */
export function useResendPasswordReset() {
  return useMutation({
    mutationFn: async (challengeToken: string): Promise<CodeSent> => {
      const res = await authControllerResendPasswordReset({ body: { challengeToken } })
      const sent = parseGap(passwordResetResentSchema, unwrapUnknown(res), 'POST /auth/password/reset/resend')
      return { token: sent.challengeToken, resendAfterSeconds: sent.resendAfterSeconds }
    },
  })
}

export function useCompletePasswordReset() {
  const signedIn = useSignedIn()
  return useMutation({
    mutationFn: async (body: { challengeToken: string; code: string; password: string }): Promise<CodeResult> => {
      const res = await authControllerCompletePasswordReset({ body })
      const outcome = parseCodeOutcome(unwrapUnknown(res), 'POST /auth/password/reset/complete')
      return outcome.kind === 'session' ? signedIn(outcome.session) : finished()
    },
  })
}
