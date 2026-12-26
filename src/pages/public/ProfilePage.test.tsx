import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { copy } from '@/lib/copy/copy'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'

const API = import.meta.env.VITE_API_BASE_URL

const renderProfile = (id: string) => renderWithProviders(routes, { initialPath: `/users/${id}` })

describe('Public profile', () => {
  it('shows a profile-shaped placeholder while loading, with the listings arriving alongside', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get(`${API}/users/:id`, async () => {
        await held
        await delay(0)
        return undefined
      }),
    )
    renderProfile('u-chidi')

    const placeholder = await screen.findByRole('status', { name: 'Loading profile' })
    expect(placeholder).toHaveAttribute('aria-busy', 'true')
    // Shapes in Mint, which shows against the page (Cloud is the page colour, so it was invisible)
    expect(placeholder.querySelector('.bg-mint')).not.toBeNull()
    expect(placeholder.querySelector('.bg-cloud')).toBeNull()
    expect(await screen.findByRole('list', { name: 'Active listings' })).toHaveTextContent('MacBook Air M1')

    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Chidi O.' })).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading profile' })).not.toBeInTheDocument()
  })

  it('shows who they are, explains phone confirmation, and lists only active items', async () => {
    renderProfile('u-chidi')

    expect(await screen.findByRole('heading', { level: 1, name: 'Chidi O.' })).toBeInTheDocument()
    // The listing cards also name the area, so look inside the profile card
    const card = screen.getByRole('region', { name: 'Chidi O.' })
    expect(within(card).getByText('[Pilot Area] North')).toBeInTheDocument()
    expect(within(card).getByText(/^Member since/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Email confirmed' }))
    expect(screen.getByText(copy.emailBadgeExplainer)).toBeInTheDocument()

    const list = await screen.findByRole('list', { name: 'Active listings' })
    expect(list).toHaveTextContent('MacBook Air M1')
    expect(list).not.toHaveTextContent(/Xbox/)
    expect(screen.getByRole('heading', { name: /Active listings/ })).toHaveTextContent('3')
  })

  it('keeps a single review from reading like a long record', async () => {
    renderProfile('u-ibrahim')

    await screen.findByRole('heading', { level: 1, name: 'Ibrahim S.' })
    expect(screen.getByText('5.0')).toBeInTheDocument()
    expect(screen.getByText('· 1 review')).toBeInTheDocument()
  })

  it('says when there are no reviews yet', async () => {
    renderProfile('u-amaka')

    await screen.findByRole('heading', { level: 1, name: 'Amaka N.' })
    expect(screen.getByText('No reviews yet')).toBeInTheDocument()
  })

  it('never shows a phone number', async () => {
    renderProfile('u-tolu')
    await screen.findByRole('list', { name: 'Active listings' })

    // The person's profile, not NextOwn's own support contacts in the footer
    expect(screen.getByRole('main').textContent).not.toMatch(/\+234|\b0[789][01]\d{8}\b/)
  })

  it('shows a calm empty state when nothing is listed', async () => {
    server.use(
      http.get(`${API}/users/:id/listings`, () =>
        HttpResponse.json({ success: true, data: { items: [], nextCursor: null, total: 0 }, request_id: 'r' }),
      ),
    )
    renderProfile('u-amaka')

    expect(await screen.findByText('No active listings right now')).toBeInTheDocument()
  })

  it('shows not found, unindexed, for an unknown person', async () => {
    renderProfile('u-nobody')

    expect(await screen.findByRole('heading', { name: "We couldn't find that person" })).toBeInTheDocument()
    await waitFor(() =>
      expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow'),
    )
  })

  it('is reachable from a listing’s seller card', async () => {
    renderWithProviders(routes, { initialPath: '/listings/ps5-disc-edition' })

    expect(await screen.findByRole('link', { name: 'See Amaka N.’s profile' })).toHaveAttribute(
      'href',
      '/users/u-amaka',
    )
  })
})
