import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { FilterPanel } from '@/features/listings/components/FilterPanel'
import { defaultFilters, type ListingFilters } from '@/features/listings/filters'
import { runtimeConfig } from '@/mocks/fixtures/config'

// The pilot has three cities (Aba, Umuahia, Port Harcourt); one of them stands in for a single-city setup
const oneCity = {
  ...runtimeConfig,
  cities: runtimeConfig.cities.filter((c) => c.id === 'aba'),
  areas: runtimeConfig.areas.filter((a) => a.cityId === 'aba'),
}

describe('Filter panel: cities', () => {
  it('has no city choice when there is one city', () => {
    render(<FilterPanel filters={defaultFilters} onChange={vi.fn()} config={oneCity} />)

    expect(screen.queryByRole('group', { name: 'City' })).not.toBeInTheDocument()
  })

  it('offers each city, and only the chosen city’s areas', async () => {
    const onChange = vi.fn<(next: ListingFilters) => void>()
    const { rerender } = render(<FilterPanel filters={defaultFilters} onChange={onChange} config={runtimeConfig} />)

    await userEvent.click(
      within(screen.getByRole('group', { name: 'City' })).getByRole('checkbox', { name: 'Port Harcourt' }),
    )
    const next = onChange.mock.calls[0]![0]
    expect(next.cities).toEqual(['port-harcourt'])

    rerender(<FilterPanel filters={next} onChange={onChange} config={runtimeConfig} />)
    const areas = within(screen.getByRole('group', { name: 'Area' }))
    expect(areas.getAllByRole('checkbox')).toHaveLength(1)
    expect(areas.getByRole('checkbox', { name: /Central Port Harcourt/ })).toBeInTheDocument()
  })
})
