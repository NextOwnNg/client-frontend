import { screen, waitFor, within } from '@testing-library/react'
import { listingsDb } from '@/mocks/db/listings'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/router'
import { apiClient } from '@/lib/api/client'
import { copy } from '@/lib/copy/copy'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { CHANGES_SAMPLE_ID, mockListings } from '@/mocks/db/listings'
import { server } from '@/test/msw/server'
import { renderWithProviders } from '@/test/utils'
import type * as Compress from '@/lib/images/compress'
import type { ListingInput, MediaRef, OwnListing } from '@/types/api'

vi.mock('@/lib/images/compress', async (original) => ({
  ...(await original<typeof Compress>()),
  preparePhoto: (file: File) => Promise.resolve({ blob: file, width: 1600, height: 1200 }),
}))

const path = (router: { state: { location: { pathname: string; search: string } } }) =>
  router.state.location.pathname + router.state.location.search

async function uploadedPhoto() {
  const form = new FormData()
  form.append('file', new File([new Uint8Array(100)], 'p.jpg', { type: 'image/jpeg' }))
  return (await apiClient.post<{ data: MediaRef }>('/media', form)).data.data
}

async function seedDraft(input: Partial<ListingInput>) {
  const {
    data: { data },
  } = await apiClient.post<{ data: OwnListing }>('/listings', input)
  return data
}

async function openWizard(target: string) {
  const utils = renderWithProviders(routes, { initialPath: target })
  await screen.findByRole('heading', { level: 1 })
  return utils
}

const continueButton = () => screen.getByRole('button', { name: 'Continue' })

beforeEach(() => mockAuth.signInAs(SAMPLE_MEMBER_ID))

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

describe('when the listing settings can’t load', () => {
  it('says so and tries again, instead of loading forever', async () => {
    const server500 = failCategories()
    renderWithProviders(routes, { initialPath: '/listings/new' })

    const retry = await screen.findByRole('button', { name: 'Try again' })
    server500.recover()
    await userEvent.click(retry)

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })
})

