import { z } from 'zod'
import { parseGap } from '@/lib/api/envelope'

/**
 * Shapes the live API returns but the OpenAPI document doesn't describe yet (checked against staging on
 * 2026-12-24 and 2026-12-25; roadmap facts 4 and 5, Phase 1 plan "Live checks"). Each one is temporary: delete it once `npm run api:pull` brings a
 * spec that types the response, and use the generated type instead.
 */

// Remove when the OpenAPI document describes this response
/** `POST /auth/session` for a new or unverified account: no session yet, a code was emailed. */
export const verifyEmailChallengeSchema = z.object({
  emailVerificationRequired: z.literal(true),
  challengeToken: z.string().min(1),
  resendAfterSeconds: z.number(),
  next_step: z.literal('verify_email'),
})

// Remove when the OpenAPI document describes this response
/** `POST /auth/session` for a verified account: the session cookies are set. `user` is the `GET /me` shape. */
export const memberSessionSchema = z.object({
  user: z.looseObject({ id: z.string() }),
  isNew: z.boolean(),
  next_step: z.enum(['complete_profile', 'ready']),
})

// Remove when the OpenAPI document describes this response
/** Either outcome of `POST /auth/session`, told apart by `next_step`. */
export const sessionStartResponseSchema = z.union([verifyEmailChallengeSchema, memberSessionSchema])

// Remove when the OpenAPI document describes this response
/** `POST /auth/password/reset/request`. The token is null for an unknown email; the screen looks the same. */
export const passwordResetRequestedSchema = z.object({
  emailPasswordResetRequested: z.literal(true),
  challengeToken: z.string().nullable(),
  resendAfterSeconds: z.number(),
  next_step: z.enum(['verify_password_reset', 'check_email']),
})

// Remove when the OpenAPI document describes this response
/** `POST /auth/email-verification/resend`. The challenge token stays the same. */
export const emailCodeResentSchema = z.object({ resendAfterSeconds: z.number() })

// Remove when the OpenAPI document describes this response
/** `POST /auth/password/reset/resend`. A new challenge token replaces the old one. */
export const passwordResetResentSchema = z.object({ challengeToken: z.string().min(1), resendAfterSeconds: z.number() })

/** A correct code either started a session or just finished the step (verify and reset; backend question 1). */
export type CodeOutcome = { kind: 'session'; session: MemberSession } | { kind: 'done' }

// Remove when the OpenAPI document describes the verify and reset-complete responses
/**
 * What a correct code led to. A body with a `user` is a session (checked strictly); any other success body
 * means the step is done and the person signs in themselves.
 */
export function parseCodeOutcome(value: unknown, where: string): CodeOutcome {
  if (typeof value !== 'object' || value === null || !('user' in value)) return { kind: 'done' }
  return { kind: 'session', session: parseGap(memberSessionSchema, value, where) }
}

export type VerifyEmailChallenge = z.infer<typeof verifyEmailChallengeSchema>
export type MemberSession = z.infer<typeof memberSessionSchema>
export type SessionStartResponse = z.infer<typeof sessionStartResponseSchema>
export type PasswordResetRequested = z.infer<typeof passwordResetRequestedSchema>
