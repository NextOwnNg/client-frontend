import { http, passthrough } from 'msw'
import { beforeAll, describe, expect, it } from 'vitest'
import { unwrap } from '@/lib/api/envelope'
import { publicCategoriesControllerList, citiesControllerListActive, client } from '@/lib/api/sdk'
import { server } from '@/test/msw/server'

/**
 * Reads real data from the staging API through the generated SDK. Skipped unless LIVE_API=1:
 *   LIVE_API=1 npx vitest run src/lib/api/live.smoke.test.ts
 * Node's HTTP adapter is used because jsdom would enforce CORS, which the API doesn't allow for other
 * origins (the browser app goes through the same-origin proxy instead).
 */
const STAGING = process.env.LIVE_API_ORIGIN ?? 'https://nextown-server-60br.onrender.com'

describe.skipIf(!process.env.LIVE_API)('staging API', () => {
  beforeAll(() => {
    server.use(http.all('*', () => passthrough()))
    client.setConfig({ baseURL: STAGING, adapter: 'http', timeout: 90_000 })
  })

  it('reads the pilot cities and the categories', async () => {
    const cities = unwrap(await citiesControllerListActive())
    expect(cities.map((c) => c.name)).toEqual(expect.arrayContaining(['Aba', 'Umuahia', 'Port Harcourt']))

    const categories = unwrap(await publicCategoriesControllerList())
    expect(categories.length).toBeGreaterThan(0)
    expect(categories[0]).toHaveProperty('fields')
  }, 120_000)
})
