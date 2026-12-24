import { queryClient } from '@/app/query-client'
import { meKey } from '@/features/account/api'
import { isAreaMocked } from '@/lib/features'
import { authDb } from '@/mocks/db/auth'
import type { Me } from '@/types/api'

/**
 * Who the mock areas answer as. While sign-in is mocked, that's the mock account. Once sign-in is live it's
 * the real member from `GET /me` (the `me` query cache), so mock areas follow real sign-in, sign-out and
 * account switches. MSW handlers run in the page, so they can read the cache.
 */
export function mockViewer(): Me | null {
  if (isAreaMocked('auth')) return authDb.current()
  return queryClient.getQueryData<Me | null>(meKey) ?? null
}
