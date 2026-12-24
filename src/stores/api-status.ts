import { create } from 'zustand'

/** Whether a read is retrying after a timeout: the API may be waking up from a cold start (roadmap fact 15). */
type ApiStatus = { waking: boolean; setWaking: (waking: boolean) => void }

export const useApiStatus = create<ApiStatus>()((set) => ({
  waking: false,
  setWaking: (waking) => set({ waking }),
}))
