import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { ListingTile } from '@/features/listings/components/ListingCards'
import { serializeFilters, type ListingFilters } from '@/features/listings/filters'
import { usePromotedListings } from '@/features/promotion/api'

const ROW_LIMIT = 10

/**
 * Explore's Promoted row: promoted listings matching the current search, scrolling sideways.
 * Extra, never blocking: nothing shows while it loads, if it fails, or when nothing matches.
 */
export function PromotedRow({ filters }: { filters: ListingFilters }) {
  const { data: listings } = usePromotedListings(filters, { limit: ROW_LIMIT })
  if (!listings?.length) return null
  const search = serializeFilters(filters).toString()

  return (
    <section aria-label="Promoted" className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-h3 text-ink">Promoted</h2>
        <Link
          to={`/promoted${search ? `?${search}` : ''}`}
          aria-label="See all promoted listings"
          className="inline-flex min-h-11 items-center gap-1 text-compact font-semibold text-action underline-offset-4 hover:underline"
        >
          See all
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
      <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 tablet:mx-0 tablet:px-0">
        {listings.map((listing) => (
          <li key={listing.id} className="w-56 shrink-0 snap-start tablet:w-64">
            <ListingTile listing={listing} />
          </li>
        ))}
      </ul>
    </section>
  )
}
