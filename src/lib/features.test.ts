import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AREAS,
  areaSource,
  isAreaLive,
  isAreaVisible,
  isDemoArea,
  needsMockWorker,
  resetAreaOverrides,
  setApiModeOverride,
  setAreaOverrides,
} from '@/lib/features'

beforeEach(() => setApiModeOverride('hybrid'))
afterEach(() => resetAreaOverrides())

describe('areas', () => {
  it('runs sign-in, the account, the catalog (1), discovery (2), selling and media (3) live; the rest on the mock', () => {
    const live = Object.entries(AREAS)
      .filter(([, a]) => a.source === 'live')
      .map(([name]) => name)
    expect(live).toEqual([
      'auth',
      'catalog',
      'discovery',
      'selling',
      'media',
      'offers',
      'transactions',
      'reviews',
      'reports',
      'messages',
      'notifications',
    ])
    expect(isAreaLive('auth')).toBe(true)
  })

  it('follows overrides in hybrid mode', () => {
    setAreaOverrides({ discovery: 'live' })
    expect(areaSource('discovery')).toBe('live')
    expect(isAreaLive('discovery')).toBe(true)
    expect(isAreaLive('feed')).toBe(false)
  })

  it('mock mode mocks every area', () => {
    setApiModeOverride('mock')
    setAreaOverrides({ auth: 'live' })
    expect(areaSource('auth')).toBe('mock')
  })

  it('hides only mock areas marked hidden, and only in live mode', () => {
    setApiModeOverride('live')
    expect(isAreaVisible('feed')).toBe(false)
    expect(isAreaVisible('saved')).toBe(true)
    expect(isDemoArea('saved')).toBe(true)
    expect(isAreaVisible('discovery')).toBe(true)

    setApiModeOverride('hybrid')
    expect(isAreaVisible('feed')).toBe(true)
    expect(isDemoArea('saved')).toBe(false)
  })

  it('needs the mock worker while any visible area is mocked', () => {
    expect(needsMockWorker()).toBe(true)

    setApiModeOverride('live')
    expect(needsMockWorker()).toBe(true) // saved runs as a labelled demo
    setAreaOverrides({ saved: 'live' })
    expect(needsMockWorker()).toBe(false) // nothing else is ever mocked in live mode

    setAreaOverrides(Object.fromEntries(Object.keys(AREAS).map((a) => [a, 'live'])))
    expect(needsMockWorker()).toBe(false)
  })
})
