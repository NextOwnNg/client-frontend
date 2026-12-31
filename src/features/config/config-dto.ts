import type { RuntimeConfig, SocialChannel, SupportContacts } from '@/types/api'

/** What `GET /config` contributes to the runtime config. Its response isn't described in the OpenAPI document. */
export type ServerSettings = Pick<
  RuntimeConfig,
  'offerLifetimeHours' | 'quickSellOptionsHours' | 'reservationDays' | 'photoLimits' | 'support' | 'social'
> & { termsVersion?: string }

/** Used field by field when `/config` is missing, fails or sends something unexpected: the values staging sends. */
export const FALLBACK_LIMITS = {
  offerLifetimeHours: 72,
  quickSellOptionsHours: [24, 48, 72, 168],
  reservationDays: 7,
  photoLimits: { min: 1, max: 8 },
} satisfies Partial<RuntimeConfig>

const NETWORKS: readonly SocialChannel['network'][] = ['instagram', 'x', 'tiktok', 'facebook']

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined)
const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined

function support(value: unknown): SupportContacts {
  const raw = record(value)
  const email = text(raw.email)
  const phone = text(raw.phone)
  const whatsapp = text(raw.whatsapp)
  const hours = text(raw.hours)
  return { ...(email && { email }), ...(phone && { phone }), ...(whatsapp && { whatsapp }), ...(hours && { hours }) }
}

function social(value: unknown): SocialChannel[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    const raw = record(entry)
    const network = NETWORKS.find((n) => n === raw.network)
    const url = text(raw.url)
    const handle = text(raw.handle) ?? text(raw.label) ?? text(raw.name)
    return network && url && handle ? [{ network, handle, url }] : []
  })
}

function photoLimits(value: unknown): RuntimeConfig['photoLimits'] {
  const raw = record(value)
  const min = count(raw.min)
  const max = count(raw.max)
  return min !== undefined && max !== undefined && min <= max ? { min, max } : FALLBACK_LIMITS.photoLimits
}

/** Reads `GET /config` tolerantly; anything it can't read keeps today's value, and unset contacts stay hidden. */
export function toServerSettings(raw: unknown): ServerSettings {
  const dto = record(raw)
  const quickSell = Array.isArray(dto.quickSellOptionsHours) ? dto.quickSellOptionsHours.map(count) : []
  const termsVersion = text(dto.termsVersion)
  return {
    offerLifetimeHours: count(dto.offerLifetimeHours) ?? FALLBACK_LIMITS.offerLifetimeHours,
    quickSellOptionsHours:
      quickSell.length && quickSell.every((h) => h !== undefined) ? quickSell : FALLBACK_LIMITS.quickSellOptionsHours,
    reservationDays: count(dto.reservationLengthDays) ?? FALLBACK_LIMITS.reservationDays,
    photoLimits: photoLimits(dto.photoLimits),
    support: support(dto.support),
    social: social(dto.socialLinks),
    ...(termsVersion && { termsVersion }),
  }
}
