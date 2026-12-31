import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ImageWithFade } from '@/components/ui/ImageWithFade'

const fallback = (container: HTMLElement) => container.querySelector('img[src="/brand/fallback/listing.webp"]')

describe('ImageWithFade', () => {
  it('shows the fallback picture and “Photo unavailable” at once when there’s no photo to load', () => {
    const { container } = render(<ImageWithFade src="" alt="iPhone 12" />)

    expect(screen.getByText('Photo unavailable')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'iPhone 12' })).not.toBeInTheDocument()
    // Decorative: the caption says what it means
    expect(fallback(container)).toHaveAttribute('alt', '')
  })

  it('swaps a photo that fails to load for the fallback picture', () => {
    const { container } = render(<ImageWithFade src="https://r2.example/gone.webp" alt="iPhone 12" />)

    fireEvent.error(screen.getByRole('img', { name: 'iPhone 12' }))

    expect(fallback(container)).toBeInTheDocument()
    expect(screen.getByText('Photo unavailable')).toBeInTheDocument()
  })

  it('leaves the words out where the frame is too small for them (gallery thumbnails)', () => {
    const { container } = render(<ImageWithFade src="" alt="" aspect="1/1" caption={false} />)

    expect(fallback(container)).toBeInTheDocument()
    expect(screen.queryByText('Photo unavailable')).not.toBeInTheDocument()
  })
})
