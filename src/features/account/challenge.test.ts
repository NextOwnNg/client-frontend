import { afterEach, describe, expect, it, vi } from 'vitest'
import { queryClient } from '@/app/query-client'
import { forgetMember } from '@/features/account/api'
import { useChallengeStore } from '@/features/account/challenge'

afterEach(() => vi.restoreAllMocks())

describe('challenge store', () => {
  it('keeps a code step’s token, and swaps in a new one', () => {
    useChallengeStore.getState().set({ purpose: 'reset', email: 'ada@example.com', token: 't1', resendAt: 1 })
    useChallengeStore.getState().setToken('t2', 5)

    expect(useChallengeStore.getState().challenge).toEqual({
      purpose: 'reset',
      email: 'ada@example.com',
      token: 't2',
      resendAt: 5,
    })
  })

  it('finds the token only for the same purpose and email', () => {
    useChallengeStore.getState().set({ purpose: 'verify', email: 'ada@example.com', token: 't1', resendAt: 1 })

    expect(useChallengeStore.getState().tokenFor('verify', 'ada@example.com')).toBe('t1')
    expect(useChallengeStore.getState().tokenFor('reset', 'ada@example.com')).toBeUndefined()
    expect(useChallengeStore.getState().tokenFor('verify', 'bo@example.com')).toBeUndefined()
  })

  it('is cleared on sign-out', () => {
    useChallengeStore.getState().set({ purpose: 'verify', email: 'ada@example.com', token: 't1', resendAt: 1 })

    forgetMember(queryClient)

    expect(useChallengeStore.getState().challenge).toBeNull()
  })

  it('never writes the token to browser storage', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    useChallengeStore.getState().set({ purpose: 'verify', email: 'ada@example.com', token: 'secret', resendAt: 1 })
    useChallengeStore.getState().setToken('secret-2', 2)

    expect(setItem.mock.calls.flat().join(' ')).not.toContain('secret')
  })
})
