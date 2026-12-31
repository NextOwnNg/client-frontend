import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { photoForm, useMyListings, useSaveListing } from '@/features/selling/api'
import { emptyListingInput } from '@/features/selling/listing-input'
import { mockAuth, SAMPLE_MEMBER_ID } from '@/mocks/db/auth'
import { CHANGES_SAMPLE_ID } from '@/mocks/db/listings'
import { server } from '@/test/msw/server'

function wrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)
}

afterEach(() => server.events.removeAllListeners())

describe('selling on the live contract', () => {
  it('reads the member’s listings out of the envelope, with no promotion unless the mock has one', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    const { result } = renderHook(() => useMyListings(), { wrapper: wrapper() })

    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(result.current.data!.length).toBeGreaterThan(0)
    expect(result.current.data!.every((l) => l.promotion === null || typeof l.promotion === 'object')).toBe(true)
    expect(result.current.data!.find((l) => l.id === CHANGES_SAMPLE_ID)?.review?.outcome).toBe('changes_needed')
  })

  it('saves only the wizard’s fields, with photos as id and alt', async () => {
    mockAuth.signInAs(SAMPLE_MEMBER_ID)
    let body: Record<string, unknown> = {}
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'PATCH') {
        void request
          .clone()
          .json()
          .then((b: Record<string, unknown>) => (body = b))
      }
    })
    const { result } = renderHook(() => useSaveListing(), { wrapper: wrapper() })
    const photo = { id: 'm1', url: 'https://x/m1.webp', alt: 'Front', width: 2048, height: 1536 }

    const saved = await act(() =>
      result.current.mutateAsync({
        id: CHANGES_SAMPLE_ID,
        input: { ...emptyListingInput, title: 'Switch', photos: [photo] },
      }),
    )

    expect(saved.title).toBe('Switch')
    await waitFor(() => expect(body.photos).toEqual([{ id: 'm1', alt: 'Front' }]))
    expect(Object.keys(body).sort()).toEqual(
      Object.keys(emptyListingInput)
        .filter((k) => k !== 'ownershipDeclaration')
        .sort(),
    )
  })

  it('uploads a photo as just the file and its alt text, the two fields the server takes', () => {
    const form = photoForm({ blob: new Blob(['x'], { type: 'image/webp' }), width: 2048, height: 1536, alt: 'Front' })

    expect([...form.keys()]).toEqual(['file', 'alt'])
    expect(form.get('alt')).toBe('Front')
    expect((form.get('file') as File).name).toBe('photo.webp')
  })
})
