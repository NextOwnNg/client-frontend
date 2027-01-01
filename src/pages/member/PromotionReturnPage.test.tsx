import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/router'
import { apiClient } from '@/lib/api/client'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { mockListings } from '@/mocks/db/listings'
import { renderWithProviders } from '@/test/utils'
import type { MediaRef, OwnListing } from '@/types/api'

/** A complete listing published by the sample member: live, or under review when `live` is false. */
async function publishedListing(live = true) {
  mockListings.publishLive(live)
  const form = new FormData()
  form.append('file', new File([new Uint8Array(2_000)], 'photo', { type: 'image/jpeg' }))
  form.append('width', '1600')
  form.append('height', '1200')
  form.append('alt', 'Front of the item')
  const photo = (await apiClient.post<{ data: MediaRef }>('/media', form)).data.data
  const {
    data: { data: draft },
  } = await apiClient.post<{ data: OwnListing }>('/listings', { title: 'Galaxy S21 · 128GB' })
  await apiClient.patch(`/listings/${draft.id}`, {
    categoryId: 'phones',
    categoryFields: { storage: '128GB', battery: '88' },
    photos: [photo],
    condition: 'GOOD',
    noDefects: true,
    repairs: 'None',
    accessories: 'Box and cable',
    ownershipConfirmed: true,
    modes: ['CASH'],
    askingKobo: 25_000_000,
    areaId: 'aba-central',
  })
  return (await apiClient.post<{ data: OwnListing }>(`/listings/${draft.id}/publish`)).data.data
}

async function startPromotion({ live = true, paid = true } = {}) {
  const listing = await publishedListing(live)
  const { promotionId } = (
    await apiClient.post<{ promotionId: string }>(`/listings/${listing.id}/promotion`, { packageId: 'p7' })
  ).data
  if (paid) await apiClient.post(`/mock-checkout/${promotionId}/pay`)
  return { listing, promotionId }
}

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))
afterEach(() => vi.useRealTimers())

describe('Checkout return page', () => {
  it('shows the listing promoted once paid', async () => {
    const { listing, promotionId } = await startPromotion()
    renderWithProviders(routes, { initialPath: `/promotions/${promotionId}/return` })

    expect(await screen.findByRole('heading', { level: 1, name: 'Your listing is promoted' })).toBeInTheDocument()
    expect(screen.getByText(/It shows as Promoted until/)).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'View listing' })).toHaveAttribute(
      'href',
      `/listings/${listing.slug}`,
    )
    expect(screen.getByRole('link', { name: 'My listings' })).toHaveAttribute('href', '/me/listings?tab=active')
  })

  it('says payment was received when the listing is not live yet', async () => {
    const { promotionId } = await startPromotion({ live: false })
    renderWithProviders(routes, { initialPath: `/promotions/${promotionId}/return` })

    expect(await screen.findByRole('heading', { level: 1, name: 'Payment received' })).toBeInTheDocument()
    expect(screen.getByText('Your 7 days start once the listing is live.')).toBeInTheDocument()
  })

  it('checks, then says payment wasn’t finished', async () => {
    const { promotionId } = await startPromotion({ paid: false })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderWithProviders(routes, { initialPath: `/promotions/${promotionId}/return` })

    expect(await screen.findByText('Checking your payment…')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(31_000))

    expect(await screen.findByRole('heading', { level: 1, name: 'Payment not finished' })).toBeInTheDocument()
    expect(screen.getByText(/You haven’t been charged/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('reopens the unfinished checkout from Try again', async () => {
    const { promotionId } = await startPromotion({ paid: false })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderWithProviders(routes, { initialPath: `/promotions/${promotionId}/return` })
    await screen.findByText('Checking your payment…')
    await act(() => vi.advanceTimersByTimeAsync(31_000))
    vi.useRealTimers()

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Sample payment page' })).toBeInTheDocument()
  })

  it('picks up a payment confirmed while it checks', async () => {
    const { promotionId } = await startPromotion({ paid: false })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderWithProviders(routes, { initialPath: `/promotions/${promotionId}/return` })
    await screen.findByText('Checking your payment…')

    await apiClient.post(`/mock-checkout/${promotionId}/pay`)
    await act(() => vi.advanceTimersByTimeAsync(2_100))

    expect(await screen.findByRole('heading', { level: 1, name: 'Your listing is promoted' })).toBeInTheDocument()
  })

  it('shows not found for someone else’s promotion', async () => {
    const { promotionId } = await startPromotion()
    mockAuth.signInAs('u-chidi')
    renderWithProviders(routes, { initialPath: `/promotions/${promotionId}/return` })

    expect(await screen.findByRole('heading', { name: 'We couldn’t find that payment' })).toBeInTheDocument()
  })

  it('goes round the pretend checkout', async () => {
    const { promotionId } = await startPromotion({ paid: false })
    renderWithProviders(routes, { initialPath: `/mock-checkout/${promotionId}` })

    expect(await screen.findByRole('heading', { level: 1, name: 'Sample payment page' })).toBeInTheDocument()
    expect(screen.getByText('₦3,000')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Pay' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Your listing is promoted' })).toBeInTheDocument()
  })
})
