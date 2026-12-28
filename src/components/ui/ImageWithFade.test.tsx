import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ImageWithFade } from '@/components/ui/ImageWithFade'

describe('ImageWithFade', () => {
  it('says “Photo unavailable” at once when there’s no photo to load', () => {
    render(<ImageWithFade src="" alt="iPhone 12" />)

    expect(screen.getByText('Photo unavailable')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'iPhone 12' })).not.toBeInTheDocument()
  })
})
