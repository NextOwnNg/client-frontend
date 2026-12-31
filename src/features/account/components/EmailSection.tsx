import { Mail } from 'lucide-react'
import { Link } from 'react-router'
import type { Me } from '@/types/api'
import { SettingsSection } from '@/features/account/components/SettingsSection'

/** The sign-in email. Never shown to other people. */
export function EmailSection({ me }: { me: Me }) {
  return (
    <SettingsSection title="Email">
      {me.email && (
        <div className="flex items-center gap-3">
          <Mail aria-hidden className="size-5 shrink-0 text-action" />
          <div className="flex min-w-0 flex-col">
            <p className="text-body font-semibold break-all text-ink">{me.email}</p>
            <p className="text-compact text-muted">Email confirmed. You sign in with it.</p>
          </div>
        </div>
      )}
      <p className="text-compact text-muted">
        Need to change your email?{' '}
        <Link to="/support?topic=account" className="font-semibold text-action underline-offset-4 hover:underline">
          Contact support
        </Link>
        .
      </p>
    </SettingsSection>
  )
}
