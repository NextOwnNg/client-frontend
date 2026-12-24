import { create } from 'zustand'

/** Which emailed-code step a token belongs to. */
export type ChallengePurpose = 'verify' | 'reset'

/**
 * An emailed-code step in progress. The token is the server's `challengeToken`; it's null after a password
 * reset request for an email without an account, so that screen looks the same (roadmap fact 5).
 */
export type Challenge = { purpose: ChallengePurpose; email: string; token: string | null; resendAt: number }

type ChallengeState = {
  challenge: Challenge | null
  set: (challenge: Challenge) => void
  /** A resend: password reset hands out a new token; email verification keeps the old one. */
  setToken: (token: string | null, resendAt: number) => void
  /** The token for this step and email, if it's still in memory (a reload loses it). */
  tokenFor: (purpose: ChallengePurpose, email: string) => string | null | undefined
  clear: () => void
}

/**
 * Memory only, on purpose: challenge tokens never go to browser storage or router history (global constraint).
 * A reload forgets the token, and the code screens offer "Send a new code" instead.
 */
export const useChallengeStore = create<ChallengeState>()((set, get) => ({
  challenge: null,
  set: (challenge) => set({ challenge }),
  setToken: (token, resendAt) => set((s) => (s.challenge ? { challenge: { ...s.challenge, token, resendAt } } : s)),
  tokenFor: (purpose, email) => {
    const c = get().challenge
    return c && c.purpose === purpose && c.email === email ? c.token : undefined
  },
  clear: () => set({ challenge: null }),
}))

/**
 * The wait before "Send a new code". The server says 0 for an email without an account; using the usual
 * minute keeps both screens identical (roadmap fact 5).
 */
export const RESET_RESEND_SECONDS = 60

/** Starts the reset step in memory: the token (null for an email without an account) and the resend wait. */
export function resetChallenge(email: string, sent: { token: string | null; resendAfterSeconds: number }): Challenge {
  const wait = sent.resendAfterSeconds || RESET_RESEND_SECONDS
  return { purpose: 'reset', email, token: sent.token, resendAt: Date.now() + wait * 1000 }
}
