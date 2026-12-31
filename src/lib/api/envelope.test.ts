import { describe, expect, it } from 'vitest'
import { sessionStartResponseSchema } from '@/lib/api/contract-gaps'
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
      parseGap(sessionStartResponseSchema, { next_step: 'verify_email' }, 'POST /auth/session')
    } catch (e) {
      error = e
    }
    expect(error).toMatchObject({ code: 'CONTRACT_MISMATCH' })
    expect((error as Error).message).toMatch(/^POST \/auth\/session: /)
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
