import type { AxiosInstance } from 'axios'
import { getCsrf } from '@/lib/api/csrf'

let inFlight: Promise<void> | null = null

/**
 * Swaps the refresh cookie for a new session (roadmap fact 3). Only one runs at a time: requests that fail
 * while it runs wait for the same refresh, because reusing a spent refresh token revokes the whole family.
 * The refresh CSRF token is fetched first if a reload lost it. Rejects when the session can't be renewed.
 */
export function refreshSession(http: AxiosInstance): Promise<void> {
  inFlight ??= (async () => {
    try {
      if (!getCsrf().refresh) await http.get('/auth/refresh-csrf', { skipAuthRefresh: true })
      await http.post('/auth/refresh', undefined, {
        skipAuthRefresh: true,
        headers: { 'X-Refresh-CSRF-Token': getCsrf().refresh ?? '' },
      })
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}
