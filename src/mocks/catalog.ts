import { queryClient } from '@/app/query-client'
import { configQueryKey } from '@/features/config/api'
import { isAreaMocked } from '@/lib/features'
import { runtimeConfig } from '@/mocks/fixtures/config'
import type { RuntimeConfig } from '@/types/api'

/**
 * The categories, areas and limits the mock areas check against. While the catalog is mocked that's the
 * fixture. Once it's live, mock areas (selling, discovery) must accept the real IDs the screens offer, so it's
 * the live catalog the app loaded (the `config` query cache), with the fixture until that arrives.
 */
export function mockCatalog(): RuntimeConfig {
  if (isAreaMocked('catalog')) return runtimeConfig
  return queryClient.getQueryData<RuntimeConfig>(configQueryKey) ?? runtimeConfig
}
