import { describe, expect, it } from 'vitest'
import { canMessageAboutOffers, canOpenDeals } from '@/features/offers/offer-links'
import { setApiModeOverride, setAreaOverrides } from '@/lib/features'

describe('links from an offer into areas that may still be mock-only', () => {
  it('shows both in mock mode, where every area knows every offer', () => {
    expect(canMessageAboutOffers()).toBe(true)
    expect(canOpenDeals()).toBe(true)
  })

  it('hides both in hybrid while offers are live and messages and deals are mocked, which wouldn’t know the offer', () => {
    setApiModeOverride('hybrid')
    setAreaOverrides({ offers: 'live', transactions: 'mock', messages: 'mock' })

    expect(canMessageAboutOffers()).toBe(false)
    expect(canOpenDeals()).toBe(false)
  })

  it('shows both in hybrid while offers are still mocked', () => {
    setApiModeOverride('hybrid')
    setAreaOverrides({ offers: 'mock', transactions: 'mock', messages: 'mock' })

    expect(canMessageAboutOffers()).toBe(true)
    expect(canOpenDeals()).toBe(true)
  })

  it('in production, opens deals but never messages, which are hidden there', () => {
    setApiModeOverride('live')

    expect(canMessageAboutOffers()).toBe(false)
    expect(canOpenDeals()).toBe(true)
  })
})
