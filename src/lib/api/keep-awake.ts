import { resolveApiMode } from '@/lib/api-mode'
import { useApiStatus } from '@/stores/api-status'



const INTERVAL_MS = 10 * 60_000
const SLOW_MS = 3_000

/** On only where asked for (`VITE_API_KEEP_AWAKE=true`: development and previews), and never with the mock API. */
export function keepAwakeEnabled(env: Record<string, string | undefined>): boolean {
  return env.VITE_API_KEEP_AWAKE === 'true' && resolveApiMode(env) !== 'mock'
}

type Options = {
  baseUrl: string
  fetch?: typeof fetch
  doc?: Document
  intervalMs?: number
  slowMs?: number
}

/** Starts the pings; returns a function that stops them. */
export function startKeepAwake({
  baseUrl,
  fetch: fetchFn = (...args) => fetch(...args),
  doc = document,
  intervalMs = INTERVAL_MS,
  slowMs = SLOW_MS,
}: Options): () => void {
  let lastPing = Date.now()

  const ping = (path: string) => {
    lastPing = Date.now()
    return fetchFn(`${baseUrl}${path}`, { credentials: 'omit', cache: 'no-store' }).catch(() => undefined)
  }

  const slow = setTimeout(() => useApiStatus.getState().setStarting(true), slowMs)
  void ping('/health/ready').finally(() => {
    clearTimeout(slow)
    useApiStatus.getState().setStarting(false)
  })

  // A tick soon after the ping on coming back to the tab is skipped, so two pings don't land close together
  const timer = setInterval(() => {
    if (doc.visibilityState === 'visible' && Date.now() - lastPing >= intervalMs / 2) void ping('/health')
  }, intervalMs)

  const onVisibility = () => {
    if (doc.visibilityState === 'visible' && Date.now() - lastPing >= intervalMs) void ping('/health')
  }
  doc.addEventListener('visibilitychange', onVisibility)

  return () => {
    clearTimeout(slow)
    clearInterval(timer)
    doc.removeEventListener('visibilitychange', onVisibility)
  }
}
