import { describe, expect, it } from 'vitest'
import { toServerSettings } from '@/features/config/config-dto'

/** What staging's `GET /config` returned on 2026-12-31. */
const staging = {
  termsVersion: '2026-10-pilot',
  offerLifetimeHours: 72,
  quickSellOptionsHours: [24, 48, 72, 168],
  reservationLengthDays: 7,
  photoLimits: { min: 1, max: 8 },
  support: { email: null, phone: null, whatsapp: null },
  socialLinks: [],
}

const fallback = {
  offerLifetimeHours: 72,
  quickSellOptionsHours: [24, 48, 72, 168],
  reservationDays: 7,
  photoLimits: { min: 1, max: 8 },
  support: {},
  social: [],
}

describe('toServerSettings', () => {
  it('reads staging’s settings, dropping contacts that are null', () => {
    expect(toServerSettings(staging)).toEqual({ ...fallback, termsVersion: '2026-10-pilot' })
  })

  it('takes the server’s values over the fallback', () => {
    expect(
      toServerSettings({
        ...staging,
        offerLifetimeHours: 48,
        quickSellOptionsHours: [24],
        reservationLengthDays: 3,
        photoLimits: { min: 2, max: 6 },
        support: { email: 'help@nextown.ng', phone: '+234 800 000 0001', whatsapp: '2348000000001' },
      }),
    ).toEqual({
      offerLifetimeHours: 48,
      quickSellOptionsHours: [24],
      reservationDays: 3,
      photoLimits: { min: 2, max: 6 },
      support: { email: 'help@nextown.ng', phone: '+234 800 000 0001', whatsapp: '2348000000001' },
      social: [],
      termsVersion: '2026-10-pilot',
    })
  })

  it('falls back field by field when the response is missing or odd', () => {
    expect(toServerSettings(null)).toEqual(fallback)
    expect(toServerSettings({ offerLifetimeHours: 'x', photoLimits: { min: 1 }, termsVersion: '' })).toEqual(fallback)
  })

  it('keeps only social links it can show', () => {
    const social = toServerSettings({
      socialLinks: [
        { network: 'instagram', handle: '@nextown', url: 'https://instagram.com/nextown' },
        { network: 'x', label: '@nextown', url: 'https://x.com/nextown' },
        { network: 'myspace', handle: '@nextown', url: 'https://myspace.com/nextown' },
        { network: 'tiktok', handle: '@nextown' },
      ],
    }).social

    expect(social).toEqual([
      { network: 'instagram', handle: '@nextown', url: 'https://instagram.com/nextown' },
      { network: 'x', handle: '@nextown', url: 'https://x.com/nextown' },
    ])
  })
})
