import type { ReactNode } from 'react'
import { Gallery } from '@/features/listings/components/Gallery'
import { ConditionAndDefects } from '@/features/listings/components/ConditionAndDefects'
import { ListingBody } from '@/features/listings/components/ListingBody'
import { ListingHeader } from '@/features/listings/components/ListingHeader'
import { SellerCard } from '@/features/listings/components/SellerCard'
import type { ListingDetail } from '@/types/api'

export type ListingSection = 'photos' | 'trade' | 'condition' | 'details'

type ListingViewProps = {
  listing: ListingDetail
  /** False while a card's summary stands in for the detail: only summary fields are real. */
  full?: boolean
  /** The decision panel on desktop (offer actions, or publish in a preview). */
  panel?: ReactNode
  /** The sticky bar on phones. */
  bar?: ReactNode
  /** Per-section edit links in the wizard preview (FE-LST-06). */
  editLink?: (section: ListingSection) => ReactNode
  /** `h2` inside a page that has its own title (the wizard preview). */
  titleAs?: 'h1' | 'h2'
}

/**
 * The listing detail layout (FE-LDT-01), shared by the public page and the wizard's preview so buyers see
 * exactly what the owner previewed (FE-LST-06).
 */
export function ListingView({ listing, full = true, panel, bar, editLink, titleAs }: ListingViewProps) {
  return (
    <article className="pb-28 desktop:grid desktop:grid-cols-[minmax(0,1fr)_24rem] desktop:items-start desktop:gap-x-10 desktop:pb-0">
      <div className="flex flex-col gap-2 desktop:col-start-1 desktop:row-start-1">
        {editLink?.('photos')}
        <Gallery images={full ? listing.images : [listing.cover]} slug={listing.slug} />
      </div>

      <div className="mt-5 flex flex-col gap-5 desktop:sticky desktop:top-24 desktop:col-start-2 desktop:row-span-2 desktop:row-start-1 desktop:mt-0">
        <ListingHeader listing={listing} titleAs={titleAs} />
        {editLink?.('trade')}
        {full ? (
          <>
            <SellerCard listing={listing} />
            {editLink?.('condition')}
            <ConditionAndDefects listing={listing} />
            {panel}
          </>
        ) : (
          <div role="status" aria-label="Loading the rest of the listing" className="flex flex-col gap-3">
            <SectionSkeleton lines={2} avatar />
            <SectionSkeleton lines={3} />
          </div>
        )}
      </div>

      {full ? (
        <div className="mt-8 flex flex-col gap-2 desktop:col-start-1 desktop:row-start-2">
          {editLink?.('details')}
          <ListingBody listing={listing} />
        </div>
      ) : (
        <div aria-hidden className="mt-8 desktop:col-start-1 desktop:row-start-2">
          <SectionSkeleton lines={4} />
        </div>
      )}

      {full && bar}
    </article>
  )
}

/** A white card with pulsing lines, standing in for the seller, condition and description while they load. */
function SectionSkeleton({ lines, avatar = false }: { lines: number; avatar?: boolean }) {
  return (
    <div aria-hidden className="flex gap-3 rounded-card border border-border bg-surface p-4">
      {avatar && <div className="size-10 shrink-0 animate-pulse rounded-full bg-skeleton" />}
      <div className="flex flex-1 flex-col gap-2">
        {Array.from({ length: lines }, (_, i) => (
          <div
            key={i}
            className="h-3.5 animate-pulse rounded bg-skeleton"
            style={{ width: `${[70, 90, 55, 80][i % 4]}%` }}
          />
        ))}
      </div>
    </div>
  )
}
