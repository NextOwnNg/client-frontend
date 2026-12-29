import { conditionLabel } from '@/lib/copy/status'
import { formatNaira } from '@/lib/money/money'
import type { ItemCondition, RuntimeConfig } from '@/types/api'

/** "For sale", "Open to swap" and "Quick Sell" widen each other; a listing matching any of them is shown. */
export type ModeFilter = 'CASH' | 'SWAP' | 'QUICK_SELL'

/** Explore and Home search state (PRD FE-EXP-01). Prices are whole naira; the API takes naira too. */
export type ListingFilters = {
  q?: string
  /** Category ids; several widen each other, and empty means every category. */
  categories: string[]
  /** City ids; several widen each other, and empty means every city. Offered only when there are several. */
  cities: string[]
  /** Area ids; several widen each other, and empty means the whole pilot city. */
  areas: string[]
  modes: ModeFilter[]
  priceMin?: number
  priceMax?: number
  conditions: ItemCondition[]
  sort: ListingSort
}

export type ListingSort = 'recent' | 'price_low' | 'price_high'

export type FilterIssue = 'min_gt_max'

export const defaultFilters: ListingFilters = {
  categories: [],
  cities: [],
  areas: [],
  modes: [],
  conditions: [],
  sort: 'recent',
}

export const sortLabels: Record<ListingSort, string> = {
  recent: 'Newest',
  price_low: 'Price: low to high',
  price_high: 'Price: high to low',
}

/** How the results count describes the order, e.g. "14 items · lowest price first". */
export const sortOrder: Record<ListingSort, string> = {
  recent: 'newest first',
  price_low: 'lowest price first',
  price_high: 'highest price first',
}

export const modeLabels: Record<ModeFilter, string> = {
  CASH: 'For sale',
  SWAP: 'Open to swap',
  QUICK_SELL: 'Quick Sell',
}

const modeSlugs: Record<ModeFilter, string> = { CASH: 'cash', SWAP: 'swap', QUICK_SELL: 'quick-sell' }
const sortSlugs: Record<ListingSort, string> = { recent: 'recent', price_low: 'price-low', price_high: 'price-high' }
const conditionSlugs: Record<ItemCondition, string> = {
  LIKE_NEW: 'like-new',
  GOOD: 'good',
  FAIR: 'fair',
  FOR_PARTS: 'for-parts',
}

function fromSlugs<T extends string>(value: string | null, slugs: Record<T, string>): T[] {
  const bySlug = new Map(Object.entries(slugs).map(([key, slug]) => [slug, key as T]))
  const out: T[] = []
  for (const part of (value ?? '').split(',')) {
    const key = bySlug.get(part.trim().toLowerCase())
    if (key && !out.includes(key)) out.push(key)
  }
  return out
}

function nairaParam(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined
}

export function validatePrice(min?: number, max?: number): FilterIssue | null {
  return min !== undefined && max !== undefined && min > max ? 'min_gt_max' : null
}

/** Swap-only listings have no asking price, so a price range can't apply to a swap-only search. */
export function priceDisabled(filters: ListingFilters): boolean {
  return filters.modes.length === 1 && filters.modes[0] === 'SWAP'
}

/**
 * Reads filters from the URL. Hand-edited or stale links never break the page: unknown values are dropped,
 * and an unknown category or area is dropped once the pilot config has loaded.
 */
export function parseFilters(
  params: URLSearchParams,
  config?: RuntimeConfig,
): { filters: ListingFilters; issues: FilterIssue[] } {
  const q = params.get('q')?.trim() || undefined
  // Comma lists, de-duplicated; once config has loaded, ids it doesn't know are dropped
  const ids = (value: string | null) => [
    ...new Set(
      (value ?? '')
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ]
  const categories = ids(params.get('category')).filter((id) => !config || config.categories.some((c) => c.id === id))
  const cities = ids(params.get('city')).filter((id) => !config || config.cities.some((c) => c.id === id))
  const areas = ids(params.get('area')).filter((id) => !config || config.areas.some((a) => a.id === id))

  const filters: ListingFilters = {
    q,
    categories,
    cities,
    areas,
    modes: fromSlugs(params.get('mode'), modeSlugs),
    priceMin: nairaParam(params.get('min')),
    priceMax: nairaParam(params.get('max')),
    conditions: fromSlugs(params.get('condition'), conditionSlugs),
    sort: fromSlugs(params.get('sort'), sortSlugs)[0] ?? 'recent',
  }
  const issue = validatePrice(filters.priceMin, filters.priceMax)
  return { filters, issues: issue ? [issue] : [] }
}

export function serializeFilters(filters: ListingFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.q) params.set('q', filters.q)
  if (filters.categories.length) params.set('category', filters.categories.join(','))
  if (filters.cities.length) params.set('city', filters.cities.join(','))
  if (filters.areas.length) params.set('area', filters.areas.join(','))
  if (filters.modes.length) params.set('mode', filters.modes.map((m) => modeSlugs[m]).join(','))
  if (filters.priceMin !== undefined) params.set('min', String(filters.priceMin))
  if (filters.priceMax !== undefined) params.set('max', String(filters.priceMax))
  if (filters.conditions.length) params.set('condition', filters.conditions.map((c) => conditionSlugs[c]).join(','))
  if (filters.sort !== 'recent') params.set('sort', sortSlugs[filters.sort])
  return params
}

