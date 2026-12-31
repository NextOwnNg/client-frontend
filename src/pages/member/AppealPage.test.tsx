import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'

const API = import.meta.env.VITE_API_BASE_URL
const STATEMENT = 'I think the listing was flagged by mistake. It is my own phone.'

async function openAppeal() {
  renderWithProviders(routes, { initialPath: '/appeal' })
  await screen.findByRole('heading', { level: 1, name: 'Ask for a review' })
}

beforeEach(() => {
  mockAuth.signInAs(SAMPLE_MEMBER_ID)
  mockAuth.setRestricted(true)
})
afterEach(() => server.events.removeAllListeners())

describe('Appeal page (ruling R7-5)', () => {
  it('sends the statement to POST /me/appeal and shows the case reference', async () => {
    const sent: unknown[] = []
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST' && request.url.endsWith('/me/appeal')) {
        void request
          .clone()
          .json()
          .then((body: unknown) => sent.push(body))
      }
    })
    await openAppeal()

    await userEvent.type(await screen.findByLabelText('What should we know?'), STATEMENT)
    await userEvent.click(screen.getByRole('button', { name: 'Ask for a review' }))

    expect(await screen.findByText(/^We received your request\. Your case reference is NX-/)).toBeInTheDocument()
    expect(sent).toEqual([{ statement: STATEMENT }])
  })

  it('shows the open request the server already has when a second one is refused', async () => {
    let appeal: unknown = null
    server.use(
      http.get(`${API}/me/appeal`, () => HttpResponse.json({ success: true, data: appeal, request_id: 'r' })),
      http.post(`${API}/me/appeal`, () => {
        // Made from another device meanwhile
        appeal = {
          id: 'ap9',
          caseRef: 'NX-APL-000009',
          status: 'assigned',
          statement: 'Earlier request',
          createdAt: '2026-12-30T10:00:00.000Z',
          liftedAt: null,
        }
        return HttpResponse.json(
          { code: 'APPEAL_EXISTS', message: 'You already asked for a review', request_id: 'r' },
          { status: 409 },
        )
      }),
    )
    await openAppeal()

    await userEvent.type(await screen.findByLabelText('What should we know?'), STATEMENT)
    await userEvent.click(screen.getByRole('button', { name: 'Ask for a review' }))

    expect(
      await screen.findByText('We received your request. Your case reference is NX-APL-000009.'),
    ).toBeInTheDocument()
  })

  it('points the restricted banner at the open request', async () => {
    server.use(
      http.get(`${API}/me/appeal`, () =>
        HttpResponse.json({
          success: true,
          request_id: 'r',
          data: {
            id: 'ap9',
            caseRef: 'NX-APL-000009',
            status: 'open',
            statement: 'Earlier request',
            createdAt: '2026-12-30T10:00:00.000Z',
            liftedAt: null,
          },
        }),
      ),
    )
    renderWithProviders(routes, { initialPath: '/me' })

    expect(await screen.findByRole('link', { name: 'See your request' })).toHaveAttribute('href', '/appeal')
    expect(screen.getByText(/We’re reviewing your request \(NX-APL-000009\)\./)).toBeInTheDocument()
  })
})
