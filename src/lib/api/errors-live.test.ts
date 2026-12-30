import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api/api-error'
import { apiClient } from '@/lib/api/client'
import { authProblem, errorReason, inputProblem } from '@/lib/api/error-message'
import { useApiStatus } from '@/stores/api-status'
import { server } from '@/test/msw/server'

const url = (path: string) => `${import.meta.env.VITE_API_BASE_URL}${path}`
const httpError = (status: number, code: string) => new ApiError({ kind: 'http', status, code, message: 'x' })

describe('status codes without a body', () => {
  it('names a 413 FILE_TOO_LARGE and a 503 SERVICE_UNAVAILABLE', async () => {
    server.use(
      http.post(url('/media'), () => new HttpResponse(null, { status: 413 })),
      // A write: a read answered 503 is tried again first (client.test.ts)
      http.post(url('/reports'), () => new HttpResponse(null, { status: 503 })),
    )

    await expect(apiClient.post('/media', {})).rejects.toMatchObject({ status: 413, code: 'FILE_TOO_LARGE' })
    await expect(apiClient.post('/reports', {})).rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' })
  })

  it('explains a 503 and the 5 MB photo limit in plain words', () => {
    expect(errorReason(httpError(503, 'SERVICE_UNAVAILABLE'))).toBe('NextOwn is busy right now. Try again in a moment.')
    expect(inputProblem(httpError(413, 'FILE_TOO_LARGE'))).toBe('This photo is over 5 MB.')
  })
})

describe('authProblem', () => {
  const wrongCode = 'That code doesn’t work. Check the latest email, or send a new code.'

  it('reads a sign-in 401 as a wrong password and a verify or reset 401 as a wrong code', () => {
    const e = httpError(401, 'AUTH_REQUIRED')
    expect(authProblem(e, 'sign-in')).toEqual({
      kind: 'wrong-password',
      title: 'Check your email and password',
      message: 'That email and password don’t match. Check them and try again.',
    })
    expect(authProblem(e, 'verify')).toMatchObject({ kind: 'wrong-code', message: wrongCode })
    expect(authProblem(e, 'reset')).toMatchObject({ kind: 'wrong-code', message: wrongCode })
  })

  it('reads a sign-up 401 as an email that already has an account', () => {
    expect(authProblem(httpError(401, 'AUTH_REQUIRED'), 'sign-up')).toEqual({
      kind: 'existing-account',
      title: 'This email already has an account',
      message: 'Sign in instead, or reset your password if you’ve forgotten it.',
    })
  })

  it('names a missing account and a resend that came too soon', () => {
    expect(authProblem(httpError(401, 'ACCOUNT_NOT_FOUND'), 'sign-in')).toEqual({
      kind: 'no-account',
      title: 'No account for this email',
      message: 'Check the spelling, or create an account with this email.',
    })
    expect(authProblem(httpError(429, 'EMAIL_VERIFICATION_RESEND_LIMIT'), 'sign-in')).toEqual({
      kind: 'code-sent-recently',
      title: 'Check your email',
      message: 'We sent a code recently. Check your email, then try again in a minute.',
    })
  })

  it('treats the reset resend limit like the verification one, and a 404 missing account like a 401', () => {
    expect(authProblem(httpError(429, 'PASSWORD_RESET_RESEND_LIMIT'), 'reset')?.kind).toBe('code-sent-recently')
    expect(authProblem(httpError(404, 'ACCOUNT_NOT_FOUND'), 'verify')?.kind).toBe('no-account')
  })

  it('reads the codes the server now sends: wrong password, wrong code and expired code (2026-12-28)', () => {
    expect(authProblem(httpError(401, 'INVALID_CREDENTIALS'), 'sign-in')?.kind).toBe('wrong-password')
    expect(authProblem(httpError(401, 'INVALID_CREDENTIALS'), 'sign-up')?.kind).toBe('existing-account')
    expect(authProblem(httpError(401, 'OTP_INVALID'), 'verify')).toMatchObject({
      kind: 'wrong-code',
      message: wrongCode,
    })
    expect(authProblem(httpError(401, 'OTP_EXPIRED'), 'reset')).toEqual({
      kind: 'code-expired',
      title: 'That code has expired',
      message: 'Codes only last a short while. Send a new code, then use the one in the latest email.',
    })
  })

  it('reads a resend cooldown that hands back the current code as “code sent recently”', () => {
    const cooldown = new ApiError({
      kind: 'http',
      status: 429,
      code: 'RATE_LIMITED',
      message: 'x',
      details: { challengeToken: 'tok' },
    })
    expect(authProblem(cooldown, 'verify')?.kind).toBe('code-sent-recently')
  })

  it('leaves everything else to errorMessage', () => {
    expect(authProblem(httpError(500, 'SERVER_ERROR'), 'sign-in')).toBeNull()
    expect(authProblem(httpError(429, 'RATE_LIMITED'), 'sign-in')).toBeNull()
    expect(authProblem(httpError(401, 'AUTH_REQUIRED'), 'forgot')).toBeNull()
  })
})

describe('cold starts', () => {
  it('retries a timed-out GET once and says it is waking up meanwhile', async () => {
    let calls = 0
    let wakingDuringRetry: boolean | null = null
    server.use(
      http.get(url('/cities'), async () => {
        calls++
        if (calls === 1) await delay(200)
        else wakingDuringRetry = useApiStatus.getState().waking
        return HttpResponse.json({ success: true, data: [] })
      }),
    )

    const res = await apiClient.get('/cities', { timeout: 50 })

    expect(res.status).toBe(200)
    expect(calls).toBe(2)
    expect(wakingDuringRetry).toBe(true)
    expect(useApiStatus.getState().waking).toBe(false)
  })

  it('never retries a timed-out write', async () => {
    let calls = 0
    server.use(
      http.post(url('/offers'), async () => {
        calls++
        await delay(200)
        return HttpResponse.json({ success: true, data: {} })
      }),
    )

    await expect(apiClient.post('/offers', {}, { timeout: 50 })).rejects.toMatchObject({ kind: 'timeout' })

    expect(calls).toBe(1)
    expect(useApiStatus.getState().waking).toBe(false)
  })
})
