import { Button } from '@heroui/react'
import { Info } from 'lucide-react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { OfferSum } from '@/components/domain/OfferSum'
import { ActionButton } from '@/components/ui/ActionButton'
import { MoneyField } from '@/components/ui/MoneyField'
import { RadioCards } from '@/components/ui/RadioCards'
import { Sheet } from '@/components/ui/Sheet'
import { TextAreaField } from '@/components/ui/TextAreaField'
import {
  diffVersions,
  NOTE_MAX,
  offerSum,
  partsOf,
  toPayload,
  tradeSentence,
  validateTerms,
  viewerPays,
} from '@/features/offers/offer-terms'
import type { FieldErrors } from '@/features/selling/listing-input'
import { copy } from '@/lib/copy/copy'
import { addFieldIssues, flattenErrors } from '@/lib/forms/form-errors'
import type { CashDirection, Offer, OfferTerms, OfferVersion } from '@/types/api'

/**
 * The last look before accepting (FE-OFF-08): the full terms of the exact version being accepted, and what
 * accepting does. The version is fixed when the sheet opens, so a counter that arrives meanwhile can't slip in.
 */
export function AcceptSheet({
  offer,
  version,
  open,
  pending,
  onOpenChange,
  onConfirm,
}: {
  offer: Offer
  version: OfferVersion
  open: boolean
  pending: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  const parts = partsOf(offer, version)
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
      title="Accept this offer?"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 tablet:flex-row tablet:justify-end">
          <Button
            variant="tertiary"
            isDisabled={pending}
            onPress={() => onOpenChange(false)}
            className="w-full tablet:w-auto"
          >
            Cancel
          </Button>
          <ActionButton
            isPending={pending}
            pendingLabel="Accepting…"
            onPress={onConfirm}
            className="w-full tablet:w-auto"
          >
            Accept offer
          </ActionButton>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-body font-semibold text-ink">{tradeSentence(parts, offer.viewerRole)}</p>
        <OfferSum {...offerSum(parts, offer.viewerRole)} heading={`Version ${version.number}, worked out`} />
        <ul className="flex flex-col gap-2 text-compact text-ink">
          <li className="flex items-start gap-2">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-action" />
            Accepting reserves both items for this deal and closes other offers on them.
          </li>
          <li className="flex items-start gap-2">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-action" />
            {copy.handoverCaution}
          </li>
        </ul>
      </div>
    </Sheet>
  )
}

type CashChoice = 'none' | 'pay' | 'receive'

/** The reader's cash choice as the API's direction: "I add cash" means different things to each side. */
function directionFor(choice: CashChoice, viewer: Offer['viewerRole']): CashDirection {
  if (choice === 'none') return 'NONE'
  const offererPays = (choice === 'pay') === (viewer === 'offerer')
  return offererPays ? 'OFFERER_PAYS_OWNER' : 'OWNER_PAYS_OFFERER'
}

const counterFields = z.object({
  choice: z.enum(['none', 'pay', 'receive']),
  cashKobo: z.number().nullable(),
  note: z.string(),
})

type CounterFields = z.infer<typeof counterFields>

/** The counter's fields as offer terms: the item and a cash offer's kind stay as they are (ruling R4-3). */
function termsOf({ choice, cashKobo, note }: CounterFields, latest: OfferVersion, viewer: Offer['viewerRole']) {
  const isCash = latest.mode === 'CASH'
  return toPayload({
    mode: isCash ? 'CASH' : choice === 'none' ? 'SWAP' : 'SWAP_PLUS_CASH',
    offeredItemId: latest.offeredItemId,
    cashKobo: cashKobo ?? 0,
    cashDirection: isCash ? 'OFFERER_PAYS_OWNER' : directionFor(choice, viewer),
    note,
  })
}

/** The same rules as a new offer and the server (`validateTerms`), plus "something must change". */
const counterSchema = (offer: Offer) =>
  counterFields.superRefine((fields, ctx) => {
    const latest = offer.versions.at(-1)!
    const terms = termsOf(fields, latest, offer.viewerRole)
    const errors = validateTerms(terms, offer.listing.acceptedModes)
    if (diffVersions(latest, terms, offer.viewerRole).length === 0 && !terms.note) {
      errors.terms = 'Change the amount, who pays, or add a note to counter.'
    }
    addFieldIssues(ctx, errors)
  })

