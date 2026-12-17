import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Deadline } from '@/components/domain/Deadline'
import { Price } from '@/components/domain/Price'
import { AreaLabel } from '@/components/domain/TrustModule'
import { ImageWithFade } from '@/components/ui/ImageWithFade'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { usePrefetchListing } from '@/features/listings/api'
import { PromotedBadge } from '@/features/promotion/components/PromotedBadge'
import { conditionLabel, isAvailable, listingStatus } from '@/lib/copy/status'
import { cx } from '@/lib/cx'
import { coverTransitionName } from '@/lib/view-transition'
import type { ListingSummary } from '@/types/api'

/** Swap-ok tag when a cash listing also takes swaps; swap-only listings already say "Open to swap". */
function ModeTag({ listing }: { listing: ListingSummary }) {
  if (listing.acceptedModes.includes('SWAP') && listing.askingKobo !== null) {
    return (
      <span className="shrink-0 rounded-full bg-mint px-2 text-caption leading-6 font-semibold whitespace-nowrap text-action">
        Swap ok
      </span>
    )
  }
  return null
}

/**
 * Link to a listing: starts loading its detail on hover or touch (PRD §12) and morphs the cover photo
 * into the detail gallery with a view transition.
 */
function CardLink({
  listing,
  className,
  children,
}: {
  listing: ListingSummary
  className: string
  children: ReactNode
}) {
  const prefetch = usePrefetchListing()
  const warm = () => void prefetch(listing.slug)

  return (
    <Link
      to={`/listings/${listing.slug}`}
      viewTransition
      onPointerEnter={warm}
      onTouchStart={warm}
      onFocus={warm}
      className={className}
    >
      {children}
    </Link>
  )
}

/**
 * Explore row: photo, a Teal left rule, then the facts on a 24px rhythm.
 * Unavailable listings stay visible but read as unavailable at a glance.
 */
export function ListingRow({ listing, priority }: { listing: ListingSummary; priority?: boolean }) {
  const available = isAvailable(listing.status)
  const status = listingStatus(listing.status)
  // Paid placement is only ever claimed for something buyers can still make offers on
  const promoted = listing.promoted && available

  return (
    <CardLink
      listing={listing}
      className="group flex h-30 w-full min-w-0 overflow-hidden rounded-card border border-border bg-surface transition-[transform,border-color] duration-120 ease-out active:scale-[0.98] pointer-fine:hover:border-action/40"
    >
      <ImageWithFade
        src={listing.cover.url}
        alt={listing.cover.alt}
        sizes="112px"
        priority={priority}
        transitionName={coverTransitionName(listing.slug)}
        className={cx('h-full w-24 shrink-0 min-[380px]:w-28', !available && 'opacity-60 grayscale-40')}
        aspect="auto"
      />
      <div className="relative flex min-w-0 flex-1 flex-col py-3 pr-3 pl-4">
        <span aria-hidden className="absolute top-3 bottom-3 left-0 w-0.5 rounded-full bg-action" />
        <div className="flex min-w-0 items-center gap-2">
          <h3 className={cx('min-w-0 truncate text-body font-semibold', available ? 'text-ink' : 'text-muted')}>
            {listing.title}
          </h3>
          {promoted && <PromotedBadge className="shrink-0" />}
        </div>
        <p className="truncate text-compact leading-6 text-muted">
          {conditionLabel(listing.condition)}
          {listing.defectSummary && ` · ${listing.defectSummary}`}
        </p>
        <div className="mt-auto flex min-w-0 items-center justify-between gap-2">
          {available ? (
            <Price kobo={listing.askingKobo} />
          ) : (
            <StatusBadge tone={status.tone} icon={status.icon}>
              {status.label}
            </StatusBadge>
          )}
          {available &&
            (listing.urgencyEndsAt ? (
              <Deadline endsAt={listing.urgencyEndsAt} variant="compact" />
            ) : (
              <ModeTag listing={listing} />
            ))}
        </div>
        <AreaLabel name={listing.areaName} className="sr-only" />
      </div>
    </CardLink>
  )
}

/** Grid card for wider screens, photo on top. */
export function ListingTile({ listing, priority }: { listing: ListingSummary; priority?: boolean }) {
  const available = isAvailable(listing.status)
  const status = listingStatus(listing.status)
  // Paid placement is only ever claimed for something buyers can still make offers on
  const promoted = listing.promoted && available

  return (
    <CardLink
      listing={listing}
      className="group flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface transition-[transform,border-color,box-shadow] duration-120 ease-out active:scale-[0.98] pointer-fine:hover:border-action/40 pointer-fine:hover:shadow-card"
    >
      <span className="relative">
        <ImageWithFade
          src={listing.cover.url}
          alt={listing.cover.alt}
          sizes="(min-width: 1440px) 300px, (min-width: 1024px) 280px, 50vw"
          priority={priority}
          transitionName={coverTransitionName(listing.slug)}
          className={cx(!available && 'opacity-60 grayscale-40')}
        />
        {!available && (
          <StatusBadge tone={status.tone} icon={status.icon} className="absolute top-2 left-2 shadow-card">
            {status.label}
          </StatusBadge>
        )}
        {available && listing.urgencyEndsAt && (
          <Deadline endsAt={listing.urgencyEndsAt} variant="compact" className="absolute top-2 left-2" />
        )}
        {promoted && <PromotedBadge className="absolute top-2 right-2 shadow-card" />}
      </span>
      <div className="relative flex flex-col py-3 pr-3 pl-4">
        <span aria-hidden className="absolute top-3 bottom-3 left-0 w-0.5 rounded-full bg-action" />
        <h3 className={cx('truncate text-body font-semibold', available ? 'text-ink' : 'text-muted')}>
          {listing.title}
        </h3>
        <p className="truncate text-compact leading-6 text-muted">
          {conditionLabel(listing.condition)} · {listing.areaName}
        </p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          {available ? (
            <Price kobo={listing.askingKobo} />
          ) : (
            <span className="text-compact text-muted">Not accepting offers</span>
          )}
          {available && <ModeTag listing={listing} />}
        </div>
      </div>
    </CardLink>
  )
}
