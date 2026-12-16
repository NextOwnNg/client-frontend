import { RadioCards, type RadioCardOption } from '@/components/ui/RadioCards'
import { promotionCopy } from '@/features/promotion/copy'
import type { PromotionPackage } from '@/types/api'

const NONE = 'none'

/**
 * Choosing a paid promotion package; "No thanks" first when promotion is optional. Nothing when none are on offer.
 * The group is named "Get more views"; the surrounding heading or sheet title shows it.
 */
export function GetMoreViews({
  packages,
  value,
  onChange,
  optional = true,
}: {
  packages: PromotionPackage[]
  value: string | null
  onChange: (id: string | null) => void
  optional?: boolean
}) {
  if (packages.length === 0) return null
  const options: RadioCardOption<string>[] = [
    ...(optional ? [{ value: NONE, title: promotionCopy.noThanks }] : []),
    ...packages.map((p) => ({ value: p.id, title: promotionCopy.packageLabel(p.days, p.priceKobo) })),
  ]
  return (
    <div className="flex flex-col gap-3">
      <p className="text-compact text-muted">{promotionCopy.explainer}</p>
      <RadioCards
        label={promotionCopy.getMoreViews}
        options={options}
        value={value ?? (optional ? NONE : null)}
        onChange={(id) => onChange(id === NONE ? null : id)}
        hideLabel
        columns={2}
      />
      <p className="text-compact text-muted">{promotionCopy.paymentNote}</p>
    </div>
  )
}
