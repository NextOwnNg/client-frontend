import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/router'
import { apiClient } from '@/lib/api/client'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { mockListings } from '@/mocks/db/listings'
import { renderWithProviders } from '@/test/utils'
import type * as Compress from '@/lib/images/compress'
import type { MediaRef, OwnListing } from '@/types/api'

vi.mock('@/lib/images/compress', async (original) => ({
  ...(await original<typeof Compress>()),
  preparePhoto: (file: File) => Promise.resolve({ blob: file, width: 1600, height: 1200 }),
}))

const tools = () => screen.getByRole('region', { name: 'Developer tools' })

async function completeDraft() {
  const form = new FormData()
  form.append('file', new File([new Uint8Array(100)], 'p.jpg', { type: 'image/jpeg' }))
  const photo = (await apiClient.post<{ data: MediaRef }>('/media', form)).data.data
  const {
    data: { data },
  } = await apiClient.post<{ data: OwnListing }>('/listings', {
    title: 'Galaxy S21 · 128GB',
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
  return data
}

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))

describe('Promoted listings, the whole round through the mock', () => {
  it('lists with a promotion, pays, sees it promoted, then sees it end', async () => {
    const user = userEvent.setup()
    mockListings.publishLive(true)
    const draft = await completeDraft()
    const { router } = renderWithProviders(routes, { initialPath: `/listings/${draft.id}/edit?step=preview` })

    // Chooses a week of promotion and publishes
    const choices = await screen.findByRole('radiogroup', { name: 'Get more views' })
    await user.click(within(choices).getByRole('radio', { name: '7 days · ₦3,000' }))
    await user.click(screen.getAllByRole('button', { name: 'Publish and pay ₦3,000' })[0]!)

    // Pays on the pretend payment page and comes back
    await screen.findByRole('heading', { level: 1, name: 'Sample payment page' })
    await user.click(screen.getByRole('button', { name: 'Pay' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Your listing is promoted' })).toBeInTheDocument()

    // Explore shows it in the Promoted row
    await router.navigate('/explore')
    const row = await screen.findByRole('region', { name: 'Promoted' })
    expect(await within(row).findByRole('heading', { name: 'Galaxy S21 · 128GB' })).toBeInTheDocument()

    // Its time runs out
    await user.click(await screen.findByRole('button', { name: 'Sample data' }))
    await user.click(within(tools()).getByRole('button', { name: 'End my newest promotion' }))
    expect(within(tools()).getByText('Your newest promotion has ended.')).toBeInTheDocument()

    await router.navigate('/notifications')
    expect(await screen.findByRole('link', { name: /Your promotion has ended/ })).toBeInTheDocument()
  })

  it('says when there is no promotion to act on', async () => {
    const user = userEvent.setup()
    renderWithProviders(routes, { initialPath: '/me/listings' })
    await screen.findByRole('heading', { level: 1, name: 'My listings' })

    await user.click(await screen.findByRole('button', { name: 'Sample data' }))
    await user.click(within(tools()).getByRole('button', { name: 'End my newest promotion' }))
    expect(within(tools()).getByText('You have no promotion running.')).toBeInTheDocument()

    await user.click(within(tools()).getByRole('button', { name: 'Move promotion clocks forward a day' }))
    expect(within(tools()).getByText('You have no promotion running.')).toBeInTheDocument()
  })
})
