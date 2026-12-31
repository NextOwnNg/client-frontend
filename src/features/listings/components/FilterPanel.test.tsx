import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { FilterPanel } from '@/features/listings/components/FilterPanel'
import { defaultFilters, type ListingFilters } from '@/features/listings/filters'
import { runtimeConfig } from '@/mocks/fixtures/config'

const twoCities = {
  ...runtimeConfig,
  cities: [...runtimeConfig.cities, { id: 'second', name: '[Second City]' }],
  areas: [...runtimeConfig.areas, { id: 'harbour', name: '[Second Area] Harbour', cityId: 'second' }],
}

describe('Filter panel: cities', () => {
  it('has no city choice when there is one city', () => {
    render(<FilterPanel filters={defaultFilters} onChange={vi.fn()} config={runtimeConfig} />)

    expect(screen.queryByRole('group', { name: 'City' })).not.toBeInTheDocument()
  })

  it('offers each city, and only the chosen city’s areas', async () => {
    const onChange = vi.fn<(next: ListingFilters) => void>()
    const { rerender } = render(<FilterPanel filters={defaultFilters} onChange={onChange} config={twoCities} />)

    await userEvent.click(
      within(screen.getByRole('group', { name: 'City' })).getByRole('checkbox', { name: '[Second City]' }),
    )
    const next = onChange.mock.calls[0]![0]
    expect(next.cities).toEqual(['second'])

    rerender(<FilterPanel filters={next} onChange={onChange} config={twoCities} />)
    const areas = within(screen.getByRole('group', { name: 'Area' }))
    expect(areas.getAllByRole('checkbox')).toHaveLength(1)
    expect(areas.getByRole('checkbox', { name: /Harbour/ })).toBeInTheDocument()
  })
})
