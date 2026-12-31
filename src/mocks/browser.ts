import { setupWorker } from 'msw/browser'
import { mockHandlers } from '@/mocks/handlers'

/** The in-browser mock answers only the areas still on the mock; everything else goes to the real API. */
export const worker = setupWorker(...mockHandlers())
