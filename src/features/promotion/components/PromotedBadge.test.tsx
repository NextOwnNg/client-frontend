import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PromotedBadge } from '@/features/promotion/components/PromotedBadge'

describe('PromotedBadge', () => {
  it('reads "Promoted" by default and "Sponsored" in the feed', () => {
    const { rerender } = render(<PromotedBadge />)
    expect(screen.getByText('Promoted')).toBeInTheDocument()

    rerender(<PromotedBadge label="Sponsored" />)
    expect(screen.getByText('Sponsored')).toBeInTheDocument()
  })
})
