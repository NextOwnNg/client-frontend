/** Loading shapes that match the real layouts, so nothing shifts when content arrives. */

export function ListingRowSkeleton() {
  return (
    <div aria-hidden className="flex h-30 overflow-hidden rounded-card border border-border bg-surface">
      <div className="w-28 shrink-0 animate-pulse bg-mint" />
      <div className="flex flex-1 flex-col gap-2 p-3 pl-4">
        <div className="h-4 w-3/4 animate-pulse rounded bg-skeleton" />
        <div className="h-3.5 w-1/2 animate-pulse rounded bg-skeleton" />
        <div className="mt-auto h-5 w-1/3 animate-pulse rounded bg-skeleton" />
      </div>
    </div>
  )
}

export function ListingTileSkeleton() {
  return (
    <div aria-hidden className="overflow-hidden rounded-card border border-border bg-surface">
      <div className="aspect-[4/3] animate-pulse bg-mint" />
      <div className="flex flex-col gap-2 p-3">
        <div className="h-4 w-3/4 animate-pulse rounded bg-skeleton" />
        <div className="h-5 w-1/3 animate-pulse rounded bg-skeleton" />
      </div>
    </div>
  )
}

/**
 * A whole page still loading (its code, or the session check): a heading, a search-sized bar and a few cards.
 * It fills the screen so the footer stays below the fold instead of jumping up, then down again. It shows at once
 * (no easing-in delay), since it takes over from the identical placeholder in index.html.
 */
export function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex min-h-[70dvh] flex-col gap-4">
      <div aria-hidden className="flex flex-col gap-4">
        <div className="h-8 w-2/5 max-w-64 animate-pulse rounded bg-skeleton" />
        <div className="h-12 w-full max-w-xl animate-pulse rounded-control bg-skeleton" />
        <ListingRowSkeleton />
        <ListingRowSkeleton />
        <ListingRowSkeleton />
      </div>
    </div>
  )
}

/** Rows of a choice list (areas, categories) still loading: a tick box and a label line per row. */
export function ChoiceRowsSkeleton({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden className="flex min-h-11 items-center gap-3">
          <div className="size-5 shrink-0 animate-pulse rounded-small bg-skeleton" />
          <div className="h-3.5 animate-pulse rounded bg-skeleton" style={{ width: `${[40, 55, 35, 48][i % 4]}%` }} />
        </div>
      ))}
    </div>
  )
}
