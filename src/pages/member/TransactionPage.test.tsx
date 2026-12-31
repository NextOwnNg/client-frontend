import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/router'
import { apiClient, idempotencyHeaders } from '@/lib/api/client'
import { copy } from '@/lib/copy/copy'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { mockTransactions } from '@/mocks/db/transactions'
import { listingsDb } from '@/mocks/db/listings'
import { ownToInput } from '@/features/selling/listing-input'
import { server } from '@/test/msw/server'
import { setApiModeOverride, setAreaOverrides } from '@/lib/features'
import { renderWithProviders } from '@/test/utils'
import type { ListingDetail } from '@/types/api'
import { publicGet } from '@/test/public-api'

const XBOX = 't-o-xbox-accepted'
const HANDOVER =
  'Inspect the items before exchanging. Payment is arranged directly between you and the other person. NextOwn does not hold or independently verify payment in this pilot.'

async function openDeal(id = XBOX) {
  const utils = renderWithProviders(routes, { initialPath: `/transactions/${id}` })
  await screen.findByRole('heading', { level: 1 })
  return utils
}

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const confirmViaApi = () =>
  apiClient.post(
    `/transactions/${XBOX}/confirm`,
    { inspectedItems: true, cashHandled: true, expectedVersion: 1 },
    { headers: idempotencyHeaders('c1') },
  )

/** The live server's answer for a status the app doesn't know, or a refusal that says nothing about why. */
function serve(path: string, method: 'get' | 'post', response: () => Response) {
  server.use(http[method](`${import.meta.env.VITE_API_BASE_URL}${path}`, response))
}

async function confirmInSheet() {
  await userEvent.click(button('Confirm my side'))
  const sheet = await screen.findByRole('dialog', { name: 'Confirm your side' })
  await userEvent.click(within(sheet).getByRole('checkbox', { name: /I inspected and received Xbox Series X/ }))
  await userEvent.click(within(sheet).getByRole('checkbox', { name: /I paid ₦570,000 to Chidi O\./ }))
  await userEvent.click(within(sheet).getByRole('button', { name: 'Confirm my side of exchange' }))
}

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))

describe('Transaction page: the agreement (FE-TRX-01..04)', () => {
  it('opens with "Offer accepted", the deal’s ID and its status', async () => {
    await openDeal()

    expect(screen.getByRole('heading', { level: 1, name: 'Offer accepted' })).toBeInTheDocument()
    expect(screen.getByText(`Transaction ${XBOX}`)).toBeInTheDocument()
    expect(screen.getAllByText('Awaiting handover').length).toBeGreaterThan(0)
  })

  it('shows the terms as agreed, even after the listing is edited (QA-08)', async () => {
    // The API changes drafts only, so the listing is changed straight in the mock database: terms must hold anyway
    listingsDb.update('l10', { ...ownToInput(listingsDb.own('l10')!), askingKobo: 99_000_000 })
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    await openDeal()

    expect(screen.getAllByText('You pay ₦570,000 directly at the exchange.').length).toBeGreaterThan(0)
    expect(screen.queryByText('₦990,000')).not.toBeInTheDocument()
    expect((await publicGet<ListingDetail>('/listings/l10')).askingKobo).toBe(99_000_000)
  })

  it('follows the server’s progress, and always shows the handover notice', async () => {
    await openDeal()

    const steps = within(screen.getByRole('list', { name: 'Deal progress' })).getAllByRole('listitem')
    expect(steps[0]).toHaveTextContent('Check terms, done')
    expect(steps[1]).toHaveAttribute('aria-current', 'step')
    expect(screen.getByText(HANDOVER)).toBeInTheDocument()
  })

  it('suggests a meeting, which waits for the other person', async () => {
    const sent: { method: string; body: unknown }[] = []
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith(`/transactions/${XBOX}/meeting`)) {
        void request
          .clone()
          .json()
          .then((body: unknown) => sent.push({ method: request.method, body }))
      }
    })
    await openDeal()

    await userEvent.click(button('Suggest a time and place'))
    await userEvent.type(screen.getByLabelText('Place'), 'Central mall, main entrance')
    fireEvent.change(screen.getByLabelText('Date and time'), { target: { value: '2027-01-15T15:00' } })
    await userEvent.click(button('Send suggestion'))

    expect(await screen.findByText('Waiting for Chidi O. to agree.')).toBeInTheDocument()
    expect(screen.getByText('Central mall, main entrance')).toBeInTheDocument()
    expect(screen.getByText('Only the two of you can see this.')).toBeInTheDocument()
    // The live endpoint: a POST naming the version the deal was at
    expect(sent).toEqual([
      {
        method: 'POST',
        body: { place: 'Central mall, main entrance', time: expect.any(String) as unknown, expectedVersion: 1 },
      },
    ])
    server.events.removeAllListeners()
  })

  it('agrees to the other person’s suggestion and ticks the meeting step', async () => {
    mockTransactions.otherPartyProposesMeeting(XBOX)
    await openDeal()

    await userEvent.click(button('Agree to this'))

    expect(await screen.findByText('Agreed by both of you')).toBeInTheDocument()
    const steps = within(screen.getByRole('list', { name: 'Deal progress' })).getAllByRole('listitem')
    expect(steps[1]).toHaveTextContent('Arrange meeting, done')
  })

  it('hides a deal from anyone outside it (QA-16)', async () => {
    mockAuth.signInAs('u-zainab')
    renderWithProviders(routes, { initialPath: `/transactions/${XBOX}` })

    expect(await screen.findByRole('heading', { name: 'We couldn’t find that deal' })).toBeInTheDocument()
  })
})

