import axios, { isAxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios'
import { toApiError } from '@/lib/api/api-error'
import { captureCsrf, clearCsrf, getCsrf } from '@/lib/api/csrf'
import { refreshSession } from '@/lib/api/session-refresh'
import { isAreaLive } from '@/lib/features'
import { useApiStatus } from '@/stores/api-status'
import { recordServerDate } from '@/lib/time/server-clock'
import { apiBaseUrl } from '@/lib/env'

/**
 * The Axios instance for hand-written API calls (PRD §4.4). Components never call it directly: they use
 * TanStack Query hooks in features/<domain>/api. The generated SDK (src/lib/api/sdk.ts) has its own instance,
 * because its paths already carry /api/v1, and both share `installInterceptors`.
 */
export const apiClient = axios.create({
  baseURL: apiBaseUrl,
  withCredentials: true, // HttpOnly session cookie; no tokens in JS
  timeout: 15_000,
  headers: { Accept: 'application/json' },
})

let authExpiredHandler: (() => void) | null = null

/**
 * Called when a member request comes back 401: the session ended on the server (PRD §4.4). The session check
 * itself (`GET /me`) and the sign-in endpoints answer 401 as a normal "signed out", so they don't count.
 */
export function onAuthExpired(handler: () => void) {
  authExpiredHandler = handler
  return () => {
    if (authExpiredHandler === handler) authExpiredHandler = null
  }
}

/** The request's path after the base URL, without the /api/v1 prefix the SDK's paths carry. */
const pathOf = (config?: InternalAxiosRequestConfig) => (config?.url ?? '').replace(/^\/api\/v1(?=\/)/, '')

const isSessionProbe = (config?: InternalAxiosRequestConfig) => {
  const path = pathOf(config)
  return path.startsWith('/auth/') || (path === '/me' && config?.method === 'get')
}

const WRITES = new Set(['post', 'patch', 'put', 'delete'])

/** How long a read waits on its second try: a cold start on the API's host can take tens of seconds. */
const WAKE_TIMEOUT_MS = 45_000

/**
 * Waits before each new try of a read answered 503: while the host wakes, the server can answer before what it
 * depends on (the database, sessions) is ready. Three more tries over about 15 seconds.
 */
const UNAVAILABLE_RETRY_MS = [2_000, 4_000, 8_000]

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * The "Connecting to NextOwn…" notice, counted: it stays up while any read is still waiting on a waking
 * server, not just until the first one finishes.
 */
let wakingReads = 0
async function whileWaking<T>(work: () => Promise<T>): Promise<T> {
  wakingReads += 1
  useApiStatus.getState().setWaking(true)
  try {
    return await work()
  } finally {
    wakingReads -= 1
    if (wakingReads === 0) useApiStatus.getState().setWaking(false)
  }
}

/** The request ID, CSRF, server-clock, error and session-expiry handling every API instance shares. */
export function installInterceptors(instance: AxiosInstance) {
  instance.interceptors.request.use((config) => {
    config.headers.set('X-Request-ID', crypto.randomUUID())
    // Every write echoes the session CSRF token; reads never carry it
    const { session } = getCsrf()
    config._hadCsrf = Boolean(session)
    if (session && isWrite(config) && !config.headers.has('X-CSRF-Token')) {
      config.headers.set('X-CSRF-Token', session)
    }
    return config
  })

  instance.interceptors.response.use(
    (response) => {
      recordServerDate(response.headers['date'] as string | undefined)
      captureCsrf(response.headers)
      return response
    },
    async (error: unknown) => {
      if (isAxiosError(error)) captureCsrf(error.response?.headers)
      const apiError = toApiError(error)
      const config = isAxiosError(error) ? error.config : undefined
      const authLive = isAreaLive('auth')

      // A read that timed out may have hit a sleeping server: wait longer once. Writes never repeat on their own
      if (config && apiError.kind === 'timeout' && !isWrite(config) && !config._wakeRetried) {
        config._wakeRetried = true
        config.timeout = WAKE_TIMEOUT_MS
        return whileWaking(() => instance.request(config))
      }

      // A read answered 503 may have hit a server still waking up: try again a little later, a few times
      const unavailableTries = config?._unavailableTries ?? 0
      if (config && apiError.status === 503 && !isWrite(config) && unavailableTries < UNAVAILABLE_RETRY_MS.length) {
        config._unavailableTries = unavailableTries + 1
        return whileWaking(async () => {
          await wait(UNAVAILABLE_RETRY_MS[unavailableTries]!)
          return instance.request(config)
        })
      }

      // Once per request, and only against the real API: the mock's 401 and 403 mean what they say
      if (config && authLive && !config._retried && !config.skipAuthRefresh) {
        // A reload emptied the CSRF memory: GET /me hands the token out again, then the write goes once more
        if (apiError.status === 403 && isWrite(config) && !config._hadCsrf) {
          config._retried = true
          try {
            await apiClient.get('/me', { skipAuthRefresh: true })
          } catch (meError) {
            // No session behind it either: show the sign-in prompt, and report the write as refused
            if (toApiError(meError).status === 401) authExpiredHandler?.()
            return Promise.reject(apiError)
          }
          return instance.request(withFreshCsrf(config))
        }
        // The session ran out: renew it once, then repeat the request
        if (apiError.status === 401 && !isSessionProbe(config)) {
          config._retried = true
          try {
            await refreshSession(apiClient)
          } catch {
            clearCsrf()
            authExpiredHandler?.()
            return Promise.reject(apiError)
          }
          return instance.request(withFreshCsrf(config))
        }
      }

      if (apiError.status === 401 && !isSessionProbe(config)) authExpiredHandler?.()
      return Promise.reject(apiError)
    },
  )
}

const isWrite = (config: InternalAxiosRequestConfig) => WRITES.has((config.method ?? 'get').toLowerCase())

/** The repeat carries whatever token is current now, not the one the first attempt had. */
function withFreshCsrf(config: InternalAxiosRequestConfig) {
  config.headers.delete('X-CSRF-Token')
  return config
}

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Set on the one repeat after a refresh or CSRF recovery, so a request is never retried twice. */
    _retried?: boolean
    /** Set on the one longer repeat of a read that timed out. */
    _wakeRetried?: boolean
    /** How many times a read answered 503 has been tried again. */
    _unavailableTries?: number
    /** Whether a session CSRF token was held when the request left. */
    _hadCsrf?: boolean
    /** The refresh and recovery calls themselves: never trigger another refresh. */
    skipAuthRefresh?: boolean
  }
}

installInterceptors(apiClient)

/** Header for transaction-changing writes. Create the key once per user intent and reuse it on retries (PRD §7.4). */
export function idempotencyHeaders(idempotencyKey: string) {
  return { 'Idempotency-Key': idempotencyKey }
}

/** A fresh key for one user action (the API accepts 8–128 characters). */
export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}
