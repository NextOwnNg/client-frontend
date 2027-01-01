import { ChevronRight, UserRound } from 'lucide-react'
import { Link } from 'react-router'
import { AvatarLink } from '@/components/domain/AvatarLink'
import { AreaLabel, TrustModule } from '@/components/domain/TrustModule'
import type { ListingDetail } from '@/types/api'

export function SellerCard({ listing }: { listing: ListingDetail }) {
  const { seller } = listing
  return (
    <section
      aria-labelledby="seller-heading"
      className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4"
    >
      <h2 id="seller-heading" className="text-caption font-semibold text-muted">
        Listed by
      </h2>
      <div className="flex items-center gap-3">
        <AvatarLink to={`/users/${seller.id}`} name={seller.displayName} src={seller.avatarUrl} />
        <div className="flex min-w-0 flex-col">
          <Link
            to={`/users/${seller.id}`}
            className="truncate text-body font-semibold text-ink underline-offset-4 hover:underline"
          >
            {seller.displayName}
          </Link>
          <AreaLabel name={seller.areaName} />
        </div>
        <Link
          to={`/users/${seller.id}`}
          aria-label={`See ${seller.displayName}’s profile`}
          className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1 text-compact font-semibold text-action underline-offset-4 hover:underline"
        >
          Profile
          <ChevronRight aria-hidden className="size-4" />
        </Link>
      </div>
      {listing.listedOnBehalfOfOwner && (
        <p className="flex items-start gap-1.5 text-compact text-ink">
          <UserRound aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          Listed on behalf of the owner
        </p>
      )}
      <TrustModule emailConfirmed={seller.emailConfirmed} reviewCount={seller.reviewCount} rating={seller.rating} />
    </section>
  )
}
