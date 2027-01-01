import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isApiError } from '@/lib/api/api-error'
import { apiClient } from '@/lib/api/client'
import { mockAuth, SAMPLE_CODE, SAMPLE_MEMBER_EMAIL, SAMPLE_PASSWORD } from '@/mocks/db/auth'
import type { ListingSummary, Me, Paginated, PublicProfile } from '@/types/api'
import { publicGet } from '@/test/public-api'

const NEW_EMAIL = 'ada@example.com'
const PASSWORD = 'correct horse'

const fail = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('Expected the request to fail')
    },
    (e: unknown) => {
      if (!isApiError(e)) throw e
      return e
    },
  )

type Envelope<T> = { success: true; data: T; request_id: string }
type Challenge = {
  emailVerificationRequired: true
  challengeToken: string
  resendAfterSeconds: number
  next_step: 'verify_email'
}
type Session = { user: Me; isNew: boolean; next_step: 'complete_profile' | 'ready' }
type ResetRequested = { challengeToken: string | null; resendAfterSeconds: number; next_step: string }

const session = (body: Record<string, unknown>) => apiClient.post<Envelope<Challenge | Session>>('/auth/session', body)
const signUp = async (email: string, password = PASSWORD) =>
  (await session({ email, password, createAccount: true })).data.data as Challenge
const signIn = async (email: string, password: string) => (await session({ email, password })).data.data
const verify = (challengeToken: string, code: string) =>
  apiClient.post<Envelope<Session>>('/auth/email-verification/verify', { challengeToken, code })
const resetRequest = async (email: string) =>
  (await apiClient.post<Envelope<ResetRequested>>('/auth/password/reset/request', { email })).data.data
const me = async () => (await apiClient.get<Envelope<Me>>('/me')).data.data

/** Moves the mock's clock past the 60-second resend wait. */
function afterCooldown() {
  vi.setSystemTime(Date.now() + 61_000)
}

