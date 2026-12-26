import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { z } from 'zod'
import { ActionButton } from '@/components/ui/ActionButton'
import { Sheet } from '@/components/ui/Sheet'
import { useRuntimeConfig } from '@/features/config/api'
import { goToCheckout, useStartPromotion } from '@/features/promotion/api'
import { GetMoreViews } from '@/features/promotion/components/GetMoreViews'
import { promotionCopy } from '@/features/promotion/copy'
import { errorMessage } from '@/lib/api/error-message'
import type { OwnListing } from '@/types/api'

const promoteSchema = z.object({ packageId: z.string().min(1) })

type PromoteForm = z.infer<typeof promoteSchema>

/** Promoting a live listing from My listings: choose a package, then pay with the payment partner. */
export function PromoteSheet({
  listing,
  open,
  onOpenChange,
}: {
  listing: OwnListing
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()
  const packages = useRuntimeConfig().data?.promotionPackages ?? []
  const start = useStartPromotion()
  const { control, handleSubmit } = useForm<PromoteForm>({
    resolver: zodResolver(promoteSchema),
    defaultValues: { packageId: packages[0]?.id ?? '' },
  })
  const packageId = useWatch({ control, name: 'packageId' })
  const chosen = packages.find((p) => p.id === packageId)

  const submit = handleSubmit(async ({ packageId }) => {
    try {
      const { checkoutUrl } = await start.mutateAsync({ listingId: listing.id, packageId })
      goToCheckout(checkoutUrl, navigate)
    } catch {
      // Shown above the button from the mutation's error; the sheet stays open
    }
  })

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Promote ${listing.title}`}
      footer={
        <div className="flex w-full flex-col gap-2">
          {start.isError && (
            <p role="alert" className="text-compact text-danger">
              {errorMessage(start.error, 'We couldn’t start payment.')}
            </p>
          )}
          <ActionButton
            fullWidth
            isPending={start.isPending}
            pendingLabel="Starting payment…"
            isDisabled={!chosen}
            onPress={() => void submit()}
          >
            {chosen ? promotionCopy.pay(chosen.priceKobo) : promotionCopy.getMoreViews}
          </ActionButton>
        </div>
      }
    >
      <Controller
        control={control}
        name="packageId"
        render={({ field }) => (
          <GetMoreViews
            packages={packages}
            value={field.value}
            onChange={(id) => field.onChange(id ?? '')}
            optional={false}
          />
        )}
      />
    </Sheet>
  )
}
