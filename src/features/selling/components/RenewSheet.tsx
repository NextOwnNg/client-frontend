import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from '@heroui/react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { ActionButton } from '@/components/ui/ActionButton'
import { RadioCards } from '@/components/ui/RadioCards'
import { Sheet } from '@/components/ui/Sheet'
import { useListingAction } from '@/features/selling/api'
import { quickSellLabel } from '@/features/selling/listing-input'
import { errorMessage } from '@/lib/api/error-message'
import { copy } from '@/lib/copy/copy'
import type { OwnListing } from '@/types/api'

const renewSchema = z.object({ run: z.string().min(1, 'Choose how long Quick Sell runs.') })

type RenewForm = z.infer<typeof renewSchema>

/**
 * An expired listing comes back as Quick Sell with a fresh deadline (LST-04, QA-10): the live API requires a
 * Quick Sell length to renew (RenewListingDto).
 */
export function RenewSheet({
  listing,
  options,
  open,
  onOpenChange,
}: {
  listing: OwnListing
  options: number[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const renew = useListingAction()
  const { control, handleSubmit } = useForm<RenewForm>({
    resolver: zodResolver(renewSchema),
    defaultValues: { run: '' },
  })

  const submit = handleSubmit(async ({ run }) => {
    try {
      await renew.mutateAsync({ id: listing.id, action: 'renew', quickSellHours: Number(run) })
      toast.success('Listing renewed. It’s back on Explore.')
      onOpenChange(false)
    } catch {
      // Shown under the button from the mutation's error
    }
  })

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Renew listing"
      footer={
        <div className="flex w-full flex-col gap-2">
          {renew.isError && (
            <p role="alert" className="text-compact text-danger">
              {errorMessage(renew.error, 'We couldn’t renew it.')}
            </p>
          )}
          <ActionButton fullWidth isPending={renew.isPending} pendingLabel="Renewing…" onPress={() => void submit()}>
            Renew listing
          </ActionButton>
        </div>
      }
    >
      <p className="mb-4 text-body text-ink">
        “{listing.title}” goes back on Explore as Quick Sell and can take offers again, until the time you choose.
      </p>
      <Controller
        control={control}
        name="run"
        render={({ field, fieldState }) => (
          <RadioCards
            label="How long should Quick Sell run?"
            value={field.value}
            onChange={field.onChange}
            error={fieldState.error?.message}
            options={options.map((hours) => ({
              value: String(hours),
              title: `Quick Sell for ${quickSellLabel(hours)}`,
              description: 'Your deadline shows on the listing.',
            }))}
          />
        )}
      />
      <p className="mt-3 text-compact text-muted">{copy.quickSellNote}</p>
    </Sheet>
  )
}
