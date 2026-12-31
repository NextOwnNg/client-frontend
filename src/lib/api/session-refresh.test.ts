import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { apiClient, onAuthExpired } from '@/lib/api/client'
import { captureCsrf, clearCsrf } from '@/lib/api/csrf'
import { resetAreaOverrides, setApiModeOverride, setAreaOverrides } from '@/lib/features'
import { server } from '@/test/msw/server'

/** Sign-in on the real API (hybrid mode, auth live), or still on the mock. */
function authLive(on: boolean) {
  setApiModeOverride('hybrid')
  setAreaOverrides({ auth: on ? 'live' : 'mock' })
}

const url = (path: string) => `${import.meta.env.VITE_API_BASE_URL}${path}`
const ok = (data: unknown = {}) => HttpResponse.json({ success: true, data, request_id: 'r' })
const status = (code: number, errorCode = 'AUTH_REQUIRED') =>
  HttpResponse.json({ code: errorCode, message: 'x' }, { status: code })

/** Counts calls to the two refresh endpoints; refresh succeeds unless told otherwise. */
function refreshEndpoints({ refreshStatus = 204 } = {}) {
  const calls = { csrf: 0, refresh: 0 }
  server.use(
    http.get(url('/auth/refresh-csrf'), () => {
      calls.csrf++
      return new HttpResponse(null, { status: 204, headers: { 'X-Refresh-CSRF-Token': 'refresh-1' } })
    }),
    http.post(url('/auth/refresh'), ({ request }) => {
      calls.refresh++
      if (request.headers.get('X-Refresh-CSRF-Token') !== 'refresh-1') return status(403, 'CSRF_INVALID')
      if (refreshStatus !== 204) return status(refreshStatus)
      return new HttpResponse(null, {
        status: 204,
        headers: { 'X-CSRF-Token': 'session-2', 'X-Refresh-CSRF-Token': 'refresh-2' },
      })
    }),
  )
  return calls
}

let expired = 0
let stop: () => void
beforeEach(() => {
  authLive(true)
  expired = 0
  stop = onAuthExpired(() => expired++)
})
afterEach(() => {
  stop()
  clearCsrf()
  resetAreaOverrides()
})

describe('session refresh', () => {
  it('refreshes once and retries the request', async () => {
    const calls = refreshEndpoints()
    let patches = 0
    server.use(
      http.patch(url('/me'), () => {
        patches++
        return patches === 1 ? status(401) : ok({ id: 'u1' })
      }),
    )

    const res = await apiClient.patch('/me', { displayName: 'Ada' })

    expect(res.status).toBe(200)
    expect(calls).toEqual({ csrf: 1, refresh: 1 })
    expect(patches).toBe(2)
    expect(expired).toBe(0)
  })

  it('shares one refresh between concurrent 401s', async () => {
    const calls = refreshEndpoints()
    const seen = new Map<string, number>()
    server.use(
      http.get(url('/offers/:id'), ({ params }) => {
        const id = String(params.id)
        seen.set(id, (seen.get(id) ?? 0) + 1)
        return seen.get(id) === 1 ? status(401) : ok({ id })
      }),
    )

    await Promise.all(['a', 'b', 'c'].map((id) => apiClient.get(`/offers/${id}`)))

    expect(calls.refresh).toBe(1)
    expect([...seen.values()]).toEqual([2, 2, 2])
  })

  it('refresh 401 signs out without retrying', async () => {
    refreshEndpoints({ refreshStatus: 401 })
    let gets = 0
    server.use(
      http.get(url('/offers'), () => {
        gets++
        return status(401)
      }),
    )

    await expect(apiClient.get('/offers')).rejects.toMatchObject({ status: 401 })

    expect(gets).toBe(1)
    expect(expired).toBe(1)
  })

  it('retries with the new session token, not the old one', async () => {
    refreshEndpoints()
    captureCsrf({ 'x-csrf-token': 'session-1' })
    const sent: (string | null)[] = []
    server.use(
      http.post(url('/listings'), ({ request }) => {
        sent.push(request.headers.get('X-CSRF-Token'))
        return sent.length === 1 ? status(401) : HttpResponse.json({ success: true, data: {} }, { status: 201 })
      }),
    )

    await apiClient.post('/listings', {})

    expect(sent).toEqual(['session-1', 'session-2'])
  })

  it('keeps today’s behaviour while auth is still mocked', async () => {
    authLive(false)
    const calls = refreshEndpoints()
    server.use(http.get(url('/offers'), () => status(401)))

    await expect(apiClient.get('/offers')).rejects.toMatchObject({ status: 401 })

    expect(calls.refresh).toBe(0)
    expect(expired).toBe(1)
  })
})

describe('CSRF recovery', () => {
  it('recovers a missing CSRF token once', async () => {
    let meCalls = 0
    const sent: (string | null)[] = []
    server.use(
      http.get(url('/me'), () => {
        meCalls++
        return HttpResponse.json({ success: true, data: { id: 'u1' } }, { headers: { 'X-CSRF-Token': 'fresh' } })
      }),
      http.post(url('/listings'), ({ request }) => {
        sent.push(request.headers.get('X-CSRF-Token'))
        return sent.length === 1
          ? status(403, 'CSRF_INVALID')
          : HttpResponse.json({ success: true, data: {} }, { status: 201 })
      }),
    )

    const res = await apiClient.post('/listings', {})

    expect(res.status).toBe(201)
    expect(meCalls).toBe(1)
    expect(sent).toEqual([null, 'fresh'])
  })

  it('returns a second 403 as-is', async () => {
    let meCalls = 0
    let posts = 0
    server.use(
      http.get(url('/me'), () => {
        meCalls++
        return HttpResponse.json({ success: true, data: { id: 'u1' } }, { headers: { 'X-CSRF-Token': 'fresh' } })
      }),
      http.post(url('/listings'), () => {
        posts++
        return status(403, 'FORBIDDEN')
      }),
    )

    await expect(apiClient.post('/listings', {})).rejects.toMatchObject({ status: 403 })

    expect(meCalls).toBe(1)
    expect(posts).toBe(2)
  })

  it('does not retry a 403 when a token was already sent', async () => {
    captureCsrf({ 'x-csrf-token': 'held' })
    let posts = 0
    server.use(
      http.post(url('/listings'), () => {
        posts++
        return status(403, 'FORBIDDEN')
      }),
    )

    await expect(apiClient.post('/listings', {})).rejects.toMatchObject({ status: 403 })

    expect(posts).toBe(1)
  })

  it('shows the sign-in prompt when the session is gone too', async () => {
    let posts = 0
    server.use(
      http.get(url('/me'), () => status(401)),
      http.post(url('/listings'), () => {
        posts++
        return status(403, 'CSRF_INVALID')
      }),
    )

    await expect(apiClient.post('/listings', {})).rejects.toMatchObject({ status: 403 })

    expect(posts).toBe(1)
    expect(expired).toBe(1)
  })
})
