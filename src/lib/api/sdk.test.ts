import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { citiesControllerListActive } from '@/lib/api/sdk'
import { server } from '@/test/msw/server'

const city = { id: 'c1', name: 'Aba', slug: 'aba', areas: [] }

describe('generated SDK', () => {
  it('calls the API through the shared interceptors', async () => {
    let requestId: string | null = null
    server.use(
      http.get('*/api/v1/cities', ({ request }) => {
        requestId = request.headers.get('X-Request-ID')
        return HttpResponse.json({ success: true, data: [city], request_id: 'r' })
      }),
    )

    const res = await citiesControllerListActive()

    expect(res.data?.data[0]?.name).toBe('Aba')
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('SDK failures reject with ApiError', async () => {
    server.use(
      http.get('*/api/v1/cities', () =>
        HttpResponse.json({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Key reused' }, { status: 409 }),
      ),
    )

    await expect(citiesControllerListActive()).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      code: 'IDEMPOTENCY_KEY_REUSED',
    })
  })
})
