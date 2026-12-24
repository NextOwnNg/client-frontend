import { originFromBaseUrl, resolveApiMode, type ApiMode } from '@/lib/api-mode'

/**
 * Build-time settings, read once. Set them per environment (.env.development locally, the Vercel project's
 * Environment Variables for deployments). Everything prefixed VITE_ ships in the bundle: never put secrets here.
 */

/** Where the API lives, ending in /api/v1. Same-origin by default: the Vite or Vercel proxy forwards it. */
export const apiBaseUrl: string = import.meta.env.VITE_API_BASE_URL || '/api/v1'

/** The origin the generated SDK calls (its paths already start with /api/v1). `''` means same-origin. */
export const apiOrigin: string = originFromBaseUrl(apiBaseUrl)

/** `mock`, `hybrid` or `live` (see src/lib/api-mode.ts). */
export const apiMode: ApiMode = resolveApiMode(import.meta.env)

/** Whether the in-browser mock API runs at all. Which areas it answers is decided in src/lib/features.ts. */
export const useMockApi: boolean = apiMode !== 'live'
