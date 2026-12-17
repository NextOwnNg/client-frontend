import { useId, useState } from 'react'
import { ListingRow } from '@/features/listings/components/ListingCards'
import { PromotedBadge } from '@/features/promotion/components/PromotedBadge'
import { promotionCopy } from '@/features/promotion/copy'
import type { ListingSummary } from '@/types/api'

/** A promoted listing among Feed posts: a listing card marked Sponsored, with why it's there. */
export function SponsoredCard({ listing }: { listing: ListingSummary }) {
  const [open, setOpen] = useState(false)
  const whyId = useId()

  return (
    <article aria-label={`Sponsored: ${listing.title}`} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PromotedBadge label="Sponsored" />
        <button
          type="button"
          aria-expanded={open}
          aria-controls={whyId}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex min-h-11 items-center text-compact font-semibold text-action underline-offset-4 hover:underline"
        >
          {promotionCopy.whyTitle}
        </button>
      </div>
      <p id={whyId} hidden={!open} className="text-compact text-muted">
        {promotionCopy.whyBody}
      </p>
      {/* The badge above already says Sponsored; the card itself stays an ordinary listing card */}
      <ListingRow listing={{ ...listing, promoted: false }} />
    </article>
  )
}
