import { z } from 'zod'

/**
 * Shapes the live API returns but the OpenAPI document doesn't describe yet (checked against staging on
 * 2026-12-24; roadmap facts 4 and 5). Each one is temporary: delete it once `npm run api:pull` brings a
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
  next_step: z.literal('check_email'),
})

export type VerifyEmailChallenge = z.infer<typeof verifyEmailChallengeSchema>
export type MemberSession = z.infer<typeof memberSessionSchema>
export type SessionStartResponse = z.infer<typeof sessionStartResponseSchema>
export type PasswordResetRequested = z.infer<typeof passwordResetRequestedSchema>
