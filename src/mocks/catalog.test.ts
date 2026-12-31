import { describe, expect, it } from 'vitest'
import { queryClient } from '@/app/query-client'
import { configQueryKey } from '@/features/config/api'
import { setApiModeOverride, setAreaOverrides } from '@/lib/features'
import { mockCatalog } from '@/mocks/catalog'
import { runtimeConfig } from '@/mocks/fixtures/config'

const live = { ...runtimeConfig, areas: [{ id: 'live-area', name: 'Central Aba', cityId: 'aba' }] }

describe('mockCatalog', () => {
  it('is the mock fixture while the catalog is mocked', () => {
    expect(mockCatalog()).toBe(runtimeConfig)
  })

  it('is the live catalog the app loaded once the catalog is live', () => {
    setApiModeOverride('hybrid')
    setAreaOverrides({ catalog: 'live' })
    queryClient.setQueryData(configQueryKey, live)

    expect(mockCatalog().areas[0]?.id).toBe('live-area')
    queryClient.removeQueries({ queryKey: configQueryKey })
  })

  it('falls back to the fixture before the live catalog has loaded', () => {
    setApiModeOverride('hybrid')
    setAreaOverrides({ catalog: 'live' })

    expect(mockCatalog()).toBe(runtimeConfig)
  })
})
