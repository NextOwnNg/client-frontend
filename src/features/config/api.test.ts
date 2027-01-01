import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { queryClient } from '@/app/query-client'
import { areaOptions, configQueryKey, fetchRuntimeConfig } from '@/features/config/api'
import { apiClient } from '@/lib/api/client'
import { setApiModeOverride, setAreaOverrides } from '@/lib/features'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { server } from '@/test/msw/server'
import type { OwnListing } from '@/types/api'

const API = import.meta.env.VITE_API_BASE_URL
const ok = (data: unknown) => HttpResponse.json({ success: true, data, request_id: 'r' })

/** What staging returned on 2026-12-24 (trimmed). */
function stagingCatalog() {
  server.use(
    http.get(`${API}/cities`, () =>
      ok([
        { id: 'aba', name: 'Aba', slug: 'aba', areas: [{ id: 'a1', name: 'Central Aba', slug: 'central-aba' }] },
        {
          id: 'phc',
          name: 'Port Harcourt',
          slug: 'port-harcourt',
          areas: [
            { id: 'a2', name: 'Trans-Amadi', slug: 'trans-amadi' },
            { id: 'a3', name: 'Rumuola', slug: 'rumuola' },
          ],
        },
      ]),
    ),
    http.get(`${API}/categories`, () =>
      ok([
        {
          id: 'c1',
          name: 'Phones',
          slug: 'phones',
          fields: [{ id: 'storage', type: 'select', label: 'Storage', options: ['64 GB'], allowUnknown: true }],
          isActive: true,
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ]),
    ),
  )
}

describe('runtime config from /cities and /categories', () => {
  it('builds cities, areas with their city, and categories with their fields', async () => {
    stagingCatalog()

    const config = await fetchRuntimeConfig()

    expect(config.cities).toEqual([
      { id: 'aba', name: 'Aba' },
      { id: 'phc', name: 'Port Harcourt' },
    ])
    expect(config.areas).toEqual([
      { id: 'a1', name: 'Central Aba', cityId: 'aba' },
      { id: 'a2', name: 'Trans-Amadi', cityId: 'phc' },
      { id: 'a3', name: 'Rumuola', cityId: 'phc' },
    ])
    expect(config.categories).toEqual([
      {
        id: 'c1',
        name: 'Phones',
        fields: [{ id: 'storage', type: 'select', label: 'Storage', options: ['64 GB'], allowUnknown: true }],
      },
    ])
  })

  it('takes the limits, contacts and terms version from /config', async () => {
    stagingCatalog()
    server.use(
      http.get(`${API}/config`, () =>
        ok({
          termsVersion: '2027-01-test',
          offerLifetimeHours: 48,
          quickSellOptionsHours: [24, 72],
          reservationLengthDays: 5,
          photoLimits: { min: 1, max: 6 },
          support: { email: 'help@nextown.ng', phone: null, whatsapp: null },
          socialLinks: [],
        }),
      ),
    )

    const config = await fetchRuntimeConfig()

    expect(config).toMatchObject({
      offerLifetimeHours: 48,
      quickSellOptionsHours: [24, 72],
      reservationDays: 5,
      photoLimits: { min: 1, max: 6 },
      support: { email: 'help@nextown.ng' },
      social: [],
      termsVersion: '2027-01-test',
    })
  })

  it('still loads cities and categories when /config fails, with today’s limits and no contacts', async () => {
    stagingCatalog()
    server.use(http.get(`${API}/config`, () => HttpResponse.json({ code: 'SERVER_ERROR' }, { status: 500 })))

    const config = await fetchRuntimeConfig()

    expect(config.cities).toHaveLength(2)
    expect(config.categories).toHaveLength(1)
    expect(config).toMatchObject({
      offerLifetimeHours: 72,
      quickSellOptionsHours: [24, 48, 72, 168],
      reservationDays: 7,
      photoLimits: { min: 1, max: 8 },
      support: {},
      social: [],
    })
    expect(config).not.toHaveProperty('termsVersion')
  })

  it('offers no promotion packages unless promotion runs on the mock', async () => {
    stagingCatalog()
    expect((await fetchRuntimeConfig()).promotionPackages.length).toBeGreaterThan(0)

    setApiModeOverride('live')
    expect((await fetchRuntimeConfig()).promotionPackages).toEqual([])
  })

  it('offers no promotion packages once selling is live, since promotions attach to the mock’s own listings', async () => {
    stagingCatalog()
    setApiModeOverride('hybrid')
    setAreaOverrides({ catalog: 'live', selling: 'mock', promotion: 'mock' })
    expect((await fetchRuntimeConfig()).promotionPackages.length).toBeGreaterThan(0)

    setAreaOverrides({ catalog: 'live', selling: 'live', promotion: 'mock' })
    expect((await fetchRuntimeConfig()).promotionPackages).toEqual([])
  })

  it('names each area with its city when there is more than one city', async () => {
    stagingCatalog()
    const config = await fetchRuntimeConfig()

    expect(areaOptions(config)).toEqual([
      { value: 'a1', label: 'Central Aba · Aba' },
      { value: 'a2', label: 'Trans-Amadi · Port Harcourt' },
      { value: 'a3', label: 'Rumuola · Port Harcourt' },
    ])
    expect(areaOptions({ ...config, cities: [{ id: 'aba', name: 'Aba' }], areas: config.areas.slice(0, 1) })).toEqual([
      { value: 'a1', label: 'Central Aba' },
    ])
  })

  it('is served by the mock in mock mode, wrapped like the server', async () => {
    const config = await fetchRuntimeConfig()

    expect(config.areas.length).toBeGreaterThan(0)
    expect(config.categories.length).toBeGreaterThan(0)
    expect(config.cities.length).toBeGreaterThan(0)
  })
})

describe('mock areas accept the live catalog', () => {
  it('lets mock selling publish a listing with a live category and area', async () => {
    stagingCatalog()
    setApiModeOverride('hybrid')
    setAreaOverrides({ catalog: 'live', auth: 'mock' })
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    queryClient.setQueryData(configQueryKey, await fetchRuntimeConfig())

    const photo = { id: 'm-live', url: 'https://example.com/p.webp', alt: 'Front', width: 1600, height: 1200 }
    const {
      data: { data: draft },
    } = await apiClient.post<{ data: OwnListing }>('/listings', { title: 'Galaxy S21 · 128GB' })
    await apiClient.patch(`/listings/${draft.id}`, {
      categoryId: 'c1',
      categoryFields: { storage: '64 GB' },
      photos: [photo],
      condition: 'GOOD',
      noDefects: true,
      repairs: 'None',
      accessories: 'Box and cable',
      ownershipConfirmed: true,
      modes: ['CASH'],
      askingKobo: 25_000_000,
      areaId: 'a2',
    })
    const {
      data: { data },
    } = await apiClient.post<{ data: OwnListing }>(`/listings/${draft.id}/publish`)

    // Accepted (a new listing goes to review first), with the live IDs kept
    expect(data.status).toBe('PENDING_REVIEW')
    expect(data).toMatchObject({ categoryId: 'c1', areaId: 'a2' })
    queryClient.removeQueries({ queryKey: configQueryKey })
  })
})
