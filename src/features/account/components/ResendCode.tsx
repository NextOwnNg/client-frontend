import { Link } from 'react-router'
import { ActionButton } from '@/components/ui/ActionButton'
import { formatCountdown } from '@/features/account/use-countdown'
import { isAreaMocked } from '@/lib/features'
import { SAMPLE_CODE } from '@/mocks/sample-code'

type ResendCodeProps = {
  secondsLeft: number
  isPending: boolean
  onSend: () => void
  /** "We sent a new code." after a resend, announced politely. */
  notice: string | null
}

/** Under an emailed-code form: send another code once the wait is over, and where to look if none arrives. */
export function ResendCode({ secondsLeft, isPending, onSend, notice }: ResendCodeProps) {
  return (
    <div className="mt-5 flex flex-col items-start gap-1">
      <ActionButton
        variant="tertiary"
        isDisabled={secondsLeft > 0}
        isPending={isPending}
        pendingLabel="Sending…"
        onPress={onSend}
        className="tabular -ml-3"
      >
        {secondsLeft > 0 ? `Send a new code in ${formatCountdown(secondsLeft)}` : 'Send a new code'}
      </ActionButton>
      <p role="status" className="text-compact text-success empty:hidden">
        {notice}
      </p>
      <p className="text-compact text-muted">
        Codes can take a minute to arrive. Check your spam or promotions folder too. Still nothing?{' '}
        <Link to="/support" className="font-semibold text-action underline-offset-4 hover:underline">
          Get help
        </Link>
        .
      </p>
      {/* Only the mock sends this code; a live sign-in sends a real email */}
      {isAreaMocked('auth') && (
        <p className="mt-3 rounded-control border border-dashed border-border px-3 py-2 text-caption text-muted">
          Sample data: the code is <span className="tabular font-semibold text-ink">{SAMPLE_CODE}</span>
        </p>
      )}
    </div>
  )
}
