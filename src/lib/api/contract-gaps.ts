import { z } from 'zod'

/**
 * Shapes the live API returns but the OpenAPI document doesn't describe yet. Each one is temporary: delete it
 * once `npm run api:pull` brings a spec that types the response, and use the generated type instead.
 * Since 2026-12-28 only one is left: `POST /auth/session` lists its session reply, but not the "check your
 * email" reply a new or unverified account gets (seen live that day).
 */

// Remove when the OpenAPI document describes this response
/** `POST /auth/session` for a new or unverified account: no session yet, a code was emailed. */
export const verifyEmailChallengeSchema = z.object({
  emailVerificationRequired: z.literal(true),
  challengeToken: z.string().min(1),
  resendAfterSeconds: z.number(),
  next_step: z.literal('verify_email'),
})

/** `POST /auth/session` for a verified account (documented as `CreateMemberSessionResponseDto`). */
export const memberSessionSchema = z.object({
  user: z.looseObject({ id: z.string() }),
  isNew: z.boolean(),
  next_step: z.enum(['complete_profile', 'ready']),
})

// Remove when the OpenAPI document describes this response
/** Either outcome of `POST /auth/session`, told apart by `next_step`. */
export const sessionStartResponseSchema = z.union([verifyEmailChallengeSchema, memberSessionSchema])

export type VerifyEmailChallenge = z.infer<typeof verifyEmailChallengeSchema>
export type MemberSession = z.infer<typeof memberSessionSchema>
export type SessionStartResponse = z.infer<typeof sessionStartResponseSchema>
