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
  it('runs every area with a server endpoint live; the rest on the mock', () => {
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
      'saved',
      'feed',
      'messages',
      'notifications',
      'blocks',
      'avatar',
      'appeals',
      'meetings',
      'myReviews',
    ])
    expect(isAreaLive('auth')).toBe(true)
  })

  it('follows overrides in hybrid mode', () => {
    setAreaOverrides({ discovery: 'live' })
    expect(areaSource('discovery')).toBe('live')
    expect(isAreaLive('discovery')).toBe(true)
    expect(isAreaLive('promotion')).toBe(false)
  })

  it('mock mode mocks every area', () => {
    setApiModeOverride('mock')
    setAreaOverrides({ auth: 'live' })
    expect(areaSource('auth')).toBe('mock')
  })

  it('hides only mock areas marked hidden, and only in live mode', () => {
    setApiModeOverride('live')
    expect(isAreaVisible('promotion')).toBe(false)
    expect(isAreaVisible('feed')).toBe(true)
    expect(isAreaVisible('saved')).toBe(true)
    expect(isDemoArea('saved')).toBe(false)

    setApiModeOverride('hybrid')
    expect(isAreaVisible('promotion')).toBe(true)
  })

  it('needs the mock worker only while some area is mocked, never in live mode', () => {
    expect(needsMockWorker()).toBe(true)

    setApiModeOverride('live')
    expect(needsMockWorker()).toBe(false)
  })
})
