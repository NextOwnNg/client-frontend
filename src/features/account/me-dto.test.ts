import { describe, expect, it } from 'vitest'
import { toMe } from '@/features/account/me-dto'
import type { MeResponseDto } from '@/lib/api/generated/types.gen'

const dto = (over: Record<string, unknown> = {}) =>
  ({
    id: 'u1',
    email: 'ada@example.com',
    displayName: 'Ada',
    areaId: 'area-1',
    interests: ['phones'],
    phoneLast4: null,
    onboarded: true,
    restricted: false,
    marketingOptIn: false,
    reviewCount: 2,
    memberSince: '2026-12-01T00:00:00.000Z',
    deletionRequestedAt: null,
    ...over,
  }) as unknown as MeResponseDto

describe('toMe', () => {
  it('maps the server member to the app member', () => {
    expect(toMe(dto())).toEqual({
      id: 'u1',
      email: 'ada@example.com',
      displayName: 'Ada',
      areaId: 'area-1',
      interests: ['phones'],
      phoneLast4: null,
      onboarded: true,
      restricted: false,
      marketingOptIn: false,
      reviewCount: 2,
      memberSince: '2026-12-01T00:00:00.000Z',
      deletionRequestedAt: null,
    })
  })

  it('turns the nullable fields into strings or null, and keeps a restriction reason', () => {
    const me = toMe(
      dto({
        email: null,
        displayName: null,
        areaId: null,
        deletionRequestedAt: '2026-12-20T10:00:00.000Z',
        restricted: true,
        restriction: { reason: 'Under review' },
      }),
    )
    expect(me).toMatchObject({
      email: null,
      displayName: null,
      areaId: null,
      deletionRequestedAt: '2026-12-20T10:00:00.000Z',
      restriction: { reason: 'Under review' },
    })
  })

  it('keeps what only mock areas add (photo, rating) when it’s there', () => {
    expect(toMe(dto({ avatarUrl: 'https://x/p.webp', rating: 4.5 }))).toMatchObject({
      avatarUrl: 'https://x/p.webp',
      rating: 4.5,
    })
  })

  it('keeps the terms version the server names, and reads no appeal from /me', () => {
    const appeal = { caseRef: 'NX-APL-1', status: 'RECEIVED', createdAt: '2026-12-20T10:00:00.000Z' }
    const me = toMe(dto({ termsVersion: '2026-10-pilot', appeal }))
    expect(me.termsVersion).toBe('2026-10-pilot')
    expect(me).not.toHaveProperty('appeal')
    expect(toMe(dto({ termsVersion: '' }))).not.toHaveProperty('termsVersion')
  })
})