describe('Listing wizard: steps and drafts', () => {
  it('starts on photos and basics, with the step in the URL', async () => {
    const { router } = await openWizard('/listings/new')

    expect(screen.getByRole('heading', { level: 1, name: 'List an item' })).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument()
    expect(path(router)).toBe('/listings/new')
  })

  it('checks only the current step on Continue, with a summary that leads to each problem', async () => {
    await openWizard('/listings/new')

    await userEvent.click(continueButton())

    const summary = await screen.findByRole('alert')
    expect(summary).toHaveFocus()
    expect(
      within(summary).getByRole('button', { name: 'Add at least 1 photo of the actual item.' }),
    ).toBeInTheDocument()
    expect(within(summary).getByRole('button', { name: 'Choose a category.' })).toBeInTheDocument()
    expect(within(summary).queryByText(/condition/i)).not.toBeInTheDocument()
  })

  it('creates a draft on the first change, then keeps saving it', async () => {
    const { router } = await openWizard('/listings/new')

    await userEvent.type(screen.getByRole('textbox', { name: 'Title' }), 'Galaxy S21')

    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/listings\/l-.+\/edit$/), { timeout: 3000 })
    expect(await screen.findByText('Draft saved')).toBeInTheDocument()
    const id = router.state.location.pathname.split('/')[2]!
    await waitFor(async () =>
      expect((await apiClient.get<{ data: OwnListing }>(`/me/listings/${id}`)).data.data.title).toBe('Galaxy S21'),
    )
  })

  it('keeps a photo that was still uploading when the draft was created', async () => {
    server.use(
      http.post('/api/v1/media', async () => {
        await delay(1800)
        return undefined
      }),
    )
    const { router } = await openWizard('/listings/new')

    await userEvent.upload(
      screen.getByLabelText('Add photos', { selector: 'input' }),
      new File([new Uint8Array(100)], 'front.jpg', { type: 'image/jpeg' }),
    )
    await userEvent.type(screen.getByRole('textbox', { name: 'Title' }), 'Galaxy S21')
    await waitFor(() => expect(router.state.location.pathname).toMatch(/\/edit$/), { timeout: 3000 })

    const id = router.state.location.pathname.split('/')[2]!
    await waitFor(
      async () =>
        expect((await apiClient.get<{ data: OwnListing }>(`/me/listings/${id}`)).data.data.photos).toHaveLength(1),
      { timeout: 5000 },
    )
  })

  it('brings a draft back after a reload', async () => {
    const draft = await seedDraft({ title: 'Galaxy S21', categoryId: 'phones' })

    await openWizard(`/listings/${draft.id}/edit`)

    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Galaxy S21')
    expect(screen.getByRole('radio', { name: /Phones/ })).toBeChecked()
  })

  it('says when a save fails, keeps the values, and retries', async () => {
    const draft = await seedDraft({ title: 'Galaxy' })
    server.use(http.patch('/api/v1/listings/:id', () => HttpResponse.error(), { once: true }))
    await openWizard(`/listings/${draft.id}/edit`)

    await userEvent.type(screen.getByRole('textbox', { name: 'Title' }), ' S21')

    expect(await screen.findByText('Couldn’t save', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Galaxy S21')
    await userEvent.click(screen.getByRole('button', { name: 'Retry save' }))
    expect(await screen.findByText('Draft saved')).toBeInTheDocument()
  })

  it('shows the chosen category’s own fields, with "Not known" where allowed', async () => {
    const draft = await seedDraft({ title: 'Galaxy S21' })
    await openWizard(`/listings/${draft.id}/edit`)

    await userEvent.click(screen.getByRole('radio', { name: /Phones/ }))
    const storage = screen.getByRole('combobox', { name: 'Storage' })
    expect(within(storage).getByRole('option', { name: 'Not known' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Battery health' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: /Home/ }))
    expect(screen.queryByRole('combobox', { name: 'Storage' })).not.toBeInTheDocument()
  })

  it('moves between steps with Continue and Back', async () => {
    const photo = await uploadedPhoto()
    const draft = await seedDraft({
      title: 'Galaxy S21',
      categoryId: 'home',
      photos: [photo],
    })
    const { router } = await openWizard(`/listings/${draft.id}/edit`)

    await userEvent.click(continueButton())
    await waitFor(() => expect(path(router)).toBe(`/listings/${draft.id}/edit?step=condition`))
    expect(await screen.findByText('Step 2 of 4')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(path(router)).toBe(`/listings/${draft.id}/edit`))
  })

  it('treats "No defects to disclose" and a defect list as either-or', async () => {
    const draft = await seedDraft({ title: 'Galaxy S21' })
    await openWizard(`/listings/${draft.id}/edit?step=condition`)

    expect(screen.getByRole('textbox', { name: 'Defects' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: 'No defects to disclose' }))
    expect(screen.queryByRole('textbox', { name: 'Defects' })).not.toBeInTheDocument()
  })

  it('asks who owns the item, and shows buyers a listing for the owner as on their behalf', async () => {
    const draft = await seedDraft({ title: 'Galaxy S21' })
    await openWizard(`/listings/${draft.id}/edit?step=condition`)

    const question = screen.getByRole('radiogroup', { name: 'Do you own this item?' })
    expect(within(question).getByRole('radio', { name: /I own it/ })).toBeInTheDocument()
    await userEvent.click(within(question).getByRole('radio', { name: /I’m selling it for the owner/ }))

    await waitFor(() =>
      expect(listingsDb.own(draft.id)).toMatchObject({
        ownershipDeclaration: 'AUTHORISED_TO_SELL',
        ownershipConfirmed: true,
      }),
    )
  })

  it('shows a reserved listing read-only, since published details are fixed', async () => {
    mockAuth.signInAs('u-chidi')
    await openWizard('/listings/l10/edit')

    expect(screen.getByText('Published listings can’t be edited')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  })

  it('blocks a restricted member from listing, with the appeal path', async () => {
    mockAuth.setRestricted(true)
    renderWithProviders(routes, { initialPath: '/listings/new' })

    expect(await screen.findByText('Your account can’t list items right now')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  })
})

describe('Listing wizard: trade options', () => {
  async function openTrade(input: Partial<ListingInput> = {}) {
    const draft = await seedDraft({ title: 'Galaxy S21', ...input })
    await openWizard(`/listings/${draft.id}/edit?step=trade`)
    return draft
  }

  it('asks for a price for cash, and a wish or "Open to offers" for swaps', async () => {
    await openTrade()

    await userEvent.click(screen.getByRole('radio', { name: /Sell for cash/ }))
    expect(screen.getByRole('textbox', { name: 'Asking price' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'What would you like in a swap?' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: /^Swap/ }))
    expect(screen.queryByRole('textbox', { name: 'Asking price' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'What would you like in a swap?' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Open to offers/ })).toBeInTheDocument()
  })

  it('keeps focus on the choice when the fields below change', async () => {
    await openTrade()
    const both = screen.getByRole('radio', { name: /Sell or swap/ })

    await userEvent.click(both)
    expect(both).toHaveFocus()
  })

  it('refuses ₦0, a swap with no wish, and Quick Sell without a deadline', async () => {
    await openTrade({ modes: ['CASH', 'SWAP'], askingKobo: 0, quickSell: true, areaId: 'aba-central' })

    await userEvent.click(continueButton())

    const summary = await screen.findByRole('alert')
    expect(summary).toHaveTextContent('Enter an asking price above ₦0.')
    expect(summary).toHaveTextContent('Say what you’d like in a swap, or tick “Open to offers”.')
    expect(summary).toHaveTextContent('Choose how long Quick Sell runs.')
  })

  it('shows the Quick Sell end time in WAT and the honest note', async () => {
    await openTrade({ modes: ['CASH'], askingKobo: 10_000_000 })

    await userEvent.click(screen.getByRole('checkbox', { name: 'Use Quick Sell' }))
    await userEvent.click(screen.getByRole('radio', { name: '48 hours' }))

    expect(screen.getByText(copy.quickSellNote)).toBeInTheDocument()
    expect(screen.getByText(/If you publish now, it ends .* WAT\./)).toBeInTheDocument()
  })
})

describe('Listing wizard: preview and publish', () => {
  async function completeDraft(title = 'Galaxy S21 · 128GB') {
    const photo = await uploadedPhoto()
    return seedDraft({
      title,
      categoryId: 'phones',
      categoryFields: { storage: '128GB', battery: '88' },
      photos: [photo],
      condition: 'GOOD',
      defects: ['Small scratch on the back'],
      repairs: 'None',
      accessories: 'Box and cable',
      ownershipConfirmed: true,
      modes: ['CASH'],
      askingKobo: 25_000_000,
      areaId: 'aba-central',
    })
  }

  it('shows the real listing page with an Edit link for each section', async () => {
    const draft = await completeDraft()
    await openWizard(`/listings/${draft.id}/edit?step=preview`)

    expect(screen.getByText('Preview: this is how buyers will see your listing')).toBeInTheDocument()
    // FE-TRU-05: the rules are linked where the seller publishes
    const rules = screen.getByRole('list', { name: 'Rules and safety' })
    expect(within(rules).getByRole('link', { name: 'Prohibited items' })).toHaveAttribute(
      'href',
      '/community-rules#prohibited',
    )
    expect(screen.getByRole('heading', { name: 'Galaxy S21 · 128GB' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Condition and defects' })).toBeInTheDocument()
    expect(screen.getByText('₦250,000')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit condition and defects' })).toHaveAttribute(
      'href',
      `/listings/${draft.id}/edit?step=condition`,
    )
    expect(screen.getByRole('link', { name: 'Edit photos' })).toHaveAttribute('href', `/listings/${draft.id}/edit`)
  })

  it('publishes for review and says what happens next', async () => {
    const draft = await completeDraft()
    await openWizard(`/listings/${draft.id}/edit?step=preview`)

    await userEvent.click(screen.getAllByRole('button', { name: 'Publish listing' })[0]!)

    expect(await screen.findByRole('heading', { name: 'Your listing is being reviewed' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to My listings' })).toHaveAttribute('href', '/me/listings?tab=active')
  })

  it('says when a listing goes live straight away', async () => {
    mockListings.publishLive(true)
    const draft = await completeDraft()
    await openWizard(`/listings/${draft.id}/edit?step=preview`)

    await userEvent.click(screen.getAllByRole('button', { name: 'Publish listing' })[0]!)

    expect(await screen.findByRole('heading', { name: 'Your listing is live' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View listing' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/listings\/galaxy-s21/),
    )
  })

  it('lists what is still missing, each linked to its step', async () => {
    const draft = await seedDraft({ title: 'Galaxy S21', categoryId: 'home' })
    const { router } = await openWizard(`/listings/${draft.id}/edit?step=preview`)

    await userEvent.click(screen.getAllByRole('button', { name: 'Publish listing' })[0]!)

    const summary = await screen.findByRole('alert')
    const conditionLink = within(summary).getByRole('button', { name: 'Condition: Choose the item’s condition.' })
    expect(within(summary).getByRole('button', { name: /Photos and basics: Add at least 1 photo/ })).toBeInTheDocument()
    await userEvent.click(conditionLink)
    await waitFor(() => expect(router.state.location.search).toBe('?step=condition'))
  })

  it('shows the server’s reasons when it refuses to publish', async () => {
    server.use(
      http.post('/api/v1/listings/:id/publish', () =>
        HttpResponse.json(
          { code: 'VALIDATION_ERROR', field_errors: { title: 'That title isn’t allowed.' } },
          { status: 422 },
        ),
      ),
    )
    const draft = await completeDraft()
    await openWizard(`/listings/${draft.id}/edit?step=preview`)

    await userEvent.click(screen.getAllByRole('button', { name: 'Publish listing' })[0]!)

    expect(
      await screen.findByRole('button', { name: 'Photos and basics: That title isn’t allowed.' }),
    ).toBeInTheDocument()
  })

  it('refuses a second listing of the same item, with a way to the first', async () => {
    const first = await completeDraft()
    await apiClient.post(`/listings/${first.id}/publish`)
    const second = await completeDraft()
    await openWizard(`/listings/${second.id}/edit?step=preview`)

    await userEvent.click(screen.getAllByRole('button', { name: 'Publish listing' })[0]!)

    expect(await screen.findByText('You already have this item listed')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit it instead' })).toHaveAttribute('href', `/listings/${first.id}/edit`)
  })

  it('shows a published listing read-only instead of a form that can’t save (the server changes drafts only)', async () => {
    await openWizard('/listings/l1/edit?step=trade')

    expect(screen.getByRole('heading', { level: 1, name: 'iPhone 12 Pro · 128GB' })).toBeInTheDocument()
    expect(screen.getByText('Published listings can’t be edited')).toBeInTheDocument()
    expect(screen.getByText(/close it and list the item again/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Asking price' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View on NextOwn' })).toHaveAttribute(
      'href',
      '/listings/iphone-12-pro-128gb',
    )
    expect(screen.getByRole('link', { name: 'Back to My listings' })).toHaveAttribute('href', '/me/listings')
  })

  it('says when the listing changed elsewhere while publishing, and reloads it', async () => {
    const API = import.meta.env.VITE_API_BASE_URL
    server.use(
      http.post(`${API}/listings/:id/publish`, () =>
        HttpResponse.json(
          { code: 'INVALID_STATE', message: 'The listing changed during submission.' },
          { status: 409 },
        ),
      ),
    )
    let reads = 0
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'GET' && request.url.endsWith(`/me/listings/${CHANGES_SAMPLE_ID}`)) reads++
    })
    await openWizard(`/listings/${CHANGES_SAMPLE_ID}/edit?step=preview`)
    const before = reads

    await userEvent.click((await screen.findAllByRole('button', { name: 'Resubmit for review' }))[0]!)

    expect(await screen.findByText(/This listing changed since you opened it/)).toBeInTheDocument()
    await waitFor(() => expect(reads).toBeGreaterThan(before))
    server.events.removeAllListeners()
  })
})

describe('Listing wizard: promotion on the preview step', () => {
  async function completeDraft() {
    const photo = await uploadedPhoto()
    return seedDraft({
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
  }
  const choices = () => screen.getByRole('radiogroup', { name: 'Get more views' })

  it('offers promotion on the preview step, off by default', async () => {
    const draft = await completeDraft()
    await openWizard(`/listings/${draft.id}/edit?step=preview`)

    expect(within(choices()).getByRole('radio', { name: 'No thanks' })).toBeChecked()
    expect(within(choices()).getByRole('radio', { name: '7 days · ₦3,000' })).not.toBeChecked()
    expect(screen.getByText(/marked Promoted/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Publish listing' }).length).toBeGreaterThan(0)
  })

  it('publishes, then goes to checkout for the chosen package', async () => {
    const draft = await completeDraft()
    await openWizard(`/listings/${draft.id}/edit?step=preview`)

    await userEvent.click(within(choices()).getByRole('radio', { name: '7 days · ₦3,000' }))
    await userEvent.click(screen.getAllByRole('button', { name: 'Publish and pay ₦3,000' })[0]!)

    expect(await screen.findByRole('heading', { level: 1, name: 'Sample payment page' })).toBeInTheDocument()
    expect(screen.getByText('₦3,000')).toBeInTheDocument()
    const { status } = (await apiClient.get<{ data: OwnListing }>(`/me/listings/${draft.id}`)).data.data
    expect(['ACTIVE', 'PENDING_REVIEW']).toContain(status)
  })

  it('still publishes when payment can’t start', async () => {
    server.use(http.post('/api/v1/listings/:id/promotion', () => HttpResponse.json({}, { status: 500 })))
    const draft = await completeDraft()
    await openWizard(`/listings/${draft.id}/edit?step=preview`)

    await userEvent.click(within(choices()).getByRole('radio', { name: '7 days · ₦3,000' }))
    await userEvent.click(screen.getAllByRole('button', { name: 'Publish and pay ₦3,000' })[0]!)

    expect(await screen.findByRole('heading', { name: 'Your listing is being reviewed' })).toBeInTheDocument()
    expect(screen.getByText('We couldn’t start payment. You can promote it from My listings.')).toBeInTheDocument()
  })

  it('doesn’t offer promotion when resubmitting', async () => {
    await openWizard(`/listings/${CHANGES_SAMPLE_ID}/edit?step=preview`)
    await screen.findAllByRole('button', { name: 'Resubmit for review' })
    expect(screen.queryByRole('radiogroup', { name: 'Get more views' })).not.toBeInTheDocument()
  })

  it('hides the choice when there are no packages', async () => {
    const { runtimeConfig } = await import('@/mocks/fixtures/config')
    server.use(http.get('/api/v1/config', () => HttpResponse.json({ ...runtimeConfig, promotionPackages: [] })))
    const draft = await completeDraft()
    await openWizard(`/listings/${draft.id}/edit?step=preview`)

    expect(screen.getAllByRole('button', { name: 'Publish listing' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('radiogroup', { name: 'Get more views' })).not.toBeInTheDocument()
  })
})

describe('Listing wizard: a listing sent back for changes', () => {
  const message =
    'The photos are too dark to see the condition of the buttons. Please add two clear photos taken in daylight.'

  it('shows why the listing was sent back while it is being fixed', async () => {
    await openWizard(`/listings/${CHANGES_SAMPLE_ID}/edit`)

    const notice = await screen.findByText('Changes needed: Photos missing or unclear')
    const box = notice.closest('[role="status"]') as HTMLElement
    expect(within(box).getByText(message)).toBeInTheDocument()
    expect(within(box).getByText(/Make your changes, then resubmit/)).toBeInTheDocument()
  })

  it('keeps the reason in view on every step', async () => {
    await openWizard(`/listings/${CHANGES_SAMPLE_ID}/edit?step=condition`)

    expect(await screen.findByText('Changes needed: Photos missing or unclear')).toBeInTheDocument()
  })

  it('resubmits for review and says it will be checked again', async () => {
    await openWizard(`/listings/${CHANGES_SAMPLE_ID}/edit?step=preview`)

    expect(screen.queryAllByRole('button', { name: 'Publish listing' })).toHaveLength(0)
    await userEvent.click((await screen.findAllByRole('button', { name: 'Resubmit for review' }))[0]!)

    expect(await screen.findByRole('heading', { level: 1, name: 'Thanks, we’ll check it again' })).toBeInTheDocument()
    expect(screen.getByText(/We’ll let you know once it’s been reviewed/)).toBeInTheDocument()
  })

  it('shows no notice on an ordinary draft', async () => {
    await openWizard('/listings/l-draft-sample/edit?step=preview')

    expect(screen.queryByText(/^Changes needed/)).not.toBeInTheDocument()
    expect((await screen.findAllByRole('button', { name: 'Publish listing' })).length).toBeGreaterThan(0)
  })
})
