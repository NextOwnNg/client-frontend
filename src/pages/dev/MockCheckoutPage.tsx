import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router'
import { Seo } from '@/components/seo/Seo'
import { Banner } from '@/components/ui/Banner'
import { ButtonLink, PlainButton } from '@/components/ui/Button'
import { ErrorState } from '@/components/ui/States'
import { promotionKeys, usePromotion } from '@/features/promotion/api'
import { apiClient } from '@/lib/api/client'
import { errorMessage } from '@/lib/api/error-message'
import { formatNaira } from '@/lib/money/money'

/**
 * Mock API only: stands in for the payment partner's hosted checkout. A real provider shows its own page
 * and confirms payment to the server; here **Pay** does that confirmation directly.
 */
export function MockCheckoutPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: promotion, isPending, isError, refetch } = usePromotion(id)
  const backToApp = () => void navigate(`/promotions/${id}/return`, { replace: true })
  const pay = useMutation({
    mutationFn: () => apiClient.post(`/mock-checkout/${id}/pay`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: promotionKeys.one(id) })
      backToApp()
    },
  })

  if (isPending)
    return <div aria-busy="true" aria-label="Loading" className="h-48 animate-pulse rounded-card bg-skeleton" />
  if (isError) return <ErrorState title="We couldn't open this payment" onRetry={() => void refetch()} />

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 py-8">
      <Seo title="Sample payment page" noindex />
      <div className="flex flex-col gap-1">
        <h1 className="text-h2 text-ink tablet:text-h1">Sample payment page</h1>
        <p className="text-body text-muted">
          Sample data: nothing is charged. This stands in for our payment partner’s page.
        </p>
      </div>

      <dl className="flex flex-col gap-2 rounded-card bg-cloud p-4 ring-1 ring-border">
        <div className="flex justify-between gap-4">
          <dt className="text-body text-muted">Promotion</dt>
          <dd className="text-body text-ink">{promotion.days} days</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-body text-muted">Amount</dt>
          <dd className="text-body font-semibold text-ink">{formatNaira(promotion.priceKobo)}</dd>
        </div>
      </dl>

      {promotion.status !== 'awaiting_payment' ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-body text-ink">This payment is no longer open.</p>
          <ButtonLink variant="secondary" to="/me/listings?tab=active">
            Go to My listings
          </ButtonLink>
        </div>
      ) : (
        <>
          {pay.isError && <Banner tone="danger" title={errorMessage(pay.error, 'The payment didn’t go through.')} />}
          <div className="flex flex-wrap gap-3">
            <PlainButton onClick={() => pay.mutate()} pending={pay.isPending} pendingLabel="Paying…">
              Pay
            </PlainButton>
            <PlainButton variant="secondary" onClick={backToApp} disabled={pay.isPending}>
              Cancel
            </PlainButton>
          </div>
        </>
      )}
    </div>
  )
}
