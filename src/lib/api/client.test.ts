import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api/api-error'
import { apiClient } from '@/lib/api/client'
import { server } from '@/test/msw/server'
import { useApiStatus } from '@/stores/api-status'

const url = (path: string) => `${import.meta.env.VITE_API_BASE_URL}${path}`

describe('apiClient', () => {
  it('sends a request ID with every call', async () => {
    let requestId: string | null = null
    server.use(
      http.get(url('/ping'), ({ request }) => {
        requestId = request.headers.get('X-Request-ID')
        return HttpResponse.json({ ok: true })
      }),
    )

    await apiClient.get('/ping')

    expect(requestId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('normalises API errors into ApiError with the stable code', async () => {
    server.use(
      http.post(url('/offers/1/accept'), () =>
        HttpResponse.json({ code: 'ITEM_UNAVAILABLE', message: 'Item is reserved' }, { status: 409 }),
      ),
    )

    const error = await apiClient.post('/offers/1/accept').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ kind: 'http', status: 409, code: 'ITEM_UNAVAILABLE', isOutcomeUnknown: false })
  })

  it('treats server errors as an unknown outcome', async () => {
    server.use(http.post(url('/offers/1/accept'), () => new HttpResponse(null, { status: 500 })))

    const error = await apiClient.post('/offers/1/accept').catch((e: unknown) => e)

    expect(error).toMatchObject({ code: 'SERVER_ERROR', isOutcomeUnknown: true })

    server.use(http.post(url('/offers/1/accept'), () => new HttpResponse(null, { status: 503 })))
    const busy = await apiClient.post('/offers/1/accept').catch((e: unknown) => e)
    expect(busy).toMatchObject({ code: 'SERVICE_UNAVAILABLE', isOutcomeUnknown: true })
  })

  it('reads Retry-After on rate limiting', async () => {
    server.use(
      http.post(url('/auth/login'), () =>
        HttpResponse.json({ code: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': '60' } }),
      ),
    )

    const error = await apiClient.post('/auth/login').catch((e: unknown) => e)

    expect(error).toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 60 })
  })
})

describe('a server that’s briefly unavailable (503 while it wakes)', () => {
  afterEach(() => {
    vi.useRealTimers()
    useApiStatus.getState().setWaking(false)
  })

  /** Answers 503 `failures` times, then 200; counts the requests. */
  function flaky(method: 'get' | 'post', path: string, failures: number) {
    let calls = 0
    server.use(
      http[method](url(path), () => {
        calls += 1
        return calls <= failures
          ? HttpResponse.json(
              { code: 'SERVICE_UNAVAILABLE', message: 'A required service is temporarily unavailable.' },
              { status: 503 },
            )
          : HttpResponse.json({ success: true, data: { ok: true }, request_id: 'r' })
      }),
    )
    return () => calls
  }

  it('tries a read again, saying it’s connecting meanwhile, and gets through', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const calls = flaky('get', '/me', 2)

    const pending = apiClient.get('/me')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(useApiStatus.getState().waking).toBe(true)
    await vi.advanceTimersByTimeAsync(10_000)

    await expect(pending).resolves.toMatchObject({ status: 200 })
    expect(calls()).toBe(3)
    expect(useApiStatus.getState().waking).toBe(false)
  })

  it('gives up after three more tries, about 15 seconds, with the 503', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const calls = flaky('get', '/listings', 99)

    const pending = apiClient.get('/listings').catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(20_000)

    expect(await pending).toMatchObject({ code: 'SERVICE_UNAVAILABLE' })
    expect(calls()).toBe(4)
    expect(useApiStatus.getState().waking).toBe(false)
  })

  it('never repeats a write on its own', async () => {
    const calls = flaky('post', '/offers', 1)

    const error = await apiClient.post('/offers', {}).catch((e: unknown) => e)

    expect(error).toMatchObject({ code: 'SERVICE_UNAVAILABLE' })
    expect(calls()).toBe(1)
  })

  it('keeps the notice up while any read is still trying', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    flaky('get', '/me', 1)
    flaky('get', '/cities', 3)

    const quick = apiClient.get('/me')
    const slow = apiClient.get('/cities')
    await vi.advanceTimersByTimeAsync(3_000)
    await quick
    expect(useApiStatus.getState().waking).toBe(true)

    await vi.advanceTimersByTimeAsync(15_000)
    await slow
    expect(useApiStatus.getState().waking).toBe(false)
  })
})
