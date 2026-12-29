import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'
import { ChevronDown, SearchX } from 'lucide-react'
import type { ReactNode } from 'react'
import { PlainButton } from '@/components/ui/Button'
import { ListingRowSkeleton, ListingTileSkeleton } from '@/components/ui/Skeletons'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { useListings } from '@/features/listings/api'
import { ListingRow, ListingTile } from '@/features/listings/components/ListingCards'
import { sortLabels, sortOrder, type ListingFilters, type ListingSort } from '@/features/listings/filters'
import type { ListingSummary, Paginated } from '@/types/api'
import { useAutoLoad } from '@/hooks/useAutoLoad'
import { breakpoints, useMediaQuery } from '@/hooks/useMediaQuery'
import { cx } from '@/lib/cx'

const grid = 'grid grid-cols-1 gap-3 tablet:grid-cols-2 tablet:gap-4 desktop:grid-cols-3'

type ResultsQuery = UseInfiniteQueryResult<InfiniteData<Paginated<ListingSummary>, unknown>>

/** What a results grid says in its empty and error states. */
export type ResultsCopy = {
  loadError: string
  emptyTitle: string
  emptyBody?: ReactNode
  emptyAction?: ReactNode
  filteredTitle: string
  filteredBody: string
  order: string
}

const exploreCopy: ResultsCopy = {
  loadError: "We couldn't load items",
  emptyTitle: 'Nothing listed here yet',
  emptyBody: 'Be the first to list something in this area, or look across the whole city.',
  filteredTitle: 'No items match your search',
  filteredBody: 'Try fewer filters or another area. New items are listed every day.',
  order: 'newest first',
}

/**
 * Explore results (UX-02): rows on phones, tiles from 768px.
 * Every state leaves a next step: clear filters, retry, or load more.
 */
export function Results({
  filters,
  onClearFilters,
  onSortChange,
}: {
  filters: ListingFilters
  onClearFilters: () => void
  onSortChange: (sort: ListingSort) => void
}) {
  const query = useListings(filters)
  return (
    <ResultsGrid
      query={query}
      filters={filters}
      onClearFilters={onClearFilters}
      copy={{ ...exploreCopy, order: sortOrder[filters.sort] }}
      sortControl={<SortSelect value={filters.sort} onChange={onSortChange} />}
    />
  )
}

/** A native select: the phone's own picker. Not a filter, so it never shows as a chip. */
function SortSelect({ value, onChange }: { value: ListingSort; onChange: (sort: ListingSort) => void }) {
  return (
    <label className="flex items-center gap-2 text-compact text-muted">
      Sort by
      <span className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value as ListingSort)}
          className="min-h-11 cursor-pointer appearance-none rounded-control border border-border bg-surface py-1 pr-9 pl-3 text-compact font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {(Object.keys(sortLabels) as ListingSort[]).map((sort) => (
            <option key={sort} value={sort}>
              {sortLabels[sort]}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2" />
      </span>
    </label>
  )
}

/** A paged grid of listing cards for any listing search, with its loading, empty and error states. */
export function ResultsGrid({
  query,
  filters,
  onClearFilters,
  copy,
  sortControl,
}: {
  query: ResultsQuery
  filters: ListingFilters
  onClearFilters: () => void
  copy: ResultsCopy
  /** Shown beside the count. */
  sortControl?: ReactNode
}) {
  const tiles = useMediaQuery(breakpoints.tablet)
  const {
    data,
    isPending,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    isPlaceholderData,
  } = query
  const loadMore = useAutoLoad(
    () => void fetchNextPage(),
    Boolean(hasNextPage) && !isFetchingNextPage && !isFetchNextPageError,
  )

  if (isPending) {
    return (
      <div aria-busy="true" aria-label="Loading items" className={grid}>
        {Array.from({ length: 6 }, (_, i) =>
          tiles ? <ListingTileSkeleton key={i} /> : <ListingRowSkeleton key={i} />,
        )}
      </div>
    )
  }

  if (isError && !data) {
    return <ErrorState title={copy.loadError} onRetry={() => void refetch()} />
  }

  const items = data.pages.flatMap((p) => p.items)
  const total = data.pages[0]?.total ?? items.length
  const filtered = Object.values({ ...filters, sort: undefined }).some((v) =>
    Array.isArray(v) ? v.length > 0 : v !== undefined,
  )

  if (items.length === 0) {
    return (
      <EmptyState
        icon={SearchX}
        title={filtered ? copy.filteredTitle : copy.emptyTitle}
        body={filtered ? copy.filteredBody : copy.emptyBody}
        action={
          filtered ? (
            <PlainButton variant="secondary" onClick={onClearFilters}>
              Clear filters
            </PlainButton>
          ) : (
            copy.emptyAction
          )
        }
      />
    )
  }

  return (
    <section aria-labelledby="results-heading" className="flex flex-col gap-4">
      <h2 id="results-heading" className="sr-only">
        Results
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id="results-count" role="status" className="tabular text-compact text-muted">
          {total} {total === 1 ? 'item' : 'items'} · {copy.order}
        </p>
        {sortControl}
      </div>
      <ul
        aria-label="Results"
        className={cx(grid, 'transition-opacity duration-200', isPlaceholderData && 'opacity-60')}
      >
        {items.map((listing, i) => (
          <li key={listing.id} className="min-w-0">
            {tiles ? (
              <ListingTile listing={listing} priority={i < 4} />
            ) : (
              <ListingRow listing={listing} priority={i < 3} />
            )}
          </li>
        ))}
      </ul>
      {isFetchingNextPage && (
        <div aria-hidden className={grid}>
          {Array.from({ length: 3 }, (_, i) =>
            tiles ? <ListingTileSkeleton key={i} /> : <ListingRowSkeleton key={i} />,
          )}
        </div>
      )}
      {isFetchNextPageError ? (
        <div role="alert" className="flex flex-col items-center gap-2 py-4 text-center">
          <p className="text-compact text-muted">We couldn't load more items. The ones above are still up to date.</p>
          <PlainButton variant="secondary" onClick={() => void fetchNextPage()}>
            Try again
          </PlainButton>
        </div>
      ) : (
        hasNextPage &&
        !isFetchingNextPage && (
          <div ref={loadMore} className="flex justify-center py-2">
            <PlainButton variant="secondary" onClick={() => void fetchNextPage()}>
              Show more
            </PlainButton>
          </div>
        )
      )}
    </section>
  )
}
