import type { ApiMode } from '@/lib/api-mode'
import { apiMode } from '@/lib/env'

/**
 * Which parts of the app use the real API and which stay on the in-browser mock (the hybrid system; roadmap
 * "The hybrid system"). When the backend ships an area's endpoints, its phase flips `source` to 'live'.
 *
 * `production` is what a mock area does when the app runs in `live` mode:
 * - 'on': shown normally (every area the backend has marked ready)
 * - 'demo': shown, still on the mock, labelled as sample or on-this-device data
 * - 'hidden': its pages and entry points are hidden, because mock data there would mislead real members
 */
export type Area =
  | 'auth'
  | 'catalog'
  | 'discovery'
  | 'selling'
  | 'media'
  | 'offers'
  | 'transactions'
  | 'reviews'
  | 'reports'
  | 'saved'
  | 'feed'
  | 'messages'
  | 'notifications'
  | 'blocks'
  | 'appeals'
  | 'promotion'
  | 'ratings'
  | 'avatar'
  | 'myReports'
  | 'myReviews'
  | 'meetings'

type Source = 'live' | 'mock'
type AreaRule = { source: Source; production: 'on' | 'demo' | 'hidden' }

const hidden = { source: 'mock', production: 'hidden' } as const

export const AREAS: Record<Area, AreaRule> = {
  // Live: sign-in, sign-up, email codes, password reset and the account (Phase 1)
  auth: { source: 'live', production: 'on' },
  // Live: cities, areas and categories (Phase 1). Mock areas check IDs against it through mockCatalog()
  catalog: { source: 'live', production: 'on' },
  // Live: Home, Explore, search suggestions, listing pages and public profiles (Phase 2)
  discovery: { source: 'live', production: 'on' },
  // Live: My listings, the listing wizard and photo uploads (Phase 3)
  selling: { source: 'live', production: 'on' },
  media: { source: 'live', production: 'on' },
  // Live: the offers inbox, the thread, the composer and offer-only swap items (Phase 4)
  offers: { source: 'live', production: 'on' },
  // Live: deals (joined to their offers), posting and reading a deal's reviews, and reports (Phase 5)
  transactions: { source: 'live', production: 'on' },
  reviews: { source: 'live', production: 'on' },
  reports: { source: 'live', production: 'on' },
  // Live: saved, the feed, blocks and profile photos (Phase 7)
  saved: { source: 'live', production: 'on' },
  feed: { source: 'live', production: 'on' },
  // Live: conversations (one per offer) and notifications (Phase 6), with counts and preferences (Phase 7)
  messages: { source: 'live', production: 'on' },
  notifications: { source: 'live', production: 'on' },
  blocks: { source: 'live', production: 'on' },
  avatar: { source: 'live', production: 'on' },
  // Live: appeals, meeting arrangements on a deal, and My reviews (Phase 8)
  appeals: { source: 'live', production: 'on' },
  meetings: { source: 'live', production: 'on' },
  myReviews: { source: 'live', production: 'on' },
  // Wired to GET /reports (Phase 8), which answered 500 on staging on 2026-12-31: hidden until it works
  myReports: hidden,
  // Not on the server yet: hidden in production
  promotion: hidden,
  ratings: hidden,
}

let overrides: Partial<Record<Area, Source>> = {}
let modeOverride: ApiMode | null = null

const mode = (): ApiMode => modeOverride ?? apiMode

/** Where an area's requests go. In `mock` mode everything is mocked, mock sign-in included. */
export function areaSource(area: Area): Source {
  if (mode() === 'mock') return 'mock'
  return overrides[area] ?? AREAS[area].source
}

export function isAreaLive(area: Area): boolean {
  return areaSource(area) === 'live'
}

/** False only for a mock area marked hidden while the app runs against the real API in production. */
export function isAreaVisible(area: Area): boolean {
  return !(mode() === 'live' && areaSource(area) === 'mock' && AREAS[area].production === 'hidden')
}

/** A mock area shown in production as a labelled demo. */
export function isDemoArea(area: Area): boolean {
  return mode() === 'live' && areaSource(area) === 'mock' && AREAS[area].production === 'demo'
}

/**
 * Whether the in-browser mock answers this area's requests. In `live` mode that's only the labelled demo areas:
 * an area still marked mock but not yet live never falls back to mock data (or mock sign-in) in production.
 */
export function isAreaMocked(area: Area): boolean {
  if (mode() === 'live') return isDemoArea(area)
  return areaSource(area) === 'mock'
}

/** Whether the in-browser mock has anything to answer. */
export function needsMockWorker(): boolean {
  return (Object.keys(AREAS) as Area[]).some(isAreaMocked)
}

/** Tests only: flip areas without editing AREAS. */
export function setAreaOverrides(next: Partial<Record<Area, Source>>): void {
  overrides = { ...next }
}

/** Tests only: run as if built with this VITE_API_MODE. */
export function setApiModeOverride(next: ApiMode | null): void {
  modeOverride = next
}

export function resetAreaOverrides(): void {
  overrides = {}
  modeOverride = null
}
