/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Ends in /api/v1; same-origin /api/v1 by default (proxied to the API). */
  readonly VITE_API_BASE_URL?: string
  /** mock | hybrid | live (src/lib/api-mode.ts). */
  readonly VITE_API_MODE?: string
  /** Older flag, read only when VITE_API_MODE is unset: true = mock. */
  readonly VITE_USE_MOCK_API?: string
  /** Absolute origin for canonical and og:url tags, e.g. https://www.nextown.ng */
  readonly VITE_SITE_ORIGIN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