/** API query for GET /listings. An invalid or inapplicable price range is left out rather than sent. */
export function toApiParams(filters: ListingFilters): Record<string, string | number> {
  const params: Record<string, string | number> = {}
  if (filters.q) params.q = filters.q
  if (filters.categories.length) params.category = filters.categories.join(',')
  if (filters.cities.length) params.city = filters.cities.join(',')
  if (filters.areas.length) params.area = filters.areas.join(',')
  if (filters.modes.length) params.mode = filters.modes.join(',')
  if (filters.conditions.length) params.condition = filters.conditions.join(',')
  if (!priceDisabled(filters) && !validatePrice(filters.priceMin, filters.priceMax)) {
    if (filters.priceMin !== undefined) params.price_min = filters.priceMin
    if (filters.priceMax !== undefined) params.price_max = filters.priceMax
  }
  params.sort = filters.sort
  return params
}

export type FilterChip = { key: string; label: string; remove: () => ListingFilters }

const naira = (amount: number) => formatNaira(amount * 100)

function priceLabel(min?: number, max?: number): string | null {
  if (min !== undefined && max !== undefined) return `${naira(min)} – ${naira(max)}`
  if (min !== undefined) return `From ${naira(min)}`
  if (max !== undefined) return `Up to ${naira(max)}`
  return null
}

/** Removable chips for every active filter, in the order the panel shows them. */
export function activeChips(filters: ListingFilters, config?: RuntimeConfig): FilterChip[] {
  const chips: FilterChip[] = []
  if (filters.q) chips.push({ key: 'q', label: `“${filters.q}”`, remove: () => ({ ...filters, q: undefined }) })
  for (const id of filters.categories) {
    chips.push({
      key: `category-${id}`,
      label: config?.categories.find((c) => c.id === id)?.name ?? id,
      remove: () => ({ ...filters, categories: filters.categories.filter((c) => c !== id) }),
    })
  }
  for (const id of filters.cities) {
    chips.push({
      key: `city-${id}`,
      label: config?.cities.find((c) => c.id === id)?.name ?? id,
      remove: () => ({ ...filters, cities: filters.cities.filter((c) => c !== id) }),
    })
  }
  for (const id of filters.areas) {
    chips.push({
      key: `area-${id}`,
      label: config?.areas.find((a) => a.id === id)?.name ?? id,
      remove: () => ({ ...filters, areas: filters.areas.filter((a) => a !== id) }),
    })
  }
  for (const mode of filters.modes) {
    chips.push({
      key: `mode-${mode}`,
      label: modeLabels[mode],
      remove: () => ({ ...filters, modes: filters.modes.filter((m) => m !== mode) }),
    })
  }
  const price = priceLabel(filters.priceMin, filters.priceMax)
  if (price)
    chips.push({ key: 'price', label: price, remove: () => ({ ...filters, priceMin: undefined, priceMax: undefined }) })
  for (const condition of filters.conditions) {
    chips.push({
      key: `condition-${condition}`,
      label: conditionLabel(condition),
      remove: () => ({ ...filters, conditions: filters.conditions.filter((c) => c !== condition) }),
    })
  }
  return chips
}

/** Number shown on the "Filters" button: everything set in the panel, but not the search text. */
export function countPanelFilters(filters: ListingFilters): number {
  return (
    filters.categories.length +
    filters.cities.length +
    filters.areas.length +
    filters.modes.length +
    (filters.priceMin !== undefined || filters.priceMax !== undefined ? 1 : 0) +
    filters.conditions.length
  )
}

/** Explore's canonical keeps only category and area (PRD §4.2), so filter permutations aren't indexed. */
export function canonicalSearch(filters: ListingFilters): string {
  const params = new URLSearchParams()
  if (filters.categories.length) params.set('category', filters.categories.join(','))
  if (filters.areas.length) params.set('area', filters.areas.join(','))
  const query = params.toString()
  return query ? `?${query}` : ''
}

/** The chosen areas in a few words: the one area's name, "2 areas", or `none` when every area is included. */
export function areaSummary(areaIds: string[], config: RuntimeConfig | undefined, none: string): string {
  if (areaIds.length > 1) return `${areaIds.length} areas`
  return config?.areas.find((a) => a.id === areaIds[0])?.name ?? none
}

/** Chooses cities; an area chosen in a city that's no longer chosen is dropped. No cities means every city. */
export function withCities(filters: ListingFilters, cities: string[], config?: RuntimeConfig): ListingFilters {
  const inChosen = (areaId: string) =>
    cities.length === 0 || cities.includes(config?.areas.find((a) => a.id === areaId)?.cityId ?? '')
  return { ...filters, cities, areas: filters.areas.filter(inChosen) }
}
