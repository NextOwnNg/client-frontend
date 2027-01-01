import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render as rtlRender, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { defaultFilters } from '@/features/listings/filters'
import { CategoryRail } from '@/features/listings/components/FilterChips'
import type { RuntimeConfig } from '@/types/api'

const render = (ui: ReactElement) =>
  rtlRender(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>)

describe('CategoryRail', () => {
  it('holds the chips’ place while the categories load, so the row doesn’t fill in late', () => {
    render(<CategoryRail filters={defaultFilters} onChange={vi.fn()} />)

    const row = screen.getByRole('group', { name: 'Categories' })
    expect(row.querySelectorAll('[data-chip-placeholder]')).toHaveLength(3)
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('drops the placeholders once the categories arrive', () => {
    const config = { categories: [{ id: 'phones', name: 'Phones' }] } as unknown as RuntimeConfig
    render(<CategoryRail filters={defaultFilters} config={config} onChange={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Phones' })).toBeInTheDocument()
    expect(document.querySelectorAll('[data-chip-placeholder]')).toHaveLength(0)
  })
})
