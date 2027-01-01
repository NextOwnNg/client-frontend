import { Gamepad2, Laptop, Refrigerator, Shapes, Smartphone, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { InlineRetry } from '@/components/ui/States'
import type { Category } from '@/types/api'

const categoryIcons: Record<string, LucideIcon> = {
  phones: Smartphone,
  laptops: Laptop,
  gaming: Gamepad2,
  home: Refrigerator,
}

/** `categories` is undefined while they load; `onRetry` is set when loading them failed. */
export function CategoryShortcuts({ categories, onRetry }: { categories?: Category[]; onRetry?: () => void }) {
  if (categories?.length === 0) return null
  return (
    <nav aria-label="Browse by category" className="flex flex-col gap-3">
      <h2 className="text-h3 text-ink tablet:text-h2">Browse by category</h2>
      {onRetry ? (
        <InlineRetry message="We couldn’t load the categories." onRetry={onRetry} />
      ) : !categories ? (
        <div
          role="status"
          aria-label="Loading the categories"
          className="grid grid-cols-2 gap-2 tablet:grid-cols-4 tablet:gap-3"
        >
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              aria-hidden
              className="flex min-h-14 items-center gap-3 rounded-control border border-border bg-surface px-3"
            >
              <div className="size-9 shrink-0 animate-pulse rounded-full bg-skeleton" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-skeleton" />
            </div>
          ))}
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-2 tablet:grid-cols-4 tablet:gap-3">
          {categories.map((c) => {
            const Icon = categoryIcons[c.id] ?? Shapes
            return (
              <li key={c.id}>
                <Link
                  to={`/explore?category=${encodeURIComponent(c.id)}`}
                  className="flex min-h-14 items-center gap-3 rounded-control border border-border bg-surface px-3 text-compact font-semibold text-ink transition-[border-color,transform] duration-120 ease-out outline-none focus-visible:ring-2 focus-visible:ring-focus active:scale-[0.97] pointer-fine:hover:border-action/50"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-mint text-action">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <span className="min-w-0">{c.name}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </nav>
  )
}