async function signInNew() {
  const { challengeToken } = await signUp(NEW_EMAIL)
  return (await verify(challengeToken, SAMPLE_CODE)).data.data
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

describe('mock auth API (live contract)', () => {
  it('answers a new account with an email challenge and a 60 second wait, wrapped like the server', async () => {
    const res = await session({ email: NEW_EMAIL, password: PASSWORD, createAccount: true })

    expect(res.data).toMatchObject({ success: true, request_id: expect.any(String) as string })
    expect(res.data.data).toEqual({
      emailVerificationRequired: true,
      challengeToken: expect.any(String) as string,
      resendAfterSeconds: 60,
      next_step: 'verify_email',
    })
  })

  it('rejects a malformed email and a short password', async () => {
    const error = await fail(session({ email: 'not-an-email', password: 'short', createAccount: true }))

    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fieldErrors?.email).toBeTruthy()
    expect(error.fieldErrors?.password).toBeTruthy()
  })

  it('refuses another code within the wait, then sends one with the same token', async () => {
    const { challengeToken } = await signUp(NEW_EMAIL)
    const early = await fail(apiClient.post('/auth/email-verification/resend', { challengeToken }))
    expect(early.status).toBe(429)
    expect(early.code).toBe('EMAIL_VERIFICATION_RESEND_LIMIT')

    afterCooldown()
    const { data } = await apiClient.post<Envelope<{ resendAfterSeconds: number }>>('/auth/email-verification/resend', {
      challengeToken,
    })
    expect(data.data).toEqual({ challengeToken, resendAfterSeconds: 60, next_step: 'verify_email' })
    expect((await verify(challengeToken, SAMPLE_CODE)).status).toBe(200)
  })

  it('answers a wrong code and an unknown token with 401 OTP_INVALID, and locks after five wrong tries', async () => {
    const { challengeToken } = await signUp(NEW_EMAIL)
    const wrong = await fail(verify(challengeToken, '000000'))
    expect(wrong).toMatchObject({ status: 401, code: 'OTP_INVALID' })
    expect((await fail(verify('no-such-token', SAMPLE_CODE))).code).toBe('OTP_INVALID')

    for (let i = 0; i < 3; i++) await fail(verify(challengeToken, '000000'))
    const locked = await fail(verify(challengeToken, '000000'))
    expect(locked.status).toBe(429)
    expect((await fail(verify(challengeToken, SAMPLE_CODE))).status).toBe(429)
  })

  it('refuses an expired code with OTP_EXPIRED', async () => {
    const { challengeToken } = await signUp(NEW_EMAIL)
    mockAuth.expireCodes()

    expect((await fail(verify(challengeToken, SAMPLE_CODE))).code).toBe('OTP_EXPIRED')
  })

  it('confirms a new email as a signed-in account that still needs onboarding, with CSRF headers', async () => {
    const { challengeToken } = await signUp(NEW_EMAIL)
    const res = await verify(challengeToken, SAMPLE_CODE)

    expect(res.data.data).toMatchObject({ isNew: true, next_step: 'complete_profile', user: { email: NEW_EMAIL } })
    expect(res.headers['x-csrf-token']).toBeTruthy()
    expect((await me()).id).toBe(res.data.data.user.id)
  })

  it('signs the sample member in, ready to go', async () => {
    const res = await session({ email: SAMPLE_MEMBER_EMAIL, password: SAMPLE_PASSWORD })
    const data = res.data.data as Session

    expect(data).toMatchObject({ isNew: false, next_step: 'ready', user: { displayName: 'Tolu A.' } })
    expect(res.headers['x-csrf-token']).toBeTruthy()
    expect(res.headers['x-refresh-csrf-token']).toBeTruthy()
    expect(JSON.stringify(data)).not.toContain(SAMPLE_PASSWORD)
  })

  it('answers a wrong password with INVALID_CREDENTIALS and an unknown email with ACCOUNT_NOT_FOUND', async () => {
    expect(await fail(signIn(SAMPLE_MEMBER_EMAIL, 'wrong password'))).toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
    })
    expect(await fail(signIn('nobody@example.com', 'wrong password'))).toMatchObject({
      status: 401,
      code: 'ACCOUNT_NOT_FOUND',
    })
  })

  it('sends an unverified account back to its email code, within the wait as a 429', async () => {
    await signUp(NEW_EMAIL)
    expect((await fail(signIn(NEW_EMAIL, PASSWORD))).code).toBe('EMAIL_VERIFICATION_RESEND_LIMIT')

    afterCooldown()
    expect(await signIn(NEW_EMAIL, PASSWORD)).toMatchObject({ next_step: 'verify_email' })
  })

  it('asks for a new code by email after a reload, and 404s an unknown email', async () => {
    await signUp(NEW_EMAIL)
    afterCooldown()
    const res = await apiClient.post<Envelope<Challenge>>('/auth/email-verification/request', { email: NEW_EMAIL })
    expect(res.status).toBe(202)
    expect((await verify(res.data.data.challengeToken, SAMPLE_CODE)).status).toBe(200)

    const unknown = await fail(apiClient.post('/auth/email-verification/request', { email: 'nobody@example.com' }))
    expect(unknown).toMatchObject({ status: 404, code: 'ACCOUNT_NOT_FOUND' })
  })

  it('slows down repeated wrong passwords', async () => {
    for (let i = 0; i < 5; i++) await fail(signIn(SAMPLE_MEMBER_EMAIL, 'wrong password'))

    expect((await fail(signIn(SAMPLE_MEMBER_EMAIL, SAMPLE_PASSWORD))).status).toBe(429)
  })

  it('gives a known email a reset token and an unknown one a null token', async () => {
    expect(await resetRequest(SAMPLE_MEMBER_EMAIL)).toMatchObject({
      challengeToken: expect.any(String) as string,
      resendAfterSeconds: 60,
      next_step: 'verify_password_reset',
    })
    expect(await resetRequest('nobody@example.com')).toEqual({
      emailPasswordResetRequested: true,
      challengeToken: null,
      resendAfterSeconds: 0,
      next_step: 'check_email',
    })
  })

  it('replaces the reset token on resend, and changes the password without signing in', async () => {
    const first = (await resetRequest(SAMPLE_MEMBER_EMAIL)).challengeToken!
    expect((await fail(apiClient.post('/auth/password/reset/resend', { challengeToken: first }))).code).toBe(
      'PASSWORD_RESET_RESEND_LIMIT',
    )

    afterCooldown()
    const { data } = await apiClient.post<Envelope<{ challengeToken: string }>>('/auth/password/reset/resend', {
      challengeToken: first,
    })
    const second = data.data.challengeToken
    expect(second).not.toBe(first)

    const complete = (challengeToken: string) =>
      apiClient.post('/auth/password/reset/complete', { challengeToken, code: SAMPLE_CODE, password: 'a new password' })
    expect((await fail(complete(first))).code).toBe('OTP_INVALID')
    const done = await complete(second)
    expect((done.data as { data: unknown }).data).toEqual({ passwordResetComplete: true, next_step: 'sign_in' })

    expect((await fail(apiClient.get('/me'))).status).toBe(401)
    expect((await fail(signIn(SAMPLE_MEMBER_EMAIL, SAMPLE_PASSWORD))).code).toBe('INVALID_CREDENTIALS')
    expect(await signIn(SAMPLE_MEMBER_EMAIL, 'a new password')).toMatchObject({ next_step: 'ready' })
  })

  it('refuses /me before sign-in and after logout', async () => {
    expect((await fail(apiClient.get('/me'))).code).toBe('AUTH_REQUIRED')

    await signInNew()
    await apiClient.post('/auth/logout')

    expect((await fail(apiClient.get('/me'))).status).toBe(401)
  })

  it('records onboarding with the terms and the 18+ confirmation, and no phone', async () => {
    await signInNew()

    const missing = await fail(
      apiClient.patch('/me', { displayName: 'Ada', acceptTerms: { version: '2026-10', adult: false } }),
    )
    expect(missing.code).toBe('VALIDATION_ERROR')
    expect(missing.fieldErrors?.adult).toBeTruthy()
    expect(missing.fieldErrors?.phone).toBeUndefined()

    const { data } = await apiClient.patch<Envelope<Me>>('/me', {
      displayName: 'Ada',
      areaId: 'umuahia-central',
      interests: ['phones'],
      marketingOptIn: false,
      acceptTerms: { version: '2026-10', adult: true },
    })
    expect(data.data).toMatchObject({
      displayName: 'Ada',
      areaId: 'umuahia-central',
      onboarded: true,
      marketingOptIn: false,
    })
  })

  it('validates the display name', async () => {
    await signInNew()
    const error = await fail(apiClient.patch('/me', { displayName: 'A' }))

    expect(error.fieldErrors?.displayName).toBeTruthy()
  })

  it('takes an account deletion request once and keeps its reference', async () => {
    await signInNew()
    const first = await apiClient.post<Envelope<{ reference: string }>>('/me/delete-request')
    const again = await apiClient.post<Envelope<{ reference: string }>>('/me/delete-request')

    expect(first.status).toBe(202)
    expect(again.data.data.reference).toBe(first.data.data.reference)
    expect((await me()).deletionRequestedAt).toBeTruthy()
  })

  it('refuses member requests once the session has expired', async () => {
    await signInNew()
    mockAuth.expireSession()

    expect((await fail(apiClient.patch('/me', { displayName: 'Ada' }))).status).toBe(401)
  })

  it('serves a public profile without any email or phone details', async () => {
    const data = await publicGet<PublicProfile>('/users/u-tolu')

    expect(data).toMatchObject({ id: 'u-tolu', displayName: 'Tolu A.', emailConfirmed: true, reviewCount: 12 })
    expect(data.memberSince).toBeTruthy()
    expect(JSON.stringify(data)).not.toMatch(/phone|\+234|@|email(?!Confirmed)/i)
  })

  it("lists only a person's active listings", async () => {
    const data = await publicGet<Paginated<ListingSummary>>('/users/u-tolu/listings')

    expect(data.items.length).toBeGreaterThan(0)
    expect(data.items.every((l) => l.status === 'ACTIVE')).toBe(true)
  })

  it('returns not found for an unknown person', async () => {
    expect((await fail(apiClient.get('/users/u-nobody'))).status).toBe(404)
  })
})
