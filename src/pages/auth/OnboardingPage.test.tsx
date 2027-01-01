import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { apiClient } from '@/lib/api/client'
import { mockAuth } from '@/mocks/db/auth'
import { signInNewMember } from '@/test/auth'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'
import type { Me } from '@/types/api'

afterEach(() => server.events.removeAllListeners())

const API = import.meta.env.VITE_API_BASE_URL

/** `/categories` fails (so the pilot settings do) until `recover()`, like a server that comes back. */
const failCategories = () => {
  let failing = true
  server.use(
    http.get(`${API}/categories`, () =>
      failing ? HttpResponse.json({ code: 'SERVER_ERROR' }, { status: 500 }) : undefined,
    ),
  )
  return { recover: () => (failing = false) }
}

async function renderOnboarding(path = '/onboarding?next=%2Fsettings') {
  await signInNewMember()
  const utils = renderWithProviders(routes, { initialPath: path })
  await screen.findByRole('heading', { level: 1, name: 'Set up your profile' })
  return utils
}

const nameInput = () => screen.getByRole('textbox', { name: 'Display name' })
const continueButton = () => screen.getByRole('button', { name: 'Continue' })
const path = (router: { state: { location: { pathname: string; search: string } } }) =>
  router.state.location.pathname + router.state.location.search

async function completeStepOne() {
  await userEvent.type(nameInput(), 'Ada O.')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Central Umuahia · Umuahia' }))
  await userEvent.click(continueButton())
  await screen.findByText('Step 2 of 2')
}

describe('Onboarding', () => {
  it('needs a display name before moving on', async () => {
    await renderOnboarding()

    await userEvent.click(continueButton())

    expect(screen.getByText('Enter a name between 2 and 40 characters.')).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument()
  })

  it('asks for an area, or for "not listed", before moving on', async () => {
    await renderOnboarding()
    await userEvent.type(nameInput(), 'Ada O.')

    await userEvent.click(continueButton())

    const message = 'Choose your area, or tick “My area isn’t listed”.'
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Your area' })).toHaveAccessibleDescription(message)
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument()

    await userEvent.click(await screen.findByRole('checkbox', { name: 'My area isn’t listed' }))
    expect(screen.queryByText(message)).not.toBeInTheDocument()
    await userEvent.click(continueButton())
    expect(await screen.findByText('Step 2 of 2')).toBeInTheDocument()
  })

  it('sends someone who reaches step 2 without an area back to choose one', async () => {
    await renderOnboarding('/onboarding?next=%2Fsettings&step=2')

    await userEvent.click(screen.getByRole('checkbox', { name: /I agree to the Terms/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'I’m 18 or older' }))
    await userEvent.click(screen.getByRole('button', { name: 'Continue to marketplace' }))

    expect(await screen.findByText('Step 1 of 2')).toBeInTheDocument()
    expect(screen.getByText('Choose your area, or tick “My area isn’t listed”.')).toBeInTheDocument()
  })

  it('shows placeholder rows while the areas load', async () => {
    server.use(
      http.get(`${API}/categories`, async () => {
        await delay('infinite')
        return HttpResponse.json({})
      }),
    )
    await renderOnboarding()

    expect(screen.getByRole('status', { name: 'Loading the areas' })).toBeInTheDocument()
  })

  it('says when the areas can’t load, and tries again', async () => {
    const server500 = failCategories()
    await renderOnboarding()

    const retry = await screen.findByRole('button', { name: 'Try again' })
    server500.recover()
    await userEvent.click(retry)

    expect(await screen.findByRole('checkbox', { name: 'Central Umuahia · Umuahia' })).toBeInTheDocument()
  })

  it('asks for no phone number', async () => {
    await renderOnboarding()

    expect(screen.queryByRole('textbox', { name: /phone/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/phone/i)).not.toBeInTheDocument()
  })

  it('keeps the step in the URL so Back returns to step 1 with the name kept', async () => {
    const { router } = await renderOnboarding()

    await completeStepOne()
    expect(path(router)).toBe('/onboarding?next=%2Fsettings&step=2')

    await router.navigate(-1)
    expect(await screen.findByText('Step 1 of 2')).toBeInTheDocument()
    expect(nameInput()).toHaveValue('Ada O.')
  })

  it('lets someone say their area is not listed', async () => {
    await renderOnboarding()

    await userEvent.click(await screen.findByRole('checkbox', { name: 'My area isn’t listed' }))

    expect(screen.getByText(/You’ll see items from across/)).toBeInTheDocument()
  })

  it('keeps marketing messages separate and unticked', async () => {
    await renderOnboarding()
    await completeStepOne()

    const optional = screen.getByRole('group', { name: 'Optional' })
    expect(optional).toContainElement(screen.getByRole('checkbox', { name: /tips and news/ }))
    expect(screen.getByRole('checkbox', { name: /tips and news/ })).not.toBeChecked()
  })

  it('needs the terms and the 18+ confirmation, and says which is missing', async () => {
    const { router } = await renderOnboarding()
    await completeStepOne()

    await userEvent.click(screen.getByRole('button', { name: 'Continue to marketplace' }))

    expect(screen.getByText('Agree to the Terms and Privacy Policy to continue.')).toBeInTheDocument()
    expect(screen.getByText('Confirm you’re 18 or older to trade on NextOwn.')).toBeInTheDocument()
    expect(path(router)).toContain('/onboarding')
  })

  it('records the choices, with the terms version the server names, and lands on next', async () => {
    // Not the version the app used to hard-code, so only reading it from the server passes
    mockAuth.setTermsVersion('2027-01-test')
    const { router } = await renderOnboarding()
    let sent: Record<string, unknown> = {}
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'PATCH' && request.url.endsWith('/me')) {
        void request
          .clone()
          .json()
          .then((body: Record<string, unknown>) => (sent = body))
      }
    })
    await userEvent.type(nameInput(), 'Ada O.')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Central Umuahia · Umuahia' }))
    await userEvent.click(continueButton())
    await screen.findByText('Step 2 of 2')

    await userEvent.click(screen.getByRole('button', { name: 'Phones' }))
    await userEvent.click(screen.getByRole('checkbox', { name: /I agree to the Terms/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'I’m 18 or older' }))
    await userEvent.click(screen.getByRole('button', { name: 'Continue to marketplace' }))

    await waitFor(() => expect(path(router)).toBe('/settings'))
    const { data } = await apiClient.get<{ data: Me }>('/me')
    expect(sent).not.toHaveProperty('phone')
    expect(sent.acceptTerms).toEqual({ version: '2027-01-test', adult: true })
    expect(data.data).toMatchObject({
      displayName: 'Ada O.',
      areaId: 'umuahia-central',
      interests: ['phones'],
      marketingOptIn: false,
      onboarded: true,
    })
  })

  it('keeps what was typed if the page reloads', async () => {
    const first = await renderOnboarding()
    await userEvent.type(nameInput(), 'Ada O.')
    first.unmount()

    renderWithProviders(routes, { initialPath: '/onboarding' })
    await screen.findByRole('heading', { level: 1, name: 'Set up your profile' })

    expect(nameInput()).toHaveValue('Ada O.')
  })

  it('sends an onboarded member on to next', async () => {
    await signInNewMember()
    await apiClient.patch('/me', {
      displayName: 'Ada',
      acceptTerms: { version: '2026-10', adult: true },
    })
    const { router } = renderWithProviders(routes, { initialPath: '/onboarding?next=%2Fme' })

    await waitFor(() => expect(path(router)).not.toContain('/onboarding'))
    expect(router.state.location.pathname).toBe('/me')
  })
})
