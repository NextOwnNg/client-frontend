import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'

const API = import.meta.env.VITE_API_BASE_URL

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))

describe('My reviews on GET /me/reviews', () => {
  it('shows a review whose deal isn’t in the member’s deals, without the item line', async () => {
    server.use(
      http.get(`${API}/me/reviews`, () =>
        HttpResponse.json({
          success: true,
          request_id: 'r',
          data: {
            given: [],
            received: [
              {
                id: 'r-old',
                transactionId: 't-gone',
                reviewerId: 'u-chidi',
                reviewedUserId: SAMPLE_MEMBER_ID,
                rating: 4,
                note: 'Friendly and quick.',
                status: 'PUBLISHED',
                createdAt: '2026-11-02T10:00:00.000Z',
              },
            ],
          },
        }),
      ),
    )
    renderWithProviders(routes, { initialPath: '/me/reviews' })

    const about = await screen.findByRole('region', { name: 'About you' })
    expect(await within(about).findByText('“Friendly and quick.”')).toBeInTheDocument()
    expect(within(about).getByRole('img', { name: '4 out of 5 stars' })).toBeInTheDocument()
    expect(within(about).queryByRole('link')).not.toBeInTheDocument()
  })
})
