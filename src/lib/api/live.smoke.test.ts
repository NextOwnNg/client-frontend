import { http, passthrough } from 'msw'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { passwordResetRequestedSchema, sessionStartResponseSchema } from '@/lib/api/contract-gaps'
import { parseGap, unwrap, unwrapUnknown } from '@/lib/api/envelope'
import {
  authControllerCreateSession,
  authControllerRequestPasswordReset,
  citiesControllerListActive,
  client,
  publicCategoriesControllerList,
} from '@/lib/api/sdk'
import { server } from '@/test/msw/server'

/**
 * Reads real data from the staging API through the generated SDK. Skipped unless LIVE_API=1:
 *   LIVE_API=1 npx vitest run src/lib/api/live.smoke.test.ts
 * Node's HTTP adapter is used because jsdom would enforce CORS, which the API doesn't allow for other
 * origins (the browser app goes through the same-origin proxy instead).
 */
const STAGING = process.env.LIVE_API_ORIGIN ?? 'https://nextown-server-60br.onrender.com'

describe.skipIf(!process.env.LIVE_API)('staging API', () => {
  beforeAll(() => client.setConfig({ baseURL: STAGING, adapter: 'http', timeout: 90_000 }))
  // The suite's afterEach resets MSW handlers, so let every test's requests through again
  beforeEach(() => server.use(http.all('*', () => passthrough())))

  it('reads the pilot cities and the categories', async () => {
    const cities = unwrap(await citiesControllerListActive())
    expect(cities.map((c) => c.name)).toEqual(expect.arrayContaining(['Aba', 'Umuahia', 'Port Harcourt']))

    const categories = unwrap(await publicCategoriesControllerList())
    expect(categories.length).toBeGreaterThan(0)
    expect(categories[0]).toHaveProperty('fields')
  }, 120_000)

  // Creates one unverified throwaway account per run (client-check-smoke-*@example.com); nothing is emailed to
  // a real person. Sign-in is limited to 10 a minute, so this runs three auth calls at most.
  it('answers sign-up with an email challenge, as our contract-gaps schema expects', async () => {
    const email = `client-check-smoke-${Date.now()}@example.com`
    const res = await authControllerCreateSession({
      body: { email, password: 'Sturdy-pass-2026', createAccount: true },
    })
    const outcome = parseGap(sessionStartResponseSchema, unwrapUnknown(res), 'POST /auth/session')
    expect(outcome).toMatchObject({ next_step: 'verify_email', resendAfterSeconds: 60 })
  }, 120_000)

  it('answers an unknown email with ACCOUNT_NOT_FOUND on sign-in and a null token on reset', async () => {
    const email = `nobody-${Date.now()}@example.com`
    await expect(authControllerCreateSession({ body: { email, password: 'Sturdy-pass-2026' } })).rejects.toMatchObject({
      status: 401,
      code: 'ACCOUNT_NOT_FOUND',
    })

    const res = await authControllerRequestPasswordReset({ body: { email } })
    const sent = parseGap(passwordResetRequestedSchema, unwrapUnknown(res), 'POST /auth/password/reset/request')
    expect(sent).toMatchObject({ challengeToken: null, next_step: 'check_email' })
  }, 120_000)
})
