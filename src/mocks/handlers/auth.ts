import { http, HttpResponse, type RequestHandler } from 'msw'
import { apiBaseUrl } from '@/lib/env'
import { authDb, authLimits } from '@/mocks/db/auth'
import { mediaDb } from '@/mocks/db/media'
import { trustDb } from '@/mocks/db/trust'
import { mockCatalog } from '@/mocks/catalog'
import { network } from '@/mocks/handlers/network'
import type { Me, MeUpdate } from '@/types/api'

const API = apiBaseUrl

const error = (
  status: number,
  code: string,
  message: string,
  extra: { fieldErrors?: object; retryAfter?: number } = {},
) =>
  HttpResponse.json(
    { code, message, ...(extra.fieldErrors && { field_errors: extra.fieldErrors }) },
    { status, headers: extra.retryAfter ? { 'Retry-After': String(extra.retryAfter) } : undefined },
  )

const authRequired = () => error(401, 'AUTH_REQUIRED', 'Sign in to continue.')
const invalid = (fieldErrors: Record<string, string>) =>
  error(422, 'VALIDATION_ERROR', 'Check the submitted fields.', { fieldErrors })

/** A success, wrapped as the server wraps it (roadmap fact 2). */
const ok = (data: unknown, status = 200, headers?: Record<string, string>) =>
  HttpResponse.json({ success: true, data, request_id: crypto.randomUUID() }, { status, headers })

/** The CSRF tokens a new session hands out in response headers (roadmap fact 3). */
const sessionHeaders = () => ({
  'X-CSRF-Token': `mock-csrf-${crypto.randomUUID()}`,
  'X-Refresh-CSRF-Token': `mock-refresh-${crypto.randomUUID()}`,
})

/**
 * `/me` as the client sees it: with any appeal the member has made (ruling R7-5), and, like the server, without
 * a photo address (only public people carry `avatarUrl`).
 */
const withAppeal = ({ avatarUrl: _photo, ...me }: Me): Me => {
  const appeal = trustDb.appealOf(me.id)
  return appeal ? { ...me, appeal } : me
}

const normaliseEmail = (email: unknown) => (typeof email === 'string' ? email.trim().toLowerCase() : '')
const isEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
const isNewPassword = (password: unknown): password is string =>
  typeof password === 'string' && password.length >= 8 && password.length <= 128
const text = (value: unknown) => (typeof value === 'string' ? value : '')

// The live server's wording (checked 2026-12-25)
const emailRule = 'email must be an email'
const passwordRule = 'password must be longer than or equal to 8 characters'

const resendWait = authLimits.resendAfterSeconds

const emailChallenge = (token: string, status = 200) =>
  ok(
    {
      emailVerificationRequired: true,
      challengeToken: token,
      resendAfterSeconds: resendWait,
      next_step: 'verify_email',
    },
    status,
  )
const emailCooldown = () => error(429, 'EMAIL_VERIFICATION_RESEND_LIMIT', 'A verification code was recently sent.')
const resetCooldown = () => error(429, 'PASSWORD_RESET_RESEND_LIMIT', 'The password reset code cannot be resent yet.')
const tooManyTries = (retryAfter: number) => error(429, 'RATE_LIMITED', 'Too many attempts', { retryAfter })

/** A new session: the member, whether they still need onboarding, and the CSRF headers. */
const sessionStarted = (user: Me, isNew: boolean) =>
  ok({ user: withAppeal(user), isNew, next_step: user.onboarded ? 'ready' : 'complete_profile' }, 200, sessionHeaders())

/** A failed code check: 401 `OTP_INVALID` (documented 2026-12-28), or too many tries. */
const codeProblem = (result: { reason: string; retryAfterSeconds?: number }) => {
  if (result.reason === 'locked') return tooManyTries(result.retryAfterSeconds ?? 600)
  if (result.reason === 'expired') return error(401, 'OTP_EXPIRED', 'That code has expired. Send a new one.')
  return error(401, 'OTP_INVALID', 'That code is wrong. Check the latest email.')
}

/** Server-side checks for `PATCH /me`; the client validates too, but this is the authority (PRD §5). */
function validateUpdate(body: MeUpdate): Record<string, string> {
  const errors: Record<string, string> = {}
  if (body.displayName !== undefined) {
    const name = body.displayName?.trim() ?? ''
    if (name.length < 2 || name.length > 40) errors.displayName = 'Use 2 to 40 characters.'
  }
  if (body.areaId != null && !mockCatalog().areas.some((a) => a.id === body.areaId)) {
    errors.areaId = 'Choose an area from the list.'
  }
  if (body.acceptTerms) {
    if (!body.acceptTerms.version) errors.terms = 'Agree to the terms to continue.'
    if (body.acceptTerms.adult !== true) errors.adult = 'Confirm that you are 18 or older.'
  }
  return errors
}