/**
 * A counteroffer (FE-OFF-09), filled in with the current terms. The amount, who pays and the note can change;
 * the item stays the same (ruling R4-3). What changed is spelled out as it's typed.
 */
export function CounterSheet({
  offer,
  open,
  pending,
  serverErrors,
  onOpenChange,
  onSubmit,
}: {
  offer: Offer
  open: boolean
  pending: boolean
  serverErrors: FieldErrors
  onOpenChange: (open: boolean) => void
  onSubmit: (terms: OfferTerms, expectedVersionId: string) => void
}) {
  const latest = offer.versions.at(-1)!
  const viewer = offer.viewerRole
  const isCash = latest.mode === 'CASH'
  const schema = useMemo(() => counterSchema(offer), [offer])
  const { control, handleSubmit, watch, formState } = useForm<CounterFields>({
    resolver: zodResolver(schema),
    defaultValues: {
      choice: latest.cashDirection === 'NONE' ? 'none' : viewerPays(latest, viewer) ? 'pay' : 'receive',
      cashKobo: latest.cashKobo || null,
      note: '',
    },
  })
  const fields = watch()
  const terms = termsOf(fields, latest, viewer)
  const changes = diffVersions(latest, terms, viewer)
  // Errors the rules found, and any the server sent back for the last attempt
  const visible: FieldErrors = { ...flattenErrors(formState.errors), ...serverErrors }
  const parts = { ...partsOf(offer, latest), terms }

  const submit = handleSubmit((values) => onSubmit(termsOf(values, latest, viewer), latest.id))

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
      title="Make a counteroffer"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 tablet:flex-row tablet:justify-end">
          <Button
            variant="tertiary"
            isDisabled={pending}
            onPress={() => onOpenChange(false)}
            className="w-full tablet:w-auto"
          >
            Cancel
          </Button>
          <ActionButton
            isPending={pending}
            pendingLabel="Sending…"
            onPress={() => void submit()}
            className="w-full tablet:w-auto"
          >
            Send counteroffer
          </ActionButton>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {!isCash && (
          <div className="flex flex-col gap-1">
            <Controller
              control={control}
              name="choice"
              render={({ field }) => (
                <RadioCards<CashChoice>
                  label="Cash on top of the swap"
                  options={[
                    { value: 'none', title: 'No cash', description: 'A straight swap.' },
                    { value: 'pay', title: 'I add cash', description: 'You pay the other person on top.' },
                    { value: 'receive', title: 'I receive cash', description: 'The other person pays you on top.' },
                  ]}
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
            {visible.cashDirection && <p className="text-compact text-danger">{visible.cashDirection}</p>}
          </div>
        )}
        {(isCash || fields.choice !== 'none') && (
          <Controller
            control={control}
            name="cashKobo"
            render={({ field }) => (
              <MoneyField label="Cash amount" value={field.value} onChange={field.onChange} error={visible.cashKobo} />
            )}
          />
        )}
        <Controller
          control={control}
          name="note"
          render={({ field }) => (
            <TextAreaField
              label="Add a note (optional)"
              rows={2}
              maxLength={NOTE_MAX}
              name={field.name}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={visible.note}
            />
          )}
        />

        <div aria-live="polite" className="flex flex-col gap-2 rounded-control bg-mint/60 px-4 py-3">
          {changes.length > 0 ? (
            <ul className="flex flex-col gap-1 text-compact text-ink">
              {changes.map((change) => (
                <li key={change.field}>
                  <span className="font-semibold">{change.label}:</span>{' '}
                  <span className="tabular">
                    {change.before} → {change.after}
                  </span>
                  {change.note && <span className="block font-semibold text-action">{change.note}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-compact text-muted">Same terms as version {latest.number} so far.</p>
          )}
          {terms.cashKobo > 0 || terms.mode === 'SWAP' ? (
            <p className="text-body font-semibold text-ink">{tradeSentence(parts, viewer)}</p>
          ) : null}
        </div>
        {visible.terms && <p className="text-compact text-danger">{visible.terms}</p>}
        {visible.offeredItemId && <p className="text-compact text-danger">{visible.offeredItemId}</p>}
        {visible.mode && <p className="text-compact text-danger">{visible.mode}</p>}
      </div>
    </Sheet>
  )
}
