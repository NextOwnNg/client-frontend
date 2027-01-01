import { useQuery } from '@tanstack/react-query'
import { toServerSettings } from '@/features/config/config-dto'
import { apiClient } from '@/lib/api/client'
import { unwrap, unwrapUnknown } from '@/lib/api/envelope'
import type {
  CitiesControllerListActiveResponse,
  PublicCategoriesControllerListResponse,
} from '@/lib/api/generated/types.gen'
import { isAreaMocked } from '@/lib/features'
import type { PromotionPackage, RuntimeConfig } from '@/types/api'

export const configQueryKey = ['config'] as const

/** Promotion prices exist only on the mock (the area is hidden in production), so production never loads them. */
async function promotionPackages(): Promise<PromotionPackage[]> {
  // Promotions attach to the mock's own listings: once selling is live, a real listing can't be promoted
  if (!isAreaMocked('promotion') || !isAreaMocked('selling')) return []
  return (await import('@/mocks/fixtures/config')).runtimeConfig.promotionPackages
}

/**
 * Cities, areas and categories (`GET /cities`, `GET /categories`) and the pilot settings (`GET /config`). Uses
 * `apiClient` and the generated types, not the SDK: the footer needs this on every page. A failed `/config` keeps
 * today's limits and hides the contacts, so the catalog still loads.
 */
export async function fetchRuntimeConfig(signal?: AbortSignal): Promise<RuntimeConfig> {
  const [cities, categories, settings, packages] = await Promise.all([
    apiClient.get<CitiesControllerListActiveResponse>('/cities', { signal }).then(unwrap),
    apiClient.get<PublicCategoriesControllerListResponse>('/categories', { signal }).then(unwrap),
    apiClient
      .get<unknown>('/config', { signal })
      .then((r) => toServerSettings(unwrapUnknown(r)))
      .catch(() => toServerSettings(null)),
    promotionPackages(),
  ])
  return {
    cities: cities.map((c) => ({ id: c.id, name: c.name })),
    areas: cities.flatMap((c) => c.areas.map((a) => ({ id: a.id, name: a.name, cityId: c.id }))),
    categories: categories.map((c) => ({ id: c.id, name: c.name, fields: c.fields })),
    ...settings,
    promotionPackages: packages,
  }
}

/** Pilot settings (areas, categories, limits) come from the API, never hard-coded (PRD §4.7). */
export function useRuntimeConfig() {
  return useQuery({
    queryKey: configQueryKey,
    queryFn: ({ signal }) => fetchRuntimeConfig(signal),
    staleTime: 10 * 60_000,
  })
}

/** The area choices for a picker. With more than one city, each area says its city: "Central Aba · Aba". */
export function areaOptions(
  config: RuntimeConfig | undefined,
  /** Only these cities' areas; empty or left out means every city. */
  cities: string[] = [],
): { value: string; label: string }[] {
  if (!config) return []
  const cityName = new Map(config.cities.map((c) => [c.id, c.name]))
  const several = config.cities.length > 1
  const areas = cities.length ? config.areas.filter((a) => cities.includes(a.cityId)) : config.areas
  return areas.map((a) => {
    const city = several ? cityName.get(a.cityId) : undefined
    return { value: a.id, label: city ? `${a.name} · ${city}` : a.name }
  })
}

/** The city an area is in, if known. */
export function cityOfArea(config: RuntimeConfig | undefined, areaId: string | null | undefined): string | undefined {
  const area = config?.areas.find((a) => a.id === areaId)
  return area && config?.cities.find((c) => c.id === area.cityId)?.name
}

/** The one pilot city's name, or undefined while there are several (copy then says "every area"). */
export function onlyCity(config: RuntimeConfig | undefined): string | undefined {
  return config?.cities.length === 1 ? config.cities[0]?.name : undefined
}

/** Every pilot city in words, "Aba, Umuahia and Port Harcourt", for copy like the footer's "Pilot in …". */
export function citiesText(config: RuntimeConfig | undefined): string | undefined {
  if (!config?.cities.length) return undefined
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(config.cities.map((c) => c.name))
}
