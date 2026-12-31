/**
 * How the client reaches its data. Pure and import-free, because vite.config.ts reads it too.
 * - `mock`: the in-browser mock API answers everything, mock sign-in included.
 * - `hybrid`: areas marked live go to the real API; the rest stay on the mock (src/lib/features.ts).
 * - `live`: the real API. Mock areas follow their production rule (shown as a labelled demo, or hidden).
 */
export type ApiMode = 'mock' | 'hybrid' | 'live'

const MODES: readonly ApiMode[] = ['mock', 'hybrid', 'live']

type ModeEnv = { VITE_API_MODE?: string; VITE_USE_MOCK_API?: string }

export function resolveApiMode(env: ModeEnv): ApiMode {
  const mode = env.VITE_API_MODE
  if (mode) {
    if ((MODES as readonly string[]).includes(mode)) return mode as ApiMode
    throw new Error(`VITE_API_MODE must be one of ${MODES.join(', ')} (got "${mode}")`)
  }
  // Deployments set up before the modes existed still use the old flag
  return env.VITE_USE_MOCK_API === 'true' ? 'mock' : 'live'
}

const PREFIX = /\/api\/v1\/?$/

/**
 * The origin the generated SDK calls, because the OpenAPI paths already start with /api/v1.
 * `'/api/v1'` (same-origin, through the proxy) gives `''`.
 */
export function originFromBaseUrl(baseUrl: string): string {
  if (!PREFIX.test(baseUrl)) throw new Error(`VITE_API_BASE_URL must end with /api/v1 (got "${baseUrl}")`)
  return baseUrl.replace(PREFIX, '')
}
