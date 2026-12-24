import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { useChallengeStore } from '@/features/account/challenge'
import { apiClient } from '@/lib/api/client'
import { mockAuth, SAMPLE_CODE, SAMPLE_MEMBER_EMAIL } from '@/mocks/db/auth'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'

const API = import.meta.env.VITE_API_BASE_URL

const memberDto = {
  id: 'u-tolu',
  email: SAMPLE_MEMBER_EMAIL,
  displayName: 'Tolu A.',
  areaId: null,
  interests: [],
  phoneLast4: null,
  onboarded: true,
  restricted: false,
  marketingOptIn: false,
  reviewCount: 0,
  memberSince: '2026-03-12T09:00:00.000Z',
  deletionRequestedAt: null,
}

/** Counts requests to a path from now on. */
function countRequests(pathname: string) {
  let count = 0
  server.events.on('request:start', ({ request }) => {
    if (new URL(request.url).pathname.endsWith(pathname)) count++
  })
  return () => count
}

async function fillReset(code: string) {
  await userEvent.type(screen.getByRole('textbox', { name: '6-digit code' }), code)
  await userEvent.type(screen.getByLabelText('New password'), 'a new password')
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
}

afterEach(() => server.events.removeAllListeners())

const path = (router: { state: { location: { pathname: string; search: string } } }) =>
  router.state.location.pathname + router.state.location.search

async function askForCode(email: string) {
  const utils = renderWithProviders(routes, { initialPath: '/forgot-password?next=%2Fme' })
  await userEvent.type(await screen.findByRole('textbox', { name: 'Email' }), email)
  await userEvent.click(screen.getByRole('button', { name: 'Send code' }))
  await screen.findByRole('heading', { level: 1, name: 'Choose a new password' })
  return utils
}

describe('Forgot password', () => {
  it('reaches the reset step from sign in, carrying the typed email', async () => {
    renderWithProviders(routes, { initialPath: '/login?next=%2Fme' })

    await userEvent.type(await screen.findByRole('textbox', { name: 'Email' }), 'ada@example.com')
    await userEvent.click(screen.getByRole('link', { name: 'Forgot password?' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Reset your password' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveValue('ada@example.com')
  })

  it('answers the same way whether or not the email has an account', async () => {
    const { router } = await askForCode('nobody@example.com')

    expect(screen.getByText(/has an account, we sent it a 6-digit code/)).toBeInTheDocument()
    expect(path(router)).toBe('/reset-password?next=%2Fme')
  })

  it('needs the code and a new password of at least 8 characters', async () => {
    await askForCode(SAMPLE_MEMBER_EMAIL)

    await userEvent.type(screen.getByLabelText('New password'), 'short')
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }))

    expect(screen.getByText('Enter all 6 digits.')).toBeInTheDocument()
    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument()
  })

  it('says when the code doesn’t work', async () => {
    await askForCode(SAMPLE_MEMBER_EMAIL)

    await fillReset('000000')

    expect(
      await screen.findByText('That code doesn’t work. Check the latest email, or send a new code.'),
    ).toBeInTheDocument()
  })

  it('for an email without an account, looks the same and says the code doesn’t work, without asking the server', async () => {
    const completes = countRequests('/auth/password/reset/complete')
    await askForCode('nobody@example.com')

    await fillReset(SAMPLE_CODE)

    expect(
      await screen.findByText('That code doesn’t work. Check the latest email, or send a new code.'),
    ).toBeInTheDocument()
    expect(completes()).toBe(0)
  })

  it('uses the new token after sending a new code', async () => {
    const sent: unknown[] = []
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/auth/password/reset/complete')) {
        void request
          .clone()
          .json()
          .then((body: { challengeToken?: string }) => sent.push(body.challengeToken))
      }
    })
    await askForCode(SAMPLE_MEMBER_EMAIL)
    const first = useChallengeStore.getState().challenge?.token
    useChallengeStore.getState().setToken(first ?? null, 0)
    mockAuth.clearCooldowns()

    await userEvent.click(await screen.findByRole('button', { name: 'Send a new code' }))
    expect(await screen.findByText('We sent a new code.')).toBeInTheDocument()
    const second = useChallengeStore.getState().challenge?.token
    expect(second).not.toBe(first)

    await fillReset(SAMPLE_CODE)
    await waitFor(() => expect(sent).toEqual([second]))
  })

  it('changes the password, then asks the member to sign in with it, email filled in', async () => {
    const { router } = await askForCode(SAMPLE_MEMBER_EMAIL)

    await fillReset(SAMPLE_CODE)

    await waitFor(() => expect(path(router)).toBe('/login?next=%2Fme'))
    expect(await screen.findByText('Password changed')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveValue(SAMPLE_MEMBER_EMAIL)
    expect(useChallengeStore.getState().challenge).toBeNull()

    // The old password no longer works; the new one does
    await expect(
      apiClient.post('/auth/session', { email: SAMPLE_MEMBER_EMAIL, password: 'nextown-pilot' }),
    ).rejects.toMatchObject({ code: 'AUTH_REQUIRED' })
    await apiClient.post('/auth/session', { email: SAMPLE_MEMBER_EMAIL, password: 'a new password' })
  })

  it('signs the member in and lands on next when the server starts a session', async () => {
    server.use(
      http.post(`${API}/auth/password/reset/complete`, () =>
        HttpResponse.json({
          success: true,
          data: { user: { ...memberDto, onboarded: true }, isNew: false, next_step: 'ready' },
          request_id: 'r',
        }),
      ),
    )
    const { router } = await askForCode(SAMPLE_MEMBER_EMAIL)

    await fillReset(SAMPLE_CODE)

    await waitFor(() => expect(path(router)).toBe('/me'))
  })

  it('after a reload, offers a new code instead of a form that can’t work', async () => {
    renderWithProviders(routes, {
      initialPath: { pathname: '/reset-password', search: '?next=%2Fme', state: { email: SAMPLE_MEMBER_EMAIL } },
    })

    expect(await screen.findByRole('heading', { level: 1, name: 'Reset your password' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '6-digit code' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Send a new code' }))

    expect(await screen.findByRole('textbox', { name: '6-digit code' })).toBeInTheDocument()
  })

  it('sends someone without an email in progress back to Forgot password', async () => {
    const { router } = renderWithProviders(routes, { initialPath: '/reset-password?next=%2Fme' })

    await waitFor(() => expect(path(router)).toBe('/forgot-password?next=%2Fme'))
    await act(async () => {})
  })
})
