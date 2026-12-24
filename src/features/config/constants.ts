import type { RuntimeConfig, SocialChannel, SupportContacts } from '@/types/api'

/**
 * Settings the server doesn't send yet (it has no `/config`; roadmap Phase 1, item 8). They match what the
 * mock served, so screens behave the same. Move each to the server when it gains one.
 */
export const LOCAL_LIMITS = {
  offerLifetimeHours: 72,
  quickSellOptionsHours: [24, 48, 72, 168],
  reservationDays: 7,
  photoLimits: { min: 1, max: 8 },
} satisfies Partial<RuntimeConfig>

// MOCK contacts and channels: clearly fictional until operations confirms them (PRD D-06). The email uses the
// reserved .example domain and the links go to example.com, so nothing reaches a real inbox or account.
export const supportContacts: SupportContacts = {
  email: 'support@nextown.example',
  phone: '+234 000 000 0000',
  whatsapp: '2340000000000',
  hours: 'Mon to Sat, 9am to 6pm WAT',
}

export const socialChannels: SocialChannel[] = [
  { network: 'instagram', handle: '@nextown', url: 'https://example.com/nextown/instagram' },
  { network: 'x', handle: '@nextown', url: 'https://example.com/nextown/x' },
  { network: 'tiktok', handle: '@nextown', url: 'https://example.com/nextown/tiktok' },
  { network: 'facebook', handle: 'NextOwn', url: 'https://example.com/nextown/facebook' },
]
