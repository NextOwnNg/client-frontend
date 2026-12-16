import { lazy, Suspense, useCallback, useState } from 'react'
import { BackToTop } from '@/components/layout/BackToTop'
import { Seo } from '@/components/seo/Seo'
import { ButtonLink } from '@/components/ui/Button'
import {
  ActiveChips,
  CategoryRail,
  ChipRow,
  FiltersButton,
  ModeToggles,
} from '@/features/listings/components/FilterChips'
import { ResultsGrid, type ResultsCopy } from '@/features/listings/components/Results'
import { SearchBox } from '@/features/listings/components/SearchBox'
import { defaultFilters } from '@/features/listings/filters'
import { useUrlFilters } from '@/features/listings/use-url-filters'
import { usePromotedListingsPaged } from '@/features/promotion/api'
import { promotionCopy } from '@/features/promotion/copy'
import { breakpoints, useMediaQuery } from '@/hooks/useMediaQuery'

const loadFilterPanel = () => import('@/features/listings/components/FilterPanel')
const FilterRail = lazy(() => loadFilterPanel().then((m) => ({ default: m.FilterRail })))
const FilterSheet = lazy(() => loadFilterPanel().then((m) => ({ default: m.FilterSheet })))

const copy: ResultsCopy = {
  loadError: "We couldn't load promoted listings",
  emptyTitle: 'No promoted listings right now.',
  emptyBody: 'Everything listed near you is on Explore.',
  emptyAction: <ButtonLink to="/explore">Go to Explore</ButtonLink>,
  filteredTitle: 'No promoted listings match your search',
  filteredBody: 'Try fewer filters, or look at everything on Explore.',
  order: 'most recently promoted first',
}

/** `/promoted`: every promoted listing, with Explore's filters. Linked from Explore's Promoted row. */
export function PromotedPage() {
  const { filters, setFilters, config } = useUrlFilters()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetMounted, setSheetMounted] = useState(false)
  const desktop = useMediaQuery(breakpoints.desktop)
  const clear = useCallback(() => setFilters({ ...defaultFilters }), [setFilters])
  const query = usePromotedListingsPaged(filters)

  return (
    <>
      <Seo title="Promoted listings" noindex />
      <div className="desktop:grid desktop:grid-cols-[15rem_minmax(0,1fr)] desktop:gap-10">
        {desktop && (
          <Suspense fallback={<div aria-hidden />}>
            <FilterRail filters={filters} onChange={setFilters} config={config} />
          </Suspense>
        )}

        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-h2 text-ink tablet:text-h1">Promoted listings</h1>
            <p className="text-body text-muted">{promotionCopy.whyBody}</p>
          </div>
          <SearchBox
            key={filters.q ?? ''}
            defaultValue={filters.q}
            onSearch={(q) => setFilters({ ...filters, q: q || undefined })}
            onCategory={(category) => setFilters({ ...filters, q: undefined, categories: [category] })}
            className="desktop:max-w-xl"
          />

          {!desktop && (
            <div className="flex flex-col gap-2">
              <CategoryRail filters={filters} config={config} onChange={setFilters} />
              <ChipRow label="Trade type">
                <FiltersButton
                  filters={filters}
                  onPress={() => {
                    setSheetMounted(true)
                    setSheetOpen(true)
                  }}
                  onPreload={loadFilterPanel}
                />
                <span aria-hidden className="my-2 w-px shrink-0 bg-border" />
                <ModeToggles filters={filters} onChange={setFilters} />
              </ChipRow>
            </div>
          )}

          <ActiveChips filters={filters} config={config} onChange={setFilters} />
          <ResultsGrid query={query} filters={filters} onClearFilters={clear} copy={copy} />
        </div>
      </div>
      <BackToTop />

      {!desktop && sheetMounted && (
        <Suspense fallback={null}>
          <FilterSheet
            open={sheetOpen}
            onOpenChange={setSheetOpen}
            filters={filters}
            onApply={setFilters}
            config={config}
          />
        </Suspense>
      )}
    </>
  )
}
