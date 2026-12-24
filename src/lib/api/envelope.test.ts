import { describe, expect, it } from 'vitest'
import { parseCodeOutcome, passwordResetRequestedSchema, sessionStartResponseSchema } from '@/lib/api/contract-gaps'
import { parseGap, unwrap, unwrapUnknown } from '@/lib/api/envelope'

describe('unwrap', () => {
  it('unwraps the success envelope', () => {
    expect(unwrap({ data: { success: true, data: { id: 'x' }, request_id: 'r' } })).toEqual({ id: 'x' })
  })

  it('fails loudly when a body is missing', () => {
    expect(() => unwrap({ data: undefined })).toThrow(expect.objectContaining({ code: 'CONTRACT_MISMATCH' }))
  })
})

describe('parseGap', () => {
  it('tells a sign-up challenge from a session', () => {
    const challenge = parseGap(
      sessionStartResponseSchema,
      { emailVerificationRequired: true, challengeToken: 't', resendAfterSeconds: 60, next_step: 'verify_email' },
      'POST /auth/session',
    )
    expect(challenge.next_step).toBe('verify_email')

    const session = parseGap(
      sessionStartResponseSchema,
      { user: { id: 'u1' }, isNew: false, next_step: 'ready' },
      'POST /auth/session',
    )
    expect(session.next_step).toBe('ready')
  })

  it('reports which field broke the contract', () => {
    let error: unknown
    try {
      parseGap(passwordResetRequestedSchema, { next_step: 'check_email' }, 'POST /auth/password/reset/request')
    } catch (e) {
      error = e
    }
    expect(error).toMatchObject({ code: 'CONTRACT_MISMATCH' })
    expect((error as Error).message).toMatch(/^POST \/auth\/password\/reset\/request: /)
  })
})

describe('password reset request (live 2026-12-25)', () => {
  it('accepts a known email’s token and an unknown email’s null token', () => {
    const known = parseGap(
      passwordResetRequestedSchema,
      {
        emailPasswordResetRequested: true,
        challengeToken: 't',
        resendAfterSeconds: 60,
        next_step: 'verify_password_reset',
      },
      'POST /auth/password/reset/request',
    )
    expect(known.challengeToken).toBe('t')
    const unknown = parseGap(
      passwordResetRequestedSchema,
      { emailPasswordResetRequested: true, challengeToken: null, resendAfterSeconds: 0, next_step: 'check_email' },
      'POST /auth/password/reset/request',
    )
    expect(unknown.challengeToken).toBeNull()
  })
})

describe('parseCodeOutcome', () => {
  it('reads a session when the body has the member', () => {
    const outcome = parseCodeOutcome(
      { user: { id: 'u1' }, isNew: true, next_step: 'complete_profile' },
      'POST /auth/email-verification/verify',
    )
    expect(outcome).toMatchObject({ kind: 'session', session: { next_step: 'complete_profile' } })
  })

  it('reads any other success body as done, with no session', () => {
    expect(parseCodeOutcome({ ok: true }, 'POST /auth/password/reset/complete')).toEqual({ kind: 'done' })
    expect(parseCodeOutcome(undefined, 'POST /auth/password/reset/complete')).toEqual({ kind: 'done' })
  })
})

describe('unwrapUnknown', () => {
  it('unwraps a body the document types as unknown, and gives undefined for no body', () => {
    expect(unwrapUnknown({ data: { success: true, data: { resendAfterSeconds: 60 }, request_id: 'r' } })).toEqual({
      resendAfterSeconds: 60,
    })
    expect(unwrapUnknown({ data: '' })).toBeUndefined()
    expect(unwrapUnknown({})).toBeUndefined()
  })
})
