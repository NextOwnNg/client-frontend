import type { CreateClientConfig } from '@/lib/api/generated/client.gen'
import { apiOrigin } from '@/lib/env'

/**
 * The generated client's starting configuration (wired in through openapi-ts.config.ts). The SDK's paths
 * already start with /api/v1, so its base URL is the origin. `throwOnError` makes failures reject, so every
 * call fails the same way `apiClient` calls do: with an ApiError.
 */
export const createClientConfig: CreateClientConfig = (config) => ({
  ...config,
  baseURL: apiOrigin,
  withCredentials: true,
  timeout: 15_000,
  headers: { Accept: 'application/json' },
  throwOnError: true,
})
