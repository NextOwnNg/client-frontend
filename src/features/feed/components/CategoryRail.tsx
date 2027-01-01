import { Link } from 'react-router'
import { InlineRetry } from '@/components/ui/States'
import { useRuntimeConfig } from '@/features/config/api'

/** Desktop side rail on the feed: one tap to Explore, filtered to a category. */
export function CategoryRail() {
  const { data, isError, refetch } = useRuntimeConfig()
  return (
    <nav aria-label="Browse by category" className="rounded-card border border-border bg-surface p-4">
      <h2 className="text-compact font-semibold text-ink">Browse by category</h2>
      {data ? (
        <ul className="mt-2 flex flex-col">
          {data.categories.map((c) => (
            <li key={c.id}>
              <Link
                to={`/explore?category=${encodeURIComponent(c.id)}`}
                className="flex min-h-10 items-center rounded-control px-2 text-compact text-ink transition-colors duration-120 pointer-fine:hover:bg-mint"
              >
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      ) : isError ? (
        <div className="mt-2">
          <InlineRetry message="We couldn’t load the categories." onRetry={() => void refetch()} />
        </div>
      ) : (
        <div role="status" aria-label="Loading the categories" className="mt-2 flex flex-col">
          {[45, 60, 40, 55].map((width) => (
            <div key={width} aria-hidden className="flex min-h-10 items-center px-2">
              <div className="h-3.5 animate-pulse rounded bg-skeleton" style={{ width: `${width}%` }} />
            </div>
          ))}
        </div>
      )}
    </nav>
  )
}
