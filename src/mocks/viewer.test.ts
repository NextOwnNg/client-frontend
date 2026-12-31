import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { queryClient } from '@/app/query-client'
import { meKey } from '@/features/account/api'
import { resetAreaOverrides, setApiModeOverride, setAreaOverrides } from '@/lib/features'
import { authDb, SAMPLE_MEMBER_EMAIL, SAMPLE_PASSWORD } from '@/mocks/db/auth'
import { mockViewer } from '@/mocks/viewer'

beforeEach(() => setApiModeOverride('hybrid'))
afterEach(() => {
  resetAreaOverrides()
  queryClient.clear()
})

describe('mockViewer', () => {
  it('follows the me cache when auth is live', () => {
    setAreaOverrides({ auth: 'live' })

    queryClient.setQueryData(meKey, { id: 'u-real' })
    expect(mockViewer()?.id).toBe('u-real')

    queryClient.setQueryData(meKey, { id: 'u-other' })
    expect(mockViewer()?.id).toBe('u-other')

    queryClient.setQueryData(meKey, null)
    expect(mockViewer()).toBeNull()
  })

  it('uses the mock account while auth is mocked', () => {
    setAreaOverrides({ auth: 'mock' })
    authDb.signIn(SAMPLE_MEMBER_EMAIL, SAMPLE_PASSWORD)
    expect(authDb.current()).not.toBeNull()
    expect(mockViewer()?.id).toBe(authDb.current()?.id)
  })
})
