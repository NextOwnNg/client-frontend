import { Checkbox } from '@/components/ui/Checkbox'
import { SettingsSection } from '@/features/account/components/SettingsSection'
import {
  useNotificationPreferences,
  useUpdateNotificationPreference,
  type PreferenceChange,
} from '@/features/notifications/preferences'
import { errorMessage } from '@/lib/api/error-message'
import type { NotificationType } from '@/types/api'
import { InlineRetry } from '@/components/ui/States'

const rows: { type: NotificationType; label: string }[] = [
  { type: 'OFFER', label: 'Offers' },
  { type: 'MESSAGE', label: 'Messages' },
  { type: 'TRANSACTION', label: 'Deals' },
  { type: 'LISTING', label: 'Your listings' },
  { type: 'SYSTEM', label: 'Account and safety' },
]

const channels: { channel: PreferenceChange['channel']; label: string }[] = [
  { channel: 'inApp', label: 'in the app' },
  { channel: 'email', label: 'by email' },
]

/** Per kind of update: shown in the app, emailed, both or neither (`/notifications/preferences`). */
export function NotificationsSection() {
  const { data: preferences, isError, refetch } = useNotificationPreferences()
  const update = useUpdateNotificationPreference()

  return (
    <SettingsSection title="Notifications">
      <p className="text-compact text-muted">Choose how we tell you about each kind of update.</p>
      {isError ? (
        <InlineRetry message="We couldn’t load your choices." onRetry={() => void refetch()} />
      ) : !preferences ? (
        <div
          aria-busy="true"
          aria-label="Loading notification choices"
          className="h-40 animate-pulse rounded-card bg-skeleton"
        />
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map(({ type, label }) => {
            const preference = preferences.find((p) => p.type === type)
            if (!preference) return null
            return (
              <li
                key={type}
                className="flex flex-col gap-1 py-2 tablet:flex-row tablet:items-center tablet:justify-between"
              >
                <span className="text-body font-medium text-ink">{label}</span>
                <div className="flex gap-4">
                  {channels.map(({ channel, label: channelLabel }) => (
                    <Checkbox
                      key={channel}
                      checked={preference[channel]}
                      onChange={(on) => update.mutate({ type, channel, on })}
                      aria-label={`${label} ${channelLabel}`}
                    >
                      <span className="inline-block first-letter:uppercase">{channelLabel}</span>
                    </Checkbox>
                  ))}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {update.isError && (
        <p role="alert" className="text-compact text-danger">
          {errorMessage(update.error, 'We couldn’t update this.')}
        </p>
      )}
    </SettingsSection>
  )
}
