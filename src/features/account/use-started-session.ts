import { toast } from '@heroui/react'
import { useNavigate } from 'react-router'
import type { SessionStart } from '@/features/account/auth-api'
import { useChallengeStore } from '@/features/account/challenge'
import { onboardingPath, verifyPath } from '@/lib/auth/next'

/** `/verify`'s router state. The challenge token stays in the in-memory challenge store, never here. */
export type VerifyState = { email: string; from: 'login' | 'signup' }

/**
 * Where a sign-in or sign-up goes next: a session goes to onboarding or `next`; an emailed code goes to
 * `/verify`, with its token kept in memory only.
 */
export function useStartedSession(next: string) {
  const navigate = useNavigate()
  const setChallenge = useChallengeStore((s) => s.set)
  return (email: string, result: SessionStart, from: VerifyState['from']) => {
    if (result.kind === 'verify') {
      setChallenge({
        purpose: 'verify',
        email,
        token: result.token,
        resendAt: Date.now() + result.resendAfterSeconds * 1000,
      })
      const state: VerifyState = { email, from }
      void navigate(verifyPath(next), { state })
      return
    }
    if (result.nextStep === 'complete_profile' || !result.me.onboarded) {
      void navigate(onboardingPath(next), { replace: true })
      return
    }
    toast.success('Welcome back.')
    void navigate(next, { replace: true })
  }
}
