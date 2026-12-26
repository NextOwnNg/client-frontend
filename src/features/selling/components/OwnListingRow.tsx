import { ImageOff } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Deadline } from '@/components/domain/Deadline'
import { Price } from '@/components/domain/Price'
import { ButtonLink, PlainButton } from '@/components/ui/Button'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { PromotedBadge } from '@/features/promotion/components/PromotedBadge'
import { promotionLine } from '@/features/promotion/promotion-line'
import { useDiscardDraft, useListingAction } from '@/features/selling/api'
import { reviewCopy } from '@/features/selling/copy'
import { isResubmission, needsChanges, ownListingStatus } from '@/lib/copy/status'
import { formatWAT } from '@/lib/time/time'
import type { OwnListing } from '@/types/api'

const PromoteSheet = lazy(() =>
  import('@/features/promotion/components/PromoteSheet').then((m) => ({ default: m.PromoteSheet })),
)
const RenewSheet = lazy(() =>
  import('@/features/selling/components/RenewSheet').then((m) => ({ default: m.RenewSheet })),
)

function metaLine(listing: OwnListing) {
  const date = (iso?: string) => (iso ? formatWAT(iso, { withTime: false }) : '')
  switch (listing.status) {
    case 'DRAFT':
      return `Last saved ${date(listing.updatedAt)}`
    case 'PENDING_REVIEW':
      return isResubmission(listing) ? reviewCopy.resubmitted : 'We’re checking it against the community rules.'
    case 'RESERVED':
      return 'Reserved for an agreed deal. Agreed terms won’t change if you edit.'
    case 'EXPIRED':
      return listing.urgencyEndsAt ? `Quick Sell ended ${date(listing.urgencyEndsAt)}` : 'This listing has ended.'
    default:
      return listing.publishedAt ? `Listed ${date(listing.publishedAt)}` : ''
  }
}

/** One of the owner's listings with what they can do next (FE-LST-08). */
export function OwnListingRow({ listing, quickSellOptions }: { listing: OwnListing; quickSellOptions: number[] }) {
  const [confirm, setConfirm] = useState<'close' | 'discard' | null>(null)
  const [renewing, setRenewing] = useState(false)
  const [promoting, setPromoting] = useState(false)
  const action = useListingAction()
  const discard = useDiscardDraft()
  const status = ownListingStatus(listing)
  const sentBack = needsChanges(listing)
  const cover = listing.photos[0]
  const { id, slug } = listing
  const live = listing.status === 'ACTIVE'
  const closed = ['CLOSED', 'COMPLETED', 'REMOVED'].includes(listing.status)
  const promotion = listing.promotion
  const promoted = live && promotion?.status === 'running'
  const promotionText = promotionLine(promotion)
  // One promotion at a time: offered again only once the last has ended
  const canPromote = live && (!promotion || promotion.status === 'ended')

  return (
    <li className="flex gap-3 rounded-card border border-border bg-surface p-3 tablet:gap-4 tablet:p-4">
      <div className="size-20 shrink-0 overflow-hidden rounded-control bg-cloud tablet:size-24">
        {cover ? (
          <img src={cover.url} alt="" loading="lazy" className="size-full object-cover" />
        ) : (
          <span className="flex size-full items-center justify-center text-muted">
            <ImageOff aria-hidden className="size-6" />
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {live && listing.urgencyEndsAt ? (
            <Deadline endsAt={listing.urgencyEndsAt} variant="compact" />
          ) : (
            <StatusBadge tone={status.tone} icon={status.icon}>
              {status.label}
            </StatusBadge>
          )}
          {promoted && <PromotedBadge />}
        </div>
        <p className="truncate text-body font-semibold text-ink">{listing.title.trim() || 'Untitled draft'}</p>
        {listing.modes.length > 0 && <Price kobo={listing.modes.includes('CASH') ? listing.askingKobo : null} />}
        {sentBack ? (
          <>
            <p className="text-compact font-semibold text-ink">{listing.review?.reasonLabel}</p>
            {listing.review?.message && (
              <blockquote className="border-l-2 border-warning pl-3 text-compact break-words text-ink">
                <span className="sr-only">{reviewCopy.messageLabel}: </span>
                {listing.review.message}
              </blockquote>
            )}
          </>
        ) : (
          <p className="text-compact text-muted">{metaLine(listing)}</p>
        )}
        {promotionText && (
          <p className="text-compact text-ink">
            {promotionText.text}
            {promotionText.hint && <span className="block text-muted">{promotionText.hint}</span>}
          </p>
        )}
        <div className="mt-1 flex flex-wrap gap-2">
          {sentBack && (
            <>
              <ButtonLink to={`/listings/${id}/edit`} size="sm">
                {reviewCopy.editAndResubmit}
              </ButtonLink>
              <PlainButton variant="tertiary" size="sm" onClick={() => setConfirm('discard')}>
                Discard
              </PlainButton>
            </>
          )}
          {listing.status === 'DRAFT' && !sentBack && (
            <>
              <ButtonLink to={`/listings/${id}/edit`} size="sm">
                Continue
              </ButtonLink>
              <PlainButton variant="tertiary" size="sm" onClick={() => setConfirm('discard')}>
                Discard
              </PlainButton>
            </>
          )}
          {listing.status === 'EXPIRED' && (
            <PlainButton size="sm" onClick={() => setRenewing(true)}>
              Renew
            </PlainButton>
          )}
          {listing.status === 'PENDING_REVIEW' && (
            <ButtonLink to={`/listings/${id}/edit?step=preview`} variant="secondary" size="sm">
              Preview
            </ButtonLink>
          )}
          {canPromote && (
            <PlainButton size="sm" onClick={() => setPromoting(true)}>
              {promotion ? 'Promote again' : 'Promote'}
            </PlainButton>
          )}
          {(live || listing.status === 'RESERVED' || closed) && listing.status !== 'REMOVED' && (
            <ButtonLink to={`/listings/${slug}`} variant="secondary" size="sm">
              View
            </ButtonLink>
          )}
          {!closed && listing.status !== 'DRAFT' && (
            <ButtonLink to={`/listings/${id}/edit`} variant="secondary" size="sm">
              Edit
            </ButtonLink>
          )}
          {(live || listing.status === 'PENDING_REVIEW' || listing.status === 'EXPIRED') && (
            <PlainButton variant="tertiary" size="sm" onClick={() => setConfirm('close')}>
              Close
            </PlainButton>
          )}
        </div>
      </div>

      <ConfirmModal
        open={confirm === 'close'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Close this listing?"
        body="It stops showing on Explore and can’t take new offers. You can still see it under Closed."
        confirmLabel="Close listing"
        pendingLabel="Closing…"
        tone="danger"
        onConfirm={async () => {
          await action.mutateAsync({ id, action: 'close' })
        }}
      />
      <ConfirmModal
        open={confirm === 'discard'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Discard this draft?"
        body="The draft and its photos are deleted. This can’t be undone."
        confirmLabel="Discard draft"
        pendingLabel="Discarding…"
        tone="danger"
        onConfirm={async () => {
          await discard.mutateAsync(id)
        }}
      />
      {promoting && (
        <Suspense fallback={null}>
          <PromoteSheet listing={listing} open={promoting} onOpenChange={setPromoting} />
        </Suspense>
      )}
      {renewing && (
        <Suspense fallback={null}>
          <RenewSheet listing={listing} options={quickSellOptions} open={renewing} onOpenChange={setRenewing} />
        </Suspense>
      )}
    </li>
  )
}
