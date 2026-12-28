import { describe, expect, it } from 'vitest'
import { AREAS, isAreaMocked, isAreaVisible, needsMockWorker, setApiModeOverride, type Area } from '@/lib/features'
import { resolveApiMode } from '@/lib/api-mode'
import { areaOf } from '@/mocks/areas'
import { mockHandlers } from '@/mocks/handlers'

const areas = Object.keys(AREAS) as Area[]

/** What a production build (VITE_API_MODE=live) runs on, checked against the area rules (roadmap Phase 6). */
describe('production mode', () => {
  it('is live unless a deployment says otherwise', () => {
    expect(resolveApiMode({})).toBe('live')
    expect(resolveApiMode({ VITE_API_MODE: 'live' })).toBe('live')
    expect(resolveApiMode({ VITE_API_MODE: 'hybrid' })).toBe('hybrid')
  })

  it('answers only the labelled demo areas from the mock: never sign-in, offers, deals or messages', () => {
    setApiModeOverride('live')

    const mocked = areas.filter(isAreaMocked)
    expect(mocked).toEqual(areas.filter((a) => AREAS[a].production === 'demo'))
    expect(mocked).toEqual(['saved'])
    for (const area of ['auth', 'offers', 'transactions', 'messages', 'notifications'] as const) {
      expect(isAreaMocked(area)).toBe(false)
    }
  })

  it('registers mock handlers for the demo areas only', () => {
    setApiModeOverride('live')

    expect(needsMockWorker()).toBe(true)
    const served = new Set(mockHandlers().map(areaOf).filter(Boolean))
    expect([...served]).toEqual(['saved'])
  })

  it('hides every area that isn’t ready, and shows messages and notifications now they’re live', () => {
    setApiModeOverride('live')

    const hidden = areas.filter((a) => !isAreaVisible(a))
    expect(hidden).toEqual(areas.filter((a) => AREAS[a].source === 'mock' && AREAS[a].production === 'hidden'))
    expect(hidden).toEqual(expect.arrayContaining(['feed', 'meetings', 'blocks', 'promotion']))
    expect(isAreaVisible('messages')).toBe(true)
    expect(isAreaVisible('notifications')).toBe(true)
  })
})