describe('Transaction page: confirming (FE-TRX-05..07)', () => {
  it('needs every statement before confirming, then waits calmly for the other person (QA-11)', async () => {
    await openDeal()

    await userEvent.click(button('Confirm my side'))
    const sheet = await screen.findByRole('dialog', { name: 'Confirm your side' })
    const submit = within(sheet).getByRole('button', { name: 'Confirm my side of exchange' })
    expect(submit).toBeDisabled()
    expect(within(sheet).getByText(/This is your own statement/)).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('checkbox', { name: /I inspected and received Xbox Series X/ }))
    expect(submit).toBeDisabled()
    await userEvent.click(within(sheet).getByRole('checkbox', { name: /I paid ₦570,000 to Chidi O\./ }))
    await userEvent.click(submit)

    expect(await screen.findByText(copy.partialConfirmation)).toBeInTheDocument()
    expect(screen.getAllByText('Your confirmation received').length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: /Review/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm my side' })).not.toBeInTheDocument()
  })

  it('shows the completed record only once both people confirm (QA-12)', async () => {
    await confirmViaApi()
    mockTransactions.otherPartyConfirms(XBOX)
    await openDeal()

    expect(screen.getByRole('heading', { level: 1, name: 'Exchange completed' })).toBeInTheDocument()
    const record = screen.getByRole('region', { name: 'Exchange record' })
    expect(within(record).getByText(/Both people confirmed the exchange/)).toBeInTheDocument()
    expect(within(record).getByText(/Tolu A\. \(you\) confirmed/)).toBeInTheDocument()
    expect(within(record).getByText(/Chidi O\. confirmed/)).toBeInTheDocument()
    expect(within(record).queryByText(/verified/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Review Chidi O.' })).toHaveAttribute(
      'href',
      `/transactions/${XBOX}/review`,
    )
    expect(button('Print or save')).toBeInTheDocument()
  })

  it('carries the NextOwn logo on the printed record, where the site header is hidden', async () => {
    await openDeal()

    expect(within(screen.getByRole('article')).getByRole('img', { name: 'NextOwn' })).toBeInTheDocument()
  })

  it('checks the latest status when a confirmation’s answer is lost (QA-21)', async () => {
    await openDeal()
    mockTransactions.saveThenFailNext()

    await confirmInSheet()

    expect(await screen.findByText('Checking the latest status…')).toBeInTheDocument()
    expect(await screen.findByText(copy.partialConfirmation)).toBeInTheDocument()
    expect(screen.queryByText(/failed/i)).not.toBeInTheDocument()
  })
})

describe('Transaction page: ways out (FE-TRX-08, FE-TRX-09, UX-23)', () => {
  it('cancels straight away after asking first, and releases the items (the live rule)', async () => {
    await openDeal()

    await userEvent.click(button('Cancel deal'))
    const sheet = await screen.findByRole('dialog', { name: 'Cancel this deal?' })
    expect(within(sheet).getByText(/can’t be undone/)).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancel deal' }))
    expect(await within(sheet).findByText('Choose a reason.')).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('radio', { name: /I can’t meet/ }))
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancel deal' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Deal cancelled' })).toBeInTheDocument()
    expect((await publicGet<ListingDetail>('/listings/l10')).status).toBe('ACTIVE')
  })

  it('rereads the deal and says it changed when a change is refused without a reason (409)', async () => {
    await openDeal()
    serve(`/transactions/${XBOX}/cancel`, 'post', () =>
      HttpResponse.json({ code: 'CONFLICT', message: 'The resource changed.', request_id: 'r' }, { status: 409 }),
    )

    await userEvent.click(button('Cancel deal'))
    const sheet = await screen.findByRole('dialog', { name: 'Cancel this deal?' })
    await userEvent.click(within(sheet).getByRole('radio', { name: /I can’t meet/ }))
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancel deal' }))

    expect(await screen.findByText('This deal changed since you opened it.')).toBeInTheDocument()
  })

  it('offers only Report a problem once someone has confirmed (ruling R5-3)', async () => {
    await confirmViaApi()
    await openDeal()

    expect(screen.queryByRole('button', { name: 'Cancel deal' })).not.toBeInTheDocument()
    expect(button('Report a problem')).toBeInTheDocument()
  })

  it('reports a problem with a case reference, then freezes the deal (QA-13)', async () => {
    await openDeal()

    await userEvent.click(button('Report a problem'))
    const sheet = await screen.findByRole('dialog', { name: 'Report a problem' })
    expect(within(sheet).getByText(/emergency services/)).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send report' }))
    expect(await within(sheet).findByText('Choose what went wrong.')).toBeInTheDocument()

    await userEvent.click(within(sheet).getByRole('radio', { name: /They didn’t show up/ }))
    await userEvent.type(
      within(sheet).getByLabelText('What happened?'),
      'We agreed on Saturday at 3pm and they never came.',
    )
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send report' }))

    expect(
      await within(sheet).findByText(
        /^We have recorded your report\. Your case reference is NX-\d{6}\. Support will review the information\.$/,
      ),
    ).toBeInTheDocument()
    expect(within(sheet).getByText(copy.supportLimit)).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Done' }))

    expect(screen.getAllByText('Under review').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Confirm my side' })).not.toBeInTheDocument()
  })

  it('confirms a report even when the server gives no case reference', async () => {
    await openDeal()
    serve(`/transactions/${XBOX}/dispute`, 'post', () =>
      HttpResponse.json({
        success: true,
        data: {
          id: XBOX,
          status: 'DISPUTED',
          version: 2,
          createdAt: '2026-12-26T10:00:00.000Z',
          reservationExpiresAt: '2027-01-02T10:00:00.000Z',
        },
        request_id: 'r',
      }),
    )

    await userEvent.click(button('Report a problem'))
    const sheet = await screen.findByRole('dialog', { name: 'Report a problem' })
    expect(within(sheet).queryByText(/photos/i)).not.toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('radio', { name: /They didn’t show up/ }))
    await userEvent.type(within(sheet).getByLabelText('What happened?'), 'They never came to the meeting point.')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send report' }))

    expect(await within(sheet).findByText(/We have recorded your report\./)).toBeInTheDocument()
  })

  it('shows the other person’s dispute without a case reference when support hasn’t opened one', async () => {
    serve(`/transactions/${XBOX}`, 'get', () =>
      HttpResponse.json({
        success: true,
        data: {
          id: XBOX,
          status: 'DISPUTED',
          version: 2,
          createdAt: '2026-12-26T10:00:00.000Z',
          reservationExpiresAt: '2027-01-02T10:00:00.000Z',
          offerId: 'o-xbox-accepted',
          listing: { id: 'l10', title: 'Xbox Series X', slug: 'xbox-series-x' },
          offerer: { id: SAMPLE_MEMBER_ID, displayName: 'Tolu A.' },
          owner: { id: 'u-chidi', displayName: 'Chidi O.' },
          confirmations: { offererConfirmedAt: null, ownerConfirmedAt: null },
          payment: null,
          agreementSnapshot: null,
          statusValues: ['AWAITING_HANDOVER', 'COMPLETED', 'DISPUTED', 'CANCELLED', 'EXPIRED'],
          meeting: null,
          cancellation: null,
          dispute: { category: 'NO_SHOW', statement: 'Never came.', openedById: 'u-chidi', caseRef: null },
          completedAt: null,
          endedAt: null,
          endedReason: null,
          updatedAt: '2026-12-27T10:00:00.000Z',
        },
        request_id: 'r',
      }),
    )
    await openDeal()

    expect(
      await screen.findByText(
        'Chidi O. reported a problem with this deal. Support will review it and may contact you.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Case reference/)).not.toBeInTheDocument()
  })

  it('warns in the reservation’s last two days', async () => {
    mockTransactions.nearlyEnd(XBOX)
    await openDeal()

    expect(screen.getByText(/The reservation ends in (19|20)h/)).toBeInTheDocument()
  })

  it('ends an unconfirmed reservation without ever calling it complete (QA-14)', async () => {
    mockTransactions.endReservation(XBOX)
    await openDeal()

    expect(screen.getByRole('heading', { level: 1, name: 'Reservation ended' })).toBeInTheDocument()
    expect(screen.getByText(/Neither person confirmed/)).toBeInTheDocument()
    expect(screen.queryByText('Completed')).not.toBeInTheDocument()
  })

  it('sends a half-confirmed reservation to support, with a way to get help (QA-15)', async () => {
    await confirmViaApi()
    mockTransactions.endReservation(XBOX)
    await openDeal()

    expect(screen.getByText(/Support will review the deal/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Contact support' })).toBeInTheDocument()
    expect(screen.queryByText('Completed')).not.toBeInTheDocument()
  })
})

describe('Transaction page: the live contract', () => {
  it('shows a status it doesn’t know as updating, with nothing to act on', async () => {
    serve(`/transactions/${XBOX}`, 'get', () =>
      HttpResponse.json({
        success: true,
        data: {
          id: XBOX,
          status: 'PAUSED_BY_SUPPORT',
          version: 4,
          createdAt: '2026-12-26T10:00:00.000Z',
          reservationExpiresAt: '2027-01-02T10:00:00.000Z',
          offerId: 'o-xbox-accepted',
          listing: { id: 'l10', title: 'Xbox Series X', slug: 'xbox-series-x' },
          offerer: { id: SAMPLE_MEMBER_ID, displayName: 'Tolu A.' },
          owner: { id: 'u-chidi', displayName: 'Chidi O.' },
          confirmations: { offererConfirmedAt: null, ownerConfirmedAt: null },
          payment: null,
          agreementSnapshot: null,
          statusValues: ['AWAITING_HANDOVER', 'COMPLETED', 'DISPUTED', 'CANCELLED', 'EXPIRED'],
          meeting: null,
          cancellation: null,
          dispute: null,
          completedAt: null,
          endedAt: null,
          endedReason: null,
          updatedAt: '2026-12-27T10:00:00.000Z',
        },
        request_id: 'r',
      }),
    )
    await openDeal()

    expect(screen.getAllByText('Updating').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Confirm my side' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel deal' })).not.toBeInTheDocument()
  })

  it('leaves out meeting tools where meetings can’t know the deal', async () => {
    setApiModeOverride('hybrid')
    const mocked = {
      auth: 'mock',
      catalog: 'mock',
      discovery: 'mock',
      selling: 'mock',
      media: 'mock',
      offers: 'mock',
    } as const
    setAreaOverrides({ ...mocked, transactions: 'mock', meetings: 'live' })
    await openDeal()

    expect(screen.queryByRole('heading', { name: /meet/i })).not.toBeInTheDocument()
    expect(screen.queryByText('Arrange meeting')).not.toBeInTheDocument()
    expect(button('Confirm my side')).toBeInTheDocument()
  })
})
