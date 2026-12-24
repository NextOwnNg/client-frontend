import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { needsMockWorker } from '@/lib/features'
import '@/styles/index.css'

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
