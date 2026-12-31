import { render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { AreaRoute } from '@/app/AreaRoute'
import { resetAreaOverrides, setApiModeOverride } from '@/lib/features'

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: <AreaRoute area="promotion" />,
        children: [{ path: '/promoted', element: <h1>Promoted listings</h1> }],
      },
    ],
    { initialEntries: [path] },
  )
  render(
    <HelmetProvider>
      <RouterProvider router={router} />
    </HelmetProvider>,
  )
}

afterEach(() => resetAreaOverrides())

describe('AreaRoute', () => {
  it('shows not found for a hidden area in live mode', async () => {
    setApiModeOverride('live')
    renderAt('/promoted')
    expect(await screen.findByRole('heading', { level: 1 })).not.toHaveTextContent('Promoted listings')
    expect(screen.queryByText('Promoted listings')).not.toBeInTheDocument()
  })

  it('shows the area in hybrid mode', async () => {
    setApiModeOverride('hybrid')
    renderAt('/promoted')
    expect(await screen.findByRole('heading', { name: 'Promoted listings' })).toBeInTheDocument()
  })
})
