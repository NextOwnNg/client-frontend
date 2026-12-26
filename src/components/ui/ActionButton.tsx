import { Button, type ButtonProps } from '@heroui/react'
import type { ReactNode } from 'react'
import { PendingContent } from '@/components/ui/Spinner'

type ActionButtonProps = Omit<ButtonProps, 'children'> & {
  children: ReactNode
  /** What the button says while its action runs, e.g. "Saving…". */
  pendingLabel: string
}

/**
 * HeroUI's Button for actions that wait on something. While `isPending`, it shows a spinner and
 * `pendingLabel` instead of its label, and ignores presses (it stays focusable and isn't greyed out).
 * Use this, not `Button` with `isPending`: on its own, `isPending` only blocks presses.
 */
export function ActionButton({ isPending, pendingLabel, children, ...props }: ActionButtonProps) {
  return (
    // eslint-disable-next-line no-restricted-syntax -- the one place HeroUI's isPending is set
    <Button {...props} isPending={isPending}>
      <PendingContent pending={isPending} pendingLabel={pendingLabel}>
        {children}
      </PendingContent>
    </Button>
  )
}
