import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { apiClient } from '@/lib/api/client'
import { copy } from '@/lib/copy/copy'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { renderWithProviders } from '@/test/utils'
import type { MemberReportResponseDto } from '@/lib/api/generated/types.gen'
import type { BlockedPerson } from '@/types/api'
import { http, HttpResponse } from 'msw'
import { setApiModeOverride, setAreaOverrides } from '@/lib/features'
import { server } from '@/test/msw/server'

const API = import.meta.env.VITE_API_BASE_URL

async function open(path: string) {
  const utils = renderWithProviders(routes, { initialPath: path })
  await screen.findByRole('heading', { level: 1 })
  return utils
}

const send = () => userEvent.click(screen.getByRole('button', { name: 'Send report' }))

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))

describe('Report (FE-TRU-01, UX-23)', () => {
  it('names what is reported, puts danger guidance first, and states what support can do', async () => {
    await open('/report/listing/l3')

    expect(screen.getByRole('heading', { level: 1, name: 'Report this listing' })).toBeInTheDocument()
    expect(screen.getByText('PS5 Disc Edition')).toBeInTheDocument()
    expect(screen.getByText(/If you’re in danger now/)).toBeInTheDocument()
    expect(screen.getByText(copy.supportLimit)).toBeInTheDocument()
    const rules = screen.getByRole('list', { name: 'Rules and safety' })
    expect(within(rules).getByRole('link', { name: 'Community rules' })).toHaveAttribute('href', '/community-rules')
  })

  it('needs a reason, and words for "Something else"', async () => {
    await open('/report/listing/l3')

    await send()
    expect(await screen.findByText('Choose what’s wrong.')).toBeInTheDocument()

    await userEvent.click(await screen.findByRole('radio', { name: /Something else/ }))
    await send()
    expect(await screen.findByText('Tell us what happened in a sentence or two.')).toBeInTheDocument()
  })

  it('shows the case reference once received, and lists it in My reports', async () => {
    await open('/report/listing/l3')

    await userEvent.click(await screen.findByRole('radio', { name: /Scam or fraud/ }))
    await userEvent.type(screen.getByLabelText(/What happened/), 'Asked me to pay a deposit before meeting.')
    await send()

    const done = await screen.findByText(/^We received report NX-\d{6}\.$/)
    const caseRef = /NX-\d{6}/.exec(done.textContent ?? '')?.[0]
    expect(screen.getByRole('link', { name: 'See my reports' })).toHaveAttribute('href', '/me/reports')
    const cases = (await apiClient.get<{ data: MemberReportResponseDto[] }>('/reports')).data.data
    expect(cases[0]).toMatchObject({ caseRef, reasonCode: 'SCAM_OR_FRAUD', targetType: 'listing', targetId: 'l3' })
  })

  it('returns the open case for a second report of the same thing', async () => {
    const first = await apiClient.post<{ data: { caseId: string } }>('/reports', {
      targetType: 'listing',
      targetId: 'l3',
      reasonCode: 'SPAM',
    })
    await open('/report/listing/l3')

    await userEvent.click(await screen.findByRole('radio', { name: /Spam/ }))
    await send()

    expect(
      await screen.findByText(`You already reported this. Your case reference is ${first.data.data.caseId}.`),
    ).toBeInTheDocument()
  })

  it('can block the author in the same step (ruling R7-3)', async () => {
    await open('/report/comment/c-1?post=p-switch')

    expect(screen.getByText('A comment on “Nintendo Switch with dock”')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('radio', { name: /Harassment or hate/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Also block Amaka N\./ }))
    await send()

    await screen.findByText(/^We received report/)
    expect(screen.getByText(/You blocked Amaka N\./)).toBeInTheDocument()
    await waitFor(async () =>
      expect((await apiClient.get<{ data: BlockedPerson[] }>('/me/blocks')).data.data.map((p) => p.id)).toEqual([
        'u-amaka',
      ]),
    )
  })

  it('says so when the thing is gone, with no form', async () => {
    renderWithProviders(routes, { initialPath: '/report/comment/c-3?post=p-switch' })

    expect(await screen.findByRole('heading', { name: 'There’s nothing to report here' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send report' })).not.toBeInTheDocument()
  })

  it('sends a live report with only the fields the server takes', async () => {
    setApiModeOverride('hybrid')
    const mocked = { auth: 'mock', catalog: 'mock', discovery: 'mock', offers: 'mock', transactions: 'mock' } as const
    setAreaOverrides({ ...mocked, reports: 'live' })
    const sent: unknown[] = []
    server.use(
      http.get(`${API}/reports/reason-codes`, () =>
        HttpResponse.json({
          success: true,
          data: [
            { code: 'SPAM', label: 'spam' },
            { code: 'OTHER', label: 'other' },
          ],
          request_id: 'r',
        }),
      ),
      http.post(`${API}/reports`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json(
          { success: true, data: { reportId: 'rep_9', caseId: null, duplicated: false }, request_id: 'r' },
          { status: 201 },
        )
      }),
    )
    await open('/report/listing/l3')

    await userEvent.click(await screen.findByRole('radio', { name: /Spam/ }))
    await send()

    expect(await screen.findByText('We received report rep_9.')).toBeInTheDocument()
    expect(sent).toEqual([{ targetType: 'listing', targetId: 'l3', reasonCode: 'SPAM' }])
  })

  it('reports a person from their profile', async () => {
    await open('/users/u-chidi')

    expect(screen.getByRole('link', { name: 'Report Chidi O.' })).toHaveAttribute('href', '/report/user/u-chidi')
  })

  describe('posts and comments on the live API', () => {
    function liveReports() {
      setApiModeOverride('hybrid')
      const mocked = { auth: 'mock', catalog: 'mock', discovery: 'mock', feed: 'mock' } as const
      setAreaOverrides({ ...mocked, reports: 'live' })
      const sent: unknown[] = []
      server.use(
        http.get(`${API}/reports/reason-codes`, () =>
          HttpResponse.json({ success: true, data: [{ code: 'SPAM', label: 'spam' }], request_id: 'r' }),
        ),
        http.post(`${API}/reports`, async ({ request }) => {
          sent.push(await request.json())
          return HttpResponse.json(
            { success: true, data: { reportId: 'rep_9', caseId: null, duplicated: false }, request_id: 'r' },
            { status: 201 },
          )
        }),
      )
      return sent
    }

    it('reports a post as the server’s feed target', async () => {
      const sent = liveReports()
      await open('/report/post/p-switch')

      await userEvent.click(await screen.findByRole('radio', { name: /Spam/ }))
      await send()

      await screen.findByText(/^We received report/)
      expect(sent).toEqual([{ targetType: 'feed', targetId: 'p-switch', reasonCode: 'SPAM' }])
    })

    it('reports a comment with its post and the comment’s ID, and says so first', async () => {
      const sent = liveReports()
      await open('/report/comment/c-1?post=p-switch')

      expect(screen.getByText('We’ll send this to moderators with the post it’s on.')).toBeInTheDocument()
      await userEvent.click(await screen.findByRole('radio', { name: /Spam/ }))
      await send()

      await screen.findByText(/^We received report/)
      expect(sent).toEqual([
        {
          targetType: 'feed',
          targetId: 'p-switch',
          commentId: 'c-1',
          reasonCode: 'SPAM',
        },
      ])
    })

    it('finds nothing to report for a comment link without its post', async () => {
      liveReports()
      renderWithProviders(routes, { initialPath: '/report/comment/c-1' })

      expect(await screen.findByRole('heading', { name: 'There’s nothing to report here' })).toBeInTheDocument()
    })
  })
})
