import { describe, expect, it } from 'vitest'
import { fetchPreferences, savePreferences, withChange } from '@/features/notifications/preferences'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'

describe('notification preferences', () => {
  it('reads one entry per notification type', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const list = await fetchPreferences()

    expect(list.map((p) => p.type).sort()).toEqual(['LISTING', 'MESSAGE', 'OFFER', 'SYSTEM', 'TRANSACTION'])
    expect(list.every((p) => p.inApp && p.email)).toBe(true)
  })

  it('changes one channel of one type and keeps the rest', () => {
    const list = [
      { type: 'OFFER' as const, inApp: true, email: true },
      { type: 'TRANSACTION' as const, inApp: true, email: true },
    ]

    expect(withChange(list, { type: 'TRANSACTION', channel: 'email', on: false })).toEqual([
      { type: 'OFFER', inApp: true, email: true },
      { type: 'TRANSACTION', inApp: true, email: false },
    ])
  })

  it('saves the whole list and reads back what the server kept', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const next = withChange(await fetchPreferences(), { type: 'OFFER', channel: 'inApp', on: false })
    const saved = await savePreferences(next)

    expect(saved.find((p) => p.type === 'OFFER')).toEqual({ type: 'OFFER', inApp: false, email: true })
    expect((await fetchPreferences()).find((p) => p.type === 'OFFER')?.inApp).toBe(false)
  })
})
