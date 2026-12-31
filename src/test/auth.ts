import { screen } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { useChallengeStore } from '@/features/account/challenge'
import { apiClient } from '@/lib/api/client'
import { SAMPLE_CODE, SAMPLE_MEMBER_EMAIL, SAMPLE_PASSWORD } from '@/mocks/db/auth'

/** Creates and signs in a brand-new account through the mock API, as the sign-up and code pages would. */
export async function signInNewMember(email = 'ada@example.com') {
  const { data } = await apiClient.post<{ data: { challengeToken: string } }>('/auth/session', {
    email,
    password: 'correct horse',
    createAccount: true,
  })
  await apiClient.post('/auth/email-verification/verify', {
    challengeToken: data.data.challengeToken,
    code: SAMPLE_CODE,
  })
}

/** Fills in the sign-in page as the sample member and submits it. */
export async function signInWithForm(user: Pick<UserEvent, 'type' | 'click'> = userEvent) {
  await user.type(await screen.findByRole('textbox', { name: 'Email' }), SAMPLE_MEMBER_EMAIL)
  await user.type(screen.getByLabelText('Password'), SAMPLE_PASSWORD)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

/**
 * Starts a new account's email code step through the mock API and keeps its token in the challenge store,
 * as the sign-up page does. Returns the token.
 */
export async function startEmailChallenge(email = 'ada@example.com', { resendInMs = 60_000 } = {}) {
  const { data } = await apiClient.post<{ data: { challengeToken: string } }>('/auth/session', {
    email,
    password: 'correct horse',
    createAccount: true,
  })
  const token = data.data.challengeToken
  useChallengeStore.getState().set({ purpose: 'verify', email, token, resendAt: Date.now() + resendInMs })
  return token
}
