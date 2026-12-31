/**
 * The CSRF tokens the API hands out in response headers (roadmap fact 3). Kept in memory only, never in any
 * browser storage: after a reload they're gone, and `GET /me` (session) or `GET /auth/refresh-csrf`
 * (refresh) hands them out again.
 */
const tokens: { session: string | null; refresh: string | null } = { session: null, refresh: null }

export function getCsrf(): { session: string | null; refresh: string | null } {
  return { ...tokens }
}

/** Reads `X-CSRF-Token` and `X-Refresh-CSRF-Token` from any response's headers, whatever their case. */
export function captureCsrf(headers: Record<string, unknown> | undefined): void {
  if (!headers) return
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value !== 'string' || !value) continue
    const key = name.toLowerCase()
    if (key === 'x-csrf-token') tokens.session = value
    else if (key === 'x-refresh-csrf-token') tokens.refresh = value
  }
}

export function clearCsrf(): void {
  tokens.session = null
  tokens.refresh = null
}
