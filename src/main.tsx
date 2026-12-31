import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { apiBaseUrl } from '@/lib/env'
import { needsMockWorker } from '@/lib/features'
import '@/styles/index.css'

// Wakes a sleeping API host as the app opens and keeps it awake while the tab is open (development and previews).
// The flag is checked here so production builds, where it's off, leave the module out entirely.
if (import.meta.env.VITE_API_KEEP_AWAKE === 'true') {
  void import('@/lib/api/keep-awake').then(({ keepAwakeEnabled, startKeepAwake }) => {
    if (keepAwakeEnabled(import.meta.env)) startKeepAwake({ baseUrl: apiBaseUrl })
  })
}

/**
 * The in-browser mock API (fictional sample data). In `mock` mode it answers everything; in `hybrid` and `live`
 * it answers only the areas still on the mock (src/lib/features.ts) and lets the rest through to the real API.
 */
async function startMockApi() {
  if (!needsMockWorker()) return
  const { worker } = await import('@/mocks/browser')
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true })
}

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found')

void startMockApi().then(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
