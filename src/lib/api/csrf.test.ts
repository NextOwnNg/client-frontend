import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'
import { apiClient, newIdempotencyKey } from '@/lib/api/client'
import { clearCsrf, getCsrf } from '@/lib/api/csrf'
import { server } from '@/test/msw/server'

const url = (path: string) => `${import.meta.env.VITE_API_BASE_URL}${path}`

function issueToken(token: string) {
  server.use(
    http.get(url('/me'), () =>
      HttpResponse.json({ success: true, data: { id: 'u1' } }, { headers: { 'X-CSRF-Token': token } }),
    ),
  )
}

afterEach(() => clearCsrf())

describe('CSRF tokens', () => {
  it('remembers the CSRF token from GET /me and sends it on the next write', async () => {
    issueToken('abc')
    let sent: string | null = null
    server.use(
      http.post(url('/listings'), ({ request }) => {
        sent = request.headers.get('X-CSRF-Token')
        return HttpResponse.json({ success: true, data: {} }, { status: 201 })
      }),
    )

    await apiClient.get('/me')
    await apiClient.post('/listings', {})

    expect(sent).toBe('abc')
  })

  it('captures both tokens, whatever case the headers use', async () => {
    server.use(
      http.post(url('/auth/session'), () =>
        HttpResponse.json(
          { success: true, data: {} },
          { headers: { 'x-csrf-token': 'session-t', 'X-Refresh-CSRF-Token': 'refresh-t' } },
        ),
      ),
    )

    await apiClient.post('/auth/session', {})

    expect(getCsrf()).toEqual({ session: 'session-t', refresh: 'refresh-t' })
  })

  it('never sends the CSRF token on reads', async () => {
    issueToken('abc')
    let sent: string | null = 'unset'
    server.use(
      http.get(url('/listings'), ({ request }) => {
        sent = request.headers.get('X-CSRF-Token')
        return HttpResponse.json({ success: true, data: { items: [], nextCursor: null, total: 0 } })
      }),
    )

    await apiClient.get('/me')
    await apiClient.get('/listings')

    expect(sent).toBeNull()
  })

  it('keeps tokens in memory only', async () => {
    issueToken('abc-secret')

    await apiClient.get('/me')

    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
    expect(stored).not.toContain('abc-secret')
  })
})

describe('newIdempotencyKey', () => {
  it('makes keys the server accepts, a new one each time', () => {
    const key = newIdempotencyKey()
    expect(key.length).toBeGreaterThanOrEqual(8)
    expect(key.length).toBeLessThanOrEqual(128)
    expect(newIdempotencyKey()).not.toBe(key)
  })
})
