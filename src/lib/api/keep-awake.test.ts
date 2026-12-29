import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepAwakeEnabled, startKeepAwake } from '@/lib/api/keep-awake'
import { useApiStatus } from '@/stores/api-status'

const MINUTE = 60_000

/** A tab whose visibility the test controls. */
function fakeTab() {
  const target = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState }
  target.visibilityState = 'visible'
  return {
    doc: target as unknown as Document,
    hide: () => {
      target.visibilityState = 'hidden'
      target.dispatchEvent(new Event('visibilitychange'))
    },
    show: () => {
      target.visibilityState = 'visible'
      target.dispatchEvent(new Event('visibilitychange'))
    },
  }
}

/** A fetch that answers after `delayMs`, recording each path. */
function fakeFetch(delayMs = 0, fail = false) {
  const paths: string[] = []
  const fn = vi.fn((url: string) => {
    paths.push(url)
    return new Promise<Response>((resolve, reject) =>
      setTimeout(() => (fail ? reject(new TypeError('Failed to fetch')) : resolve(new Response('{}'))), delayMs),
    )
  })
  return { fetch: fn as unknown as typeof fetch, paths }
}

let stop: () => void = () => {}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  stop()
  vi.useRealTimers()
  useApiStatus.getState().setStarting(false)
})

describe('keeping the API awake', () => {
  it('wakes the server and its database when the app opens', () => {
    const { fetch, paths } = fakeFetch()
    stop = startKeepAwake({ fetch, baseUrl: '/api/v1', doc: fakeTab().doc })

    expect(paths).toEqual(['/api/v1/health/ready'])
  })

  it('says it’s connecting only when the first answer is slow, until it comes', async () => {
    const { fetch } = fakeFetch(20_000)
    stop = startKeepAwake({ fetch, baseUrl: '/api/v1', doc: fakeTab().doc })

    await vi.advanceTimersByTimeAsync(2_900)
    expect(useApiStatus.getState().starting).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(useApiStatus.getState().starting).toBe(true)
    await vi.advanceTimersByTimeAsync(17_000)
    expect(useApiStatus.getState().starting).toBe(false)
  })

  it('never shows the notice for a quick answer', async () => {
    const { fetch } = fakeFetch(500)
    stop = startKeepAwake({ fetch, baseUrl: '/api/v1', doc: fakeTab().doc })

    await vi.advanceTimersByTimeAsync(5_000)
    expect(useApiStatus.getState().starting).toBe(false)
  })

  it('pings every 10 minutes while the tab is visible, and not while it’s hidden', async () => {
    const tab = fakeTab()
    const { fetch, paths } = fakeFetch()
    stop = startKeepAwake({ fetch, baseUrl: '/api/v1', doc: tab.doc })

    await vi.advanceTimersByTimeAsync(20 * MINUTE)
    expect(paths).toEqual(['/api/v1/health/ready', '/api/v1/health', '/api/v1/health'])

    tab.hide()
    await vi.advanceTimersByTimeAsync(60 * MINUTE)
    expect(paths).toHaveLength(3)
  })

  it('pings at once on coming back to the tab after a long while, then keeps the rhythm', async () => {
    const tab = fakeTab()
    const { fetch, paths } = fakeFetch()
    stop = startKeepAwake({ fetch, baseUrl: '/api/v1', doc: tab.doc })

    tab.hide()
    await vi.advanceTimersByTimeAsync(30 * MINUTE)
    tab.show()
    expect(paths).toEqual(['/api/v1/health/ready', '/api/v1/health'])

    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    expect(paths).toHaveLength(3)
  })

  it('doesn’t ping again on a quick return to the tab', async () => {
    const tab = fakeTab()
    const { fetch, paths } = fakeFetch()
    stop = startKeepAwake({ fetch, baseUrl: '/api/v1', doc: tab.doc })

    tab.hide()
    await vi.advanceTimersByTimeAsync(MINUTE)
    tab.show()
    expect(paths).toEqual(['/api/v1/health/ready'])
  })

  it('shrugs off a failed ping and clears the notice', async () => {
    const { fetch } = fakeFetch(5_000, true)
    stop = startKeepAwake({ fetch, baseUrl: '/api/v1', doc: fakeTab().doc })

    await vi.advanceTimersByTimeAsync(4_000)
    expect(useApiStatus.getState().starting).toBe(true)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(useApiStatus.getState().starting).toBe(false)
  })

  it('stops pinging once stopped', async () => {
    const { fetch, paths } = fakeFetch()
    startKeepAwake({ fetch, baseUrl: '/api/v1', doc: fakeTab().doc })()

    await vi.advanceTimersByTimeAsync(30 * MINUTE)
    expect(paths).toEqual(['/api/v1/health/ready'])
  })
})

describe('when the app keeps the API awake', () => {
  it('only when asked for, and never with the mock API', () => {
    expect(keepAwakeEnabled({ VITE_API_KEEP_AWAKE: 'true', VITE_API_MODE: 'hybrid' })).toBe(true)
    expect(keepAwakeEnabled({ VITE_API_KEEP_AWAKE: 'true', VITE_API_MODE: 'live' })).toBe(true)
    expect(keepAwakeEnabled({ VITE_API_MODE: 'hybrid' })).toBe(false)
    expect(keepAwakeEnabled({ VITE_API_KEEP_AWAKE: 'false', VITE_API_MODE: 'live' })).toBe(false)
    expect(keepAwakeEnabled({ VITE_API_KEEP_AWAKE: 'true', VITE_API_MODE: 'mock' })).toBe(false)
  })
})
