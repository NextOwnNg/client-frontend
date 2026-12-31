import { installInterceptors } from '@/lib/api/client'
import { client } from '@/lib/api/generated/client.gen'

/**
 * The generated NextOwn SDK, with the same interceptors as `apiClient` (request IDs, errors as ApiError,
 * session expiry). Feature hooks import SDK functions from here, never from `generated/` directly.
 * Keep this module off first-load paths: it pulls in the whole generated client.
 */
installInterceptors(client.instance)

export { client }
export * from '@/lib/api/generated/sdk.gen'
export type * from '@/lib/api/generated/types.gen'
