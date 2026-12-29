/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { resolveApiMode } from './src/lib/api-mode.ts'

/** Where /api/v1 is proxied in development. The session cookies need the browser to see one origin. */
const STAGING_API = 'https://nextown-server-60br.onrender.com'

/**
 * Wakes the API as `npm run dev` starts, so a host that sleeps when idle (staging on Render's free tier) is
 * usually up by the time the browser opens. The app keeps it awake from there (src/lib/api/keep-awake.ts).
 */
function wakeApi(target: string): Plugin {
  return {
    name: 'nextown:wake-api',
    apply: 'serve',
    configureServer(server) {
      server.httpServer?.once('listening', () => {
        const { logger } = server.config
        const started = Date.now()
        const seconds = () => ((Date.now() - started) / 1000).toFixed(1)
        logger.info(`  Waking the API at ${target}…`)
        fetch(`${target}/api/v1/health/ready`, { signal: AbortSignal.timeout(90_000) })
          .then((res) =>
            res.ok
              ? logger.info(`  API awake (${seconds()} s)`)
              : logger.warn(`  API answered ${res.status} after ${seconds()} s: it may still be starting`),
          )
          .catch(() => logger.warn(`  API didn't answer within ${seconds()} s: it may still be waking`))
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Production builds opt in to this check (Phase 6): they must never serve mock sign-in or mock data
  if (process.env.ENFORCE_LIVE_API === 'true' && resolveApiMode(env) !== 'live') {
    throw new Error('Production builds must use VITE_API_MODE=live')
  }
  const apiTarget = env.API_PROXY_TARGET || STAGING_API
  const keepAwake = env.VITE_API_KEEP_AWAKE === 'true' && resolveApiMode(env) !== 'mock' && !process.env.VITEST
  return {
    plugins: [react(), tailwindcss(), ...(keepAwake ? [wakeApi(apiTarget)] : [])],
    server: {
      proxy: {
        '/api/v1': {
          target: apiTarget,
          changeOrigin: true,
          secure: true,
          // Cookies come back for this dev origin (localhost), not the API's host
          cookieDomainRewrite: '',
        },
      },
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            // Every public page needs these on first load: one chunk compresses better than many small ones,
            // and it caches across deploys that only change app code (PRD §12 budget: 170 KB gz).
            groups: [
              {
                name: 'vendor',
                test: /node_modules[\\/](react|react-dom|scheduler|react-router|@tanstack|axios|react-helmet-async|react-fast-compare|invariant|shallowequal|zustand)[\\/]/,
              },
              {
                // App code every public page loads and later screens share (cards, status, prices): one chunk,
                // so new routes that reuse a piece don't split it into many small, poorly compressed files
                name: 'shared-ui',
                test: /src[\\/](components[\\/](ui[\\/](StatusBadge|ImageWithFade|Button|Spinner)|domain[\\/](Deadline|Price|TrustModule|Avatar))|lib[\\/](copy[\\/](status|labels|copy)|view-transition|time[\\/](time|server-clock)|money[\\/]money|cx|env|api-mode|features|api[\\/](client|api-error|error-checks|csrf|session-refresh|envelope))|stores[\\/](session|api-status)|hooks[\\/](useMediaQuery|useOnline)|components[\\/]brand[\\/]Logo|lib[\\/]network[\\/]save-data|features[\\/](listings[\\/](api|filters|listing-dto)|offers[\\/]use-composer-trail|saved[\\/]api|config[\\/](api|constants)|account[\\/](api|me-dto|challenge)))\.tsx?$|lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/](handshake|wifi-off|timer|circle-slash|image-off)\.mjs$/,
                includeDependenciesRecursively: false,
              },
              {
                // The listing page's sections live in separate files; one chunk keeps them compressing together
                name: 'listing-detail',
                test: /src[\\/]features[\\/]listings[\\/]components[\\/](ListingView|Gallery|ListingHeader|SellerCard|ConditionAndDefects|ListingBody|OfferActions|DetailSection|listing-styles)\.tsx?$/,
                includeDependenciesRecursively: false,
              },
              {
                // First-load icons that member screens use too: one chunk instead of a tiny file each
                name: 'shell-icons',
                test: /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/](map-pin|phone|star|circle-check|clock|pencil-line|eye)\.mjs$/,
                includeDependenciesRecursively: false,
              },
              {
                // The listing page's small icons, shared with member screens: one chunk instead of a file each
                name: 'detail-icons',
                test: /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/](flag|life-buoy|package-x|bookmark|chevron-left|chevron-right|arrow-left|search-x|expand|circle-alert|info)\.mjs$/,
                includeDependenciesRecursively: false,
              },
            ],
          },
        },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: true,
      env: { VITE_API_BASE_URL: '/api/v1', VITE_API_MODE: 'mock' },
      restoreMocks: true,
    },
  }
})
