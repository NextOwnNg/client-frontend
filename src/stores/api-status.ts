import { create } from 'zustand'

/**
 * Whether the API may be waking from a cold start (roadmap fact 15): a read retrying after a timeout
 * (`waking`), or the app's first ping as it opens taking a while (`starting`, src/lib/api/keep-awake.ts).
 */
type ApiStatus = {
  waking: boolean
  starting: boolean
  setWaking: (waking: boolean) => void
  setStarting: (starting: boolean) => void
}

export const useApiStatus = create<ApiStatus>()((set) => ({
  waking: false,
  starting: false,
  setWaking: (waking) => set({ waking }),
  setStarting: (starting) => set({ starting }),
}))
