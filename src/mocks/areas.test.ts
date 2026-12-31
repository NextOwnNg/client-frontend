import { http } from 'msw'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetAreaOverrides, setApiModeOverride, setAreaOverrides } from '@/lib/features'
import { areaOf } from '@/mocks/areas'
import { handlers, mockHandlers } from '@/mocks/handlers'

beforeEach(() => setApiModeOverride('hybrid'))
afterEach(() => resetAreaOverrides())

const at = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string) =>
  areaOf(http[method](`/api/v1${path}`, () => undefined))

describe('areaOf', () => {
  it('puts every mock handler in an area', () => {
    const unplaced = handlers.filter((h) => areaOf(h) === null).map((h) => h.info.header)
    expect(unplaced).toEqual([])
  })

  it('tells look-alike paths apart', () => {
    expect(at('get', '/listings')).toBe('discovery')
    expect(at('get', '/listings/:slug')).toBe('discovery')
    expect(at('get', '/listings/promoted')).toBe('promotion')
    expect(at('post', '/listings')).toBe('selling')
    expect(at('patch', '/listings/:id')).toBe('selling')
    expect(at('post', '/listings/:id/publish')).toBe('selling')
    expect(at('post', '/listings/:id/promotion')).toBe('promotion')
    expect(at('get', '/me')).toBe('auth')
    expect(at('get', '/me/listings')).toBe('selling')
    expect(at('get', '/me/items')).toBe('offers')
    expect(at('get', '/me/reviews')).toBe('myReviews')
    expect(at('get', '/reports')).toBe('myReports')
    expect(at('post', '/reports')).toBe('reports')
    expect(at('put', '/me/blocks/:userId')).toBe('blocks')
    expect(at('post', '/transactions/:id/confirm')).toBe('transactions')
    expect(at('put', '/transactions/:id/meeting')).toBe('meetings')
    // Cancelling is direct on the live API, so it belongs to transactions
    expect(at('post', '/transactions/:id/cancel')).toBe('transactions')
    expect(at('post', '/transactions/:id/review')).toBe('reviews')
    expect(at('get', '/reports/target/:type/:id')).toBe('reports')
  })
})

describe('mockHandlers', () => {
  it('leaves out live areas and keeps the mock ones', () => {
    setAreaOverrides({ discovery: 'live' })
    const active = mockHandlers()
    expect(active.some((h) => areaOf(h) === 'discovery')).toBe(false)
    expect(active.some((h) => areaOf(h) === 'promotion')).toBe(true)
  })

  it('answers everything in mock mode', () => {
    setApiModeOverride('mock')
    setAreaOverrides({ discovery: 'live' })
    expect(mockHandlers()).toHaveLength(handlers.length)
  })

  it('in live mode mocks nothing, never sign-in', () => {
    setApiModeOverride('live')
    expect(
      mockHandlers()
        .map((h) => areaOf(h))
        .filter(Boolean),
    ).toEqual([])
  })
})
