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

  it('answers nothing from the mock: every visible area is live', () => {
    setApiModeOverride('live')

    expect(areas.filter(isAreaMocked)).toEqual([])
    expect(areas.filter((a) => AREAS[a].production === 'demo')).toEqual([])
  })

  it('registers no mock handlers and starts no mock worker', () => {
    setApiModeOverride('live')

    expect(needsMockWorker()).toBe(false)
    expect(mockHandlers().map(areaOf).filter(Boolean)).toEqual([])
  })

  it('hides exactly the areas the server has no endpoints for', () => {
    setApiModeOverride('live')

    const hidden = areas.filter((a) => !isAreaVisible(a))
    expect(hidden.sort()).toEqual(['appeals', 'meetings', 'myReports', 'myReviews', 'promotion', 'ratings'])
    for (const area of ['saved', 'feed', 'blocks', 'avatar', 'messages', 'notifications'] as const) {
      expect(isAreaVisible(area)).toBe(true)
    }
  })
})