export const authHandlers: RequestHandler[] = [
  // Sign-in, and sign-up with `createAccount` (roadmap fact 4)
  http.post(`${API}/auth/session`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const body = (await request.json()) as { email?: unknown; password?: unknown; createAccount?: unknown }
    const email = normaliseEmail(body.email)
    const createAccount = body.createAccount === true
    const errors: Record<string, string> = {}
    if (!isEmail(email)) errors.email = emailRule
    if (createAccount ? !isNewPassword(body.password) : !text(body.password)) errors.password = passwordRule
    if (Object.keys(errors).length) return invalid(errors)

    const result = authDb.startSession(email, text(body.password), createAccount)
    if (result.ok) return result.kind === 'session' ? sessionStarted(result.user, false) : emailChallenge(result.token)
    if (result.reason === 'cooldown') return emailCooldown()
    if (result.reason === 'locked') return tooManyTries(result.retryAfterSeconds)
    if (result.reason === 'not-found') {
      return error(401, 'ACCOUNT_NOT_FOUND', 'No account exists for this email. Create an account to continue.')
    }
    // A wrong password, also for sign-up with an email that already has a verified account (seen live 2026-12-28)
    return error(401, 'INVALID_CREDENTIALS', 'The email or password is incorrect.')
  }),

  http.post(`${API}/auth/email-verification/request`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const email = normaliseEmail(((await request.json()) as { email?: unknown }).email)
    if (!isEmail(email)) return invalid({ email: emailRule })
    const result = authDb.requestEmailCode(email)
    if (!result) return error(404, 'ACCOUNT_NOT_FOUND', 'Create the account first, then request email verification.')
    return result.ok ? emailChallenge(result.token, 202) : emailCooldown()
  }),

  http.post(`${API}/auth/email-verification/resend`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const token = text(((await request.json()) as { challengeToken?: unknown }).challengeToken)
    const result = authDb.resendEmailCode(token)
    if (!result) return authRequired()
    return result.ok
      ? ok({ challengeToken: token, resendAfterSeconds: resendWait, next_step: 'verify_email' })
      : emailCooldown()
  }),

  // A correct code starts a session (documented 2026-12-28)
  http.post(`${API}/auth/email-verification/verify`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const body = (await request.json()) as { challengeToken?: unknown; code?: unknown }
    const result = authDb.verifyEmail(text(body.challengeToken), text(body.code))
    return result.ok ? sessionStarted(result.user, true) : codeProblem(result)
  }),

  http.post(`${API}/auth/password/reset/request`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const email = normaliseEmail(((await request.json()) as { email?: unknown }).email)
    if (!isEmail(email)) return invalid({ email: emailRule })
    const result = authDb.requestReset(email)
    if (!result.ok) return resetCooldown()
    return ok(
      result.token
        ? {
            emailPasswordResetRequested: true,
            challengeToken: result.token,
            resendAfterSeconds: resendWait,
            next_step: 'verify_password_reset',
          }
        : { emailPasswordResetRequested: true, challengeToken: null, resendAfterSeconds: 0, next_step: 'check_email' },
      202,
    )
  }),

  http.post(`${API}/auth/password/reset/resend`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const result = authDb.resendReset(text(((await request.json()) as { challengeToken?: unknown }).challengeToken))
    if (!result) return authRequired()
    return result.ok
      ? ok({ challengeToken: result.token, resendAfterSeconds: resendWait, next_step: 'verify_password_reset' })
      : resetCooldown()
  }),

  // The password changes and existing sessions end; the person signs in again (documented 2026-12-28)
  http.post(`${API}/auth/password/reset/complete`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure

    const body = (await request.json()) as { challengeToken?: unknown; code?: unknown; password?: unknown }
    if (!isNewPassword(body.password)) return invalid({ password: passwordRule })
    const result = authDb.completeReset(text(body.challengeToken), text(body.code), body.password)
    return result.ok ? ok({ passwordResetComplete: true, next_step: 'sign_in' }) : codeProblem(result)
  }),

  http.post(`${API}/auth/logout`, async () => {
    const failure = await network()
    if (failure) return failure
    authDb.signOut()
    return new HttpResponse(null, { status: 204 })
  }),

  http.get(`${API}/me`, async () => {
    const failure = await network()
    if (failure) return failure
    const me = authDb.current()
    // The server re-issues the session's CSRF token here, which is how a reload gets it back (roadmap fact 3)
    return me ? ok(withAppeal(me), 200, { 'X-CSRF-Token': `mock-csrf-${crypto.randomUUID()}` }) : authRequired()
  }),

  http.patch(`${API}/me`, async ({ request }) => {
    const failure = await network()
    if (failure) return failure
    if (!authDb.current()) return authRequired()

    const body = (await request.json()) as MeUpdate
    const errors = validateUpdate(body)
    if (Object.keys(errors).length) return invalid(errors)

    const { acceptTerms, avatarId, ...changes } = body
    // A profile photo must be one the member uploaded (FE-SET-01); null removes it
    if (avatarId && !(await mediaDb.get(avatarId))) return invalid({ avatarId: 'Upload the photo again.' })
    const me = authDb.update({
      ...changes,
      ...(avatarId !== undefined && { avatarUrl: avatarId ? `${API}/media/${avatarId}` : undefined }),
      ...(changes.displayName && { displayName: changes.displayName.trim() }),
      ...(acceptTerms && { onboarded: true }),
    })
    return ok(withAppeal(me!))
  }),

  http.post(`${API}/me/delete-request`, async () => {
    const failure = await network()
    if (failure) return failure
    const me = authDb.current()
    if (!me) return authRequired()

    const requestedAt = me.deletionRequestedAt ?? new Date().toISOString()
    if (!me.deletionRequestedAt) authDb.update({ deletionRequestedAt: requestedAt })
    const reference = `NX-DEL-${me.id.slice(-4).toUpperCase()}${new Date(requestedAt).getUTCDate()}`
    return ok({ reference, requestedAt }, 202)
  }),
]
