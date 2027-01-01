import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { isApiError } from '@/lib/api/api-error'
import { apiClient } from '@/lib/api/client'
import { getCsrf } from '@/lib/api/csrf'
import { mockAuth, SAMPLE_MEMBER_EMAIL, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { signInWithForm } from '@/test/auth'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'
import type { Me } from '@/types/api'

const API = import.meta.env.VITE_API_BASE_URL

async function renderSettings() {
  mockAuth.signInAs(SAMPLE_MEMBER_ID)
  const utils = renderWithProviders(routes, { initialPath: '/settings' })
  await screen.findByRole('heading', { level: 1, name: 'Account settings' })
  return utils
}

const nameInput = () => screen.getByRole('textbox', { name: 'Display name' })
const me = async () => (await apiClient.get<{ data: Me }>('/me')).data.data

describe('Account settings', () => {
  it('offers a retry when the notification choices can’t load', async () => {
    server.use(
      http.get(`${API}/notifications/preferences`, () => HttpResponse.json({ code: 'SERVER_ERROR' }, { status: 500 }), {
        once: true,
      }),
    )
    await renderSettings()
    const section = (await screen.findByRole('heading', { name: 'Notifications' })).closest('section')!

    await userEvent.click(await within(section).findByRole('button', { name: 'Try again' }))

    expect(await within(section).findAllByRole('checkbox')).not.toHaveLength(0)
  })

  it('offers a retry when the areas and categories can’t load', async () => {
    let failing = true
    server.use(
      http.get(`${API}/categories`, () =>
        failing ? HttpResponse.json({ code: 'SERVER_ERROR' }, { status: 500 }) : undefined,
      ),
    )
    await renderSettings()
    const [retry] = await screen.findAllByRole('button', { name: 'Try again' })

    failing = false
    await userEvent.click(retry!)

    expect(await screen.findByRole('checkbox', { name: '[Pilot Area] Central' })).toBeChecked()
  })

  it('starts from the saved profile', async () => {
    await renderSettings()

    expect(nameInput()).toHaveValue('Tolu A.')
    expect(screen.getByRole('checkbox', { name: '[Pilot Area] Central' })).toBeChecked()
  })

  it('saves profile changes', async () => {
    await renderSettings()

    await userEvent.clear(nameInput())
    await userEvent.type(nameInput(), 'Tolu Adeyemi')
    await userEvent.click(screen.getByRole('button', { name: 'Phones' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Profile saved.')).toBeInTheDocument()
    expect(await me()).toMatchObject({ displayName: 'Tolu Adeyemi', interests: ['phones'] })
  })

  it('keeps a server validation error on the field', async () => {
    server.use(
      http.patch(`${API}/me`, () =>
        HttpResponse.json(
          { code: 'VALIDATION_ERROR', field_errors: { displayName: 'Choose a different name.' } },
          { status: 422 },
        ),
      ),
    )
    await renderSettings()

    await userEvent.type(nameInput(), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Choose a different name.')).toBeInTheDocument()
    expect(nameInput()).toHaveValue('Tolu A.x')
  })

  it('shows the sign-in email, and no phone', async () => {
    await renderSettings()

    const section = screen.getByRole('region', { name: 'Email' })
    expect(within(section).getByText(SAMPLE_MEMBER_EMAIL)).toBeInTheDocument()
    // The footer's support line has a number; the member's own settings show none
    expect(within(screen.getByRole('main')).queryByText(/\+234|\bphone\b/i)).not.toBeInTheDocument()
  })

  it('keeps marketing separate from essential messages and saves it on its own', async () => {
    await renderSettings()
    const section = screen.getByRole('region', { name: 'Messages from NextOwn' })

    expect(within(section).getByText(/always sent/)).toBeInTheDocument()
    await userEvent.click(within(section).getByRole('checkbox', { name: /tips and news/ }))

    await waitFor(async () => expect((await me()).marketingOptIn).toBe(true))
  })

  it('chooses, per kind of update, whether it shows in the app and by email', async () => {
    await renderSettings()
    const section = await screen.findByRole('region', { name: 'Notifications' })

    expect(within(section).getByText('Choose how we tell you about each kind of update.')).toBeInTheDocument()
    for (const row of ['Offers', 'Messages', 'Deals', 'Your listings', 'Account and safety']) {
      expect(await within(section).findByRole('checkbox', { name: `${row} in the app` })).toBeChecked()
      expect(within(section).getByRole('checkbox', { name: `${row} by email` })).toBeChecked()
    }

    await userEvent.click(within(section).getByRole('checkbox', { name: 'Deals by email' }))

    await waitFor(async () =>
      expect(
        (
          await apiClient.get<{ data: { preferences: { type: string; email: boolean }[] } }>(
            '/notifications/preferences',
          )
        ).data.data.preferences.find((p) => p.type === 'TRANSACTION')?.email,
      ).toBe(false),
    )
    expect(within(section).getByRole('checkbox', { name: 'Deals by email' })).not.toBeChecked()
  })

  it('puts a preference back and says so when it isn’t saved', async () => {
    server.use(
      http.patch(`${API}/notifications/preferences`, () =>
        HttpResponse.json({ code: 'INTERNAL', message: 'Something went wrong', request_id: 'r' }, { status: 500 }),
      ),
    )
    await renderSettings()
    const section = await screen.findByRole('region', { name: 'Notifications' })
    const box = await within(section).findByRole('checkbox', { name: 'Offers in the app' })

    await userEvent.click(box)

    expect(await within(section).findByRole('alert')).toHaveTextContent('We couldn’t update this.')
    expect(box).toBeChecked()
  })

  it('signs out, returns home, and refuses later member requests', async () => {
    const { router } = await renderSettings()

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument()
    const error = await apiClient.get('/me').catch((e: unknown) => e)
    expect(isApiError(error) && error.status).toBe(401)
    expect(getCsrf()).toEqual({ session: null, refresh: null })
  })

  it('asks before requesting deletion, then keeps showing the request', async () => {
    const first = await renderSettings()

    await userEvent.click(screen.getByRole('button', { name: 'Request account deletion' }))
    const dialog = await screen.findByRole('dialog', { name: 'Request account deletion?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }))

    expect(await screen.findByText('We’ve received your deletion request')).toBeInTheDocument()
    expect(screen.getByText(/Reference NX-DEL-/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Request account deletion' })).not.toBeInTheDocument()

    first.unmount()
    renderWithProviders(routes, { initialPath: '/settings' })
    expect(await screen.findByText('We’ve received your deletion request')).toBeInTheDocument()
  })

  it('keeps an edit through an expired session and a fresh sign-in', async () => {
    await renderSettings()
    await userEvent.clear(nameInput())
    await userEvent.type(nameInput(), 'Tolu Adeyemi')

    mockAuth.expireSession()
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await userEvent.click(await screen.findByRole('link', { name: 'Sign in again' }))

    await signInWithForm()

    await screen.findByRole('heading', { level: 1, name: 'Account settings' })
    expect(nameInput()).toHaveValue('Tolu Adeyemi')
  })
})
