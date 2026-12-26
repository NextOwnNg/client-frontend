import { Seo } from '@/components/seo/Seo'
import { Banner } from '@/components/ui/Banner'
import { ButtonLink } from '@/components/ui/Button'
import { ListingView } from '@/features/listings/components/ListingView'
import { inputToDetail, ownToInput } from '@/features/selling/listing-input'
import type { OwnListing, PublicSeller, RuntimeConfig } from '@/types/api'

/** Where a published listing can be seen by buyers. */
const PUBLIC = ['ACTIVE', 'RESERVED', 'EXPIRED', 'CLOSED', 'COMPLETED']

/**
 * A listing that's no longer a draft, opened at its edit address. The server changes drafts only, so this shows
 * the listing as it is, says why it can't change, and points to what can (closing, from My listings).
 */
export function LockedListing({
  listing,
  seller,
  config,
}: {
  listing: OwnListing
  seller: PublicSeller
  config: RuntimeConfig
}) {
  const detail = inputToDetail(ownToInput(listing), {
    id: listing.id,
    slug: listing.slug,
    status: listing.status,
    publishedAt: listing.publishedAt ?? listing.updatedAt,
    urgencyEndsAt: listing.urgencyEndsAt,
    seller,
    config,
  })
  const underReview = listing.status === 'PENDING_REVIEW'

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6">
      <Seo title={listing.title || 'Your listing'} noindex />
      <h1 className="text-h2 text-ink tablet:text-h1">{listing.title || 'Your listing'}</h1>
      <Banner tone="info" title="Published listings can’t be edited">
        {underReview
          ? 'It’s being reviewed, and we’ll let you know the outcome. If something needs to change, close it and list the item again.'
          : 'Its details stay as buyers saw them. To change something, close it and list the item again.'}
      </Banner>
      <div className="flex flex-wrap gap-2">
        <ButtonLink to="/me/listings" variant="secondary">
          Back to My listings
        </ButtonLink>
        {PUBLIC.includes(listing.status) && (
          <ButtonLink to={`/listings/${listing.slug}`} variant="tertiary">
            View on NextOwn
          </ButtonLink>
        )}
      </div>
      <div className="rounded-feature border border-dashed border-border p-3 tablet:p-5">
        <ListingView listing={detail} titleAs="h2" />
      </div>
    </div>
  )
}
