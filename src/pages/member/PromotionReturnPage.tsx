import { SearchX } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Seo } from '@/components/seo/Seo'
import { ButtonLink, PlainButton } from '@/components/ui/Button'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { goToCheckout, usePromotion } from '@/features/promotion/api'
import { useOwnListing } from '@/features/selling/api'
import { isMissingOrPrivate } from '@/lib/api/error-checks'
import { formatWAT } from '@/lib/time/time'

const MY_LISTINGS = '/me/listings?tab=active'

/** `/promotions/:id/return`: where the payment partner sends the seller back after checkout. */
export function PromotionReturnPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { data: promotion, checking, isError, error, refetch } = usePromotion(id)
  const listing = useOwnListing(promotion?.status === 'running' ? promotion.listingId : undefined)

  if (isError && !promotion) {
    // Not found and not yours look the same (QA-16)
    if (isMissingOrPrivate(error)) {
      return (
        <>
          <Seo title="Payment" noindex />
          <EmptyState
            icon={SearchX}
            title="We couldn’t find that payment"
            body="It may have expired, or it isn’t one of yours."
            action={<ButtonLink to={MY_LISTINGS}>Go to My listings</ButtonLink>}
          />
        </>
      )
    }
    return <ErrorState title="We couldn't check your payment" onRetry={() => void refetch()} />
  }

  if (checking || !promotion) {
    return (
      <Outcome title="Checking your payment…" busy>
        <p className="text-body text-muted">This usually takes a few seconds.</p>
      </Outcome>
    )
  }

  switch (promotion.status) {
    case 'running':
      return (
        <Outcome title="Your listing is promoted">
          <p className="text-body text-muted">
            It shows as Promoted until{' '}
            {promotion.endsAt ? formatWAT(promotion.endsAt, { withTime: false }) : 'its days are used'}.
          </p>
          <div className="flex flex-wrap gap-3">
            {listing.data && <ButtonLink to={`/listings/${listing.data.slug}`}>View listing</ButtonLink>}
            <ButtonLink variant="secondary" to={MY_LISTINGS}>
              My listings
            </ButtonLink>
          </div>
        </Outcome>
      )
    case 'waiting':
      return (
        <Outcome title="Payment received">
          <p className="text-body text-muted">Your {promotion.days} days start once the listing is live.</p>
          <ButtonLink variant="secondary" to={MY_LISTINGS}>
            My listings
          </ButtonLink>
        </Outcome>
      )
    case 'awaiting_payment':
      return (
        <Outcome title="Payment not finished">
          <p className="text-body text-muted">You haven’t been charged. You can try again from My listings.</p>
          <div className="flex flex-wrap gap-3">
            {promotion.checkoutUrl && (
              <PlainButton onClick={() => goToCheckout(promotion.checkoutUrl!, navigate)}>Try again</PlainButton>
            )}
            <ButtonLink variant="secondary" to={MY_LISTINGS}>
              My listings
            </ButtonLink>
          </div>
        </Outcome>
      )
    case 'ended':
      return (
        <Outcome title="This promotion has ended">
          <p className="text-body text-muted">You can promote the listing again from My listings.</p>
          <ButtonLink variant="secondary" to={MY_LISTINGS}>
            My listings
          </ButtonLink>
        </Outcome>
      )
  }
}

function Outcome({ title, busy = false, children }: { title: string; busy?: boolean; children: ReactNode }) {
  return (
    // Announced as it changes from checking to the outcome
    <div aria-live="polite" aria-busy={busy} className="mx-auto flex w-full max-w-xl flex-col items-start gap-4 py-8">
      <Seo title="Payment" noindex />
      <h1 className="text-h2 text-ink tablet:text-h1">{title}</h1>
      {children}
    </div>
  )
}
