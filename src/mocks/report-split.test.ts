import { isPassthroughResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetAreaOverrides, setApiModeOverride, setAreaOverrides } from '@/lib/features'
import { areaOf } from '@/mocks/areas'
import { authDb, SAMPLE_MEMBER_EMAIL, SAMPLE_PASSWORD } from '@/mocks/db/auth'
import { mockHandlers } from '@/mocks/handlers'
import { reportsSplitHandler } from '@/mocks/handlers/trust'

/** What the split handler does with a report: its response, or null when it lets the normal handlers decide. */
async function send(body: Record<string, unknown>) {
  const request = new Request(new URL('/api/v1/reports', location.href), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = await reportsSplitHandler.run({ request, requestId: crypto.randomUUID() })
  return result?.response ?? null
}

beforeEach(() => {
  setApiModeOverride('hybrid')
  authDb.signIn(SAMPLE_MEMBER_EMAIL, SAMPLE_PASSWORD)
})
afterEach(() => resetAreaOverrides())

describe('reports split by target', () => {
  it('sends listing reports to the server once reports are live', async () => {
    setAreaOverrides({ reports: 'live' })

    const response = await send({ targetType: 'listing', targetId: 'l1', reasonCode: 'SCAM_OR_FRAUD' })

    expect(response && isPassthroughResponse(response)).toBe(true)
  })

  it('keeps feed-post reports on the mock while the feed is mocked', async () => {
    setAreaOverrides({ reports: 'live' })

    const response = await send({ targetType: 'feed', targetId: 'missing-post', reasonCode: 'SPAM' })

    expect(response).not.toBeNull()
    expect(response && isPassthroughResponse(response)).toBe(false)
  })

  it('leaves everything to the mock report handler while reports are mocked', async () => {
    setAreaOverrides({ reports: 'mock' })
    expect(await send({ targetType: 'listing', targetId: 'l1', reasonCode: 'SCAM_OR_FRAUD' })).toBeNull()
  })

  it('belongs to the feed area, so it runs whenever the feed is mocked', () => {
    expect(areaOf(reportsSplitHandler)).toBe('feed')
    setAreaOverrides({ reports: 'live', feed: 'mock' })
    expect(mockHandlers()).toContain(reportsSplitHandler)
  })
})
