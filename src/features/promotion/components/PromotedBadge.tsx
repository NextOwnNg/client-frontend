import { Megaphone } from 'lucide-react'
import { StatusBadge } from '@/components/ui/StatusBadge'

/** Marks paid placement. "Sponsored" in the Feed, where it sits among posts; "Promoted" everywhere else. */
export function PromotedBadge({
  label = 'Promoted',
  className,
}: {
  label?: 'Promoted' | 'Sponsored'
  className?: string
}) {
  return (
    <StatusBadge tone="highlight" icon={Megaphone} className={className}>
      {label}
    </StatusBadge>
  )
}
